import { useEffect, useState } from 'react';
import { getMyPages } from '../services/pages';
import { SUPER_ADMIN_ID } from '../services/badges';
import { Link, useNavigate } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { Avatar } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { Capacitor } from '@capacitor/core';
import {
  MOBILE_HAPTICS_KEY,
  MOBILE_NOTIFICATION_SOUNDS_KEY,
  MOBILE_SOUNDS_KEY,
  readMobileFeedbackPreference,
} from '../services/mobileFeedback';
import { disableNativePush, isNativePushEnabled, requestNativePush } from '../services/nativePush';

/** Pages encore servies par l'ancienne interface (migration progressive). */
const LEGACY = [{ to: '/live/nouveau', icon: 'sensors', title: 'Lancer un live', sub: 'Diffuser votre travail en direct' }];

/** Lien vers la page pro de l'utilisateur, ou vers la création s'il n'en a pas. */
function ProPageRow({ userId }) {
  const [page, setPage] = useState(undefined);
  useEffect(() => {
    getMyPages(userId).then((list) => setPage(list[0] || null)).catch(() => setPage(null));
  }, [userId]);
  return page ? (
    <Row to={`/page/${page.slug || page.id}`} icon="apartment" title={page.name} sub="Gérer ma page professionnelle" />
  ) : (
    <Row to="/pages/nouvelle" icon="apartment" title="Créer une page pro" sub="La page de votre entreprise ou organisation" />
  );
}

function Row({ to, href, icon, title, sub, onClick, trailing, danger }) {
  const content = (
    <>
      <span className="lead-icon" style={danger ? { color: 'var(--failure)' } : undefined}>
        <Icon name={icon} />
      </span>
      <span className="grow">
        <span className="title" style={{ display: 'block', color: danger ? 'var(--failure)' : undefined }}>{title}</span>
        {sub && <span className="sub">{sub}</span>}
      </span>
      {trailing ?? <Icon name={href ? 'open_in_new' : 'chevron_right'} />}
    </>
  );
  if (to) return <Link to={to} className="list-item">{content}</Link>;
  if (href) return <a href={href} className="list-item">{content}</a>;
  return (
    <button type="button" className="list-item" onClick={onClick}>
      {content}
    </button>
  );
}

