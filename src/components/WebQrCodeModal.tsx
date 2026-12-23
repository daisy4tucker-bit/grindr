import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  QrCode,
  Download,
  Copy,
  Check,
  Smartphone,
  Globe,
  Share2,
  Link2,
} from 'lucide-react';
import { Profile } from '../types';
import { LinkSharePreview } from './LinkSharePreview';
import { buildPartnerShareUrl, buildPartnerHtmlSnippet } from '../utils/referralTracking';
import { useTranslation } from '../utils/i18n';

export const LIVE_WEB_URL = 'https://www.grindr.site';

export function getDefaultWebUrl(): string {
  if (typeof window === 'undefined') return LIVE_WEB_URL;
  const origin = window.location.origin;
  if (!origin || /localhost|127\.0\.0\.1/i.test(origin)) {
    return origin || LIVE_WEB_URL;
  }
  return origin;
}

interface QrCodeGraphicProps {
  value: string;
  size?: number;
  className?: string;
}

export const QrCodeGraphic: React.FC<QrCodeGraphicProps> = ({
  value,
  size = 240,
  className = '',
}) => {
  const { t } = useTranslation();
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const target = (value || '').trim() || LIVE_WEB_URL;
    QRCode.toDataURL(target, {
      width: Math.max(256, size * 2),
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090b',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!active) return;
        setDataUrl(url);
        setError(null);
      })
      .catch(() => {
        if (!active) return;
        setError('Could not generate QR barcode.');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        className={`flex items-center justify-center bg-neutral-900 text-neutral-400 text-xs rounded-2xl border border-white/10 p-4 ${className}`}
        style={{ width: size, height: size }}
      >
        {t(error)}
      </div>
    );
  }

  return (
    <div
      className={`bg-white p-3 rounded-2xl shadow-xl border border-white/20 flex items-center justify-center ${className}`}
      style={{ width: size + 24, height: size + 24 }}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`QR Code for ${value}`}
          width={size}
          height={size}
          className="w-full h-full object-contain rounded-lg block"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-neutral-400 text-xs">
          {t('Generating...')}
        </div>
      )}
    </div>
  );
};

export async function downloadQrPngCard(targetUrl: string, label = 'Grindr Web'): Promise<void> {
  const cleanUrl = (targetUrl || '').trim() || LIVE_WEB_URL;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, cleanUrl, {
    width: 640,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#09090b',
      light: '#ffffff',
    },
  });

  const width = 760;
  const height = 820;
  const card = document.createElement('canvas');
  card.width = width;
  card.height = height;
  const ctx = card.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0b0b0c';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent bar
  ctx.fillStyle = '#ffce00';
  ctx.fillRect(0, 0, width, 12);

  // Title: Grindr Web
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, width / 2, 58);

  // Domain banner directly under Grindr
  const bannerW = 620;
  const bannerH = 50;
  const bannerX = (width - bannerW) / 2;
  const bannerY = 72;
  ctx.fillStyle = '#18181b';
  ctx.strokeStyle = '#ffce00';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 12);
  ctx.fill();
  ctx.stroke();

  // URL text
  ctx.fillStyle = '#ffce00';
  ctx.font = 'bold 22px ui-monospace, SFMono-Regular, monospace';
  const displayUrl = cleanUrl.length > 46 ? `${cleanUrl.slice(0, 43)}...` : cleanUrl;
  ctx.fillText(displayUrl, width / 2, bannerY + 32);

  // Subtitle instructions
  ctx.fillStyle = '#a3a3a3';
  ctx.font = '500 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('Scan with your phone camera to open directly', width / 2, 148);

  // White QR backing card
  const boxSize = 560;
  const boxX = (width - boxSize) / 2;
  const boxY = 168;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxSize, boxSize, 26);
  ctx.fill();

  ctx.drawImage(qrCanvas, boxX + 18, boxY + 18, boxSize - 36, boxSize - 36);

  // Footer note
  ctx.fillStyle = '#737373';
  ctx.font = '500 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Direct Web Access · Instant Browser Launch', width / 2, 792);

  const link = document.createElement('a');
  link.href = card.toDataURL('image/png');
  link.download = 'grindr-web-qrcode.png';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

interface WebQrCodeModalProps {
  onClose: () => void;
  profiles?: Profile[];
  initialProfileId?: string;
}

