import React, { useState, useEffect, useRef } from 'react';
import {
  X, Send, ArrowLeft, Flame, Image as ImageIcon,
  MapPin, Mic, Video, Eye, Lock, Check, CheckCheck, Play, Pause,
  Upload, Square, Trash2
} from 'lucide-react';
import { Profile, ChatMessage, TapType } from '../types';
import { MediaViewerModal } from './MediaViewerModal';
import { IdVerifiedBadge } from './IdVerifiedBadge';
import { broadcastChatEvent } from '../utils/chatSync';
import { sortMessagesByTime } from '../utils/timeUtils';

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
  onOpenBackendAccess?: () => void;
  onMarkConversationAsRead?: (profileId: string, byRole: 'visitor' | 'escort') => void;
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
}) => {
  const safeMessages = sortMessagesByTime(Array.isArray(messages) ? messages : []);
  const [inputText, setInputText] = useState('');

  // Media drawers
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [showVideoPicker, setShowVideoPicker] = useState(false);
  const [mediaCaption, setMediaCaption] = useState('');
  const [isViewOnceChecked, setIsViewOnceChecked] = useState(false);

  // Fullscreen Viewer for image / video / view-once
  const [selectedViewerMessage, setSelectedViewerMessage] = useState<ChatMessage | null>(null);

  // Real voice note recording & playback state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingSecondsRef = useRef<number>(0);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [safeMessages.length]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // When visitor opens this chat or receives new messages while open, mark incoming messages as read
  useEffect(() => {
    if (onMarkConversationAsRead) {
      const hasUnreadFromPartner = safeMessages.some(
        (m) => m.senderId !== 'me' && !m.read
      );
      if (hasUnreadFromPartner) {
        onMarkConversationAsRead(profile.id, 'visitor');
      }
    }
  }, [profile.id, safeMessages.length]);

  // Handle visitor text submit
  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    const text = inputText.trim();
    setInputText('');

    broadcastChatEvent({ type: 'TYPING', profileId: profile.id, senderRole: 'visitor', isTyping: false });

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

  // Handle real local image file upload
  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (dataUrl) {
        onSendMessage(profile.id, mediaCaption.trim() || (isViewOnceChecked ? 'Expiring Photo (View Once)' : ''), {
          senderId: 'me',
          mediaType: 'image',
          imageUrl: dataUrl,
          isExpiring: isViewOnceChecked,
          viewOnceSeconds: 10,
        });
        setShowImagePicker(false);
        setMediaCaption('');
        setIsViewOnceChecked(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Handle real local video file upload
  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const sendVideo = (videoUrl: string) => {
      onSendMessage(profile.id, mediaCaption.trim() || (isViewOnceChecked ? 'Expiring Video (View Once)' : ''), {
        senderId: 'me',
        mediaType: 'video',
        videoUrl,
        isExpiring: isViewOnceChecked,
        viewOnceSeconds: 10,
      });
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
      sendVideo(URL.createObjectURL(file));
    }
    e.target.value = '';
  };

  // Start real microphone recording
  const handleStartRecording = async () => {
    setMicError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);

      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = window.setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
    } catch {
      setMicError('Microphone permission is required to record a voice note.');
    }
  };

  const handleStopAndSendRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;

    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const durationStr = formatDuration(Math.max(1, recordingSecondsRef.current));

    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(audioChunksRef.current, { type: mimeType });
      const reader = new FileReader();
      reader.onloadend = () => {
        const audioDataUrl = reader.result as string;
        if (audioDataUrl) {
          onSendMessage(profile.id, `Voice note (${durationStr})`, {
            senderId: 'me',
            mediaType: 'audio',
            isAudio: true,
            audioUrl: audioDataUrl,
            audioDuration: durationStr,
          });
        }
      };
      reader.readAsDataURL(blob);
    };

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
        recorder.stream.getTracks().forEach((t) => t.stop());
      };
      recorder.stop();
    }
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const handleTogglePlayAudio = (msg: ChatMessage) => {
    if (!msg.audioUrl) return;

    if (playingAudioId === msg.id) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }

    const audio = new Audio(msg.audioUrl);
    audioPlayerRef.current = audio;
    audio.onended = () => setPlayingAudioId(null);
    audio.onerror = () => setPlayingAudioId(null);
    void audio.play().catch(() => setPlayingAudioId(null));
    setPlayingAudioId(msg.id);
  };

  return (
    <div className="flex flex-col h-full bg-[#0d0d0f] border-l border-white/10 select-none relative overflow-hidden">
      {/* ============================================================ */}
      {/* 1. TOP HEADER */}
      {/* ============================================================ */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2.5 bg-[#141416] border-b border-white/10 shrink-0 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-white rounded-lg transition-colors md:hidden shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            onClick={onViewProfile}
            className="flex items-center gap-2.5 text-left group hover:opacity-90 transition-opacity min-w-0"
          >
            <div className="relative shrink-0">
              <img
                src={profile.image}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-white/10"
              />
              <span
                className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#141416] ${
                  profile.availabilityStatus === 'in_session'
                    ? 'bg-amber-400'
                    : profile.availabilityStatus === 'offline' || !profile.isOnline
                    ? 'bg-neutral-500'
                    : 'bg-[#00e676]'
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 truncate">
                <span className="font-extrabold text-white text-sm group-hover:text-[#ffce00] transition-colors truncate">
                  {profile.name}, {profile.age}
                </span>
                {profile.isIdVerified !== false && <IdVerifiedBadge variant="inline" />}
                <span className="px-1.5 py-0.2 bg-[#ffce00]/20 text-[#ffce00] text-[9px] font-black rounded border border-[#ffce00]/40 shrink-0">
                  PRIVATE
                </span>
              </div>
              <span className="text-[11px] text-neutral-400 block truncate">
                {profile.availabilityStatus === 'in_session'
                  ? 'In Session'
                  : profile.isOnline
                  ? 'Active now'
                  : profile.lastActive}{' '}
                · {profile.distance}
              </span>
            </div>
          </button>
        </div>

        {/* Header Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {onViewProfile && (
            <button
              onClick={onViewProfile}
              className="px-2.5 py-1 text-xs font-semibold bg-white/5 hover:bg-white/10 text-neutral-300 rounded-xl border border-white/10 hidden sm:block cursor-pointer"
            >
              Profile
            </button>
          )}

          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-white rounded-lg transition-colors hidden md:block cursor-pointer"
            aria-label="Close chat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 2. MESSAGES HISTORY */}
      {/* ============================================================ */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Encrypted Session Banner */}
        <div className="bg-[#18181c] border border-white/10 rounded-2xl p-3 text-center text-xs text-neutral-300 shadow-sm max-w-lg mx-auto">
          <div className="flex items-center justify-center gap-1.5 text-[#ffce00] font-bold text-[11px] mb-0.5">
            <Lock className="w-3.5 h-3.5" />
            <span>End-to-End Encrypted Private Chat</span>
          </div>
          <p className="text-[11px] text-neutral-400">
            Messages, taps, and media are securely transmitted between you and {profile.name}.
          </p>
        </div>

        {/* Messages */}
        {safeMessages.map((msg) => {
          const isMe = msg.senderId === 'me';
          const senderName = isMe ? 'You' : profile.name;

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-full group`}
            >
              <span className="text-[10px] font-bold text-neutral-500 mb-0.5 px-1">
                {senderName}
              </span>

              {/* TAP MESSAGE */}
              {msg.tapType ? (
                <div
                  className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm ${
                    isMe
                      ? 'bg-[#ffce00]/20 text-[#ffce00] border border-[#ffce00]/30 rounded-br-xs'
                      : 'bg-white/10 text-white border border-white/10 rounded-bl-xs'
                  }`}
                >
                  {msg.tapType === 'flame' && <Flame className="w-4 h-4 text-orange-500 fill-orange-500" />}
                  {msg.tapType === 'devil' && <span>😈</span>}
                  {msg.tapType === 'wave' && <span>👋</span>}
                  {msg.tapType === 'water' && <span>💦</span>}
                  {msg.tapType === 'coffee' && <span>☕</span>}
                  <span>
                    {isMe ? 'You sent a tap' : `${profile.name} sent a tap`}
                  </span>
                </div>
              ) : msg.isExpiring && msg.isExpired ? (
                /* EXPIRED VIEW-ONCE */
                <div className="px-4 py-2.5 rounded-2xl bg-neutral-900 border border-neutral-700 text-neutral-400 text-xs font-medium flex items-center gap-2 max-w-xs opacity-75">
                  <Eye className="w-4 h-4 text-neutral-500" />
                  <div>
                    <p className="font-bold">🔥 {msg.mediaType === 'video' ? 'Video Expired' : 'Photo Expired'}</p>
                    <p className="text-[10px]">Opened & vanished</p>
                  </div>
                </div>
              ) : msg.isExpiring ? (
                /* ACTIVE VIEW-ONCE */
                <button
                  onClick={() => setSelectedViewerMessage(msg)}
                  className={`p-3.5 rounded-2xl text-xs flex items-center gap-3 max-w-xs transition-transform active:scale-95 shadow-md cursor-pointer ${
                    isMe
                      ? 'bg-gradient-to-r from-[#ffce00] to-amber-400 text-black font-extrabold rounded-br-xs'
                      : 'bg-gradient-to-r from-neutral-800 to-neutral-900 text-white border border-white/20 rounded-bl-xs hover:border-[#ffce00]/50'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-black/20 flex items-center justify-center shrink-0">
                    <Eye className="w-5 h-5 text-current animate-pulse" />
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-1.5 font-black text-xs">
                      <span>{msg.mediaType === 'video' ? '🎥 View-Once Video' : '📸 View-Once Photo'}</span>
                      <span className="text-[9px] px-1 bg-black/20 rounded">10s</span>
                    </div>
                    <p className="text-[10px] opacity-85 mt-0.5">Tap to view before it vanishes</p>
                  </div>
                </button>
              ) : msg.mediaType === 'video' || msg.videoUrl ? (
                /* VIDEO */
                <div
                  className={`rounded-2xl overflow-hidden max-w-xs sm:max-w-sm border shadow-lg ${
                    isMe
                      ? 'border-[#ffce00]/40 bg-[#1e1e24] rounded-br-xs'
                      : 'border-white/10 bg-[#1a1a1e] rounded-bl-xs'
                  }`}
                >
                  <div className="relative group/video cursor-pointer" onClick={() => setSelectedViewerMessage(msg)}>
                    <video
                      src={msg.videoUrl}
                      className="w-full h-44 object-cover bg-black"
                      muted
                      playsInline
                      preload="metadata"
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center group-hover/video:bg-black/20 transition-colors">
                      <div className="w-11 h-11 rounded-full bg-[#ffce00] text-black flex items-center justify-center shadow-lg transform group-hover/video:scale-110 transition-transform">
                        <Play className="w-5 h-5 fill-black ml-0.5" />
                      </div>
                    </div>
                    {msg.videoDuration && (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 bg-black/75 backdrop-blur-md text-white text-[10px] font-bold rounded-md">
                        {msg.videoDuration}
                      </span>
                    )}
                  </div>
                  {msg.text && (
                    <div className="p-3 text-xs text-white">
                      {msg.text}
                    </div>
                  )}
                </div>
              ) : msg.mediaType === 'image' || msg.imageUrl ? (
                /* IMAGE */
                <div
                  className={`rounded-2xl overflow-hidden max-w-xs sm:max-w-sm border shadow-lg cursor-pointer ${
                    isMe
                      ? 'border-[#ffce00]/40 bg-[#1e1e24] rounded-br-xs'
                      : 'border-white/10 bg-[#1a1a1e] rounded-bl-xs'
                  }`}
                  onClick={() => setSelectedViewerMessage(msg)}
                >
                  <img
                    src={msg.imageUrl}
                    alt="Shared"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-60 object-cover hover:opacity-95 transition-opacity"
                  />
                  {msg.text && (
                    <div className="p-3 text-xs text-white">
                      {msg.text}
                    </div>
                  )}
                </div>
              ) : msg.isAudio ? (
                /* VOICE NOTE */
                <div
                  className={`p-3 rounded-2xl flex items-center gap-3 w-56 sm:w-64 shadow-md ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-semibold rounded-br-xs'
                      : 'bg-[#222226] text-white border border-white/10 rounded-bl-xs'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!msg.audioUrl}
                    onClick={() => handleTogglePlayAudio(msg)}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isMe ? 'bg-black text-[#ffce00]' : 'bg-[#ffce00] text-black'
                    }`}
                    title={msg.audioUrl ? 'Play voice note' : 'Audio file unavailable'}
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
                          className={`flex-1 rounded-full transition-all duration-300 ${
                            isMe ? 'bg-black' : 'bg-[#ffce00]'
                          } ${playingAudioId === msg.id ? 'animate-pulse' : 'opacity-70'}`}
                          style={{ height: `${h}%` }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[10px] opacity-80">
                      <span>{msg.audioUrl ? 'Voice note' : 'Voice note (expired)'}</span>
                      <span>{msg.audioDuration || '0:01'}</span>
                    </div>
                  </div>
                </div>
              ) : msg.isLocation ? (
                /* LOCATION PIN */
                <div
                  className={`p-3 rounded-2xl text-xs flex items-center gap-3 max-w-xs shadow-md ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-bold rounded-br-xs'
                      : 'bg-neutral-800 text-white border border-white/10 rounded-bl-xs'
                  }`}
                >
                  <div className={`p-2 rounded-xl ${isMe ? 'bg-black/15 text-black' : 'bg-[#ffce00] text-black'}`}>
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="font-extrabold block">Location Shared</span>
                    <span className="text-[11px] opacity-85">{msg.locationName || 'Nearby Location'}</span>
                  </div>
                </div>
              ) : (
                /* STANDARD TEXT */
                <div
                  className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed max-w-[85%] break-words shadow-sm ${
                    isMe
                      ? 'bg-[#ffce00] text-black font-semibold rounded-br-xs'
                      : 'bg-[#222226] text-white border border-white/5 rounded-bl-xs'
                  }`}
                >
                  {msg.text}
                </div>
              )}

              {/* Timestamp & Read / Delivered Status */}
              <div className="flex items-center gap-1.5 mt-1 px-1 text-[10px]">
                <span className="text-neutral-500">{msg.timestamp}</span>
                {isMe && (
                  <div className="flex items-center gap-1">
                    <span className="text-neutral-600">·</span>
                    {msg.read || msg.deliveryStatus === 'read' ? (
                      <span className="flex items-center gap-0.5 text-[#ffce00] font-bold">
                        <CheckCheck className="w-3.5 h-3.5 text-[#ffce00]" />
                        <span>Read</span>
                        {msg.readAt && (
                          <span className="opacity-75 font-normal ml-0.5">· {msg.readAt}</span>
                        )}
                      </span>
                    ) : (
                      <span className="flex items-center gap-0.5 text-neutral-400 font-medium">
                        <Check className="w-3 h-3 text-neutral-400" />
                        <span>Delivered</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <div ref={messagesEndRef} />

        {/* Typing Indicator */}
        <div className={`px-4 py-1 text-xs text-neutral-500 transition-opacity duration-300 ${isTyping ? 'opacity-100' : 'opacity-0'}`}>
          {profile.name} is typing...
        </div>
      </div>

      {/* ============================================================ */}
      {/* 3. MEDIA SHARING DRAWERS */}
      {/* ============================================================ */}

      {/* PHOTO SHARING DRAWER */}
      {showImagePicker && (
        <div className="p-4 bg-[#161618] border-t border-white/10 shadow-2xl animate-in slide-in-from-bottom-2 duration-150 shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#ffce00]" />
              <span className="font-extrabold text-sm text-white">Share Photo with {profile.name}</span>
            </div>
            <button
              onClick={() => setShowImagePicker(false)}
              className="p-1 text-neutral-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            type="text"
            value={mediaCaption}
            onChange={(e) => setMediaCaption(e.target.value)}
            placeholder="Optional photo caption..."
            className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
          />

          <label className="flex items-center gap-2 px-3 py-2 bg-black/40 rounded-xl border border-white/10 cursor-pointer">
            <input
              type="checkbox"
              checked={isViewOnceChecked}
              onChange={(e) => setIsViewOnceChecked(e.target.checked)}
              className="accent-[#ffce00] w-4 h-4 rounded"
            />
            <Eye className="w-4 h-4 text-[#ffce00]" />
            <span className="text-xs font-bold text-white">Send as Expiring View-Once (10s)</span>
          </label>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageFileUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 px-4 bg-[#ffce00] hover:bg-[#ebd200] rounded-xl text-xs font-black text-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Choose Photo from Device</span>
            </button>
          </div>
        </div>
      )}

      {/* VIDEO SHARING DRAWER */}
      {showVideoPicker && (
        <div className="p-4 bg-[#161618] border-t border-white/10 shadow-2xl animate-in slide-in-from-bottom-2 duration-150 shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-[#ffce00]" />
              <span className="font-extrabold text-sm text-white">Share Video Clip</span>
            </div>
            <button
              onClick={() => setShowVideoPicker(false)}
              className="p-1 text-neutral-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            type="text"
            value={mediaCaption}
            onChange={(e) => setMediaCaption(e.target.value)}
            placeholder="Optional video caption..."
            className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
          />

          <label className="flex items-center gap-2 px-3 py-2 bg-black/40 rounded-xl border border-white/10 cursor-pointer">
            <input
              type="checkbox"
              checked={isViewOnceChecked}
              onChange={(e) => setIsViewOnceChecked(e.target.checked)}
              className="accent-[#ffce00] w-4 h-4 rounded"
            />
            <Eye className="w-4 h-4 text-[#ffce00]" />
            <span className="text-xs font-bold text-white">Send as Expiring View-Once Video (Watch 1x)</span>
          </label>

          <div>
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              onChange={handleVideoFileUpload}
              className="hidden"
            />
            <button
              onClick={() => videoInputRef.current?.click()}
              className="w-full py-2.5 px-4 bg-[#ffce00] hover:bg-[#ebd200] rounded-xl text-xs font-black text-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Choose Video File from Device</span>
            </button>
          </div>
        </div>
      )}

      {/* Microphone notice or live recording bar */}
      {micError && (
        <div className="px-4 py-2 bg-rose-950/60 border-t border-rose-500/30 text-rose-200 text-xs flex items-center justify-between shrink-0">
          <span>{micError}</span>
          <button onClick={() => setMicError(null)} className="text-rose-300 hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isRecording && (
        <div className="px-4 py-2.5 bg-red-950/40 border-t border-red-500/30 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-red-300">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span>Recording Voice Note · {formatDuration(recordingSeconds)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelRecording}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-neutral-300 text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              onClick={handleStopAndSendRecording}
              className="px-3 py-1 bg-[#ffce00] hover:bg-[#ebd200] text-black text-xs font-black rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-black" />
              <span>Send</span>
            </button>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 4. QUICK TAPS & MEDIA ACCESS BAR */}
      {/* ============================================================ */}
      <div className="px-4 py-2 bg-[#18181b]/90 border-t border-white/5 flex items-center gap-1.5 overflow-x-auto shrink-0">
        <span className="text-[11px] text-neutral-400 font-bold mr-1 shrink-0">Tap:</span>
        <button
          onClick={() => onSendTap(profile, 'flame')}
          className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
        >
          <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500" />
          <span>Flame</span>
        </button>
        <button
          onClick={() => onSendTap(profile, 'devil')}
          className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
        >
          <span>😈 Looking</span>
        </button>
        <button
          onClick={() => onSendTap(profile, 'wave')}
          className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
        >
          <span>👋 Wave</span>
        </button>
        <button
          onClick={() => onSendTap(profile, 'coffee')}
          className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
        >
          <span>☕ Coffee</span>
        </button>

        {/* Media Buttons on Right */}
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => {
              setShowImagePicker(!showImagePicker);
              setShowVideoPicker(false);
            }}
            className={`p-1.5 rounded-lg border transition-colors flex items-center gap-1 text-xs font-bold cursor-pointer ${
              showImagePicker
                ? 'bg-[#ffce00] text-black border-[#ffce00]'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-neutral-300 hover:text-white'
            }`}
            title="Share photo"
          >
            <ImageIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Photo</span>
          </button>

          <button
            onClick={() => {
              setShowVideoPicker(!showVideoPicker);
              setShowImagePicker(false);
            }}
            className={`p-1.5 rounded-lg border transition-colors flex items-center gap-1 text-xs font-bold cursor-pointer ${
              showVideoPicker
                ? 'bg-[#ffce00] text-black border-[#ffce00]'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-neutral-300 hover:text-white'
            }`}
            title="Share video clip"
          >
            <Video className="w-4 h-4" />
            <span className="hidden sm:inline">Video</span>
          </button>

          <button
            type="button"
            onClick={isRecording ? handleStopAndSendRecording : handleStartRecording}
            className={`p-1.5 border rounded-lg transition-colors cursor-pointer ${
              isRecording
                ? 'bg-red-600 text-white border-red-500 animate-pulse'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-neutral-300 hover:text-white'
            }`}
            title={isRecording ? 'Stop & send voice note' : 'Record voice note'}
          >
            <Mic className="w-4 h-4" />
          </button>

          <button
            onClick={() => onSendLocation(profile.id)}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-neutral-300 hover:text-white transition-colors cursor-pointer"
            title="Send current location pin"
          >
            <MapPin className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 5. MESSAGE INPUT FORM */}
      {/* ============================================================ */}
      <form onSubmit={handleSend} className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#141416] border-t border-white/10 flex items-center gap-2 shrink-0">
        <input
          type="text"
          value={inputText}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={`Message ${profile.name}...`}
          className="flex-1 bg-black/40 text-white placeholder-neutral-500 text-sm px-4 py-2.5 rounded-xl border border-white/10 focus:outline-none focus:border-[#ffce00] transition-colors"
        />

        <button
          type="submit"
          disabled={!inputText.trim()}
          className="px-4 py-2.5 bg-[#ffce00] disabled:bg-neutral-800 disabled:text-neutral-600 text-black rounded-xl font-black text-xs transition-all disabled:opacity-50 hover:bg-[#e6ba00] active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
          aria-label="Send"
        >
          <span>Send</span>
          <Send className="w-3.5 h-3.5 fill-current" />
        </button>
      </form>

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
    </div>
  );
};
