/**
 * Langue de l'application : français ou anglais.
 *
 * Les textes s'écrivent en français dans le code. Au moment de la construction,
 * client/i18n-plugin.mjs entoure d'un appel à t() ceux qui ont une traduction
 * dans src/locales/en.json. Rien n'est à importer dans les pages.
 *
 * Choix : celui fait dans les Réglages, sinon la langue du navigateur ou du
 * téléphone (le français ou l'anglais cité en premier), sinon l'anglais.
 */
export const LANG_KEY = 'xera1-lang';

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** 'auto', 'fr' ou 'en'. */
export function langPreference() {
  const saved = read(LANG_KEY);
  if (saved === 'fr' || saved === 'en') return saved;
  // Ancien réglage : « fr » y était écrit d'office, seul « en » était un choix.
  return !saved && read('rize_lang') === 'en' ? 'en' : 'auto';
}

export function detectLang(languages = [], userAgent = '') {
  // Les moteurs de recherche indexent la version d'origine.
  if (/bot\b|crawler|spider|facebookexternalhit|lighthouse/i.test(userAgent)) return 'fr';
  for (const language of languages) {
    const code = String(language || '').toLowerCase().slice(0, 2);
    if (code === 'fr' || code === 'en') return code;
  }
  return languages.length ? 'en' : 'fr';
}

function currentLang() {
  const preference = langPreference();
  if (preference !== 'auto') return preference;
  if (typeof navigator === 'undefined') return 'fr';
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean);
  return detectLang(languages, navigator.userAgent);
}

export const lang = currentLang();
export const locale = lang === 'en' ? 'en-GB' : 'fr-FR';

let dictionary = null;

/** À attendre avant de charger l'application : certains textes sont lus dès l'import. */
export async function loadLanguage() {
  document.documentElement.lang = lang;
  if (lang !== 'en') return;
  try {
    dictionary = (await import('../locales/en.json')).default;
  } catch {
    document.documentElement.lang = 'fr'; // hors connexion : l'application reste utilisable
    return;
  }
  document.title = 'XERA1 | Track your progress';
  document.querySelector('meta[name="description"]')?.setAttribute('content', 'XERA1: show the progress of your projects, day after day. Milestones, proofs, wins and obstacles.');
}

export function t(text, ...values) {
  const result = dictionary?.[text] ?? text.replace(/^\w+\.jsx?\|/, '');
  return values.length ? result.replace(/\{(\d+)\}/g, (_, index) => String(values[index])) : result;
}

// Messages du serveur qui contiennent une valeur.
const PATTERNS = [
  [/^Votre compte est suspendu jusqu'au (\S+)\..*/, 'Your account is suspended until $1. You can read and contest this decision in Settings.'],
  [/^Le retrait minimum est de (\S+) USD\.$/, 'The minimum withdrawal is $1 USD.'],
  [/^Le montant minimum de retrait est de (\S+) USD\.$/, 'The minimum withdrawal is $1 USD.'],
  [/^Vous devez conserver au moins (\S+) USD sur votre compte\. Montant maximum retirable : (.+)\.$/, 'You must keep at least $1 USD in your account. Maximum withdrawal: $2.'],
];

/** Texte venu du serveur ou de la base de données : traduit s'il est connu. */
export function translateMessage(text) {
  if (!dictionary || typeof text !== 'string') return text;
  const value = text.trim();
  if (dictionary[value]) return dictionary[value];
  const pattern = PATTERNS.find(([french]) => french.test(value));
  return pattern ? value.replace(...pattern) : text;
}

/** Marque des textes à garder tels quels dans la base ; à l'écran, passer par translateMessage. */
export const untranslated = (value) => value;

/** Traduit un morceau de page écrit en HTML (fenêtre de paiement). */
export function translateElement(root) {
  if (!dictionary) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { nodeValue } = walker.currentNode;
    const key = nodeValue.trim().replace(/\s+/g, ' ');
    if (dictionary[key]) walker.currentNode.nodeValue = nodeValue.replace(nodeValue.trim(), () => dictionary[key]);
  }
  for (const element of root.querySelectorAll('[placeholder], [aria-label], [title]')) {
    for (const name of ['placeholder', 'aria-label', 'title']) {
      const value = element.getAttribute(name);
      if (dictionary[value]) element.setAttribute(name, dictionary[value]);
    }
  }
}

/** L'application se recharge : tous les textes et toutes les dates changent d'un coup. */
export function setLangPreference(value) {
  try {
    if (value === 'fr' || value === 'en') localStorage.setItem(LANG_KEY, value);
    else localStorage.setItem(LANG_KEY, 'auto');
    localStorage.removeItem('rize_lang');
  } catch {
    return;
  }
  window.location.reload();
}
