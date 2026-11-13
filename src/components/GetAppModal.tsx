import React, { useState } from 'react';
import { X, Smartphone, ArrowRight, Check, Apple, Copy, Globe } from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';

interface GetAppModalProps {
  onClose: () => void;
  onOpenWeb: () => void;
}

export const GetAppModal: React.FC<GetAppModalProps> = ({ onClose, onOpenWeb }) => {
  const [copiedLink, setCopiedLink] = useState(false);

  const webAppUrl = typeof window !== 'undefined' ? window.location.origin : '';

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-[#161618] border border-white/10 rounded-3xl shadow-2xl p-6 sm:p-8 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 text-neutral-400 hover:text-white rounded-full bg-white/5 hover:bg-white/10 transition-colors"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 bg-[#ffce00] rounded-2xl flex items-center justify-center shadow-lg shadow-[#ffce00]/20 mb-4">
            <GrindrLogo iconOnly size={36} color="#000" />
          </div>

          <h2 className="text-2xl font-black text-white tracking-tight">
            Get Grindr on Mobile
          </h2>
          <p className="text-neutral-400 text-sm mt-1.5 max-w-xs">
            Download the mobile app on iOS or Android, or continue directly in your mobile or desktop browser.
          </p>

          {/* App Store Buttons */}
          <div className="grid grid-cols-2 gap-3 w-full mt-6">
            <a
              href="https://apps.apple.com/app/grindr-gay-chat/id319881193"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-3.5 bg-white/8 hover:bg-white/12 border border-white/10 rounded-2xl flex items-center justify-center gap-2 text-white font-bold text-xs transition-colors"
            >
              <Apple className="w-5 h-5 fill-current" />
              <div className="text-left">
                <span className="block text-[9px] uppercase tracking-wider text-neutral-400">Download on</span>
                <span>App Store</span>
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
                <span className="block text-[9px] uppercase tracking-wider text-neutral-400">Get it on</span>
                <span>Google Play</span>
              </div>
            </a>
          </div>

          {/* Direct Web App Link */}
          <div className="w-full mt-5 p-4 bg-black/40 border border-white/10 rounded-2xl text-left space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Globe className="w-4 h-4 text-[#ffce00]" />
              <span>Open Directly on Any Device</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs text-neutral-300 font-mono truncate select-all">
                {webAppUrl || 'Grindr Web'}
              </div>
              <button
                type="button"
                onClick={handleCopyWebLink}
                className="px-3.5 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-black transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Web launch prompt */}
          <div className="mt-6 pt-4 border-t border-white/10 w-full flex items-center justify-between text-xs text-neutral-400">
            <span>Prefer using your browser right now?</span>
            <button
              onClick={() => {
                onClose();
                onOpenWeb();
              }}
              className="text-[#ffce00] hover:underline font-bold flex items-center gap-1 cursor-pointer"
            >
              Launch Web <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
