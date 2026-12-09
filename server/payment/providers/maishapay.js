'use strict';

/**
 * server/payment/providers/maishapay.js
 *
 * Module prestataire MaishaPay — ISOLÉ.
 * Branche : feat/maishapay-provider
 *
 * Ce fichier ne contient QUE la couche de communication avec l'API MaishaPay v2.0.
 * Dépendances : Node.js >= 18 (fetch natif, AbortController, crypto.timingSafeEqual).
 * Aucune dépendance npm nouvelle.
 *
 * SÉCURITÉ :
 *  - Les clés d'API ne sont jamais loggées ni incluses dans les messages d'erreur.
 *  - Les numéros de téléphone sont masqués dans les logs (3 derniers chiffres).
 *  - Le corps des requêtes sortantes n'est jamais exposé dans les erreurs.
 */

const { createHmac, timingSafeEqual } = require('node:crypto');

// ─── Constantes ───────────────────────────────────────────────────────────────

const DEFAULT_BASE_URL   = 'https://marchand.maishapay.online/api';
const REQUEST_TIMEOUT_MS = 8_000;

// Codes opérateurs CONFIRMÉS par la doc Postman MaishaPay v2.0.
const CONFIRMED_PROVIDER_CODES = new Set(['AIRTEL', 'ORANGE', 'MPESA', 'MTN']);

// Réseaux de cartes bancaires supportés par MaishaPay API v3 (/collect/v3/store/card).
const CONFIRMED_CARD_BRANDS = new Set(['VISA', 'MASTERCARD', 'AMERICAN EXPRESS']);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Référence marchand XERA : «xera_» + UUID v4 (32 hex + 4 tirets = 36 chars).
const REFERENCE_REGEX = /^xera_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Numéro de téléphone international minimal.
const PHONE_REGEX = /^\+\d{8,15}$/;

// ─── Config (lazy, par sous-ensemble) ────────────────────────────────────────

/**
 * Lit et valide un sous-ensemble de variables d'environnement.
 * Chaque fonction appelle getConfig() uniquement avec les vars qu'elle utilise :
 *   initiatePayment : PUBLIC_KEY, SECRET_KEY, GATEWAY_MODE, WEBHOOK_TOKEN, APP_BASE_URL
 *   checkStatus     : PUBLIC_KEY, SECRET_KEY, GATEWAY_MODE
 *   parseWebhook    : WEBHOOK_TOKEN
 *
 * Validations supplémentaires quand MAISHAPAY_GATEWAY_MODE est demandé :
 *   - Doit être «0» (sandbox) ou «1» (live).
 *   - Cohérence mode/préfixe de clé :
 *       mode «1» → MP-LIVEPK-* / MP-LIVESK-*
 *       mode «0» → MP-SBPK-*  / MP-SBSK-*
 *
 * Les messages d'erreur ne contiennent JAMAIS la valeur d'une clé.
 *
 * @param {...string} requiredKeys - Noms des vars d'env requises par l'appelant
 * @returns {object} cfg
 */
function normalizeBaseUrl(raw) {
  let url = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  if (!url.endsWith('/api')) {
    url += '/api';
  }
  return url;
}

