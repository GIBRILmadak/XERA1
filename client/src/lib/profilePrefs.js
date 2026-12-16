/** Préférences d’apparence et de confidentialité du profil. */
export const PROFILE_THEMES = {
  xera: { label: 'XERA1', accent: '#ffffff', secondary: '#ffffff' },
  aurora: { label: 'Aurora', accent: '#14b8a6', secondary: '#8b5cf6' },
  ember: { label: 'Ember', accent: '#f97316', secondary: '#ef4444' },
  ocean: { label: 'Ocean', accent: '#38bdf8', secondary: '#2563eb' },
  mono: { label: 'Mono', accent: '#e5e7eb', secondary: '#71717a' },
};

/** Cadres animés autour de la photo, réservés à Pro et Elite. */
export const PROFILE_FRAMES = [
  ['none', 'Sans cadre'],
  ['or', 'Or'],
  ['nebuleuse', 'Nébuleuse'],
  ['braise', 'Braise'],
  ['emeraude', 'Émeraude'],
];

/** Réseaux proposés par l'ancienne interface (clés de users.social_links). */
export const SOCIALS = [
  ['site', 'Site web', 'https://…'],
  ['email', 'E-mail public', 'vous@exemple.com'],
  ['linkedin', 'LinkedIn', 'linkedin.com/in/…'],
  ['github', 'GitHub', 'github.com/…'],
  ['twitter', 'X (Twitter)', '@pseudo'],
  ['instagram', 'Instagram', '@pseudo'],
  ['tiktok', 'TikTok', '@pseudo'],
  ['youtube', 'YouTube', 'youtube.com/@…'],
  ['facebook', 'Facebook', 'facebook.com/…'],
  ['twitch', 'Twitch', 'twitch.tv/…'],
  ['discord', 'Discord', 'pseudo ou lien'],
  ['snapchat', 'Snapchat', 'pseudo'],
  ['spotify', 'Spotify', 'lien'],
  ['reddit', 'Reddit', 'u/…'],
  ['pinterest', 'Pinterest', 'pinterest.com/…'],
];

const pick = (v, list, d) => (list.includes(v) ? v : d);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : d);

export function profileBaseColor(uiTheme = 'dark') {
  return uiTheme === 'light' ? '#000000' : '#ffffff';
}

export function profileBaseBorder(uiTheme = 'dark') {
  return uiTheme === 'light' ? '#000000' : '#666666';
}

export function getProfileThemeColors(theme, uiTheme = 'dark') {
  const selectedTheme = PROFILE_THEMES[theme] ? theme : 'xera';
  const preset = PROFILE_THEMES[selectedTheme];
  if (selectedTheme !== 'xera') return preset;
  const base = profileBaseColor(uiTheme);
  return { ...preset, accent: base, secondary: base };
}

export function hasProfileColors(appearance, uiTheme = 'dark') {
  if (!appearance?.enabled) return false;
  const base = profileBaseColor(uiTheme);
  return String(appearance.accent || '').toLowerCase() !== base
    || String(appearance.secondary || '').toLowerCase() !== base;
}

