import React from 'react';
import { Headphones, Sparkles, X } from 'lucide-react';
import { ChatMessage, Conversation, Profile, TapType } from '../types';
import { CUSTOMER_SERVICE_PROFILE } from '../data/customerService';
import { ChatView } from './ChatView';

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
}) => {
  const unreadCount = conversation?.unreadCount || 0;
  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label="Open Customer Service live chat"
        className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40 group flex items-center gap-2.5 pl-3 pr-4 py-2.5 rounded-full bg-[#141418]/95 hover:bg-[#1c1c22] border border-[#ffce00]/55 hover:border-[#ffce00] text-white shadow-[0_12px_35px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all active:scale-95 cursor-pointer"
      >
        <div className="relative w-9 h-9 rounded-full bg-[#ffce00] text-black flex items-center justify-center shrink-0 shadow-md shadow-[#ffce00]/25">
          <Headphones className="w-4.5 h-4.5 stroke-[2.25]" />
          <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#00e676] border-2 border-[#141418]" />
        </div>
        <div className="text-left leading-tight">
          <span className="block text-xs font-black text-white tracking-tight">
            Customer Service
          </span>
          <span className="block text-[10px] font-semibold text-[#ffce00]">
            Live Support Chat
          </span>
        </div>
        {unreadCount > 0 && (
          <span className="ml-0.5 min-w-5 h-5 px-1.5 rounded-full bg-[#ffce00] text-black text-[11px] font-black flex items-center justify-center animate-pulse">
            {unreadCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Customer Service Real-Time Chat"
      className="fixed bottom-20 md:bottom-6 right-3 sm:right-6 z-50 w-[calc(100vw-1.5rem)] sm:w-[400px] h-[min(74dvh,560px)] rounded-3xl bg-black border border-[#ffce00]/45 shadow-[0_24px_70px_rgba(0,0,0,0.9)] overflow-hidden flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-200"
    >
      {planBanner && (
        <div className="px-3.5 py-2 bg-[#ffce00]/12 border-b border-[#ffce00]/30 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
            <span className="text-[11px] font-bold text-[#ffce00] truncate">
              Selected Plan: {planBanner}
            </span>
          </div>
          {onClearPlanBanner && (
            <button
              type="button"
              onClick={onClearPlanBanner}
              className="p-0.5 text-neutral-400 hover:text-white cursor-pointer shrink-0"
              aria-label="Dismiss selected plan banner"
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
