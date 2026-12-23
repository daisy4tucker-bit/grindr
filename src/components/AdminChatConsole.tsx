import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Shield,
  Send,
  Flame,
  Image as ImageIcon,
  Video,
  Eye,
  EyeOff,
  MapPin,
  Check,
  CheckCheck,
  AlertCircle,
  Smartphone,
  ExternalLink,
  User,
  Clock,
  X,
  Sparkles,
  MessageSquare,
  Flag,
  KeyRound,
  Copy,
  Trash2,
  Lock,
  ShieldCheck,
  ShieldAlert,
  LogOut,
  Radio,
  UserCheck,
  ToggleLeft,
  ToggleRight,
  Settings,
  Search,
  CheckCircle2,
  Bookmark,
  Mic,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Bell,
  Cloud,
  Edit3,
  Users,
  ArrowLeft,
  Plus,
  Zap,
  Globe,
  Headphones,
  QrCode,
  Download,
} from 'lucide-react';
import {
  Profile,
  ChatMessage,
  Conversation,
  TapType,
  ProfileReport,
  SignInRecord,
  AvailabilityStatus,
  LeadBookingStage,
} from '../types';
import {
  CUSTOMER_SERVICE_PROFILE,
  CUSTOMER_SERVICE_PROFILE_ID,
} from '../data/customerService';
import {
  broadcastChatEvent,
  subscribeToChatEvents,
  syncProviderStatusesToServer,
  parseConversationId,
  buildConversationId,
  fetchAdminAuthStatus,
  setupAdminPasscode,
  loginAdminPasscode,
  loginAdminWithGoogle,
  changeAdminPasscode,
  logoutAdminPasscode,
  getAdminAuthToken,
  setFirebaseAdminIdToken,
  subscribeAdminAuthChange,
  fetchTelegramBridgeStatus,
  saveTelegramBridgeConfig,
  detectTelegramBridgeChats,
  sendTelegramBridgeTest,
  testTelegramTranslationBridge,
  TelegramBridgeStatus,
  TelegramQuickPreset,
  TranslationBridgeTestResult,
} from '../utils/chatSync';
import { getConversationRecencyScore, sortMessagesByTime } from '../utils/timeUtils';
import {
  createConfiguredMediaRecorder,
  finalizeRecordedAudioDataUrl,
  formatVoiceDuration,
  startVoicePlayback,
  VoicePlaybackHandle,
} from '../utils/voiceAudio';
import {
  getSoundAlertsEnabled,
  setSoundAlertsEnabled,
  playMessageChime,
  playLoginAlertChime,
  updateDocumentTitleBadge,
  requestDesktopNotificationPermission,
  sendDesktopNotification,
} from '../utils/adminAlerts';
import { AdminProfileEditor } from './AdminProfileEditor';
import { FormattedMessageText } from './FormattedMessageText';
import {
  QrCodeGraphic,
  downloadQrPngCard,
  getDefaultWebUrl,
  LIVE_WEB_URL,
} from './WebQrCodeModal';
import { LinkSharePreview } from './LinkSharePreview';
import { buildPartnerShareUrl, buildPartnerHtmlSnippet } from '../utils/referralTracking';
import {
  auth,
  ADMIN_EMAIL,
  isVerifiedAdminUser,
  signInAdminWithGoogle,
  signOutFirebase,
  onAuthStateChanged,
} from '../lib/firebase';
import {
  saveProfileToFirestore,
  saveConversationToFirestore,
  saveSignInRecordToFirestore,
  saveReportToFirestore,
  saveProviderStatusesToFirestore,
  saveTelegramPresetsToFirestore,
  fetchTelegramPresetsFromFirestore,
  fetchAllAdminConversationsFromFirestore,
  fetchPublicProfilesFromFirestore,
} from '../services/firestoreSync';
import type { User as FirebaseUser } from 'firebase/auth';

export type ProviderStatus = AvailabilityStatus;

interface AdminChatConsoleProps {
  profiles: Profile[];
  conversations: Record<string, Conversation>;
  onSendMessageAsEscort: (
    profileId: string,
    text: string,
    options?: Partial<ChatMessage>,
    visitorId?: string,
    conversationId?: string
  ) => void;
  onSendTapAsEscort: (
    profile: Profile,
    tap: TapType,
    visitorId?: string,
    conversationId?: string
  ) => void;
  onSendMediaAsEscort: (
    profileId: string,
    mediaType: 'image' | 'video',
    url: string,
    isExpiring?: boolean,
    caption?: string,
    visitorId?: string,
    conversationId?: string
  ) => void;
  onMarkConversationAsRead?: (
    profileId: string,
    byRole: 'visitor' | 'escort',
    visitorId?: string,
    conversationId?: string
  ) => void;
  onUpdateConversationMeta?: (
    conversationId: string,
    visitorId: string,
    profileId: string,
    updates: { leadStage?: LeadBookingStage; adminNotes?: string }
  ) => void;
  onSaveProfile: (profile: Profile) => void;
  onDeleteProfile: (profileId: string) => void;
  onUpdateAvailability: (profileId: string, status: AvailabilityStatus) => void;
  onUpdateAllAvailability: (status: AvailabilityStatus) => void;
  onHydrateCloudState?: (data: {
    conversations?: Record<string, Conversation>;
    profiles?: Profile[];
  }) => void;
  reports?: ProfileReport[];
  onResolveReport?: (reportId: string) => void;
  signInRecords?: SignInRecord[];
  onDeleteSignInRecord?: (id: string) => void;
  onClearSignInRecords?: () => void;
  onClose: () => void;
  onSwitchToVisitorView: (profile?: Profile) => void;
}

const DEFAULT_CANNED_REPLIES = [
  "Hi honey! I'm currently in session with a client, but I am free to take your appointment from 8:00 PM tonight. Would that work?",
  'Rates are $250/hr for full body relaxation & therapeutic massage in a private, clean, and luxury setting.',
  'Incall is available in a private luxury setting with easy parking. Outcall is also available with travel fee. Which do you prefer?',
  "I'm available right now! Send me a message when you are on your way.",
  'Please send your location and estimated arrival time so I can reserve your slot.',
  'Deposit is required to lock in the outcall reservation. Ready to confirm?',
  "Can't wait to meet you! Sending you my private photos right now 😉",
];

interface ThreadListItem {
  key: string;
  conversationId: string;
  visitorId: string;
  visitorLabel: string;
  profile: Profile;
  conv?: Conversation;
  hasConversation: boolean;
}

