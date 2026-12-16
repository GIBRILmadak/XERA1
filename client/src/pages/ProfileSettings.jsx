import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import MediaPicker from '../components/MediaPicker';
import AvatarGallery from '../components/AvatarGallery';
import SocialIcon from '../components/SocialIcon';
import LocationSearch from '../components/LocationSearch';
import GiphyPicker from '../components/GiphyPicker';
import { Avatar, Button, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { langPreference, setLangPreference } from '../lib/i18n';
import { supabase } from '../services/supabase';
import { apiFetch } from '../services/api';
import { updateProfile } from '../services/data';
import { setBlocked } from '../services/dm';
import { USER_BADGE_COLUMNS, fataBadge, verificationBadge } from '../services/badges';
import { useBadgeSets } from '../components/Badges';
import { canUseAdvancedProfileCustomization, canUseProfileGifs, canUseProStyle, isGifProfileMediaUrl } from '../lib/planEntitlements';
import { DEMO } from '../services/demo';
import { getProfileThemeColors, hasProfileColors, profileBaseBorder, PROFILE_FRAMES, PROFILE_THEMES, SOCIALS, normalizePrefs, safeProfileAccent } from '../lib/profilePrefs';
import { defaultLocationVisibility, locationFieldsForSave } from '../lib/profileLocation';

const SECTIONS = [
  ['identity', 'badge', 'Identité'],
  ['location', 'location_on', 'Localisation'],
  ['role', 'work', 'Type de compte'],
  ['socials', 'link', 'Réseaux'],
  ['appearance', 'palette', 'Apparence'],
  ['privacy', 'lock', 'Confidentialité'],
  ['preferences', 'tune', 'Préférences'],
  ['verification', 'workspace_premium', 'Badges XERA1'],
  ['blocked', 'block', 'Bloqués'],
];

const ROLES = [
  ['fan', 'Fan', 'Je suis les bâtisseurs et leurs projets.', 'favorite'],
  ['recruiter', 'Recruteur', 'Je cherche des talents à recruter.', 'person_search'],
  ['investor', 'Investisseur', 'Je repère des projets à financer.', 'trending_up'],
];

const EXTERNAL_TOOLS = [
  ['discord', 'Discord', 'Liez votre compte. XERA1 ne lit aucun message ni salon.'],
  ['gitlab', 'GitLab', 'Seuls les commits de dépôts publics sont synchronisés.'],
  ['linear', 'Linear', 'Les tâches qui vous sont assignées restent privées par défaut.'],
  ['notion', 'Notion', 'Seules les pages accessibles à votre intégration sont synchronisées.'],
  ['google-cloud', 'Google Cloud', 'Les métadonnées des projets accessibles sont synchronisées.'],
];

function Toggle({ label, hint, value, onChange, disabled = false }) {
  return (
    <button type="button" className="list-item" disabled={disabled} onClick={() => onChange(!value)} style={{ padding: '12px 4px' }}>
      <span className="grow">
        <span className="title" style={{ display: 'block', whiteSpace: 'normal' }}>{label}</span>
        {hint && <span className="sub" style={{ whiteSpace: 'normal' }}>{hint}</span>}
      </span>
      <span className={`switch${value ? ' is-on' : ''}`} role="switch" aria-checked={value} />
    </button>
  );
}

function Choice({ options, value, onChange }) {
  return (
    <div className="tabs" style={{ flexWrap: 'wrap' }}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className={`tab${value === v ? ' is-active' : ''}`} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export default function ProfileSettings() {
  const { user, setUser, signOut } = useAuth();
  const badgeSets = useBadgeSets();
  const { toast, theme: uiTheme } = useUi();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get('tab');
    return SECTIONS.some(([key]) => key === asked) ? asked : 'identity';
  });
  const [giphyTarget, setGiphyTarget] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationLoaded, setLocationLoaded] = useState(DEMO);
  const [locationSearchPending, setLocationSearchPending] = useState(false);
  const [githubConnected, setGithubConnected] = useState(null);
  const [githubConnectBusy, setGithubConnectBusy] = useState(false);
  const [githubStatusError, setGithubStatusError] = useState('');
  const [externalConnections, setExternalConnections] = useState([]);
  const [externalConnectBusy, setExternalConnectBusy] = useState('');
  const [blocked, setBlockedList] = useState(null);
  const [vreq, setVreq] = useState(null);
  const userId = user?.id;
  const advancedCustomizationEnabled = canUseAdvancedProfileCustomization(user);
  const proStyle = canUseProStyle(user);

  useEffect(() => {
    if (!userId || DEMO) return undefined;
    let active = true;
    apiFetch('/api/auth/status')
      .then(({ connections }) => {
        if (active) {
          setExternalConnections(connections || []);
          setGithubConnected((connections || []).some((connection) => connection.tool === 'github' && connection.status === 'active'));
        }
      })
      .catch((error) => {
        if (active) setGithubStatusError(error.message || 'État GitHub indisponible.');
      });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tool = params.get('tool');
    const label = EXTERNAL_TOOLS.find(([id]) => id === tool)?.[1] || (tool === 'github' ? 'GitHub' : null);
    if (params.get('connection') === 'success' && label) {
      toast('success', `${label} connecté`, tool === 'github' ? 'Votre calendrier de contributions est prêt.' : 'Votre compte externe est relié.');
      navigate('/reglages/profil', { replace: true });
    }
  }, [location.search, navigate, toast]);

  useEffect(() => {
    if (!user) return;
    const rawPrefs = user.profile_preferences || {};
    const rawAppearance = rawPrefs.appearance || {};
    const normalized = normalizePrefs(rawPrefs, { allowAdvanced: advancedCustomizationEnabled, uiTheme });
    const savedEnabled = rawAppearance.enabled !== false
      && rawAppearance.customizationEnabled !== false;
    setF({
      name: user.name || '',
      title: user.title || '',
      bio: user.bio || '',
      location_city: user.location_city || '',
      location_province: user.location_province || '',
      location_country: user.location_country || '',
      location_visible: defaultLocationVisibility(user.location_visible),
      avatar: user.avatar ? { url: user.avatar } : null,
      banner: user.banner ? { url: user.banner } : null,
      account_subtype: ['recruiter', 'investor'].includes(String(user.account_subtype || '').toLowerCase()) ? String(user.account_subtype).toLowerCase() : 'fan',
      social_links: { ...(user.social_links || {}) },
      prefs: {
        ...normalized,
        appearance: {
          ...normalized.appearance,
          ...rawAppearance,
          enabled: advancedCustomizationEnabled ? savedEnabled : false,
        },
      },
      email_reminder_enabled: user.email_reminder_enabled !== false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!userId) return undefined;
    if (DEMO) {
      setLocationLoaded(true);
      return undefined;
    }
    let active = true;
    setLocationLoaded(false);
    supabase
      .from('profile_locations')
      .select('city, province, country, visible')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) throw error;
        if (data) {
          setF((current) => current ? {
            ...current,
            location_city: data.city || '',
            location_province: data.province || '',
            location_country: data.country || '',
            location_visible: defaultLocationVisibility(data.visible),
          } : current);
        }
        setLocationLoaded(true);
      })
      .catch((error) => {
        if (active) toast('error', 'Préférence de localisation indisponible', error.message || 'Réessayez dans un instant.');
      });
    return () => {
      active = false;
    };
  }, [userId, toast]);

  useEffect(() => {
    if (tab === 'blocked' && blocked === null && !DEMO) {
      supabase
        .from('user_blocks')
        .select(`blocked_user_id, created_at, users:blocked_user_id(${USER_BADGE_COLUMNS})`)
        .eq('blocker_id', user.id)
        .then(({ data }) => setBlockedList(data || []));
    }
    if (tab === 'verification' && vreq === null && !DEMO) {
      supabase.from('verification_requests').select('type, status, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).then(({ data }) => setVreq(data || []));
    }
  }, [tab, blocked, vreq, user.id]);

  const setPref = (group, key, value) => setF((x) => ({ ...x, prefs: { ...x.prefs, [group]: { ...x.prefs[group], [key]: value } } }));
  async function connectGitHub() {
    setGithubConnectBusy(true);
    try {
      const { authUrl } = await apiFetch('/api/auth/github/start', { method: 'POST' });
      if (!authUrl) throw new Error('URL de connexion GitHub manquante.');
      window.location.assign(authUrl);
    } catch (error) {
      toast('error', 'Connexion GitHub impossible', error.message);
      setGithubConnectBusy(false);
    }
  }

  async function connectExternalTool(tool) {
    setExternalConnectBusy(tool);
    try {
      const { authUrl } = await apiFetch(`/api/auth/${tool}/start`, { method: 'POST' });
      if (!authUrl) throw new Error('URL de connexion manquante.');
      window.location.assign(authUrl);
    } catch (error) {
      toast('error', 'Connexion impossible', error.message);
      setExternalConnectBusy('');
    }
  }

  async function save() {
    if (!locationLoaded) return toast('error', 'Préférence de localisation en cours de chargement', 'Réessayez dans un instant.');
    if (!f.name.trim()) return toast('error', 'Nom requis');
    setBusy(true);
    try {
      const socials = Object.fromEntries(Object.entries(f.social_links).map(([k, v]) => [k, String(v || '').trim()]).filter(([, v]) => v));
      const saved = await updateProfile(user.id, {
        name: f.name.trim(),
        title: f.title.trim() || null,
        bio: f.bio.trim() || null,
        ...locationFieldsForSave(f),
        avatar: f.avatar?.url || null,
        banner: f.banner?.url || null,
        account_subtype: f.account_subtype,
        social_links: socials,
        profile_preferences: advancedCustomizationEnabled
          ? f.prefs
          : {
              ...f.prefs,
              appearance: user.profile_preferences?.appearance || {},
            },
        email_reminder_enabled: f.email_reminder_enabled,
      });
      setUser((u) => ({ ...u, ...saved }));
      toast('success', 'Profil enregistré');
    } catch (e) {
      toast('error', 'Enregistrement impossible', e.message);
    } finally {
      setBusy(false);
    }
  }

  async function disableCustomization() {
    if (!advancedCustomizationEnabled || !f.prefs.appearance.enabled) return;
    setBusy(true);
    try {
      const currentPreferences = user.profile_preferences || {};
      const profilePreferences = {
        ...currentPreferences,
        appearance: {
          ...(currentPreferences.appearance || f.prefs.appearance),
          enabled: false,
        },
      };
      const saved = await updateProfile(user.id, { profile_preferences: profilePreferences });
      setUser((current) => ({ ...current, ...saved }));
      setF((current) => ({
        ...current,
        prefs: {
          ...current.prefs,
          appearance: { ...current.prefs.appearance, enabled: false },
        },
      }));
      toast('success', 'Apparence de base activée', 'La personnalisation est désactivée sur votre profil et dans l’application.');
    } catch (error) {
      toast('error', 'Désactivation impossible', error.message);
    } finally {
      setBusy(false);
    }
  }

  async function suggestCurrentLocation() {
    if (DEMO) return toast('info', 'Saisie manuelle', 'La suggestion automatique est disponible sur un compte connecté.');
    if (!navigator.geolocation) return toast('error', 'Géolocalisation indisponible', 'Saisissez votre ville et votre province manuellement.');
    setLocationBusy(true);
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          maximumAge: 300000,
          timeout: 12000,
        });
      });
      const response = await apiFetch('/api/app/location/reverse', {
        method: 'POST',
        body: {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        },
      });
      const suggestion = response.data || {};
      if (!suggestion.city && !suggestion.province) {
        throw new Error('Aucun pays, ville ou province trouvé. Vous pouvez saisir votre zone manuellement.');
      }
      setF((current) => ({
        ...current,
        location_city: suggestion.city || current.location_city,
        location_province: suggestion.province || current.location_province,
        location_country: suggestion.country || current.location_country,
      }));
      toast('success', 'Zone suggérée', 'Vérifiez le pays, la ville et la province, puis enregistrez votre profil.');
    } catch (error) {
      const code = error?.code ?? error?.body?.code;
      const message = code === 1
        ? 'Autorisez la localisation dans votre navigateur, ou saisissez votre zone manuellement.'
        : code === 2
          ? 'Votre position est indisponible. Vous pouvez saisir votre zone manuellement.'
          : code === 3
            ? 'La demande de position a expiré. Réessayez ou saisissez votre zone manuellement.'
            : error?.message || 'Impossible de suggérer votre zone pour le moment.';
      toast('error', 'Localisation non récupérée', message);
    } finally {
      setLocationBusy(false);
    }
  }

  async function requestVerification(type) {
    try {
      if (!DEMO) {
        const { error } = await supabase.from('verification_requests').insert({ user_id: user.id, type, status: 'pending' });
        if (error) throw error;
      }
      setVreq((l) => [{ type, status: 'pending', created_at: new Date().toISOString() }, ...(l || [])]);
      toast('success', 'Demande envoyée', 'L’équipe XERA1 va examiner votre profil.');
    } catch (e) {
      toast('error', 'Demande impossible', e.message);
    }
  }

  if (!f) return null;
  const customizationEnabled = advancedCustomizationEnabled && f.prefs.appearance.enabled !== false;
  const a = normalizePrefs(f.prefs, { allowAdvanced: customizationEnabled, uiTheme }).appearance;
  const hasColors = hasProfileColors(a, uiTheme);
  const profileBorder = profileBaseBorder(uiTheme);
  const previewAccent = hasColors ? a.accent : profileBorder;
  const ownedBadges = [verificationBadge(user, badgeSets), fataBadge(user, badgeSets)].filter(Boolean);
  const visibleVerificationRequests = (vreq || []).filter((request, index, requests) => (
    requests.findIndex((candidate) => candidate.type === request.type) === index
  ));
  const previewSecondary = hasColors ? a.secondary : profileBorder;
  const p = f.prefs.privacy;
  const profileGifsEnabled = canUseProfileGifs(user);
  const visibleAvatarMedia = profileGifsEnabled || !isGifProfileMediaUrl(f.avatar) ? f.avatar : null;
  const visibleBannerMedia = profileGifsEnabled || !isGifProfileMediaUrl(f.banner) ? f.banner : null;

  return (
    <>
      <TopBar back title="Modifier mon profil" actions={<Button size="sm" variant="primary" loading={busy} disabled={!locationLoaded || locationSearchPending || locationBusy} onClick={save}>Enregistrer</Button>} />
      <main className="main main--wide">
        <div className="ps-layout">
          <nav className="ps-nav chip-row" aria-label="Rubriques">
            {SECTIONS.map(([k, icon, label]) => (
              <button
                key={k}
                className={`chip${tab === k ? ' is-active' : ''}`}
                aria-current={tab === k ? 'page' : undefined}
                onClick={(event) => {
                  setTab(k);
                  event.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
                }}
              >
                <Icon name={icon} />
                {label}
              </button>
            ))}
          </nav>

          <section className="card card--pad stack ps-panel" key={tab}>
            {tab === 'identity' && (
              <>
                <div className="ps-identity-fields">
                  <div className="field"><label htmlFor="ps-name">Nom d’affichage</label><input id="ps-name" className="input" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                  <div className="field"><label htmlFor="ps-title">Titre / rôle</label><input id="ps-title" className="input" value={f.title} maxLength={80} placeholder="Ex. Développeuse mobile · Goma" onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
                  <div className="field"><label htmlFor="ps-bio">Bio</label><textarea id="ps-bio" className="textarea" value={f.bio} maxLength={400} onChange={(e) => setF({ ...f, bio: e.target.value })} /><span className="hint">{f.bio.length}/400</span></div>
                </div>
                <div
                  className={`ps-preview${hasColors ? ' has-profile-color' : ''}`}
                  role="group"
                  aria-label="Aperçu de votre profil"
                  style={{ '--pa': previewAccent, '--ps': previewSecondary, '--profile-base-border': profileBorder }}
                >
                  <Avatar user={{ name: f.name, avatar: visibleAvatarMedia?.url }} size={72} />
                  <strong>{f.name || 'Votre nom'}</strong>
                  <span className="muted">{f.title || 'Votre titre'}</span>
                  {f.location_visible && (f.location_city || f.location_province || f.location_country) && (
                    <span className="muted"><Icon name="location_on" size={15} /> {[f.location_city, f.location_province, f.location_country].filter(Boolean).join(', ')}</span>
                  )}
                  <div className={`ps-preview-banner is-${a.bannerStyle}`}>{visibleBannerMedia?.url && <img src={visibleBannerMedia.url} alt="" />}</div>
                </div>
                <div className="ps-two">
                  <div className="field">
                    <span className="field-label">Photo de profil</span>
                    <MediaPicker value={visibleAvatarMedia} onChange={(v) => setF({ ...f, avatar: v })} folder="avatars" label="Changer la photo" allowGif={profileGifsEnabled} imageOnly />
                    <Button size="sm" variant="ghost" className={profileGifsEnabled ? 'ps-giphy-picker-action' : 'ps-giphy-picker-action is-locked'} icon={profileGifsEnabled ? 'movie' : 'lock'} aria-haspopup={profileGifsEnabled ? 'dialog' : undefined} aria-expanded={profileGifsEnabled && giphyTarget === 'avatar'} onClick={() => profileGifsEnabled ? setGiphyTarget('avatar') : navigate('/abonnements?plan=medium&feature=profile_gifs')}>{profileGifsEnabled ? 'Choisir une photo de profil animée' : 'GIF animé · Medium+'}</Button>
                  </div>
                  <div className="field">
                    <span className="field-label">Bannière</span>
                    <MediaPicker value={visibleBannerMedia} onChange={(v) => setF({ ...f, banner: v })} folder="banners" label="Changer la bannière" allowGif={profileGifsEnabled} imageOnly />
                    <Button size="sm" variant="ghost" className={profileGifsEnabled ? 'ps-giphy-picker-action' : 'ps-giphy-picker-action is-locked'} icon={profileGifsEnabled ? 'movie' : 'lock'} aria-haspopup={profileGifsEnabled ? 'dialog' : undefined} aria-expanded={profileGifsEnabled && giphyTarget === 'banner'} onClick={() => profileGifsEnabled ? setGiphyTarget('banner') : navigate('/abonnements?plan=medium&feature=profile_gifs')}>{profileGifsEnabled ? 'Choisir une bannière animée' : 'GIF animé · Medium+'}</Button>
                  </div>
                </div>
                {!profileGifsEnabled && (
                  <p className="muted ps-gif-note">
                    La photo et la bannière sont gratuites pour tous. Les GIF animés sont réservés aux abonnés Medium, Pro ou Elite. <Link to="/abonnements">Découvrir les abonnements</Link>.
                  </p>
                )}
                <AvatarGallery value={visibleAvatarMedia?.url} onPick={(url) => setF({ ...f, avatar: { url, type: 'image' } })} />
              </>
            )}

            {tab === 'location' && (
              <div className="stack">
                <div>
                  <span className="field-label">Votre zone professionnelle</span>
                  <p className="muted" style={{ marginTop: 6, fontSize: 13 }}>
                    Ajoutez votre pays, votre ville et votre province. Les Pages Pro peuvent vous trouver dans cette zone lorsque l’affichage est activé.
                  </p>
                </div>
                <LocationSearch
                  value={{ city: f.location_city, province: f.location_province, country: f.location_country }}
                  onPendingChange={setLocationSearchPending}
                  disabled={locationBusy}
                  onSelect={(place) => setF((current) => ({
                    ...current,
                    location_city: place.city || '',
                    location_province: place.province || '',
                    location_country: place.country || '',
                  }))}
                  onClear={() => setF((current) => ({
                    ...current,
                    location_city: '',
                    location_province: '',
                    location_country: '',
                    location_visible: false,
                  }))}
                />
                <div className="row ps-location-actions">
                  <Button icon="my_location" loading={locationBusy} onClick={suggestCurrentLocation}>Utiliser ma position pour suggérer ma zone</Button>
                </div>
                <p className="muted" style={{ fontSize: 12, marginTop: -6 }}>
                  Après votre accord dans le navigateur, une position approximative est envoyée à OpenStreetMap pour suggérer votre zone. Les coordonnées GPS ne sont pas conservées.
                </p>
                <Toggle
                  label="Afficher mon pays, ma ville et ma province sur mon profil"
                  hint="Activée par défaut si aucune préférence n’est enregistrée. Cette option contrôle aussi les recherches régionales des Pages Pro. Vos coordonnées GPS ne sont jamais enregistrées."
                  value={f.location_visible}
                  onChange={(value) => {
                    if (value && !f.location_city.trim() && !f.location_province.trim() && !f.location_country.trim()) {
                      return toast('info', 'Ajoutez votre zone', 'Saisissez un pays, une ville ou une province avant de l’afficher.');
                    }
                    setF({ ...f, location_visible: value });
                  }}
                />
                <p className="muted" style={{ fontSize: 12 }}>
                  Suggestions par Photon à partir des données OpenStreetMap. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>© OpenStreetMap contributors</a>.
                </p>
              </div>
            )}

            {tab === 'role' && (
              <div className="ps-roles">
                {ROLES.map(([v, l, d, icon]) => (
                  <button key={v} type="button" className={`ps-role${f.account_subtype === v ? ' is-on' : ''}`} onClick={() => setF({ ...f, account_subtype: v })}>
                    <Icon name={icon} size={28} />
                    <strong>{l}</strong>
                    <span>{d}</span>
                  </button>
                ))}
                <p className="muted" style={{ fontSize: 13 }}>Les recruteurs et investisseurs voient le fil classé selon les signaux des projets (recrutement, investissement).</p>
              </div>
            )}

            {tab === 'socials' && (
              <div className="ps-two">
                {SOCIALS.map(([k, label, ph]) => (
                  <div key={k} className="field">
                    <label htmlFor={`so-${k}`} className="row" style={{ gap: 8 }}><SocialIcon name={k} size={22} /> {label}</label>
                    <input id={`so-${k}`} className="input" placeholder={ph} value={f.social_links[k] || ''} onChange={(e) => setF({ ...f, social_links: { ...f.social_links, [k]: e.target.value } })} />
                  </div>
                ))}
              </div>
            )}

            {tab === 'appearance' && (
              <>
                {!advancedCustomizationEnabled && (
                  <aside className="ps-premium-lock" role="note">
                    <div className="row">
                      <Icon name="workspace_premium" />
                      <strong className="grow">Personnalisation avancée · Medium et plus</strong>
                    </div>
                    <p className="muted">Choisissez vos couleurs, votre thème et la mise en page de votre profil avec un abonnement Medium, Pro ou Elite actif.</p>
                    <Link className="btn btn--sm" to="/abonnements">Découvrir les abonnements</Link>
                  </aside>
                )}
                <Toggle
                  label="Utiliser ma personnalisation de profil"
                  hint={advancedCustomizationEnabled
                    ? 'Active les couleurs, la mise en page et les cartes dans votre profil et sur toute votre application.'
                    : 'Indisponible sans un abonnement Medium, Pro ou Elite actif. Votre choix enregistré est conservé.'}
                  value={customizationEnabled}
                  onChange={(value) => setPref('appearance', 'enabled', value)}
                  disabled={!advancedCustomizationEnabled}
                />
                {customizationEnabled && (
                  <Button
                    type="button"
                    variant="ghost"
                    icon="refresh"
                    loading={busy}
                    onClick={disableCustomization}
                  >
                    Désactiver et revenir à l’apparence de base
                  </Button>
                )}
                <section
                  className={`ps-appearance-preview${hasColors ? ' has-profile-color' : ''} is-layout-${a.layout} is-panel-${a.panelStyle} is-banner-${a.bannerStyle}`}
                  style={{
                    '--pa': previewAccent,
                    '--ps': previewSecondary,
                    '--profile-base-border': profileBorder,
                    '--pa-safe': safeProfileAccent(previewAccent, uiTheme),
                    '--ps-safe': safeProfileAccent(previewSecondary, uiTheme),
                  }}
                  aria-label="Aperçu du profil"
                >
                  <div className="ps-appearance-preview-banner">
                    {visibleBannerMedia?.url && <img src={visibleBannerMedia.url} alt="" />}
                  </div>
                  <span className={`avatar-frame is-${proStyle && customizationEnabled ? a.frame : 'none'}`}><Avatar user={{ name: f.name, avatar: visibleAvatarMedia?.url }} size={58} /></span>
                  <div className="ps-appearance-preview-name">
                    <strong>{f.name || 'Votre nom'}</strong>
                    <span className="muted">{f.title || 'Votre titre'}</span>
                  </div>
                  <div className="ps-appearance-preview-bio">
                    <span>{f.bio || 'Créateur · Designer · Développeur'}</span>
                    <div className="ps-appearance-preview-stats" aria-label="Statistiques représentatives">
                      <span><strong>2.4K</strong> abonnés</span>
                      <span><strong>186</strong> abonnements</span>
                      <span><strong>12</strong> avancées</span>
                    </div>
                  </div>
                  <div className="ps-appearance-preview-cards">
                    <div className="ps-preview-card"><Icon name="verified" size={16} /> <b>Projets</b></div>
                    <div className="ps-preview-card ps-preview-github">
                      <span className="ps-preview-github-heading"><Icon name="code" size={16} /> <b>GitHub</b></span>
                      <span className={`ps-preview-contribution-grid is-${a.githubGraphStyle}`} aria-hidden="true">
                        {[0, 1, 2, 3, 4, 2, 1, 3, 4, 2, 0, 3, 2, 4, 1, 2, 3, 0, 2, 1, 4, 3, 2, 1, 3, 4, 2, 1].map((level, index) => (
                          <i key={index} className={`level-${level}`} />
                        ))}
                      </span>
                    </div>
                    <div className="ps-preview-card"><Icon name="favorite" size={16} /> <b>Activité</b></div>
                  </div>
                </section>
                <fieldset className="ps-appearance-options" disabled={!customizationEnabled}>
                  <legend className="sr-only">Options de personnalisation avancée</legend>
                  <span className="field-label">Thème du profil</span>
                  <div className="ps-themes">
                    {Object.entries(PROFILE_THEMES).map(([k, t]) => {
                      const colors = getProfileThemeColors(k, uiTheme);
                      return (
                        <button key={k} type="button" className={`ps-theme${a.theme === k ? ' is-on' : ''}`} onClick={() => setF({ ...f, prefs: { ...f.prefs, appearance: { ...f.prefs.appearance, theme: k, accent: colors.accent, secondary: colors.secondary } } })}>
                          <span style={{ background: `linear-gradient(135deg, ${colors.accent}, ${colors.secondary})`, border: `1px solid ${profileBorder}` }} />
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="ps-two">
                    <div className="field"><label htmlFor="ps-acc">Couleur principale</label><input id="ps-acc" type="color" className="input ps-color" value={a.accent} onChange={(e) => setPref('appearance', 'accent', e.target.value)} /></div>
                    <div className="field"><label htmlFor="ps-sec">Couleur secondaire</label><input id="ps-sec" type="color" className="input ps-color" value={a.secondary} onChange={(e) => setPref('appearance', 'secondary', e.target.value)} /></div>
                  </div>
                  <span className="field-label">Cadre de la photo · Pro et Elite</span>
                  {proStyle ? (
                    <Choice value={a.frame} onChange={(v) => setPref('appearance', 'frame', v)} options={PROFILE_FRAMES} />
                  ) : (
                    <div className="frame-samples">
                      {PROFILE_FRAMES.slice(1).map(([key, label]) => <span key={key}><span className={`avatar-frame is-${key}`}><Avatar user={{ name: f.name, avatar: visibleAvatarMedia?.url }} size={44} /></span>{label}</span>)}
                      <Link className="btn btn--sm" to="/abonnements">Voir Pro</Link>
                    </div>
                  )}
                  <span className="field-label">Mise en page</span>
                  <Choice value={a.layout} onChange={(v) => setPref('appearance', 'layout', v)} options={[['balanced', 'Équilibrée'], ['showcase', 'Vitrine'], ['compact', 'Compacte']]} />
                  <span className="field-label">Bannière</span>
                  <Choice value={a.bannerStyle} onChange={(v) => setPref('appearance', 'bannerStyle', v)} options={[['cover', 'Pleine'], ['contain', 'Entière'], ['soft', 'Douce']]} />
                  <span className="field-label">Cartes</span>
                  <Choice value={a.panelStyle} onChange={(v) => setPref('appearance', 'panelStyle', v)} options={[['glass', 'Verre'], ['solid', 'Pleines'], ['minimal', 'Minimal']]} />
                  <span className="field-label">Style du calendrier GitHub</span>
                  <Choice value={a.githubGraphStyle} onChange={(v) => setPref('appearance', 'githubGraphStyle', v)} options={[['square', 'Carrés'], ['rounded', 'Arrondis'], ['compact', 'Compact']]} />
                </fieldset>
                <section className="ps-connection-card">
                  <div className="row">
                    <Icon name="code" />
                    <strong className="grow">GitHub</strong>
                    {githubConnected === true && <span className="badge badge--success">Connecté</span>}
                  </div>
                  <p className="muted">
                    {DEMO
                      ? 'La connexion GitHub est disponible hors mode démo.'
                      : githubConnected === true
                        ? 'Votre calendrier de contributions peut apparaître sur votre profil.'
                        : githubStatusError || (githubConnected === false ? 'Reliez votre compte pour charger vos contributions.' : 'Vérification de la connexion…')}
                  </p>
                  {!DEMO && (
                    <Button icon="link" loading={githubConnectBusy} onClick={connectGitHub}>
                      {githubConnected ? 'Reconnecter GitHub' : 'Connecter GitHub'}
                    </Button>
                  )}
                </section>
                <div className="ps-external-connections">
                  {EXTERNAL_TOOLS.map(([tool, label, description]) => {
                    const connection = externalConnections.find((item) => item.tool === tool && item.status === 'active');
                    const account = connection?.account_metadata || {};
                    return (
                      <section className="ps-connection-card" key={tool}>
                        <div className="row">
                          <strong className="grow">{label}</strong>
                          {connection && <span className="badge badge--success">Connecté</span>}
                        </div>
                        <p className="muted">{description}</p>
                        {tool === 'discord' && account.displayName && (
                          <div className="row">
                            {account.avatarUrl && <img className="ps-connection-avatar" src={account.avatarUrl} alt="" />}
                            <span>{account.displayName}{account.username ? ` (@${account.username})` : ''}</span>
                          </div>
                        )}
                        {!DEMO && (
                          <Button
                            icon="link"
                            loading={externalConnectBusy === tool}
                            onClick={() => connectExternalTool(tool)}
                          >
                            {connection ? 'Reconnecter' : 'Connecter'}
                          </Button>
                        )}
                      </section>
                    );
                  })}
                </div>
                <p className="muted" style={{ fontSize: 13 }}>Aperçu de vos couleurs : <span className="ps-swatch" style={{ background: a.accent }} /> <span className="ps-swatch" style={{ background: a.secondary }} /></p>
              </>
            )}

            {tab === 'privacy' && (
              <>
                <span className="field-label">Qui peut voir mon profil</span>
                <Choice value={p.visibility} onChange={(v) => setPref('privacy', 'visibility', v)} options={[['public', 'Tout le monde'], ['followers', 'Abonnés'], ['private', 'Moi seul']]} />
                <span className="field-label">Qui peut m’écrire</span>
                <Choice value={p.allowMessages} onChange={(v) => setPref('privacy', 'allowMessages', v)} options={[['everyone', 'Tout le monde'], ['followers', 'Abonnés'], ['none', 'Personne']]} />
                <Toggle label="Apparaître dans les recherches et suggestions" value={p.discoverable} onChange={(v) => setPref('privacy', 'discoverable', v)} />
                <Toggle label="Afficher mes statistiques" value={p.showStats} onChange={(v) => setPref('privacy', 'showStats', v)} />
                <Toggle label="Afficher mes réseaux sociaux" value={p.showSocials} onChange={(v) => setPref('privacy', 'showSocials', v)} />
                <Toggle label="Afficher mon activité" value={p.showActivity} onChange={(v) => setPref('privacy', 'showActivity', v)} />
                <Toggle
                  label="Afficher mon calendrier de contributions GitHub"
                  hint="Activé par défaut. Les volumes peuvent inclure l’activité privée GitHub, mais aucun dépôt ni code n’est affiché. Les personnes autorisées à voir votre profil peuvent le consulter."
                  value={p.githubGraphVisible}
                  onChange={(v) => setPref('privacy', 'githubGraphVisible', v)}
                />
              </>
            )}

            {tab === 'preferences' && (
              <>
                <span className="field-label">Langue</span>
                <Choice value={langPreference()} onChange={setLangPreference} options={[['auto', 'Automatique'], ['fr', 'Français'], ['en', 'English']]} />
                <span className="hint">L’application se recharge : enregistrez d’abord vos modifications.</span>
                <Toggle label="Rappels par e-mail" hint="Un petit rappel quand vous n’avez rien publié depuis un moment." value={f.email_reminder_enabled} onChange={(v) => setF({ ...f, email_reminder_enabled: v })} />
                <Link to="/reglages" className="list-item" style={{ padding: '12px 4px' }}>
                  <span className="grow"><span className="title" style={{ display: 'block' }}>Thème clair / sombre</span><span className="sub">Dans les réglages de l’appli</span></span>
                  <Icon name="chevron_right" />
                </Link>
              </>
            )}

            {tab === 'verification' && (
              <>
                <section className="ps-badges-card">
                  <div className="ps-badges-card__heading">
                    <span className="ps-badges-card__symbol"><Icon name="workspace_premium" /></span>
                    <div><h3>Badges XERA1</h3><p>Les badges officiels attribués à ton compte apparaissent sur ton nom et ton profil.</p></div>
                  </div>
                  {ownedBadges.length ? (
                    <div className="ps-badges-card__earned">
                      {ownedBadges.map((badge) => (
                        <span key={badge.src}><img src={badge.src} alt={badge.alt} /><strong>{badge.alt}</strong></span>
                      ))}
                    </div>
                  ) : (
                    <p className="ps-badges-card__empty">Aucun badge officiel n’est attribué à ton compte pour le moment.</p>
                  )}
                </section>
                <p className="muted">Tu peux demander une vérification de créateur ou d’équipe. L’équipe XERA1 examine le profil ; les demandes approuvées reçoivent le badge correspondant.</p>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <Button icon="workspace_premium" onClick={() => requestVerification('creator')}>Demander le badge créateur</Button>
                  <Button icon="groups" onClick={() => requestVerification('staff')}>Demander le badge d’équipe</Button>
                  <Link to="/abonnements" className="btn btn--primary"><Icon name="workspace_premium" /> Via un abonnement</Link>
                </div>
                {visibleVerificationRequests.map((r) => (
                  <div key={r.type} className="list-item" style={{ padding: '8px 4px' }}>
                    {r.status === 'approved' ? (
                      <img className="ps-request-badge" src={r.type === 'staff' ? '/icons/verify-com.svg' : '/icons/verify-personal.svg'} alt="" />
                    ) : (
                      <Icon name={r.status === 'rejected' ? 'cancel' : 'schedule'} />
                    )}
                    <span className="grow">Demande {r.type === 'staff' ? 'équipe / entreprise' : 'créateur'} · {r.status === 'approved' ? 'Approuvée' : r.status === 'rejected' ? 'Refusée' : 'En attente'}</span>
                  </div>
                ))}
              </>
            )}

            {tab === 'blocked' &&
              (blocked === null ? (
                <p className="muted">Chargement…</p>
              ) : blocked.length === 0 ? (
                <p className="muted">Vous n’avez bloqué personne.</p>
              ) : (
                <div className="list">
                  {blocked.map((b) => (
                    <div key={b.blocked_user_id} className="list-item">
                      <Avatar user={b.users || {}} size={34} />
                      <UserName user={b.users || {}} className="title grow" />
                      <Button
                        size="sm"
                        onClick={async () => {
                          await setBlocked(b.blocked_user_id, false);
                          setBlockedList((l) => l.filter((x) => x.blocked_user_id !== b.blocked_user_id));
                          toast('success', 'Débloqué');
                        }}
                      >
                        Débloquer
                      </Button>
                    </div>
                  ))}
                </div>
              ))}
          </section>
        </div>
        <div className="row ps-footer ps-footer--account">
          <Button
            variant="ghost"
            className="btn--danger"
            icon="logout"
            onClick={async () => {
              await signOut();
              navigate('/');
            }}
          >
            Se déconnecter
          </Button>
        </div>
      </main>
      {giphyTarget && (
        <GiphyPicker
          targetLabel={giphyTarget === 'avatar' ? 'la photo de profil' : 'la bannière'}
          onClose={() => setGiphyTarget(null)}
          onSelect={(gif) => {
            setF((current) => current ? { ...current, [giphyTarget]: { url: gif.gifUrl, type: 'image', source: 'giphy' } } : current);
            setGiphyTarget(null);
          }}
        />
      )}
    </>
  );
}
