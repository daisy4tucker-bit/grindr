import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Send,
  ChevronLeft,
  Flame,
  Image as ImageIcon,
  MapPin,
  Mic,
  Video,
  Eye,
  Lock,
  Check,
  CheckCheck,
  Play,
  Pause,
  Upload,
  Square,
  Trash2,
  Camera,
  Smile,
  MoreHorizontal,
  User,
  MessageSquarePlus,
  Headphones,
  CreditCard,
  Zap,
} from 'lucide-react';
import { Profile, ChatMessage, TapType } from '../types';
import { MediaViewerModal } from './MediaViewerModal';
import { FormattedMessageText } from './FormattedMessageText';
import { PaymentCheckoutModal } from './PaymentCheckoutModal';
import { broadcastChatEvent } from '../utils/chatSync';
import { sortMessagesByTime } from '../utils/timeUtils';
import { formatDistanceLabel, useTranslation } from '../utils/i18n';
import { PushNotificationButton } from './PushNotificationButton';
import { buildResponseCue, ResponseMetricsPayload } from '../utils/responseMetrics';
import { VisitorReplyAlertsCard } from './VisitorReplyAlertsCard';
import {
  createConfiguredMediaRecorder,
  finalizeRecordedAudioDataUrl,
  formatVoiceDuration,
  startVoicePlayback,
  VoicePlaybackHandle,
} from '../utils/voiceAudio';

interface ChatViewProps {
  profile: Profile;
  messages: ChatMessage[];
  isTyping?: boolean;
  onSendMessage: (profileId: string, text: string, options?: Partial<ChatMessage>) => void;
  onSendTap: (profile: Profile, tap: TapType) => void;
  onSendExpiringPhoto: (profileId: string) => void;
  onSendLocation: (profileId: string) => void;
  onClose: () => void;
  onViewProfile?: () => void;
  onExpireMessage?: (messageId: string) => void;
  onMarkConversationAsRead?: (profileId: string, byRole: 'visitor' | 'escort') => void;
  isPopup?: boolean;
  responseMetrics?: ResponseMetricsPayload | null;
}

