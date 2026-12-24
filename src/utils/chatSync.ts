/**
 * Real-Time Cross-Device & Cross-Tab Live Chat Synchronization
 * Combines Server-Sent Events (/api/chat/events) with BroadcastChannel + localStorage
 * and strict per-visitor session isolation.
 */

import {
  ChatMessage,
  TapType,
  SignInRecord,
  Conversation,
  ProfileReport,
  Profile,
  ProfileReview,
  LeadBookingStage,
} from '../types';
import { ResponseMetricsPayload } from './responseMetrics';

export interface VisitorSession {
  visitorId: string;
  visitorLabel: string;
}

const VISITOR_ID_KEY = 'grindr_visitor_session_id';
const VISITOR_LABEL_KEY = 'grindr_visitor_session_label';

export function getOrCreateVisitorSession(): VisitorSession {
  if (typeof window === 'undefined') {
    return { visitorId: 'vis_server', visitorLabel: 'Visitor #0000' };
  }
  try {
    let visitorId = localStorage.getItem(VISITOR_ID_KEY) || '';
    if (!visitorId || !/^[a-zA-Z0-9_\-]+$/.test(visitorId)) {
      const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
      const tsPart = Date.now().toString(36).slice(-4).toUpperCase();
      visitorId = `vis_${tsPart}${rand}`;
      localStorage.setItem(VISITOR_ID_KEY, visitorId);
    }
    let visitorLabel = localStorage.getItem(VISITOR_LABEL_KEY) || '';
    if (!visitorLabel) {
      visitorLabel = `Visitor #${visitorId.slice(-4).toUpperCase()}`;
      localStorage.setItem(VISITOR_LABEL_KEY, visitorLabel);
    }
    return { visitorId, visitorLabel };
  } catch {
    const fallbackId = `vis_${Date.now().toString(36).toUpperCase()}`;
    return {
      visitorId: fallbackId,
      visitorLabel: `Visitor #${fallbackId.slice(-4).toUpperCase()}`,
    };
  }
}

export function updateVisitorSessionLabel(name: string): VisitorSession {
  const session = getOrCreateVisitorSession();
  const cleanName = name.trim();
  if (!cleanName) return session;
  const tag = session.visitorId.slice(-4).toUpperCase();
  const updatedLabel = `${cleanName} · #${tag}`;
  try {
    localStorage.setItem(VISITOR_LABEL_KEY, updatedLabel);
  } catch {
    // Ignore storage error
  }
  return { ...session, visitorLabel: updatedLabel };
}

export function buildConversationId(visitorId: string, profileId: string): string {
  const cleanVisitor = (visitorId || 'visitor_default').replace(/[^a-zA-Z0-9_\-]/g, '_');
  const cleanProfile = (profileId || 'profile').replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `${cleanVisitor}__${cleanProfile}`;
}

export function parseConversationId(conversationId: string): {
  visitorId: string;
  profileId: string;
} {
  const sepIndex = conversationId.indexOf('__');
  if (sepIndex === -1) {
    return { visitorId: 'visitor_default', profileId: conversationId };
  }
  return {
    visitorId: conversationId.slice(0, sepIndex),
    profileId: conversationId.slice(sepIndex + 2),
  };
}

export interface ChatSyncEvent {
  type:
    | 'NEW_MESSAGE'
    | 'MESSAGE_UPDATED'
    | 'MESSAGE_DELETED'
    | 'SEND_TAP'
    | 'TYPING'
    | 'MEDIA_EXPIRED'
    | 'MESSAGES_READ'
    | 'SIGN_IN'
    | 'PROFILES_UPDATED'
    | 'PROVIDER_STATUSES_UPDATED'
    | 'REPORT_CREATED'
    | 'NEW_REVIEW'
    | 'CONNECTED'
    | 'SSE_RECONNECTED';
  conversationId?: string;
  visitorId?: string;
  visitorLabel?: string;
  visitorLanguage?: string;
  visitorLanguageName?: string;
  profileId?: string;
  providerName?: string;
  providerImage?: string;
  senderRole?: 'visitor' | 'escort';
  fromTelegram?: boolean;
  message?: ChatMessage;
  tapType?: TapType;
  isTyping?: boolean;
  messageId?: string;
  readAt?: string;
  signInRecord?: SignInRecord;
  profiles?: Profile[];
  deletedProfileIds?: string[];
  providerStatuses?: Record<string, string>;
  report?: ProfileReport;
  review?: ProfileReview;
  timestamp: number;
}

export interface DetectedTelegramChat {
  chatId: string;
  title: string;
  username?: string;
  lastSeenAt: number;
}