function getConfig(...requiredKeys) {
  for (const key of requiredKeys) {
    if (key === 'MAISHAPAY_GATEWAY_MODE' && !process.env.MAISHAPAY_GATEWAY_MODE && process.env.MAISHAPAY_MODE) {
      continue;
    }
    if (key === 'MAISHAPAY_WEBHOOK_TOKEN' && !process.env.MAISHAPAY_WEBHOOK_TOKEN && process.env.MAISHAPAY_WEBHOOK_SECRET) {
      continue;
    }
    if (!process.env[key]) {
      throw new Error(
        `[MaishaPay] Variable d'environnement obligatoire manquante : ${key}. ` +
        'Vérifiez votre fichier .env.'
      );
    }
  }

  const rawMode = process.env.MAISHAPAY_GATEWAY_MODE ?? process.env.MAISHAPAY_MODE;
  const gatewayMode = rawMode === 'live' ? '1' : rawMode === 'sandbox' ? '0' : String(rawMode || '').trim();
  const webhookToken = process.env.MAISHAPAY_WEBHOOK_TOKEN || process.env.MAISHAPAY_WEBHOOK_SECRET;

  const cfg = {
    publicKey:    (process.env.MAISHAPAY_PUBLIC_KEY || '').trim(),
    secretKey:    (process.env.MAISHAPAY_SECRET_KEY || '').trim(),
    gatewayMode,
    webhookToken: (webhookToken || '').trim(),
    baseUrl:      normalizeBaseUrl(process.env.MAISHAPAY_BASE_URL),
    appBaseUrl:   (process.env.APP_BASE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://xera1.xyz')).replace(/\/+$/, ''),
  };

  if (requiredKeys.includes('MAISHAPAY_GATEWAY_MODE')) {
    if (!['0', '1'].includes(cfg.gatewayMode)) {
      throw new Error(
        '[MaishaPay] MAISHAPAY_GATEWAY_MODE doit être «0» (sandbox) ou «1» (live).'
      );
    }

    if (
      requiredKeys.includes('MAISHAPAY_PUBLIC_KEY') &&
      requiredKeys.includes('MAISHAPAY_SECRET_KEY')
    ) {
      if (cfg.gatewayMode === '1') {
        if (!cfg.publicKey.startsWith('MP-LIVEPK-')) {
          throw new Error(
            '[MaishaPay] Mode live (1) : MAISHAPAY_PUBLIC_KEY doit commencer par MP-LIVEPK-.'
          );
        }
        if (!cfg.secretKey.startsWith('MP-LIVESK-')) {
          throw new Error(
            '[MaishaPay] Mode live (1) : MAISHAPAY_SECRET_KEY doit commencer par MP-LIVESK-.'
          );
        }
      } else {
        if (!cfg.publicKey.startsWith('MP-SBPK-')) {
          throw new Error(
            '[MaishaPay] Mode sandbox (0) : MAISHAPAY_PUBLIC_KEY doit commencer par MP-SBPK-.'
          );
        }
        if (!cfg.secretKey.startsWith('MP-SBSK-')) {
          throw new Error(
            '[MaishaPay] Mode sandbox (0) : MAISHAPAY_SECRET_KEY doit commencer par MP-SBSK-.'
          );
        }
      }
    }
  }

  return cfg;
}

// ─── Utilitaires internes ─────────────────────────────────────────────────────

function maskPhone(phone) {
  if (!phone || typeof phone !== 'string' || phone.length <= 3) return '***';
  return '*'.repeat(phone.length - 3) + phone.slice(-3);
}

function isValidLocal(local, countryCode) {
  if (!local || !/^\d+$/.test(local)) return false;
  if (countryCode === '+243') return local.length === 9;
  return local.length >= 7 && local.length <= 10;
}

/**
 * Tronque une valeur venant de MaishaPay à 40 caractères pour les logs.
 */
function truncate(val, max = 40) {
  const s = String(val ?? '');
  return s.length > max ? s.slice(0, max) + '…' : s;
}

// ─── Utilitaires exportés ─────────────────────────────────────────────────────

/**
 * Vérifie qu'une chaîne est une référence marchand XERA valide.
 * Format : «xera_» + UUID v4.
 * @param {string} ref
 * @returns {boolean}
 */
function isValidReference(ref) {
  return typeof ref === 'string' && REFERENCE_REGEX.test(ref);
}

/**
 * Formate un montant pour l'API MaishaPay.
 * CDF, XAF, XOF : entier arrondi. USD, EUR : 2 décimales fixes.
 * Rejette NaN, Infinity, 0 et les devises inconnues.
 * @param {number|string} amount
 * @param {string} currency
 * @returns {string}
 * @throws {Error}
 */
function formatAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(
      `[MaishaPay] formatAmount : montant invalide (${amount}). ` +
      'Doit être un nombre fini strictement positif.'
    );
  }
  const cur = (currency || '').toUpperCase().trim();
  if (['CDF', 'XAF', 'XOF'].includes(cur)) return String(Math.round(n));
  if (['USD', 'EUR'].includes(cur)) return n.toFixed(2);
  throw new Error(
    `[MaishaPay] formatAmount : devise non reconnue «${cur}». ` +
    'Devises supportées : CDF, XAF, XOF, USD, EUR.'
  );
}