export const AdminChatConsole: React.FC<AdminChatConsoleProps> = ({
  profiles,
  conversations,
  onSendMessageAsEscort,
  onSendTapAsEscort,
  onSendMediaAsEscort,
  onMarkConversationAsRead,
  onUpdateConversationMeta,
  onSaveProfile,
  onDeleteProfile,
  onUpdateAvailability,
  onUpdateAllAvailability,
  onHydrateCloudState,
  reports = [],
  onResolveReport,
  signInRecords = [],
  onDeleteSignInRecord,
  onClearSignInRecords,
  onClose,
  onSwitchToVisitorView,
}) => {
  // -------------------------------------------------------------
  // 1. SERVER-ENFORCED AUTHENTICATION GATE STATE (In-Memory Token)
  // -------------------------------------------------------------
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() =>
    Boolean(getAdminAuthToken())
  );
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [authNeedsSetup, setAuthNeedsSetup] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isPasswordRevealed, setIsPasswordRevealed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const unsubAuth = subscribeAdminAuthChange((authed) => {
      if (!cancelled) {
        setIsAuthenticated(authed);
      }
    });
    fetchAdminAuthStatus().then(async (status) => {
      if (cancelled) return;
      if (status) {
        setAuthNeedsSetup(!status.configured);
        if (status.authenticated && getAdminAuthToken()) {
          setIsAuthenticated(true);
          setAuthChecking(false);
          return;
        }
      }
      if (!getAdminAuthToken() && isVerifiedAdminUser(auth.currentUser)) {
        try {
          const idToken = await auth.currentUser!.getIdToken();
          const googleRes = await loginAdminWithGoogle(idToken);
          if (!cancelled && googleRes.ok) {
            setIsAuthenticated(true);
          }
        } catch {
          /* ignore */
        }
      }
      if (!cancelled) setAuthChecking(false);
    });
    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, []);

  // Firebase Google Admin Cloud Sync state
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<string | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      if (isVerifiedAdminUser(u)) {
        void u!.getIdToken().then((tok) => setFirebaseAdminIdToken(tok)).catch(() => {});
      } else {
        setFirebaseAdminIdToken('');
      }
    });
    return () => unsub();
  }, []);

  const isCloudAdminConnected = isVerifiedAdminUser(firebaseUser);

  // Settings: change password & link feedback
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [passwordChangeBusy, setPasswordChangeBusy] = useState(false);
  const [passwordChangeSuccess, setPasswordChangeSuccess] = useState(false);
  const [passwordChangeError, setPasswordChangeError] = useState<string | null>(null);
  const [copiedAdminLink, setCopiedAdminLink] = useState(false);
  const [qrDestMode, setQrDestMode] = useState<'live' | 'current'>('live');
  const [copiedVisitorQrUrl, setCopiedVisitorQrUrl] = useState(false);
  const [downloadedVisitorQr, setDownloadedVisitorQr] = useState(false);
  const [partnerSource, setPartnerSource] = useState('directory');
  const [partnerCampaign, setPartnerCampaign] = useState('');
  const [partnerSponsored, setPartnerSponsored] = useState(false);
  const [copiedPartnerHtml, setCopiedPartnerHtml] = useState(false);

  // Sound & Desktop Alerts state
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getSoundAlertsEnabled());
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  // Telegram Remote Reply Bridge state
  const [tgStatus, setTgStatus] = useState<TelegramBridgeStatus | null>(null);
  const [tgTokenInput, setTgTokenInput] = useState('');
  const [tgChatIdInput, setTgChatIdInput] = useState('');
  const [tgEnabled, setTgEnabled] = useState(true);
  const [tgForwardMessages, setTgForwardMessages] = useState(true);
  const [tgForwardSignIns, setTgForwardSignIns] = useState(true);
  const [tgForwardReports, setTgForwardReports] = useState(true);
  const [tgPresets, setTgPresets] = useState<TelegramQuickPreset[]>([]);
  const [tgAutoWelcomeEnabled, setTgAutoWelcomeEnabled] = useState(false);
  const [tgAutoWelcomeMsg, setTgAutoWelcomeMsg] = useState(
    'Hey! Thanks for reaching out to {name} 😊 how may I serve you?'
  );
  const tgPresetsDirtyRef = useRef(false);
  const [tgHasUnsavedChanges, setTgHasUnsavedChanges] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgFeedback, setTgFeedback] = useState<string | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgTestTranslationBusy, setTgTestTranslationBusy] = useState(false);
  const [tgTestTranslationResult, setTgTestTranslationResult] =
    useState<TranslationBridgeTestResult | null>(null);

  // -------------------------------------------------------------
  // 2. PROVIDER AVAILABILITY & DISPATCH STATE
  // -------------------------------------------------------------
  const providerStatuses = useMemo(() => {
    const map: Record<string, AvailabilityStatus> = {};
    profiles.forEach((p) => {
      map[p.id] = p.availabilityStatus || (p.isOnline ? 'available' : 'offline');
    });
    return map;
  }, [profiles]);

  const [autoTakeoverAway, setAutoTakeoverAway] = useState<boolean>(() => {
    try {
      return localStorage.getItem('grindr_auto_takeover_away') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('grindr_auto_takeover_away', String(autoTakeoverAway));
    } catch {
      /* ignore */
    }
  }, [autoTakeoverAway]);

  // Canned quick replies
  const [customCannedReplies, setCustomCannedReplies] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('grindr_admin_canned_replies');
      if (saved) return JSON.parse(saved);
    } catch {
      /* ignore */
    }
    return DEFAULT_CANNED_REPLIES;
  });

  const [newCannedInput, setNewCannedInput] = useState('');

  // -------------------------------------------------------------
  // 3. WORKSPACE NAVIGATION & PER-VISITOR THREAD SELECTION
  // -------------------------------------------------------------
  const [mainTab, setMainTab] = useState<
    'chats' | 'profiles' | 'roster' | 'logins' | 'reports' | 'settings'
  >('chats');
  const [mobileChatView, setMobileChatView] = useState<'list' | 'chat'>('list');
  const [showMobileIntel, setShowMobileIntel] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'active' | 'unread' | 'female' | 'massage' | 'escorts' | 'gay'
  >('all');
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  // Pick initial active conversationId (newest visitor thread first, or fallback profile)
  const [selectedThreadKey, setSelectedThreadKey] = useState<string>(() => {
    let bestKey = '';
    let bestScore = -1;
    for (const [cid, conv] of Object.entries(conversations)) {
      const score = getConversationRecencyScore(conv);
      if (score > bestScore) {
        bestScore = score;
        bestKey = cid;
      }
    }
    if (bestKey) return bestKey;
    const firstId = profiles[0]?.id || 'derek-muscular';
    return buildConversationId('visitor_default', firstId);
  });

  const [adminReplyText, setAdminReplyText] = useState('');
  const [activeMediaTab, setActiveMediaTab] = useState<'none' | 'photo' | 'video' | 'canned'>('none');
  const [isExpiringMedia, setIsExpiringMedia] = useState(false);
  const [mediaCaption, setMediaCaption] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [liveSyncPulse, setLiveSyncPulse] = useState(false);

  // Voice note recording & playback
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

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
      if (audioPlayerRef.current) {
        audioPlayerRef.current.stop();
        audioPlayerRef.current = null;
      }
      createdObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      createdObjectUrlsRef.current = [];
    };
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const [clientTypingMap, setClientTypingMap] = useState<Record<string, boolean>>({});

  // Helper to compute unread messages from visitor for admin
  const getAdminUnreadCount = (conv?: Conversation): number => {
    if (!conv) return 0;
    const msgs = Array.isArray(conv.messages) ? conv.messages : [];
    const unreadVisitorMsgs = msgs.filter((m) => m.senderId === 'me' && !m.readByAdmin).length;
    return Math.max(unreadVisitorMsgs, conv.adminUnreadCount || 0);
  };

  // Derive active thread details
  const parsedSelected = parseConversationId(selectedThreadKey);
  const activeConvObj = conversations[selectedThreadKey];
  const selectedProfileId = activeConvObj?.profileId || parsedSelected.profileId;
  const selectedVisitorId = activeConvObj?.visitorId || parsedSelected.visitorId;
  const selectedProfile =
    selectedProfileId === CUSTOMER_SERVICE_PROFILE_ID
      ? CUSTOMER_SERVICE_PROFILE
      : profiles.find((p) => p.id === selectedProfileId) || profiles[0];
  const selectedVisitorLabel =
    activeConvObj?.visitorLabel ||
    (selectedVisitorId === 'visitor_default'
      ? 'Default Session'
      : `Visitor #${selectedVisitorId.slice(-4).toUpperCase()}`);

  const currentConversation: Conversation = {
    conversationId: selectedThreadKey,
    visitorId: selectedVisitorId,
    visitorLabel: selectedVisitorLabel,
    visitorLanguage: activeConvObj?.visitorLanguage,
    visitorLanguageName: activeConvObj?.visitorLanguageName,
    profileId: selectedProfile?.id || selectedProfileId,
    unreadCount: activeConvObj?.unreadCount || 0,
    adminUnreadCount: activeConvObj?.adminUnreadCount || 0,
    leadStage: activeConvObj?.leadStage || 'inquiry',
    adminNotes: activeConvObj?.adminNotes || '',
    lastMessage: activeConvObj?.lastMessage || {
      id: '0',
      senderId: 'me',
      text: '',
      timestamp: '',
      read: true,
    },
    messages: sortMessagesByTime(
      Array.isArray(activeConvObj?.messages) ? activeConvObj.messages : []
    ),
  };

  // Match SignInRecord for this visitorId (or fallback to most recent if visitor_default)
  const matchedSignInRecord = useMemo(() => {
    if (selectedVisitorId && selectedVisitorId !== 'visitor_default') {
      const exact = signInRecords.find((r) => r.visitorId === selectedVisitorId);
      if (exact) return exact;
    }
    return undefined;
  }, [signInRecords, selectedVisitorId]);

  // Build unified multi-visitor thread list
  const threadList = useMemo<ThreadListItem[]>(() => {
    const items: ThreadListItem[] = [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    profileMap.set(CUSTOMER_SERVICE_PROFILE_ID, CUSTOMER_SERVICE_PROFILE);
    const profilesWithThreads = new Set<string>();

    // 1. Add every real visitor conversation thread
    for (const [cid, conv] of Object.entries(conversations)) {
      const prof = profileMap.get(conv.profileId);
      if (!prof) continue;
      const hasMsgs = Array.isArray(conv.messages) && conv.messages.length > 0;
      if (!hasMsgs) continue;
      profilesWithThreads.add(prof.id);
      const vid = conv.visitorId || parseConversationId(cid).visitorId;
      items.push({
        key: cid,
        conversationId: cid,
        visitorId: vid,
        visitorLabel:
          conv.visitorLabel || `Visitor #${vid.slice(-4).toUpperCase()}`,
        profile: prof,
        conv,
        hasConversation: true,
      });
    }

    // 2. Also include roster profiles (and Customer Service desk) without an active conversation yet so Admin can preview/initiate
    for (const prof of [CUSTOMER_SERVICE_PROFILE, ...profiles]) {
      const cid = buildConversationId('visitor_default', prof.id);
      if (!conversations[cid] && !profilesWithThreads.has(prof.id)) {
        items.push({
          key: cid,
          conversationId: cid,
          visitorId: 'visitor_default',
          visitorLabel: prof.id === CUSTOMER_SERVICE_PROFILE_ID ? 'Support Desk' : 'Roster Escort',
          profile: prof,
          conv: undefined,
          hasConversation: false,
        });
      }
    }

    const filtered = items.filter((item) => {
      const p = item.profile;
      if (categoryFilter === 'active' && !item.hasConversation) return false;
      if (categoryFilter === 'unread' && getAdminUnreadCount(item.conv) <= 0) return false;
      if (categoryFilter === 'female' && !p.tribes.includes('Female Escort')) return false;
      if (categoryFilter === 'massage' && !p.tribes.includes('Massage Therapist')) return false;
      if (categoryFilter === 'escorts' && !p.tribes.includes('Trans')) return false;
      if (
        categoryFilter === 'gay' &&
        (p.tribes.includes('Female Escort') ||
          p.tribes.includes('Trans') ||
          p.tribes.includes('Massage Therapist'))
      ) {
        return false;
      }

      if (chatSearchQuery.trim()) {
        const q = chatSearchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          item.visitorLabel.toLowerCase().includes(q) ||
          (item.conv?.lastMessage?.text || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return filtered.sort((a, b) => {
      const scoreA = getConversationRecencyScore(a.conv);
      const scoreB = getConversationRecencyScore(b.conv);
      if (scoreA !== scoreB) return scoreB - scoreA;
      const unreadA = getAdminUnreadCount(a.conv);
      const unreadB = getAdminUnreadCount(b.conv);
      if (unreadA !== unreadB) return unreadB - unreadA;
      return a.profile.name.localeCompare(b.profile.name);
    });
  }, [profiles, conversations, categoryFilter, chatSearchQuery]);

  // Overall counts
  const totalUnreadAcrossAll = useMemo(() => {
    return Object.values(conversations).reduce((sum, c) => sum + getAdminUnreadCount(c), 0);
  }, [conversations]);

  const activeThreadsCount = useMemo(() => {
    return Object.values(conversations).filter(
      (c) => getConversationRecencyScore(c) > 0
    ).length;
  }, [conversations]);

  const offlineCount = useMemo(
    () => profiles.filter((p) => (p.availabilityStatus || 'available') === 'offline').length,
    [profiles]
  );
  const inSessionCount = useMemo(
    () => profiles.filter((p) => p.availabilityStatus === 'in_session').length,
    [profiles]
  );
  const onlineCount = useMemo(
    () =>
      profiles.filter(
        (p) => (p.availabilityStatus || (p.isOnline ? 'available' : 'offline')) === 'available'
      ).length,
    [profiles]
  );

  // Update browser tab title badge whenever unread count changes
  useEffect(() => {
    updateDocumentTitleBadge(totalUnreadAcrossAll, isAuthenticated);
    return () => {
      updateDocumentTitleBadge(0, false);
    };
  }, [totalUnreadAcrossAll, isAuthenticated]);

  // Scroll to bottom when conversation updates
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentConversation.messages.length, selectedThreadKey]);

  // Auto mark visitor messages read when admin has conversation open
  useEffect(() => {
    if (
      onMarkConversationAsRead &&
      selectedProfile &&
      isAuthenticated &&
      mainTab === 'chats'
    ) {
      const hasUnreadFromClient =
        getAdminUnreadCount(activeConvObj) > 0 ||
        currentConversation.messages.some((m) => m.senderId === 'me' && !m.readByAdmin);
      if (hasUnreadFromClient) {
        onMarkConversationAsRead(
          selectedProfile.id,
          'escort',
          selectedVisitorId,
          selectedThreadKey
        );
      }
    }
  }, [
    selectedThreadKey,
    currentConversation.messages.length,
    isAuthenticated,
    mainTab,
  ]);

  // Real-time sound, typing, and notification alerts
  useEffect(() => {
    const unsub = subscribeToChatEvents((event) => {
      setLiveSyncPulse(true);
      setTimeout(() => setLiveSyncPulse(false), 800);

      if (event.type === 'TYPING' && event.profileId && event.senderRole === 'visitor') {
        const key =
          event.conversationId ||
          buildConversationId(event.visitorId || 'visitor_default', event.profileId);
        setClientTypingMap((prev) => ({
          ...prev,
          [key]: Boolean(event.isTyping),
        }));
      } else if (
        isAuthenticated &&
        event.type === 'NEW_MESSAGE' &&
        event.senderRole === 'visitor' &&
        event.message
      ) {
        if (soundEnabled) {
          playMessageChime();
        }
        const escortName =
          event.profileId === CUSTOMER_SERVICE_PROFILE_ID
            ? CUSTOMER_SERVICE_PROFILE.name
            : profiles.find((p) => p.id === event.profileId)?.name || 'Provider';
        const vLabel = event.visitorLabel || 'Visitor';
        sendDesktopNotification(
          `New message for ${escortName}`,
          `${vLabel}: ${event.message.text || 'Sent media / tap'}`
        );
      } else if (isAuthenticated && event.type === 'SIGN_IN' && event.signInRecord) {
        if (soundEnabled) {
          playLoginAlertChime();
        }
        sendDesktopNotification(
          'New Visitor Sign-In',
          `${event.signInRecord.name} (${event.signInRecord.emailOrPhone})`
        );
      }
    });
    return () => unsub();
  }, [isAuthenticated, soundEnabled, profiles]);

  // -------------------------------------------------------------
  // GOOGLE CLOUD FIRESTORE SYNC HANDLERS
  // -------------------------------------------------------------
  const handleConnectGoogleCloud = async () => {
    setCloudSyncError(null);
    setCloudSyncStatus(null);
    setCloudSyncBusy(true);
    try {
      const user = await signInAdminWithGoogle();
      if (!isVerifiedAdminUser(user)) {
        setCloudSyncError(
          `Signed in as ${user.email}, but only ${ADMIN_EMAIL} is authorized as Admin.`
        );
        await signOutFirebase();
        setCloudSyncBusy(false);
        return;
      }
      await handleFullCloudSync();
    } catch (err) {
      setCloudSyncError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setCloudSyncBusy(false);
    }
  };

  const handleFullCloudSync = async () => {
    if (!isVerifiedAdminUser(auth.currentUser)) return;
    setCloudSyncBusy(true);
    setCloudSyncError(null);
    try {
      // 1. Pull remote Firestore records first so nothing is overwritten
      const [remoteProfiles, remoteConvs, remoteTgPresets] = await Promise.all([
        fetchPublicProfilesFromFirestore(),
        fetchAllAdminConversationsFromFirestore(),
        fetchTelegramPresetsFromFirestore(),
      ]);

      const activePresetsToPush = tgPresets.length > 0 ? tgPresets : tgStatus?.quickPresets || [];

      // 2. Push local profiles, statuses, conversations, signIns, reports, and Telegram presets up to Firestore
      await Promise.all([
        ...profiles.map((p) => saveProfileToFirestore(p)),
        saveProviderStatusesToFirestore(providerStatuses),
        ...(activePresetsToPush.length > 0
          ? [
              saveTelegramPresetsToFirestore({
                quickPresets: activePresetsToPush,
                autoWelcomeEnabled: tgAutoWelcomeEnabled,
                autoWelcomeMessage: tgAutoWelcomeMsg,
              }),
            ]
          : []),
        ...Object.values(conversations)
          .filter((c) => Array.isArray(c.messages) && c.messages.length > 0)
          .map((c) => saveConversationToFirestore(c)),
        ...signInRecords.map((r) => saveSignInRecordToFirestore(r)),
        ...reports.map((rep) => saveReportToFirestore(rep)),
      ]);

      if (
        remoteTgPresets &&
        remoteTgPresets.quickPresets.length > 0 &&
        activePresetsToPush.length === 0
      ) {
        setTgPresets(remoteTgPresets.quickPresets);
        setTgAutoWelcomeEnabled(remoteTgPresets.autoWelcomeEnabled);
        if (remoteTgPresets.autoWelcomeMessage) {
          setTgAutoWelcomeMsg(remoteTgPresets.autoWelcomeMessage);
        }
      }

      // 3. Hydrate any missing cloud conversations/profiles back into app state
      if (onHydrateCloudState) {
        onHydrateCloudState({
          profiles: remoteProfiles.length > 0 ? remoteProfiles : undefined,
          conversations: Object.keys(remoteConvs).length > 0 ? remoteConvs : undefined,
        });
      }

      setCloudSyncStatus(`Synced cleanly at ${new Date().toLocaleTimeString()}`);
    } catch (err) {
      setCloudSyncError(
        err instanceof Error ? err.message : 'Firestore sync encountered an error.'
      );
    } finally {
      setCloudSyncBusy(false);
    }
  };

  // -------------------------------------------------------------
  // TELEGRAM REMOTE REPLY BRIDGE HANDLERS
  // -------------------------------------------------------------
  const applyTelegramStatus = (status: TelegramBridgeStatus | null, forcePresets = false) => {
    if (!status) return;
    setTgStatus(status);
    setTgChatIdInput((prev) => status.adminChatId || prev);
    setTgEnabled(status.enabled || Boolean(status.adminChatId && status.hasBotToken));
    setTgForwardMessages(status.forwardMessages);
    setTgForwardSignIns(status.forwardSignIns);
    setTgForwardReports(status.forwardReports);
    if (forcePresets || !tgPresetsDirtyRef.current) {
      if (Array.isArray(status.quickPresets)) {
        setTgPresets(status.quickPresets);
      }
      if (typeof status.autoWelcomeEnabled === 'boolean') {
        setTgAutoWelcomeEnabled(status.autoWelcomeEnabled);
      }
      if (typeof status.autoWelcomeMessage === 'string' && status.autoWelcomeMessage.trim()) {
        setTgAutoWelcomeMsg(status.autoWelcomeMessage);
      }
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const load = () => {
      fetchTelegramBridgeStatus().then((s) => {
        if (!cancelled && s) {
          applyTelegramStatus(s);
          if (!s.adminChatId && s.detectedChats.length > 0) {
            setTgChatIdInput((prev) => prev || s.detectedChats[0].chatId);
          }
        }
      });
    };
    load();

    // Auto-poll every 3s on settings tab while waiting for admin to send /start to the bot
    let intervalId: number | undefined;
    if (mainTab === 'settings' && (!tgStatus?.adminChatId || tgStatus?.polling)) {
      intervalId = window.setInterval(load, 3000);
    }
    return () => {
      cancelled = true;
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [isAuthenticated, mainTab, tgStatus?.adminChatId]);

  const handleSaveTelegramBridge = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setTgError(null);
    setTgFeedback(null);
    setTgBusy(true);
    try {
      const res = await saveTelegramBridgeConfig({
        botToken: tgTokenInput.trim() || undefined,
        adminChatId: tgChatIdInput.trim(),
        enabled: tgEnabled,
        forwardMessages: tgForwardMessages,
        forwardSignIns: tgForwardSignIns,
        forwardReports: tgForwardReports,
        quickPresets: tgPresets.length > 0 ? tgPresets : undefined,
        autoWelcomeEnabled: tgAutoWelcomeEnabled,
        autoWelcomeMessage: tgAutoWelcomeMsg.trim() || undefined,
      });
      if (!res.ok) {
        setTgError(res.error || 'Could not save Telegram settings.');
      } else if (res.status) {
        tgPresetsDirtyRef.current = false;
        setTgHasUnsavedChanges(false);
        applyTelegramStatus(res.status, true);
        setTgTokenInput('');

        if (isVerifiedAdminUser(auth.currentUser) && res.status.quickPresets) {
          void saveTelegramPresetsToFirestore({
            quickPresets: res.status.quickPresets,
            autoWelcomeEnabled: Boolean(res.status.autoWelcomeEnabled),
            autoWelcomeMessage: res.status.autoWelcomeMessage || tgAutoWelcomeMsg,
          }).catch(() => undefined);
        }

        setTgFeedback(
          res.status.botUsername
            ? `Saved! Updated @${res.status.botUsername} (${res.status.quickPresets?.length || 0} quick-reply presets & Auto-Welcome).`
            : 'Telegram settings, quick-reply presets & Auto-Welcome saved.'
        );
      }
    } finally {
      setTgBusy(false);
    }
  };

  const handleAddTelegramPreset = () => {
    if (tgPresets.length >= 12) return;
    tgPresetsDirtyRef.current = true;
    setTgHasUnsavedChanges(true);
    const idx = tgPresets.length + 1;
    setTgPresets((prev) => [
      ...prev,
      {
        id: `custom_${Date.now().toString(36).slice(-5)}`,
        label: `💬 Quick #${idx}`,
        message: 'Hi! {name} is available in {city}. Let me know when you want to book.',
        includePhoto: false,
        isExpiring: false,
      },
    ]);
  };

  const handleUpdateTelegramPreset = (id: string, patch: Partial<TelegramQuickPreset>) => {
    tgPresetsDirtyRef.current = true;
    setTgHasUnsavedChanges(true);
    setTgPresets((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleDeleteTelegramPreset = (id: string) => {
    if (tgPresets.length <= 1) return;
    tgPresetsDirtyRef.current = true;
    setTgHasUnsavedChanges(true);
    setTgPresets((prev) => prev.filter((p) => p.id !== id));
  };

  const handleDetectTelegramChat = async () => {
    setTgError(null);
    setTgFeedback(null);
    setTgBusy(true);
    try {
      if (tgTokenInput.trim()) {
        const saved = await saveTelegramBridgeConfig({
          botToken: tgTokenInput.trim(),
          adminChatId: tgChatIdInput.trim(),
          enabled: tgEnabled,
        });
        if (!saved.ok) {
          setTgError(saved.error || 'Invalid Bot Token.');
          setTgBusy(false);
          return;
        }
        setTgTokenInput('');
      }
      const res = await detectTelegramBridgeChats();
      if (!res.ok) {
        setTgError(res.error || 'Could not check Telegram chats.');
      } else if (res.status) {
        applyTelegramStatus(res.status);
        if (res.status.detectedChats.length > 0) {
          const newest = res.status.detectedChats[0];
          setTgChatIdInput(newest.chatId);
          setTgFeedback(
            `Detected "${newest.title}" (${newest.chatId}). Click Save & Connect Bot to lock it in.`
          );
        } else {
          setTgFeedback(
            res.status.botUsername
              ? `Open @${res.status.botUsername} in Telegram, send /start, then click Detect ID again.`
              : 'Send /start to your bot in Telegram, then click Detect ID again.'
          );
        }
      }
    } finally {
      setTgBusy(false);
    }
  };

  const handleSendTelegramTest = async () => {
    setTgError(null);
    setTgFeedback(null);
    setTgBusy(true);
    try {
      if (tgPresetsDirtyRef.current) {
        const saved = await saveTelegramBridgeConfig({
          botToken: tgTokenInput.trim() || undefined,
          adminChatId: tgChatIdInput.trim(),
          enabled: tgEnabled,
          forwardMessages: tgForwardMessages,
          forwardSignIns: tgForwardSignIns,
          forwardReports: tgForwardReports,
          quickPresets: tgPresets.length > 0 ? tgPresets : undefined,
          autoWelcomeEnabled: tgAutoWelcomeEnabled,
          autoWelcomeMessage: tgAutoWelcomeMsg.trim() || undefined,
        });
        if (saved.ok && saved.status) {
          tgPresetsDirtyRef.current = false;
          setTgHasUnsavedChanges(false);
          applyTelegramStatus(saved.status, true);
          if (isVerifiedAdminUser(auth.currentUser) && saved.status.quickPresets) {
            void saveTelegramPresetsToFirestore({
              quickPresets: saved.status.quickPresets,
              autoWelcomeEnabled: Boolean(saved.status.autoWelcomeEnabled),
              autoWelcomeMessage: saved.status.autoWelcomeMessage || tgAutoWelcomeMsg,
            }).catch(() => undefined);
          }
        }
      }
      const res = await sendTelegramBridgeTest();
      if (!res.ok) {
        setTgError(res.error || 'Test message failed.');
      } else {
        if (res.status) applyTelegramStatus(res.status);
        setTgFeedback('Test alert sent with your latest presets! Check Telegram.');
      }
    } finally {
      setTgBusy(false);
    }
  };

  const handleClearTelegramToken = async () => {
    setTgError(null);
    setTgFeedback(null);
    setTgBusy(true);
    try {
      const res = await saveTelegramBridgeConfig({
        clearToken: true,
        enabled: false,
      });
      if (res.ok && res.status) {
        applyTelegramStatus(res.status);
        setTgTokenInput('');
        setTgFeedback('Saved bot token cleared.');
      }
    } finally {
      setTgBusy(false);
    }
  };

  const handleTestTranslationBridge = async () => {
    setTgError(null);
    setTgTestTranslationBusy(true);
    setTgTestTranslationResult(null);
    try {
      const res = await testTelegramTranslationBridge();
      setTgTestTranslationResult(res);
      if (res.status) {
        applyTelegramStatus(res.status);
      }
      if (!res.ok) {
        setTgError(res.error || 'Non-English translation test failed.');
      } else {
        setTgFeedback(
          res.telegramDelivered
            ? 'Non-English translation test passed and sample alert delivered to Telegram.'
            : 'Non-English translation test completed cleanly.'
        );
      }
    } finally {
      setTgTestTranslationBusy(false);
    }
  };

  // -------------------------------------------------------------
  // AUTHENTICATION HANDLERS (Server-Enforced)
  // -------------------------------------------------------------
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const trimmed = loginPassword.trim();
    if (!trimmed) {
      setLoginError('Please enter your operator passcode.');
      return;
    }
    if (authNeedsSetup && trimmed.length < 8) {
      setLoginError('New admin passcode must be at least 8 characters long.');
      return;
    }

    setAuthBusy(true);
    try {
      const res = authNeedsSetup
        ? await setupAdminPasscode(trimmed)
        : await loginAdminPasscode(trimmed);

      if (res.ok && res.token) {
        setAuthNeedsSetup(false);
        setIsAuthenticated(true);
        setLoginPassword('');
      } else {
        if ('needsSetup' in res && res.needsSetup) {
          setAuthNeedsSetup(true);
        }
        setLoginError(res.error || 'Invalid Administrator Passcode. Access denied.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setLoginError(null);
    setAuthBusy(true);
    try {
      const user = await signInAdminWithGoogle();
      if (!isVerifiedAdminUser(user)) {
        await signOutFirebase();
        setLoginError(
          `Signed in as ${user.email || 'unknown'}, but only ${ADMIN_EMAIL} is authorized as Admin.`
        );
        return;
      }
      const idToken = await user.getIdToken();
      const res = await loginAdminWithGoogle(idToken);
      if (res.ok && res.token) {
        setIsAuthenticated(true);
        setLoginPassword('');
      } else {
        setLoginError(res.error || 'Google Admin verification failed.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (msg.includes('unauthorized-domain')) {
        setLoginError(
          `Domain not authorized in Firebase Auth yet. Add ${window.location.hostname} in Firebase Authentication > Authorized domains, or sign in with ADMIN_PASSCODE.`
        );
      } else {
        setLoginError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogout = () => {
    void logoutAdminPasscode();
    setIsAuthenticated(false);
    onClose();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordChangeError(null);
    setPasswordChangeSuccess(false);
    const currentVal = currentPasswordInput.trim();
    const nextVal = newPasswordInput.trim();
    if (!currentVal) {
      setPasswordChangeError('Enter your current passcode first.');
      return;
    }
    if (nextVal.length < 8 || nextVal.length > 128) {
      setPasswordChangeError('New passcode must be between 8 and 128 characters.');
      return;
    }

    setPasswordChangeBusy(true);
    try {
      const res = await changeAdminPasscode(currentVal, nextVal);
      if (res.ok) {
        setCurrentPasswordInput('');
        setNewPasswordInput('');
        setPasswordChangeSuccess(true);
        setTimeout(() => setPasswordChangeSuccess(false), 3000);
      } else {
        setPasswordChangeError(res.error || 'Could not update passcode.');
      }
    } finally {
      setPasswordChangeBusy(false);
    }
  };

  // -------------------------------------------------------------
  // CHAT REPLY DISPATCH HANDLERS (Scoped to selected visitorId!)
  // -------------------------------------------------------------
  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminReplyText.trim() || !selectedProfile) return;
    const text = adminReplyText.trim();
    setAdminReplyText('');

    broadcastChatEvent({
      type: 'TYPING',
      conversationId: selectedThreadKey,
      visitorId: selectedVisitorId,
      profileId: selectedProfile.id,
      senderRole: 'escort',
      isTyping: false,
    });

    onSendMessageAsEscort(
      selectedProfile.id,
      text,
      { senderId: selectedProfile.id },
      selectedVisitorId,
      selectedThreadKey
    );
  };

  const handleSendQuickCanned = (phrase: string) => {
    if (!selectedProfile) return;
    onSendMessageAsEscort(
      selectedProfile.id,
      phrase,
      { senderId: selectedProfile.id },
      selectedVisitorId,
      selectedThreadKey
    );
    setActiveMediaTab('none');
  };

  const handleAddCustomCanned = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCannedInput.trim()) return;
    const updated = [...customCannedReplies, newCannedInput.trim()];
    setCustomCannedReplies(updated);
    try {
      localStorage.setItem('grindr_admin_canned_replies', JSON.stringify(updated));
    } catch {
      /* ignore */
    }
    setNewCannedInput('');
  };

  const handleDeleteCanned = (idx: number) => {
    const updated = customCannedReplies.filter((_, i) => i !== idx);
    setCustomCannedReplies(updated);
    try {
      localStorage.setItem('grindr_admin_canned_replies', JSON.stringify(updated));
    } catch {
      /* ignore */
    }
  };

  const formatDurationStr = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleStartAdminRecording = async () => {
    setMicError(null);
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError('Voice recording is not supported in this browser.');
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
      setMicError('Microphone permission is required to record a voice note.');
    }
  };

  const handleStopAndSendAdminRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive' || !selectedProfile) return;

    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const durationStr = formatVoiceDuration(Math.max(1, recordingSecondsRef.current));
    const targetId = selectedProfile.id;
    const targetVid = selectedVisitorId;
    const targetCid = selectedThreadKey;

    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      const recordedMime = recorder.mimeType || 'audio/mp4';
      const chunksSnapshot = [...audioChunksRef.current];
      audioChunksRef.current = [];
      void finalizeRecordedAudioDataUrl(chunksSnapshot, recordedMime).then((audioDataUrl) => {
        if (audioDataUrl) {
          onSendMessageAsEscort(
            targetId,
            `Voice note (${durationStr})`,
            {
              senderId: targetId,
              mediaType: 'audio',
              isAudio: true,
              audioUrl: audioDataUrl,
              audioDuration: durationStr,
            },
            targetVid,
            targetCid
          );
        } else {
          setMicError('No audio was captured. Please hold a moment longer and try again.');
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

  const handleCancelAdminRecording = () => {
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

  const handleTogglePlayAdminAudio = (msg: ChatMessage) => {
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
        setMicError(reason);
      },
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'video') => {
    const file = e.target.files?.[0];
    if (!file || !selectedProfile) return;

    if (type === 'image') {
      const reader = new FileReader();
      reader.onload = (event) => {
        const url = event.target?.result as string;
        if (url) {
          onSendMediaAsEscort(
            selectedProfile.id,
            'image',
            url,
            isExpiringMedia,
            mediaCaption.trim() || (isExpiringMedia ? 'View-Once Photo (10s)' : 'Photo from Provider'),
            selectedVisitorId,
            selectedThreadKey
          );
          setActiveMediaTab('none');
          setMediaCaption('');
          setIsExpiringMedia(false);
        }
      };
      reader.readAsDataURL(file);
    } else {
      const videoUrl = URL.createObjectURL(file);
      createdObjectUrlsRef.current.push(videoUrl);
      onSendMediaAsEscort(
        selectedProfile.id,
        'video',
        videoUrl,
        isExpiringMedia,
        mediaCaption.trim() || (isExpiringMedia ? 'View-Once Video' : 'Video Clip'),
        selectedVisitorId,
        selectedThreadKey
      );
      setActiveMediaTab('none');
      setMediaCaption('');
      setIsExpiringMedia(false);
    }
  };

  const handleCopyCredentials = (text: string, id: string) => {
    if (navigator?.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSoundAlertsEnabled(next);
    if (next) {
      playMessageChime();
    }
  };

  const handleEnableBrowserNotifications = async () => {
    const res = await requestDesktopNotificationPermission();
    setNotifPermission(res);
  };

  // =============================================================
  // SCREEN 1: SECURED LOGIN GATE
  // =============================================================
  if (!isAuthenticated) {
    return (
      <div className="fixed inset-0 z-[60] bg-[#08080a] text-neutral-100 flex flex-col items-center justify-start sm:justify-center overflow-y-auto p-3 sm:p-4 select-none font-sans">
        <div className="w-full max-w-md bg-[#111116] border border-amber-500/30 rounded-3xl p-5 sm:p-8 shadow-2xl relative overflow-hidden backdrop-blur-xl my-auto">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-600 via-[#ffce00] to-amber-500" />

          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-neutral-400 hover:text-white rounded-full hover:bg-white/5 transition-colors cursor-pointer"
            title="Return to Public App"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="text-center mb-6">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500/20 to-[#ffce00]/10 border border-amber-500/40 flex items-center justify-center mx-auto mb-3 shadow-lg shadow-amber-500/10">
              <Shield className="w-8 h-8 text-[#ffce00]" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-400 text-[10px] font-black uppercase tracking-widest mb-2">
              <Lock className="w-3 h-3 text-amber-400" />
              <span>Restricted Agency Portal</span>
            </div>

            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              {authNeedsSetup ? 'Initialize Admin Passcode' : 'Admin Desk'}
            </h2>
            <p className="text-xs text-neutral-400 mt-1 max-w-xs mx-auto leading-relaxed">
              {authNeedsSetup
                ? 'Set a strong admin passcode (8+ characters) or sign in with your verified Google admin account.'
                : 'Authorized admin area to manage live profiles, visitor threads, and responses.'}
            </p>
          </div>

          <form onSubmit={handleAdminLogin} autoComplete="off" className="space-y-4">
            <div>
              <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 block mb-1.5">
                Admin Username / ID
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  name="operator-id"
                  autoComplete="off"
                  data-lpignore="true"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-10 py-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] transition-colors"
                  placeholder="admin"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 block mb-1.5">
                {authNeedsSetup ? 'Create Security Passcode (8+ chars)' : 'Master Security Passcode'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={isPasswordRevealed ? 'text' : 'password'}
                  name="admin-passcode-entry"
                  autoComplete="new-password"
                  data-lpignore="true"
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    setLoginError(null);
                  }}
                  className="w-full bg-black/60 border border-white/10 rounded-xl pl-10 pr-10 py-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] transition-colors font-mono"
                  placeholder="••••••••••••"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setIsPasswordRevealed(!isPasswordRevealed)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  title={isPasswordRevealed ? 'Hide passcode' : 'Show passcode'}
                >
                  {isPasswordRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy || authChecking}
              className="w-full py-3.5 bg-gradient-to-r from-amber-500 via-[#ffce00] to-amber-500 hover:brightness-110 active:scale-98 disabled:opacity-60 text-black font-black text-sm rounded-xl transition-all shadow-lg shadow-amber-500/20 cursor-pointer flex items-center justify-center gap-2 mt-2"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {authChecking
                  ? 'Checking Security Status...'
                  : authBusy
                  ? 'Verifying...'
                  : authNeedsSetup
                  ? 'Claim & Unlock Admin Desk'
                  : 'Unlock Admin Desk'}
              </span>
            </button>
          </form>

          <div className="relative my-4 flex items-center">
            <div className="flex-1 border-t border-white/10" />
            <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              or
            </span>
            <div className="flex-1 border-t border-white/10" />
          </div>

          <button
            type="button"
            onClick={handleGoogleAdminLogin}
            disabled={authBusy}
            className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/15 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>Sign in with Google ({ADMIN_EMAIL})</span>
          </button>

          <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between text-[11px] text-neutral-500">
            <span className="flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              <span>TLS 256-Bit Encrypted</span>
            </span>
            <button
              onClick={onClose}
              className="text-neutral-400 hover:text-white underline cursor-pointer"
            >
              Return to Public App
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentProviderStatus = selectedProfile
    ? selectedProfile.availabilityStatus || providerStatuses[selectedProfile.id] || 'available'
    : 'available';

  return (
    <div className="fixed inset-0 h-[100dvh] z-[60] bg-[#09090c] text-neutral-100 flex flex-col font-sans select-none overflow-hidden">
      {/* 1. TOP SECURE DISPATCH HEADER */}
      <header className={`${mobileChatView === 'chat' && mainTab === 'chats' ? 'hidden md:flex' : 'flex'} px-3 sm:px-4 py-2 sm:py-2.5 bg-[#121216] border-b border-white/10 items-center justify-between shrink-0 z-20 gap-2`}>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 bg-amber-500/15 border border-amber-500/40 rounded-xl shrink-0">
            <Shield className="w-4 h-4 text-[#ffce00]" />
            <span className="text-[11px] sm:text-xs font-black text-[#ffce00] uppercase tracking-wider whitespace-nowrap">
              Admin Desk
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-xl bg-black/40 border border-white/10 text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-extrabold text-[10px]">
              {onlineCount} Online{inSessionCount > 0 ? ` · ${inSessionCount} In Session` : ''}
              {offlineCount > 0 ? ` · ${offlineCount} Offline` : ''}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 text-xs text-neutral-400 pl-1">
            <Radio className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[11px]">Per-Visitor Isolation Active</span>
            {liveSyncPulse && (
              <span className="text-[9px] text-emerald-400 font-bold bg-emerald-400/15 px-1 py-0.2 rounded border border-emerald-400/30">
                SYNC
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Sound Alerts Toggle */}
          <button
            type="button"
            onClick={handleToggleSound}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              soundEnabled
                ? 'bg-[#ffce00]/15 text-[#ffce00] border-[#ffce00]/40'
                : 'bg-white/5 text-neutral-400 border-white/10'
            }`}
            title={soundEnabled ? 'Sound alerts enabled (click to mute)' : 'Sound alerts muted'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>

          {/* Desktop Notification Opt-in */}
          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={handleEnableBrowserNotifications}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-neutral-200 cursor-pointer"
              title="Enable browser desktop alerts when this tab is in the background"
            >
              <Bell className="w-3.5 h-3.5 text-[#ffce00]" />
              <span>Desktop Alerts</span>
            </button>
          )}

          {/* Telegram Bridge Status Pill */}
          <button
            type="button"
            onClick={() => setMainTab('settings')}
            className={`hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
              tgStatus?.connected
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
            }`}
            title="Configure Telegram Remote Reply Bridge"
          >
            <Send className="w-3.5 h-3.5 text-sky-400" />
            <span>{tgStatus?.connected ? 'Telegram Live' : 'Telegram'}</span>
          </button>

          {/* Cloud Status Pill */}
          <button
            type="button"
            onClick={() => setMainTab('settings')}
            className={`hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
              isCloudAdminConnected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>{isCloudAdminConnected ? 'Firestore Synced' : 'Connect Cloud'}</span>
          </button>

          <button
            onClick={() => setAutoTakeoverAway(!autoTakeoverAway)}
            className={`hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              autoTakeoverAway
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-white/5 text-neutral-400 border-white/10'
            }`}
          >
            {autoTakeoverAway ? (
              <ToggleRight className="w-4 h-4 text-emerald-400" />
            ) : (
              <ToggleLeft className="w-4 h-4 text-neutral-500" />
            )}
            <span>Auto-Proxy</span>
          </button>

          <button
            onClick={() => onSwitchToVisitorView(selectedProfile)}
            className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-white/10"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#ffce00]" />
            <span className="hidden sm:inline">Preview</span>
          </button>

          <button
            onClick={handleAdminLogout}
            className="px-3 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-red-400" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      {/* 2. SUB-NAVIGATION TOOLBAR */}
      <div className={`${mobileChatView === 'chat' && mainTab === 'chats' ? 'hidden md:flex' : 'flex'} bg-[#141419] border-b border-white/10 px-3 sm:px-4 py-1.5 items-center justify-between shrink-0 overflow-x-auto no-scrollbar`}>
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={() => setMainTab('chats')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'chats'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Live Chat Reply</span>
            {totalUnreadAcrossAll > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  mainTab === 'chats' ? 'bg-black text-[#ffce00]' : 'bg-[#ffce00] text-black'
                }`}
              >
                {totalUnreadAcrossAll}
              </span>
            )}
          </button>

          <button
            onClick={() => setMainTab('profiles')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'profiles'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Profile Manager</span>
            <span className="text-[10px] opacity-75 font-mono">({profiles.length})</span>
          </button>

          <button
            onClick={() => setMainTab('roster')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'roster'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Availability Roster</span>
          </button>

          <button
            onClick={() => setMainTab('logins')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'logins'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Captured Logins</span>
            {signInRecords.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  mainTab === 'logins' ? 'bg-black text-[#ffce00]' : 'bg-amber-400 text-black'
                }`}
              >
                {signInRecords.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setMainTab('reports')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'reports'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Reports</span>
            {reports.filter((r) => r.status === 'pending').length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[10px] font-black">
                {reports.filter((r) => r.status === 'pending').length}
              </span>
            )}
          </button>

          <button
            onClick={() => setMainTab('settings')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              mainTab === 'settings'
                ? 'bg-[#ffce00] text-black shadow-md'
                : 'text-neutral-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Security &amp; Cloud</span>
          </button>
        </div>

        <div className="hidden xl:flex items-center gap-2 text-xs text-neutral-400 font-medium shrink-0 pl-2">
          <span className="text-emerald-400 font-bold flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            Master Operator
          </span>
        </div>
      </div>

      {/* 3. MAIN WORKSPACE CONTENT */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {/* VIEW 1: LIVE CHAT REPLY WORKSTATION (MULTI-VISITOR THREADS) */}
        {mainTab === 'chats' && selectedProfile && (
          <>
            {/* COLUMN 1: VISITOR -> PROVIDER THREADS */}
            <aside
              className={`${
                mobileChatView === 'list' ? 'flex w-full' : 'hidden md:flex'
              } md:w-80 lg:w-96 border-r border-white/10 flex-col bg-[#0e0e12] shrink-0 min-h-0`}
            >
              <div className="p-2.5 border-b border-white/10 bg-black/40 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    placeholder="Search visitor or escort..."
                    className="w-full bg-black/50 border border-white/10 rounded-xl pl-8 pr-7 py-2 sm:py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  />
                  {chatSearchQuery && (
                    <button
                      onClick={() => setChatSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 text-xs">
                  {[
                    { id: 'all', label: `All (${threadList.length})` },
                    { id: 'active', label: `Active (${activeThreadsCount})` },
                    { id: 'unread', label: `Unread (${totalUnreadAcrossAll})` },
                    { id: 'female', label: 'Female' },
                    { id: 'gay', label: 'Gay' },
                    { id: 'massage', label: 'Massage' },
                    { id: 'escorts', label: 'Trans' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setCategoryFilter(cat.id as typeof categoryFilter)}
                      className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                        categoryFilter === cat.id
                          ? 'bg-[#ffce00] text-black font-black shadow-sm'
                          : 'bg-white/5 text-neutral-400 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between px-0.5 text-[10px] text-neutral-400">
                  <span className="flex items-center gap-1 font-medium text-neutral-300">
                    <Clock className="w-3 h-3 text-[#ffce00]" />
                    Isolated visitor threads (newest first)
                  </span>
                  <span className="text-[10px] font-bold text-neutral-400">
                    {threadList.length} threads
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {threadList.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-400">
                    <p>No threads match this filter.</p>
                  </div>
                ) : (
                  threadList.map((item) => {
                    const p = item.profile;
                    const conv = item.conv;
                    const isSelected = selectedThreadKey === item.key;
                    const lastMsg = conv?.lastMessage;
                    const hasMessages = Boolean(
                      conv && Array.isArray(conv.messages) && conv.messages.length > 0
                    );
                    const unreadForAdmin = getAdminUnreadCount(conv);
                    const hasUnread = unreadForAdmin > 0;
                    const status = p.availabilityStatus || providerStatuses[p.id] || 'available';

                    return (
                      <div
                        key={item.key}
                        onClick={() => {
                          setSelectedThreadKey(item.key);
                          setMobileChatView('chat');
                        }}
                        className={`p-2.5 rounded-2xl flex items-center gap-3 cursor-pointer transition-all border ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-500/50 shadow-md ring-1 ring-amber-500/30'
                            : 'bg-white/2 border-transparent hover:bg-white/5 hover:border-white/5'
                        }`}
                      >
                        <div className="relative shrink-0">
                          {p.image ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-full object-cover border border-white/10 shadow-sm"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-[#ffce00] text-black flex items-center justify-center border border-[#ffce00]/40 shadow-sm">
                              <Headphones className="w-6 h-6" />
                            </div>
                          )}
                          <span
                            className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#0e0e12] ${
                              status === 'available'
                                ? 'bg-emerald-400'
                                : status === 'in_session'
                                ? 'bg-amber-400'
                                : 'bg-neutral-500'
                            }`}
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1 gap-1">
                            <div className="flex items-center gap-1 min-w-0">
                              {item.hasConversation && (
                                <span className="px-1.5 py-0.2 rounded bg-white/10 text-[#ffce00] text-[9px] font-black shrink-0 truncate max-w-24">
                                  {item.visitorLabel}
                                </span>
                              )}
                              {conv?.visitorLanguage && conv.visitorLanguage !== 'en' && (
                                <span className="px-1.5 py-0.2 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[9px] font-black uppercase shrink-0">
                                  {conv.visitorLanguage}
                                </span>
                              )}
                              <h4 className="text-xs font-bold text-white truncate">
                                {item.hasConversation ? `→ ${p.name}` : p.name}
                              </h4>
                            </div>

                            <span
                              className={`text-[10px] shrink-0 font-medium ${
                                hasUnread ? 'text-[#ffce00] font-bold' : 'text-neutral-400'
                              }`}
                            >
                              {hasMessages && lastMsg?.timestamp ? lastMsg.timestamp : p.distance}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] text-neutral-300 truncate leading-tight">
                              {hasMessages ? (
                                lastMsg?.text ? (
                                  <span>
                                    <span
                                      className={
                                        lastMsg.senderId === 'me'
                                          ? 'text-amber-400 font-medium'
                                          : 'text-neutral-400 font-medium'
                                      }
                                    >
                                      {lastMsg.senderId === 'me' ? 'Client: ' : `${p.name}: `}
                                    </span>
                                    <span className={hasUnread ? 'text-white font-bold' : 'text-neutral-300'}>
                                      {lastMsg.text}
                                    </span>
                                  </span>
                                ) : lastMsg?.tapType ? (
                                  <span className="text-[#ffce00] font-medium flex items-center gap-1">
                                    <Flame className="w-3 h-3 fill-amber-400 text-amber-400 inline" />
                                    <span>Sent a tap</span>
                                  </span>
                                ) : lastMsg?.imageUrl ? (
                                  <span className="text-neutral-300 flex items-center gap-1">
                                    <ImageIcon className="w-3 h-3 text-neutral-400 inline" />
                                    <span>Photo</span>
                                  </span>
                                ) : lastMsg?.videoUrl ? (
                                  <span className="text-neutral-300 flex items-center gap-1">
                                    <Video className="w-3 h-3 text-neutral-400 inline" />
                                    <span>Video</span>
                                  </span>
                                ) : (
                                  'Shared media'
                                )
                              ) : (
                                <span className="text-neutral-500 italic">
                                  No messages yet
                                </span>
                              )}
                            </p>

                            {hasUnread && (
                              <span className="w-5 h-5 rounded-full bg-[#ffce00] text-black font-black text-[10px] flex items-center justify-center shrink-0 shadow-md animate-pulse">
                                {unreadForAdmin}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </aside>

            {/* COLUMN 2: ACTIVE LIVE CHAT & OPERATOR RESPONSE COMPOSER */}
            <main
              className={`${
                mobileChatView === 'chat' ? 'flex w-full' : 'hidden md:flex'
              } flex-1 flex-col bg-[#121216] overflow-hidden min-w-0 min-h-0`}
            >
              <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 bg-[#16161b] border-b border-white/10 flex items-center justify-between shrink-0 gap-2">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setMobileChatView('list')}
                    className="md:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-neutral-200 cursor-pointer shrink-0"
                    aria-label="Back to visitor threads"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div className="relative shrink-0">
                    {selectedProfile.image ? (
                      <img
                        src={selectedProfile.image}
                        alt={selectedProfile.name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 sm:w-11 sm:h-11 rounded-full object-cover border-2 border-amber-500/50"
                      />
                    ) : (
                      <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-[#ffce00] text-black flex items-center justify-center border-2 border-amber-500/60">
                        <Headphones className="w-5 h-5" />
                      </div>
                    )}
                    <span
                      className={`absolute bottom-0 right-0 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border-2 border-black ${
                        currentProviderStatus === 'available'
                          ? 'bg-emerald-400'
                          : currentProviderStatus === 'in_session'
                          ? 'bg-amber-400'
                          : 'bg-red-500'
                      }`}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                      <h3 className="font-black text-xs sm:text-sm text-white truncate">
                        {selectedVisitorLabel} → {selectedProfile.name}
                      </h3>
                      <span className="hidden sm:inline-block px-2 py-0.5 bg-amber-500/20 text-amber-300 text-[10px] font-black rounded-md border border-amber-500/40 shrink-0">
                        PRIVATE THREAD
                      </span>
                      {currentConversation.visitorLanguage &&
                        currentConversation.visitorLanguage !== 'en' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-sky-500/20 text-sky-200 text-[10px] font-black rounded-md border border-sky-500/40 shrink-0">
                            <Globe className="w-3 h-3 text-sky-300" />
                            <span>
                              {currentConversation.visitorLanguageName ||
                                currentConversation.visitorLanguage.toUpperCase()}{' '}
                              ↔ EN
                            </span>
                          </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-neutral-400 mt-0.5 truncate">
                      <span className="shrink-0">{selectedProfile.distance}</span>
                      <span>·</span>
                      <span className="text-neutral-300 truncate">
                        {selectedProfile.headline || selectedProfile.bio?.substring(0, 45)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <div className="hidden sm:flex items-center gap-1.5 bg-black/40 border border-white/10 rounded-xl px-2.5 py-1 text-xs">
                    <span className="text-[11px] font-bold text-neutral-400">Status:</span>
                    <select
                      value={currentProviderStatus}
                      onChange={(e) =>
                        onUpdateAvailability(
                          selectedProfile.id,
                          e.target.value as AvailabilityStatus
                        )
                      }
                      className="bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
                    >
                      <option value="available" className="bg-[#121216] text-emerald-400">
                        🟢 Available
                      </option>
                      <option value="in_session" className="bg-[#121216] text-amber-400">
                        🟡 In Session
                      </option>
                      <option value="offline" className="bg-[#121216] text-red-400">
                        🔴 Offline
                      </option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMobileIntel(true)}
                    className="xl:hidden px-2.5 py-1.5 text-[11px] font-bold text-[#ffce00] bg-[#ffce00]/10 hover:bg-[#ffce00]/20 rounded-xl border border-[#ffce00]/30 transition-colors cursor-pointer flex items-center gap-1"
                    title="Lead stage, notes & visitor credentials"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Intel</span>
                  </button>

                  <button
                    onClick={() => onSwitchToVisitorView(selectedProfile)}
                    className="p-2 text-neutral-400 hover:text-white rounded-xl hover:bg-white/5 border border-white/10 transition-colors cursor-pointer"
                    title="Open in normal visitor view"
                  >
                    <ExternalLink className="w-4 h-4 text-[#ffce00]" />
                  </button>
                </div>
              </div>

              {/* Stealth Reply Banner - Desktop only */}
              <div className="hidden sm:flex px-4 py-2 bg-gradient-to-r from-emerald-950/40 via-emerald-900/20 to-transparent border-b border-emerald-500/20 items-center justify-between gap-2 flex-wrap text-xs text-emerald-300 shrink-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    <strong>Stealth Reply Active:</strong> Replies sent here go strictly to{' '}
                    <strong>{selectedVisitorLabel}</strong> as <strong>{selectedProfile.name}</strong>.
                    {currentConversation.visitorLanguage &&
                      currentConversation.visitorLanguage !== 'en' && (
                        <>
                          {' '}
                          <span className="text-sky-300 font-semibold">
                            English replies auto-translate to{' '}
                            {currentConversation.visitorLanguageName ||
                              currentConversation.visitorLanguage.toUpperCase()}
                            .
                          </span>
                        </>
                      )}
                  </span>
                </div>
              </div>

              {/* 1-Click Canned Presets - Desktop only */}
              <div className="hidden sm:flex px-4 py-2 bg-[#141419] border-b border-white/5 items-center gap-1.5 overflow-x-auto shrink-0">
                <span className="text-[11px] font-black text-amber-400 uppercase tracking-tight shrink-0 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>1-Click:</span>
                </span>
                {customCannedReplies.slice(0, 6).map((preset, i) => (
                  <button
                    key={i}
                    onClick={() => handleSendQuickCanned(preset)}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 hover:text-amber-200 border border-white/10 text-[11px] text-neutral-300 truncate max-w-52 shrink-0 transition-colors cursor-pointer"
                    title={preset}
                  >
                    {preset}
                  </button>
                ))}
                <button
                  onClick={() => setActiveMediaTab(activeMediaTab === 'canned' ? 'none' : 'canned')}
                  className="px-2 py-1 rounded-lg bg-[#ffce00]/15 text-[#ffce00] border border-[#ffce00]/30 text-[11px] font-bold shrink-0 cursor-pointer hover:bg-[#ffce00]/25"
                >
                  + More
                </button>
              </div>

              {/* Messages Timeline */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
                <div className="hidden sm:block max-w-md mx-auto p-2.5 bg-black/40 border border-white/10 rounded-2xl text-center text-xs text-neutral-400">
                  <p className="font-semibold text-neutral-300 flex items-center justify-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Isolated Thread: {selectedVisitorLabel}</span>
                  </p>
                  <p className="text-[11px] mt-0.5">
                    Session ID: <span className="font-mono text-neutral-300">{selectedVisitorId}</span>
                  </p>
                </div>

                {currentConversation.messages.length === 0 ? (
                  <div className="py-16 text-center text-neutral-500 text-xs">
                    <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-40 text-neutral-400" />
                    <p className="font-bold text-neutral-300">No messages in this thread yet.</p>
                    <p className="mt-1 text-[11px]">
                      Incoming visitor inquiries appear here in real time, isolated per browser.
                    </p>
                  </div>
                ) : (
                  currentConversation.messages.map((msg) => {
                    const isVisitor = msg.senderId === 'me';
                    const senderTag = isVisitor
                      ? selectedVisitorLabel
                      : `${selectedProfile.name} (Provider Proxy)`;
                    const hasInboundTranslation =
                      isVisitor &&
                      Boolean(msg.translatedTextEn) &&
                      Boolean(msg.detectedLanguage) &&
                      msg.detectedLanguage !== 'en';
                    const hasOutboundTranslation =
                      !isVisitor &&
                      Boolean(msg.translatedLang) &&
                      msg.translatedLang !== 'en' &&
                      Boolean(msg.translatedTextEn);

                    const renderMessageTextBlock = (isLightOnAmber: boolean) => {
                      if (hasInboundTranslation) {
                        return (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-sky-300">
                              <Globe className="w-3 h-3 shrink-0" />
                              <span>
                                English (from{' '}
                                {msg.detectedLanguageName || msg.detectedLanguage?.toUpperCase()})
                              </span>
                            </div>
                            <div className="text-white font-semibold">
                              <FormattedMessageText text={msg.translatedTextEn!} />
                            </div>
                            {msg.text && (
                              <div className="pt-1 border-t border-white/10 text-[11px] text-neutral-400">
                                <span className="font-bold text-neutral-300">Original: </span>
                                <span>{msg.originalText || msg.text}</span>
                              </div>
                            )}
                          </div>
                        );
                      }
                      if (hasOutboundTranslation) {
                        return (
                          <div className="space-y-1.5">
                            <div>
                              <FormattedMessageText text={msg.translatedTextEn!} />
                            </div>
                            <div
                              className={`pt-1 border-t text-[11px] font-medium ${
                                isLightOnAmber
                                  ? 'border-black/15 text-black/80'
                                  : 'border-white/10 text-sky-300'
                              }`}
                            >
                              <span className="font-black">
                                Delivered ({msg.translatedLangName || msg.translatedLang?.toUpperCase()}):{' '}
                              </span>
                              <span>{msg.text}</span>
                            </div>
                          </div>
                        );
                      }
                      return <FormattedMessageText text={msg.text} />;
                    };

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isVisitor ? 'items-start' : 'items-end'} max-w-full`}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] text-neutral-400 mb-0.5 px-1 font-bold">
                          <span className={isVisitor ? 'text-[#ffce00]' : 'text-amber-400'}>
                            {senderTag}
                          </span>
                          <span>·</span>
                          <span>
                            {msg.timestamp}
                            {msg.editedAt ? ' · edited' : ''}
                          </span>
                        </div>

                        {msg.tapType ? (
                          <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-2">
                            <Flame className="w-4 h-4 text-orange-500 fill-orange-500" />
                            <span>
                              {isVisitor
                                ? `${selectedVisitorLabel} sent a ${msg.tapType} tap`
                                : `You sent tap as ${selectedProfile.name}`}
                            </span>
                          </div>
                        ) : msg.isAudio ? (
                          <div className="px-3.5 py-2 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-black font-bold text-xs flex items-center gap-2.5 shadow">
                            <button
                              type="button"
                              disabled={!msg.audioUrl}
                              onClick={() => handleTogglePlayAdminAudio(msg)}
                              className="w-7 h-7 rounded-full bg-black text-[#ffce00] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {playingAudioId === msg.id ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              )}
                            </button>
                            <span>
                              {msg.audioUrl ? 'Voice Note' : 'Voice Note (expired)'} (
                              {msg.audioDuration || '0:01'})
                            </span>
                          </div>
                        ) : msg.mediaType === 'image' || msg.imageUrl ? (
                          <div className="rounded-2xl overflow-hidden border border-white/10 max-w-xs bg-black">
                            <img src={msg.imageUrl} alt="Shared" className="w-full max-h-48 object-cover" />
                            {msg.text && (
                              <div className="p-2 text-xs text-white">
                                {renderMessageTextBlock(false)}
                              </div>
                            )}
                          </div>
                        ) : msg.mediaType === 'video' || msg.videoUrl ? (
                          <div className="rounded-2xl overflow-hidden border border-white/10 max-w-xs bg-black p-2">
                            <video src={msg.videoUrl} className="w-full h-36 object-cover rounded-lg" controls />
                            {msg.text && (
                              <div className="p-1 text-xs text-white">
                                {renderMessageTextBlock(false)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed max-w-[85%] shadow ${
                              isVisitor
                                ? 'bg-[#26262c] text-white border border-white/10 rounded-tl-xs'
                                : 'bg-gradient-to-r from-amber-500 to-amber-600 text-black font-semibold rounded-tr-xs'
                            }`}
                          >
                            {renderMessageTextBlock(!isVisitor)}
                          </div>
                        )}

                        {!isVisitor ? (
                          <div className="flex items-center gap-1 text-[9px] mt-0.5 px-1">
                            {msg.read || msg.deliveryStatus === 'read' ? (
                              <span className="flex items-center gap-1 text-amber-400 font-bold">
                                <CheckCheck className="w-3.5 h-3.5 text-amber-400" />
                                <span>Read by Client</span>
                                {msg.readAt && <span className="opacity-75 font-normal ml-0.5">· {msg.readAt}</span>}
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-neutral-400 font-medium">
                                <Check className="w-3 h-3 text-neutral-400" />
                                <span>Delivered</span>
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-[9px] mt-0.5 px-1">
                            <span className="flex items-center gap-1 text-emerald-400 font-semibold">
                              <CheckCheck className="w-3 h-3 text-emerald-400" />
                              <span>Received</span>
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={chatBottomRef} />
                {clientTypingMap[selectedThreadKey] && (
                  <div className="px-2 py-1 text-xs text-amber-400 font-semibold animate-pulse">
                    {selectedVisitorLabel} is typing...
                  </div>
                )}
              </div>

              {/* Extended Presets Drawer */}
              {activeMediaTab === 'canned' && (
                <div className="p-3 bg-[#18181e] border-t border-white/10 shrink-0 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-amber-300 flex items-center gap-1.5 uppercase">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span>Custom Canned Responses</span>
                    </span>
                    <button
                      onClick={() => setActiveMediaTab('none')}
                      className="text-neutral-400 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                    {customCannedReplies.map((reply, idx) => (
                      <div
                        key={idx}
                        className="p-2 bg-black/40 rounded-xl border border-white/5 flex items-start justify-between gap-2 group"
                      >
                        <p
                          onClick={() => handleSendQuickCanned(reply)}
                          className="text-xs text-neutral-200 hover:text-amber-300 cursor-pointer flex-1"
                        >
                          {reply}
                        </p>
                        <button
                          onClick={() => handleDeleteCanned(idx)}
                          className="opacity-0 group-hover:opacity-100 text-neutral-500 hover:text-red-400 p-1 cursor-pointer"
                          title="Delete canned reply"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleAddCustomCanned} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newCannedInput}
                      onChange={(e) => setNewCannedInput(e.target.value)}
                      placeholder="Add a new custom canned response template..."
                      className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                    />
                    <button
                      type="submit"
                      disabled={!newCannedInput.trim()}
                      className="px-3 py-1.5 bg-[#ffce00] disabled:opacity-40 text-black font-black text-xs rounded-xl cursor-pointer"
                    >
                      Add
                    </button>
                  </form>
                </div>
              )}

              {/* Photo Drawer */}
              {activeMediaTab === 'photo' && (
                <div className="p-3 bg-[#18181e] border-t border-white/10 shrink-0 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-amber-400" />
                      <span>Send Photo as {selectedProfile.name}</span>
                    </span>
                    <button
                      onClick={() => setActiveMediaTab('none')}
                      className="text-neutral-400 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isExpiringMedia}
                      onChange={(e) => setIsExpiringMedia(e.target.checked)}
                      className="accent-amber-400 w-4 h-4 rounded"
                    />
                    <Eye className="w-4 h-4 text-amber-400" />
                    <span>Send as View-Once (10s)</span>
                  </label>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileUpload(e, 'image')}
                    className="hidden"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-2 px-3 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold border border-white/10 cursor-pointer"
                    >
                      Upload Photo from Device
                    </button>
                    {selectedProfile.image && (
                      <button
                        onClick={() => {
                          onSendMediaAsEscort(
                            selectedProfile.id,
                            'image',
                            selectedProfile.image,
                            isExpiringMedia,
                            'Direct from Verified Album',
                            selectedVisitorId,
                            selectedThreadKey
                          );
                          setActiveMediaTab('none');
                        }}
                        className="py-2 px-3 bg-amber-500 text-black font-bold text-xs rounded-xl cursor-pointer"
                      >
                        Send Main Photo
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Composer Input Bar */}
              <div className="p-2.5 sm:p-3 bg-[#16161b] border-t border-white/10 shrink-0 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
                <div className="flex items-center gap-1 sm:gap-1.5 mb-2 overflow-x-auto no-scrollbar">
                  <span className="hidden sm:inline text-[11px] font-bold text-neutral-400 shrink-0">Tools:</span>

                  <button
                    onClick={() =>
                      onSendTapAsEscort(
                        selectedProfile,
                        'flame',
                        selectedVisitorId,
                        selectedThreadKey
                      )
                    }
                    className="px-2.5 py-1.5 sm:py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold text-white flex items-center gap-1 cursor-pointer shrink-0"
                    title="Send Flame Tap"
                  >
                    <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500" />
                    <span className="text-[11px]">Flame</span>
                  </button>

                  <button
                    onClick={() => setActiveMediaTab(activeMediaTab === 'photo' ? 'none' : 'photo')}
                    className="px-2.5 py-1.5 sm:py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold text-white flex items-center gap-1 cursor-pointer shrink-0"
                    title="Send Photo"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px]">Photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={isRecording ? handleStopAndSendAdminRecording : handleStartAdminRecording}
                    className={`px-2.5 py-1.5 sm:py-1 border rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                      isRecording
                        ? 'bg-red-600 border-red-500 text-white animate-pulse'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-white'
                    }`}
                    title={isRecording ? 'Stop recording' : 'Record Voice Note'}
                  >
                    <Mic className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px]">{isRecording ? `Stop (${formatDurationStr(recordingSeconds)})` : 'Voice'}</span>
                  </button>

                  {isRecording && (
                    <button
                      type="button"
                      onClick={handleCancelAdminRecording}
                      className="px-2 py-1 bg-white/10 hover:bg-white/15 border border-white/10 rounded-xl text-xs font-bold text-neutral-300 cursor-pointer shrink-0"
                    >
                      Cancel
                    </button>
                  )}

                  <button
                    onClick={() =>
                      handleSendQuickCanned(
                        'Here is my verified incall address & parking instructions - see you soon!'
                      )
                    }
                    className="px-2.5 py-1.5 sm:py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold text-white flex items-center gap-1 cursor-pointer shrink-0"
                    title="Send Incall Address Pin"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[11px]">Address</span>
                  </button>

                  <button
                    onClick={() => setActiveMediaTab(activeMediaTab === 'canned' ? 'none' : 'canned')}
                    className="px-2.5 py-1.5 sm:py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    title="Quick Canned Replies"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#ffce00]" />
                    <span className="text-[11px]">Quick</span>
                  </button>

                  {onMarkConversationAsRead && (
                    <button
                      onClick={() =>
                        onMarkConversationAsRead(
                          selectedProfile.id,
                          'escort',
                          selectedVisitorId,
                          selectedThreadKey
                        )
                      }
                      className="px-2.5 py-1.5 sm:py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer ml-auto shrink-0"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-amber-400" />
                      <span className="hidden sm:inline text-[11px]">Mark Read</span>
                    </button>
                  )}
                </div>

                {micError && (
                  <div className="mb-2 px-3 py-1.5 bg-rose-950/50 border border-rose-500/30 rounded-lg text-[11px] text-rose-200 flex items-center justify-between">
                    <span>{micError}</span>
                    <button
                      type="button"
                      onClick={() => setMicError(null)}
                      className="text-rose-300 hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendReply} className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={adminReplyText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAdminReplyText(val);
                      broadcastChatEvent({
                        type: 'TYPING',
                        conversationId: selectedThreadKey,
                        visitorId: selectedVisitorId,
                        profileId: selectedProfile.id,
                        senderRole: 'escort',
                        isTyping: val.length > 0,
                      });
                    }}
                    placeholder={`Reply as ${selectedProfile.name}...`}
                    className="flex-1 min-w-0 bg-black/60 text-white placeholder-neutral-500 text-sm px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl border border-white/15 focus:outline-none focus:border-[#ffce00] transition-colors"
                  />

                  <button
                    type="submit"
                    disabled={!adminReplyText.trim()}
                    className="px-3.5 sm:px-5 py-2.5 sm:py-3 bg-gradient-to-r from-amber-500 to-[#ffce00] hover:brightness-110 disabled:opacity-40 text-black font-black text-xs rounded-xl flex items-center gap-1.5 sm:gap-2 cursor-pointer transition-all active:scale-95 shadow-lg shadow-amber-500/20 shrink-0 whitespace-nowrap"
                  >
                    <span className="sm:hidden">Send</span>
                    <span className="hidden sm:inline">Send as {selectedProfile.name}</span>
                    <Send className="w-3.5 h-3.5 fill-current" />
                  </button>
                </form>
              </div>
            </main>

            {/* COLUMN 3: CLIENT INTEL & DISPATCH LEAD TRACKER (Desktop XL + Mobile Slide-Over Drawer) */}
            {showMobileIntel && (
              <div
                className="xl:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
                onClick={() => setShowMobileIntel(false)}
              >
                <div
                  className="w-full max-w-sm h-full bg-[#0e0e12] border-l border-white/10 p-4 overflow-y-auto flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <span className="text-xs font-black uppercase text-white tracking-wider flex items-center gap-1.5">
                      <Bookmark className="w-4 h-4 text-[#ffce00]" />
                      <span>Lead &amp; Client Intel</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMobileIntel(false)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-4 pt-3 text-xs">
                    <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                      <label className="text-[10px] font-black uppercase text-neutral-400 block tracking-wider">
                        Provider Live Status ({selectedProfile.name}):
                      </label>
                      <select
                        value={currentProviderStatus}
                        onChange={(e) =>
                          onUpdateAvailability(
                            selectedProfile.id,
                            e.target.value as AvailabilityStatus
                          )
                        }
                        className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#ffce00] cursor-pointer"
                      >
                        <option value="available" className="bg-[#121216] text-emerald-400">
                          🟢 Available
                        </option>
                        <option value="in_session" className="bg-[#121216] text-amber-400">
                          🟡 In Session
                        </option>
                        <option value="offline" className="bg-[#121216] text-red-400">
                          🔴 Offline
                        </option>
                      </select>
                    </div>

                    <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                      <label className="text-[10px] font-black uppercase text-neutral-400 block tracking-wider">
                        Booking Lead Stage:
                      </label>
                      <select
                        value={currentConversation.leadStage || 'inquiry'}
                        onChange={(e) => {
                          const newStage = e.target.value as LeadBookingStage;
                          onUpdateConversationMeta?.(
                            selectedThreadKey,
                            selectedVisitorId,
                            selectedProfile.id,
                            { leadStage: newStage }
                          );
                        }}
                        className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#ffce00] cursor-pointer"
                      >
                        <option value="inquiry">💬 New Inquiry / Chatting</option>
                        <option value="rates_sent">💵 Rates Quoted</option>
                        <option value="pending_confirmation">⏱️ Pending Confirmation</option>
                        <option value="booked">✅ Booking Confirmed</option>
                        <option value="vip">⭐ VIP Regular</option>
                        <option value="archived">📁 Archived</option>
                      </select>
                    </div>

                    <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                      <label className="text-[10px] font-black uppercase text-neutral-400 block tracking-wider flex items-center justify-between">
                        <span>Dispatcher Notes:</span>
                        <span className="text-[9px] text-amber-400/80 lowercase">persisted</span>
                      </label>
                      <textarea
                        rows={3}
                        value={currentConversation.adminNotes || ''}
                        onChange={(e) => {
                          onUpdateConversationMeta?.(
                            selectedThreadKey,
                            selectedVisitorId,
                            selectedProfile.id,
                            { adminNotes: e.target.value }
                          );
                        }}
                        placeholder="Notes for this visitor & booking..."
                        className="w-full bg-black/60 border border-white/10 rounded-xl p-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] resize-none"
                      />
                    </div>

                    <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl space-y-2">
                      <span className="text-[10px] text-amber-300 font-black uppercase block">
                        Provider Cheat Sheet · {selectedProfile.name}
                      </span>
                      <div className="text-[11px] text-neutral-300 space-y-1">
                        {selectedProfile.rates && (
                          <p>
                            <strong className="text-[#ffce00]">Rates:</strong> {selectedProfile.rates}
                          </p>
                        )}
                        <p>
                          <strong className="text-white">Headline:</strong>{' '}
                          {selectedProfile.headline || 'Wellness & Companion'}
                        </p>
                        <p>
                          <strong className="text-white">Stats:</strong> {selectedProfile.height} ·{' '}
                          {selectedProfile.bodyType}
                        </p>
                      </div>
                    </div>

                    {matchedSignInRecord && (
                      <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-[#ffce00] font-black uppercase flex items-center gap-1">
                            <span>ID: #{matchedSignInRecord.visitorNumber || '1001'}</span>
                            <span>•</span>
                            <span>{matchedSignInRecord.isReturning ? `Returning (Visit #${matchedSignInRecord.visitCount || 2})` : 'New Visitor'}</span>
                          </span>
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-white/10 text-white font-mono">
                            {matchedSignInRecord.provider || matchedSignInRecord.authMethod}
                          </span>
                        </div>
                        <p className="font-extrabold text-white text-sm">{matchedSignInRecord.name}</p>
                        <p className="font-mono text-xs text-white break-all">{matchedSignInRecord.emailOrPhone}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <aside className="hidden xl:flex w-80 border-l border-white/10 flex-col bg-[#0e0e12] p-4 shrink-0 overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <span className="text-xs font-black uppercase text-white tracking-wider flex items-center gap-1.5">
                  <Bookmark className="w-4 h-4 text-[#ffce00]" />
                  <span>Lead &amp; Client Intel</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-extrabold text-[10px]">
                  {selectedVisitorLabel}
                </span>
              </div>

              <div className="space-y-4 pt-3 text-xs">
                <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                  <label className="text-[10px] font-black uppercase text-neutral-400 block tracking-wider">
                    Booking Lead Stage:
                  </label>
                  <select
                    value={currentConversation.leadStage || 'inquiry'}
                    onChange={(e) => {
                      const newStage = e.target.value as LeadBookingStage;
                      onUpdateConversationMeta?.(
                        selectedThreadKey,
                        selectedVisitorId,
                        selectedProfile.id,
                        { leadStage: newStage }
                      );
                    }}
                    className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#ffce00] cursor-pointer"
                  >
                    <option value="inquiry">💬 New Inquiry / Chatting</option>
                    <option value="rates_sent">💵 Rates Quoted</option>
                    <option value="pending_confirmation">⏱️ Pending Confirmation</option>
                    <option value="booked">✅ Booking Confirmed</option>
                    <option value="vip">⭐ VIP Regular</option>
                    <option value="archived">📁 Archived</option>
                  </select>
                </div>

                <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                  <label className="text-[10px] font-black uppercase text-neutral-400 block tracking-wider flex items-center justify-between">
                    <span>Dispatcher Notes:</span>
                    <span className="text-[9px] text-amber-400/80 lowercase">persisted</span>
                  </label>
                  <textarea
                    rows={3}
                    value={currentConversation.adminNotes || ''}
                    onChange={(e) => {
                      onUpdateConversationMeta?.(
                        selectedThreadKey,
                        selectedVisitorId,
                        selectedProfile.id,
                        { adminNotes: e.target.value }
                      );
                    }}
                    placeholder="Notes for this visitor & booking..."
                    className="w-full bg-black/60 border border-white/10 rounded-xl p-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] resize-none"
                  />
                </div>

                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-amber-300 font-black uppercase">
                      Provider Cheat Sheet
                    </span>
                    <span className="text-[10px] text-amber-400 font-bold">
                      {selectedProfile.name}
                    </span>
                  </div>

                  <div className="text-[11px] text-neutral-300 space-y-1">
                    {selectedProfile.rates && (
                      <p>
                        <strong className="text-[#ffce00]">Rates:</strong> {selectedProfile.rates}
                      </p>
                    )}
                    <p>
                      <strong className="text-white">Headline:</strong>{' '}
                      {selectedProfile.headline || 'Wellness & Companion'}
                    </p>
                    <p>
                      <strong className="text-white">Stats:</strong> {selectedProfile.height} ·{' '}
                      {selectedProfile.bodyType}
                    </p>
                    <p>
                      <strong className="text-white">Location:</strong> {selectedProfile.distance} (
                      {selectedProfile.locationCity})
                    </p>
                  </div>
                </div>

                {matchedSignInRecord ? (
                  <div className="p-3 bg-white/4 border border-white/10 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-[#ffce00] font-black uppercase flex items-center gap-1">
                        <KeyRound className="w-3.5 h-3.5 text-[#ffce00]" />
                        <span>ID: #{matchedSignInRecord.visitorNumber || '1001'} ({matchedSignInRecord.isReturning ? `Returning #${matchedSignInRecord.visitCount || 2}` : 'New'})</span>
                      </span>
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-white/10 text-white font-mono">
                        {matchedSignInRecord.provider || matchedSignInRecord.authMethod}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] text-neutral-400 block">Name:</span>
                      <p className="font-extrabold text-white text-sm">
                        {matchedSignInRecord.name}
                      </p>
                    </div>

                    <div>
                      <span className="text-[10px] text-neutral-400 block">Contact:</span>
                      <span className="font-mono text-xs text-white font-bold block select-all break-all">
                        {matchedSignInRecord.emailOrPhone}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 bg-white/3 rounded-2xl border border-white/5 text-center text-neutral-400 text-xs py-4">
                    <Users className="w-6 h-6 mx-auto mb-1 text-neutral-500" />
                    <p className="font-bold text-white">{selectedVisitorLabel}</p>
                    <p className="text-[11px] mt-0.5">Browsing privately · No sign-in submitted yet</p>
                  </div>
                )}
              </div>
            </aside>
          </>
        )}

        {/* VIEW 2: LIVE PROFILE & MEDIA EDITOR */}
        {mainTab === 'profiles' && (
          <AdminProfileEditor
            profiles={profiles}
            providerStatuses={providerStatuses}
            onSaveProfile={onSaveProfile}
            onDeleteProfile={onDeleteProfile}
            onSetAvailability={onUpdateAvailability}
          />
        )}

        {/* VIEW 3: PROVIDER AVAILABILITY ROSTER */}
        {mainTab === 'roster' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13] space-y-6">
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 bg-[#141419] border border-white/10 rounded-2xl">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-[#ffce00]" />
                    <span>Live Availability Control Matrix</span>
                  </h3>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Toggle any profile between Available, In Session, or Offline in real time.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                  <button
                    onClick={() => onUpdateAllAvailability('in_session')}
                    className="flex-1 sm:flex-none px-3 py-2 sm:py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                  >
                    Mark All In Session
                  </button>
                  <button
                    onClick={() => onUpdateAllAvailability('available')}
                    className="flex-1 sm:flex-none px-3 py-2 sm:py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-xl text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                  >
                    Mark All Online
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {profiles.map((p) => {
                  const status = p.availabilityStatus || providerStatuses[p.id] || 'available';
                  const unreadForProfile = Object.values(conversations)
                    .filter((c) => c.profileId === p.id)
                    .reduce((sum, c) => sum + getAdminUnreadCount(c), 0);

                  return (
                    <div
                      key={p.id}
                      className={`p-4 rounded-2xl border transition-all ${
                        status === 'offline'
                          ? 'bg-red-950/20 border-red-500/30'
                          : status === 'in_session'
                          ? 'bg-amber-950/20 border-amber-500/30'
                          : 'bg-emerald-950/20 border-emerald-500/30'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={p.image}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-full object-cover border-2 border-white/10 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <h4 className="font-extrabold text-sm text-white truncate">{p.name}</h4>
                            <span className="text-xs text-neutral-400">{p.age}</span>
                          </div>
                          <span className="text-[11px] text-neutral-300 block truncate">
                            {p.tribes.join(' · ') || 'Companion'}
                          </span>
                          <div className="flex items-center gap-2 mt-1">
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                status === 'offline'
                                  ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                                  : status === 'in_session'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              }`}
                            >
                              {status === 'offline'
                                ? '🔴 Offline'
                                : status === 'in_session'
                                ? '🟡 In Session'
                                : '🟢 Available'}
                            </span>
                            {unreadForProfile > 0 && (
                              <span className="text-[10px] font-black bg-[#ffce00] text-black px-1.5 py-0.2 rounded-full">
                                {unreadForProfile} unread
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 mt-3 pt-3 border-t border-white/5">
                        <button
                          onClick={() => onUpdateAvailability(p.id, 'offline')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-colors cursor-pointer ${
                            status === 'offline'
                              ? 'bg-red-500 text-white font-black shadow'
                              : 'bg-white/5 text-neutral-400 hover:text-white'
                          }`}
                        >
                          Offline
                        </button>
                        <button
                          onClick={() => onUpdateAvailability(p.id, 'in_session')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-colors cursor-pointer ${
                            status === 'in_session'
                              ? 'bg-amber-500 text-black font-black shadow'
                              : 'bg-white/5 text-neutral-400 hover:text-white'
                          }`}
                        >
                          In Session
                        </button>
                        <button
                          onClick={() => onUpdateAvailability(p.id, 'available')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-colors cursor-pointer ${
                            status === 'available'
                              ? 'bg-emerald-500 text-white font-black shadow'
                              : 'bg-white/5 text-neutral-400 hover:text-white'
                          }`}
                        >
                          Available
                        </button>
                      </div>

                      <button
                        onClick={() => {
                          const existing = Object.values(conversations).find(
                            (c) => c.profileId === p.id && c.messages?.length > 0
                          );
                          setSelectedThreadKey(
                            existing?.conversationId ||
                              buildConversationId('visitor_default', p.id)
                          );
                          setMobileChatView('chat');
                          setMainTab('chats');
                        }}
                        className="w-full mt-2.5 py-1.5 bg-white/5 hover:bg-white/10 text-neutral-200 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                        <span>Open Chat Desk</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* VIEW 4: CAPTURED VISITOR LOGINS */}
        {mainTab === 'logins' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13] space-y-4">
            <div className="max-w-4xl mx-auto space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-[#141419] border border-white/10 rounded-2xl">
                <div>
                  <h3 className="text-base font-black text-white flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-[#ffce00] shrink-0" />
                    <span>Captured Visitor Credentials ({signInRecords.length})</span>
                  </h3>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Saved client account logins linked to their isolated visitor session IDs.
                  </p>
                </div>

                {signInRecords.length > 0 && onClearSignInRecords && (
                  <button
                    onClick={onClearSignInRecords}
                    className="px-3 py-2 sm:py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 rounded-xl text-xs font-bold cursor-pointer transition-colors shrink-0 w-full sm:w-auto"
                  >
                    Clear All Logins
                  </button>
                )}
              </div>

              {signInRecords.length === 0 ? (
                <div className="p-12 text-center text-xs text-neutral-400 bg-white/2 rounded-3xl border border-white/5">
                  <ShieldCheck className="w-12 h-12 text-[#ffce00] mx-auto mb-3 opacity-60" />
                  <p className="font-extrabold text-white text-base">No Captured Sign-Ins Yet</p>
                  <p className="text-xs mt-1 text-neutral-500 max-w-sm mx-auto">
                    When visitors sign in on the web portal, their details are permanently saved here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {signInRecords.map((rec) => {
                    return (
                      <div
                        key={rec.id}
                        className="p-4 bg-[#141419] border border-white/10 rounded-2xl space-y-3 hover:border-amber-500/40 transition-all shadow"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span className="font-extrabold text-white text-sm">{rec.name}</span>
                            {rec.visitorId && (
                              <span className="text-[10px] font-mono text-neutral-400">
                                #{rec.visitorId.slice(-4).toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-[#ffce00]/20 text-[#ffce00] border border-[#ffce00]/40 font-mono">
                              {rec.authMethod}
                            </span>
                            {onDeleteSignInRecord && (
                              <button
                                onClick={() => onDeleteSignInRecord(rec.id)}
                                className="p-1 text-neutral-500 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="p-2.5 bg-black/50 rounded-xl border border-white/5 space-y-1">
                          <span className="text-[10px] text-neutral-400 font-black uppercase block">
                            Account {rec.authMethod === 'email' ? 'Email' : 'Phone'}
                          </span>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-bold text-white select-all break-all">
                              {rec.emailOrPhone}
                            </span>
                            <button
                              onClick={() =>
                                handleCopyCredentials(rec.emailOrPhone, `user-${rec.id}`)
                              }
                              className="p-1 text-neutral-400 hover:text-white cursor-pointer"
                            >
                              {copiedId === `user-${rec.id}` ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {rec.location &&
                        typeof rec.location.lat === 'number' &&
                        typeof rec.location.lng === 'number' ? (
                          <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-emerald-300 font-black uppercase flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span>
                                  Exact Location
                                  {typeof rec.location.accuracy === 'number'
                                    ? ` (±${Math.round(rec.location.accuracy)}m)`
                                    : ''}
                                </span>
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() =>
                                    handleCopyCredentials(
                                      `${rec.location!.lat.toFixed(6)}, ${rec.location!.lng.toFixed(6)}`,
                                      `loc-${rec.id}`
                                    )
                                  }
                                  className="text-[10px] text-emerald-300 hover:text-white flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/40 cursor-pointer"
                                >
                                  {copiedId === `loc-${rec.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedId === `loc-${rec.id}` ? 'Copied' : 'Coords'}</span>
                                </button>
                                <a
                                  href={
                                    rec.location.mapsUrl ||
                                    `https://maps.google.com/?q=${rec.location.lat},${rec.location.lng}`
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] text-[#ffce00] hover:underline flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/40 font-bold"
                                >
                                  <span>Maps</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                            {(rec.location.address || rec.location.city || rec.locationCity) && (
                              <p className="text-xs text-white/90 leading-snug break-words">
                                {rec.location.address || rec.location.city || rec.locationCity}
                              </p>
                            )}
                            <p className="text-[11px] font-mono text-emerald-200 select-all">
                              {rec.location.lat.toFixed(6)}, {rec.location.lng.toFixed(6)}
                            </p>
                          </div>
                        ) : (
                          <div className="p-2 bg-black/40 border border-white/5 rounded-xl flex items-center justify-between text-[11px] text-neutral-400">
                            <span className="flex items-center gap-1.5">
                              <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
                              <span>
                                {rec.locationStatus === 'denied'
                                  ? 'Location permission denied by visitor'
                                  : 'Exact GPS unavailable'}
                              </span>
                            </span>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-1 border-t border-white/5 gap-2 flex-wrap">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>
                              {rec.timestamp} ({rec.dateFormatted})
                            </span>
                          </span>
                          <div className="flex items-center gap-2">
                            {rec.referralSource && (
                              <span className="text-[11px] font-mono text-neutral-300">
                                Via {rec.referralSource}
                              </span>
                            )}
                            <span className="text-emerald-400 font-bold">Saved in DB</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 5: MODERATION REPORTS */}
        {mainTab === 'reports' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13] space-y-4">
            <div className="max-w-4xl mx-auto space-y-4">
              <div className="p-4 bg-[#141419] border border-white/10 rounded-2xl">
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Flag className="w-5 h-5 text-red-400" />
                  <span>Flagged Profiles &amp; Moderation Queue</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Review and action reports submitted by visitors.
                </p>
              </div>

              {reports.length === 0 ? (
                <div className="p-12 text-center text-xs text-neutral-400 bg-white/2 rounded-3xl border border-white/5">
                  <ShieldCheck className="w-12 h-12 text-emerald-400 mx-auto mb-3 opacity-60" />
                  <p className="font-extrabold text-white text-base">No Flagged Reports</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-4 bg-[#141419] border border-white/10 rounded-2xl space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black text-white flex items-center gap-2">
                          <Flag className="w-4 h-4 text-red-400" />
                          <span>Reported Profile: {rep.profileName}</span>
                        </span>
                        <span
                          className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            rep.status === 'pending'
                              ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                              : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                          }`}
                        >
                          {rep.status}
                        </span>
                      </div>

                      <div className="text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-red-300 font-semibold space-y-1">
                        <div>
                          Reason: {rep.translatedReasonEn || rep.reason}
                        </div>
                        {rep.translatedReasonEn && rep.translatedReasonEn !== rep.reason && (
                          <div className="text-[11px] text-neutral-400 font-normal">
                            Original ({rep.detectedLanguage?.toUpperCase() || 'Non-EN'}): {rep.reason}
                          </div>
                        )}
                      </div>

                      {(rep.translatedDetailsEn || rep.details) && (
                        <div className="text-xs text-neutral-300 px-1 space-y-1">
                          <p className="italic">&quot;{rep.translatedDetailsEn || rep.details}&quot;</p>
                          {rep.translatedDetailsEn &&
                            rep.details &&
                            rep.translatedDetailsEn !== rep.details && (
                              <p className="text-[11px] text-neutral-400">
                                Original: &quot;{rep.details}&quot;
                              </p>
                            )}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-xs text-neutral-500 pt-2 border-t border-white/5">
                        <span>Reported at: {rep.timestamp}</span>
                        {rep.status === 'pending' && onResolveReport && (
                          <button
                            onClick={() => onResolveReport(rep.id)}
                            className="px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold rounded-xl text-xs border border-emerald-500/40 cursor-pointer"
                          >
                            Mark Reviewed &amp; Dismiss
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 6: SECURITY, CLOUD FIRESTORE SYNC, TELEGRAM BRIDGE & ALERTS */}
        {mainTab === 'settings' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13] space-y-6">
            <div className="max-w-3xl mx-auto space-y-6">
              {/* Telegram Remote Reply Bridge Card */}
              <div className="p-4 sm:p-6 bg-[#141419] border border-sky-500/30 rounded-2xl sm:rounded-3xl space-y-4 shadow-xl">
                <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center shrink-0">
                      <Send className="w-5 h-5 text-sky-400" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-white">
                        Telegram Remote Reply Bridge
                      </h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Receive visitor messages in Telegram and swipe/reply directly on behalf of the exact provider.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                        tgStatus?.geminiTranslationReady
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {tgStatus?.geminiTranslationReady
                        ? 'Gemini Translation Ready'
                        : 'Set GEMINI_API_KEY in Secrets'}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                        tgStatus?.connected
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : tgStatus?.hasBotToken
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-white/10 text-neutral-300 border border-white/15'
                      }`}
                    >
                      {tgStatus?.connected
                        ? `Live (@${tgStatus.botUsername || 'bot'})`
                        : tgStatus?.hasBotToken
                        ? 'Needs Chat ID / Enable'
                        : 'Not Configured'}
                    </span>
                  </div>
                </div>

                <div className="p-3 sm:p-3.5 rounded-2xl bg-black/40 border border-white/5 text-xs text-neutral-300 space-y-1.5 leading-relaxed">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-bold text-white">How replying via Telegram works:</p>
                    {tgStatus?.botUsername && (
                      <a
                        href={`https://t.me/${tgStatus.botUsername}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-bold text-[11px]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open @{tgStatus.botUsername}</span>
                      </a>
                    )}
                  </div>
                  <p>1. Create a bot via <span className="text-sky-300 font-mono">@BotFather</span> on Telegram and paste its Bot Token below.</p>
                  <p>2. Send <span className="text-sky-300 font-mono">/start</span> to your bot{tgStatus?.botUsername ? ` (@${tgStatus.botUsername})` : ''}, then click <strong>Detect ID</strong> (or wait a few seconds for it to appear below).</p>
                  <p>3. Every visitor alert arrives with <strong>1-Tap Quick-Reply Buttons</strong> attached automatically, plus a persistent bottom preset keyboard (<span className="text-sky-300 font-mono">/menu</span>) so you can answer or send provider rates, incall info, and photos with <strong>zero typing</strong>.</p>
                </div>

                {tgStatus && tgStatus.sharedStorageConfigured === false && typeof window !== 'undefined' && !/localhost|127\.0\.0\.1|\.run\.app$/i.test(window.location.hostname) && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200 leading-relaxed space-y-1">
                    <p className="font-bold text-amber-300">
                      ⚠️ Vercel Shared Storage Needed (Currently Ephemeral /tmp)
                    </p>
                    <p>
                      Exit <strong>Settings</strong> and click the top <strong>Storage</strong> tab (or{' '}
                      <strong>Integrations → Browse Marketplace → Upstash</strong>) to connect Redis, OR add{' '}
                      <span className="font-mono">UPSTASH_REDIS_REST_URL</span> +{' '}
                      <span className="font-mono">UPSTASH_REDIS_REST_TOKEN</span> (or{' '}
                      <span className="font-mono">FIREBASE_SERVICE_ACCOUNT_JSON</span>) in{' '}
                      <strong>Settings → Environment Variables</strong>, then redeploy.
                    </p>
                  </div>
                )}

                {tgStatus && tgStatus.requiresServerEnvToken && typeof window !== 'undefined' && !/localhost|127\.0\.0\.1|\.run\.app$/i.test(window.location.hostname) && (
                  <div className="p-3.5 bg-red-500/10 border border-red-500/35 rounded-xl text-xs text-red-200 leading-relaxed space-y-1.5">
                    <p className="font-bold text-red-300">
                      {!tgStatus.hasBotToken
                        ? '⚠️ Telegram Bot Token Missing on Production Server — Real-Time Forwarding Disabled'
                        : '⚠️ Bot Token Saved Temporarily in This Container Only (/tmp)'}
                    </p>
                    <p>
                      For security, bot tokens are never placed in public Firestore state. Add{' '}
                      <span className="font-mono font-bold text-white">TELEGRAM_BOT_TOKEN</span>,{' '}
                      <span className="font-mono font-bold text-white">TELEGRAM_ADMIN_CHAT_ID</span>, and{' '}
                      <span className="font-mono font-bold text-white">TELEGRAM_BRIDGE_ENABLED=true</span>{' '}
                      in your Vercel project&apos;s <strong>Settings → Environment Variables</strong> and redeploy so every visitor message reaches{' '}
                      <span className="font-mono">@{tgStatus.botUsername || 'Grindere_bot'}</span> and every Telegram reply delivers live.
                    </p>
                  </div>
                )}

                {tgStatus?.forwardingBlockedReason && !tgStatus?.requiresServerEnvToken && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200 font-semibold">
                    ⚠️ {tgStatus.forwardingBlockedReason}
                  </div>
                )}

                {tgStatus?.remoteRelayActive && (
                  <div className="p-3 bg-sky-500/10 border border-sky-500/30 rounded-xl text-xs text-sky-200 font-semibold">
                    🔄 Live Relay Active: Forwarding unforwarded visitor messages from {tgStatus.webhookUrl ? new URL(tgStatus.webhookUrl).hostname : 'production site'} to @{tgStatus.botUsername || 'Grindere_bot'}.
                  </div>
                )}

                {tgError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-300 font-semibold">
                    {tgError}
                  </div>
                )}

                {tgStatus?.lastError && !tgError && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 font-semibold">
                    Bridge warning: {tgStatus.lastError}
                  </div>
                )}

                {tgFeedback && (
                  <div className="p-3 bg-sky-500/10 border border-sky-500/30 rounded-xl text-xs text-sky-200 font-semibold">
                    ✓ {tgFeedback}
                  </div>
                )}

                <form onSubmit={handleSaveTelegramBridge} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 block mb-1">
                        Telegram Bot Token
                      </label>
                      <input
                        type="password"
                        value={tgTokenInput}
                        onChange={(e) => setTgTokenInput(e.target.value)}
                        placeholder={
                          tgStatus?.hasBotToken
                            ? `Saved (${tgStatus.botTokenMasked}) — paste to replace`
                            : '123456789:ABCdef...'
                        }
                        className="w-full bg-black/60 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400 font-mono"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 block mb-1">
                        Authorized Admin Chat ID
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={tgChatIdInput}
                          onChange={(e) => setTgChatIdInput(e.target.value)}
                          placeholder="e.g. 582910432"
                          className="flex-1 min-w-0 bg-black/60 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400 font-mono"
                        />
                        <button
                          type="button"
                          disabled={tgBusy}
                          onClick={handleDetectTelegramChat}
                          className="px-3 py-2 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-50 text-sky-200 border border-sky-500/40 rounded-xl text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          Detect ID
                        </button>
                      </div>
                    </div>
                  </div>

                  {tgStatus && tgStatus.detectedChats.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-neutral-400 font-semibold">Recent Telegram chats:</span>
                      {tgStatus.detectedChats.map((ch) => (
                        <button
                          key={ch.chatId}
                          type="button"
                          onClick={() => setTgChatIdInput(ch.chatId)}
                          className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer transition-colors ${
                            tgChatIdInput === ch.chatId
                              ? 'bg-sky-500 text-black border-sky-400 font-black'
                              : 'bg-white/5 text-neutral-200 border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {ch.title} ({ch.chatId})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                    <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tgEnabled}
                        onChange={(e) => setTgEnabled(e.target.checked)}
                        className="accent-sky-400 w-4 h-4"
                      />
                      <span className="font-bold text-white">Enable Telegram Bridge</span>
                    </label>
                    <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tgForwardMessages}
                        onChange={(e) => setTgForwardMessages(e.target.checked)}
                        className="accent-sky-400 w-4 h-4"
                      />
                      <span className="text-neutral-200">Forward Visitor Messages</span>
                    </label>
                    <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tgForwardSignIns}
                        onChange={(e) => setTgForwardSignIns(e.target.checked)}
                        className="accent-sky-400 w-4 h-4"
                      />
                      <span className="text-neutral-200">Forward Visitor Sign-Ins</span>
                    </label>
                    <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/40 border border-white/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tgForwardReports}
                        onChange={(e) => setTgForwardReports(e.target.checked)}
                        className="accent-sky-400 w-4 h-4"
                      />
                      <span className="text-neutral-200">Forward Moderation Reports</span>
                    </label>
                  </div>

                  {/* Zero-Typing Bot Quick-Reply Presets & Auto-Welcome */}
                  <div className="pt-3 mt-1 border-t border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-sky-400" />
                          <span>Zero-Typing Telegram Quick-Reply Buttons</span>
                        </h4>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Tap any button directly on a Telegram visitor alert to reply without typing. Placeholders:{' '}
                          <span className="font-mono text-sky-300/90">
                            {'{name}'} {'{rates}'} {'{city}'} {'{headline}'} {'{services}'} {'{status}'}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddTelegramPreset}
                        disabled={tgPresets.length >= 12}
                        className="px-2.5 py-1.5 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 text-sky-200 border border-sky-500/40 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Button</span>
                      </button>
                    </div>

                    <div className="space-y-2.5 max-h-[720px] overflow-y-auto pr-1">
                      {tgPresets.map((preset, idx) => (
                        <div
                          key={preset.id}
                          className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black text-neutral-500 w-5 shrink-0">
                              #{idx + 1}
                            </span>
                            <input
                              type="text"
                              value={preset.label}
                              maxLength={32}
                              onChange={(e) =>
                                handleUpdateTelegramPreset(preset.id, { label: e.target.value })
                              }
                              placeholder="Button label (e.g. ✅ Available Now)"
                              className="flex-1 min-w-0 bg-black/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400"
                            />
                            {tgPresets.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteTelegramPreset(preset.id)}
                                title="Remove preset button"
                                className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/20 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <textarea
                            rows={Math.min(8, Math.max(2, Math.ceil((preset.message || '').length / 72)))}
                            maxLength={3800}
                            value={preset.message}
                            onChange={(e) =>
                              handleUpdateTelegramPreset(preset.id, { message: e.target.value })
                            }
                            placeholder="Message delivered to visitor when tapped..."
                            className="w-full bg-black/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-sky-400 resize-y"
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(preset.includePhoto)}
                                  onChange={(e) =>
                                    handleUpdateTelegramPreset(preset.id, {
                                      includePhoto: e.target.checked,
                                      isExpiring: e.target.checked ? preset.isExpiring : false,
                                    })
                                  }
                                  className="accent-sky-400 w-3.5 h-3.5"
                                />
                                <span>Attach Provider Photo</span>
                              </label>
                              {preset.includePhoto && (
                                <label className="flex items-center gap-1.5 text-amber-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(preset.isExpiring)}
                                    onChange={(e) =>
                                      handleUpdateTelegramPreset(preset.id, {
                                        isExpiring: e.target.checked,
                                      })
                                    }
                                    className="accent-amber-400 w-3.5 h-3.5"
                                  />
                                  <span>10s View-Once</span>
                                </label>
                              )}
                              <span className="text-[10px] font-mono text-neutral-500">
                                {(preset.message || '').length}/3800
                              </span>
                            </div>

                            <div className="flex flex-wrap gap-1">
                              {['{name}', '{rates}', '{city}', '{services}'].map((token) => (
                                <button
                                  key={token}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateTelegramPreset(preset.id, {
                                      message: preset.message
                                        ? `${preset.message}${preset.message.endsWith(' ') ? '' : ' '}${token}`
                                        : token,
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-sky-500/20 text-[10px] font-mono text-neutral-300 hover:text-sky-200 border border-white/10 cursor-pointer"
                                >
                                  +{token}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Optional Auto-Welcome on First Visitor Message */}
                    <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2">
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <div>
                          <span className="text-xs font-bold text-white block">
                            Optional Auto-Welcome on First Message (Disabled by Default)
                          </span>
                          <span className="text-[11px] text-neutral-400">
                            The welcome greeting now lives in your Telegram Shortcut Menu (👋 Welcome Reply button) so all chats stay 100% real-time unless you enable automatic greetings here.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={tgAutoWelcomeEnabled}
                          onChange={(e) => {
                            tgPresetsDirtyRef.current = true;
                            setTgHasUnsavedChanges(true);
                            setTgAutoWelcomeEnabled(e.target.checked);
                          }}
                          className="accent-sky-400 w-4 h-4 shrink-0"
                        />
                      </label>
                      {tgAutoWelcomeEnabled && (
                        <textarea
                          rows={2}
                          value={tgAutoWelcomeMsg}
                          onChange={(e) => {
                            tgPresetsDirtyRef.current = true;
                            setTgHasUnsavedChanges(true);
                            setTgAutoWelcomeMsg(e.target.value);
                          }}
                          placeholder="Auto-welcome message using {name}, {status}, {city}..."
                          className="w-full bg-black/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-sky-400"
                        />
                      )}
                    </div>
                  </div>

                  {tgHasUnsavedChanges && (
                    <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold text-amber-200">
                      You have edited Telegram presets/Auto-Welcome — click Save &amp; Connect Bot below to update the bot immediately.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={tgBusy}
                      className={`px-4 py-2.5 font-black text-xs rounded-xl cursor-pointer flex items-center gap-1.5 ${
                        tgHasUnsavedChanges
                          ? 'bg-[#ffce00] hover:bg-amber-300 text-black shadow-lg shadow-amber-500/20'
                          : 'bg-sky-500 hover:bg-sky-400 text-black'
                      } disabled:opacity-50`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{tgBusy ? 'Saving...' : tgHasUnsavedChanges ? 'Save & Update Bot' : 'Save & Connect Bot'}</span>
                    </button>

                    {tgStatus?.hasBotToken && tgChatIdInput.trim() && (
                      <button
                        type="button"
                        disabled={tgBusy}
                        onClick={handleSendTelegramTest}
                        className="px-3.5 py-2.5 bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-bold text-xs rounded-xl border border-white/15 cursor-pointer"
                      >
                        Send Test Alert
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={tgBusy || tgTestTranslationBusy}
                      onClick={handleTestTranslationBridge}
                      className="px-3.5 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-200 font-bold text-xs rounded-xl border border-emerald-500/35 cursor-pointer flex items-center gap-1.5"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>
                        {tgTestTranslationBusy
                          ? 'Testing Translation...'
                          : 'Test Non-English Translation'}
                      </span>
                    </button>

                    {tgStatus?.hasBotToken && !tgStatus.envConfigured && (
                      <button
                        type="button"
                        disabled={tgBusy}
                        onClick={handleClearTelegramToken}
                        className="px-3.5 py-2.5 bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-red-300 font-bold text-xs rounded-xl border border-red-500/30 cursor-pointer"
                      >
                        Clear Token
                      </button>
                    )}
                  </div>

                  {tgTestTranslationResult && (
                    <div
                      className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                        tgTestTranslationResult.ok
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                          : 'bg-red-500/10 border-red-500/30 text-red-200'
                      }`}
                    >
                      <div className="font-bold flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          {tgTestTranslationResult.ok
                            ? `Bidirectional Translation Check (${
                                tgTestTranslationResult.inbound?.languageName || 'Detected'
                              })`
                            : 'Translation Test Failed'}
                        </span>
                        {tgTestTranslationResult.telegramDelivered && (
                          <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-black uppercase">
                            Delivered to Telegram
                          </span>
                        )}
                      </div>
                      {tgTestTranslationResult.inbound && (
                        <p className="text-neutral-200">
                          <span className="font-bold text-emerald-300">Visitor → English: </span>
                          {tgTestTranslationResult.inbound.englishText}
                        </p>
                      )}
                      {tgTestTranslationResult.outbound && (
                        <p className="text-neutral-200">
                          <span className="font-bold text-sky-300">
                            Admin EN → {tgTestTranslationResult.outbound.languageName}:{' '}
                          </span>
                          {tgTestTranslationResult.outbound.text}
                        </p>
                      )}
                      {tgTestTranslationResult.error && (
                        <p className="text-red-300">{tgTestTranslationResult.error}</p>
                      )}
                    </div>
                  )}
                </form>
              </div>

              {/* Cloud Firestore Persistent Database Card */}
              <div className="p-6 bg-[#141419] border border-emerald-500/30 rounded-3xl space-y-4 shadow-xl">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
                      <Cloud className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-white">
                        Cloud Firestore Persistent Database
                      </h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Back up and synchronize profiles, visitor threads, logins, and reports to Cloud Firestore.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                      isCloudAdminConnected
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    }`}
                  >
                    {isCloudAdminConnected ? `Connected (${firebaseUser?.email})` : 'Local Server DB Active'}
                  </span>
                </div>

                {cloudSyncError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-300 font-semibold">
                    {cloudSyncError}
                  </div>
                )}

                {cloudSyncStatus && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 font-semibold">
                    ✓ {cloudSyncStatus}
                  </div>
                )}

                <div className="flex items-center gap-3 flex-wrap">
                  {!isCloudAdminConnected ? (
                    <button
                      type="button"
                      disabled={cloudSyncBusy}
                      onClick={handleConnectGoogleCloud}
                      className="px-4 py-2.5 bg-white hover:bg-neutral-100 disabled:opacity-50 text-black font-black text-xs rounded-xl cursor-pointer flex items-center gap-2"
                    >
                      <Cloud className="w-4 h-4" />
                      <span>
                        {cloudSyncBusy ? 'Connecting...' : 'Sign in with Google to Sync Cloud DB'}
                      </span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={cloudSyncBusy}
                        onClick={handleFullCloudSync}
                        className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-black text-xs rounded-xl cursor-pointer flex items-center gap-2"
                      >
                        <Cloud className="w-4 h-4" />
                        <span>{cloudSyncBusy ? 'Syncing...' : 'Sync All Records Now'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void signOutFirebase()}
                        className="px-3.5 py-2.5 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-bold rounded-xl border border-white/10 cursor-pointer"
                      >
                        Disconnect Google
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Sound & Notification Preferences */}
              <div className="p-4 sm:p-6 bg-[#141419] border border-white/10 rounded-2xl sm:rounded-3xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                  <div>
                    <h3 className="text-base font-black text-white flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#ffce00] shrink-0" />
                      <span>Real-Time Sound &amp; Desktop Alerts</span>
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Play distinct chimes for incoming messages and new sign-ins, plus browser tab badges.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleSound}
                    className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer shrink-0 w-full sm:w-auto ${
                      soundEnabled
                        ? 'bg-[#ffce00] text-black'
                        : 'bg-white/10 text-neutral-300'
                    }`}
                  >
                    {soundEnabled ? 'Sound Enabled' : 'Muted'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/5 text-xs">
                  <span className="text-neutral-300">
                    Desktop Browser Notifications:{' '}
                    <strong className="text-white uppercase">{notifPermission}</strong>
                  </span>
                  {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={handleEnableBrowserNotifications}
                      className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white font-bold rounded-xl cursor-pointer"
                    >
                      Enable Desktop Alerts
                    </button>
                  )}
                </div>
              </div>

              {/* Master Passcode Card */}
              <div className="p-6 bg-[#141419] border border-amber-500/30 rounded-3xl space-y-4 shadow-xl">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center">
                    <Lock className="w-5 h-5 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Master Operator Passcode</h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Change the passcode required to unlock the Admin Dispatch Desk.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleChangePassword} className="space-y-3 pt-2">
                  <input
                    type="password"
                    value={currentPasswordInput}
                    onChange={(e) => setCurrentPasswordInput(e.target.value)}
                    placeholder="Current operator passcode"
                    className="w-full bg-black/60 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#ffce00]"
                    autoComplete="current-password"
                  />
                  <input
                    type="password"
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Enter new master passcode (min 8 chars)"
                    className="w-full bg-black/60 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#ffce00]"
                    autoComplete="new-password"
                  />

                  {passwordChangeError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold rounded-xl flex items-center gap-2">
                      <AlertCircle className="w-4 h-4" />
                      <span>{passwordChangeError}</span>
                    </div>
                  )}

                  {passwordChangeSuccess && (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold rounded-xl flex items-center gap-2">
                      <Check className="w-4 h-4" />
                      <span>Passcode updated successfully!</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-neutral-500">
                      Protected server-side (passcode is never shown)
                    </span>
                    <button
                      type="submit"
                      disabled={passwordChangeBusy || !currentPasswordInput.trim() || !newPasswordInput.trim()}
                      className="px-4 py-2 bg-[#ffce00] disabled:opacity-40 text-black font-black text-xs rounded-xl cursor-pointer"
                    >
                      {passwordChangeBusy ? 'Updating...' : 'Save New Passcode'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Direct Web Visitor QR Barcode Card */}
              <div className="p-4 sm:p-6 bg-[#141419] border border-white/10 rounded-2xl sm:rounded-3xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#ffce00]/15 border border-[#ffce00]/40 flex items-center justify-center shrink-0">
                      <QrCode className="w-5 h-5 text-[#ffce00]" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-white">Visitor Web QR Barcode</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Scannable barcode that sends anyone directly to the live website.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-black/50 border border-white/10 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => setQrDestMode('live')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        qrDestMode === 'live'
                          ? 'bg-[#ffce00] text-black'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      www.grindr.site
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrDestMode('current')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        qrDestMode === 'current'
                          ? 'bg-[#ffce00] text-black'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      Current Preview
                    </button>
                  </div>
                </div>

                {(() => {
                  const baseWebUrl =
                    qrDestMode === 'live' ? LIVE_WEB_URL : getDefaultWebUrl();
                  const visitorWebUrl = buildPartnerShareUrl({
                    baseUrl: baseWebUrl,
                    utmSource: partnerSource.trim() || undefined,
                    utmMedium: partnerSource.trim() ? 'partner_listing' : undefined,
                    utmCampaign: partnerCampaign.trim() || undefined,
                  });
                  const partnerHtml = buildPartnerHtmlSnippet({
                    url: visitorWebUrl,
                    anchorText: 'Grindr.site – Live Radar & Verified Profiles',
                    isSponsored: partnerSponsored,
                  });

                  const referralCounts = new Map<string, number>();
                  for (const rec of signInRecords) {
                    if (rec.referralSource) {
                      referralCounts.set(
                        rec.referralSource,
                        (referralCounts.get(rec.referralSource) || 0) + 1
                      );
                    }
                  }
                  const referralRows = Array.from(referralCounts.entries()).sort(
                    (a, b) => b[1] - a[1]
                  );

                  return (
                    <div className="space-y-5">
                      <div className="flex flex-col sm:flex-row items-center gap-5 p-4 bg-black/40 border border-white/10 rounded-2xl">
                        <QrCodeGraphic value={visitorWebUrl} size={160} className="shrink-0" />
                        <div className="flex-1 w-full space-y-3 min-w-0">
                          <div className="p-2.5 bg-black/60 border border-white/10 rounded-xl flex items-center justify-between gap-2">
                            <span className="font-mono text-xs text-amber-300 truncate select-all">
                              {visitorWebUrl}
                            </span>
                            <a
                              href={visitorWebUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-neutral-400 hover:text-white shrink-0"
                              title="Open web destination"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void downloadQrPngCard(visitorWebUrl, 'Grindr Web').then(() => {
                                  setDownloadedVisitorQr(true);
                                  window.setTimeout(() => setDownloadedVisitorQr(false), 2500);
                                });
                              }}
                              className="px-4 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-xs rounded-xl cursor-pointer flex items-center gap-1.5"
                            >
                              {downloadedVisitorQr ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Saved PNG</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Download QR PNG</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (navigator?.clipboard) {
                                  void navigator.clipboard.writeText(visitorWebUrl).then(() => {
                                    setCopiedVisitorQrUrl(true);
                                    window.setTimeout(() => setCopiedVisitorQrUrl(false), 2500);
                                  });
                                }
                              }}
                              className="px-4 py-2 bg-white/10 hover:bg-white/15 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5"
                            >
                              {copiedVisitorQrUrl ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  <span className="text-emerald-300">Copied URL</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy Web Link</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* WhatsApp, SMS & OpenGraph Share Preview */}
                      <div className="pt-4 border-t border-white/10">
                        <LinkSharePreview url={visitorWebUrl} />
                      </div>

                      {/* Partner Directory Listing & Referral Builder */}
                      <div className="pt-4 border-t border-white/10 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-black text-white">
                              Partner Listings &amp; Referral Tracking
                            </h4>
                            <p className="text-xs text-neutral-400">
                              Tag directory links cleanly and monitor which partner sources bring visitors.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPartnerSponsored((v) => !v)}
                            className="text-[11px] font-mono text-[#ffce00] hover:underline cursor-pointer"
                          >
                            {partnerSponsored ? 'Paid / Sponsored (rel="sponsored")' : 'Organic Directory Link'}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">
                              Partner Source (utm_source)
                            </label>
                            <input
                              type="text"
                              value={partnerSource}
                              onChange={(e) => setPartnerSource(e.target.value)}
                              placeholder="directory, partner, instagram..."
                              className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#ffce00]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-neutral-400 mb-1">
                              Campaign Tag (utm_campaign)
                            </label>
                            <input
                              type="text"
                              value={partnerCampaign}
                              onChange={(e) => setPartnerCampaign(e.target.value)}
                              placeholder="optional campaign name"
                              className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#ffce00]"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-neutral-400">
                            <span>HTML Embed Snippet for Partner Directories</span>
                            <button
                              type="button"
                              onClick={() => {
                                if (navigator?.clipboard) {
                                  void navigator.clipboard.writeText(partnerHtml).then(() => {
                                    setCopiedPartnerHtml(true);
                                    window.setTimeout(() => setCopiedPartnerHtml(false), 2200);
                                  });
                                }
                              }}
                              className="text-[#ffce00] hover:underline font-bold cursor-pointer"
                            >
                              {copiedPartnerHtml ? 'Copied HTML' : 'Copy HTML'}
                            </button>
                          </div>
                          <pre className="p-2.5 bg-black/60 border border-white/10 rounded-xl text-[11px] font-mono text-neutral-200 whitespace-pre-wrap break-all">
                            {partnerHtml}
                          </pre>
                        </div>

                        <div className="pt-2 space-y-1.5">
                          <span className="text-[11px] font-bold text-neutral-300 block">
                            Tracked Partner Arrivals ({referralRows.reduce((s, [, n]) => s + n, 0)})
                          </span>
                          {referralRows.length === 0 ? (
                            <p className="text-xs text-neutral-500">
                              No partner-tagged arrivals recorded yet. Share a tagged link above to measure incoming traffic by source.
                            </p>
                          ) : (
                            <div className="divide-y divide-white/5 border border-white/10 rounded-xl bg-black/40">
                              {referralRows.map(([src, count]) => (
                                <div
                                  key={src}
                                  className="px-3 py-2 flex items-center justify-between text-xs"
                                >
                                  <span className="font-mono text-neutral-200">{src}</span>
                                  <span className="font-mono tabular-nums font-bold text-[#ffce00]">
                                    {count} {count === 1 ? 'visit' : 'visits'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Direct Access Link Card */}
              <div className="p-4 sm:p-6 bg-[#141419] border border-white/10 rounded-2xl sm:rounded-3xl space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center shrink-0">
                    <ExternalLink className="w-5 h-5 text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Direct URL Access Link</h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Private URL for authorized operators to access the dispatch desk directly.
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-black/50 border border-white/10 rounded-xl flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-amber-300 truncate select-all">
                    https://www.grindr.site/admin
                  </span>
                  <button
                    onClick={() => {
                      if (navigator?.clipboard) {
                        void navigator.clipboard
                          .writeText('https://www.grindr.site/admin')
                          .then(() => {
                            setCopiedAdminLink(true);
                            setTimeout(() => setCopiedAdminLink(false), 2500);
                          });
                      }
                    }}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white font-bold text-xs rounded-lg cursor-pointer shrink-0 flex items-center gap-1"
                  >
                    {copiedAdminLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <span>Copy Link</span>
                    )}
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-6 bg-[#141419] border border-white/10 rounded-2xl sm:rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-black text-sm text-white">Active Operator Session</h4>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Clear local session lock and exit Admin Console.
                  </p>
                </div>
                <button
                  onClick={handleAdminLogout}
                  className="px-4 py-2.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 font-black text-xs rounded-xl cursor-pointer transition-colors shrink-0 w-full sm:w-auto"
                >
                  Sign Out &amp; Lock
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. MOBILE BOTTOM DOCK (Hidden when in active chat for maximum screen height) */}
      {!(mainTab === 'chats' && mobileChatView === 'chat') && (
        <nav
          aria-label="Admin Navigation"
          className="md:hidden bg-[#111115]/95 backdrop-blur-md border-t border-white/10 px-2 py-1 flex items-center justify-around shrink-0 z-30 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={() => setMainTab('chats')}
            className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors relative cursor-pointer ${
              mainTab === 'chats' ? 'text-[#ffce00]' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[10px] font-bold mt-0.5">Chats</span>
            {totalUnreadAcrossAll > 0 && (
              <span className="absolute top-0.5 right-1.5 px-1 py-0.2 rounded-full text-[9px] font-black bg-[#ffce00] text-black">
                {totalUnreadAcrossAll}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMainTab('profiles')}
            className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors cursor-pointer ${
              mainTab === 'profiles' ? 'text-[#ffce00]' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Edit3 className="w-5 h-5" />
            <span className="text-[10px] font-bold mt-0.5">Profiles</span>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('roster')}
            className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors cursor-pointer ${
              mainTab === 'roster' ? 'text-[#ffce00]' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <UserCheck className="w-5 h-5" />
            <span className="text-[10px] font-bold mt-0.5">Roster</span>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('logins')}
            className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors relative cursor-pointer ${
              mainTab === 'logins' ? 'text-[#ffce00]' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <KeyRound className="w-5 h-5" />
            <span className="text-[10px] font-bold mt-0.5">Logins</span>
            {signInRecords.length > 0 && (
              <span className="absolute top-0.5 right-1.5 px-1 py-0.2 rounded-full text-[9px] font-black bg-amber-400 text-black">
                {signInRecords.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMainTab('settings')}
            className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors cursor-pointer ${
              mainTab === 'settings' ? 'text-[#ffce00]' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[10px] font-bold mt-0.5">Settings</span>
          </button>
        </nav>
      )}
    </div>
  );
};
