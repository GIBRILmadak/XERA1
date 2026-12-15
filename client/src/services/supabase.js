import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

// Dans l'APK, window.location.origin vaut https://localhost. Les liens de
// confirmation et de récupération reviennent donc par le schéma natif XERA1.
export const NATIVE_AUTH_CALLBACK = 'com.xera.app://auth-callback';
export const AUTH_RETURN_BASE = Capacitor.isNativePlatform() ? 'https://xera1.xyz' : window.location.origin;
export const PENDING_GOOGLE_CONSENT_KEY = 'xera-google-account-consent-v1';
export const PENDING_NATIVE_REDIRECT_KEY = 'xera-native-auth-redirect-v1';

function safeInternalRedirect(value) {
  const path = String(value || '/');
  if (!path.startsWith('/')) return '/';
  try {
    const destination = new URL(path, 'https://xera1.xyz');
    return destination.origin === 'https://xera1.xyz'
      ? `${destination.pathname}${destination.search}${destination.hash}`
      : '/';
  } catch {
    return '/';
  }
}

export function passwordRecoveryRedirectUrl() {
  return Capacitor.isNativePlatform()
    ? NATIVE_AUTH_CALLBACK
    : `${AUTH_RETURN_BASE}/connexion?mode=nouveau`;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://ssbuagqwjptyhavinkxg.supabase.co";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_o7_j9WXXd96YKXa-fmfs1Q_OEwNTh1M";
// Identifiant OAuth public du même client Google que celui configuré dans Supabase.
// La valeur peut être remplacée par variable de build si le client change.
const GOOGLE_WEB_CLIENT_ID = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || "424696440830-pm0i2gq0p4um890s53mmg9on5jfog07m.apps.googleusercontent.com";


const rememberMeRaw = localStorage.getItem("rize-remember-me");
const rememberMe = rememberMeRaw === null ? true : rememberMeRaw === "true";

/** Émis après chaque écriture réussie : l'application demande alors l'envoi des push. */
export const SUPABASE_WRITE_EVENT = 'xera:supabase-write';

async function fetchAndAnnounce(url, options) {
  const response = await fetch(url, options);
  const method = String(options?.method || 'GET').toUpperCase();
  if (response.ok && method !== 'GET' && method !== 'HEAD') {
    window.dispatchEvent(new CustomEvent(SUPABASE_WRITE_EVENT, { detail: { url: String(url), method } }));
  }
  return response;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: rememberMe ? window.localStorage : window.sessionStorage,
    persistSession: true,
    autoRefreshToken: true,
    // L'APK reprend la session avec un code temporaire via le deep link XERA1.
    // Les jetons ne transitent donc pas dans le fragment d'URL visible dans Chrome.
    flowType: Capacitor.isNativePlatform() ? 'pkce' : 'implicit',
  },
  global: { fetch: fetchAndAnnounce },
});

// =========================================================
//  AUTHENTIFICATION
// =========================================================

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const passwordPolicyOk = (password) =>
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password);
let nativeGooglePluginPromise;

async function loadNativeGooglePlugin() {
  if (!nativeGooglePluginPromise) {
    nativeGooglePluginPromise = (async () => {
      const { SocialLogin } = await import('@capgo/capacitor-social-login');
      const iosClientId = String(import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID || '').trim();
      if (Capacitor.getPlatform() === 'ios' && !iosClientId) {
        throw new Error('La connexion Google native iOS doit encore être configurée. Connecte-toi avec ton adresse e-mail en attendant.');
      }
      await SocialLogin.initialize({
        google: {
          webClientId: GOOGLE_WEB_CLIENT_ID,
          ...(Capacitor.getPlatform() === 'ios' ? { iOSClientId: iosClientId, iOSServerClientId: GOOGLE_WEB_CLIENT_ID } : {}),
          mode: 'online',
        },
      });
      return SocialLogin;
    })().catch((error) => {
      nativeGooglePluginPromise = null;
      throw error;
    });
  }
  return nativeGooglePluginPromise;
}

export function buildAuthProfileData(user) {
  if (!user) return {};
  const emailPrefix = String(user?.email || "").split("@")[0] || "Utilisateur";
  const name =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.display_name ||
    user?.user_metadata?.username ||
    emailPrefix;
  return {
    name,
    account_type: user?.user_metadata?.account_type || "personal",
    account_subtype: user?.user_metadata?.account_subtype || "personal",
    avatar: user?.user_metadata?.avatar_url || user?.user_metadata?.picture || null,
  };
}

