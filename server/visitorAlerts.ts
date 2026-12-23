import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ALERTS_FILE = path.join(DATA_DIR, 'visitor-alerts.json');

export interface VisitorAlertPref {
  visitorId: string;
  email?: string;
  phone?: string;
  telegramChatId?: string;
  telegramLinkToken: string;
  updatedAt: number;
  lastNotifiedAt?: number;
}

const alertsMap: Record<string, VisitorAlertPref> = {};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VISITOR_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.error('Failed to create .data dir for visitor alerts:', err);
  }
}

function loadAlerts(): void {
  ensureDataDir();
  try {
    if (fs.existsSync(ALERTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const item = v as Partial<VisitorAlertPref>;
          if (item && typeof item.visitorId === 'string' && typeof item.telegramLinkToken === 'string') {
            alertsMap[k] = {
              visitorId: item.visitorId,
              email: typeof item.email === 'string' ? item.email : undefined,
              phone: typeof item.phone === 'string' ? item.phone : undefined,
              telegramChatId: typeof item.telegramChatId === 'string' ? item.telegramChatId : undefined,
              telegramLinkToken: item.telegramLinkToken,
              updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
              lastNotifiedAt: typeof item.lastNotifiedAt === 'number' ? item.lastNotifiedAt : undefined,
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn('Could not load visitor alert preferences, starting fresh:', err);
  }
}

loadAlerts();

function saveAlerts(): void {
  ensureDataDir();
  try {
    fs.writeFileSync(ALERTS_FILE, JSON.stringify(alertsMap, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to save visitor alert preferences:', err);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeVisitorId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return VISITOR_ID_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160 || !EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

export function sanitizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(cleaned)) return null;
  return cleaned;
}

export function getOrCreateVisitorAlertPref(visitorId: string): VisitorAlertPref {
  const existing = alertsMap[visitorId];
  if (existing) return existing;

  const created: VisitorAlertPref = {
    visitorId,
    telegramLinkToken: crypto.randomBytes(12).toString('hex'),
    updatedAt: Date.now(),
  };
  alertsMap[visitorId] = created;
  saveAlerts();
  return created;
}

export function updateVisitorAlertContact(
  visitorId: string,
  input: { email?: string; phone?: string }
): { ok: true; pref: VisitorAlertPref } | { ok: false; error: string } {
  const pref = getOrCreateVisitorAlertPref(visitorId);

  let updated = false;
  if (typeof input.email === 'string' && input.email.trim()) {
    const cleanEmail = sanitizeEmail(input.email);
    if (!cleanEmail) return { ok: false, error: 'Please enter a valid email address.' };
    pref.email = cleanEmail;
    updated = true;
  }

  if (typeof input.phone === 'string' && input.phone.trim()) {
    const cleanPhone = sanitizePhone(input.phone);
    if (!cleanPhone) return { ok: false, error: 'Please enter a valid phone number.' };
    pref.phone = cleanPhone;
    updated = true;
  }

  if (!updated) {
    return { ok: false, error: 'Please enter an email address or phone number.' };
  }

  pref.updatedAt = Date.now();
  alertsMap[visitorId] = pref;
  saveAlerts();
  return { ok: true, pref };
}

export function linkVisitorTelegramByToken(token: string, telegramChatId: string): VisitorAlertPref | null {
  const cleanToken = token.trim();
  if (!/^[a-f0-9]{16,48}$/i.test(cleanToken)) return null;
  const match = Object.values(alertsMap).find((p) => p.telegramLinkToken === cleanToken);
  if (!match) return null;

  match.telegramChatId = String(telegramChatId).trim();
  match.updatedAt = Date.now();
  alertsMap[match.visitorId] = match;
  saveAlerts();
  return match;
}

export function getPublicAlertStatus(visitorId: string, botUsername: string): {
  hasEmail: boolean;
  hasPhone: boolean;
  telegramLinked: boolean;
  telegramDeepLink: string | null;
  emailConfigured: boolean;
  smsConfigured: boolean;
} {
  const pref = getOrCreateVisitorAlertPref(visitorId);
  const cleanBot = botUsername.replace(/^@/, '').trim();
  const telegramDeepLink = cleanBot
    ? `https://t.me/${encodeURIComponent(cleanBot)}?start=alert_${pref.telegramLinkToken}`
    : null;

  return {
    hasEmail: Boolean(pref.email),
    hasPhone: Boolean(pref.phone),
    telegramLinked: Boolean(pref.telegramChatId),
    telegramDeepLink,
    emailConfigured: Boolean((process.env.RESEND_API_KEY || '').trim()),
    smsConfigured: Boolean(
      (process.env.TWILIO_ACCOUNT_SID || '').trim() &&
        (process.env.TWILIO_AUTH_TOKEN || '').trim() &&
        (process.env.TWILIO_FROM_NUMBER || '').trim()
    ),
  };
}

function resolveChatUrl(profileId: string, fallbackAppUrl?: string): string {
  const base = (process.env.APP_URL || fallbackAppUrl || '').trim().replace(/\/+$/, '');
  const query = `/?chat=${encodeURIComponent(profileId)}`;
  return base && /^https?:\/\//i.test(base) ? `${base}${query}` : '';
}

async function sendEmailAlertViaResend(opts: {
  to: string;
  senderName: string;
  snippet: string;
  chatUrl: string;
}): Promise<boolean> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) return false;
  const fromEmail = (process.env.ALERT_FROM_EMAIL || 'alerts@grindr.site').trim();
  const safeSender = escapeHtml(opts.senderName);
  const safeSnippet = escapeHtml(opts.snippet);
  const safeLink = escapeHtml(opts.chatUrl);

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#0d0d0f;color:#ffffff;padding:24px;border-radius:14px;max-width:520px;">
      <h2 style="margin:0 0 8px;color:#ffce00;font-size:18px;">New message from ${safeSender}</h2>
      <p style="margin:0 0 18px;color:#d4d4d8;font-size:14px;line-height:1.5;">${safeSnippet}</p>
      ${
        safeLink
          ? `<a href="${safeLink}" style="display:inline-block;background:#ffce00;color:#000000;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px;">Open Chat &amp; Reply</a>`
          : ''
      }
      <p style="margin:18px 0 0;color:#71717a;font-size:11px;">You received this alert because you requested reply notifications.</p>
    </div>
  `;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [opts.to],
        subject: `New message from ${opts.senderName}`,
        html,
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Resend email alert failed:', err);
    return false;
  }
}

async function sendSmsAlertViaTwilio(opts: {
  to: string;
  senderName: string;
  snippet: string;
  chatUrl: string;
}): Promise<boolean> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = (process.env.TWILIO_FROM_NUMBER || '').trim();
  if (!sid || !authToken || !from) return false;

  const bodyLines = [`New message from ${opts.senderName}: "${opts.snippet.slice(0, 90)}"`];
  if (opts.chatUrl) bodyLines.push(`Reply: ${opts.chatUrl}`);

  const form = new URLSearchParams({
    From: from,
    To: opts.to,
    Body: bodyLines.join(' '),
  });

  try {
    const credentials = Buffer.from(`${sid}:${authToken}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      }
    );
    return res.ok;
  } catch (err) {
    console.warn('Twilio SMS alert failed:', err);
    return false;
  }
}

export async function dispatchOfflineVisitorAlerts(
  event: {
    visitorId: string;
    profileId: string;
    providerName?: string;
    messageText: string;
  },
  deps: {
    sendTelegram: (chatId: string, htmlText: string, replyMarkup?: Record<string, unknown>) => Promise<unknown>;
    fallbackAppUrl?: string;
  }
): Promise<{ telegramSent: boolean; emailSent: boolean; smsSent: boolean }> {
  const pref = alertsMap[event.visitorId];
  if (!pref) return { telegramSent: false, emailSent: false, smsSent: false };

  const now = Date.now();
  // Throttle repeat alerts to avoid spam during rapid back-and-forth messages
  if (pref.lastNotifiedAt && now - pref.lastNotifiedAt < 20_000) {
    return { telegramSent: false, emailSent: false, smsSent: false };
  }

  const isSupport = event.profileId === 'customer-service';
  const senderName = isSupport ? 'Support / Admin' : event.providerName || 'Your chat';
  const snippet = (event.messageText || 'Sent you a new message').trim().slice(0, 140);
  const chatUrl = resolveChatUrl(event.profileId, deps.fallbackAppUrl);

  let telegramSent = false;
  let emailSent = false;
  let smsSent = false;

  if (pref.telegramChatId) {
    const htmlText = [
      `💬 <b>New message from ${escapeHtml(senderName)}</b>`,
      escapeHtml(snippet),
    ].join('\n');
    const replyMarkup = chatUrl
      ? {
          inline_keyboard: [[{ text: 'Open Chat & Reply', url: chatUrl }]],
        }
      : undefined;
    try {
      const sent = await deps.sendTelegram(pref.telegramChatId, htmlText, replyMarkup);
      telegramSent = Boolean(sent);
    } catch {
      telegramSent = false;
    }
  }

  if (pref.email) {
    emailSent = await sendEmailAlertViaResend({
      to: pref.email,
      senderName,
      snippet,
      chatUrl,
    });
  }

  if (pref.phone) {
    smsSent = await sendSmsAlertViaTwilio({
      to: pref.phone,
      senderName,
      snippet,
      chatUrl,
    });
  }

  if (telegramSent || emailSent || smsSent) {
    pref.lastNotifiedAt = now;
    alertsMap[event.visitorId] = pref;
    saveAlerts();
  }

  return { telegramSent, emailSent, smsSent };
}
