import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { ChatMessage, Conversation, Profile, TapType } from '../types';
import { CUSTOMER_SERVICE_PROFILE } from '../data/customerService';
import { playSupportBeep } from '../utils/adminAlerts';
import { ChatView } from './ChatView';
import { useTranslation } from '../utils/i18n';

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
        className={`fixed ${positionClass} z-40 group w-12 h-12 rounded-full bg-white p-0.5 border-2 border-[#0fb4c3] shadow-[0_8px_24px_rgba(0,0,0,0.75)] transition-all hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center`}
      >
        {/* Show pulse ring only on incoming unread support message */}
        {(beepFlash || unreadCount > 0) && (
          <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#0fb4c3] animate-ping opacity-75" />
        )}

        {/* Crisp SVG replication of 24/7 Support headset + turquoise speech bubble */}
        <svg
          viewBox="0 0 100 100"
          className="relative z-10 w-full h-full select-none pointer-events-none"
          aria-hidden="true"
        >
          {/* Double-curved dark navy headset arc */}
          <path
            d="M13,52 A37,37 0 0,1 87,52"
            fill="none"
            stroke="#23375a"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M18,43 A33,33 0 0,1 82,43"
            fill="none"
            stroke="#23375a"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Left & Right Earcups */}
          <rect x="8.5" y="45" width="9.5" height="17" rx="4.75" fill="#23375a" />
          <rect x="82" y="45" width="9.5" height="17" rx="4.75" fill="#23375a" />
          {/* Curved Boom Microphone */}
          <path
            d="M86,61 Q81,82 62,88"
            fill="none"
            stroke="#23375a"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <ellipse cx="60" cy="88.5" rx="4.6" ry="3.4" fill="#23375a" />

          {/* Turquoise Speech Bubble */}
          <path
            d="M50,23 C66.8,23 79.5,35.8 79.5,52.5 C79.5,69.2 66.8,81.5 50,81.5 C45.2,81.5 40.5,80.4 36.4,78.5 L22.5,84.8 L27.2,71.2 C22.9,66.2 20.5,59.7 20.5,52.5 C20.5,35.8 33.2,23 50,23 Z"
            fill="#0fb4c3"
          />

          {/* Bold 24/7 + Support Typography */}
          <text
            x="25.5"
            y="53.5"
            fill="#ffffff"
            fontSize="22"
            fontWeight="900"
            fontStyle="italic"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.5"
          >
            24
          </text>
          <text
            x="51"
            y="55"
            fill="#ffffff"
            fontSize="22"
            fontWeight="800"
            fontStyle="italic"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            /
          </text>
          <text
            x="59"
            y="64"
            fill="#ffffff"
            fontSize="20"
            fontWeight="900"
            fontStyle="italic"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            7
          </text>
          <text
            x="25"
            y="67"
            fill="#ffffff"
            fontSize="10.2"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.2"
          >
            Support
          </text>
        </svg>

        {/* Live green indicator dot */}
        <span className="absolute bottom-0 right-0 z-20 flex h-3 w-3 pointer-events-none">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00e676] opacity-80" />
          <span className="relative inline-flex rounded-full h-3 w-3 bg-[#00e676] border-[1.5px] border-white" />
        </span>

        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 z-20 min-w-5 h-5 px-1 rounded-full bg-[#ffce00] border border-black text-black text-[10px] font-black flex items-center justify-center animate-bounce">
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
      className={`fixed ${positionClass} z-[60] w-[calc(100vw-1.5rem)] sm:w-[410px] h-[min(76dvh,580px)] rounded-[28px] bg-gradient-to-b from-[#14120c] via-[#09090b] to-[#040405] border-2 border-[#0fb4c3] shadow-[0_24px_80px_rgba(15,180,195,0.35)] overflow-hidden flex flex-col animate-in fade-in slide-in-from-bottom-5 duration-250`}
    >
      {/* Unique Cyber-Turquoise Top Glow Bar */}
      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#0fb4c3] to-transparent opacity-80 pointer-events-none" />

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
        />
      </div>
    </div>
  );
};
