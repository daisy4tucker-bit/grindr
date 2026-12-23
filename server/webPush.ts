import * as webpush from 'web-push';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');

export interface PushKeys {
  p256dh: string;
  auth: string;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: PushKeys;
  role: 'admin' | 'visitor';
  visitorId?: string;
  userAgent?: string;
  createdAt: number;
  lastActiveAt: number;
}

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.error('Failed to create .data dir for push notifications:', err);
  }
}

function initVapid(): VapidConfig {
  ensureDataDir();

  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:support@grindr.site').trim();

  if (envPublic && envPrivate) {
    webpush.setVapidDetails(subject, envPublic, envPrivate);
    return { publicKey: envPublic, privateKey: envPrivate, subject };
  }

  try {
    if (fs.existsSync(VAPID_FILE)) {
      const content = fs.readFileSync(VAPID_FILE, 'utf-8');
      const parsed = JSON.parse(content) as VapidConfig;
      if (parsed.publicKey && parsed.privateKey) {
        webpush.setVapidDetails(parsed.subject || subject, parsed.publicKey, parsed.privateKey);
        return parsed;
      }
    }
  } catch {
    // Regenerate if malformed
  }

  // Generate new persistent VAPID keypair
  const generated = webpush.generateVAPIDKeys();
  const config: VapidConfig = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };

  try {
    fs.writeFileSync(VAPID_FILE, JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist VAPID keys to disk:', err);
  }

  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return config;
}

const vapidConfig = initVapid();

let subscriptions: StoredPushSubscription[] = [];

function loadSubscriptions(): void {
  ensureDataDir();
  try {
    if (fs.existsSync(SUBSCRIPTIONS_FILE)) {
      const content = fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        subscriptions = parsed.filter(
          (s) => s && typeof s.endpoint === 'string' && s.keys && s.keys.p256dh && s.keys.auth
        );
      }
    }
  } catch (err) {
    console.warn('Could not read push subscriptions, starting fresh:', err);
    subscriptions = [];
  }
}

loadSubscriptions();

function saveSubscriptions(): void {
  ensureDataDir();
  try {
    fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(subscriptions, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save push subscriptions to disk:', err);
  }
}

function hashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
}

export function getVapidPublicKey(): string {
  return vapidConfig.publicKey;
}

export function saveSubscription(payload: {
  endpoint: string;
  keys: PushKeys;
  role: 'admin' | 'visitor';
  visitorId?: string;
  userAgent?: string;
}): StoredPushSubscription {
  const id = hashEndpoint(payload.endpoint);
  const now = Date.now();

  const existingIdx = subscriptions.findIndex((s) => s.endpoint === payload.endpoint);
  if (existingIdx !== -1) {
    subscriptions[existingIdx] = {
      ...subscriptions[existingIdx],
      role: payload.role,
      visitorId: payload.visitorId || subscriptions[existingIdx].visitorId,
      userAgent: payload.userAgent || subscriptions[existingIdx].userAgent,
      lastActiveAt: now,
    };
    saveSubscriptions();
    return subscriptions[existingIdx];
  }

  const record: StoredPushSubscription = {
    id,
    endpoint: payload.endpoint,
    keys: payload.keys,
    role: payload.role,
    visitorId: payload.visitorId,
    userAgent: payload.userAgent,
    createdAt: now,
    lastActiveAt: now,
  };

  subscriptions.push(record);
  saveSubscriptions();
  return record;
}

export function removeSubscription(endpoint: string): boolean {
  const prevCount = subscriptions.length;
  subscriptions = subscriptions.filter((s) => s.endpoint !== endpoint);
  if (subscriptions.length !== prevCount) {
    saveSubscriptions();
    return true;
  }
  return false;
}

export function getActiveSubscriptionsCount(): { total: number; admin: number; visitor: number } {
  const admin = subscriptions.filter((s) => s.role === 'admin').length;
  const visitor = subscriptions.filter((s) => s.role === 'visitor').length;
  return { total: subscriptions.length, admin, visitor };
}

export async function sendPushToSubscription(
  sub: StoredPushSubscription,
  payload: {
    title: string;
    body: string;
    url?: string;
    icon?: string;
    badge?: string;
    tag?: string;
    data?: Record<string, unknown>;
  }
): Promise<boolean> {
  const pushPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: payload.icon || '/og-logo.png',
    badge: payload.badge || '/apple-touch-icon.png',
    tag: payload.tag || 'grindr-notification',
    data: {
      url: payload.url || (sub.role === 'admin' ? '/admin' : '/'),
      ...payload.data,
    },
  });

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: sub.keys,
      },
      pushPayload,
      {
        TTL: 86400, // 24 hours
        urgency: 'high',
      }
    );
    sub.lastActiveAt = Date.now();
    return true;
  } catch (error: unknown) {
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) {
      // Endpoint is expired or unsubscribed by user; prune it
      removeSubscription(sub.endpoint);
    }
    return false;
  }
}

