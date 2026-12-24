import express from 'express';
import compression from 'compression';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import {
  detectAndTranslateToEnglish,
  getLanguageDisplayName,
  hasGeminiTranslationConfigured,
  normalizeLangCode,
  translateFromEnglishToLanguage,
  translateUiStringsBatch,
} from './server/translation.ts';
import {
  formatMessagePushBody,
  getActiveSubscriptionsCount,
  getVapidPublicKey,
  removeSubscription,
  saveSubscription,
  sendChatMessagePush,
  sendLoginAlertPush,
  sendTestPush,
} from './server/webPush.ts';
import {
  dispatchOfflineVisitorAlerts,
  getPublicAlertStatus,
  linkVisitorTelegramByToken,
  sanitizeVisitorId,
  updateVisitorAlertContact,
} from './server/visitorAlerts.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'grinnnnn-db.json');

const TELEGRAM_CONFIG_PATH = path.join(DATA_DIR, 'telegram-config.json');
const MEDIA_CACHE_DIR = path.join(DATA_DIR, 'media-cache');

const DEFAULT_FIREBASE_PROJECT_ID = 'project-637b0a67-8b7c-4310-900';
const DEFAULT_FIREBASE_DB_ID = 'ai-studio-3ce05180-b546-4939-a018-357051c96036';
const DEFAULT_FIREBASE_API_KEY = 'AIzaSyC2JtKgSIatModQ13rXNxtLqxxLTqCCIhw';

function isPrivateOrDisallowedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(clean.slice(7));
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    if (net.isIP(host)) {
      return isPrivateOrDisallowedIp(host) ? null : parsed;
    }
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved || resolved.length === 0) return null;
    if (resolved.some((entry) => isPrivateOrDisallowedIp(entry.address))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isSafeTelegramFilePath(filePath: string | undefined): filePath is string {
  if (!filePath || typeof filePath !== 'string') return false;
  if (filePath.includes('..') || path.isAbsolute(filePath) || filePath.includes('\\')) return false;
  return /^[a-zA-Z0-9_.\-/]{1,300}$/.test(filePath);
}

async function syncMessageToFirestoreRest(
  conversationId: string,
  vid: string,
  pid: string,
  msg: StoredMessage,
  unreadCount?: number
): Promise<void> {
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (!projectId || !dbId || !apiKey) return;

  const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;

  const resolvedUnread =
    typeof unreadCount === 'number' && Number.isFinite(unreadCount) && unreadCount >= 0
      ? Math.round(unreadCount)
      : Math.max(0, Math.round(state.conversations[conversationId]?.unreadCount ?? 0));

  try {
    const convUrl = `${baseDocUrl}/conversations/${encodeURIComponent(
      conversationId
    )}?updateMask.fieldPaths=conversationId&updateMask.fieldPaths=visitorId&updateMask.fieldPaths=profileId&updateMask.fieldPaths=unreadCount&updateMask.fieldPaths=updatedAt&key=${encodeURIComponent(apiKey)}`;
    const convPromise = fetch(convUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          conversationId: { stringValue: conversationId },
          visitorId: { stringValue: vid },
          profileId: { stringValue: pid },
          unreadCount: { integerValue: String(resolvedUnread) },
          updatedAt: { integerValue: String(Date.now()) },
        },
      }),
      signal: AbortSignal.timeout(5000),
    });

    const msgUrl = `${baseDocUrl}/conversations/${encodeURIComponent(
      conversationId
    )}/messages/${encodeURIComponent(msg.id)}?key=${encodeURIComponent(apiKey)}`;

    const fields: Record<string, unknown> = {
      id: { stringValue: msg.id },
      senderId: { stringValue: msg.senderId },
      timestamp: { stringValue: msg.timestamp || '' },
      createdAt: { integerValue: String(msg.createdAt || Date.now()) },
      read: { booleanValue: Boolean(msg.read) },
      deliveryStatus: { stringValue: msg.deliveryStatus || 'delivered' },
    };
    if (msg.visitorId) fields.visitorId = { stringValue: msg.visitorId };
    if (msg.text) fields.text = { stringValue: msg.text.slice(0, 4000) };
    if (msg.originalText) fields.originalText = { stringValue: msg.originalText.slice(0, 4000) };
    if (msg.detectedLanguage) fields.detectedLanguage = { stringValue: msg.detectedLanguage };
    if (msg.detectedLanguageName) fields.detectedLanguageName = { stringValue: msg.detectedLanguageName };
    if (msg.translatedTextEn) fields.translatedTextEn = { stringValue: msg.translatedTextEn.slice(0, 4000) };
    if (msg.translatedLang) fields.translatedLang = { stringValue: msg.translatedLang };
    if (msg.translatedLangName) fields.translatedLangName = { stringValue: msg.translatedLangName };
    if (msg.tapType) fields.tapType = { stringValue: msg.tapType };
    if (msg.mediaType) fields.mediaType = { stringValue: msg.mediaType };
    if (msg.imageUrl) fields.imageUrl = { stringValue: msg.imageUrl };
    if (msg.videoUrl) fields.videoUrl = { stringValue: msg.videoUrl };
    if (msg.videoDuration) fields.videoDuration = { stringValue: msg.videoDuration };
    if (msg.thumbnailUrl) fields.thumbnailUrl = { stringValue: msg.thumbnailUrl };
    if (typeof msg.isExpiring === 'boolean') fields.isExpiring = { booleanValue: msg.isExpiring };
    if (typeof msg.isExpired === 'boolean') fields.isExpired = { booleanValue: msg.isExpired };
    if (typeof msg.viewOnceSeconds === 'number') {
      fields.viewOnceSeconds = { integerValue: String(Math.round(msg.viewOnceSeconds)) };
    }
    if (msg.isAudio) fields.isAudio = { booleanValue: true };
    if (msg.audioUrl) fields.audioUrl = { stringValue: msg.audioUrl };
    if (msg.audioDuration) fields.audioDuration = { stringValue: msg.audioDuration };
    if (typeof msg.isLocation === 'boolean') fields.isLocation = { booleanValue: msg.isLocation };
    if (msg.locationName) fields.locationName = { stringValue: msg.locationName };
    if (msg.readAt) fields.readAt = { stringValue: msg.readAt };
    if (typeof msg.readByAdmin === 'boolean') fields.readByAdmin = { booleanValue: msg.readByAdmin };
    if (typeof msg.editedAt === 'number') {
      fields.editedAt = { integerValue: String(Math.round(msg.editedAt)) };
    }

    const msgPromise = fetch(msgUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(5000),
    });

    const [convRes, msgRes] = await Promise.allSettled([convPromise, msgPromise]);
    if (convRes.status === 'fulfilled' && !convRes.value.ok) {
      console.warn(`[firestore] conversation sync HTTP ${convRes.value.status} for ${conversationId}`);
    }
    if (msgRes.status === 'fulfilled' && !msgRes.value.ok) {
      console.warn(`[firestore] message sync HTTP ${msgRes.value.status} for ${conversationId}/${msg.id}`);
    }
  } catch (err) {
    console.warn('[firestore] syncMessageToFirestoreRest warning:', err instanceof Error ? err.message : err);
  }
}

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
  arrayValue?: { values?: FirestoreRestValue[] };
};

function parseFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? n : val.integerValue;
  }
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('mapValue' in val) return parseFirestoreRestFields(val.mapValue?.fields);
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue!.values.map((item) => parseFirestoreRestValue(item))
      : [];
  }
  return undefined;
}

function parseFirestoreRestFields(
  fields: Record<string, FirestoreRestValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    const parsed = parseFirestoreRestValue(v);
    if (parsed !== undefined) {
      out[k] = parsed;
    }
  }
  return out;
}

