import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'grinnnnn-db.json');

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
  read: boolean;
  readAt?: string;
  readByAdmin?: boolean;
  deliveryStatus?: 'sent' | 'delivered' | 'read';
}

interface StoredConversation {
  conversationId: string;
  visitorId: string;
  visitorLabel?: string;
  profileId: string;
  lastMessage: StoredMessage;
  unreadCount: number;
  adminUnreadCount?: number;
  leadStage?: string;
  adminNotes?: string;
  updatedAt?: number;
  messages: StoredMessage[];
}

interface StoredState {
  conversations: Record<string, StoredConversation>;
  signInRecords: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  providerStatuses: Record<string, string>;
  profiles: Array<Record<string, unknown>>;
}

const DEFAULT_STATE: StoredState = {
  conversations: {},
  signInRecords: [],
  reports: [],
  providerStatuses: {},
  profiles: [],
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
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.warn('Could not persist chat store:', err);
  }
}

const sseClients = new Set<express.Response>();

function broadcastSSE(event: Record<string, unknown>) {
  const payload = `data: ${JSON.stringify({ ...event, timestamp: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Scoped state: visitors only receive their own visitorId conversations + public profiles/statuses;
  // Admin receives all conversations keyed by conversationId, signInRecords, reports, etc.
  app.get('/api/chat/state', (req, res) => {
    const isAdmin = req.query.admin === 'true';
    const visitorId = typeof req.query.visitorId === 'string' ? req.query.visitorId : '';

    if (isAdmin) {
      res.json(state);
      return;
    }

    const visitorConversations: Record<string, StoredConversation> = {};
    if (visitorId) {
      for (const conv of Object.values(state.conversations)) {
        if (conv.visitorId === visitorId) {
          visitorConversations[conv.profileId] = conv;
        }
      }
    }

    res.json({
      conversations: visitorConversations,
      signInRecords: [],
      reports: [],
      providerStatuses: state.providerStatuses,
      profiles: state.profiles,
    });
  });

  app.get('/api/chat/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() })}\n\n`);
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.post('/api/chat/message', (req, res) => {
    const { profileId, visitorId, visitorLabel, conversationId, senderRole, message } = req.body || {};
    if (!profileId || !message || !message.id) {
      res.status(400).json({ error: 'profileId and message are required' });
      return;
    }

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

    if (visitorLabel) {
      existing.visitorLabel = visitorLabel;
    }

    if (!existing.messages.some((m) => m.id === message.id)) {
      const storedMsg: StoredMessage = {
        ...message,
        visitorId: vid,
        createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
        readByAdmin: senderRole === 'escort',
      };
      existing.messages.push(storedMsg);
      existing.lastMessage = storedMsg;
      existing.updatedAt = Date.now();
      if (senderRole === 'escort') {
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
        profileId,
        senderRole: senderRole || (message.senderId === 'me' ? 'visitor' : 'escort'),
        message: storedMsg,
      });
    }

    res.json({ ok: true, conversationId: cid });
  });

  app.post('/api/chat/read', (req, res) => {
    const { profileId, visitorId, conversationId, byRole, readAt } = req.body || {};
    if (!profileId || !byRole) {
      res.status(400).json({ error: 'profileId and byRole are required' });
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

  app.post('/api/admin/conversation-meta', (req, res) => {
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

  app.post('/api/admin/signin', (req, res) => {
    const { signInRecord } = req.body || {};
    if (!signInRecord || !signInRecord.id) {
      res.status(400).json({ error: 'signInRecord is required' });
      return;
    }
    if (!state.signInRecords.some((r) => r.id === signInRecord.id)) {
      state.signInRecords.unshift(signInRecord);
      // Update visitorLabel on any existing conversations for this visitorId
      if (signInRecord.visitorId && signInRecord.name) {
        const shortTag = String(signInRecord.visitorId).slice(-4).toUpperCase();
        const newLabel = `${signInRecord.name} · #${shortTag}`;
        for (const [cid, conv] of Object.entries(state.conversations)) {
          if (conv.visitorId === signInRecord.visitorId) {
            state.conversations[cid] = { ...conv, visitorLabel: newLabel };
          }
        }
      }
      saveState();
      broadcastSSE({ type: 'SIGN_IN', signInRecord, visitorId: signInRecord.visitorId });
    }
    res.json({ ok: true });
  });

  app.delete('/api/admin/signin/:id', (req, res) => {
    const { id } = req.params;
    state.signInRecords = state.signInRecords.filter((r) => r.id !== id);
    saveState();
    res.json({ ok: true });
  });

  app.delete('/api/admin/signin', (_req, res) => {
    state.signInRecords = [];
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/reports', (req, res) => {
    const { report } = req.body || {};
    if (report && report.id) {
      state.reports.unshift(report);
      saveState();
      broadcastSSE({ type: 'REPORT_CREATED', report });
    }
    res.json({ ok: true });
  });

  app.post('/api/reports/:id/resolve', (req, res) => {
    const { id } = req.params;
    state.reports = state.reports.map((r) => (r.id === id ? { ...r, status: 'resolved' } : r));
    saveState();
    res.json({ ok: true });
  });

  app.post('/api/provider-statuses', (req, res) => {
    const { providerStatuses } = req.body || {};
    if (providerStatuses && typeof providerStatuses === 'object') {
      state.providerStatuses = providerStatuses;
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
    res.json({ profiles: state.profiles });
  });

  app.post('/api/profiles/bulk', (req, res) => {
    const { profiles } = req.body || {};
    if (!Array.isArray(profiles)) {
      res.status(400).json({ error: 'profiles array is required' });
      return;
    }
    state.profiles = profiles;
    saveState();
    broadcastSSE({ type: 'PROFILES_UPDATED', profiles: state.profiles });
    res.json({ ok: true, profiles: state.profiles });
  });

  app.post('/api/profiles', (req, res) => {
    const { profile } = req.body || {};
    if (!profile || !profile.id) {
      res.status(400).json({ error: 'profile with id is required' });
      return;
    }
    const idx = state.profiles.findIndex((p) => p.id === profile.id);
    const updatedProfile = { ...profile, updatedAt: Date.now() };
    if (idx >= 0) {
      state.profiles[idx] = updatedProfile;
    } else {
      state.profiles.unshift(updatedProfile);
    }
    if (profile.availabilityStatus) {
      state.providerStatuses[String(profile.id)] = String(profile.availabilityStatus);
    }
    saveState();
    broadcastSSE({ type: 'PROFILES_UPDATED', profiles: state.profiles });
    res.json({ ok: true, profile: updatedProfile });
  });

  app.put('/api/profiles/:id', (req, res) => {
    const { id } = req.params;
    const { profile } = req.body || {};
    if (!profile) {
      res.status(400).json({ error: 'profile is required' });
      return;
    }
    const updatedProfile = { ...profile, id, updatedAt: Date.now() };
    const idx = state.profiles.findIndex((p) => p.id === id);
    if (idx >= 0) {
      state.profiles[idx] = updatedProfile;
    } else {
      state.profiles.unshift(updatedProfile);
    }
    if (profile.availabilityStatus) {
      state.providerStatuses[id] = String(profile.availabilityStatus);
    }
    saveState();
    broadcastSSE({ type: 'PROFILES_UPDATED', profiles: state.profiles });
    res.json({ ok: true, profile: updatedProfile });
  });

  app.delete('/api/profiles/:id', (req, res) => {
    const { id } = req.params;
    state.profiles = state.profiles.filter((p) => p.id !== id);
    delete state.providerStatuses[id];
    saveState();
    broadcastSSE({ type: 'PROFILES_UPDATED', profiles: state.profiles });
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