export function formatMessagePushBody(msg: {
  text?: string;
  tapType?: string;
  mediaType?: string;
  isAudio?: boolean;
  isLocation?: boolean;
  locationName?: string;
  imageUrl?: string;
  videoUrl?: string;
}): string {
  if (msg.text && msg.text.trim()) {
    return msg.text.trim().slice(0, 140);
  }
  if (msg.tapType) {
    return `Sent a "${msg.tapType}" tap`;
  }
  if (msg.isAudio) {
    return 'Sent a voice message';
  }
  if (msg.isLocation) {
    return msg.locationName ? `Shared location: ${msg.locationName}` : 'Shared a location pin';
  }
  if (msg.videoUrl || msg.mediaType === 'video') {
    return 'Sent a video';
  }
  if (msg.imageUrl || msg.mediaType === 'image') {
    return 'Sent a photo';
  }
  return 'Sent a new message';
}

export async function sendChatMessagePush(event: {
  conversationId: string;
  visitorId: string;
  profileId: string;
  senderRole: 'visitor' | 'escort';
  messageText: string;
  providerName?: string;
  visitorLabel?: string;
}): Promise<{ adminSent: number; visitorSent: number }> {
  let adminSent = 0;
  let visitorSent = 0;

  const isEscortReply = event.senderRole === 'escort';

  if (isEscortReply) {
    // Notify the targeted visitor
    const targetVisitorSubs = subscriptions.filter(
      (s) => s.role === 'visitor' && s.visitorId === event.visitorId
    );

    const isSupportReply = event.profileId === 'customer-service';
    const providerTitle = isSupportReply
      ? 'Support / Admin sent you a message'
      : event.providerName
      ? `${event.providerName} sent you a message`
      : 'New chat message received';

    const snippet = (event.messageText || 'Sent a new message').slice(0, 140);
    const targetUrl = `/?chat=${encodeURIComponent(event.profileId)}`;

    await Promise.all(
      targetVisitorSubs.map(async (sub) => {
        const ok = await sendPushToSubscription(sub, {
          title: providerTitle,
          body: snippet,
          url: targetUrl,
          tag: `chat-msg-${event.profileId}`,
          data: {
            url: targetUrl,
            profileId: event.profileId,
            conversationId: event.conversationId,
          },
        });
        if (ok) visitorSent++;
      })
    );
  } else {
    // Notify all admin desks
    const adminSubs = subscriptions.filter((s) => s.role === 'admin');
    const vLabel = event.visitorLabel || `Visitor #${event.visitorId.slice(-4).toUpperCase()}`;
    const escortTarget = event.providerName ? ` (${event.providerName})` : '';
    const title = `Message from ${vLabel}${escortTarget}`;
    const snippet = (event.messageText || 'Sent a new message').slice(0, 140);
    const targetUrl = '/admin';

    await Promise.all(
      adminSubs.map(async (sub) => {
        const ok = await sendPushToSubscription(sub, {
          title,
          body: snippet,
          url: targetUrl,
          tag: `admin-chat-${event.conversationId}`,
          data: {
            url: targetUrl,
            conversationId: event.conversationId,
            profileId: event.profileId,
            visitorId: event.visitorId,
          },
        });
        if (ok) adminSent++;
      })
    );
  }

  return { adminSent, visitorSent };
}

export async function sendLoginAlertPush(record: {
  name?: unknown;
  emailOrPhone?: unknown;
  locationCity?: unknown;
}): Promise<number> {
  const adminSubs = subscriptions.filter((s) => s.role === 'admin');
  if (adminSubs.length === 0) return 0;

  const name = String(record.name || 'Visitor');
  const contact = String(record.emailOrPhone || '');
  const city = record.locationCity ? ` · ${String(record.locationCity)}` : '';

  let sent = 0;
  await Promise.all(
    adminSubs.map(async (sub) => {
      const ok = await sendPushToSubscription(sub, {
        title: `New Visitor Sign-In: ${name}`,
        body: `${contact}${city}`.trim() || 'Signed in on Grindr.site',
        url: '/admin',
        tag: `admin-signin-${Date.now()}`,
        data: { url: '/admin', type: 'SIGN_IN' },
      });
      if (ok) sent++;
    })
  );
  return sent;
}

export async function sendTestPush(
  role: 'admin' | 'visitor',
  visitorId?: string
): Promise<{ success: boolean; sentCount: number; message: string }> {
  const targets = subscriptions.filter((s) => {
    if (s.role !== role) return false;
    if (role === 'visitor' && visitorId && s.visitorId !== visitorId) return false;
    return true;
  });

  if (targets.length === 0) {
    return {
      success: false,
      sentCount: 0,
      message: `No active browser push subscriptions found for ${role}. Please enable notifications first.`,
    };
  }

  let sent = 0;
  await Promise.all(
    targets.map(async (sub) => {
      const ok = await sendPushToSubscription(sub, {
        title: role === 'admin' ? '🔔 Admin Desk Alerts Active' : '🔔 Chat Alerts Active',
        body:
          role === 'admin'
            ? 'Web Push Notifications are active! You will be alerted when new visitor messages arrive.'
            : 'You will receive instant alerts on this device when new messages arrive.',
        url: role === 'admin' ? '/admin' : '/',
        tag: `test-${Date.now()}`,
      });
      if (ok) sent++;
    })
  );

  return {
    success: sent > 0,
    sentCount: sent,
    message: `Test push sent to ${sent} active device(s).`,
  };
}