export const WebQrCodeModal: React.FC<WebQrCodeModalProps> = ({
  onClose,
  profiles = [],
  initialProfileId = '',
}) => {
  const { t } = useTranslation();
  const defaultOrigin = useMemo(() => getDefaultWebUrl(), []);
  const isCustomOriginSameAsLive =
    defaultOrigin.replace(/\/+$/, '').toLowerCase() === LIVE_WEB_URL.toLowerCase();

  const [activePanel, setActivePanel] = useState<'qr' | 'preview' | 'partner'>('qr');
  const [presetMode, setPresetMode] = useState<'live' | 'current' | 'profile' | 'custom'>(
    initialProfileId ? 'profile' : 'live'
  );
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    initialProfileId || profiles[0]?.id || ''
  );
  const [customUrl, setCustomUrl] = useState<string>(LIVE_WEB_URL);
  const [utmSource, setUtmSource] = useState<string>('');
  const [utmCampaign, setUtmCampaign] = useState<string>('');
  const [isSponsoredLink, setIsSponsoredLink] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  const visibleProfiles = useMemo(
    () => profiles.filter((p) => p && !p.isHidden),
    [profiles]
  );

  const selectedProfile = useMemo(
    () => visibleProfiles.find((p) => p.id === selectedProfileId),
    [visibleProfiles, selectedProfileId]
  );

  const targetUrl = useMemo(() => {
    let base = LIVE_WEB_URL;
    let profileParam: string | undefined;

    if (presetMode === 'current') {
      base = defaultOrigin;
    } else if (presetMode === 'profile' && selectedProfileId) {
      base = LIVE_WEB_URL;
      profileParam = selectedProfileId;
    } else if (presetMode === 'custom') {
      const raw = customUrl.trim();
      base = !raw ? LIVE_WEB_URL : /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    }

    return buildPartnerShareUrl({
      baseUrl: base,
      profileId: profileParam,
      utmSource: utmSource.trim() || undefined,
      utmMedium: utmSource.trim() ? 'partner_listing' : undefined,
      utmCampaign: utmCampaign.trim() || undefined,
    });
  }, [presetMode, selectedProfileId, customUrl, defaultOrigin, utmSource, utmCampaign]);

  const partnerHtmlSnippet = useMemo(
    () =>
      buildPartnerHtmlSnippet({
        url: targetUrl,
        anchorText:
          presetMode === 'profile' && selectedProfile
            ? `${selectedProfile.name} on Grindr.site`
            : 'Grindr.site – Live Radar & Verified Profiles',
        isSponsored: isSponsoredLink,
      }),
    [targetUrl, presetMode, selectedProfile, isSponsoredLink]
  );

  const previewTitle =
    presetMode === 'profile' && selectedProfile
      ? `${selectedProfile.name}, ${selectedProfile.age} · ${t('Verified on Grindr.site')}`
      : t('Grindr.site – Live Radar, Nearby Profiles & Private Chat');

  const previewDescription =
    presetMode === 'profile' && selectedProfile
      ? t(
          selectedProfile.headline ||
            selectedProfile.bio ||
            'Connect directly on www.grindr.site with live radar and private browser chat.'
        )
      : t('Discover verified nearby profiles on www.grindr.site with live radar, instant private chat, expiring media, and local listings worldwide.');

  const previewImage =
    presetMode === 'profile' && selectedProfile?.image
      ? selectedProfile.image
      : '/og-image.jpg';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(partnerHtmlSnippet);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 2400);
    } catch {
      setCopiedSnippet(false);
    }
  };

  const handleDownload = async () => {
    try {
      const label =
        presetMode === 'profile' && selectedProfile
          ? `${selectedProfile.name} · Grindr Web`
          : 'Grindr Web';
      await downloadQrPngCard(targetUrl, label);
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2500);
    } catch {
      setDownloaded(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-[#161618] border border-white/10 rounded-3xl shadow-2xl p-4 sm:p-6 overflow-y-auto max-h-[calc(100dvh-1.5rem)] my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center text-neutral-400 hover:text-white rounded-full bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          aria-label={t('Close')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#ffce00] text-black flex items-center justify-center shadow-lg shadow-[#ffce00]/20 mb-2.5">
            {activePanel === 'qr' ? (
              <QrCode className="w-5 h-5" />
            ) : activePanel === 'preview' ? (
              <Share2 className="w-5 h-5" />
            ) : (
              <Link2 className="w-5 h-5" />
            )}
          </div>

          <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
            {t('Share, Preview & Partner Links')}
          </h2>
          <p className="text-xs text-neutral-400 mt-1 max-w-sm leading-relaxed">
            {t('Generate QR cards, preview WhatsApp & SMS OpenGraph cards, and create tracked links for www.grindr.site.')}
          </p>

          {/* Main View Mode Tabs */}
          <div
            role="tablist"
            aria-label={t('Share modal views')}
            className="w-full mt-4 grid grid-cols-3 gap-1 p-1 bg-black/60 border border-white/10 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'qr'}
              onClick={() => setActivePanel('qr')}
              className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activePanel === 'qr'
                  ? 'bg-[#ffce00] text-black'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{t('QR Card')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'preview'}
              onClick={() => setActivePanel('preview')}
              className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activePanel === 'preview'
                  ? 'bg-[#ffce00] text-black'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{t('WhatsApp & SMS')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'partner'}
              onClick={() => setActivePanel('partner')}
              className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                activePanel === 'partner'
                  ? 'bg-[#ffce00] text-black'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{t('Partner Kit')}</span>
            </button>
          </div>

          {/* Target Destination Selector */}
          <div className="w-full mt-3 flex items-center gap-1 p-1 bg-black/40 border border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setPresetMode('live')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                presetMode === 'live'
                  ? 'bg-white/15 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              www.grindr.site
            </button>
            {!isCustomOriginSameAsLive && (
              <button
                type="button"
                onClick={() => setPresetMode('current')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  presetMode === 'current'
                    ? 'bg-white/15 text-[#ffce00]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {t('This Preview')}
              </button>
            )}
            {visibleProfiles.length > 0 && (
              <button
                type="button"
                onClick={() => setPresetMode('profile')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  presetMode === 'profile'
                    ? 'bg-white/15 text-[#ffce00]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {t('Profile')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPresetMode('custom')}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                presetMode === 'custom'
                  ? 'bg-white/15 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {t('Custom')}
            </button>
          </div>

          {presetMode === 'profile' && visibleProfiles.length > 0 && (
            <div className="w-full mt-2.5">
              <select
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                aria-label={t('Select profile for direct QR link')}
              >
                {visibleProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.age} — {p.tribes?.[0] ? t(p.tribes[0]) : t('Nearby')}
                  </option>
                ))}
              </select>
            </div>
          )}

          {presetMode === 'custom' && (
            <div className="w-full mt-2.5">
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://www.grindr.site"
                className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
              />
            </div>
          )}

          {/* Panel 1: QR Card */}
          {activePanel === 'qr' && (
            <div className="w-full mt-4 flex flex-col items-center">
              <QrCodeGraphic value={targetUrl} size={200} />
              <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-neutral-400">
                <Smartphone className="w-3.5 h-3.5 text-[#ffce00]" />
                <span>{t('Point phone camera to open directly')}</span>
              </div>
            </div>
          )}

          {/* Panel 2: WhatsApp & SMS & OpenGraph Preview */}
          {activePanel === 'preview' && (
            <div className="w-full mt-4">
              <LinkSharePreview
                url={targetUrl}
                title={previewTitle}
                description={previewDescription}
                imageUrl={previewImage}
                compact
              />
            </div>
          )}

          {/* Panel 3: Partner Directory & UTM Tracking Kit */}
          {activePanel === 'partner' && (
            <div className="w-full mt-4 space-y-3 text-left">
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-neutral-300">
                  {t('Partner / Directory Source Tag')} (<span className="font-mono text-[#ffce00]">utm_source</span>)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {['directory', 'partner', 'instagram', 'qr_flyer', 'newsletter'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUtmSource(utmSource === preset ? '' : preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                        utmSource === preset
                          ? 'bg-[#ffce00] text-black border-[#ffce00] font-bold'
                          : 'bg-black/40 text-neutral-300 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={utmSource}
                    onChange={(e) => setUtmSource(e.target.value)}
                    placeholder={t('Custom source (e.g. cityguide)')}
                    aria-label={t('Partner source name')}
                    className="bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  />
                  <input
                    type="text"
                    value={utmCampaign}
                    onChange={(e) => setUtmCampaign(e.target.value)}
                    placeholder={t('Campaign (optional)')}
                    aria-label={t('Campaign name')}
                    className="bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-1 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-neutral-300">
                    {t('Partner HTML Backlink Snippet')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSponsoredLink((v) => !v)}
                    className="text-[11px] font-mono text-[#ffce00] hover:underline cursor-pointer"
                  >
                    {isSponsoredLink ? `${t('Paid Ad')} (rel="sponsored")` : t('Organic Listing')}
                  </button>
                </div>
                <pre className="p-2.5 rounded-xl bg-black/70 border border-white/10 text-[10px] font-mono text-neutral-200 overflow-x-auto whitespace-pre-wrap break-all">
                  {partnerHtmlSnippet}
                </pre>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedSnippet ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">{t('Copied Listing HTML')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t('Copy HTML Listing Code')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Encoded URL Readout */}
          <div className="w-full mt-4 p-3 bg-[#0c0c0e] border border-[#ffce00]/40 rounded-2xl flex items-center gap-2.5 shadow-lg">
            <Globe className="w-4 h-4 text-[#ffce00] shrink-0" />
            <span className="text-xs font-mono font-bold text-[#ffce00] truncate select-all flex-1 text-left tracking-wide">
              {targetUrl}
            </span>
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 bg-[#ffce00]/20 hover:bg-[#ffce00]/30 text-[#ffce00] text-[11px] font-bold rounded-lg transition-colors shrink-0"
              title={t('Open URL')}
            >
              {t('Open')}
            </a>
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-2 gap-2.5 w-full mt-3.5">
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[44px] px-4 py-2.5 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-xs rounded-xl transition-transform active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>{t('Saved PNG')}</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>{t('Download QR')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] px-4 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs rounded-xl transition-transform active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-300">{t('Copied Link')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>{t('Copy Web Link')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
