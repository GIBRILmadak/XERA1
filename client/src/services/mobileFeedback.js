import { Capacitor } from '@capacitor/core';

export const MOBILE_HAPTICS_KEY = 'xera1-mobile-haptics';
export const MOBILE_SOUNDS_KEY = 'xera1-mobile-sounds';
export const MOBILE_NOTIFICATION_SOUNDS_KEY = 'xera1-mobile-notification-sounds';

export function readMobileFeedbackPreference(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'on';
  } catch {
    return fallback;
  }
}

let audioContext;

function playClickSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    const oscillator = audioContext.createOscillator();
    const volume = audioContext.createGain();
    const startedAt = audioContext.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(720, startedAt);
    oscillator.frequency.exponentialRampToValueAtTime(470, startedAt + 0.022);
    volume.gain.setValueAtTime(0.0001, startedAt);
    volume.gain.exponentialRampToValueAtTime(0.018, startedAt + 0.004);
    volume.gain.exponentialRampToValueAtTime(0.0001, startedAt + 0.028);
    oscillator.connect(volume);
    volume.connect(audioContext.destination);
    oscillator.start(startedAt);
    oscillator.stop(startedAt + 0.03);
  } catch {
    // Le son reste facultatif si WebAudio n'est pas disponible dans le WebView.
  }
}

function playIncomingSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    const start = audioContext.currentTime;
    [740, 988].forEach((frequency, index) => {
      const at = start + index * 0.085;
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, at);
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.022, at + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      oscillator.connect(volume);
      volume.connect(audioContext.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.125);
    });
  } catch {
    // Les notifications restent visibles même si le son n'est pas disponible.
  }
}

export function playMobileFeedback() {
  if (!Capacitor.isNativePlatform() || typeof window === 'undefined') return;

  if (readMobileFeedbackPreference(MOBILE_HAPTICS_KEY, true)) {
    import('@capacitor/haptics')
      .then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light }))
      .catch(() => {});
  }

  if (readMobileFeedbackPreference(MOBILE_SOUNDS_KEY, false)) playClickSound();
}

export function playMobileNotificationFeedback() {
  if (!Capacitor.isNativePlatform() || typeof window === 'undefined' || document.visibilityState !== 'visible') return;
  if (readMobileFeedbackPreference(MOBILE_HAPTICS_KEY, true)) {
    import('@capacitor/haptics')
      .then(({ Haptics, NotificationType }) => Haptics.notification({ type: NotificationType.Success }))
      .catch(() => {});
  }
  if (readMobileFeedbackPreference(MOBILE_NOTIFICATION_SOUNDS_KEY, false)) playIncomingSound();
}