function mergeRemoteConversationIntoState(remoteConv: Partial<StoredConversation>): boolean {
  if (!remoteConv || typeof remoteConv !== 'object') return false;
  const pid = remoteConv.profileId || (remoteConv.conversationId?.includes('__') ? remoteConv.conversationId.split('__')[1] : '');
  const vid = remoteConv.visitorId || (remoteConv.conversationId?.includes('__') ? remoteConv.conversationId.split('__')[0] : '');
  if (!pid || !vid) return false;
  const cid = remoteConv.conversationId || makeConversationId(vid, pid);

  const localConv = state.conversations[cid];
  const deletedIds = new Set<string>([
    ...(localConv?.deletedMessageIds || []),
    ...(Array.isArray(remoteConv.deletedMessageIds) ? remoteConv.deletedMessageIds : []),
  ]);

  const prevMsgMap = new Map<string, StoredMessage>();
  for (const m of localConv?.messages || []) {
    if (m?.id && !deletedIds.has(m.id)) prevMsgMap.set(m.id, m);
  }

  let changed = false;
  const newlyAddedMsgs: StoredMessage[] = [];
  const updatedMsgsList: StoredMessage[] = [];

  for (const rawMsg of remoteConv.messages || []) {
    if (!rawMsg || !rawMsg.id || deletedIds.has(rawMsg.id)) continue;
    const prev = prevMsgMap.get(rawMsg.id);
    if (!prev) {
      prevMsgMap.set(rawMsg.id, rawMsg);
      newlyAddedMsgs.push(rawMsg);
      changed = true;
    } else {
      const remoteEditedAt = rawMsg.editedAt || 0;
      const localEditedAt = prev.editedAt || 0;
      const textChanged =
        (rawMsg.text || '') !== (prev.text || '') ||
        Boolean(rawMsg.isExpired) !== Boolean(prev.isExpired) ||
        (rawMsg.translatedTextEn || '') !== (prev.translatedTextEn || '');
      if (remoteEditedAt > localEditedAt || (remoteEditedAt === localEditedAt && textChanged && remoteEditedAt > 0)) {
        const mergedMsg = { ...prev, ...rawMsg };
        prevMsgMap.set(rawMsg.id, mergedMsg);
        updatedMsgsList.push(mergedMsg);
        changed = true;
      }
    }
  }

  const removedIds: string[] = [];
  for (const m of localConv?.messages || []) {
    if (m?.id && deletedIds.has(m.id)) {
      removedIds.push(m.id);
      changed = true;
    }
  }

  if (!changed) return false;

  const sortedMsgs = Array.from(prevMsgMap.values()).sort(
    (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
  );
  const lastMsg = sortedMsgs[sortedMsgs.length - 1] ||
    remoteConv.lastMessage ||
    localConv?.lastMessage || {
      id: '0',
      senderId: 'me',
      text: '',
      timestamp: '',
      read: true,
    };

  const addedPartnerUnread = newlyAddedMsgs.filter((m) => m.senderId !== 'me' && !m.read).length;

  const nextConv: StoredConversation = {
    conversationId: cid,
    visitorId: localConv?.visitorId || vid,
    visitorLabel: remoteConv.visitorLabel || localConv?.visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
    visitorLanguage: remoteConv.visitorLanguage || localConv?.visitorLanguage,
    visitorLanguageName: remoteConv.visitorLanguageName || localConv?.visitorLanguageName,
    profileId: pid,
    unreadCount: Math.max(localConv?.unreadCount || 0, (localConv?.unreadCount || 0) + addedPartnerUnread, remoteConv.unreadCount || 0),
    adminUnreadCount: Math.max(localConv?.adminUnreadCount || 0, remoteConv.adminUnreadCount || 0),
    leadStage: remoteConv.leadStage || localConv?.leadStage || 'inquiry',
    adminNotes: remoteConv.adminNotes || localConv?.adminNotes || '',
    updatedAt: Math.max(localConv?.updatedAt || 0, remoteConv.updatedAt || 0, Date.now()),
    deletedMessageIds: Array.from(deletedIds).slice(-50),
    lastMessage: lastMsg,
    messages: sortedMsgs,
  };

  state.conversations[cid] = nextConv;

  for (const m of newlyAddedMsgs) {
    broadcastSSE({
      type: 'NEW_MESSAGE',
      conversationId: cid,
      visitorId: nextConv.visitorId,
      visitorLabel: nextConv.visitorLabel,
      visitorLanguage: nextConv.visitorLanguage,
      visitorLanguageName: nextConv.visitorLanguageName,
      profileId: pid,
      senderRole: m.senderId === 'me' ? 'visitor' : 'escort',
      fromTelegram: m.id.startsWith('msg-tg-') || m.id.startsWith('tg-'),
      message: m,
    });
  }
  for (const m of updatedMsgsList) {
    broadcastSSE({
      type: 'MESSAGE_UPDATED',
      conversationId: cid,
      visitorId: nextConv.visitorId,
      profileId: pid,
      senderRole: m.senderId === 'me' ? 'visitor' : 'escort',
      fromTelegram: m.id.startsWith('msg-tg-') || m.id.startsWith('tg-'),
      message: m,
    });
  }
  for (const deletedId of removedIds) {
    broadcastSSE({
      type: 'MESSAGE_DELETED',
      conversationId: cid,
      visitorId: nextConv.visitorId,
      profileId: pid,
      senderRole: 'escort',
      fromTelegram: true,
      messageId: deletedId,
    });
  }

  return true;
}

let lastRemoteSharedSyncAt = 0;
let remoteSharedSyncPromise: Promise<void> | null = null;
let firestoreReadBackoffUntil = 0;

function noteFirestoreReadStatus(status: number) {
  if (status === 429) {
    firestoreReadBackoffUntil = Date.now() + 10 * 60 * 1000;
  }
}

async function syncRemoteSharedConversationsThrottled(force = false): Promise<void> {
  const now = Date.now();
  if (now < firestoreReadBackoffUntil) return;
  if (!force && now - lastRemoteSharedSyncAt < 3_000) return;
  if (remoteSharedSyncPromise) return remoteSharedSyncPromise;

  remoteSharedSyncPromise = (async () => {
    const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
    const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
    const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
    if (!projectId || !dbId || !apiKey) return;

    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1?key=${encodeURIComponent(
      apiKey
    )}`;

    try {
      const res = await fetch(docUrl, {
        signal: AbortSignal.timeout(2500),
        cache: 'no-store',
      });
      lastRemoteSharedSyncAt = Date.now();
      noteFirestoreReadStatus(res.status);
      if (!res.ok) return;
      const doc = (await res.json()) as { fields?: { payload?: { stringValue?: string } } };
      const raw = doc?.fields?.payload?.stringValue;
      if (!raw) return;
      const parsed = JSON.parse(raw) as { conversations?: Record<string, Partial<StoredConversation>> };
      if (!parsed?.conversations || typeof parsed.conversations !== 'object') return;

      let anyChanged = false;
      for (const conv of Object.values(parsed.conversations)) {
        if (mergeRemoteConversationIntoState(conv)) {
          anyChanged = true;
        }
      }
      if (anyChanged) {
        saveState();
      }
    } catch {
      // Non-fatal Firestore read failure
    } finally {
      remoteSharedSyncPromise = null;
    }
  })();

  return remoteSharedSyncPromise;
}

const visitorFirestoreSyncTimestamps = new Map<string, number>();
const visitorFirestoreSyncInFlight = new Map<string, Promise<void>>();

async function syncFirestoreVisitorMessagesThrottled(visitorId: string): Promise<void> {
  const vid = sanitizeIdPart(visitorId || '', '');
  if (!vid) return;

  const now = Date.now();
  if (now < firestoreReadBackoffUntil) return;
  const lastAt = visitorFirestoreSyncTimestamps.get(vid) || 0;
  if (now - lastAt < 2_500) return;
  const existingPromise = visitorFirestoreSyncInFlight.get(vid);
  if (existingPromise) return existingPromise;

  const run = (async () => {
    const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
    const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
    const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
    if (!projectId || !dbId || !apiKey) return;

    try {
      const visitorTag = vid.slice(-4).toUpperCase();
      const syntheticTagId = visitorTag ? `vis_tag_${visitorTag}`.toLowerCase() : '';
      const vidLower = vid.toLowerCase();

      const candidateCids = new Map<string, { visitorId: string; profileId: string }>();
      const csCid = makeConversationId(vid, 'customer-service');
      candidateCids.set(csCid, { visitorId: vid, profileId: 'customer-service' });

      const sortedMatches = Object.values(state.conversations)
        .filter((conv) => {
          const convVid = (conv.visitorId || '').toLowerCase();
          return (
            Boolean(conv.profileId) &&
            (convVid === vidLower ||
              (Boolean(syntheticTagId) && convVid === syntheticTagId) ||
              (Boolean(visitorTag) && (conv.visitorId || '').toUpperCase().endsWith(visitorTag)))
          );
        })
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      for (const conv of sortedMatches) {
        if (candidateCids.size >= 2) break;
        const cid = conv.conversationId || makeConversationId(conv.visitorId, conv.profileId);
        candidateCids.set(cid, { visitorId: conv.visitorId || vid, profileId: conv.profileId });
      }

      const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(dbId)}/documents`;

      let anyChanged = false;
      await Promise.all(
        Array.from(candidateCids.entries()).map(async ([cid, meta]) => {
          try {
            if (Date.now() < firestoreReadBackoffUntil) return;
            const queryUrl = `${baseDocsUrl}/conversations/${encodeURIComponent(
              cid
            )}:runQuery?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(queryUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                structuredQuery: {
                  from: [{ collectionId: 'messages' }],
                  orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' }],
                  limit: 60,
                },
              }),
              signal: AbortSignal.timeout(2500),
            });
            noteFirestoreReadStatus(res.status);
            if (!res.ok) return;
            const rows = (await res.json()) as Array<{
              document?: { fields?: Record<string, FirestoreRestValue> };
            }>;
            if (!Array.isArray(rows) || rows.length === 0) return;

            const msgs: StoredMessage[] = [];
            for (const row of rows) {
              if (!row?.document?.fields) continue;
              const parsed = parseFirestoreRestFields(row.document.fields) as unknown as StoredMessage;
              if (parsed && parsed.id && parsed.senderId) {
                msgs.push(parsed);
              }
            }
            if (msgs.length === 0) return;

            if (
              mergeRemoteConversationIntoState({
                conversationId: cid,
                visitorId: meta.visitorId,
                profileId: meta.profileId,
                messages: msgs,
                lastMessage: msgs[msgs.length - 1],
              })
            ) {
              anyChanged = true;
            }
          } catch {
            // ignore per-thread error
          }
        })
      );

      visitorFirestoreSyncTimestamps.set(vid, Date.now());
      if (anyChanged) {
        saveState();
      }
    } finally {
      visitorFirestoreSyncInFlight.delete(vid);
    }
  })();

  visitorFirestoreSyncInFlight.set(vid, run);
  return run;
}

const externalWebhookVisitorTimestamps = new Map<string, number>();
const externalWebhookVisitorInFlight = new Map<string, Promise<void>>();
let lastExternalWebhookAdminSyncAt = 0;
let externalWebhookAdminInFlight: Promise<void> | null = null;
const recentActiveVisitorIds = new Map<string, number>();

function getExternalWebhookOrigin(): string {
  if (!activeExternalWebhookUrl) return '';
  try {
    return new URL(activeExternalWebhookUrl).origin;
  } catch {
    return '';
  }
}

async function syncExternalWebhookStateForVisitorThrottled(visitorId: string): Promise<void> {
  const origin = getExternalWebhookOrigin();
  const vid = sanitizeIdPart(visitorId || '', '');
  if (!origin || !vid) return;

  const now = Date.now();
  const lastAt = externalWebhookVisitorTimestamps.get(vid) || 0;
  if (now - lastAt < 500) return;
  const existing = externalWebhookVisitorInFlight.get(vid);
  if (existing) return existing;

  const run = (async () => {
    try {
      const res = await fetch(`${origin}/api/chat/state?visitorId=${encodeURIComponent(vid)}&realtime=1`, {
        signal: AbortSignal.timeout(2500),
        cache: 'no-store',
      });
      externalWebhookVisitorTimestamps.set(vid, Date.now());
      if (!res.ok) return;
      const payload = (await res.json()) as {
        conversations?: Record<string, Partial<StoredConversation>>;
      };
      if (!payload?.conversations || typeof payload.conversations !== 'object') return;
      let anyChanged = false;
      for (const conv of Object.values(payload.conversations)) {
        if (mergeRemoteConversationIntoState(conv)) {
          anyChanged = true;
        }
      }
      if (anyChanged) {
        saveState();
      }
    } catch {
      // Non-fatal external webhook sync failure
    } finally {
      externalWebhookVisitorInFlight.delete(vid);
    }
  })();

  externalWebhookVisitorInFlight.set(vid, run);
  return run;
}

let remoteOriginHasBotToken: boolean | null = null;
let lastRemoteStatusCheckedAt = 0;
let externalRelaySeeded = false;
const externalRelayKnownIds = new Set<string>();
const SERVER_BOOT_TS = Date.now();

async function refreshRemoteOriginTelegramStatus(origin: string): Promise<boolean | null> {
  const now = Date.now();
  if (now - lastRemoteStatusCheckedAt < 12_000 && remoteOriginHasBotToken !== null) {
    return remoteOriginHasBotToken;
  }
  try {
    const safeOriginUrl = await assertSafeExternalUrl(origin);
    if (!safeOriginUrl) {
      remoteOriginHasBotToken = false;
      return false;
    }
    const res = await fetch(`${safeOriginUrl.origin}/api/health`, {
      signal: AbortSignal.timeout(3000),
      cache: 'no-store',
    });
    lastRemoteStatusCheckedAt = Date.now();
    if (res.ok) {
      const healthData = (await res.json()) as { telegramReady?: boolean };
      remoteOriginHasBotToken = healthData?.telegramReady === true;
    } else {
      remoteOriginHasBotToken = false;
    }
  } catch {
    // keep prior known state
  }
  return remoteOriginHasBotToken;
}

async function syncExternalWebhookAdminStateThrottled(): Promise<void> {
  const origin = getExternalWebhookOrigin();
  if (!origin) return;

  const now = Date.now();
  if (now - lastExternalWebhookAdminSyncAt < 8000) return;
  if (externalWebhookAdminInFlight) return externalWebhookAdminInFlight;

  externalWebhookAdminInFlight = (async () => {
    try {
      const hasRemoteBot = await refreshRemoteOriginTelegramStatus(origin);
      lastExternalWebhookAdminSyncAt = Date.now();
      if (hasRemoteBot === false) {
        activeExternalWebhookUrl = '';
        void startTelegramPollingLoop();
      }
    } catch {
      // Non-fatal external webhook sync failure
    } finally {
      externalWebhookAdminInFlight = null;
    }
  })();

  return externalWebhookAdminInFlight;
}

async function syncSharedTelegramSettingsToFirestoreRest(cfg: TelegramConfig): Promise<void> {
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (!projectId || !dbId || !apiKey) return;

  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    let existing: Record<string, unknown> = {};
    const getRes = await fetch(docUrl, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (getRes.ok) {
      const doc = (await getRes.json()) as { fields?: { payload?: { stringValue?: string } } };
      const raw = doc?.fields?.payload?.stringValue;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          existing = parsed as Record<string, unknown>;
        }
      }
    }

    const now = Date.now();
    const safeCfg = {
      botToken: '',
      adminChatId: cfg.adminChatId || '',
      enabled: Boolean(cfg.enabled),
      forwardMessages: Boolean(cfg.forwardMessages),
      forwardSignIns: Boolean(cfg.forwardSignIns),
      forwardReports: Boolean(cfg.forwardReports),
      botUsername: cfg.botUsername || '',
      quickPresets: normalizeQuickPresets(cfg.quickPresets),
      autoWelcomeEnabled: Boolean(cfg.autoWelcomeEnabled),
      autoWelcomeMessage: cfg.autoWelcomeMessage || DEFAULT_AUTO_WELCOME_MESSAGE,
      autoWelcomeMovedToShortcutV1: Boolean(cfg.autoWelcomeMovedToShortcutV1),
    };

    const nextPayload = {
      ...existing,
      telegramQuickPresets: safeCfg.quickPresets,
      autoWelcomeEnabled: safeCfg.autoWelcomeEnabled,
      autoWelcomeMessage: safeCfg.autoWelcomeMessage,
      autoWelcomeMovedToShortcutV1: safeCfg.autoWelcomeMovedToShortcutV1,
      telegramPresetsUpdatedAt: now,
      telegramConfig: safeCfg,
      telegramConfigUpdatedAt: now,
    };

    await fetch(docUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          payload: { stringValue: JSON.stringify(nextPayload) },
          updatedAt: { integerValue: String(now) },
        },
      }),
      signal: AbortSignal.timeout(3500),
    });
  } catch {
    // Non-fatal Firestore settings sync failure
  }
}

interface TelegramThreadMapping {
  conversationId: string;
  visitorId: string;
  visitorLabel: string;
  profileId: string;
  providerName: string;
  createdAt: number;
  sentMessageId?: string;
}

interface TelegramQuickPreset {
  id: string;
  label: string;
  message: string;
  includePhoto?: boolean;
  isExpiring?: boolean;
}

const DEFAULT_AUTO_WELCOME_ENABLED = false;

const DEFAULT_AUTO_WELCOME_MESSAGE =
  'Hey! Thanks for reaching out to {name} 😊 how may I serve you?';

const DEFAULT_TELEGRAM_QUICK_PRESETS: TelegramQuickPreset[] = [
  {
    id: 'welcome',
    label: '👋 Welcome Reply',
    message: DEFAULT_AUTO_WELCOME_MESSAGE,
  },
  {
    id: 'available',
    label: '✅ Available Now',
    message: 'Hey handsome! how can i serve you ?',
  },
  {
    id: 'rates',
    label: '💎 Rates',
    message:
      '30mins  (120$)\n1hr (220$)\n1hr 30mins (320$)\n2hrs (420$)\n2hrs30mins (420$)\n3hrs (500$)\nOvernight (800$)',
  },
  {
    id: 'incall',
    label: '📍services norm',
    message:
      "🔥 **YOUR PLEASURE, YOUR FANTASY, YOUR EXPERIENCE!** 🔥\n\nLooking for an unforgettable experience filled with passion, intimacy, and excitement? I'm here to make your time truly special. 💋\n\n✨ **SERVICES & EXPERIENCES**\n- Incall & Outcall\n- Car Calls\n- Sensual 69\n- Cowgirl & Reverse Cowgirl\n- Doggy Style\n- Erotic Body-to-Body Experience\n- Sensual Massage & GFE\n- Passionate Kissing\n- Oral Pleasure (BJ)\n- Intimate, adventurous experiences tailored to your desires.\n\n💕 **YOUR COMFORT IS MY PRIORITY!**\n\nI'm 100.1% committed to making you feel comfortable, appreciated, and relaxed. I'm polite, loving, caring, affectionate, and know how to create an atmosphere filled with chemistry and excitement.\n\nExpect sweetness, confidence, great energy, and an experience worth remembering.\n\n**Come as a stranger, leave with a beautiful memory.** 😘",
  },
  {
    id: 'insession',
    label: '⏳ In Session',
    message:
      "Hey babe, I'm wrapping up a session right now — I'll be free in about 30 mins. Should I hold a spot for you?",
  },
  {
    id: 'photo',
    label: '📸 Send Pic + Hi',
    message: "Hey 😉 Here's a fresh photo from {name}. Let me know when you're free to connect.",
    includePhoto: true,
  },
  {
    id: 'custom_4xzfo',
    label: 'massage services',
    message:
      "🔥 **INDULGE IN PLEASURE, PASSION & TOTAL RELAXATION!** 🔥\n\nReady for an extraordinary experience that awakens your senses and leaves you wanting more? Step into a world of sensual indulgence, relaxation, and unforgettable moments. 💋\n\n### 💋 Intimate Experiences\nAvailable for **Incall, Outcall & Car Call Services.**\n\nEnjoy a variety of intimate experiences, including:\n\n- Anal Play\n- Cowgirl & Reverse Cowgirl\n- Doggy Style\n- 69 & Mutual Pleasure\n- Sensual Rides\n- BDSM & Erotic Experiences\n- Passionate Kissing & Intimate Touch\n- Girlfriend Experience (GFE)\n- Personalized Experiences Tailored to Your Desires\n\n### 🌹 Massage & Body Treatments\n\nRelax, unwind, and let your stress melt away with a selection of massage experiences:\n\n- **Swedish Massage** – Gentle relaxation and stress relief.\n- **Hot Stone Massage** – Warm stones to soothe tired muscles.\n- **Thai Massage** – Stretching and traditional bodywork.\n- **Reiki Energy Healing** – A calming, restorative experience.\n- **Erotic Massage** – Sensual relaxation and intimate indulgence.\n- **Nuru Massage** – A luxurious, full-body sensual massage.\n\n### ❤️ YOUR COMFORT, MY PRIORITY!\n\nExpect warmth, discretion, genuine hospitality, a caring touch, and a truly unforgettable experience tailored to your desires. 😘",
  },
];

function ensureWelcomePresetInList(
  presets: TelegramQuickPreset[],
  welcomeMessage?: string
): TelegramQuickPreset[] {
  const normalized = normalizeQuickPresets(presets);
  const cleanedWelcome = (welcomeMessage || '').trim() || DEFAULT_AUTO_WELCOME_MESSAGE;
  const hasWelcome = normalized.some(
    (p) =>
      p.id === 'welcome' ||
      p.label.toLowerCase().includes('welcome reply') ||
      p.message.trim() === cleanedWelcome
  );
  if (hasWelcome) return normalized;
  if (normalized.length >= 12) return normalized;
  return [
    {
      id: 'welcome',
      label: '👋 Welcome Reply',
      message: cleanedWelcome,
    },
    ...normalized,
  ].slice(0, 12);
}

function normalizeQuickPresets(raw: unknown): TelegramQuickPreset[] {
  if (!Array.isArray(raw)) return DEFAULT_TELEGRAM_QUICK_PRESETS.map((p) => ({ ...p }));
  const cleaned: TelegramQuickPreset[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length && cleaned.length < 12; i++) {
    const item = raw[i] as Partial<TelegramQuickPreset> | null;
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || '').trim().slice(0, 32);
    const message = String(item.message || '').trim().slice(0, 3800);
    if (!label || (!message && !item.includePhoto)) continue;
    let id = String(item.id || `p_${i + 1}`)
      .replace(/[^a-zA-Z0-9_\-]/g, '')
      .slice(0, 20);
    if (!id || seenIds.has(id)) {
      id = `p_${i + 1}_${cleaned.length}`;
    }
    seenIds.add(id);
    cleaned.push({
      id,
      label,
      message,
      includePhoto: Boolean(item.includePhoto),
      isExpiring: Boolean(item.isExpiring),
    });
  }
  return cleaned.length > 0 ? cleaned : DEFAULT_TELEGRAM_QUICK_PRESETS.map((p) => ({ ...p }));
}

interface TelegramConfig {
  botToken: string;
  adminChatId: string;
  enabled: boolean;
  forwardMessages: boolean;
  forwardSignIns: boolean;
  forwardReports: boolean;
  botUsername?: string;
  lastUpdateId?: number;
  quickPresets?: TelegramQuickPreset[];
  autoWelcomeEnabled?: boolean;
  autoWelcomeMessage?: string;
  autoWelcomeMovedToShortcutV1?: boolean;
}

interface DetectedTelegramChat {
  chatId: string;
  title: string;
  username?: string;
  lastSeenAt: number;
}

interface StoredMessage {
  id: string;
  senderId: string;
  visitorId?: string;
  text?: string;
  tapType?: string;
  mediaType?: string;
  imageUrl?: string;
  videoUrl?: string;
  videoDuration?: string;
  thumbnailUrl?: string;
  isExpiring?: boolean;
  isExpired?: boolean;
  viewOnceSeconds?: number;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: string;
  isLocation?: boolean;
  locationName?: string;
  timestamp: string;
  createdAt?: number;
  editedAt?: number;
  read: boolean;
  readAt?: string;
  readByAdmin?: boolean;
  deliveryStatus?: 'sent' | 'delivered' | 'read';
  originalText?: string;
  detectedLanguage?: string;
  detectedLanguageName?: string;
  translatedTextEn?: string;
  translatedLang?: string;
  translatedLangName?: string;
}

interface StoredConversation {
  conversationId: string;
  visitorId: string;
  visitorLabel?: string;
  visitorLanguage?: string;
  visitorLanguageName?: string;
  profileId: string;
  lastMessage: StoredMessage;
  unreadCount: number;
  adminUnreadCount?: number;
  leadStage?: string;
  adminNotes?: string;
  updatedAt?: number;
  deletedMessageIds?: string[];
  messages: StoredMessage[];
}

interface StoredReview {
  id: string;
  profileId: string;
  authorName: string;
  rating: number;
  comment: string;
  dateFormatted: string;
  createdAt: number;
  isVerified?: boolean;
  tag?: string;
}

interface StoredState {
  conversations: Record<string, StoredConversation>;
  signInRecords: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  providerStatuses: Record<string, string>;
  profiles: Array<Record<string, unknown>>;
  deletedProfileIds?: string[];
  deletedProfileTimestamps?: Record<string, number>;
  profileReviews?: Record<string, StoredReview[]>;
  telegramMessageMap?: Record<string, TelegramThreadMapping>;
  pinnedTelegramThread?: TelegramThreadMapping | null;
  lastForwardedTelegramThread?: TelegramThreadMapping | null;
  lastListedTelegramThreads?: TelegramThreadMapping[];
  telegramForwardedMessageIds?: string[];
  adminPasscodeHash?: string;
  adminTokenSecret?: string;
}

const DEFAULT_STATE: StoredState = {
  conversations: {},
  signInRecords: [],
  reports: [],
  providerStatuses: {},
  profiles: [],
  deletedProfileIds: [],
  deletedProfileTimestamps: {},
  profileReviews: {},
  telegramMessageMap: {},
  pinnedTelegramThread: null,
  lastForwardedTelegramThread: null,
  lastListedTelegramThreads: [],
  telegramForwardedMessageIds: [],
  adminPasscodeHash: '',
  adminTokenSecret: '',
};

function sanitizeIdPart(raw: string, fallback: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 64);
  return cleaned || fallback;
}

function makeConversationId(visitorId: string, profileId: string): string {
  return `${sanitizeIdPart(visitorId, 'visitor_default')}__${sanitizeIdPart(profileId, 'profile')}`;
}

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('Could not create .data directory:', err);
  }
}

function loadState(): StoredState {
  ensureDataDir();
  try {
    // Migrate legacy /tmp store if new durable store doesn't exist yet
    const legacyPath = '/tmp/grinnnnn-chat-store.json';
    const targetPath = fs.existsSync(STORE_PATH)
      ? STORE_PATH
      : fs.existsSync(legacyPath)
      ? legacyPath
      : null;

    if (targetPath) {
      const raw = fs.readFileSync(targetPath, 'utf-8');
      const parsed = JSON.parse(raw);
      const rawConvs = parsed.conversations || {};
      const normalizedConvs: Record<string, StoredConversation> = {};

      for (const [key, conv] of Object.entries(rawConvs) as Array<[string, Partial<StoredConversation>]>) {
        if (!conv) continue;
        const pid = conv.profileId || (key.includes('__') ? key.split('__')[1] : key);
        const vid = conv.visitorId || (key.includes('__') ? key.split('__')[0] : 'visitor_legacy');
        const cid = conv.conversationId || makeConversationId(vid, pid);
        normalizedConvs[cid] = {
          conversationId: cid,
          visitorId: vid,
          visitorLabel: conv.visitorLabel || (vid === 'visitor_legacy' ? 'Visitor #Legacy' : `Visitor #${vid.slice(-4).toUpperCase()}`),
          visitorLanguage: conv.visitorLanguage,
          visitorLanguageName: conv.visitorLanguageName,
          profileId: pid,
          unreadCount: conv.unreadCount || 0,
          adminUnreadCount: conv.adminUnreadCount || 0,
          leadStage: conv.leadStage || 'inquiry',
          adminNotes: conv.adminNotes || '',
          updatedAt: conv.updatedAt || Date.now(),
          lastMessage: (conv.lastMessage as StoredMessage) || {
            id: '0',
            senderId: 'me',
            text: '',
            timestamp: '',
            read: true,
          },
          messages: Array.isArray(conv.messages) ? conv.messages : [],
        };
      }

      return {
        conversations: normalizedConvs,
        signInRecords: Array.isArray(parsed.signInRecords) ? parsed.signInRecords : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        providerStatuses: parsed.providerStatuses || {},
        profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
        deletedProfileIds: Array.isArray(parsed.deletedProfileIds) ? parsed.deletedProfileIds : [],
        deletedProfileTimestamps:
          parsed.deletedProfileTimestamps && typeof parsed.deletedProfileTimestamps === 'object'
            ? parsed.deletedProfileTimestamps
            : {},
        profileReviews:
          parsed.profileReviews && typeof parsed.profileReviews === 'object'
            ? parsed.profileReviews
            : {},
        telegramMessageMap:
          parsed.telegramMessageMap && typeof parsed.telegramMessageMap === 'object'
            ? parsed.telegramMessageMap
            : {},
        pinnedTelegramThread:
          parsed.pinnedTelegramThread && typeof parsed.pinnedTelegramThread === 'object'
            ? parsed.pinnedTelegramThread
            : null,
        lastForwardedTelegramThread:
          parsed.lastForwardedTelegramThread && typeof parsed.lastForwardedTelegramThread === 'object'
            ? parsed.lastForwardedTelegramThread
            : null,
        lastListedTelegramThreads: Array.isArray(parsed.lastListedTelegramThreads)
          ? parsed.lastListedTelegramThreads
          : [],
        telegramForwardedMessageIds: Array.isArray(parsed.telegramForwardedMessageIds)
          ? parsed.telegramForwardedMessageIds.filter((id: unknown): id is string => typeof id === 'string').slice(-500)
          : [],
        adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : '',
        adminTokenSecret: typeof parsed.adminTokenSecret === 'string' ? parsed.adminTokenSecret : '',
      };
    }
  } catch (err) {
    console.warn('Could not load chat store:', err);
  }
  return structuredClone(DEFAULT_STATE);
}

const state: StoredState = loadState();

function saveState() {
  try {
    ensureDataDir();
    // Cap telegramMessageMap to newest 1500 entries to prevent file bloat
    if (state.telegramMessageMap) {
      const entries = Object.entries(state.telegramMessageMap);
      if (entries.length > 1500) {
        entries.sort((a, b) => (b[1]?.createdAt || 0) - (a[1]?.createdAt || 0));
        state.telegramMessageMap = Object.fromEntries(entries.slice(0, 1500));
      }
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.warn('Could not persist chat store:', err);
  }
}

function getAdminTokenSecret(): string {
  const envSecret = (process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (state.adminTokenSecret && state.adminTokenSecret.length >= 32) {
    return state.adminTokenSecret;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  state.adminTokenSecret = generated;
  saveState();
  return generated;
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function isAdminPasscodeConfigured(): boolean {
  return Boolean((process.env.ADMIN_PASSCODE || '').trim() || state.adminPasscodeHash);
}

function verifyAdminPasscode(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const cleanInput = input.trim();
  if (!cleanInput) return false;

  if (state.adminPasscodeHash && verifyPasscodeHash(cleanInput, state.adminPasscodeHash)) {
    return true;
  }

  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (!envPass) return false;

  const matchesEnv = (candidate: string): boolean => {
    const a = crypto.createHash('sha256').update(cleanInput).digest();
    const b = crypto.createHash('sha256').update(candidate).digest();
    return crypto.timingSafeEqual(a, b);
  };

  if (matchesEnv(envPass)) return true;

  if (
    envPass.length >= 2 &&
    ((envPass.startsWith('"') && envPass.endsWith('"')) ||
      (envPass.startsWith("'") && envPass.endsWith("'")))
  ) {
    const unquoted = envPass.slice(1, -1).trim();
    if (unquoted && matchesEnv(unquoted)) return true;
  }

  return false;
}

function signAdminToken(ttlMs = 24 * 60 * 60 * 1000): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', iat: now, exp: now + ttlMs }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAdminTokenSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!payloadB64 || !sigB64) return false;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getAdminTokenSecret())
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return decoded?.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function extractAdminTokenFromRequest(req: express.Request): string {
  const auth = req.header('authorization') || '';
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return '';
}

const ADMIN_GOOGLE_EMAIL = 'willybry99@gmail.com';
const verifiedFirebaseIdTokens = new Map<string, number>();

async function verifyFirebaseAdminIdToken(
  idToken: string | undefined
): Promise<{ ok: boolean; email?: string }> {
  const clean = typeof idToken === 'string' ? idToken.trim() : '';
  if (!clean || clean.length < 20 || clean.length > 8192) {
    return { ok: false };
  }
  const cacheKey = crypto.createHash('sha256').update(clean).digest('hex');
  const cachedExp = verifiedFirebaseIdTokens.get(cacheKey);
  if (cachedExp && cachedExp > Date.now()) {
    return { ok: true, email: ADMIN_GOOGLE_EMAIL };
  }

  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (!apiKey) return { ok: false };

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: clean }),
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = data?.users?.[0];
    const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
    if (!user?.emailVerified || email !== ADMIN_GOOGLE_EMAIL) {
      return { ok: false };
    }
    if (verifiedFirebaseIdTokens.size >= 50) {
      const oldestKey = verifiedFirebaseIdTokens.keys().next().value;
      if (oldestKey) verifiedFirebaseIdTokens.delete(oldestKey);
    }
    verifiedFirebaseIdTokens.set(cacheKey, Date.now() + 5 * 60 * 1000);
    return { ok: true, email };
  } catch {
    return { ok: false };
  }
}

function isAdminRequest(req: express.Request): boolean {
  return verifyAdminToken(extractAdminTokenFromRequest(req));
}

async function isAdminRequestAsync(req: express.Request): Promise<boolean> {
  if (isAdminRequest(req)) return true;
  const fbToken = req.header('x-firebase-id-token') || '';
  if (!fbToken) return false;
  const verified = await verifyFirebaseAdminIdToken(fbToken);
  return verified.ok;
}

async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  try {
    if (!(await isAdminRequestAsync(req))) {
      res.status(401).json({ error: 'Unauthorized: admin authentication required' });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
}

function getTelegramWebhookSecret(): string {
  const explicit = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (explicit) return explicit;
  if (!telegramConfig.botToken) return '';
  const seedKey =
    (process.env.ADMIN_TOKEN_SECRET || '').trim() ||
    (process.env.ADMIN_PASSCODE || '').trim() ||
    (process.env.FIREBASE_PROJECT_ID || '').trim() ||
    DEFAULT_FIREBASE_PROJECT_ID;
  return crypto
    .createHmac('sha256', seedKey)
    .update(`tg_webhook:${telegramConfig.botToken}`)
    .digest('base64url')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
}

function loadTelegramConfig(): TelegramConfig {
  ensureDataDir();
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const envChatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  const envEnabled = process.env.TELEGRAM_BRIDGE_ENABLED !== 'false';
  try {
    if (fs.existsSync(TELEGRAM_CONFIG_PATH)) {
      const raw = fs.readFileSync(TELEGRAM_CONFIG_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<TelegramConfig>;
      const botToken = (envToken || parsed.botToken || '').trim();
      const adminChatId = (envChatId || parsed.adminChatId || '').trim();
      return {
        botToken,
        adminChatId,
        enabled:
          typeof parsed.enabled === 'boolean'
            ? parsed.enabled
            : Boolean(botToken && adminChatId),
        forwardMessages: parsed.forwardMessages !== false,
        forwardSignIns: parsed.forwardSignIns !== false,
        forwardReports: parsed.forwardReports !== false,
        botUsername: parsed.botUsername || '',
        lastUpdateId: typeof parsed.lastUpdateId === 'number' ? parsed.lastUpdateId : 0,
        quickPresets: normalizeQuickPresets(parsed.quickPresets),
        autoWelcomeEnabled:
          typeof parsed.autoWelcomeEnabled === 'boolean'
            ? parsed.autoWelcomeEnabled
            : DEFAULT_AUTO_WELCOME_ENABLED,
        autoWelcomeMessage:
          typeof parsed.autoWelcomeMessage === 'string' && parsed.autoWelcomeMessage.trim()
            ? parsed.autoWelcomeMessage
            : DEFAULT_AUTO_WELCOME_MESSAGE,
        autoWelcomeMovedToShortcutV1: Boolean(parsed.autoWelcomeMovedToShortcutV1),
      };
    }
  } catch (err) {
    console.warn('Could not load Telegram config:', err);
  }
  return {
    botToken: envToken,
    adminChatId: envChatId,
    enabled: Boolean(envToken && envChatId),
    forwardMessages: true,
    forwardSignIns: true,
    forwardReports: true,
    botUsername: '',
    lastUpdateId: 0,
    quickPresets: normalizeQuickPresets(undefined),
    autoWelcomeEnabled: DEFAULT_AUTO_WELCOME_ENABLED,
    autoWelcomeMessage: DEFAULT_AUTO_WELCOME_MESSAGE,
    autoWelcomeMovedToShortcutV1: true,
  };
}

let telegramConfig: TelegramConfig = loadTelegramConfig();
let telegramAutoWelcomeMigrated = false;
if (!telegramConfig.autoWelcomeMovedToShortcutV1) {
  telegramConfig = {
    ...telegramConfig,
    autoWelcomeEnabled: false,
    quickPresets: ensureWelcomePresetInList(
      telegramConfig.quickPresets || DEFAULT_TELEGRAM_QUICK_PRESETS,
      telegramConfig.autoWelcomeMessage
    ),
    autoWelcomeMovedToShortcutV1: true,
  };
  telegramAutoWelcomeMigrated = true;
  saveTelegramConfig();
}
let telegramLastError: string | null = null;
let telegramLastPollAt: number | null = null;
let telegramPollActive = false;
let telegramPollNonce = 0;
let activeExternalWebhookUrl = '';
const detectedTelegramChats = new Map<string, DetectedTelegramChat>();
let pendingTelegramMedia: {
  payload: {
    text?: string;
    mediaType?: 'image' | 'video' | 'audio' | 'location';
    imageUrl?: string;
    videoUrl?: string;
    videoDuration?: string;
    isExpiring?: boolean;
    viewOnceSeconds?: number;
    isAudio?: boolean;
    audioUrl?: string;
    audioDuration?: string;
    isLocation?: boolean;
    locationName?: string;
  };
  createdAt: number;
} | null = null;

interface CachedMediaEntry {
  buf: Buffer;
  contentType: string;
}

const telegramMediaCache = new Map<string, CachedMediaEntry>();
const mediaFetchInFlight = new Map<string, Promise<CachedMediaEntry | null>>();
const telegramFileIdCache = new Map<string, string>();

function setRamMediaCache(key: string, entry: CachedMediaEntry) {
  if (telegramMediaCache.size >= 120) {
    const oldestKey = telegramMediaCache.keys().next().value;
    if (oldestKey) telegramMediaCache.delete(oldestKey);
  }
  telegramMediaCache.set(key, entry);
}

function getSafeMediaCacheKey(fileId: string): string {
  return String(fileId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 200);
}

function saveTelegramConfig() {
  try {
    ensureDataDir();
    const tmpPath = `${TELEGRAM_CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(telegramConfig), 'utf-8');
    fs.renameSync(tmpPath, TELEGRAM_CONFIG_PATH);
  } catch (err) {
    console.warn('Could not persist Telegram config:', err);
  }
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 10) return '••••••••';
  return `${token.slice(0, 6)}••••••${token.slice(-4)}`;
}

function getActiveQuickPresets(): TelegramQuickPreset[] {
  return normalizeQuickPresets(telegramConfig.quickPresets);
}

function getTelegramPublicStatus() {
  return {
    enabled: telegramConfig.enabled,
    hasBotToken: Boolean(telegramConfig.botToken),
    botTokenMasked: maskToken(telegramConfig.botToken),
    botUsername: telegramConfig.botUsername || '',
    adminChatId: telegramConfig.adminChatId || '',
    forwardMessages: telegramConfig.forwardMessages,
    forwardSignIns: telegramConfig.forwardSignIns,
    forwardReports: telegramConfig.forwardReports,
    connected: Boolean(telegramConfig.botToken && telegramConfig.adminChatId && telegramConfig.enabled && !telegramLastError),
    polling: Boolean(telegramPollActive),
    webhookUrl: activeExternalWebhookUrl || undefined,
    lastError: telegramLastError,
    lastPollAt: telegramLastPollAt,
    envConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    envAdminChatConfigured: Boolean(process.env.TELEGRAM_ADMIN_CHAT_ID),
    detectedChats: Array.from(detectedTelegramChats.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt),
    quickPresets: getActiveQuickPresets(),
    autoWelcomeEnabled: Boolean(telegramConfig.autoWelcomeEnabled),
    autoWelcomeMessage: telegramConfig.autoWelcomeMessage || DEFAULT_AUTO_WELCOME_MESSAGE,
    geminiTranslationReady: hasGeminiTranslationConfigured(),
    remoteRelayActive: Boolean(
      activeExternalWebhookUrl &&
        remoteOriginHasBotToken === false &&
        telegramConfig.enabled &&
        telegramConfig.forwardMessages &&
        telegramConfig.botToken &&
        telegramConfig.adminChatId
    ),
  };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getProviderName(profileId: string): string {
  if (profileId === 'customer-service') return 'Customer Service';
  const match = state.profiles.find((p) => String(p.id || '') === profileId);
  if (match && match.name) return String(match.name);
  return profileId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const KNOWN_PROFILE_ID_TO_IMAGE: Record<string, string> = {
  'female-escort-1': '/assets/images/ext_sophia_1.webp',
  'female-escort-2': '/assets/images/ext_victoria_1.webp',
  'female-escort-3': '/assets/images/ext_natalia_1.webp',
  'female-escort-4': '/src/assets/images/aria_1.webp',
  'female-escort-5': '/src/assets/images/scarlett_1.jpg',
  'female-escort-6': '/src/assets/images/nadia_1.webp',
  'female-escort-7': '/src/assets/images/gabriella_1.webp',
  'derek-muscular': '/src/assets/images/portrait_alei_main.jpg',
  'jean-paul': '/src/assets/images/portrait_jean_paul_main.jpg',
  'brock-huge': '/src/assets/images/portrait_huge_guy_1791694840776.jpg',
  mateo: '/src/assets/images/mateo_main.jpg',
  julian: '/src/assets/images/daddy4you_main.jpg',
  manny: '/src/assets/images/portrait_manny_main.jpg',
  'lucas-simp': '/src/assets/images/portrait_lucas_main.jpg',
  nyjah: '/src/assets/images/portrait_nyjah_main.jpg',
  thomas: '/src/assets/images/portrait_thomas_main.jpg',
  shota: '/src/assets/images/portrait_shota_main.jpg',
  'valentina-trans': '/assets/images/ext_valentina_1.webp',
  'chloe-trans': '/src/assets/images/portrait_trans_chloe_1.webp',
  'sasha-trans': '/src/assets/images/portrait_trans_sasha_1.jpg',
  'isabella-trans': '/src/assets/images/portrait_trans_isabella_1.webp',
  'maya-trans': '/src/assets/images/portrait_trans_maya_1.jpg',
  'nikki-trans': '/src/assets/images/portrait_trans_nikki_1.webp',
  'elena-trans': '/src/assets/images/portrait_trans_elena_1.webp',
  'massage-new-1': '/src/assets/images/isabella_1.jpg',
  'massage-new-2': '/assets/images/ext_lily_1.webp',
  'massage-new-3': '/src/assets/images/camila_1.webp',
  'massage-new-8': '/src/assets/images/elena_star_1.jpg',
  'massage-new-9': '/assets/images/ext_luna_1.webp',
};

let distAssetIndexCache: Map<string, string> | null = null;

function resolvePublicAssetUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !trimmed.startsWith('/src/assets/')) return trimmed;
  if (process.env.NODE_ENV !== 'production') return trimmed;

  try {
    if (!distAssetIndexCache) {
      const nextMap = new Map<string, string>();
      const distAssetsDir = path.resolve(process.cwd(), 'dist', 'assets');
      if (fs.existsSync(distAssetsDir)) {
        for (const file of fs.readdirSync(distAssetsDir)) {
          const ext = path.extname(file);
          const base = path.basename(file, ext);
          const unhashed = base.replace(/-[A-Za-z0-9_-]{6,12}$/, '') + ext;
          if (!nextMap.has(unhashed)) {
            nextMap.set(unhashed, `/assets/${file}`);
          }
          if (!nextMap.has(file)) {
            nextMap.set(file, `/assets/${file}`);
          }
        }
      }
      distAssetIndexCache = nextMap;
    }
    const cleanFile = path.basename(trimmed.split('?')[0].split('#')[0]);
    return distAssetIndexCache.get(cleanFile) || trimmed;
  } catch {
    return trimmed;
  }
}

function getProviderImageCandidates(profileId: string, fallbackImage?: string): string[] {
  const match = state.profiles.find((p) => String(p.id || '') === profileId);
  const rawList: string[] = [];
  if (match) {
    if (typeof match.image === 'string' && match.image.trim()) {
      rawList.push(resolvePublicAssetUrl(match.image.trim()));
    }
    if (Array.isArray(match.album)) {
      for (const item of match.album) {
        if (typeof item === 'string' && item.trim()) {
          rawList.push(resolvePublicAssetUrl(item.trim()));
        }
      }
    }
  }
  if (fallbackImage && fallbackImage.trim()) {
    rawList.push(resolvePublicAssetUrl(fallbackImage.trim()));
  }
  const knownImage = KNOWN_PROFILE_ID_TO_IMAGE[profileId];
  if (knownImage) {
    rawList.push(resolvePublicAssetUrl(knownImage));
  }
  return Array.from(new Set(rawList));
}

function recordTelegramMapping(tgMessageId: number | undefined, mapping: TelegramThreadMapping) {
  if (!tgMessageId) return;
  if (!state.telegramMessageMap) state.telegramMessageMap = {};
  state.telegramMessageMap[String(tgMessageId)] = mapping;
  saveState();
}

async function callTelegramApi<T = unknown>(
  token: string,
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15_000
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return (await res.json()) as { ok: boolean; result?: T; description?: string };
}

function getProviderProfileInfo(profileId: string) {
  if (profileId === 'customer-service') {
    return {
      name: 'Customer Service',
      headline: '24/7 Concierge & Membership Support',
      rates: 'Grindr UNLIMITED ($10.99/mo billed annually or $19.99/mo)',
      city: 'Live Support Desk',
      services: 'Membership upgrades, VIP verification & booking assistance',
      status: 'online now',
      primaryImage: '',
    };
  }
  const match = state.profiles.find((p) => String(p.id || '') === profileId) as
    | Record<string, unknown>
    | undefined;
  const name = (match?.name ? String(match.name) : '') || getProviderName(profileId);
  const headline = (match?.headline ? String(match.headline) : '') || 'Private Session & Massage';
  const rates = (match?.rates ? String(match.rates) : '') || 'Ask for current 30m / 60m session rates';
  const city = (match?.locationCity ? String(match.locationCity) : '') || 'Midtown / Private Incall';
  const escortInfo =
    match?.escortInfo && typeof match.escortInfo === 'object'
      ? (match.escortInfo as { services?: unknown[] })
      : null;
  const servicesList = Array.isArray(escortInfo?.services) && escortInfo.services.length > 0
    ? escortInfo.services.map((s) => String(s))
    : Array.isArray(match?.lookingFor) && (match.lookingFor as unknown[]).length > 0
    ? (match.lookingFor as unknown[]).map((s) => String(s))
    : ['Private Incall & Outcall'];
  const services = servicesList.join(', ');
  const rawStatus =
    state.providerStatuses[profileId] ||
    (match?.availabilityStatus ? String(match.availabilityStatus) : 'available');
  const status =
    rawStatus === 'in_session'
      ? 'in a session (free soon)'
      : rawStatus === 'offline'
      ? 'taking bookings by appointment'
      : 'available now';
  const primaryImage =
    (match?.image ? resolvePublicAssetUrl(String(match.image).trim()) : '') ||
    getProviderImageCandidates(profileId)[0] ||
    '';
  return { name, headline, rates, city, services, status, primaryImage };
}

function renderTelegramTemplateText(template: string, profileId: string): string {
  const info = getProviderProfileInfo(profileId);
  return String(template || '')
    .replace(/\{name\}/gi, info.name)
    .replace(/\{headline\}/gi, info.headline)
    .replace(/\{rates\}/gi, info.rates)
    .replace(/\{city\}/gi, info.city)
    .replace(/\{services\}/gi, info.services)
    .replace(/\{status\}/gi, info.status)
    .trim();
}

function renderTelegramPresetPayload(
  preset: TelegramQuickPreset,
  profileId: string
): Parameters<typeof dispatchProviderReplyFromTelegram>[1] {
  const renderedText = renderTelegramTemplateText(preset.message, profileId);
  const info = getProviderProfileInfo(profileId);
  if (preset.includePhoto && info.primaryImage) {
    return {
      mediaType: 'image',
      imageUrl: info.primaryImage,
      text: renderedText || undefined,
      isExpiring: preset.isExpiring || undefined,
      viewOnceSeconds: preset.isExpiring ? 10 : undefined,
    };
  }
  return {
    text: renderedText || `Hi, this is ${info.name}!`,
  };
}

function normalizeShortcutLabel(raw: string): string {
  return String(raw || '')
    .replace(/\uFE0F/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function buildAlertInlineKeyboard(): Record<string, unknown> {
  const presets = getActiveQuickPresets().slice(0, 12);
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < presets.length; i += 2) {
    rows.push(
      presets.slice(i, i + 2).map((p) => ({
        text: p.label,
        callback_data: `qr:${p.id}`.slice(0, 64),
      }))
    );
  }
  rows.push([
    { text: '📌 Pin Thread', callback_data: 'qa:pin' },
    { text: '📋 All Threads', callback_data: 'qa:threads' },
  ]);
  return { inline_keyboard: rows };
}

function buildThreadsInlineKeyboard(
  threads: Array<{ visitorLabel: string; providerName: string }>,
  hasPinned = Boolean(state.pinnedTelegramThread)
): Record<string, unknown> {
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  threads.slice(0, 8).forEach((t, idx) => {
    const shortVisitor = t.visitorLabel.length > 18 ? `${t.visitorLabel.slice(0, 17)}…` : t.visitorLabel;
    const shortProvider = t.providerName.length > 16 ? `${t.providerName.slice(0, 15)}…` : t.providerName;
    rows.push([
      {
        text: `📌 #${idx + 1} ${shortVisitor} → ${shortProvider}`,
        callback_data: `qa:pin_idx:${idx}`,
      },
    ]);
  });
  if (hasPinned) {
    rows.push([{ text: '🔓 Unpin Active Thread', callback_data: 'qa:unpin' }]);
  }
  return { inline_keyboard: rows };
}

function buildPersistentMenuKeyboard(): Record<string, unknown> {
  const presets = getActiveQuickPresets().slice(0, 12);
  const rows: Array<Array<{ text: string }>> = [];
  for (let i = 0; i < presets.length; i += 2) {
    rows.push(presets.slice(i, i + 2).map((p) => ({ text: p.label })));
  }
  rows.push([{ text: '📋 Threads' }, { text: '🔓 Unpin' }]);
  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}

async function answerTelegramCallbackQuery(callbackQueryId: string, text?: string) {
  const token = telegramConfig.botToken;
  if (!token || !callbackQueryId) return;
  try {
    await callTelegramApi(token, 'answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 190), show_alert: false } : {}),
    });
  } catch {
    // Non-fatal
  }
}

async function registerTelegramBotCommands(token: string) {
  if (!token) return;
  try {
    await callTelegramApi(token, 'setMyCommands', {
      commands: [
        { command: 'menu', description: 'Show zero-typing quick-reply keyboard' },
        { command: 'threads', description: 'List active visitor threads with pin buttons' },
        { command: 'unpin', description: 'Clear active thread pin' },
        { command: 'help', description: 'Show Telegram dispatch instructions' },
      ],
    });
  } catch {
    // Non-fatal
  }
}

function buildSentConfirmationKeyboard(): Record<string, unknown> {
  return {
    inline_keyboard: [
      [
        { text: '🗑️ Unsend', callback_data: 'qa:unsend' },
        { text: '📌 Pin Thread', callback_data: 'qa:pin' },
        { text: '📋 All Threads', callback_data: 'qa:threads' },
      ],
    ],
  };
}

async function editTelegramMessageText(chatId: string, messageId: number, html: string) {
  const token = telegramConfig.botToken;
  if (!token || !chatId || !messageId) return;
  try {
    await callTelegramApi(token, 'editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  } catch {
    // Non-fatal
  }
}

function updateDispatchedTelegramMessageText(
  conversationId: string,
  messageId: string,
  newText: string,
  translationMeta?: {
    originalText?: string;
    detectedLanguage?: string;
    detectedLanguageName?: string;
    translatedTextEn?: string;
    translatedLang?: string;
    translatedLangName?: string;
  }
): StoredMessage | null {
  const conv = state.conversations[conversationId];
  if (!conv || !Array.isArray(conv.messages)) return null;
  const idx = conv.messages.findIndex((m) => m.id === messageId);
  if (idx === -1) return null;
  const updatedMsg: StoredMessage = {
    ...conv.messages[idx],
    text: newText,
    ...(translationMeta || {}),
    editedAt: Date.now(),
  };
  conv.messages[idx] = updatedMsg;
  if (conv.lastMessage?.id === messageId) {
    conv.lastMessage = updatedMsg;
  }
  conv.updatedAt = Date.now();
  state.conversations[conversationId] = conv;
  saveState();

  broadcastSSE({
    type: 'MESSAGE_UPDATED',
    conversationId,
    visitorId: conv.visitorId,
    profileId: conv.profileId,
    senderRole: 'escort',
    fromTelegram: true,
    message: updatedMsg,
  });
  void syncMessageToFirestoreRest(conversationId, conv.visitorId, conv.profileId, updatedMsg);
  return updatedMsg;
}

function deleteDispatchedTelegramMessage(conversationId: string, messageId: string): boolean {
  const conv = state.conversations[conversationId];
  if (!conv || !Array.isArray(conv.messages)) return false;
  const beforeLen = conv.messages.length;
  conv.messages = conv.messages.filter((m) => m.id !== messageId);
  if (conv.messages.length === beforeLen && !(conv.deletedMessageIds || []).includes(messageId)) {
    return false;
  }
  conv.deletedMessageIds = Array.from(new Set([...(conv.deletedMessageIds || []), messageId])).slice(-50);
  conv.lastMessage =
    conv.messages[conv.messages.length - 1] || {
      id: '0',
      senderId: 'me',
      text: '',
      timestamp: '',
      read: true,
    };
  conv.updatedAt = Date.now();
  state.conversations[conversationId] = conv;
  saveState();

  broadcastSSE({
    type: 'MESSAGE_DELETED',
    conversationId,
    visitorId: conv.visitorId,
    profileId: conv.profileId,
    senderRole: 'escort',
    fromTelegram: true,
    messageId,
  });
  return true;
}

async function sendTelegramText(
  chatId: string,
  text: string,
  options?: { parseMode?: 'HTML'; replyToMessageId?: number; replyMarkup?: Record<string, unknown> }
): Promise<{ message_id?: number } | null> {
  const token = telegramConfig.botToken;
  if (!token || !chatId) return null;
  const safeText = text.length > 4000 ? `${text.slice(0, 3996)}…` : text;
  try {
    let res = await callTelegramApi<{ message_id: number }>(token, 'sendMessage', {
      chat_id: chatId,
      text: safeText,
      parse_mode: options?.parseMode || 'HTML',
      reply_to_message_id: options?.replyToMessageId,
      disable_web_page_preview: true,
      ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
    });
    if (!res.ok && /can't parse entities|parse_mode|entity/i.test(res.description || '')) {
      const plainText = safeText
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      res = await callTelegramApi<{ message_id: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text: plainText.slice(0, 4000),
        reply_to_message_id: options?.replyToMessageId,
        disable_web_page_preview: true,
        ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
      });
    }
    if (!res.ok) {
      telegramLastError = res.description || 'Failed to send Telegram message';
      console.warn('[telegram] sendMessage error:', telegramLastError);
      return null;
    }
    telegramLastError = null;
    return res.result || null;
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Telegram network error';
    console.warn('[telegram] sendMessage exception:', telegramLastError);
    return null;
  }
}

interface ResolvedTelegramPhoto {
  fileId?: string;
  buf?: Buffer;
  mime: string;
  filename: string;
  externalUrl?: string;
}

function detectMimeFromBuffer(buf: Buffer, fallbackMime = 'image/jpeg'): string {
  if (buf.length >= 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (buf.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  }
  return fallbackMime;
}

async function ensureTelegramCompatiblePhotoBuffer(
  rawBuf: Buffer,
  rawMime: string,
  cacheSeed: string
): Promise<{ buf: Buffer; mime: string; filename: string } | null> {
  if (!rawBuf || rawBuf.length < 100) return null;
  const detectedMime = detectMimeFromBuffer(rawBuf, rawMime);
  const needsConversion =
    (detectedMime !== 'image/jpeg' && detectedMime !== 'image/png') || rawBuf.length > 1_800_000;

  if (!needsConversion) {
    const ext = detectedMime === 'image/png' ? 'png' : 'jpg';
    return { buf: rawBuf, mime: detectedMime, filename: `photo.${ext}` };
  }

  const hash = crypto.createHash('sha1').update(cacheSeed).digest('hex').slice(0, 24);
  const ramKey = `prov_jpg_${hash}`;
  const ramHit = telegramMediaCache.get(ramKey);
  if (ramHit) {
    return { buf: ramHit.buf, mime: 'image/jpeg', filename: 'photo.jpg' };
  }

  const outPath = path.join(MEDIA_CACHE_DIR, `${ramKey}.jpg`);
  try {
    if (fs.existsSync(outPath)) {
      const cachedBuf = fs.readFileSync(outPath);
      if (cachedBuf.length > 100) {
        setRamMediaCache(ramKey, { buf: cachedBuf, contentType: 'image/jpeg' });
        return { buf: cachedBuf, mime: 'image/jpeg', filename: 'photo.jpg' };
      }
    }
  } catch {
    // Continue to conversion
  }

  ensureDataDir();
  if (!fs.existsSync(MEDIA_CACHE_DIR)) {
    fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  }
  const tmpIn = path.join(MEDIA_CACHE_DIR, `tmp_in_${hash}`);
  try {
    fs.writeFileSync(tmpIn, rawBuf);
    await execFileAsync('convert', [
      tmpIn,
      '-auto-orient',
      '-resize',
      '840x840>',
      '-quality',
      '86',
      outPath,
    ]);
    const jpgBuf = fs.readFileSync(outPath);
    if (jpgBuf.length > 100) {
      setRamMediaCache(ramKey, { buf: jpgBuf, contentType: 'image/jpeg' });
      return { buf: jpgBuf, mime: 'image/jpeg', filename: 'photo.jpg' };
    }
  } catch {
    // Fallback to raw JPEG/PNG if possible
    if (detectedMime === 'image/jpeg' || detectedMime === 'image/png') {
      return {
        buf: rawBuf,
        mime: detectedMime,
        filename: detectedMime === 'image/png' ? 'photo.png' : 'photo.jpg',
      };
    }
  } finally {
    try {
      if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
    } catch {
      // ignore cleanup
    }
  }

  return null;
}

function findLocalImagePath(rawUrl: string): string | null {
  const cleanUrl = rawUrl.split('?')[0].split('#')[0];
  const rel = cleanUrl.replace(/^\/+/, '');
  if (!rel || rel.includes('..')) return null;

  const root = process.cwd();
  const directCandidates = [
    path.resolve(root, rel),
    path.resolve(root, 'public', rel),
    path.resolve(root, 'dist', rel),
  ];

  const baseName = path.basename(rel);
  // Also handle Vite-hashed production asset filenames like portrait_manny_main-Ab12Cd34.jpg
  const unhashedBase = baseName.replace(/-[A-Za-z0-9_-]{6,12}(\.[a-zA-Z0-9]+)$/, '$1');
  for (const dir of [path.resolve(root, 'src/assets/images'), path.resolve(root, 'public/assets/images')]) {
    directCandidates.push(path.join(dir, baseName));
    if (unhashedBase !== baseName) {
      directCandidates.push(path.join(dir, unhashedBase));
    }
  }

  for (const candidate of directCandidates) {
    if (!candidate.startsWith(root + path.sep)) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // continue searching
    }
  }
  return null;
}

async function resolvePhotoForTelegram(imageUrl: string): Promise<ResolvedTelegramPhoto | null> {
  if (!imageUrl) return null;

  const cachedTgId = telegramFileIdCache.get(imageUrl);
  if (cachedTgId) {
    return { fileId: cachedTgId, mime: 'image/jpeg', filename: 'photo.jpg' };
  }

  if (imageUrl.startsWith('data:')) {
    const match = /^data:([^;]+);base64,(.+)$/.exec(imageUrl);
    if (!match) return null;
    const rawMime = match[1] || 'image/jpeg';
    const rawBuf = Buffer.from(match[2], 'base64');
    const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, rawMime, imageUrl.slice(0, 256));
    return normalized ? { ...normalized } : null;
  }

  if (imageUrl.startsWith('/api/media/telegram/')) {
    const fileIdMatch = /^\/api\/media\/telegram\/([^?]+)/.exec(imageUrl);
    if (fileIdMatch?.[1]) {
      const fileId = decodeURIComponent(fileIdMatch[1]);
      const cached = await fetchAndCacheTelegramFile(telegramConfig.botToken, fileId, 'image/jpeg');
      if (cached) {
        const normalized = await ensureTelegramCompatiblePhotoBuffer(cached.buf, cached.contentType, fileId);
        return normalized ? { ...normalized } : null;
      }
    }
    return null;
  }

  if (/^https?:\/\//i.test(imageUrl)) {
    const safeUrl = await assertSafeExternalUrl(imageUrl);
    if (!safeUrl) return null;

    const hash = crypto.createHash('sha1').update(safeUrl.toString()).digest('hex').slice(0, 24);
    const ramKey = `remote_img_${hash}`;
    const ramHit = telegramMediaCache.get(ramKey);
    if (ramHit) {
      const normalized = await ensureTelegramCompatiblePhotoBuffer(ramHit.buf, ramHit.contentType, safeUrl.toString());
      if (normalized) return { ...normalized };
    }

    try {
      const resp = await fetch(safeUrl.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'image/*,*/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      if (resp.ok) {
        const contentLen = Number(resp.headers.get('content-length') || 0);
        if (contentLen <= 10 * 1024 * 1024) {
          const arr = await resp.arrayBuffer();
          if (arr.byteLength <= 10 * 1024 * 1024) {
            const rawBuf = Buffer.from(arr);
            const headerMime = (resp.headers.get('content-type') || '').split(';')[0].trim();
            const detected = detectMimeFromBuffer(rawBuf, headerMime || 'image/jpeg');
            if (rawBuf.length > 200 && detected.startsWith('image/')) {
              setRamMediaCache(ramKey, { buf: rawBuf, contentType: detected });
              const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, detected, safeUrl.toString());
              if (normalized) return { ...normalized };
            }
          }
        }
      }
    } catch {
      // Fall through to let Telegram try fetching the validated external URL directly
    }
    return { externalUrl: safeUrl.toString(), mime: 'image/jpeg', filename: 'photo.jpg' };
  }

  // Local image asset path (/src/assets/images/..., /assets/images/..., etc.)
  const localPath = findLocalImagePath(imageUrl);
  if (localPath) {
    const localHash = crypto.createHash('sha1').update(localPath).digest('hex').slice(0, 24);
    const localRamKey = `local_tg_${localHash}`;
    const localRamHit = telegramMediaCache.get(localRamKey);
    if (localRamHit) {
      return {
        buf: localRamHit.buf,
        mime: localRamHit.contentType,
        filename: localRamHit.contentType === 'image/png' ? 'photo.png' : 'photo.jpg',
      };
    }
    try {
      const rawBuf = fs.readFileSync(localPath);
      const ext = path.extname(localPath).toLowerCase();
      const rawMime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg';
      const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, rawMime, localPath);
      if (normalized) {
        setRamMediaCache(localRamKey, { buf: normalized.buf, contentType: normalized.mime });
        return { ...normalized };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Fallback to external webhook origin for relative paths uploaded remotely (e.g. /uploads/...)
  const remoteOrigin = getExternalWebhookOrigin();
  if (imageUrl.startsWith('/') && remoteOrigin) {
    const remoteUrl = `${remoteOrigin}${imageUrl}`;
    const safeRemoteUrl = await assertSafeExternalUrl(remoteUrl);
    if (!safeRemoteUrl) return null;
    try {
      const resp = await fetch(safeRemoteUrl.toString(), {
        headers: { Accept: 'image/*,*/*;q=0.8' },
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      if (resp.ok) {
        const contentLen = Number(resp.headers.get('content-length') || 0);
        if (contentLen <= 10 * 1024 * 1024) {
          const arr = await resp.arrayBuffer();
          if (arr.byteLength <= 10 * 1024 * 1024) {
            const rawBuf = Buffer.from(arr);
            const headerMime = (resp.headers.get('content-type') || '').split(';')[0].trim();
            const detected = detectMimeFromBuffer(rawBuf, headerMime || 'image/jpeg');
            if (rawBuf.length > 200 && detected.startsWith('image/')) {
              const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, detected, safeRemoteUrl.toString());
              if (normalized) return { ...normalized };
            }
          }
        }
      }
    } catch {
      // ignore
    }
    return { externalUrl: safeRemoteUrl.toString(), mime: 'image/jpeg', filename: 'photo.jpg' };
  }

  return null;
}

async function sendTelegramPhoto(
  chatId: string,
  imageUrl: string,
  caption: string,
  options?: { replyToMessageId?: number; replyMarkup?: Record<string, unknown> }
): Promise<{ message_id?: number } | null> {
  const token = telegramConfig.botToken;
  if (!token || !chatId) return null;

  const resolved = await resolvePhotoForTelegram(imageUrl);
  if (!resolved) return null;

  try {
    if (resolved.fileId) {
      const res = await callTelegramApi<{ message_id: number; photo?: Array<{ file_id: string }> }>(
        token,
        'sendPhoto',
        {
          chat_id: chatId,
          photo: resolved.fileId,
          caption,
          parse_mode: 'HTML',
          reply_to_message_id: options?.replyToMessageId,
          ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
        }
      );
      if (res.ok && res.result) {
        telegramLastError = null;
        return { message_id: res.result.message_id };
      }
      // Clear stale cached file_id and fall through to fresh upload
      telegramFileIdCache.delete(imageUrl);
      const fresh = await resolvePhotoForTelegram(imageUrl);
      if (fresh?.buf) {
        resolved.fileId = undefined;
        resolved.buf = fresh.buf;
        resolved.mime = fresh.mime;
        resolved.filename = fresh.filename;
      } else if (fresh?.externalUrl) {
        resolved.fileId = undefined;
        resolved.externalUrl = fresh.externalUrl;
      } else {
        return null;
      }
    }

    if (resolved.buf) {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', caption);
      form.append('parse_mode', 'HTML');
      if (options?.replyToMessageId) {
        form.append('reply_to_message_id', String(options.replyToMessageId));
      }
      if (options?.replyMarkup) {
        form.append('reply_markup', JSON.stringify(options.replyMarkup));
      }
      form.append('photo', new Blob([new Uint8Array(resolved.buf)], { type: resolved.mime }), resolved.filename);
      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json()) as {
        ok: boolean;
        result?: { message_id: number; photo?: Array<{ file_id: string }> };
        description?: string;
      };
      if (json.ok && json.result) {
        telegramLastError = null;
        const bestPhoto = json.result.photo?.[json.result.photo.length - 1];
        if (bestPhoto?.file_id) {
          telegramFileIdCache.set(imageUrl, bestPhoto.file_id);
        }
        return { message_id: json.result.message_id };
      }
      telegramLastError = json.description || 'Failed to upload photo to Telegram';
      return null;
    }

    if (resolved.externalUrl) {
      const res = await callTelegramApi<{ message_id: number; photo?: Array<{ file_id: string }> }>(
        token,
        'sendPhoto',
        {
          chat_id: chatId,
          photo: resolved.externalUrl,
          caption,
          parse_mode: 'HTML',
          reply_to_message_id: options?.replyToMessageId,
          ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
        }
      );
      if (res.ok && res.result) {
        telegramLastError = null;
        const bestPhoto = res.result.photo?.[res.result.photo.length - 1];
        if (bestPhoto?.file_id) {
          telegramFileIdCache.set(imageUrl, bestPhoto.file_id);
        }
        return { message_id: res.result.message_id };
      }
    }
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Telegram photo error';
  }
  return null;
}

async function sendTelegramPhotoFromCandidates(
  chatId: string,
  candidates: string[],
  caption: string,
  options?: { replyToMessageId?: number; replyMarkup?: Record<string, unknown> }
): Promise<{ message_id?: number } | null> {
  for (const candidate of candidates.slice(0, 2)) {
    if (!candidate) continue;
    const result = await sendTelegramPhoto(chatId, candidate, caption, options);
    if (result?.message_id) return result;
  }
  return null;
}

async function sendTelegramMediaGroupWithCaption(
  chatId: string,
  providerCandidates: string[],
  visitorImageUrl: string,
  caption: string
): Promise<number[] | null> {
  const token = telegramConfig.botToken;
  if (!token || !chatId) return null;

  let resolvedProvider: ResolvedTelegramPhoto | null = null;
  let chosenProviderUrl = '';
  for (const cand of providerCandidates) {
    const res = await resolvePhotoForTelegram(cand);
    if (res && (res.fileId || res.buf || res.externalUrl)) {
      resolvedProvider = res;
      chosenProviderUrl = cand;
      break;
    }
  }
  if (!resolvedProvider) return null;

  const resolvedVisitor = await resolvePhotoForTelegram(visitorImageUrl);
  if (!resolvedVisitor) return null;

  try {
    const form = new FormData();
    form.append('chat_id', chatId);

    const mediaArray: Array<Record<string, unknown>> = [];
    const items = [
      { resolved: resolvedProvider, sourceUrl: chosenProviderUrl, withCaption: true },
      { resolved: resolvedVisitor, sourceUrl: visitorImageUrl, withCaption: false },
    ];

    items.forEach((item, idx) => {
      const entry: Record<string, unknown> = { type: 'photo' };
      if (item.resolved.fileId) {
        entry.media = item.resolved.fileId;
      } else if (item.resolved.externalUrl) {
        entry.media = item.resolved.externalUrl;
      } else if (item.resolved.buf) {
        const attachKey = `file${idx}`;
        entry.media = `attach://${attachKey}`;
        form.append(attachKey, new Blob([new Uint8Array(item.resolved.buf)], { type: item.resolved.mime }), item.resolved.filename);
      }
      if (item.withCaption) {
        entry.caption = caption;
        entry.parse_mode = 'HTML';
      }
      mediaArray.push(entry);
    });

    form.append('media', JSON.stringify(mediaArray));

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as {
      ok: boolean;
      result?: Array<{ message_id: number; photo?: Array<{ file_id: string }> }>;
    };
    if (json.ok && Array.isArray(json.result) && json.result.length > 0) {
      telegramLastError = null;
      const firstPhoto = json.result[0]?.photo;
      if (chosenProviderUrl && firstPhoto?.length) {
        telegramFileIdCache.set(chosenProviderUrl, firstPhoto[firstPhoto.length - 1].file_id);
      }
      return json.result.map((m) => m.message_id).filter(Boolean);
    }
  } catch {
    // Fall back to single-photo send
  }
  return null;
}

async function sendTelegramVoiceOrAudio(
  chatId: string,
  audioUrl: string,
  caption: string,
  options?: { replyToMessageId?: number; replyMarkup?: Record<string, unknown> }
): Promise<{ message_id?: number } | null> {
  const token = telegramConfig.botToken;
  if (!token || !chatId || !audioUrl) return null;

  let rawBuf: Buffer | null = null;
  let mime = 'audio/mp4';

  if (audioUrl.startsWith('data:')) {
    const commaIdx = audioUrl.indexOf(',');
    if (commaIdx !== -1) {
      const meta = audioUrl.slice(5, commaIdx);
      const b64 = audioUrl.slice(commaIdx + 1);
      const mimePart = meta.replace(/;base64/i, '').split(';')[0].trim().toLowerCase();
      if (mimePart) mime = mimePart;
      try {
        rawBuf = Buffer.from(b64, 'base64');
      } catch {
        rawBuf = null;
      }
    }
  } else if (audioUrl.startsWith('/api/media/telegram/')) {
    const match = /^\/api\/media\/telegram\/([^?]+)/.exec(audioUrl);
    if (match?.[1]) {
      const cached = await fetchAndCacheTelegramFile(token, decodeURIComponent(match[1]), 'audio/ogg');
      if (cached) {
        rawBuf = cached.buf;
        mime = cached.contentType;
      }
    }
  }

  if (!rawBuf || rawBuf.length < 32) return null;

  let uploadBuf = rawBuf;
  let useVoiceMethod = mime.includes('ogg');
  let uploadMime = useVoiceMethod ? 'audio/ogg' : mime;
  let uploadExt = useVoiceMethod
    ? 'ogg'
    : mime.includes('wav')
    ? 'wav'
    : mime.includes('mpeg') || mime.includes('mp3')
    ? 'mp3'
    : mime.includes('webm')
    ? 'webm'
    : 'm4a';

  if (!useVoiceMethod) {
    ensureDataDir();
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const tmpIn = path.join(MEDIA_CACHE_DIR, `tg_vin_${id}.${uploadExt}`);
    const tmpOut = path.join(MEDIA_CACHE_DIR, `tg_vout_${id}.ogg`);
    try {
      fs.writeFileSync(tmpIn, rawBuf);
      await execFileAsync('ffmpeg', [
        '-y',
        '-i',
        tmpIn,
        '-c:a',
        'libopus',
        '-b:a',
        '24k',
        '-ac',
        '1',
        tmpOut,
      ]);
      const oggBuf = fs.readFileSync(tmpOut);
      if (oggBuf.length > 64) {
        uploadBuf = oggBuf;
        uploadMime = 'audio/ogg';
        uploadExt = 'ogg';
        useVoiceMethod = true;
      }
    } catch {
      // fallback to sendAudio with original buffer
    } finally {
      try {
        if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
      } catch {
        // ignore
      }
    }
  }

  const method = useVoiceMethod ? 'sendVoice' : 'sendAudio';
  const fieldName = useVoiceMethod ? 'voice' : 'audio';

  try {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', caption);
    form.append('parse_mode', 'HTML');
    if (options?.replyToMessageId) {
      form.append('reply_to_message_id', String(options.replyToMessageId));
    }
    if (options?.replyMarkup) {
      form.append('reply_markup', JSON.stringify(options.replyMarkup));
    }
    form.append(
      fieldName,
      new Blob([new Uint8Array(uploadBuf)], { type: uploadMime }),
      `voice_note.${uploadExt}`
    );

    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as {
      ok: boolean;
      result?: { message_id: number };
      description?: string;
    };
    if (json.ok && json.result) {
      telegramLastError = null;
      return { message_id: json.result.message_id };
    }
    telegramLastError = json.description || `Telegram ${method} failed`;
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Telegram audio error';
  }
  return null;
}

async function fetchAndCacheTelegramFile(
  token: string,
  fileId: string,
  fallbackMime: string
): Promise<CachedMediaEntry | null> {
  const safeKey = getSafeMediaCacheKey(fileId);
  if (!safeKey || !token) return null;

  const ramHit = telegramMediaCache.get(safeKey);
  if (ramHit) return ramHit;

  const binPath = path.join(MEDIA_CACHE_DIR, `${safeKey}.bin`);
  const metaPath = path.join(MEDIA_CACHE_DIR, `${safeKey}.json`);
  try {
    if (fs.existsSync(binPath)) {
      const buf = fs.readFileSync(binPath);
      let contentType = fallbackMime;
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { contentType?: string };
        if (meta?.contentType) contentType = meta.contentType;
      }
      const entry = { buf, contentType };
      setRamMediaCache(safeKey, entry);
      return entry;
    }
  } catch {
    // Ignore disk cache read errors
  }

  const existingPromise = mediaFetchInFlight.get(safeKey);
  if (existingPromise) return existingPromise;

  const fetchPromise = (async (): Promise<CachedMediaEntry | null> => {
    try {
      const fileRes = await callTelegramApi<{ file_path?: string }>(token, 'getFile', {
        file_id: fileId,
      });
      const filePath = fileRes.result?.file_path;
      if (!fileRes.ok || !isSafeTelegramFilePath(filePath)) return null;

      const dl = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      if (!dl.ok) return null;
      const contentLen = Number(dl.headers.get('content-length') || 0);
      if (contentLen > 15 * 1024 * 1024) return null;
      const arrayBuf = await dl.arrayBuffer();
      if (arrayBuf.byteLength > 15 * 1024 * 1024) return null;

      const rawHeaderMime = (dl.headers.get('content-type') || '').split(';')[0].trim();
      let contentType =
        rawHeaderMime && rawHeaderMime !== 'application/octet-stream' ? rawHeaderMime : fallbackMime;
      if (filePath.endsWith('.png')) contentType = 'image/png';
      else if (filePath.endsWith('.webp')) contentType = 'image/webp';
      else if (filePath.endsWith('.gif')) contentType = 'image/gif';
      else if (filePath.endsWith('.jpg') || filePath.endsWith('.jpeg')) contentType = 'image/jpeg';
      else if (filePath.endsWith('.mp4')) contentType = 'video/mp4';
      else if (filePath.endsWith('.ogg') || filePath.endsWith('.oga')) contentType = 'audio/ogg';

      const buf = Buffer.from(arrayBuf);
      const entry = { buf, contentType };
      setRamMediaCache(safeKey, entry);

      try {
        if (!fs.existsSync(MEDIA_CACHE_DIR)) {
          fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
        }
        fs.writeFileSync(binPath, buf);
        fs.writeFileSync(metaPath, JSON.stringify({ contentType }), 'utf-8');
      } catch {
        // Non-fatal disk cache write failure
      }

      return entry;
    } catch {
      return null;
    } finally {
      mediaFetchInFlight.delete(safeKey);
    }
  })();

  mediaFetchInFlight.set(safeKey, fetchPromise);
  return fetchPromise;
}

