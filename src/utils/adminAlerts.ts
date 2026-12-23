/**
 * Real-Time Admin Sound & Browser Tab Alerts
 * Synthesizes clean notification chimes via Web Audio API without external audio files
 * and manages browser tab unread title badges + optional desktop notifications.
 */

const SOUND_PREF_KEY = 'grindr_admin_sound_alerts_enabled';
const ORIGINAL_TITLE = typeof document !== 'undefined' ? document.title : 'Grindr Web';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function getSoundAlertsEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSoundAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, String(enabled));
  } catch {
    // Ignore storage quota errors
  }
}

export function playMessageChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [
      { freq: 659.25, start: 0, dur: 0.11 }, // E5
      { freq: 880.0, start: 0.1, dur: 0.18 }, // A5
    ];

    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
  } catch {
    // Ignore Web Audio autoplay restrictions
  }
}

export function playSupportBeep(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const pulses = [
      { freq: 1046.5, start: 0, dur: 0.085 }, // C6
      { freq: 1318.5, start: 0.095, dur: 0.11 }, // E6
    ];

    pulses.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.09, now + start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
  } catch {
    // Ignore Web Audio autoplay restrictions
  }
}

export function playLoginAlertChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [
      { freq: 523.25, start: 0, dur: 0.09 }, // C5
      { freq: 659.25, start: 0.09, dur: 0.09 }, // E5
      { freq: 1046.5, start: 0.18, dur: 0.2 }, // C6
    ];

    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.12, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
  } catch {
    // Ignore Web Audio autoplay restrictions
  }
}

export function updateDocumentTitleBadge(unreadCount: number, isConsoleOpen: boolean): void {
  if (typeof document === 'undefined') return;
  if (!isConsoleOpen) {
    document.title = ORIGINAL_TITLE;
    return;
  }
  if (unreadCount > 0) {
    document.title = `(${unreadCount}) New Message${unreadCount === 1 ? '' : 's'} · Admin Desk`;
  } else {
    document.title = `Admin Desk · ${ORIGINAL_TITLE}`;
  }
}

let visitorFlashTimer: number | null = null;
let visitorFlashFlag = false;

export function stopVisitorTitleFlash(): void {
  if (typeof window !== 'undefined' && visitorFlashTimer !== null) {
    window.clearInterval(visitorFlashTimer);
    visitorFlashTimer = null;
  }
  visitorFlashFlag = false;
  if (typeof document !== 'undefined') {
    document.title = ORIGINAL_TITLE;
  }
}

export function updateVisitorTabTitleAlert(unreadCount: number, latestSenderName?: string): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (unreadCount <= 0) {
    stopVisitorTitleFlash();
    return;
  }

  const label = latestSenderName
    ? `(${unreadCount}) New message from ${latestSenderName}`
    : `(${unreadCount}) New message${unreadCount === 1 ? '' : 's'}`;

  if (!document.hidden) {
    if (visitorFlashTimer !== null) {
      window.clearInterval(visitorFlashTimer);
      visitorFlashTimer = null;
    }
    document.title = `${label} · ${ORIGINAL_TITLE}`;
    return;
  }

  document.title = label;
  if (visitorFlashTimer === null) {
    visitorFlashFlag = true;
    visitorFlashTimer = window.setInterval(() => {
      if (typeof document === 'undefined') return;
      visitorFlashFlag = !visitorFlashFlag;
      document.title = visitorFlashFlag ? label : ORIGINAL_TITLE;
    }, 1400);
  }
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendDesktopNotification(title: string, body: string, url: string = '/admin', tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  if (typeof document !== 'undefined' && !document.hidden) return;
  void import('./webPushClient').then(({ showServiceWorkerNotification }) => {
    void showServiceWorkerNotification(title, body, url, tag);
  });
}
