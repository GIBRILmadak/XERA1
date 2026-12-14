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
const lastNotificationAt = new Map();

const SOUND_PATTERNS = {
  tap: [{ frequency: 720, at: 0, duration: 0.03, volume: 0.014 }],
  like: [
    { frequency: 820, at: 0, duration: 0.045, volume: 0.018 },
    { frequency: 1180, at: 0.045, duration: 0.065, volume: 0.014 },
  ],
  unlike: [{ frequency: 520, at: 0, duration: 0.06, volume: 0.012 }],
  'message-sent': [
    { frequency: 590, at: 0, duration: 0.045, volume: 0.014 },
    { frequency: 790, at: 0.055, duration: 0.07, volume: 0.016 },
  ],
  'incoming-message': [
    { frequency: 660, at: 0, duration: 0.07, volume: 0.016 },
    { frequency: 880, at: 0.09, duration: 0.09, volume: 0.015 },
  ],
  'incoming-call': [
    { frequency: 520, at: 0, duration: 0.12, volume: 0.018 },
    { frequency: 660, at: 0.15, duration: 0.12, volume: 0.018 },
    { frequency: 520, at: 0.3, duration: 0.16, volume: 0.018 },
  ],
  notification: [
    { frequency: 740, at: 0, duration: 0.07, volume: 0.014 },
    { frequency: 988, at: 0.09, duration: 0.09, volume: 0.014 },
  ],
};

function playSound(kind) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    const start = audioContext.currentTime;
    (SOUND_PATTERNS[kind] || SOUND_PATTERNS.tap).forEach(({ frequency, at, duration, volume: peak }) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const beginsAt = start + at;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, beginsAt);
      gain.gain.setValueAtTime(0.0001, beginsAt);
      gain.gain.exponentialRampToValueAtTime(peak, beginsAt + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, beginsAt + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(beginsAt);
      oscillator.stop(beginsAt + duration + 0.004);
    });
  } catch {
    // Le son reste facultatif si WebAudio n'est pas disponible dans le WebView.
  }
}

function haptic(kind, incoming = false) {
  if (!readMobileFeedbackPreference(MOBILE_HAPTICS_KEY, true)) return;
  import('@capacitor/haptics').then(({ Haptics, ImpactStyle, NotificationType }) => {
    if (incoming && kind === 'incoming-call') return Haptics.notification({ type: NotificationType.Warning });
    if (incoming && kind === 'notification') return Haptics.notification({ type: NotificationType.Success });
    return Haptics.impact({ style: kind === 'message-sent' || kind === 'tap' ? ImpactStyle.Light : ImpactStyle.Medium });
  }).catch(() => {});
}

export function playMobileFeedback(kind = 'tap') {
  if (!Capacitor.isNativePlatform() || typeof window === 'undefined') return;
  haptic(kind);
  if (readMobileFeedbackPreference(MOBILE_SOUNDS_KEY, false)) playSound(kind);
}

export function playMobileNotificationFeedback(kind = 'notification') {
  if (!Capacitor.isNativePlatform() || typeof window === 'undefined' || document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - (lastNotificationAt.get(kind) || 0) < 700) return;
  lastNotificationAt.set(kind, now);
  haptic(kind, true);
  if (readMobileFeedbackPreference(MOBILE_NOTIFICATION_SOUNDS_KEY, false)) playSound(kind);
}