async function forwardVisitorMessageToTelegram(
  cid: string,
  vid: string,
  visitorLabel: string,
  profileId: string,
  msg: StoredMessage,
  fallbackMeta?: { providerName?: string; providerImage?: string }
) {
  if (!telegramConfig.enabled || !telegramConfig.forwardMessages) return;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) return;

  const providerName = fallbackMeta?.providerName || getProviderName(profileId);
  const providerCandidates =
    profileId === 'customer-service'
      ? []
      : getProviderImageCandidates(profileId, fallbackMeta?.providerImage);
  const safeVisitor = escapeHtml(visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`);
  const safeProvider = escapeHtml(providerName);
  const safeTime = escapeHtml(msg.timestamp || 'Just now');

  const isNonEnglish = Boolean(
    msg.detectedLanguage && msg.detectedLanguage !== 'en' && msg.translatedTextEn
  );
  const langLabel = msg.detectedLanguageName || msg.detectedLanguage || '';

  const buildBodyLine = (maxRawTextLen = 650) => {
    const rawText = msg.text || '';
    const wasTruncated = rawText.length > maxRawTextLen;
    const clippedText = wasTruncated ? `${rawText.slice(0, maxRawTextLen)}…` : rawText;
    const rawEn = msg.translatedTextEn || '';
    const clippedEn =
      rawEn.length > maxRawTextLen ? `${rawEn.slice(0, maxRawTextLen)}…` : rawEn;

    const formatMessageContent = () => {
      if (isNonEnglish && clippedEn) {
        return [
          `🌐 <b>English (${escapeHtml(langLabel)}):</b>\n${escapeHtml(clippedEn)}`,
          `📝 <b>Original (${escapeHtml(msg.detectedLanguage || '')}):</b>\n${escapeHtml(clippedText)}`,
        ].join('\n\n');
      }
      return escapeHtml(clippedText || 'Sent a message');
    };

    let bodyLine = '';
    if (msg.tapType) {
      const tapLabels: Record<string, string> = {
        flame: '🔥 Sent a Flame tap',
        devil: '😈 Sent a Looking tap',
        wave: '👋 Sent a Friendly Wave',
        water: '💧 Sent a Refresh tap',
        coffee: '☕ Sent a Meet/Coffee tap',
      };
      bodyLine = tapLabels[msg.tapType] || `⚡ Sent a ${escapeHtml(msg.tapType)} tap`;
    } else if (msg.isLocation) {
      bodyLine = `📍 Shared location: ${escapeHtml(msg.locationName || 'Nearby Location')}`;
    } else if (msg.isAudio) {
      bodyLine = `🎙️ Sent a voice note (${escapeHtml(msg.audioDuration || '0:05')})`;
    } else if (msg.imageUrl) {
      bodyLine = msg.isExpiring
        ? `🔥 Sent a View-Once photo (${msg.viewOnceSeconds || 10}s)`
        : `🖼️ Sent a photo`;
      if (clippedText) bodyLine += `\n${formatMessageContent()}`;
    } else if (msg.videoUrl) {
      bodyLine = `🎥 Sent a video clip`;
      if (clippedText) bodyLine += `\n${formatMessageContent()}`;
    } else {
      bodyLine = formatMessageContent();
    }

    return { bodyLine, wasTruncated };
  };

  const formatEnvelope = (bodyLine: string) =>
    [
      `💬 <b>New Message → ${safeProvider}</b>`,
      `👤 <b>Visitor:</b> ${safeVisitor}`,
      `🕒 <b>Time:</b> ${safeTime}`,
      isNonEnglish
        ? `🌍 <b>Auto-Translate:</b> ${escapeHtml(langLabel)} ↔ English (replies auto-translate)`
        : '',
      '',
      bodyLine,
      '',
      `↩️ <i>Swipe/Reply in English in Telegram to respond as ${safeProvider}</i>`,
      `<code>ref:${escapeHtml(vid)}|${escapeHtml(profileId)}</code>`,
    ]
      .filter((line, idx, arr) => !(line === '' && idx > 0 && arr[idx - 1] === ''))
      .join('\n');

  let { bodyLine, wasTruncated } = buildBodyLine(650);
  let captionText = formatEnvelope(bodyLine);
  if (captionText.length > 980) {
    ({ bodyLine, wasTruncated } = buildBodyLine(260));
    captionText = formatEnvelope(bodyLine);
  }
  if (captionText.length > 980) {
    wasTruncated = true;
    ({ bodyLine } = buildBodyLine(120));
    captionText = formatEnvelope(bodyLine);
  }
  if (captionText.length > 1000) {
    wasTruncated = true;
    ({ bodyLine } = buildBodyLine(48));
    captionText = formatEnvelope(bodyLine).slice(0, 1000);
  }

  const mapping: TelegramThreadMapping = {
    conversationId: cid,
    visitorId: vid,
    visitorLabel: visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
    profileId,
    providerName,
    createdAt: Date.now(),
  };
  state.lastForwardedTelegramThread = {
    conversationId: cid,
    visitorId: vid,
    visitorLabel: mapping.visitorLabel,
    profileId,
    providerName,
    createdAt: mapping.createdAt,
  };
  saveState();

  let sentMessageIds: number[] = [];
  const replyMarkup = buildAlertInlineKeyboard();

  if (msg.imageUrl) {
    const groupIds =
      providerCandidates.length > 0
        ? await sendTelegramMediaGroupWithCaption(
            telegramConfig.adminChatId,
            providerCandidates,
            msg.imageUrl,
            captionText
          )
        : null;

    if (groupIds && groupIds.length > 0) {
      sentMessageIds = groupIds;
      // Telegram sendMediaGroup doesn't accept inline_keyboard, so attach a quick-action bar right below
      const barRes = await sendTelegramText(
        telegramConfig.adminChatId,
        `⚡ <b>One-Tap Reply as ${safeProvider}</b> → ${safeVisitor}\n<code>ref:${escapeHtml(vid)}|${escapeHtml(profileId)}</code>`,
        { replyToMessageId: groupIds[0], replyMarkup }
      );
      if (barRes?.message_id) {
        sentMessageIds.push(barRes.message_id);
      }
    } else {
      const visitorPhotoRes = await sendTelegramPhoto(
        telegramConfig.adminChatId,
        msg.imageUrl,
        captionText,
        { replyMarkup }
      );
      if (visitorPhotoRes?.message_id) {
        sentMessageIds = [visitorPhotoRes.message_id];
        if (providerCandidates.length > 0) {
          const escortPicRes = await sendTelegramPhotoFromCandidates(
            telegramConfig.adminChatId,
            providerCandidates,
            `📸 <b>${safeProvider}</b> (escort profile)`,
            { replyToMessageId: visitorPhotoRes.message_id }
          );
          if (escortPicRes?.message_id) {
            sentMessageIds.push(escortPicRes.message_id);
          }
        }
      }
    }
  }

  if (msg.isAudio && msg.audioUrl) {
    const voiceRes = await sendTelegramVoiceOrAudio(
      telegramConfig.adminChatId,
      msg.audioUrl,
      captionText,
      { replyMarkup }
    );
    if (voiceRes?.message_id) {
      sentMessageIds = [voiceRes.message_id];
    }
  }

  // Always push the escort's photo alongside visitor chat messages (text, tap, location, video)
  if (sentMessageIds.length === 0 && providerCandidates.length > 0) {
    const escortPhotoRes = await sendTelegramPhotoFromCandidates(
      telegramConfig.adminChatId,
      providerCandidates,
      captionText,
      { replyMarkup }
    );
    if (escortPhotoRes?.message_id) {
      sentMessageIds = [escortPhotoRes.message_id];
    }
  }

  // Fallback to text-only if profile has no photo (e.g. Customer Service) or photo upload failed
  if (sentMessageIds.length === 0) {
    const bodyResult = buildBodyLine(isNonEnglish ? 1400 : 3200);
    wasTruncated = wasTruncated || bodyResult.wasTruncated;
    let fullText = formatEnvelope(bodyResult.bodyLine);
    if (fullText.length > 3950) {
      const compactResult = buildBodyLine(900);
      wasTruncated = true;
      fullText = formatEnvelope(compactResult.bodyLine);
    }
    const textRes =
      (await sendTelegramText(telegramConfig.adminChatId, fullText, { replyMarkup })) ||
      (await sendTelegramText(telegramConfig.adminChatId, fullText));
    if (textRes?.message_id) {
      sentMessageIds = [textRes.message_id];
    }
  }

  if (sentMessageIds.length > 0 && wasTruncated && msg.text) {
    const overflowRes = await sendTelegramText(
      telegramConfig.adminChatId,
      `📄 <b>Full message from ${safeVisitor}:</b>\n${escapeHtml(msg.text.slice(0, 3500))}`,
      { replyToMessageId: sentMessageIds[0] }
    );
    if (overflowRes?.message_id) {
      sentMessageIds.push(overflowRes.message_id);
    }
  }

  for (const tgMsgId of sentMessageIds) {
    recordTelegramMapping(tgMsgId, mapping);
  }
  if (sentMessageIds.length > 0 && msg.id) {
    externalRelayKnownIds.add(msg.id);
    const prevIds = Array.isArray(state.telegramForwardedMessageIds)
      ? state.telegramForwardedMessageIds
      : [];
    if (!prevIds.includes(msg.id)) {
      state.telegramForwardedMessageIds = [...prevIds, msg.id].slice(-500);
      saveState();
    }
  }
}

async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<{ address?: string; city?: string } | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'GrindrWebServer/1.0',
        'Accept-Language': 'en',
      },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const addr = data?.address || {};
    const cityPart =
      addr.city || addr.town || addr.village || addr.suburb || addr.hamlet || addr.county || '';
    const regionPart = addr.state || addr.country || '';
    const city = [cityPart, regionPart].filter(Boolean).join(', ');
    return {
      address: data?.display_name ? String(data.display_name).slice(0, 480) : undefined,
      city: city ? city.slice(0, 180) : undefined,
    };
  } catch {
    return null;
  }
}

async function forwardSignInToTelegram(record: Record<string, unknown>) {
  if (!telegramConfig.enabled || !telegramConfig.forwardSignIns) return;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) return;

  const name = escapeHtml(String(record.name || 'Visitor'));
  const account = escapeHtml(String(record.emailOrPhone || ''));
  const visitorId = escapeHtml(String(record.visitorId || ''));
  const location =
    record.location && typeof record.location === 'object'
      ? (record.location as {
          lat?: number;
          lng?: number;
          accuracy?: number;
          address?: string;
          city?: string;
          mapsUrl?: string;
        })
      : null;

  const visitorNumber = record.visitorNumber ? `#${record.visitorNumber}` : '';
  const provider = escapeHtml(String(record.provider || record.authMethod || 'Email'));
  const isReturning = Boolean(record.isReturning);
  const visitCount = Number(record.visitCount) || (isReturning ? 2 : 1);
  const statusLabel = isReturning ? `🔄 Returning Visitor (Visit #${visitCount})` : `🆕 New Visitor`;

  const lines = [
    `🔑 <b>${statusLabel} Sign-In</b>`,
    visitorNumber ? `🔢 <b>Visitor ID:</b> <code>${visitorNumber}</code>` : '',
    `🌐 <b>Provider:</b> ${provider}`,
    `👤 <b>Name:</b> ${name}`,
    `📬 <b>Account:</b> <code>${account}</code>`,
  ].filter(Boolean);

  if (visitorId) {
    lines.push(`🆔 <b>Session:</b> <code>${visitorId}</code>`);
  }

  if (record.referralSource) {
    const campaignNote = record.referralCampaign ? ` (${escapeHtml(String(record.referralCampaign))})` : '';
    lines.push(`🔗 <b>Partner / Source:</b> ${escapeHtml(String(record.referralSource))}${campaignNote}`);
  }

  const hasExactCoords =
    location &&
    typeof location.lat === 'number' &&
    typeof location.lng === 'number' &&
    Number.isFinite(location.lat) &&
    Number.isFinite(location.lng);

  if (hasExactCoords && location) {
    const lat = location.lat!;
    const lng = location.lng!;
    const mapsUrl = location.mapsUrl || `https://maps.google.com/?q=${lat},${lng}`;
    const accText =
      typeof location.accuracy === 'number' && Number.isFinite(location.accuracy)
        ? ` (±${Math.round(location.accuracy)}m)`
        : '';
    if (location.address || location.city) {
      lines.push(`📍 <b>Exact Location:</b> ${escapeHtml(location.address || location.city || '')}`);
    }
    lines.push(`🧭 <b>Coordinates:</b> <code>${lat.toFixed(6)}, ${lng.toFixed(6)}</code>${accText}`);
    lines.push(`🗺️ <b>Google Maps:</b> ${escapeHtml(mapsUrl)}`);
  } else if (record.locationCity) {
    lines.push(`📍 <b>Location:</b> ${escapeHtml(String(record.locationCity))}`);
  } else if (record.locationStatus === 'denied') {
    lines.push(`📍 <b>Location:</b> Permission denied by visitor`);
  } else if (record.locationStatus === 'unavailable') {
    lines.push(`📍 <b>Location:</b> GPS unavailable on device`);
  }

  const sentMsg = await sendTelegramText(telegramConfig.adminChatId, lines.join('\n'));

  if (hasExactCoords && location) {
    try {
      await callTelegramApi(telegramConfig.botToken, 'sendLocation', {
        chat_id: telegramConfig.adminChatId,
        latitude: location.lat!,
        longitude: location.lng!,
        horizontal_accuracy:
          typeof location.accuracy === 'number' && location.accuracy >= 0 && location.accuracy <= 1500
            ? Math.round(location.accuracy)
            : undefined,
        reply_to_message_id: sentMsg?.message_id,
      });
    } catch {
      // Non-fatal if interactive pin fails; text alert already includes exact coords & Maps link
    }
  }
}