export async function checkAuth() {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (session) {
      const authUser = session.user;
      try {
        const { data: profile } = await supabase
          .from("users")
          .select("*")
          .eq("id", authUser.id)
          .single();
        if (profile) return profile;
      } catch (_) {}

      // Fallback: upsert minimal profile then return auth user
      const profileData = buildAuthProfileData(authUser);
      await upsertUserProfile(authUser.id, profileData);
      return authUser;
    }
  } catch (e) {
    console.error("checkAuth error:", e);
  }
  return null;
}

export async function signIn(email, password) {
  const safeEmail = normalizeEmail(email);
  if (!isValidEmail(safeEmail)) return { success: false, error: "Adresse email invalide." };
  if (!password || password.length < 8) return { success: false, error: "Mot de passe invalide." };
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email: safeEmail, password });
    if (error) return { success: false, error: "Email ou mot de passe incorrect, ou compte non confirmé.", code: error.code };
    return { success: true, data: data.user, session: data.session };
  } catch (error) {
    return { success: false, error: "Erreur de connexion." };
  }
}

export async function signUp(email, password, username, metadata = {}) {
  const safeEmail = normalizeEmail(email);
  const safeUsername = String(username || "").trim().toLowerCase().replace(/\s+/g, "-");
  if (!isValidEmail(safeEmail)) return { success: false, error: "Adresse email invalide." };
  if (!safeUsername || safeUsername.length < 3) return { success: false, error: "Nom d'utilisateur invalide." };
  if (!passwordPolicyOk(password)) return { success: false, error: "Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre." };
  if (metadata.accepted_terms !== true || metadata.accepted_privacy !== true) {
    return { success: false, error: "Vous devez accepter les CGU et la Politique de confidentialité pour créer un compte." };
  }
  try {
    const { data, error } = await supabase.auth.signUp({
      email: safeEmail,
      password,
      options: {
        data: { username: safeUsername, ...metadata },
        emailRedirectTo: Capacitor.isNativePlatform() ? NATIVE_AUTH_CALLBACK : `${AUTH_RETURN_BASE}/connexion`,
      },
    });
    if (error) return { success: false, error: "Impossible de créer le compte.", code: error.code };
    return { success: true, data: data.user, session: data.session };
  } catch (error) {
    return { success: false, error: "Erreur lors de l'inscription." };
  }
}

export async function signOut() {
  await supabase.auth.signOut();
  localStorage.removeItem("rize-remember-me");
}

/**
 * Connexion Google.
 * - Web : OAuth web classique.
 * - Mobile natif : Credential Manager affiche le sélecteur système Google, puis
 *   Supabase échange directement l'ID token sans ouvrir le navigateur.
 */