/**
 * Normalise un numéro de téléphone au format international.
 * Formats acceptés (RDC, countryCode=«+243») :
 *   «0974123456» → «+243974123456»
 *   «974123456»  → «+243974123456»
 *   «+243974123456» → «+243974123456»
 *   «00243974123456» → «+243974123456»
 * @param {string} input
 * @param {string} [countryCode="+243"]
 * @returns {string|null}
 */
function normalizePhone(input, countryCode = '+243') {
  if (!input || typeof input !== 'string') return null;
  const digits   = input.replace(/[\s\-]/g, '');
  const ccDigits = countryCode.slice(1);

  if (digits.startsWith(countryCode)) {
    const local = digits.slice(countryCode.length);
    return isValidLocal(local, countryCode) ? digits : null;
  }
  if (digits.startsWith('00' + ccDigits)) {
    const local = digits.slice(2 + ccDigits.length);
    return isValidLocal(local, countryCode) ? countryCode + local : null;
  }
  if (!digits.startsWith('0') && digits.startsWith(ccDigits)) {
    const local = digits.slice(ccDigits.length);
    if (isValidLocal(local, countryCode)) return countryCode + local;
  }
  if (digits.startsWith('0')) {
    const local = digits.slice(1);
    return isValidLocal(local, countryCode) ? countryCode + local : null;
  }
  if (isValidLocal(digits, countryCode)) {
    return countryCode + digits;
  }
  return null;
}

/**
 * Convertit un slug opérateur interne XERA vers le code MaishaPay.
 * Sources confirmées : doc Postman MaishaPay v2.0.
 * Opérateurs À CONFIRMER → null.
 * @param {string} slug
 * @returns {string|null}
 */
function mapProvider(slug) {
  const CONFIRMED = {
    airtel_money: 'AIRTEL', // confirmé doc v2.0 — DRC, Congo Brazza
    orange_money: 'ORANGE', // confirmé doc v2.0 — DRC, Cameroun, Sénégal, CI
    mpesa:        'MPESA',  // confirmé doc v1.0 + v2.0 — DRC uniquement
    mtn:          'MTN',    // confirmé doc v2.0 — Cameroun, Congo Brazza, CI
  };
  if (slug in CONFIRMED) return CONFIRMED[slug];
  // À CONFIRMER — absent ou ambigu dans la doc : afrimoney, free_money,
  // wave, wizall, moov, t_money, expresso → null
  return null;
}

/**
 * Convertit un réseau de carte vers le code MaishaPay (/collect/v3/store/card).
 * @param {string} brand
 * @returns {'VISA'|'MASTERCARD'|'AMERICAN EXPRESS'|null}
 */
function mapCardBrand(brand) {
  const normalized = String(brand || '').trim().toUpperCase().replace(/[\s_-]+/g, ' ');
  if (normalized === 'VISA') return 'VISA';
  if (normalized === 'MASTERCARD' || normalized === 'MASTER CARD') return 'MASTERCARD';
  if (normalized === 'AMERICAN EXPRESS' || normalized === 'AMEX') return 'AMERICAN EXPRESS';
  return null;
}

/**
 * Valide qu'un montant respecte les minimums MaishaPay.
 * CDF, XAF, XOF : > 100 ; USD, EUR : > 0.5.
 * @param {number|string} amount
 * @param {string} currency
 * @returns {boolean}
 */
function validateAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return false;
  const cur = (currency || '').toUpperCase().trim();
  if (['CDF', 'XAF', 'XOF'].includes(cur)) return n > 100;
  if (['USD', 'EUR'].includes(cur)) return n > 0.5;
  return false;
}

/**
 * Construit la référence marchand XERA.
 * @param {string} transactionId - UUID XERA
 * @returns {string}
 */
function buildReference(transactionId) {
  return `xera_${transactionId}`;
}

// ─── API MaishaPay ────────────────────────────────────────────────────────────

/**
 * Exécute un POST vers l'API MaishaPay avec gestion unifiée du timeout,
 * des erreurs réseau, du rate-limiting (429) et des rejets 4xx.
 */