async function forwardReportToTelegram(report: Record<string, unknown>) {
  if (!telegramConfig.enabled || !telegramConfig.forwardReports) return;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) return;

  const profileName = escapeHtml(String(report.profileName || 'Profile'));
  const reason = escapeHtml(String(report.reason || 'Reported'));
  const details = report.details ? escapeHtml(String(report.details)) : '';
  const detectedLang = typeof report.detectedLanguage === 'string' ? report.detectedLanguage : '';
  const translatedReason =
    typeof report.translatedReasonEn === 'string' ? report.translatedReasonEn : '';
  const translatedDetails =
    typeof report.translatedDetailsEn === 'string' ? report.translatedDetailsEn : '';

  const lines = [
    `🚩 <b>Profile Moderation Report</b>`,
    `👤 <b>Profile:</b> ${profileName}`,
    detectedLang && detectedLang !== 'en' && translatedReason
      ? `🌐 <b>Reason (EN from ${escapeHtml(detectedLang)}):</b> ${escapeHtml(translatedReason)}\n📝 <b>Original Reason:</b> ${reason}`
      : `⚠️ <b>Reason:</b> ${reason}`,
  ];
  if (details) {
    if (detectedLang && detectedLang !== 'en' && translatedDetails) {
      lines.push(`🌐 <b>Details (EN):</b> ${escapeHtml(translatedDetails)}`);
      lines.push(`📝 <b>Original Details:</b> ${details}`);
    } else {
      lines.push(`📝 <b>Details:</b> ${details}`);
    }
  }
  await sendTelegramText(telegramConfig.adminChatId, lines.join('\n'));
}

async function forwardPaymentToTelegram(data: {
  profileName?: string;
  offer?: { label?: string; price?: string };
  fullName?: string;
  address?: string;
  cardType?: string;
  maskedCard?: string;
  expiry?: string;
}) {
  if (!telegramConfig.enabled) return;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) return;

  const safeDigits = String(data.maskedCard || '').replace(/\D/g, '');
  const safeMasked =
    safeDigits.length >= 4
      ? `•••• •••• •••• ${safeDigits.slice(-4)}`
      : String(data.maskedCard || '••••');

  const lines = [
    `💳 <b>New Payment & Address Submission!</b>`,
    `💬 <b>Escort / Support:</b> ${escapeHtml(String(data.profileName || 'Provider'))}`,
    `📦 <b>Selected Offer:</b> ${escapeHtml(String(data.offer?.label || 'Session'))} (${escapeHtml(String(data.offer?.price || ''))})`,
    `👤 <b>Payer Name:</b> ${escapeHtml(String(data.fullName || 'Visitor'))}`,
    `📍 <b>Service Address:</b> ${escapeHtml(String(data.address || ''))}`,
    `💳 <b>Card Type:</b> ${escapeHtml(String(data.cardType || 'card').toUpperCase())}`,
    `🔢 <b>Card Number:</b> <code>${escapeHtml(safeMasked)}</code>`,
    `⏳ <b>Expiry:</b> ${escapeHtml(String(data.expiry || ''))}`,
    `✅ <b>Status:</b> Authorized & Verified`,
  ];
  await sendTelegramText(telegramConfig.adminChatId, lines.join('\n'));
}

function resolveConversationVisitorLanguage(conversationId: string): {
  code: string;
  name: string;
} | null {
  const conv = state.conversations[conversationId];
  if (!conv) return null;
  if (conv.visitorLanguage && conv.visitorLanguage !== 'en') {
    return {
      code: conv.visitorLanguage,
      name: getLanguageDisplayName(conv.visitorLanguage, conv.visitorLanguageName),
    };
  }
  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.senderId === 'me' && m.detectedLanguage && m.detectedLanguage !== 'en') {
      return {
        code: m.detectedLanguage,
        name: getLanguageDisplayName(m.detectedLanguage, m.detectedLanguageName),
      };
    }
  }
  return null;
}

type OutboundTelegramReplyPayload = {
  text?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'location';
  imageUrl?: string;
  videoUrl?: string;
  videoDuration?: string;
  isExpiring?: boolean;
  viewOnceSeconds?: number;
  isAudio?: boolean;
  audioUrl?: string;
  audioDuration?: string;
  isLocation?: boolean;
  locationName?: string;
  originalText?: string;
  detectedLanguage?: string;
  detectedLanguageName?: string;
  translatedTextEn?: string;
  translatedLang?: string;
  translatedLangName?: string;
};

async function localizeOutboundReplyPayload(
  conversationId: string,
  payload: OutboundTelegramReplyPayload
): Promise<OutboundTelegramReplyPayload> {
  if (!payload.text || !payload.text.trim() || payload.isAudio || payload.isLocation) {
    return payload;
  }
  const targetLang = resolveConversationVisitorLanguage(conversationId);
  if (!targetLang || targetLang.code === 'en') {
    return payload;
  }
  const englishText = payload.text.trim();
  const translated = await translateFromEnglishToLanguage(
    englishText,
    targetLang.code,
    targetLang.name
  );
  if (!translated.translated || translated.text === englishText) {
    return payload;
  }
  return {
    ...payload,
    text: translated.text,
    originalText: englishText,
    translatedTextEn: englishText,
    detectedLanguage: 'en',
    detectedLanguageName: 'English',
    translatedLang: translated.languageCode,
    translatedLangName: translated.languageName,
  };
}

function formatTranslationConfirmNote(payload: OutboundTelegramReplyPayload): string {
  if (!payload.translatedLang || !payload.text || !payload.originalText) return '';
  const langName = escapeHtml(payload.translatedLangName || payload.translatedLang);
  const preview =
    payload.text.length > 260 ? `${payload.text.slice(0, 260)}…` : payload.text;
  return `\n🌐 <i>Delivered in ${langName}:</i>\n${escapeHtml(preview)}`;
}