export async function signInWithGoogle(consent, redirectPath = '/') {
  if (consent?.accepted_terms !== true || consent?.accepted_privacy !== true) {
    return { data: null, error: new Error("Vous devez accepter les CGU et la Politique de confidentialité.") };
  }
  if (!Capacitor.isNativePlatform()) {
    return supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${AUTH_RETURN_BASE}${safeInternalRedirect(redirectPath)}` },
    });
  }
  // L'APK Android utilise le sélecteur de comptes natif. iOS conserve le flux
  // OAuth Safari sécurisé jusqu'à ce que l'identifiant OAuth iOS soit configuré.
  if (Capacitor.getPlatform() === 'ios' && !import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID) {
    const safeRedirect = safeInternalRedirect(redirectPath);
    localStorage.setItem(PENDING_NATIVE_REDIRECT_KEY, safeRedirect);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
    });
    if (error || !data?.url) {
      localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
      return { data, error: error || new Error('Adresse Google invalide') };
    }
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: data.url, presentationStyle: 'popover' });
      return { data, error: null };
    } catch (openError) {
      localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
      return { data: null, error: openError };
    }
  }
  try {
    const SocialLogin = await loadNativeGooglePlugin();

    const rawNonce = globalThis.crypto?.randomUUID?.();
    if (!rawNonce || !globalThis.crypto?.subtle) throw new Error('La connexion sécurisée Google n’est pas disponible sur cet appareil.');
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
    const nonce = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const response = await SocialLogin.login({
      provider: 'google',
      options: { nonce, style: 'standard', filterByAuthorizedAccounts: false },
    });
    const idToken = response?.result?.responseType === 'online' ? response.result.idToken : null;
    if (!idToken) throw new Error('Google n’a pas fourni de jeton de connexion. Réessaie ou utilise ton adresse e-mail.');

    return await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: rawNonce });
  } catch (nativeError) {
    return { data: null, error: nativeError };
  }
}

/**
 * Termine la connexion quand Android rouvre l'appli sur com.xera.app://auth-callback.
 * Supabase renvoie les jetons dans le fragment (#access_token=…&refresh_token=…),
 * ou un code (?code=…) si le flux PKCE est utilisé.
 */
export async function handleNativeAuthCallback(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return { handled: false };
  }
  if (parsed.protocol !== 'com.xera.app:' || parsed.hostname !== 'auth-callback') return { handled: false };
  const params = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  parsed.searchParams.forEach((v, k) => params.set(k, v));
  const isRecovery = params.get('next') === 'reset' || params.get('type') === 'recovery';
  // Android ferme seul l'onglet de connexion quand le lien profond réouvre
  // l'activité. Browser.close() peut relancer le dernier Custom Tab et laisser
  // Chrome afficher ERR_UNKNOWN_URL_SCHEME. Sur iOS, le contrôleur reste ouvert.
  if (Capacitor.getPlatform() === 'ios') try {
    const { Browser } = await import("@capacitor/browser");
    await Browser.close();
  } catch {
    /* navigateur déjà fermé */
  }
  const errorText = params.get("error_description") || params.get("error");
  if (errorText) {
    localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
    return { handled: true, error: errorText.replace(/\+/g, " ") };
  }
  if (params.get("code")) {
    const { error } = await supabase.auth.exchangeCodeForSession(params.get("code"));
    if (error) {
      localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
      return { handled: true, error: error.message };
    }
    const next = isRecovery ? 'reset' : safeInternalRedirect(localStorage.getItem(PENDING_NATIVE_REDIRECT_KEY));
    localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
    return { handled: true, next };
  }
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) {
    localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
    return { handled: true, error: "Réponse de connexion incomplète." };
  }
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  if (error) {
    localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
    return { handled: true, error: error.message };
  }
  const next = isRecovery ? 'reset' : safeInternalRedirect(localStorage.getItem(PENDING_NATIVE_REDIRECT_KEY));
  localStorage.removeItem(PENDING_NATIVE_REDIRECT_KEY);
  return { handled: true, next };
}

// =========================================================
//  DATABASE
// =========================================================

export async function upsertUserProfile(userId, profileData) {
  try {
    const normalized = { ...profileData };
    if ('profilePreferences' in normalized) { normalized.profile_preferences = normalized.profilePreferences; delete normalized.profilePreferences; }
    if ('socialLinks' in normalized) { normalized.social_links = normalized.socialLinks; delete normalized.socialLinks; }
    const { data, error } = await supabase.from("users").upsert({ id: userId, ...normalized, updated_at: new Date().toISOString() }).select().single();
    if (error) throw error;
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function getUserProfile(userId) {
  try {
    const { data, error } = await supabase.from("users").select("*").eq("id", userId).single();
    if (error) throw error;
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function getUserContent(userId) {
  try {
    const { data, error } = await supabase
      .from("content")
      .select("*, arcs(id,title,status,user_id,stage_level,opportunity_intents), projects(id,name)")
      .eq("user_id", userId)
      .order("day_number", { ascending: false });
    if (error) throw error;
    return { success: true, data: data || [] };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function getFollowerCount(userId) {
  try {
    const { count, error } = await supabase.from("followers").select("*", { count: "exact", head: true }).eq("following_id", userId);
    if (error) throw error;
    return count || 0;
  } catch (_) { return 0; }
}

export async function getFollowingCount(userId) {
  try {
    const { count, error } = await supabase.from("followers").select("*", { count: "exact", head: true }).eq("follower_id", userId);
    if (error) throw error;
    return count || 0;
  } catch (_) { return 0; }
}

// =========================================================
//  HELPERS - ACCOUNT TYPE
// =========================================================

const PRO_TYPES = ["community","enterprise","company","pro","communauté","entreprise","institution","organization","organisation","org","team","recruiter","investor","partner","professional"];

export function isProAccountType(accountType, accountSubtype) {
  const values = [accountType, accountSubtype].filter(Boolean).map((v) => String(v).trim().toLowerCase());
  return values.some((v) => PRO_TYPES.includes(v));
}

export function isProUser(user) {
  if (!user) return false;
  const type = user.account_type || user.user_metadata?.account_type;
  const subtype = user.account_subtype || user.user_metadata?.account_subtype;
  const plan = String(user.plan || user.subscription_tier || user.role || type || user.user_metadata?.plan || "").trim().toLowerCase();
  return user.is_pro === true || user.isPro === true || plan === "pro" || plan === "elite" || isProAccountType(type, subtype);
}