export interface TelegramQuickPreset {
  id: string;
  label: string;
  message: string;
  includePhoto?: boolean;
  isExpiring?: boolean;
}

export interface TelegramBridgeStatus {
  enabled: boolean;
  hasBotToken: boolean;
  botTokenMasked: string;
  botUsername: string;
  adminChatId: string;
  forwardMessages: boolean;
  forwardSignIns: boolean;
  forwardReports: boolean;
  connected: boolean;
  polling: boolean;
  lastError: string | null;
  lastPollAt: number | null;
  envConfigured: boolean;
  detectedChats: DetectedTelegramChat[];
  quickPresets?: TelegramQuickPreset[];
  autoWelcomeEnabled?: boolean;
  autoWelcomeMessage?: string;
  storageBackend?: string;
  sharedStorageConfigured?: boolean;
  requiresServerEnvToken?: boolean;
  forwardingBlockedReason?: string;
  remoteRelayActive?: boolean;
  webhookUrl?: string;
  geminiTranslationReady?: boolean;
}

export interface ServerChatState {
  conversations: Record<string, Conversation>;
  signInRecords: SignInRecord[];
  reports: ProfileReport[];
  providerStatuses: Record<string, string>;
  profiles?: Profile[];
  deletedProfileIds?: string[];
  profileReviews?: Record<string, ProfileReview[]>;
  responseMetrics?: ResponseMetricsPayload;
}

const CHANNEL_NAME = 'grindr_private_chat_sync_v1';
let channel: BroadcastChannel | null = null;

let adminAuthToken = '';
let firebaseAdminIdToken = '';
const adminAuthListeners = new Set<(authenticated: boolean) => void>();

export function getAdminAuthToken(): string {
  return adminAuthToken;
}

export function setFirebaseAdminIdToken(token: string) {
  firebaseAdminIdToken = token.trim();
}

export function setAdminAuthToken(token: string) {
  adminAuthToken = token.trim();
  const isAuth = Boolean(adminAuthToken);
  adminAuthListeners.forEach((cb) => {
    try {
      cb(isAuth);
    } catch {
      // Ignore
    }
  });
}

export function subscribeAdminAuthChange(callback: (authenticated: boolean) => void): () => void {
  adminAuthListeners.add(callback);
  return () => {
    adminAuthListeners.delete(callback);
  };
}

export function getAdminHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminAuthToken) {
    headers['Authorization'] = `Bearer ${adminAuthToken}`;
  }
  if (firebaseAdminIdToken) {
    headers['X-Firebase-Id-Token'] = firebaseAdminIdToken;
  }
  return headers;
}

try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  // Ignore BroadcastChannel unavailability
}

async function safeParseJson<T = Record<string, unknown>>(
  res: Response
): Promise<{ data: T | null; rawText: string }> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { data: null, rawText: '' };
  }
  try {
    return { data: JSON.parse(trimmed) as T, rawText };
  } catch {
    return { data: null, rawText };
  }
}

async function postJSON(url: string, body: unknown, method: 'POST' | 'PUT' | 'DELETE' = 'POST') {
  const serialized = method === 'DELETE' ? undefined : JSON.stringify(body);
  const sendOnce = (allowKeepalive: boolean) =>
    fetch(url, {
      method,
      headers: getAdminHeaders(),
      body: serialized,
      ...(allowKeepalive && serialized && serialized.length < 60_000 ? { keepalive: true } : {}),
    });

  try {
    const res = await sendOnce(true);
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
    }
    if (!res.ok && res.status >= 500 && method === 'POST') {
      await new Promise((r) => setTimeout(r, 250));
      await sendOnce(false);
    }
  } catch {
    if (method === 'POST') {
      try {
        await new Promise((r) => setTimeout(r, 250));
        await sendOnce(false);
      } catch {
        // Fallback to local sync if network temporarily unavailable
      }
    }
  }
}

export async function fetchAdminAuthStatus(): Promise<{
  configured: boolean;
  authenticated: boolean;
} | null> {
  try {
    const res = await fetch('/api/admin/auth/status', {
      cache: 'no-store',
      headers: getAdminHeaders(),
    });
    if (!res.ok) return null;
    const { data } = await safeParseJson<{ configured: boolean; authenticated: boolean }>(res);
    return data;
  } catch {
    return null;
  }
}