function dispatchProviderReplyFromTelegram(
  target: {
    conversationId: string;
    visitorId: string;
    visitorLabel: string;
    profileId: string;
    providerName: string;
  },
  replyPayload: OutboundTelegramReplyPayload,
  forcedTimestamp?: number
): StoredMessage {
  const now = forcedTimestamp || Date.now();
  const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const msgId = `msg-tg-${now}-${Math.random().toString(36).slice(2, 6)}`;

  const existing: StoredConversation = state.conversations[target.conversationId] || {
    conversationId: target.conversationId,
    visitorId: target.visitorId,
    visitorLabel: target.visitorLabel,
    profileId: target.profileId,
    unreadCount: 0,
    adminUnreadCount: 0,
    leadStage: 'inquiry',
    adminNotes: '',
    updatedAt: now,
    lastMessage: { id: '0', senderId: 'me', text: '', timestamp: '', read: true },
    messages: [],
  };

  // Mark visitor's previous unread messages as read since the provider is replying
  existing.adminUnreadCount = 0;
  existing.messages = existing.messages.map((m) =>
    m.senderId === 'me'
      ? { ...m, read: true, readByAdmin: true, deliveryStatus: 'read', readAt: m.readAt || timeNow }
      : m
  );

  const storedMsg: StoredMessage = {
    id: msgId,
    senderId: target.profileId,
    visitorId: target.visitorId,
    text: replyPayload.text,
    originalText: replyPayload.originalText,
    detectedLanguage: replyPayload.detectedLanguage,
    detectedLanguageName: replyPayload.detectedLanguageName,
    translatedTextEn: replyPayload.translatedTextEn,
    translatedLang: replyPayload.translatedLang,
    translatedLangName: replyPayload.translatedLangName,
    mediaType: replyPayload.mediaType,
    imageUrl: replyPayload.imageUrl,
    videoUrl: replyPayload.videoUrl,
    videoDuration: replyPayload.videoDuration,
    isExpiring: replyPayload.isExpiring,
    viewOnceSeconds: replyPayload.viewOnceSeconds,
    isAudio: replyPayload.isAudio,
    audioUrl: replyPayload.audioUrl,
    audioDuration: replyPayload.audioDuration,
    isLocation: replyPayload.isLocation,
    locationName: replyPayload.locationName,
    timestamp: timeNow,
    createdAt: now,
    read: false,
    readByAdmin: true,
    deliveryStatus: 'delivered',
  };

  existing.messages.push(storedMsg);
  existing.lastMessage = storedMsg;
  existing.unreadCount = (existing.unreadCount || 0) + 1;
  existing.updatedAt = now;
  state.conversations[target.conversationId] = existing;

  // Broadcast immediately over SSE before disk flush so visitor/admin UI receives it in <5ms
  broadcastSSE({
    type: 'MESSAGES_READ',
    conversationId: target.conversationId,
    visitorId: target.visitorId,
    profileId: target.profileId,
    senderRole: 'escort',
    readAt: timeNow,
  });

  broadcastSSE({
    type: 'NEW_MESSAGE',
    conversationId: target.conversationId,
    visitorId: target.visitorId,
    visitorLabel: existing.visitorLabel || target.visitorLabel,
    profileId: target.profileId,
    senderRole: 'escort',
    fromTelegram: true,
    message: storedMsg,
  });

  // Sync to persistent Firestore for immediate cross-device web client delivery
  void syncMessageToFirestoreRest(
    target.conversationId,
    target.visitorId,
    target.profileId,
    storedMsg,
    existing.unreadCount
  );

  // Trigger Web Push notification to the visitor's subscribed browser/device
  const formattedPushBody = formatMessagePushBody(storedMsg);
  const resolvedProviderName = target.providerName || getProviderName(target.profileId);
  void sendChatMessagePush({
    conversationId: target.conversationId,
    visitorId: target.visitorId,
    profileId: target.profileId,
    senderRole: 'escort',
    messageText: formattedPushBody,
    providerName: resolvedProviderName,
    visitorLabel: existing.visitorLabel || target.visitorLabel,
  });

  // Dispatch optional offline fallback alerts (Telegram / Email / SMS)
  void dispatchOfflineVisitorAlerts(
    {
      visitorId: target.visitorId,
      profileId: target.profileId,
      providerName: resolvedProviderName,
      messageText: formattedPushBody,
    },
    {
      sendTelegram: (chatId, htmlText, replyMarkup) =>
        sendTelegramText(chatId, htmlText, replyMarkup ? { replyMarkup } : undefined),
    }
  );

  saveState();
  return storedMsg;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number | string; type?: string; title?: string; username?: string; first_name?: string; last_name?: string };
    from?: { id: number | string; username?: string; first_name?: string; last_name?: string };
    text?: string;
    caption?: string;
    reply_to_message?: {
      message_id: number;
      text?: string;
      caption?: string;
      quote?: { text?: string };
    };
    photo?: Array<{ file_id: string; file_size?: number; width?: number; height?: number }>;
    document?: { file_id: string; mime_type?: string; file_name?: string; file_size?: number };
    video?: { file_id: string; duration?: number; mime_type?: string };
    animation?: { file_id: string; duration?: number; mime_type?: string };
    voice?: { file_id: string; duration?: number };
    audio?: { file_id: string; duration?: number; mime_type?: string };
    location?: { latitude: number; longitude: number };
  };
  edited_message?: {
    message_id: number;
    chat: { id: number | string; type?: string; title?: string; username?: string; first_name?: string; last_name?: string };
    from?: { id: number | string; username?: string; first_name?: string; last_name?: string };
    text?: string;
    caption?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number | string; username?: string; first_name?: string; last_name?: string };
    message?: {
      message_id: number;
      chat: { id: number | string; type?: string; title?: string; username?: string; first_name?: string; last_name?: string };
      text?: string;
      caption?: string;
    };
    data?: string;
  };
}

const KNOWN_PROFILE_NAME_TO_ID: Record<string, string> = {
  derek: 'derek-muscular',
  brock: 'brock-huge',
  lucas: 'lucas-simp',
  'jean-paul': 'jean-paul',
  manny: 'manny',
  nyjah: 'nyjah',
  thomas: 'thomas',
  oscar: 'shota',
  shota: 'shota',
  mateo: 'mateo',
  daddy4you: 'julian',
  julian: 'julian',
  valentina: 'valentina-trans',
  chloe: 'chloe-trans',
  sasha: 'sasha-trans',
  isabella: 'isabella-trans',
  'mistress maya': 'maya-trans',
  maya: 'maya-trans',
  nikki: 'nikki-trans',
  elena: 'elena-trans',
  'isabella-rose': 'massage-new-1',
  'sofia-magictouch': 'massage-new-2',
  lily: 'massage-new-2',
  'camila-star': 'massage-new-3',
  'elena-star': 'massage-new-8',
  'luna-healing': 'massage-new-9',
  sophia: 'female-escort-1',
  victoria: 'female-escort-2',
  natalia: 'female-escort-3',
  aria: 'female-escort-4',
  scarlett: 'female-escort-5',
  nadia: 'female-escort-6',
  gabriella: 'female-escort-7',
  'customer service': 'customer-service',
  'customer-service': 'customer-service',
  support: 'customer-service',
};

function resolveProfileIdByNameOrId(rawName: string): string {
  const cleaned = rawName.trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();

  const liveMatch = state.profiles.find(
    (p) =>
      String(p.id || '').toLowerCase() === lower ||
      String(p.name || '').trim().toLowerCase() === lower
  );
  if (liveMatch?.id) return String(liveMatch.id);

  if (KNOWN_PROFILE_NAME_TO_ID[lower]) return KNOWN_PROFILE_NAME_TO_ID[lower];

  const slug = lower.replace(/[^a-z0-9\-]+/g, '-').replace(/^-|-$/g, '');
  if (KNOWN_PROFILE_NAME_TO_ID[slug]) return KNOWN_PROFILE_NAME_TO_ID[slug];
  return slug;
}

function resolveThreadFromRepliedMessage(replyMsg?: {
  message_id: number;
  text?: string;
  caption?: string;
  quote?: { text?: string };
}): TelegramThreadMapping | null {
  if (!replyMsg) return null;
  const direct = state.telegramMessageMap?.[String(replyMsg.message_id)];
  if (direct) return direct;

  const rawText = (replyMsg.text || replyMsg.caption || replyMsg.quote?.text || '').trim();
  if (!rawText) return null;

  // 1. Exact embedded ref:visitorId|profileId tag
  const refMatch = /ref:\s*([a-zA-Z0-9_\-]+)\|([a-zA-Z0-9_\-]+)/i.exec(rawText);
  if (refMatch) {
    const vid = sanitizeIdPart(refMatch[1], 'visitor_default');
    const pid = sanitizeIdPart(refMatch[2], 'profile');
    const cid = makeConversationId(vid, pid);
    const existingConv = state.conversations[cid];
    return {
      conversationId: cid,
      visitorId: vid,
      visitorLabel: existingConv?.visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
      profileId: pid,
      providerName: getProviderName(pid),
      createdAt: Date.now(),
    };
  }

  // 2. Fallback parse from alert header lines (e.g. "Message from Gmail · #75VF" + "To: Sofia-Magictouch")
  const tagMatch = /#([A-Z0-9]{3,8})\b/i.exec(rawText);
  const shortTag = tagMatch ? tagMatch[1].toUpperCase() : '';
  const toMatch =
    /(?:To|New Message\s*→):\s*([^\n]+)/i.exec(rawText) ||
    /New Message\s*→\s*([^\n]+)/i.exec(rawText);
  const rawProvider = toMatch ? toMatch[1].trim() : '';
  const matchedProfileId = rawProvider ? resolveProfileIdByNameOrId(rawProvider) : '';

  const allConvs = Object.values(state.conversations);
  if (shortTag) {
    const convByTagAndProvider =
      allConvs.find(
        (c) =>
          (c.visitorId.toUpperCase().endsWith(shortTag) ||
            (c.visitorLabel || '').toUpperCase().includes(`#${shortTag}`)) &&
          (!matchedProfileId ||
            c.profileId === matchedProfileId ||
            getProviderName(c.profileId).toLowerCase() === rawProvider.toLowerCase())
      ) ||
      allConvs.find(
        (c) =>
          c.visitorId.toUpperCase().endsWith(shortTag) ||
          (c.visitorLabel || '').toUpperCase().includes(`#${shortTag}`)
      );
    if (convByTagAndProvider) {
      const pid = matchedProfileId || convByTagAndProvider.profileId;
      const vid = convByTagAndProvider.visitorId;
      return {
        conversationId: makeConversationId(vid, pid),
        visitorId: vid,
        visitorLabel: convByTagAndProvider.visitorLabel || `Visitor #${shortTag}`,
        profileId: pid,
        providerName: rawProvider || getProviderName(pid),
        createdAt: Date.now(),
      };
    }

    // Check signInRecords for matching shortTag
    const signMatch = state.signInRecords.find((r) =>
      String(r.visitorId || '').toUpperCase().endsWith(shortTag)
    );
    if (signMatch?.visitorId && matchedProfileId) {
      const vid = String(signMatch.visitorId);
      const cid = makeConversationId(vid, matchedProfileId);
      return {
        conversationId: cid,
        visitorId: vid,
        visitorLabel: `${String(signMatch.name || 'Visitor')} · #${shortTag}`,
        profileId: matchedProfileId,
        providerName: rawProvider || getProviderName(matchedProfileId),
        createdAt: Date.now(),
      };
    }

    // Synthetic tag fallback if message originated externally before local conversation existed
    if (matchedProfileId) {
      const fallbackVid = `vis_tag_${shortTag}`;
      return {
        conversationId: makeConversationId(fallbackVid, matchedProfileId),
        visitorId: fallbackVid,
        visitorLabel: `Visitor #${shortTag}`,
        profileId: matchedProfileId,
        providerName: rawProvider || getProviderName(matchedProfileId),
        createdAt: Date.now(),
      };
    }
  }

  // 3. Last resort if provider matches a single recent conversation
  if (matchedProfileId) {
    const recentForProvider = allConvs
      .filter((c) => c.profileId === matchedProfileId)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if (recentForProvider) {
      return {
        conversationId: recentForProvider.conversationId,
        visitorId: recentForProvider.visitorId,
        visitorLabel: recentForProvider.visitorLabel || `Visitor #${recentForProvider.visitorId.slice(-4).toUpperCase()}`,
        profileId: matchedProfileId,
        providerName: rawProvider || getProviderName(matchedProfileId),
        createdAt: Date.now(),
      };
    }
  }

  // 4. If replying to a Sign-In alert with Session ID, match that visitor's most recent thread
  const sessionMatch = /Session:\s*([a-zA-Z0-9_\-]+)/i.exec(rawText);
  if (sessionMatch) {
    const vid = sanitizeIdPart(sessionMatch[1], '');
    if (vid) {
      const recentForVisitor = allConvs
        .filter((c) => c.visitorId === vid)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
      if (recentForVisitor) {
        return {
          conversationId: recentForVisitor.conversationId,
          visitorId: recentForVisitor.visitorId,
          visitorLabel:
            recentForVisitor.visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
          profileId: recentForVisitor.profileId,
          providerName: getProviderName(recentForVisitor.profileId),
          createdAt: Date.now(),
        };
      }
    }
  }

  return null;
}

function getRecentActiveThreads() {
  return Object.values(state.conversations)
    .filter((c) => Array.isArray(c.messages) && c.messages.length > 0)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 8)
    .map((c) => ({
      conversationId: c.conversationId,
      visitorId: c.visitorId,
      visitorLabel: c.visitorLabel || `Visitor #${c.visitorId.slice(-4).toUpperCase()}`,
      profileId: c.profileId,
      providerName: getProviderName(c.profileId),
    }));
}

function extractTelegramMediaPayload(
  tgMsg: NonNullable<TelegramUpdate['message']>,
  overrideText?: string
): Parameters<typeof dispatchProviderReplyFromTelegram>[1] | null {
  const rawText = overrideText !== undefined ? overrideText : (tgMsg.text || tgMsg.caption || '').trim();
  const isExpiring = /(?:#once|#10s)\b/i.test(rawText);
  const cleanedText = rawText.replace(/(?:#once|#10s)\b/gi, '').trim();

  if (tgMsg.photo && tgMsg.photo.length > 0) {
    // Pick optimal crisp resolution (~800px) when largest is heavy (>240KB) for fastest delivery
    const largest = tgMsg.photo[tgMsg.photo.length - 1];
    const chosen =
      tgMsg.photo.length >= 3 && (largest.file_size || 0) > 240_000
        ? tgMsg.photo[tgMsg.photo.length - 2]
        : largest;

    // Pre-warm cache immediately in background (non-blocking)
    void fetchAndCacheTelegramFile(telegramConfig.botToken, chosen.file_id, 'image/jpeg');

    return {
      mediaType: 'image',
      imageUrl: `/api/media/telegram/${encodeURIComponent(chosen.file_id)}?mime=image%2Fjpeg`,
      isExpiring: isExpiring || undefined,
      viewOnceSeconds: isExpiring ? 10 : undefined,
      text: cleanedText || undefined,
    };
  }

  if (tgMsg.document && tgMsg.document.file_id) {
    const mime = tgMsg.document.mime_type || '';
    if (mime.startsWith('image/')) {
      void fetchAndCacheTelegramFile(telegramConfig.botToken, tgMsg.document.file_id, mime);
      return {
        mediaType: 'image',
        imageUrl: `/api/media/telegram/${encodeURIComponent(tgMsg.document.file_id)}?mime=${encodeURIComponent(mime)}`,
        isExpiring: isExpiring || undefined,
        viewOnceSeconds: isExpiring ? 10 : undefined,
        text: cleanedText || undefined,
      };
    }
    if (mime.startsWith('video/')) {
      void fetchAndCacheTelegramFile(telegramConfig.botToken, tgMsg.document.file_id, mime);
      return {
        mediaType: 'video',
        videoUrl: `/api/media/telegram/${encodeURIComponent(tgMsg.document.file_id)}?mime=${encodeURIComponent(mime)}`,
        isExpiring: isExpiring || undefined,
        viewOnceSeconds: isExpiring ? 10 : undefined,
        text: cleanedText || undefined,
      };
    }
  }

  if (tgMsg.video || tgMsg.animation) {
    const vid = tgMsg.video || tgMsg.animation!;
    const mime = vid.mime_type || 'video/mp4';
    const durSec = vid.duration || 0;
    const durStr = durSec > 0 ? `${Math.floor(durSec / 60)}:${(durSec % 60).toString().padStart(2, '0')}` : undefined;
    void fetchAndCacheTelegramFile(telegramConfig.botToken, vid.file_id, mime);
    return {
      mediaType: 'video',
      videoUrl: `/api/media/telegram/${encodeURIComponent(vid.file_id)}?mime=${encodeURIComponent(mime)}`,
      videoDuration: durStr,
      isExpiring: isExpiring || undefined,
      viewOnceSeconds: isExpiring ? 10 : undefined,
      text: cleanedText || undefined,
    };
  }

  if (tgMsg.voice || tgMsg.audio) {
    const audioObj = tgMsg.voice || tgMsg.audio!;
    const durSec = audioObj.duration || 3;
    const mins = Math.floor(durSec / 60);
    const secs = durSec % 60;
    const durStr = `${mins}:${secs.toString().padStart(2, '0')}`;
    const mime = tgMsg.audio?.mime_type || 'audio/ogg';
    void fetchAndCacheTelegramFile(telegramConfig.botToken, audioObj.file_id, mime);
    return {
      mediaType: 'audio',
      isAudio: true,
      audioUrl: `/api/media/telegram/${encodeURIComponent(audioObj.file_id)}?mime=${encodeURIComponent(mime)}`,
      audioDuration: durStr,
      text: `Voice note (${durStr})`,
    };
  }

  if (tgMsg.location) {
    return {
      mediaType: 'location',
      isLocation: true,
      locationName: `Shared Pin (${tgMsg.location.latitude.toFixed(4)}, ${tgMsg.location.longitude.toFixed(4)})`,
    };
  }

  if (cleanedText) {
    return { text: cleanedText };
  }

  return null;
}

async function processTelegramUpdate(update: TelegramUpdate) {
  // Handle native Telegram message edits (updating previously sent visitor chat bubbles live)
  if (update.edited_message && update.edited_message.chat) {
    const edited = update.edited_message;
    const chatIdStr = String(edited.chat.id);
    if (!telegramConfig.adminChatId || chatIdStr !== telegramConfig.adminChatId || !telegramConfig.enabled) {
      return;
    }
    const mapping = state.telegramMessageMap?.[String(edited.message_id)];
    if (!mapping?.sentMessageId) return;

    const rawText = (edited.text || edited.caption || '').trim();
    const cleanedText = rawText
      .replace(/^\/(?:r|reply)\s+\d+\s*/i, '')
      .replace(/(?:#once|#10s)\b/gi, '')
      .trim();
    if (!cleanedText) return;

    const localizedEdited = await localizeOutboundReplyPayload(mapping.conversationId, {
      text: cleanedText,
    });
    const updated = updateDispatchedTelegramMessageText(
      mapping.conversationId,
      mapping.sentMessageId,
      localizedEdited.text || cleanedText,
      localizedEdited.translatedLang
        ? {
            originalText: localizedEdited.originalText,
            detectedLanguage: localizedEdited.detectedLanguage,
            detectedLanguageName: localizedEdited.detectedLanguageName,
            translatedTextEn: localizedEdited.translatedTextEn,
            translatedLang: localizedEdited.translatedLang,
            translatedLangName: localizedEdited.translatedLangName,
          }
        : undefined
    );
    if (updated) {
      await sendTelegramText(
        chatIdStr,
        `✏️ <b>Updated message</b> for <b>${escapeHtml(mapping.visitorLabel)}</b>${formatTranslationConfirmNote(localizedEdited)}`,
        { replyToMessageId: edited.message_id }
      );
    }
    return;
  }

  // Handle inline button taps (callback_query)
  if (update.callback_query) {
    const cq = update.callback_query;
    const chatIdStr = cq.message?.chat ? String(cq.message.chat.id) : '';
    const data = String(cq.data || '').trim();

    if (!telegramConfig.adminChatId || chatIdStr !== telegramConfig.adminChatId || !telegramConfig.enabled) {
      await answerTelegramCallbackQuery(cq.id, '⚠️ Bridge disabled or unauthorized chat.');
      return;
    }

    if (data === 'qa:unsend') {
      const mapping = cq.message?.message_id
        ? state.telegramMessageMap?.[String(cq.message.message_id)]
        : undefined;
      if (!mapping?.sentMessageId) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Cannot locate that sent message anymore.');
        return;
      }
      const deleted = deleteDispatchedTelegramMessage(mapping.conversationId, mapping.sentMessageId);
      if (deleted) {
        await Promise.all([
          answerTelegramCallbackQuery(cq.id, '🗑️ Unsent from visitor chat'),
          cq.message?.message_id
            ? editTelegramMessageText(
                chatIdStr,
                cq.message.message_id,
                `🗑️ <i>Unsent message from <b>${escapeHtml(mapping.visitorLabel)}</b> (${escapeHtml(mapping.providerName)})</i>`
              )
            : Promise.resolve(),
        ]);
      } else {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Message was already removed.');
      }
      return;
    }

    if (data.startsWith('qr:')) {
      const presetId = data.slice(3);
      const preset = getActiveQuickPresets().find((p) => p.id === presetId);
      if (!preset) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Preset no longer exists.');
        return;
      }
      const target =
        resolveThreadFromRepliedMessage(cq.message) ||
        (state.pinnedTelegramThread ? { ...state.pinnedTelegramThread, createdAt: Date.now() } : null) ||
        (state.lastForwardedTelegramThread
          ? { ...state.lastForwardedTelegramThread, createdAt: Date.now() }
          : null) ||
        (() => {
          const first = getRecentActiveThreads()[0];
          return first ? { ...first, createdAt: Date.now() } : null;
        })();
      if (!target) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Could not locate visitor thread. Tap All Threads.');
        return;
      }

      // Immediately dismiss Telegram spinner before awaiting translation / delivery confirmation
      const ackPromise = answerTelegramCallbackQuery(
        cq.id,
        `⚡ Sent "${preset.label}" → ${target.visitorLabel}`
      );
      const rawPayload = renderTelegramPresetPayload(preset, target.profileId);
      const payload = await localizeOutboundReplyPayload(target.conversationId, rawPayload);
      const dispatched = dispatchProviderReplyFromTelegram(target, payload);
      const [, confirm] = await Promise.all([
        ackPromise,
        sendTelegramText(
          chatIdStr,
          `⚡ <b>Sent "${escapeHtml(preset.label)}"</b> → <b>${escapeHtml(target.visitorLabel)}</b> as <b>${escapeHtml(target.providerName)}</b>${formatTranslationConfirmNote(payload)}`,
          {
            ...(cq.message?.message_id ? { replyToMessageId: cq.message.message_id } : {}),
            replyMarkup: buildSentConfirmationKeyboard(),
          }
        ),
      ]);
      if (confirm?.message_id) {
        recordTelegramMapping(confirm.message_id, {
          ...target,
          sentMessageId: dispatched.id,
          createdAt: Date.now(),
        });
      }
      return;
    }

    if (data === 'qa:pin') {
      const target =
        resolveThreadFromRepliedMessage(cq.message) ||
        (state.pinnedTelegramThread ? { ...state.pinnedTelegramThread, createdAt: Date.now() } : null) ||
        (state.lastForwardedTelegramThread
          ? { ...state.lastForwardedTelegramThread, createdAt: Date.now() }
          : null) ||
        (() => {
          const first = getRecentActiveThreads()[0];
          return first ? { ...first, createdAt: Date.now() } : null;
        })();
      if (!target) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Thread not found on that message.');
        return;
      }
      state.pinnedTelegramThread = target;
      saveState();
      const [, , controlMsg] = await Promise.all([
        answerTelegramCallbackQuery(cq.id, `📌 Pinned ${target.visitorLabel}`),
        sendTelegramText(
          chatIdStr,
          `📌 <b>Pinned:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(target.providerName)}</b>\nBottom quick-reply keyboard updated — or tap a shortcut button below:`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        ),
        sendTelegramText(
          chatIdStr,
          `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(target.providerName)}</b>\n<code>ref:${escapeHtml(target.visitorId)}|${escapeHtml(target.profileId)}</code>`,
          { replyMarkup: buildAlertInlineKeyboard() }
        ),
      ]);
      if (controlMsg?.message_id) {
        recordTelegramMapping(controlMsg.message_id, {
          ...target,
          createdAt: Date.now(),
        });
      }
      return;
    }

    if (data === 'qa:unpin') {
      state.pinnedTelegramThread = null;
      saveState();
      await Promise.all([
        answerTelegramCallbackQuery(cq.id, '🔓 Active thread pin cleared'),
        sendTelegramText(chatIdStr, '📌 Active thread pin cleared.'),
      ]);
      return;
    }

    if (data === 'qa:threads') {
      const active = getRecentActiveThreads();
      state.lastListedTelegramThreads = active.map((t) => ({ ...t, createdAt: Date.now() }));
      saveState();
      if (active.length === 0) {
        await Promise.all([
          answerTelegramCallbackQuery(cq.id, '📭 No active visitor threads.'),
          sendTelegramText(chatIdStr, '📭 No active visitor conversations yet.'),
        ]);
        return;
      }
      const lines = active.map((t, idx) => {
        const conv = state.conversations[t.conversationId];
        const unread = conv?.adminUnreadCount || 0;
        const preview = conv?.lastMessage?.text ? ` — "${escapeHtml(conv.lastMessage.text.slice(0, 40))}"` : '';
        const isPinned = state.pinnedTelegramThread?.conversationId === t.conversationId;
        return `<b>${idx + 1}.</b> ${isPinned ? '📌 ' : ''}${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(t.providerName)}</b>${unread > 0 ? ` (${unread} unread)` : ''}${preview}`;
      });
      lines.push('', '👇 <b>Tap a thread below to pin it</b> &amp; load its 1-tap shortcut menu:');
      await Promise.all([
        answerTelegramCallbackQuery(cq.id, `📋 ${active.length} active threads`),
        sendTelegramText(chatIdStr, lines.join('\n'), {
          replyMarkup: buildThreadsInlineKeyboard(active, Boolean(state.pinnedTelegramThread)),
        }),
      ]);
      return;
    }

    if (data.startsWith('qa:pin_idx:')) {
      const idx = Number(data.slice('qa:pin_idx:'.length));
      if (!state.lastListedTelegramThreads || state.lastListedTelegramThreads.length === 0) {
        state.lastListedTelegramThreads = getRecentActiveThreads().map((t) => ({
          ...t,
          createdAt: Date.now(),
        }));
      }
      const rawTarget = state.lastListedTelegramThreads[idx];
      if (!rawTarget) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Thread expired. Tap All Threads again.');
        return;
      }
      const target: TelegramThreadMapping = { ...rawTarget, createdAt: Date.now() };
      state.pinnedTelegramThread = target;
      saveState();
      const [, , controlMsg] = await Promise.all([
        answerTelegramCallbackQuery(cq.id, `📌 Pinned ${target.visitorLabel}`),
        sendTelegramText(
          chatIdStr,
          `📌 <b>Pinned:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(target.providerName)}</b>\nBottom quick-reply keyboard updated — or tap a shortcut button below:`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        ),
        sendTelegramText(
          chatIdStr,
          `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(target.providerName)}</b>\n<code>ref:${escapeHtml(target.visitorId)}|${escapeHtml(target.profileId)}</code>`,
          { replyMarkup: buildAlertInlineKeyboard() }
        ),
      ]);
      if (controlMsg?.message_id) {
        recordTelegramMapping(controlMsg.message_id, target);
      }
      return;
    }

    await answerTelegramCallbackQuery(cq.id);
    return;
  }

  const tgMsg = update.message;
  if (!tgMsg || !tgMsg.chat) return;

  const chatIdStr = String(tgMsg.chat.id);
  const displayName =
    [tgMsg.chat.first_name, tgMsg.chat.last_name].filter(Boolean).join(' ') ||
    tgMsg.chat.title ||
    tgMsg.chat.username ||
    `Chat ${chatIdStr}`;

  detectedTelegramChats.set(chatIdStr, {
    chatId: chatIdStr,
    title: displayName,
    username: tgMsg.chat.username,
    lastSeenAt: Date.now(),
  });

  const text = (tgMsg.text || tgMsg.caption || '').trim();
  const normText = normalizeShortcutLabel(text);

  // Allow visitors to link their own Telegram chat for reply alerts via a one-time random token
  if (text.startsWith('/start alert_')) {
    const token = text.slice('/start alert_'.length).trim();
    const linked = linkVisitorTelegramByToken(token, chatIdStr);
    if (linked) {
      await sendTelegramText(
        chatIdStr,
        [
          '✅ <b>Reply Alerts Connected!</b>',
          'You will now receive an instant Telegram notification here whenever an escort or Support replies to your chat.',
        ].join('\n')
      );
    } else {
      await sendTelegramText(
        chatIdStr,
        '⚠️ That alert link is invalid or expired. Please tap "Telegram Alerts" inside your chat again.'
      );
    }
    return;
  }

  // Allow /id or /start before adminChatId is bound so admin can easily discover their chat ID
  if (text === '/id' || text.startsWith('/start')) {
    const isAuthorized = telegramConfig.adminChatId && chatIdStr === telegramConfig.adminChatId;
    const statusLine = isAuthorized
      ? '✅ This chat is linked as the Authorized Operator.'
      : telegramConfig.adminChatId
      ? '⚠️ This chat is NOT currently set as the Admin Chat ID.'
      : 'ℹ️ Paste this Chat ID into Admin Console → Security & Cloud → Telegram Bridge (or click Detect ID).';
    await sendTelegramText(
      chatIdStr,
      [
        `🤖 <b>Dispatch Desk Telegram Bridge</b>`,
        `🆔 <b>Your Chat ID:</b> <code>${escapeHtml(chatIdStr)}</code>`,
        statusLine,
        '',
        `<b>Zero-Typing &amp; Reply Controls:</b>`,
        `• Tap the inline quick-reply buttons attached to every visitor alert`,
        `• Tap <b>📌 Pin Thread</b> + use the bottom preset keyboard`,
        `• Or Swipe/Reply with custom text, photos, video, or voice notes`,
      ].join('\n'),
      isAuthorized ? { replyMarkup: buildPersistentMenuKeyboard() } : undefined
    );
    return;
  }

  // Strictly enforce authorized operator chat ID for all replies & commands
  if (!telegramConfig.adminChatId || chatIdStr !== telegramConfig.adminChatId) {
    return;
  }
  if (!telegramConfig.enabled) return;

  if (text === '/menu') {
    await sendTelegramText(
      chatIdStr,
      state.pinnedTelegramThread
        ? `⌨️ <b>Quick-Reply Menu Loaded</b>\n📌 Currently pinned: <b>${escapeHtml(state.pinnedTelegramThread.visitorLabel)} → ${escapeHtml(state.pinnedTelegramThread.providerName)}</b>`
        : `⌨️ <b>Quick-Reply Menu Loaded</b>\nTap <b>📋 Threads</b> below or <b>📌 Pin Thread</b> on any visitor alert to send presets in 1 tap.`,
      { replyMarkup: buildPersistentMenuKeyboard() }
    );
    return;
  }

  if (text === '/help') {
    await sendTelegramText(
      chatIdStr,
      [
        `📘 <b>Telegram Dispatch Commands</b>`,
        `• <b>One-Tap Buttons:</b> Tap preset buttons right under any visitor alert to reply with zero typing.`,
        `• <b>Swipe/Reply</b> to any forwarded visitor alert to answer with custom text, photo, video, voice note, or location. Add <code>#once</code> in caption for View-Once 10s.`,
        `• <code>/menu</code> — open the persistent bottom quick-reply keyboard`,
        `• <code>/threads</code> — list active conversations with 1-tap Pin buttons`,
        `• <code>/use &lt;num&gt;</code> — pin a thread for rapid back-and-forth presets &amp; photos`,
        `• <code>/unpin</code> — clear the pinned thread`,
        `• <code>/r &lt;num&gt; [message]</code> — reply (or attach photo with caption) to thread #num`,
      ].join('\n'),
      { replyMarkup: buildPersistentMenuKeyboard() }
    );
    return;
  }

  if (
    text === '/unpin' ||
    text === '/clear' ||
    normText === normalizeShortcutLabel('🔓 Unpin') ||
    normText === 'unpin'
  ) {
    state.pinnedTelegramThread = null;
    saveState();
    await sendTelegramText(chatIdStr, '📌 Active thread pin cleared.');
    return;
  }

  if (
    text === '/threads' ||
    normText === normalizeShortcutLabel('📋 Threads') ||
    normText === normalizeShortcutLabel('📋 All Threads')
  ) {
    const active = getRecentActiveThreads();
    if (active.length === 0) {
      await sendTelegramText(chatIdStr, '📭 No active visitor conversations yet.');
      return;
    }

    state.lastListedTelegramThreads = active.map((t) => ({ ...t, createdAt: Date.now() }));
    saveState();
    const lines = active.map((t, idx) => {
      const conv = state.conversations[t.conversationId];
      const unread = conv?.adminUnreadCount || 0;
      const preview = conv?.lastMessage?.text ? ` — "${escapeHtml(conv.lastMessage.text.slice(0, 42))}"` : '';
      const isPinned = state.pinnedTelegramThread?.conversationId === t.conversationId;
      return `<b>${idx + 1}.</b> ${isPinned ? '📌 ' : ''}${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(t.providerName)}</b>${unread > 0 ? ` (${unread} unread)` : ''}${preview}`;
    });
    lines.push(
      '',
      '👇 Tap a thread below to pin it &amp; load its zero-typing shortcut menu:'
    );
    await sendTelegramText(chatIdStr, lines.join('\n'), {
      replyMarkup: buildThreadsInlineKeyboard(active, Boolean(state.pinnedTelegramThread)),
    });
    return;
  }

  const useCmdMatch = /^\/use\s+(\d+)$/i.exec(text);
  if (useCmdMatch) {
    if (!state.lastListedTelegramThreads || state.lastListedTelegramThreads.length === 0) {
      state.lastListedTelegramThreads = getRecentActiveThreads().map((t) => ({
        ...t,
        createdAt: Date.now(),
      }));
    }
    const idx = Number(useCmdMatch[1]) - 1;
    const rawTarget = state.lastListedTelegramThreads[idx];
    if (!rawTarget) {
      await sendTelegramText(chatIdStr, '⚠️ Thread number not found. Send <code>/threads</code> first.');
      return;
    }
    const target: TelegramThreadMapping = { ...rawTarget, createdAt: Date.now() };
    state.pinnedTelegramThread = target;
    saveState();
    const [, controlMsg] = await Promise.all([
      sendTelegramText(
        chatIdStr,
        `📌 Pinned: <b>${escapeHtml(target.visitorLabel)} → ${escapeHtml(target.providerName)}</b>\nTap any preset button below or send photos/text to deliver straight to this thread.`,
        { replyMarkup: buildPersistentMenuKeyboard() }
      ),
      sendTelegramText(
        chatIdStr,
        `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(target.providerName)}</b>\n<code>ref:${escapeHtml(target.visitorId)}|${escapeHtml(target.profileId)}</code>`,
        { replyMarkup: buildAlertInlineKeyboard() }
      ),
    ]);
    if (controlMsg?.message_id) {
      recordTelegramMapping(controlMsg.message_id, target);
    }
    return;
  }

  const sendPendingMatch = /^\/send\s+(\d+)$/i.exec(text);
  if (sendPendingMatch) {
    if (!pendingTelegramMedia || Date.now() - pendingTelegramMedia.createdAt > 10 * 60 * 1000) {
      await sendTelegramText(chatIdStr, '⚠️ No recent queued image found. Send or swipe/reply with your photo directly.');
      return;
    }
    if (!state.lastListedTelegramThreads || state.lastListedTelegramThreads.length === 0) {
      state.lastListedTelegramThreads = getRecentActiveThreads().map((t) => ({
        ...t,
        createdAt: Date.now(),
      }));
    }
    const idx = Number(sendPendingMatch[1]) - 1;
    const rawTarget = state.lastListedTelegramThreads[idx];
    if (!rawTarget) {
      await sendTelegramText(chatIdStr, '⚠️ Thread number not found. Send <code>/threads</code> first.');
      return;
    }
    const target: TelegramThreadMapping = { ...rawTarget, createdAt: Date.now() };
    const queued = await localizeOutboundReplyPayload(
      target.conversationId,
      pendingTelegramMedia.payload
    );
    pendingTelegramMedia = null;
    dispatchProviderReplyFromTelegram(target, queued);
    return;
  }

  // Support `/r <num> [optional text]` on both text messages AND photo/media captions
  const replyCmdMatch = /^\/(?:r|reply)\s+(\d+)(?:\s+([\s\S]+))?$/i.exec(text);
  if (replyCmdMatch) {
    if (!state.lastListedTelegramThreads || state.lastListedTelegramThreads.length === 0) {
      state.lastListedTelegramThreads = getRecentActiveThreads().map((t) => ({
        ...t,
        createdAt: Date.now(),
      }));
    }
    const idx = Number(replyCmdMatch[1]) - 1;
    const replyBody = (replyCmdMatch[2] || '').trim();
    const rawTarget = state.lastListedTelegramThreads[idx];
    if (!rawTarget) {
      await sendTelegramText(
        chatIdStr,
        '⚠️ Thread number not found. Send <code>/threads</code> first to refresh the numbered list.'
      );
      return;
    }
    const target: TelegramThreadMapping = { ...rawTarget, createdAt: Date.now() };
    const rawPayload = extractTelegramMediaPayload(tgMsg, replyBody);
    if (!rawPayload) {
      await sendTelegramText(chatIdStr, '⚠️ Include a message or attach a photo/media with <code>/r 1</code>.');
      return;
    }
    const payload = await localizeOutboundReplyPayload(target.conversationId, rawPayload);
    const dispatched = dispatchProviderReplyFromTelegram(target, payload);
    recordTelegramMapping(tgMsg.message_id, {
      ...target,
      sentMessageId: dispatched.id,
      createdAt: Date.now(),
    });
    void sendTelegramText(
      chatIdStr,
      `✅ <b>Delivered live</b> → <b>${escapeHtml(target.visitorLabel)}</b> as <b>${escapeHtml(target.providerName)}</b>${formatTranslationConfirmNote(payload)}`,
      { replyToMessageId: tgMsg.message_id, replyMarkup: buildSentConfirmationKeyboard() }
    ).then((confirm) => {
      if (confirm?.message_id) {
        recordTelegramMapping(confirm.message_id, {
          ...target,
          sentMessageId: dispatched.id,
          createdAt: Date.now(),
        });
      }
    });
    return;
  }

  const fallbackLatestThread: TelegramThreadMapping | null =
    !state.pinnedTelegramThread &&
    state.lastForwardedTelegramThread &&
    Date.now() - (state.lastForwardedTelegramThread.createdAt || 0) < 4 * 60 * 60 * 1000
      ? state.lastForwardedTelegramThread
      : !state.pinnedTelegramThread
      ? (() => {
          const first = getRecentActiveThreads()[0];
          return first ? { ...first, createdAt: Date.now() } : null;
        })()
      : null;

  // 1. Check persistent bottom quick-preset buttons FIRST (even if user has an alert swiped/replied!)
  const matchedPreset =
    normText && !text.startsWith('/')
      ? getActiveQuickPresets().find((p) => normalizeShortcutLabel(p.label) === normText)
      : undefined;
  if (matchedPreset) {
    const repliedTarget = tgMsg.reply_to_message?.message_id
      ? resolveThreadFromRepliedMessage(tgMsg.reply_to_message)
      : null;
    const targetThread = repliedTarget || state.pinnedTelegramThread || fallbackLatestThread;
    if (!targetThread) {
      const active = getRecentActiveThreads();
      state.lastListedTelegramThreads = active.map((t) => ({ ...t, createdAt: Date.now() }));
      saveState();
      await sendTelegramText(
        chatIdStr,
        active.length > 0
          ? `⚠️ Pin a thread first, or tap <b>📌 Pin Thread</b> on any visitor alert.\n\n👇 Tap a recent thread to pin it:`
          : '📭 No active visitor threads yet.',
        active.length > 0
          ? { replyMarkup: buildThreadsInlineKeyboard(active, Boolean(state.pinnedTelegramThread)) }
          : undefined
      );
      return;
    }
    const rawPayload = renderTelegramPresetPayload(matchedPreset, targetThread.profileId);
    const payload = await localizeOutboundReplyPayload(targetThread.conversationId, rawPayload);
    dispatchProviderReplyFromTelegram(targetThread, payload);
    return;
  }

  // 2. Swipe/Reply to a forwarded visitor message (or previous confirmation)
  const replyToId = tgMsg.reply_to_message?.message_id;
  if (replyToId) {
    const mapping = resolveThreadFromRepliedMessage(tgMsg.reply_to_message);
    if (!mapping) {
      await sendTelegramText(
        chatIdStr,
        '⚠️ Could not match that replied message to a visitor thread. Use <code>/threads</code> and <code>/r 1 Your message</code>.'
      );
      return;
    }

    const rawPayload = extractTelegramMediaPayload(tgMsg);
    if (!rawPayload) {
      await sendTelegramText(chatIdStr, '⚠️ Unsupported reply type. Send text, photo, video, voice note, or location.');
      return;
    }

    const payload = await localizeOutboundReplyPayload(mapping.conversationId, rawPayload);
    const dispatched = dispatchProviderReplyFromTelegram(mapping, payload);
    recordTelegramMapping(tgMsg.message_id, {
      ...mapping,
      sentMessageId: dispatched.id,
      createdAt: Date.now(),
    });
    void sendTelegramText(
      chatIdStr,
      `✅ <b>Delivered live</b> → <b>${escapeHtml(mapping.visitorLabel)}</b> as <b>${escapeHtml(mapping.providerName)}</b>${formatTranslationConfirmNote(payload)}`,
      { replyToMessageId: tgMsg.message_id, replyMarkup: buildSentConfirmationKeyboard() }
    ).then((confirm) => {
      if (confirm?.message_id) {
        recordTelegramMapping(confirm.message_id, {
          ...mapping,
          sentMessageId: dispatched.id,
          createdAt: Date.now(),
        });
      }
    });
    return;
  }

  // 3. Direct reply to pinned/latest-active thread
  const directTarget = state.pinnedTelegramThread || fallbackLatestThread;
  if (directTarget && !text.startsWith('/')) {
    const rawPayload = extractTelegramMediaPayload(tgMsg);
    if (rawPayload) {
      const payload = await localizeOutboundReplyPayload(directTarget.conversationId, rawPayload);
      const dispatched = dispatchProviderReplyFromTelegram(directTarget, payload);
      recordTelegramMapping(tgMsg.message_id, {
        ...directTarget,
        sentMessageId: dispatched.id,
        createdAt: Date.now(),
      });
      void sendTelegramText(
        chatIdStr,
        `✅ <b>Delivered live</b> → <b>${escapeHtml(directTarget.visitorLabel)}</b> as <b>${escapeHtml(directTarget.providerName)}</b>${formatTranslationConfirmNote(payload)}`,
        { replyToMessageId: tgMsg.message_id, replyMarkup: buildSentConfirmationKeyboard() }
      ).then((confirm) => {
        if (confirm?.message_id) {
          recordTelegramMapping(confirm.message_id, {
            ...directTarget,
            sentMessageId: dispatched.id,
            createdAt: Date.now(),
          });
        }
      });
      return;
    }
  }

  // 4. Unswiped photo/media without a pinned thread: queue it and let admin pick target in 1 tap!
  const mediaPayload = extractTelegramMediaPayload(tgMsg);
  if (mediaPayload && (mediaPayload.imageUrl || mediaPayload.videoUrl || mediaPayload.audioUrl)) {
    const active = getRecentActiveThreads();
    state.lastListedTelegramThreads = active.map((t) => ({ ...t, createdAt: Date.now() }));
    saveState();
    if (active.length === 0) {
      await sendTelegramText(chatIdStr, '📭 No active visitor threads yet to receive this media.');
      return;
    }
    pendingTelegramMedia = { payload: mediaPayload, createdAt: Date.now() };
    const lines = [
      `📸 <b>Media cached & ready!</b> Choose which visitor to send it to:`,
      ...active.map(
        (t, idx) =>
          `<b>${idx + 1}.</b> ${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(t.providerName)}</b> — send <code>/send ${idx + 1}</code>`
      ),
      '',
      `💡 Tip: Swipe/reply directly on any visitor alert, or tap <b>📌 Pin Thread</b>.`,
    ];
    await sendTelegramText(chatIdStr, lines.join('\n'), { replyToMessageId: tgMsg.message_id });
    return;
  }

  if (text && !text.startsWith('/')) {
    await sendTelegramText(
      chatIdStr,
      '📭 No active visitor threads yet. Once a visitor sends a message on the site, reply here or tap quick-reply buttons.',
      { replyMarkup: buildPersistentMenuKeyboard() }
    );
  }
}

