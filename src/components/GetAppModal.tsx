import React, { useState } from 'react';
import { X, Smartphone, ArrowRight, Check, Apple, Copy, Globe, Download, QrCode } from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { QrCodeGraphic, downloadQrPngCard, getDefaultWebUrl } from './WebQrCodeModal';
import { useTranslation } from '../utils/i18n';

interface GetAppModalProps {
  onClose: () => void;
  onOpenWeb: () => void;
}

export const GetAppModal: React.FC<GetAppModalProps> = ({ onClose, onOpenWeb }) => {
  const { t } = useTranslation();
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadedQr, setDownloadedQr] = useState(false);

  const webAppUrl = getDefaultWebUrl();

  const handleCopyWebLink = async () => {
    if (!webAppUrl) return;
    try {
      await navigator.clipboard.writeText(webAppUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleDownloadQr = async () => {
    try {
      await downloadQrPngCard(webAppUrl, 'Grindr Web');
      setDownloadedQr(true);
      setTimeout(() => setDownloadedQr(false), 2500);
    } catch {
      setDownloadedQr(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-[#161618] border border-white/10 rounded-3xl shadow-2xl p-5 sm:p-8 overflow-y-auto max-h-[calc(100dvh-1.5rem)] my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 text-neutral-400 hover:text-white rounded-full bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          aria-label={t('Close')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 bg-[#ffce00] rounded-2xl flex items-center justify-center shadow-lg shadow-[#ffce00]/20 mb-4">
            <GrindrLogo iconOnly size={36} color="#000" />
          </div>

          <h2 className="text-2xl font-black text-white tracking-tight">
            {t('Get Grindr on Mobile')}
          </h2>
          <p className="text-neutral-400 text-sm mt-1.5 max-w-xs">
            {t('Scan the QR barcode with your phone camera to open directly in your browser, or install the app.')}
          </p>

          {/* Direct Web QR Code + Link */}
          <div className="w-full mt-5 p-4 bg-black/40 border border-white/10 rounded-2xl text-left space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <QrCode className="w-4 h-4 text-[#ffce00]" />
                <span>{t('Scan to Open Directly on Web')}</span>
              </div>
              <button
                type="button"
                onClick={handleDownloadQr}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer"
              >
                {downloadedQr ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">{t('Saved')}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3 h-3 text-[#ffce00]" />
                    <span>{t('Save QR')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex justify-center py-1">
              <QrCodeGraphic value={webAppUrl} size={156} />
            </div>

            <div className="flex items-center gap-2">
              <div className="flex-1 bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs text-neutral-300 font-mono truncate select-all flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
                <span className="truncate">{webAppUrl || 'Grindr Web'}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyWebLink}
                className="px-3.5 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-black transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t('Copy Link')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* App Store Buttons */}
          <div className="grid grid-cols-2 gap-3 w-full mt-4">
            <a
              href="https://apps.apple.com/app/grindr-gay-chat/id319881193"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-3.5 bg-white/8 hover:bg-white/12 border border-white/10 rounded-2xl flex items-center justify-center gap-2 text-white font-bold text-xs transition-colors"
            >
              <Apple className="w-5 h-5 fill-current" />
              <div className="text-left">
                <span className="block text-[9px] uppercase tracking-wider text-neutral-400">{t('Download on')}</span>
                <span>{t('App Store')}</span>
              </div>
            </a>

            <a
              href="https://play.google.com/store/apps/details?id=com.grindrapp.android"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-3.5 bg-white/8 hover:bg-white/12 border border-white/10 rounded-2xl flex items-center justify-center gap-2 text-white font-bold text-xs transition-colors"
            >
              <Smartphone className="w-5 h-5" />
              <div className="text-left">
                <span className="block text-[9px] uppercase tracking-wider text-neutral-400">{t('Get it on')}</span>
                <span>{t('Google Play')}</span>
              </div>
            </a>
          </div>

          {/* Web launch prompt */}
          <div className="mt-6 pt-4 border-t border-white/10 w-full flex items-center justify-between text-xs text-neutral-400">
            <span>{t('Prefer using your browser right now?')}</span>
            <button
              onClick={() => {
                onClose();
                onOpenWeb();
              }}
              className="text-[#ffce00] hover:underline font-bold flex items-center gap-1 cursor-pointer"
            >
              {t('Launch Web')} <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