export async function setupAdminPasscode(
  passcode: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const { data } = await safeParseJson<{ ok?: boolean; token?: string; error?: string }>(res);
    if (!res.ok || !data?.token) {
      return { ok: false, error: data?.error || `Setup failed (HTTP ${res.status})` };
    }
    setAdminAuthToken(data.token);
    return { ok: true, token: data.token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function loginAdminPasscode(
  passcode: string
): Promise<{ ok: boolean; token?: string; needsSetup?: boolean; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const { data } = await safeParseJson<{
      ok?: boolean;
      token?: string;
      needsSetup?: boolean;
      error?: string;
    }>(res);
    if (!res.ok || !data?.token) {
      return {
        ok: false,
        needsSetup: Boolean(data?.needsSetup),
        error: data?.error || 'Invalid Administrator Passcode. Access denied.',
      };
    }
    setAdminAuthToken(data.token);
    return { ok: true, token: data.token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function loginAdminWithGoogle(
  idToken: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    setFirebaseAdminIdToken(idToken);
    const res = await fetch('/api/admin/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const { data } = await safeParseJson<{ ok?: boolean; token?: string; error?: string }>(res);
    if (!res.ok || !data?.token) {
      setFirebaseAdminIdToken('');
      return {
        ok: false,
        error: data?.error || 'Google account is not authorized for Admin access.',
      };
    }
    setAdminAuthToken(data.token);
    return { ok: true, token: data.token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function changeAdminPasscode(
  currentPasscode: string,
  newPasscode: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth/change-passcode', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ currentPasscode, newPasscode }),
    });
    if (res.status === 401 && adminAuthToken) {
      const { data } = await safeParseJson<{ error?: string }>(res);
      return { ok: false, error: data?.error || 'Current passcode is incorrect.' };
    }
    const { data } = await safeParseJson<{ ok?: boolean; token?: string; error?: string }>(res);
    if (!res.ok || !data?.token) {
      return { ok: false, error: data?.error || `Update failed (HTTP ${res.status})` };
    }
    setAdminAuthToken(data.token);
    return { ok: true, token: data.token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function logoutAdminPasscode(): Promise<void> {
  try {
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
      headers: getAdminHeaders(),
    });
  } catch {
    // Ignore
  } finally {
    setAdminAuthToken('');
    setFirebaseAdminIdToken('');
  }
}

export async function fetchServerChatState(options?: {
  visitorId?: string;
  admin?: boolean;
  realtime?: boolean;
}): Promise<ServerChatState | null> {
  try {
    if (options?.admin && !adminAuthToken && !firebaseAdminIdToken) {
      return null;
    }
    const params = new URLSearchParams();
    if (options?.admin) {
      params.set('admin', 'true');
    } else if (options?.visitorId) {
      params.set('visitorId', options.visitorId);
    }
    if (options?.realtime) {
      params.set('realtime', '1');
    }
    params.set('_t', String(Date.now()));
    const qs = params.toString();
    const res = await fetch(`/api/chat/state?${qs}`, {
      cache: 'no-store',
      headers: options?.admin ? getAdminHeaders() : undefined,
    });
    if (res.status === 401 && options?.admin && adminAuthToken) {
      setAdminAuthToken('');
      return null;
    }
    if (!res.ok) return null;
    const { data } = await safeParseJson<ServerChatState>(res);
    return data;
  } catch {
    return null;
  }
}

export async function seedServerProfilesIfEmpty(profiles: Profile[]): Promise<void> {
  await postJSON('/api/profiles/bulk', { profiles });
}

export async function saveProfileToServer(profile: Profile): Promise<void> {
  await postJSON(`/api/profiles/${encodeURIComponent(profile.id)}`, { profile }, 'PUT');
}

export async function deleteProfileFromServer(profileId: string): Promise<void> {
  await postJSON(`/api/profiles/${encodeURIComponent(profileId)}`, {}, 'DELETE');
}

export async function submitProfileReviewToServer(
  profileId: string,
  review: ProfileReview
): Promise<void> {
  await postJSON(`/api/profiles/${encodeURIComponent(profileId)}/reviews`, { review });
}

export async function syncConversationMetaToServer(meta: {
  conversationId: string;
  visitorId: string;
  visitorLabel?: string;
  profileId: string;
  leadStage?: LeadBookingStage;
  adminNotes?: string;
}): Promise<void> {
  await postJSON('/api/admin/conversation-meta', meta);
}

export async function deleteServerSignInRecord(id: string): Promise<void> {
  await postJSON(`/api/admin/signin/${encodeURIComponent(id)}`, {}, 'DELETE');
}

export async function clearServerSignInRecords(): Promise<void> {
  await postJSON('/api/admin/signin', {}, 'DELETE');
}

export async function syncReportToServer(report: ProfileReport): Promise<void> {
  await postJSON('/api/reports', { report });
}

export async function resolveServerReport(reportId: string): Promise<void> {
  await postJSON(`/api/reports/${encodeURIComponent(reportId)}/resolve`, {});
}

export async function syncProviderStatusesToServer(
  providerStatuses: Record<string, string>
): Promise<void> {
  await postJSON('/api/provider-statuses', { providerStatuses });
}

export async function fetchTelegramBridgeStatus(): Promise<TelegramBridgeStatus | null> {
  try {
    const res = await fetch('/api/admin/telegram/status', {
      cache: 'no-store',
      headers: getAdminHeaders(),
    });
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
      return null;
    }
    if (!res.ok) return null;
    const { data } = await safeParseJson<TelegramBridgeStatus>(res);
    return data;
  } catch {
    return null;
  }
}

export async function saveTelegramBridgeConfig(payload: {
  botToken?: string;
  clearToken?: boolean;
  adminChatId?: string;
  enabled?: boolean;
  forwardMessages?: boolean;
  forwardSignIns?: boolean;
  forwardReports?: boolean;
  quickPresets?: TelegramQuickPreset[];
  autoWelcomeEnabled?: boolean;
  autoWelcomeMessage?: string;
}): Promise<{ ok: boolean; status?: TelegramBridgeStatus; error?: string }> {
  try {
    const res = await fetch('/api/admin/telegram/config', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(payload),
    });
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
    }
    const { data } = await safeParseJson<{ status?: TelegramBridgeStatus; error?: string }>(res);
    if (!res.ok || !data) {
      return {
        ok: false,
        error:
          data?.error ||
          `Server API unavailable (HTTP ${res.status}). Push latest code with /api backend routes and redeploy.`,
      };
    }
    return { ok: true, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function detectTelegramBridgeChats(): Promise<{
  ok: boolean;
  status?: TelegramBridgeStatus;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/telegram/detect', {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
    }
    const { data } = await safeParseJson<{ status?: TelegramBridgeStatus; error?: string }>(res);
    if (!res.ok || !data) {
      return {
        ok: false,
        error:
          data?.error ||
          `Server API unavailable (HTTP ${res.status}). Push latest code with /api backend routes and redeploy.`,
      };
    }
    return { ok: true, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function sendTelegramBridgeTest(): Promise<{
  ok: boolean;
  status?: TelegramBridgeStatus;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/telegram/test', {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
    }
    const { data } = await safeParseJson<{ status?: TelegramBridgeStatus; error?: string }>(res);
    if (!res.ok || !data) {
      return {
        ok: false,
        error:
          data?.error ||
          `Server API unavailable (HTTP ${res.status}). Push latest code with /api backend routes and redeploy.`,
      };
    }
    return { ok: true, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export interface TranslationBridgeTestResult {
  ok: boolean;
  geminiTranslationReady?: boolean;
  telegramDelivered?: boolean;
  inbound?: {
    isEnglish: boolean;
    languageCode: string;
    languageName: string;
    englishText: string;
    translated: boolean;
  };
  outbound?: {
    text: string;
    translated: boolean;
    languageCode: string;
    languageName: string;
  };
  status?: TelegramBridgeStatus;
  error?: string;
}

export async function testTelegramTranslationBridge(
  sampleText?: string,
  replyEnglish?: string
): Promise<TranslationBridgeTestResult> {
  try {
    const res = await fetch('/api/admin/telegram/test-translation', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ sampleText, replyEnglish }),
    });
    if (res.status === 401 && adminAuthToken) {
      setAdminAuthToken('');
    }
    const { data } = await safeParseJson<TranslationBridgeTestResult>(res);
    if (!res.ok || !data) {
      return {
        ok: false,
        error: data?.error || `Translation test failed (HTTP ${res.status}).`,
      };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function translateBatchViaServer(
  strings: Record<string, string>,
  targetLang: string,
  targetLangName?: string
): Promise<Record<string, string> | null> {
  try {
    const res = await fetch('/api/translate/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLang, targetLangName, strings }),
    });
    if (!res.ok) return null;
    const { data } = await safeParseJson<{ translations?: Record<string, string> }>(res);
    return data?.translations || null;
  } catch {
    return null;
  }
}

export function broadcastChatEvent(event: Omit<ChatSyncEvent, 'timestamp'>) {
  const payload: ChatSyncEvent = {
    ...event,
    timestamp: Date.now(),
  };

  // 1. Broadcast via native BroadcastChannel (same browser instant sync)
  if (channel) {
    try {
      channel.postMessage(payload);
    } catch {
      // Ignore
    }
  }

  // 2. Storage event fallback for cross-tab sync
  try {
    localStorage.setItem('grindr_chat_sync_event', JSON.stringify(payload));
  } catch {
    // Ignore storage quota
  }

  // 3. Persist & fan out via backend SSE so separate browsers/devices stay in sync
  if (event.type === 'NEW_MESSAGE' && event.profileId && event.message) {
    void postJSON('/api/chat/message', {
      conversationId: event.conversationId,
      visitorId: event.visitorId,
      visitorLabel: event.visitorLabel,
      visitorLanguage: event.visitorLanguage,
      visitorLanguageName: event.visitorLanguageName,
      profileId: event.profileId,
      providerName: event.providerName,
      providerImage: event.providerImage,
      senderRole: event.senderRole || (event.message.senderId === 'me' ? 'visitor' : 'escort'),
      message: event.message,
    });
  } else if (event.type === 'MESSAGES_READ' && event.profileId) {
    void postJSON('/api/chat/read', {
      conversationId: event.conversationId,
      visitorId: event.visitorId,
      profileId: event.profileId,
      byRole: event.senderRole || 'visitor',
      readAt: event.readAt,
    });
  } else if (event.type === 'MEDIA_EXPIRED' && event.messageId) {
    void postJSON('/api/chat/expire', { messageId: event.messageId });
  } else if (event.type === 'TYPING' && event.profileId) {
    void postJSON('/api/chat/typing', {
      conversationId: event.conversationId,
      visitorId: event.visitorId,
      profileId: event.profileId,
      senderRole: event.senderRole || 'visitor',
      isTyping: Boolean(event.isTyping),
    });
  } else if (event.type === 'SIGN_IN' && event.signInRecord) {
    void postJSON('/api/admin/signin', { signInRecord: event.signInRecord });
  }
}

export function subscribeToChatEvents(callback: (event: ChatSyncEvent) => void): () => void {
  const onBroadcastMessage = (e: MessageEvent<ChatSyncEvent>) => {
    if (e.data && e.data.type) {
      callback(e.data);
    }
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === 'grindr_chat_sync_event' && e.newValue) {
      try {
        const data: ChatSyncEvent = JSON.parse(e.newValue);
        callback(data);
      } catch {
        // ignore
      }
    }
  };

  if (channel) {
    channel.addEventListener('message', onBroadcastMessage);
  }
  window.addEventListener('storage', onStorage);

  // Subscribe to Server-Sent Events for cross-browser / cross-device sync
  let eventSource: EventSource | null = null;
  let closed = false;
  let retryTimer: number | null = null;
  let retryAttempt = 0;
  let hasConnectedOnce = false;

  const scheduleReconnect = () => {
    if (closed || retryTimer !== null) return;
    const delay = Math.min(5000, 1200 * Math.pow(1.6, retryAttempt));
    retryAttempt = Math.min(retryAttempt + 1, 5);
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      connectSse();
    }, delay);
  };

  const connectSse = () => {
    if (closed || typeof window === 'undefined' || !('EventSource' in window)) return;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }
    try {
      const session = getOrCreateVisitorSession();
      const params = new URLSearchParams();
      if (session.visitorId) {
        params.set('visitorId', session.visitorId);
      }
      if (adminAuthToken) {
        params.set('token', adminAuthToken);
      }
      eventSource = new EventSource(`/api/chat/events?${params.toString()}`);
      eventSource.onopen = () => {
        retryAttempt = 0;
        if (hasConnectedOnce) {
          callback({ type: 'SSE_RECONNECTED', timestamp: Date.now() });
        }
        hasConnectedOnce = true;
      };
      eventSource.onmessage = (e) => {
        try {
          const data: ChatSyncEvent = JSON.parse(e.data);
          if (data && data.type && data.type !== 'CONNECTED') {
            callback(data);
          }
        } catch {
          // ignore
        }
      };
      eventSource.onerror = () => {
        if (closed) return;
        try {
          eventSource?.close();
        } catch {
          // ignore
        }
        eventSource = null;
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  };

  const handleResume = () => {
    if (closed) return;
    if (document.hidden) return;
    if (!eventSource || eventSource.readyState === EventSource.CLOSED) {
      retryAttempt = 0;
      connectSse();
    }
  };

  connectSse();
  window.addEventListener('online', handleResume);
  document.addEventListener('visibilitychange', handleResume);
  const unsubAuth = subscribeAdminAuthChange(() => {
    retryAttempt = 0;
    connectSse();
  });

  return () => {
    closed = true;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    unsubAuth();
    window.removeEventListener('online', handleResume);
    document.removeEventListener('visibilitychange', handleResume);
    if (channel) {
      channel.removeEventListener('message', onBroadcastMessage);
    }
    window.removeEventListener('storage', onStorage);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}
