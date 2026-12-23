import React, { useEffect, useState } from 'react';
import { BellRing, Check, Loader2, Mail, Send, X } from 'lucide-react';
import { getOrCreateVisitorSession } from '../utils/chatSync';
import { useTranslation } from '../utils/i18n';

interface AlertStatusResponse {
  hasEmail: boolean;
  hasPhone: boolean;
  telegramLinked: boolean;
  telegramDeepLink: string | null;
  emailConfigured: boolean;
  smsConfigured: boolean;
}

interface VisitorReplyAlertsCardProps {
  profileId: string;
  profileName: string;
  hasSentMessage?: boolean;
}

export const VisitorReplyAlertsCard: React.FC<VisitorReplyAlertsCardProps> = ({
  profileId,
  profileName,
}) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<AlertStatusResponse | null>(null);
  const [contactInput, setContactInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const loadStatus = async () => {
    try {
      const { visitorId } = getOrCreateVisitorSession();
      const res = await fetch(`/api/alerts/status?visitorId=${encodeURIComponent(visitorId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as AlertStatusResponse;
      setStatus(data);
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    setDismissed(false);
    setSavedNotice(false);
    setError(null);
    void loadStatus();
  }, [profileId]);

  if (dismissed) return null;

  const hasContactSaved = Boolean(status && (status.hasEmail || status.hasPhone));
  const telegramLinked = Boolean(status?.telegramLinked);

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = contactInput.trim();
    if (!raw) return;

    setError(null);
    setSaving(true);
    try {
      const { visitorId } = getOrCreateVisitorSession();
      const isEmail = raw.includes('@');
      const payload = isEmail
        ? { visitorId, email: raw, profileName }
        : { visitorId, phone: raw, profileName };

      const res = await fetch('/api/alerts/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AlertStatusResponse> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || t('Could not save your alert contact.'));
        setSaving(false);
        return;
      }

      setStatus({
        hasEmail: Boolean(data.hasEmail),
        hasPhone: Boolean(data.hasPhone),
        telegramLinked: Boolean(data.telegramLinked),
        telegramDeepLink: data.telegramDeepLink || null,
        emailConfigured: Boolean(data.emailConfigured),
        smsConfigured: Boolean(data.smsConfigured),
      });
      setSavedNotice(true);
      setContactInput('');
    } catch {
      setError(t('Network error. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 rounded-2xl bg-[#151519] border border-[#ffce00]/35 p-3 space-y-2.5 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#ffce00]/15 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
            {savedNotice || hasContactSaved || telegramLinked ? (
              <Check className="w-4 h-4 text-[#00e676]" />
            ) : (
              <BellRing className="w-4 h-4" />
            )}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white leading-snug">
              {savedNotice
                ? t('Reply alerts updated!')
                : hasContactSaved && telegramLinked
                ? t('Email / SMS & Telegram alerts active')
                : `${t('Get notified when')} ${profileName} ${t('replies')}`}
            </p>
            <p className="text-[11px] text-neutral-400 leading-snug mt-0.5">
              {savedNotice
                ? t('You will be pinged with a direct link back to this chat.')
                : hasContactSaved
                ? t('Update your email or phone below anytime, or link Telegram for instant pings.')
                : t('Optional: leave your email or phone, or connect Telegram for instant off-site alerts.')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('Dismiss reply alert prompt')}
          className="p-1 text-neutral-500 hover:text-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <form onSubmit={handleSaveContact} className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Mail className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={contactInput}
            onChange={(e) => {
              setContactInput(e.target.value);
              if (error) setError(null);
            }}
            placeholder={hasContactSaved ? t('Update email or phone...') : t('Email or phone number')}
            aria-label={t('Email or phone number for reply alerts')}
            className="w-full h-9 pl-8 pr-2.5 rounded-xl bg-black/60 border border-white/10 focus:border-[#ffce00]/60 text-xs text-white placeholder-neutral-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={saving || !contactInput.trim()}
          className="h-9 px-3 rounded-xl bg-[#ffce00] hover:bg-[#ebd200] disabled:opacity-50 text-black text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>{t('Save')}</span>}
        </button>
      </form>

      {error && <p className="text-[11px] text-rose-400">{error}</p>}

      {status?.telegramDeepLink && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
          {telegramLinked ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#00e676]">
              <Check className="w-3.5 h-3.5" />
              <span>{t('Telegram reply alerts connected')}</span>
            </span>
          ) : (
            <a
              href={status.telegramDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                window.setTimeout(() => void loadStatus(), 6000);
                window.setTimeout(() => void loadStatus(), 15000);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#229ED9]/20 hover:bg-[#229ED9]/30 border border-[#229ED9]/45 text-[#7bd3ff] text-[11px] font-bold transition-colors"
            >
              <Send className="w-3 h-3" />
              <span>{t('Get replies on Telegram')}</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
};
