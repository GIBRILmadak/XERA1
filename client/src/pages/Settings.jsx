import { useEffect, useState } from 'react';
import { getMyPages } from '../services/pages';
import { SUPER_ADMIN_ID } from '../services/badges';
import { deleteAccount } from '../services/data';
import { Link, useNavigate } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import SuspensionNotice from '../components/SuspensionNotice';
import { Avatar, Button, Sheet } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { Capacitor } from '@capacitor/core';
import {
  MOBILE_HAPTICS_KEY,
  MOBILE_NOTIFICATION_SOUNDS_KEY,
  MOBILE_SOUNDS_KEY,
  readMobileFeedbackPreference,
} from '../services/mobileFeedback';
import { usePush } from '../hooks/usePush';
import { langPreference, setLangPreference } from '../lib/i18n';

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

const LANGUAGES = [
  { value: 'auto', label: 'Automatique' },
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
];

const Switch = ({ on, label }) => <span className={`switch${on ? ' is-on' : ''}`} role="switch" aria-checked={on} aria-label={label} />;

function PushSettings({ userId }) {
  const push = usePush(userId);
  let sub = 'Messages, abonnés, encouragements et soutiens, même quand XERA1 est fermé';
  if (push.busy) sub = 'Mise à jour…';
  else if (push.support === 'install') sub = 'Ajoutez d’abord XERA1 à l’écran d’accueil : bouton Partager, puis « Sur l’écran d’accueil ».';
  else if (push.support === 'unsupported') sub = 'Ce navigateur ne permet pas les notifications push.';
  else if (push.blocked) sub = 'Bloquées par le navigateur : autorisez les notifications de ce site dans ses réglages.';
  return (
    <section className="card settings-group push-settings">
      <h2>Notifications</h2>
      <Row
        icon={push.enabled ? 'notifications_active' : 'notifications_off'}
        title="Notifications sur cet appareil"
        sub={sub}
        onClick={push.support === 'ok' && !push.blocked ? push.toggle : undefined}
        trailing={<Switch on={push.enabled} label="Notifications sur cet appareil" />}
      />
      {push.enabled && (
        <>
          <Row
            icon="visibility"
            title="Afficher le contenu des messages"
            sub="Sinon, seul le nom de l’expéditeur apparaît"
            onClick={() => push.setOption('showPreview', !push.options.showPreview)}
            trailing={<Switch on={push.options.showPreview} label="Afficher le contenu des messages" />}
          />
          <Row
            icon="schedule"
            title="Rappels"
            sub="Un rappel tous les trois jours au plus, jamais la nuit"
            onClick={() => push.setOption('reminders', !push.options.reminders)}
            trailing={<Switch on={push.options.reminders} label="Rappels" />}
          />
          <Row icon="send" title="Envoyer un essai" sub="Vérifier que tout arrive bien" onClick={push.test} />
        </>
      )}
    </section>
  );
}

function DeleteAccountSheet({ open, onClose }) {
  const { signOut } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await deleteAccount(reason, detail);
      await signOut();
      navigate('/');
      toast('success', 'Compte supprimé', 'Votre profil et votre accès sont effacés.');
    } catch {
      setBusy(false);
      toast('error', 'La suppression n’a pas abouti', 'Réessayez, ou écrivez à hello@xera1.xyz.');
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Supprimer mon compte">
      <form className="stack" onSubmit={submit}>
        <p>Votre profil, vos projets et vos publications seront effacés. <strong>Vous ne pourrez pas revenir en arrière.</strong></p>
        <p className="form-note">
          <Icon name="info" />
          <span>Retirez d’abord votre solde dans l’Espace créateur : il ne sera plus accessible. Votre abonnement s’arrête aussi. Les remboursements suivent les CGU.</span>
        </p>
        <div className="field">
          <label htmlFor="delete-reason">Pourquoi partez-vous ? (facultatif)</label>
          <select id="delete-reason" className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Je préfère ne pas le dire</option>
            <option value="inactive">Je n’utilise plus XERA1</option>
            <option value="technical">J’ai des problèmes techniques</option>
            <option value="privacy">Confidentialité ou sécurité</option>
            <option value="experience">L’expérience ne me convient pas</option>
            <option value="other">Autre raison</option>
          </select>
        </div>
        {reason && (
          <textarea className="textarea" placeholder="Précisions (facultatif)" maxLength={350} value={detail} onChange={(e) => setDetail(e.target.value)} aria-label="Précisions" />
        )}
        <label className="row" style={{ fontSize: 14, alignItems: 'flex-start' }}>
          <input type="checkbox" required style={{ marginTop: 4 }} />
          <span>Je comprends que cette suppression est définitive.</span>
        </label>
        <Button className="btn--danger" block icon="delete_forever" loading={busy}>Supprimer mon compte</Button>
      </form>
    </Sheet>
  );
}

export default function Settings() {
  const { user, signOut } = useAuth();
  const { themePreference, setTheme } = useUi();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [mobileHaptics, setMobileHaptics] = useState(() => readMobileFeedbackPreference(MOBILE_HAPTICS_KEY, true));
  const [mobileSounds, setMobileSounds] = useState(() => readMobileFeedbackPreference(MOBILE_SOUNDS_KEY, false));
  const [notificationSounds, setNotificationSounds] = useState(() => readMobileFeedbackPreference(MOBILE_NOTIFICATION_SOUNDS_KEY, false));

  const saveMobilePreference = (key, value, setValue) => {
    setValue(value);
    try {
      localStorage.setItem(key, value ? 'on' : 'off');
    } catch {
      // La préférence reste active jusqu'à la fermeture de l'application.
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

        <SuspensionNotice user={user} />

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

        <section className="card settings-group">
          <h2>Langue</h2>
          <p className="sub theme-preference-copy">Automatique suit la langue de votre navigateur ou de votre téléphone.</p>
          <div className="theme-preference" role="radiogroup" aria-label="Langue de l’application">
            {LANGUAGES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={langPreference() === option.value}
                className={`theme-preference-option${langPreference() === option.value ? ' is-selected' : ''}`}
                onClick={() => langPreference() !== option.value && setLangPreference(option.value)}
              >
                <Icon name="language" />
                <span>{option.label}</span>
                {langPreference() === option.value && <Icon name="check_circle" className="theme-preference-check" filled />}
              </button>
            ))}
          </div>
        </section>

        {user && <PushSettings userId={user.id} />}

        {Capacitor.isNativePlatform() && (
          <section className="card settings-group mobile-feedback-settings">
            <h2>Expérience mobile</h2>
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
            <h2>Créateur</h2>
            <Row to="/live/nouveau" icon="sensors" title="Lancer un live" sub="Diffuser votre travail en direct" />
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
          <Row to="/cgu" icon="gavel" title="Conditions générales" sub="Votre contrat avec XERA1" />
          <Row to="/politique-utilisation" icon="policy" title="Politique d’utilisation" sub="Ce qui est permis et interdit" />
          <Row to="/privacy" icon="shield_person" title="Confidentialité" sub="Ce que deviennent vos données" />
        </section>

        {user && (
          <section className="card settings-group">
            <h2>Compte</h2>
            <Row
              icon="logout"
              title="Se déconnecter"
              trailing={false}
              onClick={async () => {
                await signOut();
                navigate('/');
              }}
            />
            <Row icon="delete_forever" title="Supprimer mon compte" danger onClick={() => setDeleting(true)} />
          </section>
        )}
        <DeleteAccountSheet open={deleting} onClose={() => setDeleting(false)} />
        <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 20 }}>XERA1 · Proof of Building</p>
      </main>
    </>
  );
}