async function postMaishaPayCollect({ url, headers, payload, reference, parseSuccess }) {
  const controller = new AbortController();
  const timeoutId  = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, {
      method:  'POST',
      headers,
      body:    JSON.stringify(payload),
      signal:  controller.signal,
    });

    // La lecture du corps est AUSSI couverte par le timer (AbortError propagé ici)
    const data = await res.json();

    const successResult = parseSuccess(res, data);
    if (successResult) return successResult;

    // ── Cas spécifique HTTP 429 Rate Limited — uncertain:false ─────────────
    if (res.status === 429) {
      return {
        ok: false, uncertain: false,
        code:    'RATE_LIMITED',
        message: `[MaishaPay] Limite de requêtes atteinte (HTTP 429) — ref=${reference}. Veuillez réessayer dans un instant.`,
      };
    }

    // ── Rejet explicite 4xx — déterministe, uncertain:false ─────────────────
    if (res.status >= 400 && res.status < 500) {
      let rawMsg = data?.transactionStatus || data?.message;
      if (!rawMsg && data?.errors && typeof data.errors === 'object') {
        rawMsg = Object.entries(data.errors).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(',') : v}`).join('; ');
      }
      return {
        ok: false, uncertain: false,
        code:    `HTTP_${res.status}`,
        message: `[MaishaPay] Rejet API : «${truncate(rawMsg || 'inconnu')}» ` +
                 `(HTTP ${res.status}) — ref=${reference}.`,
      };
    }

    // ── Toute autre réponse inattendue (5xx, 3xx, 202 sans PENDING…) ────────
    // uncertain:true — NE JAMAIS marquer failed sur uncertain:true, passer par checkStatus
    return {
      ok: false, uncertain: true,
      code:    `HTTP_${res.status}`,
      message: `[MaishaPay] Réponse inattendue (HTTP ${res.status}) — ref=${reference}. ` +
               'État inconnu : vérifier via checkStatus avant toute décision.',
    };

  } catch (err) {
    if (err.name === 'AbortError') {
      return {
        ok: false, uncertain: true,
        code:    'TIMEOUT',
        message: `[MaishaPay] Délai dépassé (${REQUEST_TIMEOUT_MS / 1000}s) — ref=${reference}. ` +
                 'État inconnu : vérifier via checkStatus avant toute décision.',
      };
    }
    if (!res) {
      return {
        ok: false, uncertain: true,
        code:    'NETWORK_ERROR',
        message: `[MaishaPay] Erreur réseau — ref=${reference}. ` +
                 'État inconnu : vérifier via checkStatus avant toute décision.',
      };
    }
    return {
      ok: false, uncertain: true,
      code:    err.name === 'AbortError' ? 'TIMEOUT' : 'INVALID_RESPONSE',
      message: err.name === 'AbortError'
        ? `[MaishaPay] Délai dépassé (${REQUEST_TIMEOUT_MS / 1000}s) — ref=${reference}. État inconnu : vérifier via checkStatus avant toute décision.`
        : `[MaishaPay] Réponse non-JSON (HTTP ${res.status}) — ref=${reference}. État inconnu : vérifier via checkStatus avant toute décision.`,
    };

  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Initie un paiement Mobile Money via MaishaPay API v2.0.
 *
 * Endpoint : POST {baseUrl}/collect/v2/store/mobileMoney
 * Timeout  : 8 secondes (AbortController) — couvre fetch ET res.json().
 *
 * @param {{ reference:string, amount:number|string, currency:string, phone:string, provider:string }} opts
 * @returns {Promise<
 *   | { ok:true,  status:'pending', providerTransactionId:number }
 *   | { ok:false, uncertain:boolean, code:string, message:string }
 * >}
 */
async function initiatePayment({ reference, amount, currency, phone, provider }) {
  if (!isValidReference(reference)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Référence invalide. Format attendu : xera_<uuid-v4>.',
    };
  }
  if (!phone || !PHONE_REGEX.test(phone)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Numéro de téléphone invalide. Format attendu : +<indicatif><numéro> (8–15 chiffres).',
    };
  }
  if (!validateAmount(amount, currency)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: `[MaishaPay] Montant ou devise invalide pour l'API MaishaPay.`,
    };
  }
  if (!provider || !CONFIRMED_PROVIDER_CODES.has(provider)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: `[MaishaPay] Opérateur non supporté. Valeurs acceptées : ${[...CONFIRMED_PROVIDER_CODES].join(', ')}.`,
    };
  }

  const cfg = getConfig(
    'MAISHAPAY_PUBLIC_KEY',
    'MAISHAPAY_SECRET_KEY',
    'MAISHAPAY_GATEWAY_MODE',
    'MAISHAPAY_WEBHOOK_TOKEN',
    'APP_BASE_URL'
  );

  let formattedAmount;
  try {
    formattedAmount = formatAmount(amount, currency);
  } catch (fmtErr) {
    return { ok: false, uncertain: false, code: 'INVALID_INPUT', message: fmtErr.message };
  }

  const url = `${cfg.baseUrl}/collect/v2/store/mobileMoney`;
  const callbackUrl = `${cfg.appBaseUrl}/api/maishapay/webhook?t=${encodeURIComponent(cfg.webhookToken)}`;

  const payload = {
    transactionReference: reference,
    gatewayMode:          cfg.gatewayMode,
    publicApiKey:         cfg.publicKey,
    secretApiKey:         cfg.secretKey,
    order:          { amount: formattedAmount, currency },
    paymentChannel: { channel: 'MOBILEMONEY', provider, walletID: phone, callbackUrl },
  };

  return postMaishaPayCollect({
    url,
    headers: { 'Content-Type': 'application/json' },
    payload,
    reference,
    parseSuccess: (res, data) => {
      if (res.status === 202 && data?.transactionStatus === 'PENDING') {
        console.info(
          `[MaishaPay] Paiement initié — ref=${reference} ` +
          `phone=${maskPhone(phone)} providerTxId=${truncate(data.transactionId)}`
        );
        return {
          ok:                    true,
          status:                'pending',
          providerTransactionId: data.transactionId,
        };
      }
      return null;
    },
  });
}

