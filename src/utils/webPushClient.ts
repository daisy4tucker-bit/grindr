import { getAdminHeaders, getOrCreateVisitorSession } from './chatSync';

export type WebPushStatus =
  | 'unsupported'
  | 'ios-needs-install'
  | 'default'
  | 'granted'
  | 'denied'
  | 'subscribed';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) {
      return existing;
    }
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function getWebPushStatus(): Promise<{
  status: WebPushStatus;
  subscribed: boolean;
  permission: NotificationPermission | 'unsupported';
}> {
  if (typeof window === 'undefined') {
    return { status: 'unsupported', subscribed: false, permission: 'unsupported' };
  }

  // iOS Safari requires Home Screen PWA install for Web Push (iOS 16.4+)
  if (isIOSDevice() && !isStandalonePWA() && !('Notification' in window)) {
    return { status: 'ios-needs-install', subscribed: false, permission: 'unsupported' };
  }

  if (!isWebPushSupported()) {
    return { status: 'unsupported', subscribed: false, permission: 'unsupported' };
  }

  const permission = Notification.permission;
  if (permission === 'denied') {
    return { status: 'denied', subscribed: false, permission };
  }

  try {
    const reg = await getActiveServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      return {
        status: permission === 'granted' ? 'granted' : 'default',
        subscribed: false,
        permission,
      };
    }
    const existingSub = await reg.pushManager.getSubscription();
    if (existingSub && permission === 'granted') {
      return { status: 'subscribed', subscribed: true, permission };
    }
    return {
      status: permission === 'granted' ? 'granted' : 'default',
      subscribed: false,
      permission,
    };
  } catch {
    return { status: permission === 'granted' ? 'granted' : 'default', subscribed: false, permission };
  }
}

export async function subscribeToWebPush(role: 'admin' | 'visitor'): Promise<{
  ok: boolean;
  status: WebPushStatus;
  error?: string;
}> {
  if (isIOSDevice() && !isStandalonePWA() && !('Notification' in window)) {
    return {
      ok: false,
      status: 'ios-needs-install',
      error: 'On iPhone/iPad, tap Share → Add to Home Screen first to enable push notifications.',
    };
  }

  if (!isWebPushSupported()) {
    return {
      ok: false,
      status: 'unsupported',
      error: 'Push notifications are not supported by this browser.',
    };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        status: permission === 'denied' ? 'denied' : 'default',
        error:
          permission === 'denied'
            ? 'Notification permission was blocked. Enable notifications in your browser/app settings.'
            : 'Notification permission prompt was dismissed.',
      };
    }

    const reg = await getActiveServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      return {
        ok: false,
        status: 'unsupported',
        error: 'Service Worker PushManager is unavailable in this environment.',
      };
    }

    // Fetch server VAPID public key
    const keyRes = await fetch('/api/push/vapid-public-key');
    if (!keyRes.ok) {
      return {
        ok: false,
        status: 'granted',
        error: 'Could not retrieve server push key.',
      };
    }
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) {
      return {
        ok: false,
        status: 'granted',
        error: 'Missing VAPID public key from server.',
      };
    }

    const convertedKey = urlBase64ToUint8Array(publicKey);

    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      // Check if existing subscription uses a different key
      const currentServerKey = sub.options?.applicationServerKey;
      if (currentServerKey) {
        const currentBytes = new Uint8Array(currentServerKey);
        const matches =
          currentBytes.length === convertedKey.length &&
          currentBytes.every((b, idx) => b === convertedKey[idx]);
        if (!matches) {
          await sub.unsubscribe().catch(() => {});
          sub = null;
        }
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedKey,
      });
    }

    const subJson = sub.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return {
        ok: false,
        status: 'granted',
        error: 'Browser returned an incomplete push subscription.',
      };
    }

    const session = getOrCreateVisitorSession();
    const headers = role === 'admin' ? getAdminHeaders() : { 'Content-Type': 'application/json' };

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subscription: {
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        },
        role,
        visitorId: role === 'visitor' ? session.visitorId : undefined,
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        status: 'granted',
        error: errData.error || 'Failed to register push subscription on server.',
      };
    }

    return { ok: true, status: 'subscribed' };
  } catch (err) {
    return {
      ok: false,
      status: 'default',
      error: err instanceof Error ? err.message : 'Push subscription failed.',
    };
  }
}

export async function syncExistingPushSubscription(role: 'admin' | 'visitor'): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await getActiveServiceWorkerRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return false;
    const subJson = sub.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) return false;

    const session = getOrCreateVisitorSession();
    const headers = role === 'admin' ? getAdminHeaders() : { 'Content-Type': 'application/json' };
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subscription: {
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        },
        role,
        visitorId: role === 'visitor' ? session.visitorId : undefined,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function unsubscribeFromWebPush(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  try {
    const reg = await getActiveServiceWorkerRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return true;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function sendTestPushNotification(role: 'admin' | 'visitor'): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const session = getOrCreateVisitorSession();
    const headers = role === 'admin' ? getAdminHeaders() : { 'Content-Type': 'application/json' };
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        role,
        visitorId: role === 'visitor' ? session.visitorId : undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      error?: string;
    };
    return {
      success: Boolean(data.success),
      message: data.message || data.error || 'Could not dispatch test push.',
    };
  } catch {
    return { success: false, message: 'Network error while dispatching test push.' };
  }
}

/**
 * Displays a Service Worker local notification when tab is backgrounded/hidden
 * (used alongside server Web Push to ensure zero missed alerts).
 */
export async function showServiceWorkerNotification(
  title: string,
  body: string,
  url: string = '/',
  tag?: string
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  if (typeof document !== 'undefined' && !document.hidden) return;

  try {
    const reg = await getActiveServiceWorkerRegistration();
    if (reg && reg.showNotification) {
      await reg.showNotification(title, {
        body,
        icon: '/og-logo.png',
        badge: '/apple-touch-icon.png',
        tag: tag || `grindr-local-${Date.now()}`,
        data: { url },
      });
      return;
    }
  } catch {
    // Fallback below
  }

  try {
    new Notification(title, {
      body,
      icon: '/og-logo.png',
      tag: tag || 'grindr-alert',
    });
  } catch {
    // Ignore iframe Notification restrictions
  }
}