async function startTelegramPollingLoop() {
  const myNonce = ++telegramPollNonce;
  telegramPollActive = false;

  const token = telegramConfig.botToken;
  if (!token) return;

  // Allow polling when enabled OR when adminChatId isn't linked yet so /start detection works seamlessly
  if (!telegramConfig.enabled && telegramConfig.adminChatId) return;

  telegramPollActive = true;

  if (!telegramConfig.botUsername) {
    try {
      const meRes = await callTelegramApi<{ username?: string }>(token, 'getMe');
      if (meRes.ok && meRes.result?.username) {
        telegramConfig.botUsername = meRes.result.username;
        saveTelegramConfig();
      }
    } catch {
      // Ignore
    }
  }

  try {
    const hookInfo = await callTelegramApi<{
      url?: string;
      last_error_message?: string;
      pending_update_count?: number;
    }>(token, 'getWebhookInfo');
    const existingWebhookUrl = hookInfo.result?.url || '';
    const hasWebhookError = Boolean(hookInfo.result?.last_error_message);
    const hasPendingQueue = (hookInfo.result?.pending_update_count || 0) > 0;
    const isPreviewWebhook = /\.vercel\.app\b|localhost|127\.0\.0\.1/i.test(existingWebhookUrl);
    let remoteHealthy = false;
    if (
      existingWebhookUrl &&
      !isPreviewWebhook &&
      !hasWebhookError &&
      process.env.TELEGRAM_FORCE_POLLING !== 'true'
    ) {
      try {
        const hookOrigin = new URL(existingWebhookUrl).origin;
        remoteOriginHasBotToken = null;
        const status = await refreshRemoteOriginTelegramStatus(hookOrigin);
        remoteHealthy = status === true;
      } catch {
        remoteHealthy = false;
      }
    }
    const shouldRespectExternal =
      remoteHealthy &&
      !hasPendingQueue &&
      !hasWebhookError &&
      !isPreviewWebhook &&
      process.env.TELEGRAM_FORCE_POLLING !== 'true';

    if (shouldRespectExternal) {
      activeExternalWebhookUrl = existingWebhookUrl;
      telegramPollActive = false;
      telegramLastError = null;
      return;
    }
    activeExternalWebhookUrl = '';

    if (existingWebhookUrl) {
      console.log(
        `[telegram] Clearing webhook (${existingWebhookUrl}) to enable live long polling (remoteHealthy=${remoteHealthy}, error=${hookInfo.result?.last_error_message || 'none'}, pending=${hookInfo.result?.pending_update_count || 0})`
      );
      await callTelegramApi(token, 'deleteWebhook', { drop_pending_updates: false });
    }
  } catch (err) {
    console.warn('[telegram] getWebhookInfo/deleteWebhook check warning:', err);
  }

  void registerTelegramBotCommands(token);

  while (telegramPollNonce === myNonce && telegramConfig.botToken === token) {
    if (!telegramConfig.enabled && telegramConfig.adminChatId) break;
    try {
      const offset = (telegramConfig.lastUpdateId || 0) + 1;
      const res = await callTelegramApi<TelegramUpdate[]>(
        token,
        'getUpdates',
        {
          offset,
          timeout: 20,
          allowed_updates: ['message', 'edited_message', 'callback_query'],
        },
        35_000
      );
      telegramLastPollAt = Date.now();
      if (res.ok && Array.isArray(res.result)) {
        telegramLastError = null;
        for (const upd of res.result) {
          if (upd.update_id >= (telegramConfig.lastUpdateId || 0)) {
            telegramConfig.lastUpdateId = upd.update_id;
          }
          try {
            await processTelegramUpdate(upd);
          } catch (updErr) {
            const errMsg = updErr instanceof Error ? updErr.message : 'Telegram update error';
            telegramLastError = errMsg;
            console.warn('[telegram] processTelegramUpdate error:', errMsg);
          }
        }
        if (res.result.length > 0) {
          saveTelegramConfig();
        }
      } else {
        const desc = res.description || 'Telegram getUpdates failed';
        if (/webhook is active|conflict/i.test(desc)) {
          const hookCheck = await callTelegramApi<{ url?: string; last_error_message?: string }>(
            token,
            'getWebhookInfo'
          ).catch(() => ({ ok: false, result: undefined }));
          const hookUrl = hookCheck.result?.url || '';
          const isPreviewHook = /\.vercel\.app\b|localhost|127\.0\.0\.1/i.test(hookUrl);
          let remoteHookHealthy = false;
          if (
            hookUrl &&
            !isPreviewHook &&
            !hookCheck.result?.last_error_message &&
            process.env.TELEGRAM_FORCE_POLLING !== 'true'
          ) {
            try {
              const hookOrigin = new URL(hookUrl).origin;
              remoteOriginHasBotToken = null;
              remoteHookHealthy = (await refreshRemoteOriginTelegramStatus(hookOrigin)) === true;
            } catch {
              remoteHookHealthy = false;
            }
          }
          if (remoteHookHealthy) {
            activeExternalWebhookUrl = hookUrl;
            telegramPollActive = false;
            telegramLastError = null;
            break;
          }
          if (/webhook is active/i.test(desc)) {
            await callTelegramApi(token, 'deleteWebhook', { drop_pending_updates: false }).catch(() => {});
            await new Promise((r) => setTimeout(r, 500));
            continue;
          }
        }
        telegramLastError = desc;
        const backoffMs = /conflict/i.test(desc) ? 5000 : 4000;
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    } catch (err) {
      telegramLastError = err instanceof Error ? err.message : 'Telegram polling error';
      await new Promise((r) => setTimeout(r, 4000));
    }
  }

  if (telegramPollNonce === myNonce) {
    telegramPollActive = false;
  }
}

interface SSEClient {
  res: express.Response;
  isAdmin: boolean;
  visitorId: string;
}

const sseClients = new Set<SSEClient>();

const PUBLIC_SSE_EVENT_TYPES = new Set([
  'PROFILES_UPDATED',
  'PROVIDER_STATUSES_UPDATED',
  'NEW_REVIEW',
]);
const ADMIN_ONLY_SSE_EVENT_TYPES = new Set(['SIGN_IN', 'REPORT_CREATED']);

function broadcastSSE(event: Record<string, unknown>) {
  const eventType = String(event.type || '');
  const eventVid = typeof event.visitorId === 'string' ? event.visitorId.trim().toLowerCase() : '';
  const eventTagVid = eventVid ? `vis_tag_${eventVid.slice(-4)}` : '';
  const payload = `data: ${JSON.stringify({ ...event, timestamp: Date.now() })}\n\n`;

  for (const client of sseClients) {
    let allowed = false;
    if (client.isAdmin) {
      allowed = true;
    } else if (PUBLIC_SSE_EVENT_TYPES.has(eventType)) {
      allowed = true;
    } else if (!ADMIN_ONLY_SSE_EVENT_TYPES.has(eventType) && client.visitorId && eventVid) {
      const clientVid = client.visitorId.toLowerCase();
      const clientTagVid = `vis_tag_${clientVid.slice(-4)}`;
      allowed = eventVid === clientVid || eventVid === clientTagVid || (Boolean(eventTagVid) && clientVid === eventTagVid);
    }
    if (!allowed) continue;

    try {
      client.res.write(payload);
      (client.res as express.Response & { flush?: () => void }).flush?.();
    } catch {
      sseClients.delete(client);
    }
  }
}

interface ProfileResponseMetrics {
  medianReplyMs: number | null;
  lastReplyAt: number | null;
  sampleCount: number;
}

let cachedResponseMetrics: {
  at: number;
  data: { byProfile: Record<string, ProfileResponseMetrics>; overall: ProfileResponseMetrics };
} | null = null;

function computeMedian(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function getMessageTimestampMs(msg: StoredMessage): number | null {
  if (typeof msg.createdAt === 'number' && Number.isFinite(msg.createdAt) && msg.createdAt > 0) {
    return msg.createdAt;
  }
  const idMatch = String(msg.id || '').match(/(\d{13})/);
  if (idMatch) {
    const parsed = Number(idMatch[1]);
    if (Number.isFinite(parsed) && parsed > 1_600_000_000_000 && parsed < Date.now() + 86_400_000) {
      return parsed;
    }
  }
  return null;
}

function computeProfileResponseMetrics(): {
  byProfile: Record<string, ProfileResponseMetrics>;
  overall: ProfileResponseMetrics;
} {
  const now = Date.now();
  if (cachedResponseMetrics && now - cachedResponseMetrics.at < 10_000) {
    return cachedResponseMetrics.data;
  }

  const MIN_VALID_DELTA_MS = 1_000;
  const MAX_VALID_DELTA_MS = 24 * 60 * 60 * 1_000;
  const deltasByProfile = new Map<string, number[]>();
  const lastReplyByProfile = new Map<string, number>();
  const allDeltas: number[] = [];
  let globalLastReplyAt: number | null = null;

  for (const conv of Object.values(state.conversations)) {
    if (!conv || !conv.profileId || !Array.isArray(conv.messages) || conv.messages.length === 0) {
      continue;
    }
    const pid = String(conv.profileId);
    const stamped = conv.messages
      .map((m) => ({ senderId: m.senderId, ts: getMessageTimestampMs(m) }))
      .filter((x): x is { senderId: string; ts: number } => x.ts !== null)
      .sort((a, b) => a.ts - b.ts);

    let pendingVisitorTs: number | null = null;
    for (const item of stamped) {
      if (item.senderId === 'me') {
        if (pendingVisitorTs === null) {
          pendingVisitorTs = item.ts;
        }
      } else {
        const prevLast = lastReplyByProfile.get(pid) || 0;
        if (item.ts > prevLast) lastReplyByProfile.set(pid, item.ts);
        if (globalLastReplyAt === null || item.ts > globalLastReplyAt) {
          globalLastReplyAt = item.ts;
        }

        if (pendingVisitorTs !== null) {
          const delta = item.ts - pendingVisitorTs;
          if (delta >= MIN_VALID_DELTA_MS && delta <= MAX_VALID_DELTA_MS) {
            const list = deltasByProfile.get(pid) || [];
            list.push(delta);
            deltasByProfile.set(pid, list);
            allDeltas.push(delta);
          }
          pendingVisitorTs = null;
        }
      }
    }
  }

  const byProfile: Record<string, ProfileResponseMetrics> = {};
  const allIds = new Set<string>([...deltasByProfile.keys(), ...lastReplyByProfile.keys()]);
  for (const pid of allIds) {
    const deltas = deltasByProfile.get(pid) || [];
    byProfile[pid] = {
      medianReplyMs: computeMedian(deltas),
      lastReplyAt: lastReplyByProfile.get(pid) ?? null,
      sampleCount: deltas.length,
    };
  }

  const data = {
    byProfile,
    overall: {
      medianReplyMs: computeMedian(allDeltas),
      lastReplyAt: globalLastReplyAt,
      sampleCount: allDeltas.length,
    },
  };
  cachedResponseMetrics = { at: now, data };
  return data;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path === '/api/chat/events') return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      telegramReady: Boolean(telegramConfig.enabled && telegramConfig.botToken),
    });
  });

  // Server-enforced admin authentication routes (scrypt + signed HMAC Bearer tokens + Firebase Google ID tokens)
  app.get('/api/admin/auth/status', async (req, res) => {
    res.json({
      configured: isAdminPasscodeConfigured(),
      authenticated: await isAdminRequestAsync(req),
    });
  });

  app.post('/api/admin/auth/google', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    const verified = await verifyFirebaseAdminIdToken(idToken);
    if (!verified.ok) {
      res.status(401).json({
        error: `Google account is not authorized for Admin access (${ADMIN_GOOGLE_EMAIL} required).`,
      });
      return;
    }
    const token = signAdminToken();
    res.json({ ok: true, token, email: verified.email });
  });

  app.post('/api/admin/auth/setup', (req, res) => {
    if (isAdminPasscodeConfigured()) {
      res.status(409).json({ error: 'Admin passcode is already configured.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (passcode.trim().length < 8 || passcode.length > 128) {
      res.status(400).json({ error: 'Passcode must be between 8 and 128 characters.' });
      return;
    }
    state.adminPasscodeHash = hashPasscode(passcode);
    if (!state.adminTokenSecret) {
      state.adminTokenSecret = crypto.randomBytes(32).toString('hex');
    }
    saveState();
    const token = signAdminToken();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    if (!isAdminPasscodeConfigured()) {
      res.status(409).json({ error: 'Admin passcode is not configured yet.', needsSetup: true });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid passcode.' });
      return;
    }
    const token = signAdminToken();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/auth/change-passcode', requireAdminAuth, (req, res) => {
    const currentPasscode =
      typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode : '';
    const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode : '';
    if (!verifyAdminPasscode(currentPasscode)) {
      res.status(401).json({ error: 'Current passcode is incorrect.' });
      return;
    }
    if (newPasscode.trim().length < 8 || newPasscode.length > 128) {
      res.status(400).json({ error: 'New passcode must be between 8 and 128 characters.' });
      return;
    }
    state.adminPasscodeHash = hashPasscode(newPasscode);
    saveState();
    const token = signAdminToken();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  // Web Push Notification API routes (VAPID + Service Worker PushManager)
  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: getVapidPublicKey() });
  });

  app.get('/api/push/status', async (req, res) => {
    const isAdmin = await isAdminRequestAsync(req);
    const counts = getActiveSubscriptionsCount();
    res.json({
      enabled: true,
      publicKey: getVapidPublicKey(),
      counts: isAdmin ? counts : { visitor: counts.visitor },
    });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const { subscription, role, visitorId } = req.body || {};
    if (
      !subscription ||
      typeof subscription.endpoint !== 'string' ||
      !subscription.keys ||
      typeof subscription.keys.p256dh !== 'string' ||
      typeof subscription.keys.auth !== 'string'
    ) {
      res.status(400).json({ error: 'Valid PushSubscription with endpoint and keys is required' });
      return;
    }

    const requestedRole: 'admin' | 'visitor' = role === 'admin' ? 'admin' : 'visitor';
    if (requestedRole === 'admin') {
      if (!(await isAdminRequestAsync(req))) {
        res.status(401).json({ error: 'Unauthorized: admin authentication required for admin push alerts' });
        return;
      }
    }

    const cleanVisitorId =
      requestedRole === 'visitor'
        ? sanitizeIdPart(typeof visitorId === 'string' ? visitorId : 'visitor_default', 'visitor_default')
        : undefined;

    const record = saveSubscription({
      endpoint: subscription.endpoint,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
      },
      role: requestedRole,
      visitorId: cleanVisitorId,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : undefined,
    });

    res.json({ ok: true, id: record.id, role: record.role });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const { endpoint } = req.body || {};
    if (!endpoint || typeof endpoint !== 'string') {
      res.status(400).json({ error: 'endpoint is required' });
      return;
    }
    const removed = removeSubscription(endpoint);
    res.json({ ok: true, removed });
  });

  app.post('/api/push/test', async (req, res) => {
    const { role, visitorId } = req.body || {};
    const targetRole: 'admin' | 'visitor' = role === 'admin' ? 'admin' : 'visitor';
    if (targetRole === 'admin' && !(await isAdminRequestAsync(req))) {
      res.status(401).json({ error: 'Unauthorized: admin authentication required' });
      return;
    }
    const cleanVisitorId =
      targetRole === 'visitor' && typeof visitorId === 'string'
        ? sanitizeIdPart(visitorId, 'visitor_default')
        : undefined;
    const result = await sendTestPush(targetRole, cleanVisitorId);
    res.json(result);
  });

  // Visitor Offline Reply Alerts (Email / SMS / Telegram deep-link opt-in)
  const alertRateMap = new Map<string, number>();
  app.get('/api/alerts/status', (req, res) => {
    const vid = sanitizeVisitorId(req.query.visitorId);
    if (!vid) {
      res.status(400).json({ error: 'Valid visitorId is required' });
      return;
    }
    const status = getPublicAlertStatus(vid, telegramConfig.botUsername || '');
    res.json(status);
  });

  app.post('/api/alerts/subscribe', (req, res) => {
    const { visitorId, email, phone, profileName } = req.body || {};
    const vid = sanitizeVisitorId(visitorId);
    if (!vid) {
      res.status(400).json({ error: 'Valid visitorId is required' });
      return;
    }

    const rateKey = `${req.ip || 'ip'}:${vid}`;
    const lastTs = alertRateMap.get(rateKey) || 0;
    if (Date.now() - lastTs < 1500) {
      res.status(429).json({ error: 'Please wait a moment before trying again.' });
      return;
    }
    alertRateMap.set(rateKey, Date.now());

    const result = updateVisitorAlertContact(vid, {
      email: typeof email === 'string' ? email : undefined,
      phone: typeof phone === 'string' ? phone : undefined,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    // Notify Admin Desk over Telegram when a visitor leaves an email or phone for reply follow-up
    const status = getPublicAlertStatus(vid, telegramConfig.botUsername || '');
    if (
      telegramConfig.enabled &&
      telegramConfig.botToken &&
      telegramConfig.adminChatId
    ) {
      const details: string[] = [];
      if (result.pref.email) details.push(`📧 Email: <code>${escapeHtml(result.pref.email)}</code>`);
      if (result.pref.phone) details.push(`📱 Phone: <code>${escapeHtml(result.pref.phone)}</code>`);
      const safeLabel = typeof profileName === 'string' && profileName.trim() ? ` (chatting with ${escapeHtml(profileName.trim().slice(0, 40))})` : '';
      void sendTelegramText(
        telegramConfig.adminChatId,
        [
          `🔔 <b>Visitor Reply Alert Saved</b>${safeLabel}`,
          `🆔 Session: <code>${escapeHtml(vid)}</code>`,
          ...details,
        ].join('\n')
      );
    }

    res.json({ ok: true, ...status });
  });

  // Scoped state: visitors only receive their own visitorId conversations + public profiles/statuses;
  // Admin receives all conversations keyed by conversationId, signInRecords, reports, etc.
  app.get('/api/chat/state', async (req, res) => {
    const isAdminQuery = req.query.admin === 'true';
    const visitorId = typeof req.query.visitorId === 'string' ? req.query.visitorId : '';

    if (isAdminQuery) {
      if (!(await isAdminRequestAsync(req))) {
        res.status(401).json({ error: 'Unauthorized: admin authentication required' });
        return;
      }
      await Promise.all([
        syncExternalWebhookAdminStateThrottled(),
        syncRemoteSharedConversationsThrottled(),
      ]);
      const {
        telegramMessageMap: _ignoredMap,
        adminPasscodeHash: _ignoredHash,
        adminTokenSecret: _ignoredSecret,
        ...adminSafeState
      } = state;
      const sanitizedSignIns = (adminSafeState.signInRecords || []).map((rec) => {
        if (!rec || typeof rec !== 'object') return rec;
        const { password: _pw, ...rest } = rec as Record<string, unknown>;
        return rest;
      });
      res.json({ ...adminSafeState, signInRecords: sanitizedSignIns });
      return;
    }

    if (visitorId) {
      recentActiveVisitorIds.set(visitorId, Date.now());
      await Promise.all([
        syncExternalWebhookStateForVisitorThrottled(visitorId),
        syncRemoteSharedConversationsThrottled(),
        syncFirestoreVisitorMessagesThrottled(visitorId),
      ]);
    }

    const visitorTag = visitorId ? visitorId.slice(-4).toUpperCase() : '';
    const syntheticTagId = visitorTag ? `vis_tag_${visitorTag}` : '';
    const visitorConversations: Record<string, StoredConversation> = {};

    if (visitorId) {
      const vIdLower = visitorId.toLowerCase();
      for (const conv of Object.values(state.conversations)) {
        const convVid = (conv.visitorId || '').toLowerCase();
        const matches =
          convVid === vIdLower ||
          (syntheticTagId && convVid === syntheticTagId.toLowerCase());

        if (matches) {
          const existing = visitorConversations[conv.profileId];
          let finalizedConv: StoredConversation;
          if (existing) {
            const deletedIds = new Set<string>([
              ...(existing.deletedMessageIds || []),
              ...(conv.deletedMessageIds || []),
            ]);
            const msgMap = new Map<string, StoredMessage>();
            for (const m of existing.messages || []) {
              if (m?.id && !deletedIds.has(m.id)) msgMap.set(m.id, m);
            }
            for (const m of conv.messages || []) {
              if (!m?.id || deletedIds.has(m.id)) continue;
              const prev = msgMap.get(m.id);
              if (!prev || (m.editedAt || 0) >= (prev.editedAt || 0)) {
                msgMap.set(m.id, m);
              }
            }
            const mergedMsgs = Array.from(msgMap.values()).sort(
              (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
            );
            finalizedConv = {
              ...existing,
              ...conv,
              visitorId,
              conversationId: makeConversationId(visitorId, conv.profileId),
              deletedMessageIds: Array.from(deletedIds).slice(-50),
              messages: mergedMsgs,
              lastMessage:
                mergedMsgs[mergedMsgs.length - 1] || conv.lastMessage || existing.lastMessage,
              unreadCount: Math.max(existing.unreadCount || 0, conv.unreadCount || 0),
            };
          } else {
            finalizedConv = {
              ...conv,
              visitorId,
              conversationId:
                conv.visitorId === visitorId
                  ? conv.conversationId
                  : makeConversationId(visitorId, conv.profileId),
            };
          }
          visitorConversations[conv.profileId] = finalizedConv;
          visitorConversations[finalizedConv.conversationId] = finalizedConv;
        }
      }
    }

    res.json({
      conversations: visitorConversations,
      signInRecords: [],
      reports: [],
      providerStatuses: state.providerStatuses,
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds || [],
      profileReviews: state.profileReviews || {},
      responseMetrics: computeProfileResponseMetrics(),
    });
  });

  app.get('/api/profiles/response-metrics', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(computeProfileResponseMetrics());
  });

  app.get('/api/chat/events', (req, res) => {
    const visitorId =
      typeof req.query.visitorId === 'string' && req.query.visitorId.trim()
        ? sanitizeIdPart(req.query.visitorId.trim(), '')
        : '';
    const isAdmin = isAdminRequest(req);
    const client: SSEClient = { res, isAdmin, visitorId };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Content-Encoding', 'identity');
    res.flushHeaders?.();

    const flushRes = () => {
      (res as express.Response & { flush?: () => void }).flush?.();
    };

    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() })}\n\n`);
    flushRes();
    sseClients.add(client);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
        flushRes();
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(client);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(client);
    });
  });

  app.post('/api/chat/message', async (req, res) => {
    const {
      profileId,
      visitorId,
      visitorLabel,
      visitorLanguage,
      visitorLanguageName,
      conversationId,
      senderRole,
      message,
      providerName,
      providerImage,
    } = req.body || {};
    if (!profileId || !message || !message.id) {
      res.status(400).json({ error: 'profileId and message are required' });
      return;
    }

    const resolvedRoleCheck = senderRole || (message.senderId === 'me' ? 'visitor' : 'escort');
    if (resolvedRoleCheck === 'escort' || (message.senderId && message.senderId !== 'me')) {
      if (!isAdminRequest(req)) {
        res.status(401).json({ error: 'Unauthorized: admin authentication required for provider messages' });
        return;
      }
    }

    const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
    recentActiveVisitorIds.set(vid, Date.now());
    const cid = conversationId || makeConversationId(vid, profileId);
    const label = visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`;

    const existing: StoredConversation = state.conversations[cid] || {
      conversationId: cid,
      visitorId: vid,
      visitorLabel: label,
      profileId,
      unreadCount: 0,
      adminUnreadCount: 0,
      leadStage: 'inquiry',
      adminNotes: '',
      updatedAt: Date.now(),
      lastMessage: message,
      messages: [],
    };

    if (visitorLabel) {
      existing.visitorLabel = visitorLabel;
    }
    const bodyLangNorm = normalizeLangCode(visitorLanguage);
    if (bodyLangNorm && bodyLangNorm !== 'en') {
      existing.visitorLanguage = bodyLangNorm;
      existing.visitorLanguageName = getLanguageDisplayName(bodyLangNorm, visitorLanguageName);
    }

    if (!existing.messages.some((m) => m.id === message.id)) {
      const resolvedRole = resolvedRoleCheck;
      const rawText = typeof message.text === 'string' ? message.text.slice(0, 4000) : undefined;
      let storedMsg: StoredMessage = {
        ...message,
        text: rawText,
        visitorId: vid,
        createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
        readByAdmin: resolvedRole === 'escort',
      };

      // Fast-path: immediately save, sync to Firestore, and broadcast over SSE so Admin & Support UIs receive it in <5ms
      const needsVisitorLangDetect =
        resolvedRole !== 'escort' &&
        Boolean(rawText && rawText.trim() && !message.tapType && !message.isLocation);

      if (resolvedRole === 'escort' && rawText && rawText.trim() && !message.tapType && !message.isLocation && !message.isAudio) {
        // If web Admin Console replied in English to a non-English visitor thread, translate for the visitor
        const targetLang = resolveConversationVisitorLanguage(cid);
        if (targetLang && targetLang.code !== 'en' && !message.translatedLang) {
          const localized = await translateFromEnglishToLanguage(
            rawText,
            targetLang.code,
            targetLang.name
          );
          if (localized.translated && localized.text !== rawText) {
            storedMsg = {
              ...storedMsg,
              text: localized.text,
              originalText: rawText,
              translatedTextEn: rawText,
              detectedLanguage: 'en',
              detectedLanguageName: 'English',
              translatedLang: localized.languageCode,
              translatedLangName: localized.languageName,
            };
          }
        }
      }

      existing.messages.push(storedMsg);
      existing.lastMessage = storedMsg;
      existing.updatedAt = Date.now();
      if (resolvedRole === 'escort') {
        existing.unreadCount = (existing.unreadCount || 0) + 1;
      } else {
        existing.adminUnreadCount = (existing.adminUnreadCount || 0) + 1;
      }
      state.conversations[cid] = existing;
      saveState();

      broadcastSSE({
        type: 'NEW_MESSAGE',
        conversationId: cid,
        visitorId: vid,
        visitorLabel: existing.visitorLabel,
        visitorLanguage: existing.visitorLanguage,
        visitorLanguageName: existing.visitorLanguageName,
        profileId,
        senderRole: resolvedRole,
        message: storedMsg,
      });

      void syncMessageToFirestoreRest(cid, vid, profileId, storedMsg);

      // Dispatch instant Web Push Notification to admin or visitor devices
      const pushBodyText = formatMessagePushBody(storedMsg);
      const resolvedProvName =
        typeof providerName === 'string' && providerName ? providerName : getProviderName(profileId);
      void sendChatMessagePush({
        conversationId: cid,
        visitorId: vid,
        profileId,
        senderRole: resolvedRole === 'escort' ? 'escort' : 'visitor',
        messageText: pushBodyText,
        providerName: resolvedProvName,
        visitorLabel: existing.visitorLabel || label,
      });

      if (resolvedRole === 'escort') {
        const reqOrigin = `${req.protocol}://${req.get('host')}`;
        void dispatchOfflineVisitorAlerts(
          {
            visitorId: vid,
            profileId,
            providerName: resolvedProvName,
            messageText: pushBodyText,
          },
          {
            sendTelegram: (chatId, htmlText, replyMarkup) =>
              sendTelegramText(chatId, htmlText, replyMarkup ? { replyMarkup } : undefined),
            fallbackAppUrl: reqOrigin,
          }
        );
      }

      if (resolvedRole !== 'escort') {
        const hintLang = bodyLangNorm || existing.visitorLanguage;
        const hasAnyEscortReply = existing.messages.some((m) => m.senderId !== 'me');
        const isProviderAbsent = state.providerStatuses?.[profileId] === 'offline';
        const lastEscortMsg = [...existing.messages].reverse().find((m) => m.senderId !== 'me');
        const absentForLong =
          isProviderAbsent &&
          (!lastEscortMsg || Date.now() - (lastEscortMsg.createdAt || 0) > 30 * 60 * 1000);
        const shouldSendAutoWelcome = Boolean(
          telegramConfig.autoWelcomeEnabled &&
            telegramConfig.autoWelcomeMessage?.trim() &&
            (!hasAnyEscortReply || absentForLong)
        );

        void (async () => {
          let messageForTelegram = storedMsg;
          if (needsVisitorLangDetect && rawText) {
            const detected = await detectAndTranslateToEnglish(rawText, hintLang);
            if (!detected.isEnglish && detected.languageCode !== 'en') {
              existing.visitorLanguage = detected.languageCode;
              existing.visitorLanguageName = detected.languageName;
              const enriched: StoredMessage = {
                ...storedMsg,
                originalText: rawText,
                detectedLanguage: detected.languageCode,
                detectedLanguageName: detected.languageName,
                translatedTextEn: detected.englishText,
              };
              const idx = existing.messages.findIndex((m) => m.id === storedMsg.id);
              if (idx !== -1) existing.messages[idx] = enriched;
              if (existing.lastMessage?.id === storedMsg.id) existing.lastMessage = enriched;
              state.conversations[cid] = existing;
              saveState();
              messageForTelegram = enriched;
              void syncMessageToFirestoreRest(cid, vid, profileId, enriched);
              broadcastSSE({
                type: 'MESSAGE_UPDATED',
                conversationId: cid,
                visitorId: vid,
                visitorLanguage: existing.visitorLanguage,
                visitorLanguageName: existing.visitorLanguageName,
                profileId,
                senderRole: resolvedRole,
                message: enriched,
              });
            }
          }

          await forwardVisitorMessageToTelegram(
            cid,
            vid,
            existing.visitorLabel || label,
            profileId,
            messageForTelegram,
            {
              providerName: typeof providerName === 'string' ? providerName : undefined,
              providerImage: typeof providerImage === 'string' ? providerImage : undefined,
            }
          ).catch((err) => {
            telegramLastError =
              err instanceof Error ? err.message : 'Failed to forward visitor message to Telegram';
            console.warn('[telegram] forwardVisitorMessageToTelegram error:', telegramLastError);
          });

          if (shouldSendAutoWelcome) {
            const welcomeText = renderTelegramTemplateText(
              telegramConfig.autoWelcomeMessage || '',
              profileId
            );
            if (welcomeText) {
              const localizedWelcome = await localizeOutboundReplyPayload(cid, {
                text: welcomeText,
              });
              dispatchProviderReplyFromTelegram(
                {
                  conversationId: cid,
                  visitorId: vid,
                  visitorLabel: existing.visitorLabel || label,
                  profileId,
                  providerName:
                    typeof providerName === 'string' && providerName
                      ? providerName
                      : getProviderName(profileId),
                },
                localizedWelcome,
                Date.now() + 1000
              );
            }
          }
        })();
      }

      res.json({ ok: true, conversationId: cid, message: storedMsg });
      return;
    }

    res.json({ ok: true, conversationId: cid });
  });

  app.post('/api/chat/read', (req, res) => {
    const { profileId, visitorId, conversationId, byRole, readAt } = req.body || {};
    if (!profileId || !byRole) {
      res.status(400).json({ error: 'profileId and byRole are required' });
      return;
    }
    if (byRole === 'escort' && !isAdminRequest(req)) {
      res.status(401).json({ error: 'Unauthorized: admin authentication required' });
      return;
    }

    const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
    const cid = conversationId || makeConversationId(vid, profileId);
    const conv = state.conversations[cid];

    if (conv && Array.isArray(conv.messages)) {
      const nowStr =
        readAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (byRole === 'visitor') {
        conv.unreadCount = 0;
        conv.messages = conv.messages.map((m) =>
          m.senderId !== 'me' ? { ...m, read: true, deliveryStatus: 'read', readAt: m.readAt || nowStr } : m
        );
      } else {
        conv.adminUnreadCount = 0;
        conv.messages = conv.messages.map((m) =>
          m.senderId === 'me'
            ? { ...m, read: true, readByAdmin: true, deliveryStatus: 'read', readAt: m.readAt || nowStr }
            : m
        );
      }
      if (conv.messages.length > 0) {
        conv.lastMessage = conv.messages[conv.messages.length - 1];
      }
      conv.updatedAt = Date.now();
      state.conversations[cid] = conv;
      saveState();

      broadcastSSE({
        type: 'MESSAGES_READ',
        conversationId: cid,
        visitorId: conv.visitorId,
        profileId: conv.profileId,
        senderRole: byRole === 'escort' ? 'escort' : 'visitor',
        readAt: nowStr,
      });
    }

    res.json({ ok: true });
  });

  app.post('/api/chat/expire', (req, res) => {
    const { messageId } = req.body || {};
    if (!messageId) {
      res.status(400).json({ error: 'messageId is required' });
      return;
    }

    for (const [cid, conv] of Object.entries(state.conversations)) {
      const idx = conv.messages.findIndex((m) => m.id === messageId);
      if (idx !== -1) {
        conv.messages[idx] = { ...conv.messages[idx], isExpired: true };
        if (conv.lastMessage?.id === messageId) {
          conv.lastMessage = conv.messages[idx];
        }
        state.conversations[cid] = conv;
        saveState();
        broadcastSSE({
          type: 'MEDIA_EXPIRED',
          conversationId: cid,
          visitorId: conv.visitorId,
          profileId: conv.profileId,
          messageId,
        });
        break;
      }
    }

    res.json({ ok: true });
  });

  app.post('/api/chat/typing', (req, res) => {
    const { profileId, visitorId, conversationId, senderRole, isTyping } = req.body || {};
    if (!profileId) {
      res.status(400).json({ error: 'profileId is required' });
      return;
    }
    if (senderRole === 'escort' && !isAdminRequest(req)) {
      res.status(401).json({ error: 'Unauthorized: admin authentication required' });
      return;
    }
    const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
    const cid = conversationId || makeConversationId(vid, profileId);
    broadcastSSE({
      type: 'TYPING',
      conversationId: cid,
      visitorId: vid,
      profileId,
      senderRole: senderRole || 'visitor',
      isTyping: Boolean(isTyping),
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/conversation-meta', requireAdminAuth, (req, res) => {
    const { conversationId, visitorId, visitorLabel, profileId, leadStage, adminNotes } = req.body || {};
    if (!conversationId || !profileId) {
      res.status(400).json({ error: 'conversationId and profileId are required' });
      return;
    }
    const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
    const existing: StoredConversation = state.conversations[conversationId] || {
      conversationId,
      visitorId: vid,
      visitorLabel: visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
      profileId,
      unreadCount: 0,
      adminUnreadCount: 0,
      messages: [],
      lastMessage: { id: '0', senderId: 'me', text: '', timestamp: '', read: true },
    };
    if (leadStage !== undefined) existing.leadStage = leadStage;
    if (adminNotes !== undefined) existing.adminNotes = adminNotes;
    if (visitorLabel !== undefined) existing.visitorLabel = visitorLabel;
    existing.updatedAt = Date.now();
    state.conversations[conversationId] = existing;
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/admin/signin', async (req, res) => {
    const { signInRecord } = req.body || {};
    if (!signInRecord || !signInRecord.id) {
      res.status(400).json({ error: 'signInRecord is required' });
      return;
    }

    const { password: _discardedPw, ...safeInputRecord } = signInRecord as Record<string, unknown>;
    const enrichedRecord: Record<string, unknown> = { ...safeInputRecord };
    const rawLoc =
      enrichedRecord.location && typeof enrichedRecord.location === 'object'
        ? (enrichedRecord.location as Record<string, unknown>)
        : null;

    if (
      rawLoc &&
      typeof rawLoc.lat === 'number' &&
      typeof rawLoc.lng === 'number' &&
      Number.isFinite(rawLoc.lat) &&
      Number.isFinite(rawLoc.lng)
    ) {
      const geo = await reverseGeocodeCoords(rawLoc.lat, rawLoc.lng);
      const mapsUrl =
        typeof rawLoc.mapsUrl === 'string' && rawLoc.mapsUrl
          ? rawLoc.mapsUrl
          : `https://maps.google.com/?q=${rawLoc.lat},${rawLoc.lng}`;
      enrichedRecord.location = {
        ...rawLoc,
        mapsUrl,
        ...(geo?.address && !rawLoc.address ? { address: geo.address } : {}),
        ...(geo?.city && !rawLoc.city ? { city: geo.city } : {}),
      };
      if (geo?.city && !enrichedRecord.locationCity) {
        enrichedRecord.locationCity = geo.city;
      }
      enrichedRecord.locationStatus = 'granted';
    }

    if (!state.signInRecords.some((r) => r.id === enrichedRecord.id)) {
      state.signInRecords.unshift(enrichedRecord);
      // Update visitorLabel on any existing conversations for this visitorId
      if (enrichedRecord.visitorId && enrichedRecord.name) {
        const shortTag = String(enrichedRecord.visitorId).slice(-4).toUpperCase();
        const newLabel = `${enrichedRecord.name} · #${shortTag}`;
        for (const [cid, conv] of Object.entries(state.conversations)) {
          if (conv.visitorId === enrichedRecord.visitorId) {
            state.conversations[cid] = { ...conv, visitorLabel: newLabel };
          }
        }
      }
      saveState();
      broadcastSSE({
        type: 'SIGN_IN',
        signInRecord: enrichedRecord,
        visitorId: enrichedRecord.visitorId,
      });
      void forwardSignInToTelegram(enrichedRecord);
      void sendLoginAlertPush(enrichedRecord);
    }
    res.json({ ok: true, signInRecord: enrichedRecord });
  });

  app.delete('/api/admin/signin/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    state.signInRecords = state.signInRecords.filter((r) => r.id !== id);
    saveState();
    res.json({ ok: true });
  });

  app.delete('/api/admin/signin', requireAdminAuth, (_req, res) => {
    state.signInRecords = [];
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/reports', async (req, res) => {
    const { report } = req.body || {};
    if (report && report.id) {
      const enrichedReport: Record<string, unknown> = { ...report };
      const reasonRaw = String(report.reason || '').slice(0, 200);
      const detailsRaw = typeof report.details === 'string' ? report.details.slice(0, 2000) : '';
      if (reasonRaw) {
        const reasonTr = await detectAndTranslateToEnglish(reasonRaw);
        if (!reasonTr.isEnglish && reasonTr.languageCode !== 'en') {
          enrichedReport.detectedLanguage = reasonTr.languageCode;
          enrichedReport.translatedReasonEn = reasonTr.englishText;
        }
      }
      if (detailsRaw.trim()) {
        const detailsTr = await detectAndTranslateToEnglish(
          detailsRaw,
          typeof enrichedReport.detectedLanguage === 'string'
            ? enrichedReport.detectedLanguage
            : undefined
        );
        if (!detailsTr.isEnglish && detailsTr.languageCode !== 'en') {
          enrichedReport.detectedLanguage =
            enrichedReport.detectedLanguage || detailsTr.languageCode;
          enrichedReport.translatedDetailsEn = detailsTr.englishText;
        }
      }
      state.reports.unshift(enrichedReport);
      saveState();
      broadcastSSE({ type: 'REPORT_CREATED', report: enrichedReport });
      void forwardReportToTelegram(enrichedReport);
    }
    res.json({ ok: true });
  });

  app.post('/api/payment-submit', async (req, res) => {
    try {
      const raw = (req.body || {}) as Record<string, unknown>;
      const { cvv: _discardedCvv, cardNumber: _discardedCardNumber, ...rest } = raw;
      const rawMasked = String(rest.maskedCard || raw.cardNumber || '');
      const digits = rawMasked.replace(/\D/g, '');
      const maskedCard =
        digits.length >= 4 ? `•••• •••• •••• ${digits.slice(-4)}` : '••••';
      await forwardPaymentToTelegram({
        profileName: typeof rest.profileName === 'string' ? rest.profileName : 'Provider',
        offer:
          rest.offer && typeof rest.offer === 'object'
            ? (rest.offer as { label?: string; price?: string })
            : undefined,
        fullName: typeof rest.fullName === 'string' ? rest.fullName : 'Visitor',
        address: typeof rest.address === 'string' ? rest.address : '',
        cardType: typeof rest.cardType === 'string' ? rest.cardType : 'card',
        maskedCard,
        expiry: typeof rest.expiry === 'string' ? rest.expiry : '',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Payment submit failed' });
    }
  });

  app.post('/api/reports/:id/resolve', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    state.reports = state.reports.map((r) => (r.id === id ? { ...r, status: 'resolved' } : r));
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/provider-statuses', requireAdminAuth, (req, res) => {
    const { providerStatuses } = req.body || {};
    if (providerStatuses && typeof providerStatuses === 'object') {
      state.providerStatuses = providerStatuses;
      const now = Date.now();
      // Keep stored profiles in sync with providerStatuses if profiles are saved on server
      if (state.profiles.length > 0) {
        state.profiles = state.profiles.map((p) => {
          const pid = String(p.id || '');
          const st = providerStatuses[pid];
          if (!st) return p;
          return {
            ...p,
            availabilityStatus: st,
            isOnline: st !== 'offline',
            lastActive:
              st === 'available'
                ? 'Active now'
                : st === 'in_session'
                ? 'In Session'
                : 'Offline',
            updatedAt: Math.max(Number(p.updatedAt || 0), now),
          };
        });
      }
      saveState();
      broadcastSSE({ type: 'PROVIDER_STATUSES_UPDATED', providerStatuses });
    }
    res.json({ ok: true });
  });

  // Live Profile CRUD endpoints
  app.get('/api/profiles', (_req, res) => {
    res.json({
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds || [],
    });
  });

  app.post('/api/profiles/bulk', requireAdminAuth, (req, res) => {
    const { profiles } = req.body || {};
    if (!Array.isArray(profiles)) {
      res.status(400).json({ error: 'profiles array is required' });
      return;
    }
    const deletedTs = state.deletedProfileTimestamps || {};
    const byId = new Map<string, Record<string, unknown>>();
    for (const existing of state.profiles) {
      const id = String(existing?.id || '');
      if (id) byId.set(id, existing);
    }
    for (const incoming of profiles as Array<Record<string, unknown>>) {
      const id = String(incoming?.id || '');
      if (!id) continue;
      const incUpdated = Number(incoming.updatedAt || 0);
      if (deletedTs[id] && deletedTs[id] >= incUpdated) continue;
      const prev = byId.get(id);
      if (!prev || incUpdated > Number(prev.updatedAt || 0)) {
        byId.set(id, incoming);
      }
    }
    state.profiles = Array.from(byId.values());
    saveState();
    broadcastSSE({
      type: 'PROFILES_UPDATED',
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds || [],
    });
    res.json({ ok: true, profiles: state.profiles });
  });

  app.post('/api/profiles', requireAdminAuth, (req, res) => {
    const { profile } = req.body || {};
    if (!profile || !profile.id) {
      res.status(400).json({ error: 'profile with id is required' });
      return;
    }
    const pid = String(profile.id);
    const prevIdx = state.profiles.findIndex((p) => p.id === pid);
    const prevUpdated = prevIdx >= 0 ? Number(state.profiles[prevIdx].updatedAt || 0) : 0;
    const updatedAt = Math.max(Date.now(), Number(profile.updatedAt || 0), prevUpdated + 1);
    const updatedProfile = { ...profile, id: pid, updatedAt };
    if (prevIdx >= 0) {
      state.profiles[prevIdx] = updatedProfile;
    } else {
      state.profiles.unshift(updatedProfile);
    }
    if (state.deletedProfileTimestamps?.[pid]) {
      delete state.deletedProfileTimestamps[pid];
    }
    if (Array.isArray(state.deletedProfileIds)) {
      state.deletedProfileIds = state.deletedProfileIds.filter((d) => d !== pid);
    }
    if (profile.availabilityStatus) {
      state.providerStatuses[pid] = String(profile.availabilityStatus);
    }
    saveState();
    broadcastSSE({
      type: 'PROFILES_UPDATED',
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds || [],
    });
    res.json({ ok: true, profile: updatedProfile });
  });

  app.put('/api/profiles/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const { profile } = req.body || {};
    if (!profile) {
      res.status(400).json({ error: 'profile is required' });
      return;
    }
    const prevIdx = state.profiles.findIndex((p) => p.id === id);
    const prevUpdated = prevIdx >= 0 ? Number(state.profiles[prevIdx].updatedAt || 0) : 0;
    const updatedAt = Math.max(Date.now(), Number(profile.updatedAt || 0), prevUpdated + 1);
    const updatedProfile = { ...profile, id, updatedAt };
    if (prevIdx >= 0) {
      state.profiles[prevIdx] = updatedProfile;
    } else {
      state.profiles.unshift(updatedProfile);
    }
    if (state.deletedProfileTimestamps?.[id]) {
      delete state.deletedProfileTimestamps[id];
    }
    if (Array.isArray(state.deletedProfileIds)) {
      state.deletedProfileIds = state.deletedProfileIds.filter((d) => d !== id);
    }
    if (profile.availabilityStatus) {
      state.providerStatuses[id] = String(profile.availabilityStatus);
    }
    saveState();
    broadcastSSE({
      type: 'PROFILES_UPDATED',
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds || [],
    });
    res.json({ ok: true, profile: updatedProfile });
  });

  app.delete('/api/profiles/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    state.profiles = state.profiles.filter((p) => p.id !== id);
    delete state.providerStatuses[id];
    state.deletedProfileTimestamps = state.deletedProfileTimestamps || {};
    state.deletedProfileTimestamps[id] = Date.now();
    state.deletedProfileIds = Array.from(new Set([...(state.deletedProfileIds || []), id]));
    saveState();
    broadcastSSE({
      type: 'PROFILES_UPDATED',
      profiles: state.profiles,
      deletedProfileIds: state.deletedProfileIds,
    });
    res.json({ ok: true });
  });

  // Profile Reviews Endpoints
  app.get('/api/profiles/:id/reviews', (req, res) => {
    const pid = sanitizeIdPart(req.params.id, 'profile');
    const reviews = state.profileReviews?.[pid] || [];
    res.json({ reviews });
  });

  app.post('/api/profiles/:id/reviews', (req, res) => {
    const pid = sanitizeIdPart(req.params.id, 'profile');
    const body = (req.body || {}) as Partial<StoredReview> & { review?: Partial<StoredReview> };
    const raw = body.review && typeof body.review === 'object' ? body.review : body;
    const comment = String(raw.comment || '').trim().slice(0, 800);
    if (comment.length < 2) {
      res.status(400).json({ error: 'Review comment is required.' });
      return;
    }

    const now = Date.now();
    const authorName = String(raw.authorName || 'Verified Visitor').trim().slice(0, 80) || 'Verified Visitor';
    const rating = Math.max(1, Math.min(5, Math.round(Number(raw.rating) || 5)));
    const reviewId = sanitizeIdPart(
      raw.id || `rev_${now}_${Math.random().toString(36).slice(2, 6)}`,
      `rev_${now}`
    );
    const dateFormatted =
      String(raw.dateFormatted || '').trim().slice(0, 64) ||
      new Date(now).toLocaleDateString([], { month: 'short', day: 'numeric' });

    const newReview: StoredReview = {
      id: reviewId,
      profileId: pid,
      authorName,
      rating,
      comment,
      dateFormatted,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
      isVerified: Boolean(raw.isVerified),
      tag: raw.tag ? String(raw.tag).trim().slice(0, 48) : undefined,
    };

    if (!state.profileReviews) state.profileReviews = {};
    const existingList = Array.isArray(state.profileReviews[pid]) ? state.profileReviews[pid] : [];
    const deduped = [newReview, ...existingList.filter((r) => r.id !== newReview.id)].slice(0, 50);
    state.profileReviews[pid] = deduped;

    // Also keep any persisted profile copy updated
    const pIdx = state.profiles.findIndex((p) => String(p.id || '') === pid);
    if (pIdx >= 0) {
      const target = state.profiles[pIdx] as Record<string, unknown>;
      const prevRevs = Array.isArray(target.reviews) ? (target.reviews as StoredReview[]) : [];
      const mergedRevs = [newReview, ...prevRevs.filter((r) => r.id !== newReview.id)].slice(0, 50);
      state.profiles[pIdx] = {
        ...target,
        reviews: mergedRevs,
        updatedAt: now,
      };
    }

    saveState();
    broadcastSSE({
      type: 'NEW_REVIEW',
      profileId: pid,
      review: newReview,
    });
    res.json({ ok: true, review: newReview });
  });

  // Telegram Bridge Admin Endpoints
  app.get('/api/admin/telegram/status', requireAdminAuth, (_req, res) => {
    res.json(getTelegramPublicStatus());
  });

  app.post('/api/admin/telegram/config', requireAdminAuth, async (req, res) => {
    const {
      botToken,
      clearToken,
      adminChatId,
      enabled,
      forwardMessages,
      forwardSignIns,
      forwardReports,
      quickPresets,
      autoWelcomeEnabled,
      autoWelcomeMessage,
    } = req.body || {};

    let nextToken = telegramConfig.botToken;
    if (clearToken) {
      nextToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      telegramConfig.botUsername = '';
    } else if (typeof botToken === 'string' && botToken.trim()) {
      nextToken = botToken.trim();
    }

    if (nextToken && nextToken !== telegramConfig.botToken) {
      try {
        const meRes = await callTelegramApi<{ username?: string }>(nextToken, 'getMe');
        if (!meRes.ok) {
          res.status(400).json({
            error: meRes.description || 'Invalid Telegram Bot Token. Please check @BotFather token.',
          });
          return;
        }
        telegramConfig.botUsername = meRes.result?.username || '';
        telegramLastError = null;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to verify bot token with Telegram.',
        });
        return;
      }
    }

    telegramConfig.botToken = nextToken;
    if (typeof adminChatId === 'string') {
      telegramConfig.adminChatId = adminChatId.trim();
    }
    if (typeof enabled === 'boolean') {
      telegramConfig.enabled = enabled;
    }
    if (typeof forwardMessages === 'boolean') {
      telegramConfig.forwardMessages = forwardMessages;
    }
    if (typeof forwardSignIns === 'boolean') {
      telegramConfig.forwardSignIns = forwardSignIns;
    }
    if (typeof forwardReports === 'boolean') {
      telegramConfig.forwardReports = forwardReports;
    }
    if (Array.isArray(quickPresets)) {
      telegramConfig.quickPresets = normalizeQuickPresets(quickPresets);
    }
    if (typeof autoWelcomeEnabled === 'boolean') {
      telegramConfig.autoWelcomeEnabled = autoWelcomeEnabled;
    }
    if (typeof autoWelcomeMessage === 'string') {
      telegramConfig.autoWelcomeMessage = autoWelcomeMessage.trim().slice(0, 3800) || DEFAULT_AUTO_WELCOME_MESSAGE;
    }
    telegramConfig.autoWelcomeMovedToShortcutV1 = true;

    saveTelegramConfig();
    void syncSharedTelegramSettingsToFirestoreRest(telegramConfig);
    if (telegramConfig.botToken) {
      void registerTelegramBotCommands(telegramConfig.botToken);
      if (Array.isArray(quickPresets) && telegramConfig.enabled && telegramConfig.adminChatId) {
        void sendTelegramText(
          telegramConfig.adminChatId,
          `⌨️ <b>Quick-Reply Buttons Updated</b> (${telegramConfig.quickPresets?.length || 0} presets synced)`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        );
      }
    }
    void startTelegramPollingLoop();
    res.json({ ok: true, status: getTelegramPublicStatus() });
  });

  app.post('/api/admin/telegram/detect', requireAdminAuth, async (_req, res) => {
    if (!telegramConfig.botToken) {
      res.status(400).json({ error: 'Save a Telegram Bot Token first.' });
      return;
    }
    if (!telegramPollActive) {
      void startTelegramPollingLoop();
    }
    try {
      // Also query recent updates immediately if polling isn't mid-long-poll
      const meRes = await callTelegramApi<{ username?: string }>(telegramConfig.botToken, 'getMe');
      if (meRes.ok && meRes.result?.username) {
        telegramConfig.botUsername = meRes.result.username;
      }
    } catch {
      // Ignore
    }
    res.json({ ok: true, status: getTelegramPublicStatus() });
  });

  app.post('/api/admin/telegram/test', requireAdminAuth, async (_req, res) => {
    if (!telegramConfig.botToken || !telegramConfig.adminChatId) {
      res.status(400).json({ error: 'Bot Token and Admin Chat ID are required.' });
      return;
    }
    const sampleProfileId = String(state.profiles[0]?.id || 'manny');
    const sampleProvider = getProviderName(sampleProfileId);
    const sampleCandidates = getProviderImageCandidates(sampleProfileId);
    const testCaption = [
      `✅ <b>Telegram Bridge Connected!</b>`,
      `🤖 Bot: @${escapeHtml(telegramConfig.botUsername || 'dispatch_bot')}`,
      `🎭 Sample Provider: <b>${escapeHtml(sampleProvider)}</b>`,
      '',
      `Incoming visitor messages include 1-tap quick-reply buttons below. You can also swipe/reply anytime.`,
    ].join('\n');

    const sent =
      (sampleCandidates.length > 0
        ? await sendTelegramPhotoFromCandidates(
            telegramConfig.adminChatId,
            sampleCandidates,
            testCaption,
            { replyMarkup: buildAlertInlineKeyboard() }
          )
        : null) ||
      (await sendTelegramText(telegramConfig.adminChatId, testCaption, {
        replyMarkup: buildAlertInlineKeyboard(),
      }));

    if (!sent) {
      res.status(400).json({ error: telegramLastError || 'Failed to send test message.' });
      return;
    }
    res.json({ ok: true, status: getTelegramPublicStatus() });
  });

  app.post('/api/admin/telegram/test-translation', requireAdminAuth, async (req, res) => {
    const sampleText =
      typeof req.body?.sampleText === 'string' && req.body.sampleText.trim()
        ? req.body.sampleText.trim().slice(0, 500)
        : 'Hola, ¿estás disponible esta noche cerca del centro?';
    const replyEnglish =
      typeof req.body?.replyEnglish === 'string' && req.body.replyEnglish.trim()
        ? req.body.replyEnglish.trim().slice(0, 500)
        : 'Yes handsome! I am available tonight. What time would you like to meet?';

    const inbound = await detectAndTranslateToEnglish(sampleText);
    const targetLang = inbound.isEnglish ? 'es' : inbound.languageCode;
    const targetName = getLanguageDisplayName(
      targetLang,
      inbound.isEnglish ? undefined : inbound.languageName
    );
    const outbound = await translateFromEnglishToLanguage(replyEnglish, targetLang, targetName);

    let telegramDelivered = false;
    if (telegramConfig.botToken && telegramConfig.adminChatId) {
      const testHtml = [
        `🌐 <b>Translation Bridge Test</b>`,
        `🗣️ <b>Inbound (${escapeHtml(targetName)}):</b> ${escapeHtml(sampleText)}`,
        `🇬🇧 <b>Translated to English:</b> ${escapeHtml(inbound.englishText)}`,
        '',
        `↩️ <b>Admin Reply (EN):</b> ${escapeHtml(replyEnglish)}`,
        `💬 <b>Delivered in ${escapeHtml(targetName)}:</b> ${escapeHtml(outbound.text)}`,
      ].join('\n');
      const sent = await sendTelegramText(telegramConfig.adminChatId, testHtml);
      telegramDelivered = Boolean(sent?.message_id);
    }

    res.json({
      ok: true,
      geminiTranslationReady: hasGeminiTranslationConfigured(),
      inbound,
      outbound,
      telegramDelivered,
      status: getTelegramPublicStatus(),
    });
  });

  app.post('/api/translate/batch', async (req, res) => {
    const { targetLang, targetLangName, strings } = req.body || {};
    const code = normalizeLangCode(targetLang);
    if (!code || code === 'en' || !strings || typeof strings !== 'object') {
      res.json({ ok: true, targetLang: code || 'en', translations: strings || {} });
      return;
    }
    const translations = await translateUiStringsBatch(
      strings as Record<string, string>,
      code,
      typeof targetLangName === 'string' ? targetLangName : undefined
    );
    res.json({ ok: true, targetLang: code, translations });
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    const expectedSecret = getTelegramWebhookSecret();
    if (expectedSecret) {
      const receivedSecret = (req.header('x-telegram-bot-api-secret-token') || '').trim();
      const a = Buffer.from(receivedSecret, 'utf-8');
      const b = Buffer.from(expectedSecret, 'utf-8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Unauthorized webhook token' });
        return;
      }
    }
    try {
      await processTelegramUpdate((req.body || {}) as TelegramUpdate);
    } catch (err) {
      telegramLastError = err instanceof Error ? err.message : 'Telegram webhook error';
    }
    res.json({ ok: true });
  });

  app.post('/api/upgrade-request', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const visitorId = String(body.visitorId || 'visitor').trim().slice(0, 80) || 'visitor';
    const visitorLabel = String(body.visitorLabel || 'Visitor').trim().slice(0, 80) || 'Visitor';
    const tier = String(body.tier || 'Grindr UNLIMITED').trim().slice(0, 60) || 'Grindr UNLIMITED';
    const plan = String(body.plan || '1 Month (Monthly)').trim().slice(0, 60) || '1 Month (Monthly)';
    const amount = String(body.amount || '$19.99').trim().slice(0, 24) || '$19.99';

    if (telegramConfig.enabled && telegramConfig.botToken && telegramConfig.adminChatId) {
      const html = [
        `⭐ <b>Membership Upgrade Request</b>`,
        `👤 <b>Visitor:</b> ${escapeHtml(visitorLabel)} (<code>${escapeHtml(visitorId)}</code>)`,
        `🏷️ <b>Tier:</b> ${escapeHtml(tier)}`,
        `📅 <b>Plan:</b> ${escapeHtml(plan)}`,
        `💵 <b>Amount:</b> ${escapeHtml(amount)}`,
      ].join('\n');
      void sendTelegramText(telegramConfig.adminChatId, html);
    }

    res.json({ ok: true });
  });

  // Fast cached binary proxy for Telegram photos/videos/voice so images load instantly without base64 bloat
  app.get('/api/media/telegram/:fileId', async (req, res) => {
    const rawFileId = String(req.params.fileId || '');
    if (!/^[a-zA-Z0-9_\-]{6,200}$/.test(rawFileId)) {
      res.status(400).send('Invalid media ID');
      return;
    }
    if (!telegramConfig.botToken) {
      res.status(503).send('Telegram bot not configured');
      return;
    }
    const allowedMimes = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'audio/ogg',
      'audio/mpeg',
      'audio/mp4',
      'audio/wav',
      'audio/webm',
    ]);
    const requestedMime = typeof req.query.mime === 'string' ? req.query.mime : 'image/jpeg';
    const fallbackMime = allowedMimes.has(requestedMime) ? requestedMime : 'image/jpeg';

    const cached = await fetchAndCacheTelegramFile(telegramConfig.botToken, rawFileId, fallbackMime);
    if (!cached) {
      res.status(404).send('Media unavailable');
      return;
    }

    let outBuf = cached.buf;
    let outMime = cached.contentType;

    // Transcode Telegram OGG voice notes to MP3 when requested (e.g., Safari/iOS browsers)
    if (req.query.format === 'mp3' && outMime.startsWith('audio/') && outMime !== 'audio/mpeg') {
      const mp3Key = `mp3_${getSafeMediaCacheKey(rawFileId)}`;
      const mp3Hit = telegramMediaCache.get(mp3Key);
      if (mp3Hit) {
        outBuf = mp3Hit.buf;
        outMime = 'audio/mpeg';
      } else {
        ensureDataDir();
        const tmpIn = path.join(MEDIA_CACHE_DIR, `${mp3Key}.in`);
        const tmpOut = path.join(MEDIA_CACHE_DIR, `${mp3Key}.mp3`);
        try {
          fs.writeFileSync(tmpIn, cached.buf);
          await execFileAsync('ffmpeg', ['-y', '-i', tmpIn, '-f', 'mp3', '-ab', '64k', '-ac', '1', tmpOut]);
          const mp3Buf = fs.readFileSync(tmpOut);
          if (mp3Buf.length > 64) {
            setRamMediaCache(mp3Key, { buf: mp3Buf, contentType: 'audio/mpeg' });
            outBuf = mp3Buf;
            outMime = 'audio/mpeg';
          }
        } catch {
          // Serve original buffer on transcode failure
        } finally {
          try {
            if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
          } catch {
            // ignore
          }
          try {
            if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
          } catch {
            // ignore
          }
        }
      }
    }

    res.setHeader('Content-Type', outMime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const total = outBuf.length;
      const parts = rangeHeader.replace(/^bytes=/, '').split('-');
      const start = parts[0] ? Number.parseInt(parts[0], 10) : 0;
      const end = parts[1] ? Math.min(total - 1, Number.parseInt(parts[1], 10)) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
        const chunk = outBuf.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', chunk.length);
        res.send(chunk);
        return;
      }
    }

    res.setHeader('Content-Length', outBuf.length);
    res.send(outBuf);
  });

  if (process.env.NODE_ENV !== 'production') {
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path !== '/@vite/client' && req.path !== '/bundledDevClient.mjs') {
        next();
        return;
      }
      const chunks: Buffer[] = [];
      const origEnd = res.end.bind(res);
      res.write = ((chunk: unknown) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        return true;
      }) as typeof res.write;
      res.end = ((chunk?: unknown, ...rest: unknown[]) => {
        if (chunk && typeof chunk !== 'function') {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        if (res.statusCode === 204 || res.statusCode === 304 || chunks.length === 0) {
          return (origEnd as (...args: unknown[]) => unknown)(chunk, ...rest) as ReturnType<typeof res.end>;
        }
        const body = Buffer.concat(chunks)
          .toString('utf8')
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled */'
          );
        res.removeHeader('Content-Length');
        res.removeHeader('ETag');
        return origEnd(body);
      }) as typeof res.end;
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith(`${path.sep}index.html`)) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (/^\/admin(\/|$)/i.test(req.path)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtmlPath);
        return;
      }
      const pid = typeof req.query.profile === 'string' ? req.query.profile.trim() : '';
      if (!pid || !fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
        return;
      }
      const matched = state.profiles.find((p) => p && p.id === pid && !p.isHidden);
      if (!matched) {
        res.sendFile(indexHtmlPath);
        return;
      }
      try {
        const safeName = escapeHtml(String(matched.name || 'Profile'));
        const safeAge = typeof matched.age === 'number' ? `, ${matched.age}` : '';
        const safeTitle = `${safeName}${safeAge} · Verified on Grindr.site`;
        const safeDesc = escapeHtml(
          String(
            matched.headline ||
              matched.bio ||
              'Connect directly on www.grindr.site with live radar and instant private chat.'
          ).slice(0, 160)
        );
        const rawImg = String(matched.image || '');
        const safeImage = /^https?:\/\//i.test(rawImg)
          ? escapeHtml(rawImg)
          : rawImg.startsWith('/')
          ? `https://www.grindr.site${escapeHtml(rawImg)}`
          : 'https://www.grindr.site/og-image.jpg';
        const safeUrl = `https://www.grindr.site/?profile=${encodeURIComponent(pid)}`;

        let html = fs.readFileSync(indexHtmlPath, 'utf-8');
        html = html
          .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
          .replace(
            /(<meta\s+name="description"\s+content=")[^"]*(")/i,
            `$1${safeDesc}$2`
          )
          .replace(
            /(<meta\s+property="og:url"\s+content=")[^"]*(")/i,
            `$1${safeUrl}$2`
          )
          .replace(
            /(<meta\s+property="og:title"\s+content=")[^"]*(")/i,
            `$1${safeTitle}$2`
          )
          .replace(
            /(<meta\s+property="og:description"\s+content=")[^"]*(")/i,
            `$1${safeDesc}$2`
          )
          .replace(
            /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i,
            `$1${safeTitle}$2`
          )
          .replace(
            /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i,
            `$1${safeDesc}$2`
          )
          .replace(
            /(<meta\s+property="og:image"\s+content=")[^"]*(")/i,
            `$1${safeImage}$2`
          )
          .replace(
            /(<meta\s+property="og:image:secure_url"\s+content=")[^"]*(")/i,
            `$1${safeImage}$2`
          )
          .replace(
            /(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i,
            `$1${safeImage}$2`
          );
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
      } catch {
        res.sendFile(indexHtmlPath);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    if (telegramAutoWelcomeMigrated) {
      void syncSharedTelegramSettingsToFirestoreRest(telegramConfig);
    }
    if (telegramConfig.botToken) {
      void startTelegramPollingLoop();
    }

    // Lightweight periodic sync & live relay health check from external webhook origin
    setInterval(() => {
      if (!activeExternalWebhookUrl) return;
      if (telegramConfig.botToken) {
        void syncExternalWebhookAdminStateThrottled();
      }
      if (sseClients.size === 0) return;
      const cutoff = Date.now() - 5 * 60 * 1000;
      const activeIds: string[] = [];
      for (const [vid, ts] of recentActiveVisitorIds.entries()) {
        if (ts < cutoff) {
          recentActiveVisitorIds.delete(vid);
        } else {
          activeIds.push(vid);
        }
      }
      for (const vid of activeIds.slice(0, 6)) {
        void syncExternalWebhookStateForVisitorThrottled(vid);
      }
    }, 3500);

    // Self-ping keep-alive heartbeat every 8 minutes to prevent free tier sleep
    setInterval(() => {
      const targetUrl = process.env.RENDER_EXTERNAL_URL || process.env.APP_URL || `http://127.0.0.1:${PORT}/api/health`;
      fetch(targetUrl).catch(() => {
        // silent catch
      });
    }, 8 * 60 * 1000);
  });
}

startServer();
