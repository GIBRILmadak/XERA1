import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import Icon from './Icon';
import { Button, Sheet } from './ui';
import { usePush } from '../hooks/usePush';
import { nativePushInvitation } from '../services/nativePush';
import { savePushChoice, webPushInvitation } from '../services/webPush';
import { useUi } from '../contexts/UiContext';

// Écrans où une fenêtre dérangerait : direct, création, connexion.
const BUSY_SCREEN = /^\/(live|stream|create-stream|creer|connexion|login|share|bienvenue|mes-debuts)(\/|$)/;
const DELAY_MS = 1500;

function SmilingBell({ calm }) {
  return (
    <div className={`push-invite-art${calm ? ' is-calm' : ''}`} aria-hidden="true">
      {!calm && (
        <>
          <span className="push-invite-chip push-invite-chip--1"><Icon name="local_fire_department" filled /></span>
          <span className="push-invite-chip push-invite-chip--2"><Icon name="chat_bubble" filled /></span>
          <span className="push-invite-chip push-invite-chip--3"><Icon name="favorite" filled /></span>
        </>
      )}
      <svg className="push-invite-bell" viewBox="0 0 120 120" width="112" height="112">
        <defs>
          <linearGradient id="push-bell" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#b79bff" />
            <stop offset="1" stopColor="#7c3aed" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="99" r="9" fill="#fbbf24" />
        <path d="M60 14a7 7 0 0 1 7 7v3c15 4 24 17 24 33v17l8 11c3 5 0 10-6 10H27c-6 0-9-5-6-10l8-11V57c0-16 9-29 24-33v-3a7 7 0 0 1 7-7Z" fill="url(#push-bell)" />
        <path d="M41 56c0-11 6-19 14-22" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="5" strokeLinecap="round" />
        <circle cx="49" cy="61" r="4" fill="#fff" />
        <circle cx="71" cy="61" r="4" fill="#fff" />
        <path d="M48 72c6 8 18 8 24 0" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      </svg>
    </div>
  );
}

/**
 * Invitation à activer les notifications, affichée une seule fois par compte et par
 * appareil, y compris aux personnes déjà connectées avant cette nouveauté.
 * Le navigateur et le téléphone exigent un accord : on ne peut pas activer d'office.
 * Après un refus, un mot indique où les retrouver.
 */
export default function PushInvite({ userId }) {
  const push = usePush(userId);
  const { toast } = useUi();
  const { pathname } = useLocation();
  const android = Capacitor.getPlatform() === 'android';
  const [step, setStep] = useState(null); // 'ask', 'settings', 'install' (iPhone) ou 'later'
  const busyScreen = BUSY_SCREEN.test(pathname);

  useEffect(() => {
    if (busyScreen) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      const invitation = await (push.native ? nativePushInvitation(userId) : webPushInvitation(userId)).catch(() => null);
      if (!active || !invitation) return;
      savePushChoice(userId, 'asked'); // une seule fois, même sans réponse
      setStep(invitation);
    }, DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [busyScreen, push.native, userId]);

  if (!step || busyScreen) return null;

  const refuse = () => {
    savePushChoice(userId, 'off');
    setStep('later');
  };
  const accept = async () => {
    const result = await push.enable();
    if (result?.reason === 'settings') setStep('settings');
    else if (result && !result.enabled) setStep('settings');
    else setStep(null);
  };
  const continueFromSettings = async () => {
    const result = await push.enable();
    if (result?.enabled) setStep(null);
    else if (result) toast('info', 'Notifications toujours désactivées', 'Autorisez XERA1 dans les réglages Android, puis réessayez.');
  };
  const openSettings = async () => {
    try {
      const opened = await push.openNativeNotificationSettings();
      if (!opened) toast('info', 'Réglages du téléphone', 'Ouvrez Réglages > XERA1 > Notifications pour autoriser les alertes.');
    } catch {
      toast('error', 'Réglages indisponibles', 'Ouvrez Réglages > Applications > XERA1 > Notifications.');
    }
  };
  const close = () => (step === 'later' ? setStep(null) : refuse());

  return (
    <Sheet open onClose={close} labelledBy="push-invite-title">
      <div className="push-invite" key={step}>
        <SmilingBell calm={step === 'later'} />
        {step === 'later' ? (
          <>
            <h3 id="push-invite-title">Pas de souci !</h3>
            <p>Vous pouvez activer les notifications à tout moment dans les Réglages.</p>
            <Button block variant="primary" onClick={close}>C’est noté</Button>
          </>
        ) : step === 'settings' ? (
          <>
            <h3 id="push-invite-title">Autorisez les notifications</h3>
            <p>{android
              ? 'Autorisez les notifications de XERA1 dans les réglages Android, revenez dans l’app, puis confirmez.'
              : 'Autorisez les notifications de XERA1 dans les réglages de votre téléphone, revenez dans l’app, puis confirmez.'}</p>
            <Button block variant="primary" icon="notifications_active" loading={push.busy} onClick={continueFromSettings}>J’ai activé, continuer</Button>
            <Button block variant="ghost" onClick={openSettings}>{android ? 'Ouvrir les réglages Android' : 'Comment ouvrir les réglages'}</Button>
            <Button block variant="ghost" disabled={push.busy} onClick={() => setStep(null)}>Plus tard</Button>
          </>
        ) : (
          <>
            <h3 id="push-invite-title">Activez les notifications</h3>
            <p>Un message, un encouragement, un nouvel abonné : on vous prévient tout de suite, même quand XERA1 est fermé.</p>
            {step === 'install' ? (
              <>
                <p className="push-invite-note">Sur iPhone et iPad, ajoutez d’abord XERA1 à l’écran d’accueil : bouton Partager, puis « Sur l’écran d’accueil ».</p>
                <Button block variant="primary" onClick={close}>J’ai compris</Button>
              </>
            ) : (
              <>
                <Button block variant="primary" icon="notifications_active" loading={push.busy} onClick={accept}>Activer les notifications</Button>
                <Button block variant="ghost" disabled={push.busy} onClick={refuse}>Non merci</Button>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
