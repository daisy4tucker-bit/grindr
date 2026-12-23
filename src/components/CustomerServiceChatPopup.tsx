import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Sparkles, X } from 'lucide-react';
import { ChatMessage, Conversation, Profile, TapType } from '../types';
import { CUSTOMER_SERVICE_PROFILE } from '../data/customerService';
import { playSupportBeep } from '../utils/adminAlerts';
import { ChatView } from './ChatView';
import { useTranslation } from '../utils/i18n';
import { ResponseMetricsPayload } from '../utils/responseMetrics';

interface CustomerServiceChatPopupProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  conversation?: Conversation;
  isTyping?: boolean;
  planBanner?: string | null;
  onClearPlanBanner?: () => void;
  onSendMessage: (profileId: string, text: string, options?: Partial<ChatMessage>) => void;
  onSendTap: (profile: Profile, tap: TapType) => void;
  onSendExpiringPhoto: (profileId: string) => void;
  onSendLocation: (profileId: string) => void;
  onExpireMessage?: (messageId: string) => void;
  onMarkConversationAsRead?: (profileId: string, byRole: 'visitor' | 'escort') => void;
  showFloatingBadge?: boolean;
  hasMobileBottomNav?: boolean;
  responseMetrics?: ResponseMetricsPayload | null;
}

export const CustomerServiceChatPopup: React.FC<CustomerServiceChatPopupProps> = ({
  isOpen,
  onOpen,
  onClose,
  conversation,
  isTyping = false,
  planBanner,
  onClearPlanBanner,
  onSendMessage,
  onSendTap,
  onSendExpiringPhoto,
  onSendLocation,
  onExpireMessage,
  onMarkConversationAsRead,
  showFloatingBadge = true,
  hasMobileBottomNav = true,
  responseMetrics = null,
}) => {
  const { t } = useTranslation();
  const unreadCount = conversation?.unreadCount || 0;
  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
  const prevUnreadRef = useRef(unreadCount);
  const [beepFlash, setBeepFlash] = useState(false);

  useEffect(() => {
    if (unreadCount > prevUnreadRef.current) {
      playSupportBeep();
      setBeepFlash(true);
      const timer = window.setTimeout(() => setBeepFlash(false), 1600);
      prevUnreadRef.current = unreadCount;
      return () => window.clearTimeout(timer);
    }
    prevUnreadRef.current = unreadCount;
  }, [unreadCount]);

  const positionClass = hasMobileBottomNav
    ? 'bottom-[74px] md:bottom-5 right-3 md:right-5'
    : 'bottom-4 right-4 md:bottom-5 md:right-5';

  const handleOpenWithBeep = () => {
    playSupportBeep();
    onOpen();
  };

  if (!isOpen) {
    if (!showFloatingBadge) return null;
    return (
      <button
        type="button"
        onClick={handleOpenWithBeep}
        aria-label={t('Open 24/7 Support live chat')}
        title={t('24/7 Support')}
        className={`fixed ${positionClass} z-40 group h-12 px-3.5 rounded-full bg-[#16161a]/95 hover:bg-[#1f1f25] backdrop-blur-md border border-[#ffce00]/50 shadow-[0_10px_28px_rgba(0,0,0,0.65)] transition-all hover:scale-[1.03] active:scale-95 cursor-pointer ${
          hasMobileBottomNav ? 'hidden md:flex' : 'flex'
        } items-center gap-2 text-white`}
      >
        {(beepFlash || unreadCount > 0) && (
          <span className="pointer-events-none absolute inset-0 rounded-full border border-[#ffce00] animate-ping opacity-60" />
        )}

        <Headphones className="w-4 h-4 text-[#ffce00] shrink-0" />
        <span className="text-xs font-bold tracking-tight whitespace-nowrap">
          {t('Support')}
        </span>

        {unreadCount > 0 && (
          <span className="min-w-5 h-5 px-1 rounded-full bg-[#ffce00] text-black text-[10px] font-black flex items-center justify-center tabular-nums">
            {unreadCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label={t('24/7 Support Real-Time Chat')}
      className={`fixed ${positionClass} z-[60] w-[calc(100vw-1.5rem)] sm:w-[410px] h-[min(76dvh,580px)] rounded-[28px] bg-gradient-to-b from-[#14120c] via-[#09090b] to-[#040405] border border-[#ffce00]/40 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col animate-in fade-in slide-in-from-bottom-5 duration-250`}
    >
      <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-[#ffce00]/70 to-transparent pointer-events-none" />

      {planBanner && (
        <div className="px-3.5 py-2 bg-[#ffce00]/12 border-b border-[#ffce00]/30 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
            <span className="text-[11px] font-bold text-[#ffce00] truncate">
              {t('Selected Plan:')} {t(planBanner)}
            </span>
          </div>
          {onClearPlanBanner && (
            <button
              type="button"
              onClick={onClearPlanBanner}
              className="p-0.5 text-neutral-400 hover:text-white cursor-pointer shrink-0"
              aria-label={t('Dismiss selected plan banner')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col">
        <ChatView
          isPopup
          profile={CUSTOMER_SERVICE_PROFILE}
          messages={messages}
          isTyping={isTyping}
          onSendMessage={onSendMessage}
          onSendTap={onSendTap}
          onSendExpiringPhoto={onSendExpiringPhoto}
          onSendLocation={onSendLocation}
          onExpireMessage={onExpireMessage}
          onMarkConversationAsRead={onMarkConversationAsRead}
          onClose={onClose}
          responseMetrics={responseMetrics}
        />
      </div>
    </div>
  );
};
