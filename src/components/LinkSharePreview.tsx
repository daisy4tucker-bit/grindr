import React, { useMemo, useState } from 'react';
import {
  MessageCircle,
  Smartphone,
  Globe,
  Copy,
  Check,
  Send,
  Share2,
  CheckCheck,
  AlertCircle,
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';

interface LinkSharePreviewProps {
  url: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  defaultMessage?: string;
  compact?: boolean;
}

const DEFAULT_OG_TITLE = 'Grindr.site – Live Radar, Nearby Profiles & Private Chat';
const DEFAULT_OG_DESCRIPTION =
  'Discover verified nearby profiles on www.grindr.site with live radar, instant private chat, expiring media, and local listings worldwide.';
const DEFAULT_OG_IMAGE = '/og-image.png';

export const LinkSharePreview: React.FC<LinkSharePreviewProps> = ({
  url,
  title = DEFAULT_OG_TITLE,
  description = DEFAULT_OG_DESCRIPTION,
  imageUrl = DEFAULT_OG_IMAGE,
  defaultMessage = 'Browse nearby verified profiles live on Grindr Web:',
  compact = false,
}) => {
  const { t } = useTranslation();
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'opengraph'>('whatsapp');
  const [customInviteMessage, setCustomInviteMessage] = useState<string | null>(null);
  const inviteMessage = customInviteMessage !== null ? customInviteMessage : t(defaultMessage);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);

  const parsedHost = useMemo(() => {
    try {
      const u = new URL(url);
      return u.hostname || 'www.grindr.site';
    } catch {
      return 'www.grindr.site';
    }
  }, [url]);

  const isLocalPreview = /^(localhost|127\.0\.0\.1)$/i.test(parsedHost);

  const fullShareText = useMemo(() => {
    const trimmed = inviteMessage.trim();
    return trimmed ? `${trimmed}\n${url}` : url;
  }, [inviteMessage, url]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(fullShareText)}`,
    [fullShareText]
  );

  const smsHref = useMemo(
    () => `sms:?&body=${encodeURIComponent(fullShareText)}`,
    [fullShareText]
  );

  const resolvedPreviewImage = useMemo(() => {
    if (!imageUrl || failedImageSrc === imageUrl) return DEFAULT_OG_IMAGE;
    return imageUrl;
  }, [imageUrl, failedImageSrc]);

  const handlePreviewImageError = () => {
    if (resolvedPreviewImage !== DEFAULT_OG_IMAGE) {
      setFailedImageSrc(imageUrl || null);
    }
  };

  const handleCopyShareMessage = async () => {
    try {
      await navigator.clipboard.writeText(fullShareText);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 2400);
    } catch {
      setCopiedMsg(false);
    }
  };

  return (
    <div className="w-full space-y-3 text-left">
      {/* Channel Selector */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
          <Share2 className="w-3.5 h-3.5 text-[#ffce00]" />
          <span>{t('Link Card Preview')}</span>
        </span>
        <div
          role="tablist"
          aria-label={t('Preview channel')}
          className="flex items-center gap-1 p-1 bg-black/50 border border-white/10 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'whatsapp'}
            onClick={() => setChannel('whatsapp')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              channel === 'whatsapp'
                ? 'bg-[#25D366] text-black'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <MessageCircle className="w-3 h-3" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'sms'}
            onClick={() => setChannel('sms')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              channel === 'sms'
                ? 'bg-[#0a84ff] text-white'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3 h-3" />
            <span>SMS</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'opengraph'}
            onClick={() => setChannel('opengraph')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 ${
              channel === 'opengraph'
                ? 'bg-[#ffce00] text-black'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Globe className="w-3 h-3" />
            <span>OpenGraph</span>
          </button>
        </div>
      </div>

      {/* Localhost crawler warning if previewing local dev origin */}
      {isLocalPreview && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
          <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>
            {t('Switch to')} <strong className="text-white">www.grindr.site</strong>{' '}
            {t('when sharing externally—WhatsApp and SMS crawlers require a public HTTPS domain to display thumbnails.')}
          </span>
        </div>
      )}

      {/* WhatsApp Dark Chat Preview */}
      {channel === 'whatsapp' && (
        <div className="rounded-2xl bg-[#0b141a] border border-white/10 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[10px] text-neutral-400 border-b border-white/5 pb-2">
            <span className="font-semibold text-[#25D366]">{t('WhatsApp Link Preview')}</span>
            <span className="font-mono">{parsedHost}</span>
          </div>

          <div className="ml-auto max-w-[340px] rounded-xl rounded-tr-sm bg-[#005c4b] p-1.5 shadow-md">
            {/* Embedded OpenGraph Card */}
            <div className="rounded-lg bg-[#025144] overflow-hidden border border-black/20">
              <div className={`w-full ${compact ? 'h-32' : 'h-36'} bg-[#0f0f10] overflow-hidden relative`}>
                <img
                  src={resolvedPreviewImage}
                  alt={title}
                  referrerPolicy="no-referrer"
                  onError={handlePreviewImageError}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-2.5 space-y-0.5">
                <p className="text-xs font-bold text-white line-clamp-2 leading-snug">
                  {title}
                </p>
                <p className="text-[11px] text-emerald-100/80 line-clamp-2 leading-snug">
                  {description}
                </p>
                <p className="text-[10px] text-emerald-200/60 font-mono truncate pt-0.5">
                  {parsedHost}
                </p>
              </div>
            </div>

            {/* Sent Message Text + Clickable URL */}
            <div className="px-1.5 pt-2 pb-1 space-y-1">
              {inviteMessage.trim() && (
                <p className="text-xs text-white/95 leading-snug break-words">
                  {inviteMessage.trim()}
                </p>
              )}
              <p className="text-xs text-[#53bdeb] underline break-all font-mono">
                {url}
              </p>
              <div className="flex items-center justify-end gap-1 text-[10px] text-emerald-100/70 tabular-nums">
                <span>{t('Now')}</span>
                <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SMS / iMessage Rich Link Preview */}
      {channel === 'sms' && (
        <div className="rounded-2xl bg-[#000000] border border-white/10 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[10px] text-neutral-400 border-b border-white/10 pb-2">
            <span className="font-semibold text-[#0a84ff]">{t('SMS / iMessage Rich Link')}</span>
            <span className="font-mono">{parsedHost}</span>
          </div>

          <div className="ml-auto max-w-[320px] space-y-1.5">
            {inviteMessage.trim() && (
              <div className="rounded-2xl rounded-br-sm bg-[#0a84ff] px-3 py-2 text-xs text-white leading-snug break-words">
                {inviteMessage.trim()}
              </div>
            )}

            {/* Rich Link Bubble */}
            <div className="rounded-2xl overflow-hidden bg-[#1c1c1e] border border-white/15 shadow-lg">
              <div className={`w-full ${compact ? 'h-32' : 'h-36'} bg-[#0f0f10] overflow-hidden`}>
                <img
                  src={resolvedPreviewImage}
                  alt={title}
                  referrerPolicy="no-referrer"
                  onError={handlePreviewImageError}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 bg-[#2c2c2e] flex items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-bold text-white line-clamp-2 leading-snug">
                    {title}
                  </p>
                  <p className="text-[11px] text-neutral-300 truncate font-mono">
                    {parsedHost}
                  </p>
                </div>
                <img
                  src="/og-logo.png"
                  alt="Grindr.site badge"
                  className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/10"
                />
              </div>
            </div>
            <p className="text-[10px] text-neutral-500 text-right font-mono truncate px-1">
              {t('Delivered')} · {url}
            </p>
          </div>
        </div>
      )}

      {/* OpenGraph Meta Tags Table */}
      {channel === 'opengraph' && (
        <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-3.5 space-y-2.5">
          <div className="flex items-center gap-3 pb-2.5 border-b border-white/10">
            <img
              src={resolvedPreviewImage}
              alt="OpenGraph share card"
              referrerPolicy="no-referrer"
              onError={handlePreviewImageError}
              className="w-20 h-11 rounded-lg object-cover border border-white/10 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{title}</p>
              <p className="text-[11px] text-neutral-400 line-clamp-2">{description}</p>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-1.5 text-[11px]">
            <div className="flex items-baseline justify-between gap-3 py-1 border-b border-white/5">
              <dt className="font-mono text-neutral-400 shrink-0">og:url</dt>
              <dd className="font-mono text-[#ffce00] truncate">{url}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-1 border-b border-white/5">
              <dt className="font-mono text-neutral-400 shrink-0">og:image</dt>
              <dd className="font-mono text-neutral-200 truncate">
                https://www.grindr.site/og-image.png (1200×630)
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-1 border-b border-white/5">
              <dt className="font-mono text-neutral-400 shrink-0">og:logo</dt>
              <dd className="font-mono text-neutral-200 truncate">
                https://www.grindr.site/og-logo.png (512×512)
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-1">
              <dt className="font-mono text-neutral-400 shrink-0">twitter:card</dt>
              <dd className="font-mono text-neutral-200">summary_large_image</dd>
            </div>
          </dl>
        </div>
      )}

      {/* Custom Share Message + Quick Actions */}
      <div className="space-y-2 pt-1">
        <input
          type="text"
          value={inviteMessage}
          onChange={(e) => setCustomInviteMessage(e.target.value)}
          placeholder={t('Optional message sent with the link...')}
          aria-label={t('Share message text')}
          className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
        />
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleCopyShareMessage}
            className="min-h-[40px] px-2.5 py-2 bg-white/10 hover:bg-white/15 border border-white/10 text-white font-bold text-[11px] rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copiedMsg ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">{t('Copied')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>{t('Copy Text')}</span>
              </>
            )}
          </button>

          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-2.5 py-2 bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-[#25D366] font-bold text-[11px] rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </a>

          <a
            href={smsHref}
            className="min-h-[40px] px-2.5 py-2 bg-[#0a84ff]/15 hover:bg-[#0a84ff]/25 border border-[#0a84ff]/35 text-[#64d2ff] font-bold text-[11px] rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{t('Send SMS')}</span>
          </a>
        </div>
      </div>
    </div>
  );
};