export function normalizePrefs(raw = {}, { allowAdvanced = true, allowPro = true, uiTheme = 'dark' } = {}) {
  const ap = raw?.appearance || {};
  const pr = raw?.privacy || {};
  const enabled = allowAdvanced
    && ap.enabled !== false
    && ap.customizationEnabled !== false;
  const activeAppearance = enabled ? ap : {};
  const theme = enabled && PROFILE_THEMES[activeAppearance.theme] ? activeAppearance.theme : 'xera';
  const preset = getProfileThemeColors(theme, uiTheme);
  const storedAccent = String(activeAppearance.accent || '').toLowerCase();
  const storedSecondary = String(activeAppearance.secondary || '').toLowerCase();
  const legacyXeraPalettes = [
    ['#10b981', '#f59e0b'],
    ['#8b5cf6', '#a78bfa'],
    ['#ffffff', '#ffffff'],
    ['#000000', '#000000'],
  ];
  const usesBaseXeraColors = theme === 'xera' && (
    (!storedAccent && !storedSecondary)
    || legacyXeraPalettes.some(([accent, secondary]) => storedAccent === accent && storedSecondary === secondary)
  );
  const base = profileBaseColor(uiTheme);
  return {
    ...(raw || {}),
    appearance: {
      enabled,
      theme,
      accent: enabled ? (usesBaseXeraColors ? base : hex(activeAppearance.accent, preset.accent)) : base,
      secondary: enabled ? (usesBaseXeraColors ? base : hex(activeAppearance.secondary, preset.secondary)) : base,
      layout: enabled ? pick(activeAppearance.layout, ['balanced', 'showcase', 'compact'], 'balanced') : 'balanced',
      bannerStyle: enabled ? pick(activeAppearance.bannerStyle, ['cover', 'contain', 'soft'], 'cover') : 'cover',
      panelStyle: enabled ? pick(activeAppearance.panelStyle, ['glass', 'solid', 'minimal'], 'glass') : 'glass',
      githubGraphStyle: enabled ? pick(activeAppearance.githubGraphStyle, ['square', 'rounded', 'compact'], 'square') : 'square',
      frame: enabled && allowPro ? pick(activeAppearance.frame, PROFILE_FRAMES.map(([key]) => key), 'none') : 'none',
    },
    privacy: {
      visibility: pick(pr.visibility, ['public', 'followers', 'private'], 'public'),
      discoverable: pr.discoverable !== false,
      showStats: pr.showStats !== false,
      showSocials: pr.showSocials !== false,
      showActivity: pr.showActivity !== false,
      githubGraphVisible: pr.githubGraphVisible !== false,
      allowMessages: pick(pr.allowMessages, ['everyone', 'followers', 'none'], 'everyone'),
    },
  };
}

function channelToLinear(value) {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function hexLuminance(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(String(value || ''));
  if (!match) return 0;
  const hex = match[1];
  const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
  return 0.2126 * channelToLinear(rgb[0]) + 0.7152 * channelToLinear(rgb[1]) + 0.0722 * channelToLinear(rgb[2]);
}

export function contrastRatio(a, b) {
  const lumA = hexLuminance(a);
  const lumB = hexLuminance(b);
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

export function safeProfileAccent(value, theme = 'dark') {
  const match = /^#([0-9a-f]{6})$/i.exec(String(value || ''));
  if (!match) return theme === 'light' ? '#111111' : '#ffffff';

  const target = theme === 'light' ? '#ffffff' : '#050505';
  if (contrastRatio(value, target) >= 4.5) return value;

  const rgb = [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16));
  const destination = theme === 'light' ? [0, 0, 0] : [255, 255, 255];
  for (let step = 1; step <= 100; step += 1) {
    const amount = step / 100;
    const mixed = rgb.map((channel, index) => Math.round(channel + (destination[index] - channel) * amount));
    const candidate = `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    if (contrastRatio(candidate, target) >= 4.5) return candidate;
  }
  return theme === 'light' ? '#111111' : '#ffffff';
}

/** Lien cliquable pour un réseau (ou null). */
export function socialHref(key, value) {
  const v = String(value || '').trim();
  if (!v) return null;
  if (key === 'email') return `mailto:${v}`;
  if (/^https?:\/\//i.test(v)) return v;
  const handle = v.replace(/^@/, '');
  const base = {
    twitter: 'https://x.com/',
    instagram: 'https://instagram.com/',
    tiktok: 'https://tiktok.com/@',
    github: 'https://github.com/',
    snapchat: 'https://snapchat.com/add/',
    reddit: 'https://reddit.com/user/',
  }[key];
  if (base && !v.includes('.')) return base + handle.replace(/^u\//, '');
  return `https://${v.replace(/^\/+/, '')}`;
}