/**
 * Initie un paiement par carte bancaire (Visa / Mastercard / Amex) via MaishaPay API v3.
 *
 * Endpoint : POST {baseUrl}/collect/v3/store/card
 * Retourne l'URL hébergée `paymentPage` (3D Secure Visa/Mastercard Checkout).
 *
 * @param {object} opts
 * @returns {Promise<
 *   | { ok:true, status:'pending', providerTransactionId:number|string|null, paymentPage:string }
 *   | { ok:false, uncertain:boolean, code:string, message:string }
 * >}
 */
async function initiateCardPayment({
  reference,
  amount,
  currency = 'USD',
  cardBrand = 'VISA',
  customer = {},
  callbackUrl,
}) {
  if (!isValidReference(reference)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Référence invalide. Format attendu : xera_<uuid-v4>.',
    };
  }
  if (!validateAmount(amount, currency)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Montant ou devise invalide pour le paiement par carte.',
    };
  }
  const resolvedBrand = mapCardBrand(cardBrand);
  if (!resolvedBrand || !CONFIRMED_CARD_BRANDS.has(resolvedBrand)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: `[MaishaPay] Réseau carte non supporté. Valeurs acceptées : ${[...CONFIRMED_CARD_BRANDS].join(', ')}.`,
    };
  }
  const email = String(customer.email || '').trim();
  if (!EMAIL_REGEX.test(email)) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Adresse e-mail valide obligatoire pour le paiement par carte.',
    };
  }

  const cfg = getConfig(
    'MAISHAPAY_PUBLIC_KEY',
    'MAISHAPAY_SECRET_KEY',
    'MAISHAPAY_GATEWAY_MODE',
    'MAISHAPAY_WEBHOOK_TOKEN',
    'APP_BASE_URL'
  );

  let formattedAmount;
  try {
    formattedAmount = formatAmount(amount, currency);
  } catch (fmtErr) {
    return { ok: false, uncertain: false, code: 'INVALID_INPUT', message: fmtErr.message };
  }

  const resolvedCallbackUrl = callbackUrl ||
    `${cfg.appBaseUrl}/api/maishapay/card-callback?t=${encodeURIComponent(cfg.webhookToken)}`;

  const fullName = String(customer.fullName || '').trim();
  const nameParts = fullName ? fullName.split(/\s+/) : [];
  const firstName = String(customer.firstName || nameParts[0] || 'Client').trim().slice(0, 60);
  const lastName = String(customer.lastName || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'XERA1')).trim().slice(0, 60);
  const rawPhone = String(customer.phone || '').replace(/[\s\-().]/g, '').trim();
  const phone = PHONE_REGEX.test(rawPhone) && !/0{7,}$/.test(rawPhone) ? rawPhone : null;
  if (!phone) {
    return {
      ok: false, uncertain: false, code: 'INVALID_INPUT',
      message: '[MaishaPay] Numéro de téléphone valide requis pour le paiement par carte.',
    };
  }

  const url = `${cfg.baseUrl}/collect/v3/store/card`;
  const payload = {
    transactionReference: reference,
    gatewayMode:          cfg.gatewayMode,
    publicApiKey:         cfg.publicKey,
    secretApiKey:         cfg.secretKey,
    order: {
      amount:              formattedAmount,
      currency:            String(currency).toUpperCase().trim(),
      customerFirstname:   firstName,
      customerLastname:    lastName,
      customerAddress:     String(customer.address || 'Kinshasa').trim(),
      customerCity:        String(customer.city || 'Kinshasa').trim(),
      customerPhoneNumber: phone,
      customerEmailAdress: email,
    },
    paymentChannel: {
      channel:     'CARD',
      provider:    resolvedBrand,
      callbackUrl: resolvedCallbackUrl,
    },
  };

  return postMaishaPayCollect({
    url,
    headers: {
      'Content-Type': 'application/json',
      Authorization:  `Bearer ${cfg.publicKey}`,
    },
    payload,
    reference,
    parseSuccess: (res, data) => {
      const inner = data?.data && typeof data.data === 'object' ? data.data : data;
      const paymentPage = inner?.paymentPage || data?.paymentPage || '';
      const txStatus = String(inner?.transactionStatus ?? data?.transactionStatus ?? '').toUpperCase();
      const providerTxId = inner?.transactionId ?? data?.transactionId ?? null;
      const validRedirect = typeof paymentPage === 'string' && /^https?:\/\//i.test(paymentPage.trim());
      if (res.ok && validRedirect && (txStatus === 'PENDING' || txStatus === '' || data?.status === 'success')) {
        console.info(
          `[MaishaPay] Paiement carte initié — ref=${reference} ` +
          `brand=${resolvedBrand} providerTxId=${truncate(providerTxId)}`
        );
        return {
          ok:                    true,
          status:                'pending',
          providerTransactionId: providerTxId,
          paymentPage:           paymentPage.trim(),
        };
      }
      return null;
    },
  });
}