const formatDuration = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export const ChatView: React.FC<ChatViewProps> = ({
  profile,
  messages = [],
  isTyping = false,
  onSendMessage,
  onSendTap,
  onSendLocation,
  onClose,
  onViewProfile,
  onExpireMessage,
  onMarkConversationAsRead,
  isPopup = false,
  responseMetrics = null,
}) => {
  const { t, language, requestTranslations } = useTranslation();
  const safeMessages = sortMessagesByTime(Array.isArray(messages) ? messages : []);
  const [inputText, setInputText] = useState('');

  // Drawers & menu
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [showVideoPicker, setShowVideoPicker] = useState(false);
  const [showTapsDrawer, setShowTapsDrawer] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [mediaCaption, setMediaCaption] = useState('');
  const [isViewOnceChecked, setIsViewOnceChecked] = useState(false);

  // Fullscreen Viewer for image / video / view-once
  const [selectedViewerMessage, setSelectedViewerMessage] = useState<ChatMessage | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  // Real voice note recording & playback state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingSecondsRef = useRef<number>(0);
  const audioPlayerRef = useRef<VoicePlaybackHandle | null>(null);
  const createdObjectUrlsRef = useRef<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [safeMessages.length, isTyping]);

  useEffect(() => {
    if (language === 'en') return;
    const strings: string[] = [];
    if (profile.distance) strings.push('away');
    for (const m of safeMessages) {
      if (m.senderId !== 'me' && m.text && m.translatedLang !== language) {
        strings.push(m.text);
      }
      if (m.locationName) {
        strings.push(m.locationName);
      }
    }
    if (strings.length > 0) {
      requestTranslations(strings);
    }
  }, [profile.id, profile.distance, safeMessages.length, language, requestTranslations]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (audioPlayerRef.current) {
        audioPlayerRef.current.stop();
        audioPlayerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      }
      for (const url of createdObjectUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      createdObjectUrlsRef.current = [];
    };
  }, []);

  // Mark incoming messages as read when opened
  useEffect(() => {
    if (onMarkConversationAsRead) {
      const hasUnreadFromPartner = safeMessages.some((m) => m.senderId !== 'me' && !m.read);
      if (hasUnreadFromPartner) {
        onMarkConversationAsRead(profile.id, 'visitor');
      }
    }
  }, [profile.id, safeMessages.length]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    const text = inputText.trim();
    setInputText('');

    broadcastChatEvent({
      type: 'TYPING',
      profileId: profile.id,
      senderRole: 'visitor',
      isTyping: false,
    });

    onSendMessage(profile.id, text, {
      senderId: 'me',
    });
  };

  const handleInputChange = (text: string) => {
    setInputText(text);
    broadcastChatEvent({
      type: 'TYPING',
      profileId: profile.id,
      senderRole: 'visitor',
      isTyping: text.length > 0,
    });
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (dataUrl) {
        onSendMessage(
          profile.id,
          mediaCaption.trim() || (isViewOnceChecked ? 'Expiring Photo (View Once)' : ''),
          {
            senderId: 'me',
            mediaType: 'image',
            imageUrl: dataUrl,
            isExpiring: isViewOnceChecked,
            viewOnceSeconds: 10,
          }
        );
        setShowImagePicker(false);
        setMediaCaption('');
        setIsViewOnceChecked(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const sendVideo = (videoUrl: string) => {
      onSendMessage(
        profile.id,
        mediaCaption.trim() || (isViewOnceChecked ? 'Expiring Video (View Once)' : ''),
        {
          senderId: 'me',
          mediaType: 'video',
          videoUrl,
          isExpiring: isViewOnceChecked,
          viewOnceSeconds: 10,
        }
      );
      setShowVideoPicker(false);
      setMediaCaption('');
      setIsViewOnceChecked(false);
    };

    if (file.size <= 12 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string;
        if (dataUrl) sendVideo(dataUrl);
      };
      reader.readAsDataURL(file);
    } else {
      const objUrl = URL.createObjectURL(file);
      createdObjectUrlsRef.current.push(objUrl);
      sendVideo(objUrl);
    }
    e.target.value = '';
  };

  const handleStartRecording = async () => {
    setMicError(null);
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError(t('Voice recording is not supported in this browser.'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = createConfiguredMediaRecorder(stream);
      audioChunksRef.current = [];
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);

      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = window.setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
    } catch {
      setMicError(t('Microphone permission is required to record a voice note.'));
    }
  };

  const handleStopAndSendRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;

    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const durationStr = formatVoiceDuration(Math.max(1, recordingSecondsRef.current));

    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((tr) => tr.stop());
      const recordedMime = recorder.mimeType || 'audio/mp4';
      const chunksSnapshot = [...audioChunksRef.current];
      audioChunksRef.current = [];
      void finalizeRecordedAudioDataUrl(chunksSnapshot, recordedMime).then((audioDataUrl) => {
        if (audioDataUrl) {
          onSendMessage(profile.id, `Voice note (${durationStr})`, {
            senderId: 'me',
            mediaType: 'audio',
            isAudio: true,
            audioUrl: audioDataUrl,
            audioDuration: durationStr,
          });
        } else {
          setMicError(t('No audio was captured. Please hold a moment longer and try again.'));
        }
      });
    };

    try {
      if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
        recorder.requestData();
      }
    } catch {
      // ignore
    }
    recorder.stop();
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const handleCancelRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((tr) => tr.stop());
      };
      recorder.stop();
    }
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const handleTogglePlayAudio = (msg: ChatMessage) => {
    if (!msg.audioUrl) return;
    setMicError(null);

    if (playingAudioId === msg.id) {
      audioPlayerRef.current?.stop();
      audioPlayerRef.current = null;
      setPlayingAudioId(null);
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.stop();
      audioPlayerRef.current = null;
    }

    setPlayingAudioId(msg.id);
    audioPlayerRef.current = startVoicePlayback(msg.audioUrl, {
      onEnded: () => {
        audioPlayerRef.current = null;
        setPlayingAudioId(null);
      },
      onError: (reason) => {
        audioPlayerRef.current = null;
        setPlayingAudioId(null);
        setMicError(t(reason));
      },
    });
  };

  const statusDotColor =
    profile.availabilityStatus === 'in_session'
      ? 'bg-amber-400'
      : profile.availabilityStatus === 'offline' || !profile.isOnline
      ? 'bg-neutral-500'
      : 'bg-[#00e676]';

  const responseCue = buildResponseCue(profile, responseMetrics);

  return (
    <div className="flex flex-col h-full bg-black text-white lg:border-l border-white/10 select-none relative overflow-hidden">
      {/* ============================================================ */}
      {/* 1. COMPACT NATIVE TOP HEADER */}
      {/* ============================================================ */}
      <div className="flex items-center justify-between px-2.5 sm:px-3.5 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5 bg-black border-b border-white/10 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          {!isPopup && (
            <button
              onClick={onClose}
              className="w-9 h-9 flex items-center justify-center text-white hover:text-[#ffce00] rounded-full transition-colors shrink-0 cursor-pointer"
              aria-label={t('Back')}
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <button
            type="button"
            onClick={onViewProfile}
            disabled={!onViewProfile}
            className={`flex items-center gap-2.5 text-left min-w-0 ${
              onViewProfile ? 'hover:opacity-90 transition-opacity cursor-pointer' : 'cursor-default'
            }`}
          >
            {profile.image ? (
              <img
                src={profile.image}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-[#ffce00] text-black flex items-center justify-center border border-[#ffce00]/40 shrink-0 shadow-md shadow-[#ffce00]/20">
                <Headphones className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusDotColor}`} />
                <span className="font-semibold text-[14px] text-white truncate">
                  {profile.name}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11.5px] text-neutral-300 leading-tight truncate">
                <span className="truncate">
                  {responseCue.lastActiveLabel
                    ? t(responseCue.lastActiveLabel)
                    : formatDistanceLabel(profile.distance, t)}
                </span>
                {responseCue.replySpeedLabel && (
                  <>
                    <span className="text-neutral-600 shrink-0">·</span>
                    <span className="inline-flex items-center gap-0.5 text-[#ffce00] font-medium shrink-0">
                      <Zap className="w-2.5 h-2.5 fill-[#ffce00]/30 shrink-0" />
                      <span>{t(responseCue.replySpeedLabel)}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>
        </div>

        {/* Header Right Menu & Popup Close Button */}
        <div className="relative flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowHeaderMenu((prev) => !prev)}
            className="w-9 h-9 flex items-center justify-center text-white hover:text-[#ffce00] rounded-full transition-colors cursor-pointer"
            aria-label={t('Chat options')}
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {isPopup && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              aria-label={t('Close Customer Service chat')}
            >
              <X className="w-5 h-5" />
            </button>
          )}

          {showHeaderMenu && (
            <div className="absolute right-0 top-10 z-40 w-44 bg-[#18181b] border border-white/15 rounded-2xl shadow-2xl py-1.5 text-xs animate-in fade-in duration-100">
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  setIsPaymentModalOpen(true);
                }}
                className="w-full px-3.5 py-2.5 text-left text-[#ffce00] font-bold hover:bg-white/10 flex items-center gap-2.5 cursor-pointer border-b border-white/10"
              >
                <CreditCard className="w-4 h-4" />
                <span>⚡ {t('Price List & Offers')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  setIsPaymentModalOpen(true);
                }}
                className="w-full px-3.5 py-2.5 text-left text-white hover:bg-white/10 flex items-center gap-2.5 cursor-pointer border-b border-white/10"
              >
                <CreditCard className="w-4 h-4" />
                <span>💳 {t('Visa / MC Checkout')}</span>
              </button>
              {onViewProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    onViewProfile();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-white hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
                >
                  <User className="w-4 h-4 text-[#ffce00]" />
                  <span>{t('View Profile')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onSendLocation(profile.id);
                }}
                className="w-full px-3.5 py-2.5 text-left text-white hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-[#ffce00]" />
                <span>{t('Send Location Pin')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onClose();
                }}
                className="w-full px-3.5 py-2.5 text-left text-neutral-300 hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>{t('Close Chat')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Offline Push Alerts Banner for late replies from escort or admin */}
      <div className="bg-black pb-1 shrink-0">
        <PushNotificationButton role="visitor" variant="banner" />
      </div>

      {/* ============================================================ */}
      {/* 2. MESSAGES HISTORY */}
      {/* ============================================================ */}
      <div
        className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-black"
        onClick={() => {
          if (showHeaderMenu) setShowHeaderMenu(false);
        }}
      >
        {/* Subtle Private Notice */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-500 py-1">
          <Lock className="w-3 h-3 text-[#ffce00]/75" />
          <span>{t('End-to-end encrypted chat with')} {profile.name}</span>
        </div>

        {/* Messages */}
        {safeMessages.map((msg) => {
          const isMe = msg.senderId === 'me';
          const displayMsgText =
            !isMe && msg.text && language !== 'en' && msg.translatedLang !== language
              ? t(msg.text)
              : msg.text;

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-full group`}
            >
              {/* TAP MESSAGE */}
              {msg.tapType ? (
                <div
                  className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                    isMe
                      ? 'bg-[#ffce00]/20 text-[#ffce00] border border-[#ffce00]/30 rounded-br-sm'
                      : 'bg-[#1e1e21] text-white border border-white/10 rounded-bl-sm'
                  }`}
                >
                  {msg.tapType === 'flame' && (
                    <Flame className="w-4 h-4 text-orange-500 fill-orange-500" />
                  )}
                  {msg.tapType === 'devil' && <span>😈</span>}
                  {msg.tapType === 'wave' && <span>👋</span>}
                  {msg.tapType === 'water' && <span>💦</span>}
                  {msg.tapType === 'coffee' && <span>☕</span>}
                  <span>{isMe ? t('You sent a tap') : `${profile.name} ${t('sent a tap')}`}</span>
                </div>
              ) : msg.isExpiring && msg.isExpired ? (
                /* EXPIRED VIEW-ONCE */
                <div className="px-4 py-2.5 rounded-2xl bg-neutral-900 border border-neutral-800 text-neutral-400 text-xs font-medium flex items-center gap-2 max-w-xs opacity-75">
                  <Eye className="w-4 h-4 text-neutral-500" />
                  <div>
                    <p className="font-bold">
                      {msg.mediaType === 'video' ? t('Video Expired') : t('Photo Expired')}
                    </p>
                    <p className="text-[10px]">{t('Opened & vanished')}</p>
                  </div>
                </div>
              ) : msg.isExpiring ? (
                /* ACTIVE VIEW-ONCE */
                <button
                  onClick={() => setSelectedViewerMessage(msg)}
                  className={`p-3.5 rounded-2xl text-xs flex items-center gap-3 max-w-xs transition-transform active:scale-95 shadow-md cursor-pointer ${
                    isMe
                      ? 'bg-gradient-to-r from-[#ffce00] to-amber-400 text-black font-extrabold rounded-br-sm'
                      : 'bg-[#1e1e21] text-white border border-white/15 rounded-bl-sm hover:border-[#ffce00]/50'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-black/20 flex items-center justify-center shrink-0">
                    <Eye className="w-5 h-5 text-current animate-pulse" />
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <span>
                        {msg.mediaType === 'video' ? t('View-Once Video') : t('View-Once Photo')}
                      </span>
                      <span className="text-[9px] px-1 bg-black/20 rounded">10s</span>
                    </div>
                    <p className="text-[10px] opacity-85 mt-0.5">{t('Tap to view before it vanishes')}</p>
                  </div>
                </button>
              ) : msg.mediaType === 'video' || msg.videoUrl ? (
                /* VIDEO */
                <div
                  className={`rounded-2xl overflow-hidden max-w-xs sm:max-w-sm border shadow-lg ${
                    isMe
                      ? 'border-[#ffce00]/40 bg-[#1e1e24] rounded-br-sm'
                      : 'border-white/10 bg-[#1a1a1e] rounded-bl-sm'
                  }`}
                >
                  <div
                    className="relative group/video cursor-pointer"
                    onClick={() => setSelectedViewerMessage(msg)}
                  >
                    <video
                      src={msg.videoUrl}
                      className="w-full h-44 object-cover bg-black"
                      muted
                      playsInline
                      preload="metadata"
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center group-hover/video:bg-black/20 transition-colors">
                      <div className="w-11 h-11 rounded-full bg-[#ffce00] text-black flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 fill-black ml-0.5" />
                      </div>
                    </div>
                    {msg.videoDuration && (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 bg-black/75 text-white text-[10px] font-bold rounded-md">
                        {msg.videoDuration}
                      </span>
                    )}
                  </div>
                  {displayMsgText && (
                    <div className="p-3 text-xs text-white">
                      <FormattedMessageText text={displayMsgText} />
                    </div>
                  )}
                </div>
              ) : msg.mediaType === 'image' || msg.imageUrl ? (
                /* IMAGE */
                <div
                  className={`rounded-2xl overflow-hidden max-w-xs sm:max-w-sm border shadow-lg cursor-pointer ${
                    isMe
                      ? 'border-[#ffce00]/40 bg-[#1e1e24] rounded-br-sm'
                      : 'border-white/10 bg-[#1a1a1e] rounded-bl-sm'
                  }`}
                  onClick={() => setSelectedViewerMessage(msg)}
                >
                  <img
                    src={msg.imageUrl}
                    alt="Shared"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-60 object-cover hover:opacity-95 transition-opacity"
                  />
                  {displayMsgText && (
                    <div className="p-3 text-xs text-white">
                      <FormattedMessageText text={displayMsgText} />
                    </div>
                  )}
                </div>
              ) : msg.isAudio ? (
                /* VOICE NOTE */
                <div
                  className={`p-3 rounded-2xl flex items-center gap-3 w-56 sm:w-64 ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-semibold rounded-br-sm'
                      : 'bg-[#1e1e21] text-white border border-white/10 rounded-bl-sm'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!msg.audioUrl}
                    onClick={() => handleTogglePlayAudio(msg)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 ${
                      isMe ? 'bg-black text-[#ffce00]' : 'bg-[#ffce00] text-black'
                    }`}
                  >
                    {playingAudioId === msg.id ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-0.5 h-5 mb-1">
                      {[40, 75, 55, 90, 60, 100, 45, 80, 65, 95, 50, 70].map((h, i) => (
                        <span
                          key={i}
                          className={`flex-1 rounded-full ${
                            isMe ? 'bg-black' : 'bg-[#ffce00]'
                          } ${playingAudioId === msg.id ? 'animate-pulse' : 'opacity-70'}`}
                          style={{ height: `${h}%` }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[10px] opacity-80">
                      <span>{msg.audioUrl ? t('Voice note') : t('Voice note (expired)')}</span>
                      <span>{msg.audioDuration || '0:01'}</span>
                    </div>
                  </div>
                </div>
              ) : msg.isLocation ? (
                /* LOCATION PIN */
                <div
                  className={`p-3 rounded-2xl text-xs flex items-center gap-3 max-w-xs ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-bold rounded-br-sm'
                      : 'bg-[#1e1e21] text-white border border-white/10 rounded-bl-sm'
                  }`}
                >
                  <div
                    className={`p-2 rounded-xl ${
                      isMe ? 'bg-black/15 text-black' : 'bg-[#ffce00] text-black'
                    }`}
                  >
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="font-bold block">{t('Location Shared')}</span>
                    <span className="text-[11px] opacity-85">
                      {msg.locationName ? t(msg.locationName) : t('Nearby Location')}
                    </span>
                  </div>
                </div>
              ) : (
                /* STANDARD TEXT */
                <div
                  className={`px-4 py-2.5 rounded-2xl text-[14px] leading-relaxed max-w-[82%] ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-medium rounded-br-sm'
                      : 'bg-[#1e1e21] text-white rounded-bl-sm'
                  }`}
                >
                  <FormattedMessageText text={displayMsgText} />
                </div>
              )}

              {/* Timestamp & Read Status */}
              <div className="flex items-center gap-1.5 mt-1 px-1 text-[10px]">
                <span className="text-neutral-500">
                  {msg.timestamp}
                  {msg.editedAt ? ` · ${t('edited')}` : ''}
                </span>
                {isMe && (
                  <div className="flex items-center gap-1">
                    {msg.read || msg.deliveryStatus === 'read' ? (
                      <span className="flex items-center gap-0.5 text-[#ffce00] font-semibold">
                        <CheckCheck className="w-3.5 h-3.5 text-[#ffce00]" />
                        <span>{t('Read')}</span>
                      </span>
                    ) : (
                      <span className="flex items-center gap-0.5 text-neutral-500">
                        <Check className="w-3 h-3" />
                        <span>{t('Delivered')}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Optional Email / Phone / Telegram reply alert card shown on every chat */}
        <VisitorReplyAlertsCard
          profileId={profile.id}
          profileName={profile.name}
        />

        <div ref={messagesEndRef} />

        {/* Typing Indicator */}
        {isTyping && (
          <div className="flex items-center gap-2 px-3 py-2">
            <div className="w-8 h-8 rounded-full bg-neutral-800 text-[#ffce00] flex items-center justify-center font-black text-xs shrink-0 border border-white/10">
              {profile.name.charAt(0)}
            </div>
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#1c1c22] border border-white/10 flex items-center gap-1.5 shadow-md">
              <span className="w-2 h-2 rounded-full bg-[#ffce00] animate-bounce [animation-delay:-0.32s]" />
              <span className="w-2 h-2 rounded-full bg-[#ffce00] animate-bounce [animation-delay:-0.16s]" />
              <span className="w-2 h-2 rounded-full bg-[#ffce00] animate-bounce" />
              <span className="text-[11px] text-neutral-400 font-bold ml-1">{profile.name} {t('is typing...')}</span>
            </div>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* 3. EXPANDABLE DRAWERS (PHOTO / VIDEO / QUICK TAPS / MIC) */}
      {/* ============================================================ */}
      {showTapsDrawer && (
        <div className="px-3 py-2.5 bg-[#121215] border-t border-white/10 flex items-center justify-around gap-2 shrink-0 animate-in slide-in-from-bottom-2 duration-150">
          {(
            [
              { type: 'flame' as TapType, label: 'Flame', icon: '🔥' },
              { type: 'devil' as TapType, label: 'Looking', icon: '😈' },
              { type: 'wave' as TapType, label: 'Wave', icon: '👋' },
              { type: 'water' as TapType, label: 'Wet', icon: '💦' },
              { type: 'coffee' as TapType, label: 'Coffee', icon: '☕' },
            ] as const
          ).map((tap) => (
            <button
              key={tap.type}
              type="button"
              onClick={() => {
                onSendTap(profile, tap.type);
                setShowTapsDrawer(false);
              }}
              className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-white active:scale-95 transition-all cursor-pointer"
            >
              <span className="text-base">{tap.icon}</span>
              <span className="text-[10px] text-neutral-300">{t(tap.label)}</span>
            </button>
          ))}
        </div>
      )}

      {showImagePicker && (
        <div className="px-3.5 py-2.5 bg-[#141417] border-t border-white/10 shrink-0 flex items-center gap-2.5 animate-in slide-in-from-bottom-2 duration-150">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageFileUpload}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            onChange={handleVideoFileUpload}
            className="hidden"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-2 bg-[#ffce00] hover:bg-[#ebd200] rounded-xl text-xs font-black text-black flex items-center gap-1 cursor-pointer shadow"
              title={t('Select Photo')}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t('Photo')}</span>
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="px-3 py-2 bg-white/15 hover:bg-white/20 rounded-xl text-xs font-bold text-white flex items-center gap-1 cursor-pointer shadow"
              title={t('Select Video')}
            >
              <Video className="w-3.5 h-3.5 text-[#ffce00]" />
              <span>{t('Video')}</span>
            </button>
          </div>

          <input
            type="text"
            value={mediaCaption}
            onChange={(e) => setMediaCaption(e.target.value)}
            placeholder={t('Add caption...')}
            className="flex-1 bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
          />

          <label className="flex items-center gap-1 px-2 py-2 bg-black/50 rounded-xl border border-white/10 cursor-pointer shrink-0" title={t('Send as View-Once')}>
            <input
              type="checkbox"
              checked={isViewOnceChecked}
              onChange={(e) => setIsViewOnceChecked(e.target.checked)}
              className="accent-[#ffce00] w-3.5 h-3.5 rounded"
            />
            <Eye className="w-3.5 h-3.5 text-[#ffce00]" />
            <span className="text-[10px] font-bold text-white hidden sm:inline">10s</span>
          </label>

          <button
            onClick={() => setShowImagePicker(false)}
            className="p-1.5 text-neutral-400 hover:text-white cursor-pointer shrink-0"
            aria-label={t('Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {micError && (
        <div className="px-4 py-2 bg-rose-950/60 border-t border-rose-500/30 text-rose-200 text-xs flex items-center justify-between shrink-0">
          <span>{micError}</span>
          <button
            onClick={() => setMicError(null)}
            className="text-rose-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isRecording && (
        <div className="px-4 py-2.5 bg-red-950/50 border-t border-red-500/30 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-red-300">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span>{t('Recording')} · {formatDuration(recordingSeconds)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelRecording}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-neutral-300 text-xs font-bold rounded-full flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('Cancel')}</span>
            </button>
            <button
              type="button"
              onClick={handleStopAndSendRecording}
              className="px-3.5 py-1 bg-[#ffce00] hover:bg-[#ebd200] text-black text-xs font-bold rounded-full flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-black" />
              <span>{t('Send')}</span>
            </button>
          </div>
        </div>
      )}

      {/* One-tap Starter Chips before the visitor sends their first message */}
      {!safeMessages.some((m) => m && m.senderId === 'me') && !isRecording && !showImagePicker && !showTapsDrawer && (
        <div className="bg-[#0e0e10] border-t border-white/10 px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {[
            'Hey, are you available right now?',
            'What are your rates and availability?',
            'Can you share what services you offer?',
            'Free to meet up soon?',
          ].map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => onSendMessage(profile.id, t(starter))}
              className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-[#ffce00]/15 border border-white/10 hover:border-[#ffce00]/45 text-[11px] font-semibold text-neutral-200 hover:text-[#ffce00] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {t(starter)}
            </button>
          ))}
        </div>
      )}

      {/* ============================================================ */}
      {/* 4. NATIVE PITCH-BLACK BOTTOM COMPOSER & 4-ICON BAR */}
      {/* ============================================================ */}
      <div className="bg-black border-t border-white/10 px-3 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] shrink-0">
        <form
          onSubmit={handleSend}
          className="h-11 bg-[#1c1c1e] rounded-full px-4 flex items-center gap-2 border border-white/5 focus-within:border-white/25"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder={t('Say something...')}
            className="flex-1 bg-transparent text-[15px] text-white placeholder-neutral-400 focus:outline-none"
          />

          {inputText.trim().length > 0 ? (
            <button
              type="submit"
              className="w-8 h-8 rounded-full bg-[#ffce00] hover:bg-[#e6ba00] text-black flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
              aria-label={t('Send message')}
            >
              <Send className="w-4 h-4 fill-black" />
            </button>
          ) : (
            <button
              type="button"
              onClick={isRecording ? handleStopAndSendRecording : handleStartRecording}
              className={`w-8 h-8 flex items-center justify-center rounded-full shrink-0 cursor-pointer transition-colors ${
                isRecording ? 'text-red-500 animate-pulse' : 'text-white/90 hover:text-[#ffce00]'
              }`}
              title={isRecording ? t('Stop & send voice note') : t('Record voice note')}
              aria-label={t('Voice message')}
            >
              <Mic className="w-5 h-5" />
            </button>
          )}
        </form>

        {/* 4-Icon Action Bar directly below input pill */}
        <div className="grid grid-cols-4 items-center pt-2">
          <button
            type="button"
            onClick={() => {
              setShowImagePicker((prev) => !prev);
              setShowVideoPicker(false);
              setShowTapsDrawer(false);
            }}
            className={`h-9 flex items-center justify-center transition-colors cursor-pointer ${
              showImagePicker ? 'text-[#ffce00]' : 'text-white hover:text-[#ffce00]'
            }`}
            title={t('Send photo')}
            aria-label={t('Send photo')}
          >
            <Camera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowTapsDrawer((prev) => !prev);
              setShowImagePicker(false);
              setShowVideoPicker(false);
            }}
            className={`h-9 flex items-center justify-center transition-colors cursor-pointer ${
              showTapsDrawer ? 'text-[#ffce00]' : 'text-white hover:text-[#ffce00]'
            }`}
            title={t('Send tap')}
            aria-label={t('Send tap')}
          >
            <Smile className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowImagePicker(false);
              setShowVideoPicker(false);
              setShowTapsDrawer(false);
              onSendLocation(profile.id);
            }}
            className="h-9 flex items-center justify-center text-white hover:text-[#ffce00] transition-colors cursor-pointer"
            title={t('Send location pin')}
            aria-label={t('Send location pin')}
          >
            <Send className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowVideoPicker((prev) => !prev);
              setShowImagePicker(false);
              setShowTapsDrawer(false);
            }}
            className={`h-9 flex items-center justify-center transition-colors cursor-pointer ${
              showVideoPicker ? 'text-[#ffce00]' : 'text-white hover:text-[#ffce00]'
            }`}
            title={t('Send video clip')}
            aria-label={t('Send video clip')}
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Fullscreen Media Viewer Modal */}
      {selectedViewerMessage && (
        <MediaViewerModal
          message={selectedViewerMessage}
          profile={profile}
          onClose={() => setSelectedViewerMessage(null)}
          onExpire={(msgId) => {
            if (onExpireMessage) {
              onExpireMessage(msgId);
            }
          }}
        />
      )}

      {/* Price List, Offers & Card Checkout Modal */}
      <PaymentCheckoutModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        profile={profile}
        onSendPaymentMessage={(pid, paymentText, options) => onSendMessage(pid, paymentText, options)}
      />
    </div>
  );
};