export default function Settings() {
  const { user, signOut } = useAuth();
  const { themePreference, setTheme } = useUi();
  const navigate = useNavigate();
  const [mobileHaptics, setMobileHaptics] = useState(() => readMobileFeedbackPreference(MOBILE_HAPTICS_KEY, true));
  const [mobileSounds, setMobileSounds] = useState(() => readMobileFeedbackPreference(MOBILE_SOUNDS_KEY, false));
  const [notificationSounds, setNotificationSounds] = useState(() => readMobileFeedbackPreference(MOBILE_NOTIFICATION_SOUNDS_KEY, false));
  const [nativePush, setNativePush] = useState(isNativePushEnabled);
  const [pushBusy, setPushBusy] = useState(false);

  const saveMobilePreference = (key, value, setValue) => {
    setValue(value);
    try {
      localStorage.setItem(key, value ? 'on' : 'off');
    } catch {
      // La préférence reste active jusqu'à la fermeture de l'application.
    }
  };

  const toggleNativePush = async () => {
    if (pushBusy || !user?.id) return;
    setPushBusy(true);
    try {
      if (nativePush) {
        const result = await disableNativePush(user.id);
        setNativePush(false);
          toast(result.serverRevoked ? 'success' : 'info', 'Notifications désactivées', result.serverRevoked ? 'Cet appareil ne recevra plus les notifications.' : 'La désinscription locale est faite. Le retrait serveur sera réessayé quand vous retrouverez le réseau.');
      } else {
        const result = await requestNativePush(user.id);
        if (result.enabled) {
          setNativePush(true);
          toast('success', 'Notifications activées', 'XERA1 pourra vous prévenir même quand l’app est fermée.');
        } else {
          toast('info', 'Autorisation nécessaire', 'Autorisez les notifications dans les réglages du téléphone pour les activer.');
        }
      }
    } catch (error) {
      setNativePush(isNativePushEnabled());
      toast('error', 'Notifications indisponibles', error.message || 'Vérifiez la configuration de cet appareil.');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <>
      <TopBar back title="Réglages" />
      <main className="main">
        {user && (
          <Link to="/reglages/profil" className="card list-item" style={{ padding: 16, marginBottom: 14 }}>
            <Avatar user={user} size={54} />
            <span className="grow">
              <span className="title" style={{ display: 'block', fontSize: 16 }}>{user.name || 'Mon profil'}</span>
              <span className="sub">{user.email}</span>
            </span>
            <Icon name="chevron_right" />
          </Link>
        )}

        <section className="card settings-group">
          <h2>Apparence</h2>
          <p className="sub theme-preference-copy">Choisissez l’apparence de XERA1 sur cet appareil.</p>
          <div className="theme-preference" role="radiogroup" aria-label="Thème de l’application">
            {[
              { value: 'dark', label: Capacitor.isNativePlatform() ? 'Graphite' : 'Sombre', icon: 'dark_mode' },
              { value: 'light', label: 'Clair', icon: 'light_mode' },
              { value: 'system', label: 'Automatique', icon: 'settings' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={themePreference === option.value}
                className={`theme-preference-option${themePreference === option.value ? ' is-selected' : ''}`}
                onClick={() => setTheme(option.value)}
              >
                <Icon name={option.icon} />
                <span>{option.label}</span>
                {themePreference === option.value && <Icon name="check_circle" className="theme-preference-check" filled />}
              </button>
            ))}
          </div>
        </section>

        {Capacitor.isNativePlatform() && (
          <section className="card settings-group mobile-feedback-settings">
            <h2>Expérience mobile</h2>
            {user && <Row
              icon="notifications_active"
              title="Notifications push"
              sub={pushBusy ? 'Mise à jour…' : 'Recevoir les messages et alertes lorsque XERA1 est fermé'}
              onClick={toggleNativePush}
              trailing={<span className={`switch${nativePush ? ' is-on' : ''}`} role="switch" aria-checked={nativePush} aria-label="Notifications push" />}
            />}
            <Row
              icon="vibration"
              title="Retour haptique"
              sub="Retour adapté aux réactions, messages et appels"
              onClick={() => saveMobilePreference(MOBILE_HAPTICS_KEY, !mobileHaptics, setMobileHaptics)}
              trailing={<span className={`switch${mobileHaptics ? ' is-on' : ''}`} role="switch" aria-checked={mobileHaptics} />}
            />
            <Row
              icon="volume_up"
              title="Sons de commande"
              sub="Sons distincts pour un j’aime et l’envoi d’un message"
              onClick={() => saveMobilePreference(MOBILE_SOUNDS_KEY, !mobileSounds, setMobileSounds)}
              trailing={<span className={`switch${mobileSounds ? ' is-on' : ''}`} role="switch" aria-checked={mobileSounds} />}
            />
            <Row
              icon="notifications_active"
              title="Sons de notification"
              sub="Sons séparés pour un nouveau message, un appel et une alerte"
              onClick={() => saveMobilePreference(MOBILE_NOTIFICATION_SOUNDS_KEY, !notificationSounds, setNotificationSounds)}
              trailing={<span className={`switch${notificationSounds ? ' is-on' : ''}`} role="switch" aria-checked={notificationSounds} />}
            />
          </section>
        )}

        <section className="card settings-group">
          <h2>Challenge & partenaires</h2>
          <Row to="/fata" icon="emoji_events" title="Challenge Fata" sub="Compte relié, ARC et étapes" />
          <Row to="/abonnements" icon="workspace_premium" title="Abonnements XERA1" sub="Standard, Medium, Pro, Elite" />
          <Row to="/espace-createur" icon="account_balance_wallet" title="Espace créateur" sub="Soutiens, portefeuille et retraits" />
          {user && <ProPageRow userId={user.id} />}
          <Row to="/partenaires" icon="handshake" title="Console partenaire" sub="Commissions et code de réduction" />
          <Row to="/talents" icon="person_search" title="Talent Explorer" sub="Les profils classés par élan" />
          <Row to="/statistiques" icon="insights" title="Statistiques" sub="Score d’élan, activité, analyse du compte" />
          <Row to="/abonnements" icon="verified" title="Vérification du compte" sub="Badge vérifié bleu ou Gold" />
        </section>

        {user && (
          <section className="card settings-group">
            <h2>Créateur & compte</h2>
            {LEGACY.map((item) => (
              <Row key={item.to || item.href} {...item} />
            ))}
          </section>
        )}

        {user?.id === SUPER_ADMIN_ID && (
          <section className="card settings-group">
            <h2>Équipe XERA1</h2>
            <Row to="/admin" icon="admin_panel_settings" title="Administration" sub="Paiements, retraits, badges, modération" />
          </section>
        )}

        <section className="card settings-group">
          <h2>Informations</h2>
          <Row to="/credits" icon="favorite" title="Remerciements" sub="Ceux grâce à qui XERA1 existe" />
          <Row to="/cgu" icon="gavel" title="Conditions d’utilisation" />
          <Row to="/privacy" icon="shield_person" title="Confidentialité" />
        </section>

        {user && (
          <section className="card settings-group">
            <Row
              icon="logout"
              title="Se déconnecter"
              danger
              trailing={false}
              onClick={async () => {
                await signOut();
                navigate('/');
              }}
            />
          </section>
        )}
        <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 20 }}>XERA1 · Proof of Building</p>
      </main>
    </>
  );
}