/**
 * Vérifie le statut d'une transaction par référence marchand.
 *
 * Endpoint : POST {baseUrl}/transaction/rest/v2/check?useRef=1
 * Timeout  : 8 secondes — couvre fetch ET res.json(). clearTimeout dans le «finally».
 *
 * RÈGLE ABSOLUE : toute valeur de statut inconnue, HTTP non-ok + SUCCESS, réponse
 * invalide, référence différente ou erreur réseau → «pending» — JAMAIS «succeeded».
 *
 * @param {string} reference - Référence marchand (ex : «xera_<uuid>»)
 * @returns {Promise<{ status:'pending'|'succeeded'|'failed', confirmedAmount:string|null }>}
 *
 * confirmedAmount est INFORMATIF (data.order.cost.amount de MaishaPay).
 * Ne jamais l'utiliser pour créditer le wallet — toujours utiliser le montant XERA.
 */
async function checkStatus(reference) {
  const cfg = getConfig(
    'MAISHAPAY_PUBLIC_KEY',
    'MAISHAPAY_SECRET_KEY',
    'MAISHAPAY_GATEWAY_MODE'
  );

  const url = `${cfg.baseUrl}/transaction/rest/v2/check?useRef=1`;

  // ATTENTION : payload contient les clés API → ne jamais exposer
  const payload = {
    gatewayMode:   cfg.gatewayMode,
    publicApiKey:  cfg.publicKey,
    secretApiKey:  cfg.secretKey,
    transactionId: reference,
  };

  const controller = new AbortController();
  const timeoutId  = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(payload),
      signal:  controller.signal,
    });

    // La lecture du corps est AUSSI couverte par le timer
    const data = await res.json();

    // ── Vérifier que la réponse concerne bien NOTRE référence ──────────────
    if (
      data?.originatingTransactionId !== undefined &&
      data.originatingTransactionId !== reference
    ) {
      console.warn(
        `[MaishaPay] checkStatus — référence différente ` +
        `«${truncate(data.originatingTransactionId)}» ≠ «${truncate(reference)}» → pending`
      );
      return { status: 'pending', confirmedAmount: null };
    }

    const raw = data?.transactionStatus;

    // confirmedAmount est INFORMATIF.
    // Ne jamais l'utiliser pour créditer le wallet — toujours utiliser le montant XERA.
    const confirmedAmount = data?.order?.cost?.amount ?? null;

    // ── «succeeded» UNIQUEMENT si res.ok ET raw === 'SUCCESS' ───────────────
    if (res.ok && raw === 'SUCCESS') return { status: 'succeeded', confirmedAmount };
    if (res.ok && raw === 'FAILED')  return { status: 'failed',    confirmedAmount: null };

    // Toute autre valeur → pending (jamais succeeded)
    console.warn(
      `[MaishaPay] checkStatus — statut inconnu «${truncate(raw)}» ` +
      `(HTTP ${res.status} res.ok=${res.ok}) — ref=${reference} → pending`
    );
    return { status: 'pending', confirmedAmount: null };

  } catch (err) {
    if (err.name === 'AbortError') {
      console.warn(`[MaishaPay] checkStatus — timeout — ref=${reference} → pending`);
    } else {
      console.warn(`[MaishaPay] checkStatus — erreur réseau/parsing — ref=${reference} → pending`);
    }
    return { status: 'pending', confirmedAmount: null };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Valide et parse un webhook MaishaPay entrant.
 *
 * IMPORTANT : MaishaPay ne signe pas les webhooks (pas de HMAC documenté).
 * Authentification via token secret dans ?t= comparé en temps constant (timingSafeEqual).
 *
 * Le statut du body est NON FIABLE (pas signé) — on renvoie UNIQUEMENT la référence.
 * Le serveur DOIT appeler checkStatus() pour connaître le vrai statut.
 *
 * @param {object} body       - Corps JSON parsé du webhook
 * @param {string} queryToken - Valeur du ?t= dans l'URL de callback
 * @returns {{ valid:boolean, reference?:string|null }}
 */
function parseWebhook(body, queryToken) {
  // Rejeter immédiatement si queryToken n'est pas une string
  if (typeof queryToken !== 'string') {
    return { valid: false };
  }

  const cfg = getConfig('MAISHAPAY_WEBHOOK_TOKEN');

  let valid = false;
  try {
    const expected = Buffer.from(cfg.webhookToken, 'utf8');
    const received = Buffer.from(queryToken, 'utf8');
    // timingSafeEqual exige des buffers de même longueur —
    // la condition évite l'exception sans révéler la longueur attendue.
    if (expected.length > 0 && expected.length === received.length) {
      valid = timingSafeEqual(expected, received);
    }
  } catch {
    valid = false;
  }

  if (!valid) return { valid: false };

  const reference = body?.originatingTransactionId;
  if (!reference || typeof reference !== 'string' || reference.trim() === '') {
    return { valid: true, reference: null };
  }

  // NE PAS renvoyer body.transactionStatus — le body n'est pas signé (pas de HMAC).
  // Le serveur devra appeler checkStatus(reference) pour connaître le vrai statut.
  return { valid: true, reference: reference.trim() };
}

/**
 * Génère une signature HMAC-SHA256 liée à une transaction pour l'URL de retour carte.
 * Évite d'exposer le jeton webhook brut dans l'URL du navigateur.
 */
function signCardCallback(transactionId, secretOverride) {
  const secret = secretOverride || getConfig('MAISHAPAY_WEBHOOK_TOKEN').webhookToken;
  return createHmac('sha256', secret)
    .update(`card_cb:${String(transactionId || '').trim()}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Vérifie en temps constant la signature d'un retour carte.
 */
function verifyCardCallbackSignature(transactionId, signature, secretOverride) {
  if (typeof signature !== 'string' || !transactionId) return false;
  const cleanSig = signature.split(/[/?]/)[0].trim();
  if (!cleanSig) return false;
  try {
    const expected = Buffer.from(signCardCallback(transactionId, secretOverride), 'utf8');
    const received = Buffer.from(cleanSig, 'utf8');
    return expected.length > 0 && expected.length === received.length && timingSafeEqual(expected, received);
  } catch {
    return false;
  }
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  initiatePayment,
  initiateCardPayment,
  checkStatus,
  parseWebhook,
  signCardCallback,
  verifyCardCallbackSignature,
  normalizePhone,
  mapProvider,
  mapCardBrand,
  validateAmount,
  buildReference,
  formatAmount,
  isValidReference,
};
