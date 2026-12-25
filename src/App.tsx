/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { LandingPage } from './components/LandingPage';
import { GrindrWebClient, WebTab } from './components/GrindrWebClient';
import { LoginFormPage } from './components/LoginFormPage';
import { GrindrLogo } from './components/GrindrLogo';
import { ProfileModal } from './components/ProfileModal';
import { GetAppModal } from './components/GetAppModal';
import { UnlimitedModal, CustomerServicePlanSelection } from './components/UnlimitedModal';
import { CustomerServiceChatPopup } from './components/CustomerServiceChatPopup';
import { InfoModal, InfoModalType } from './components/InfoModal';
import { FilterModal } from './components/FilterModal';
import { MyProfileModal, MyProfileData } from './components/MyProfileModal';
import { AdminChatConsole } from './components/AdminChatConsole';
import { WebQrCodeModal } from './components/WebQrCodeModal';
import { LanguageSelector } from './components/LanguageSelector';
import { syncExistingPushSubscription } from './utils/webPushClient';
import {
  playMessageChime,
  stopVisitorTitleFlash,
  updateVisitorTabTitleAlert,
} from './utils/adminAlerts';
import {
  Profile,
  ProfileReview,
  ChatMessage,
  Conversation,
  FilterState,
  TapType,
  ProfileReport,
  SignInRecord,
  AvailabilityStatus,
  LeadBookingStage,
} from './types';
import { INITIAL_PROFILES, CATALOG_UPDATED_AT } from './data/mockProfiles';
import {
  CUSTOMER_SERVICE_PROFILE,
  CUSTOMER_SERVICE_PROFILE_ID,
} from './data/customerService';
import {
  enrichProfileWithReviews,
  mergeProfileReviews,
  computeRatingSummary,
} from './data/profileReviews';
import {
  broadcastChatEvent,
  subscribeToChatEvents,
  fetchServerChatState,
  deleteServerSignInRecord,
  clearServerSignInRecords,
  syncReportToServer,
  resolveServerReport,
  syncProviderStatusesToServer,
  getOrCreateVisitorSession,
  updateVisitorSessionLabel,
  buildConversationId,
  parseConversationId,
  saveProfileToServer,
  deleteProfileFromServer,
  seedServerProfilesIfEmpty,
  syncConversationMetaToServer,
  submitProfileReviewToServer,
  getAdminAuthToken,
  subscribeAdminAuthChange,
  VisitorSession,
} from './utils/chatSync';
import { sortMessagesByTime } from './utils/timeUtils';
import { fetchResponseMetrics, ResponseMetricsPayload } from './utils/responseMetrics';
import {
  fetchPublicProfilesFromFirestore,
  fetchProviderStatusesFromFirestore,
  fetchPublicReviewsFromFirestore,
  subscribePublicProfilesFromFirestore,
  subscribeProviderStatusesFromFirestore,
  saveProfileToFirestore,
  deleteProfileFromFirestore,
  saveProviderStatusesToFirestore,
  saveMessageToFirestore,
  saveConversationToFirestore,
  subscribeConversationMessagesFromFirestore,
  saveSignInRecordToFirestore,
  deleteSignInRecordFromFirestore,
  saveReportToFirestore,
  updateReportStatusInFirestore,
  saveReviewToFirestore,
} from './services/firestoreSync';
import { useTranslation } from './utils/i18n';
import {
  captureReferralAttributionFromLocation,
  getStoredReferralAttribution,
} from './utils/referralTracking';
import {
  preloadProfileCatalog,
  preloadConversationMedia,
} from './utils/imagePreloader';

const DEFAULT_FILTERS: FilterState = {
  onlineOnly: false,
  photosOnly: false,
  maxDistanceKm: 50,
  minAge: 18,
  maxAge: 80,
  selectedTribes: [],
  selectedLookingFor: [],
};

const DEFAULT_MY_PROFILE: MyProfileData = {
  name: 'Member',
  age: 28,
  headline: 'Active nearby',
  bio: '',
  lookingFor: ['Dates', 'Friends', 'Chat'],
  tribes: [],
  showDistance: true,
  incognito: false,
};

const normalizeProfile = (p: Profile, extraReviews?: ProfileReview[]): Profile => {
  const status: AvailabilityStatus =
    p.availabilityStatus === 'in_session'
      ? 'in_session'
      : p.availabilityStatus === 'offline' || p.isOnline === false
      ? 'offline'
      : 'available';
  return enrichProfileWithReviews(
    {
      ...p,
      availabilityStatus: status,
      isOnline: status !== 'offline',
      lastActive:
        status === 'available'
          ? 'Active now'
          : status === 'in_session'
          ? 'In Session'
          : p.lastActive || 'Offline',
    },
    extraReviews
  );
};

// Deduplicate profiles to ensure unique IDs
const deduplicateProfiles = (list: Profile[]): Profile[] => {
  const seenIds = new Set<string>();
  const deduped: Profile[] = [];

  for (const item of list) {
    if (!item || !item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    deduped.push(normalizeProfile(item));
  }
  return deduped;
};

const applyProviderStatuses = (
  list: Profile[],
  statuses: Record<string, string> | undefined
): Profile[] => {
  if (!statuses || Object.keys(statuses).length === 0) return list;
  return list.map((p) => {
    const raw = statuses[p.id];
    if (!raw) return p;
    const status: AvailabilityStatus =
      raw === 'in_session'
        ? 'in_session'
        : raw === 'offline' || raw === 'away'
        ? 'offline'
        : 'available';
    if (p.availabilityStatus === status && p.isOnline === (status !== 'offline')) {
      return p;
    }
    return {
      ...p,
      availabilityStatus: status,
      isOnline: status !== 'offline',
      lastActive:
        status === 'available'
          ? 'Active now'
          : status === 'in_session'
          ? 'In Session'
          : 'Offline',
    };
  });
};

const mergeCatalogProfiles = ({
  currentProfiles = [],
  serverProfiles = [],
  firestoreProfiles = [],
  deletedIds = [],
  statuses = {},
  reviewsMap = {},
}: {
  currentProfiles?: Profile[];
  serverProfiles?: Profile[];
  firestoreProfiles?: Profile[];
  deletedIds?: Iterable<string>;
  statuses?: Record<string, string>;
  reviewsMap?: Record<string, ProfileReview[]>;
}): { list: Profile[]; upgraded: boolean } => {
  const deletedSet = new Set(deletedIds);
  const builtinById = new Map(INITIAL_PROFILES.map((p) => [p.id, p]));
  const byId = new Map<string, Profile>();
  const customOrder: string[] = [];
  let upgraded = false;

  for (const builtin of INITIAL_PROFILES) {
    if (deletedSet.has(builtin.id)) continue;
    byId.set(
      builtin.id,
      normalizeProfile({
        ...builtin,
        updatedAt: CATALOG_UPDATED_AT,
      })
    );
  }

  const applySource = (source: Profile[]) => {
    for (const item of source) {
      if (!item || !item.id || deletedSet.has(item.id)) continue;
      const builtin = builtinById.get(item.id);
      const itemUpdated = typeof item.updatedAt === 'number' ? item.updatedAt : 0;

      if (builtin && itemUpdated < CATALOG_UPDATED_AT) {
        upgraded = true;
        const cur = byId.get(item.id);
        if (cur && (cur.updatedAt || 0) <= CATALOG_UPDATED_AT) {
          byId.set(
            item.id,
            normalizeProfile({
              ...item,
              ...builtin,
              isFavorite: item.isFavorite ?? builtin.isFavorite,
              availabilityStatus: item.availabilityStatus ?? builtin.availabilityStatus,
              updatedAt: CATALOG_UPDATED_AT,
            })
          );
        }
        continue;
      }

      const existing = byId.get(item.id);
      const existingUpdated = existing?.updatedAt || 0;
      if (!existing || itemUpdated >= existingUpdated) {
        const mergedItem = existing
          ? {
              ...item,
              isFavorite: item.isFavorite ?? existing.isFavorite,
            }
          : item;
        byId.set(item.id, normalizeProfile(mergedItem));
        if (!builtin && !customOrder.includes(item.id)) {
          customOrder.push(item.id);
        }
      }
    }
  };

  applySource(currentProfiles);
  applySource(firestoreProfiles);
  applySource(serverProfiles);

  const ordered: Profile[] = [];
  for (const cid of customOrder) {
    const p = byId.get(cid);
    if (p) ordered.push(p);
  }
  for (const builtin of INITIAL_PROFILES) {
    const p = byId.get(builtin.id);
    if (p) ordered.push(p);
  }

  const withStatuses = applyProviderStatuses(ordered, statuses);
  const enriched = withStatuses.map((p) => enrichProfileWithReviews(p, reviewsMap[p.id]));
  return { list: enriched, upgraded };
};

const areProfileListsEqual = (a: Profile[], b: Profile[]): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (pa === pb) continue;
    if (
      pa.id !== pb.id ||
      pa.updatedAt !== pb.updatedAt ||
      pa.name !== pb.name ||
      pa.age !== pb.age ||
      pa.isHidden !== pb.isHidden ||
      pa.availabilityStatus !== pb.availabilityStatus ||
      pa.isOnline !== pb.isOnline ||
      pa.isIdVerified !== pb.isIdVerified ||
      pa.isPhotoVerified !== pb.isPhotoVerified ||
      pa.isVip !== pb.isVip ||
      pa.isFeatured !== pb.isFeatured ||
      pa.memberSince !== pb.memberSince ||
      pa.image !== pb.image ||
      pa.headline !== pb.headline ||
      pa.bio !== pb.bio ||
      pa.rates !== pb.rates ||
      pa.distance !== pb.distance ||
      pa.videoUrl !== pb.videoUrl ||
      pa.reviewCount !== pb.reviewCount ||
      pa.rating !== pb.rating ||
      pa.isFavorite !== pb.isFavorite ||
      (pa.album?.length || 0) !== (pb.album?.length || 0)
    ) {
      return false;
    }
    if (JSON.stringify(pa) !== JSON.stringify(pb)) {
      return false;
    }
  }
  return true;
};

const getSafeConversation = (
  conv: Conversation | undefined,
  profileId: string,
  fallbackMsg?: ChatMessage,
  visitorId?: string,
  visitorLabel?: string
): Conversation => {
  const sortedMsgs = sortMessagesByTime(Array.isArray(conv?.messages) ? conv.messages : []);
  const latestMsg =
    sortedMsgs.length > 0
      ? sortedMsgs[sortedMsgs.length - 1]
      : conv?.lastMessage ||
        fallbackMsg || { id: '0', senderId: 'me', text: '', timestamp: '', read: true };
  return {
    conversationId:
      conv?.conversationId || (visitorId ? buildConversationId(visitorId, profileId) : undefined),
    visitorId: conv?.visitorId || visitorId,
    visitorLabel: conv?.visitorLabel || visitorLabel,
    visitorLanguage: conv?.visitorLanguage,
    visitorLanguageName: conv?.visitorLanguageName,
    profileId,
    unreadCount: conv?.unreadCount || 0,
    adminUnreadCount: conv?.adminUnreadCount || 0,
    leadStage: conv?.leadStage || 'inquiry',
    adminNotes: conv?.adminNotes || '',
    updatedAt: conv?.updatedAt || Date.now(),
    lastMessage: latestMsg,
    messages: sortedMsgs,
  };
};

function mergeConversationRecords(
  prev: Record<string, Conversation>,
  incoming: Record<string, Conversation>,
  activeProfileId?: string | null
): Record<string, Conversation> {
  let hasAnyChange = false;
  const merged: Record<string, Conversation> = { ...prev };
  for (const [key, serverConv] of Object.entries(incoming)) {
    if (!serverConv) continue;
    const localConv = merged[key];
    const deletedIds = new Set<string>([
      ...(localConv?.deletedMessageIds || []),
      ...(serverConv?.deletedMessageIds || []),
    ]);
    const combinedMap = new Map<string, ChatMessage>();
    for (const m of localConv?.messages || []) {
      if (m?.id && !deletedIds.has(m.id)) combinedMap.set(m.id, m);
    }
    for (const m of serverConv?.messages || []) {
      if (m?.id && !deletedIds.has(m.id)) {
        const existing = combinedMap.get(m.id);
        if (!existing) {
          combinedMap.set(m.id, m);
        } else {
          const incomingEdited = m.editedAt || 0;
          const existingEdited = existing.editedAt || 0;
          combinedMap.set(
            m.id,
            incomingEdited >= existingEdited
              ? { ...existing, ...m }
              : { ...m, ...existing }
          );
        }
      }
    }
    const sorted = sortMessagesByTime(Array.from(combinedMap.values()));
    const lastMsg =
      sorted[sorted.length - 1] ||
      (serverConv.lastMessage && !deletedIds.has(serverConv.lastMessage.id)
        ? serverConv.lastMessage
        : undefined) ||
      (localConv?.lastMessage && !deletedIds.has(localConv.lastMessage.id)
        ? localConv.lastMessage
        : undefined) ||
      { id: '0', senderId: 'me', text: '', timestamp: '', read: true };
    const pid = serverConv.profileId || localConv?.profileId || parseConversationId(key).profileId;
    const nextUnread =
      activeProfileId && pid === activeProfileId
        ? 0
        : serverConv.unreadCount ?? localConv?.unreadCount ?? 0;

    const msgsSignatureChanged =
      !localConv ||
      localConv.messages.length !== sorted.length ||
      sorted.some(
        (m, idx) =>
          localConv.messages[idx]?.id !== m.id ||
          localConv.messages[idx]?.text !== m.text ||
          localConv.messages[idx]?.audioUrl !== m.audioUrl ||
          localConv.messages[idx]?.imageUrl !== m.imageUrl ||
          localConv.messages[idx]?.videoUrl !== m.videoUrl ||
          localConv.messages[idx]?.editedAt !== m.editedAt ||
          localConv.messages[idx]?.isExpired !== m.isExpired ||
          localConv.messages[idx]?.translatedTextEn !== m.translatedTextEn ||
          localConv.messages[idx]?.detectedLanguage !== m.detectedLanguage ||
          localConv.messages[idx]?.translatedLang !== m.translatedLang
      );

    if (
      !msgsSignatureChanged &&
      localConv &&
      localConv.visitorLanguage === (serverConv.visitorLanguage ?? localConv.visitorLanguage) &&
      localConv.lastMessage?.id === lastMsg?.id &&
      localConv.lastMessage?.text === lastMsg?.text &&
      localConv.unreadCount === nextUnread &&
      localConv.adminUnreadCount === (serverConv.adminUnreadCount ?? localConv.adminUnreadCount ?? 0) &&
      (localConv.deletedMessageIds?.length || 0) === deletedIds.size
    ) {
      continue;
    }

    hasAnyChange = true;
    merged[key] = {
      ...localConv,
      ...serverConv,
      visitorLanguage: serverConv.visitorLanguage || localConv?.visitorLanguage,
      visitorLanguageName: serverConv.visitorLanguageName || localConv?.visitorLanguageName,
      profileId: pid,
      unreadCount: nextUnread,
      adminUnreadCount: serverConv.adminUnreadCount ?? localConv?.adminUnreadCount ?? 0,
      deletedMessageIds: Array.from(deletedIds).slice(-50),
      lastMessage: lastMsg,
      messages: sorted,
    };
  }
  return hasAnyChange ? merged : prev;
}

function isAdminRouteActive(): boolean {
  if (typeof window === 'undefined') return false;
  const pathname = window.location.pathname || '/';
  const params = new URLSearchParams(window.location.search);
  return (
    /^\/admin(\/|$)/i.test(pathname) ||
    params.get('admin') === 'true' ||
    params.get('admin') === '1' ||
    params.get('portal') === 'admin' ||
    window.location.hash === '#admin'
  );
}

export default function App() {
  const { language, languageName, setDetectedCountryCode, t } = useTranslation();
  const [visitorSession, setVisitorSession] = useState<VisitorSession>(() =>
    getOrCreateVisitorSession()
  );

  const [showSplash, setShowSplash] = useState(false);
  const [splashFading, setSplashFading] = useState(false);

  const gateSecretCountRef = useRef(0);
  const gateSecretTimerRef = useRef<number | null>(null);
  const handleGateSecretTap = useCallback(() => {
    if (gateSecretTimerRef.current) {
      window.clearTimeout(gateSecretTimerRef.current);
    }
    gateSecretCountRef.current += 1;
    if (gateSecretCountRef.current >= 3) {
      gateSecretCountRef.current = 0;
      gateSecretTimerRef.current = null;
      setIsAdminConsoleOpen(true);
      if (typeof window !== 'undefined' && !/^\/admin(\/|$)/i.test(window.location.pathname)) {
        try {
          window.history.pushState({ admin: true }, '', '/admin');
        } catch {
          /* ignore */
        }
      }
      return;
    }
    gateSecretTimerRef.current = window.setTimeout(() => {
      gateSecretCountRef.current = 0;
      gateSecretTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(() => {
    if (!showSplash) return;
    const fadeTimer = window.setTimeout(() => setSplashFading(true), 150);
    const hideTimer = window.setTimeout(() => setShowSplash(false), 300);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [showSplash]);

  const [viewMode, setViewMode] = useState<'landing' | 'login' | 'web'>('web');

  useEffect(() => {
    try {
      localStorage.removeItem('grindr_view_mode_v2');
      localStorage.removeItem('grindr_view_mode_v3');
      localStorage.setItem('grindr_view_mode_v4', 'web');
    } catch {
      /* ignore */
    }
  }, []);

  const [submittedReviewsMap, setSubmittedReviewsMap] = useState<Record<string, ProfileReview[]>>(
    () => {
      try {
        const saved = localStorage.getItem('grindr_profile_reviews_v1');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {
        /* ignore */
      }
      return {};
    }
  );

  const [profiles, setProfiles] = useState<Profile[]>(() => {
    let savedDeleted: string[] = [];
    try {
      const rawDel = localStorage.getItem('grindr_deleted_profiles_v1');
      if (rawDel) {
        const parsed = JSON.parse(rawDel);
        if (Array.isArray(parsed)) savedDeleted = parsed;
      }
    } catch {
      /* ignore */
    }
    const deletedSet = new Set(savedDeleted);
    return deduplicateProfiles(INITIAL_PROFILES)
      .filter((p) => !deletedSet.has(p.id))
      .map((p) =>
        enrichProfileWithReviews({ ...p, updatedAt: CATALOG_UPDATED_AT }, submittedReviewsMap[p.id])
      );
  });

  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const submittedReviewsMapRef = useRef(submittedReviewsMap);
  submittedReviewsMapRef.current = submittedReviewsMap;
  const deletedProfileIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const rawDel = localStorage.getItem('grindr_deleted_profiles_v1');
        if (rawDel) {
          const parsed = JSON.parse(rawDel);
          if (Array.isArray(parsed)) return new Set<string>(parsed);
        }
      } catch {
        /* ignore */
      }
      return new Set<string>();
    })()
  );
  const persistDeletedIds = (ids: Set<string>) => {
    try {
      localStorage.setItem('grindr_deleted_profiles_v1', JSON.stringify(Array.from(ids)));
    } catch {
      /* ignore */
    }
  };

  // Strictly isolated conversations belonging ONLY to this visitor browser (keyed by profileId)
  const visitorStorageKey = `grindr_conversations_${visitorSession.visitorId}`;
  const [visitorConversations, setVisitorConversations] = useState<Record<string, Conversation>>(
    () => {
      try {
        const saved = localStorage.getItem(visitorStorageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') {
            return parsed;
          }
        }
      } catch {
        /* ignore */
      }
      return {};
    }
  );

  // Admin view of ALL isolated visitor conversations (keyed by `${visitorId}__${profileId}`)
  const [adminConversations, setAdminConversations] = useState<Record<string, Conversation>>(() => {
    try {
      const saved = localStorage.getItem('grindr_admin_all_conversations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {
      /* ignore */
    }
    return {};
  });
  const adminConversationsRef = useRef(adminConversations);
  adminConversationsRef.current = adminConversations;

  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [myProfile, setMyProfile] = useState<MyProfileData>(() => {
    const saved = localStorage.getItem('grindr_my_profile');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        /* ignore */
      }
    }
    return DEFAULT_MY_PROFILE;
  });

  // Modal States
  const [activeProfileModal, setActiveProfileModal] = useState<Profile | null>(null);
  const [activeChatProfile, setActiveChatProfile] = useState<Profile | null>(null);
  const [webInitialTab, setWebInitialTab] = useState<WebTab>('grid');
  const [currentWebTab, setCurrentWebTab] = useState<WebTab>('grid');
  const [isGetAppOpen, setIsGetAppOpen] = useState(false);
  const [isUnlimitedOpen, setIsUnlimitedOpen] = useState(false);
  const [isCustomerServiceOpen, setIsCustomerServiceOpen] = useState(false);
  const [customerServiceBanner, setCustomerServiceBanner] = useState<string | null>(null);
  const [infoModalType, setInfoModalType] = useState<InfoModalType | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isMyProfileModalOpen, setIsMyProfileModalOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isAdminConsoleOpen, setIsAdminConsoleOpen] = useState(() => isAdminRouteActive());
  const isAdminConsoleOpenRef = useRef(isAdminConsoleOpen);
  isAdminConsoleOpenRef.current = isAdminConsoleOpen;
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() =>
    Boolean(getAdminAuthToken())
  );

  useEffect(() => {
    setIsAdminAuthenticated(Boolean(getAdminAuthToken()));
    return subscribeAdminAuthChange((authed) => {
      setIsAdminAuthenticated(authed);
    });
  }, []);

  const handleOpenAdminConsole = useCallback(() => {
    setIsAdminConsoleOpen(true);
    if (typeof window !== 'undefined' && !/^\/admin(\/|$)/i.test(window.location.pathname)) {
      try {
        window.history.pushState({ admin: true }, '', '/admin');
      } catch {
        /* ignore */
      }
    }
  }, []);

  const handleCloseAdminConsole = useCallback(() => {
    setIsAdminConsoleOpen(false);
    if (typeof window !== 'undefined' && /^\/admin(\/|$)/i.test(window.location.pathname)) {
      try {
        window.history.pushState(null, '', '/');
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handleRouteChange = () => {
        setIsAdminConsoleOpen(isAdminRouteActive());
      };
      const handleSecretShortcut = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          if (isAdminConsoleOpenRef.current) {
            handleCloseAdminConsole();
          } else {
            handleOpenAdminConsole();
          }
        }
      };
      window.addEventListener('hashchange', handleRouteChange);
      window.addEventListener('popstate', handleRouteChange);
      window.addEventListener('keydown', handleSecretShortcut);
      return () => {
        window.removeEventListener('hashchange', handleRouteChange);
        window.removeEventListener('popstate', handleRouteChange);
        window.removeEventListener('keydown', handleSecretShortcut);
      };
    }
  }, [handleOpenAdminConsole, handleCloseAdminConsole]);

  const appliedDeepLinkProfileRef = useRef(false);
  useEffect(() => {
    if (appliedDeepLinkProfileRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const pid = params.get('profile')?.trim();
    const chatId = params.get('chat')?.trim();

    if (chatId) {
      if (chatId === CUSTOMER_SERVICE_PROFILE_ID) {
        appliedDeepLinkProfileRef.current = true;
        setViewMode('web');
        setLocationGateBypassed(true);
        setIsCustomerServiceOpen(true);
        return;
      }
      const chatMatch = profiles.find((p) => p.id === chatId && !p.isHidden);
      if (chatMatch) {
        appliedDeepLinkProfileRef.current = true;
        setViewMode('web');
        setLocationGateBypassed(true);
        setActiveChatProfile(chatMatch);
        setWebInitialTab('messages');
        return;
      }
      return;
    }

    if (!pid) {
      appliedDeepLinkProfileRef.current = true;
      return;
    }
    const match = profiles.find((p) => p.id === pid && !p.isHidden);
    if (match) {
      appliedDeepLinkProfileRef.current = true;
      setViewMode('web');
      setLocationGateBypassed(true);
      setActiveProfileModal(match);
    }
  }, [profiles]);

  // Keep visitor Web Push subscription synced for late offline replies from escorts or admin
  useEffect(() => {
    void syncExistingPushSubscription('visitor');
  }, [visitorSession.visitorId]);

  // Open the relevant chat immediately when a user clicks an incoming push notification
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; url?: string } | null;
      if (!payload || payload.type !== 'OPEN_CHAT' || !payload.url) return;
      try {
        const parsed = new URL(payload.url, window.location.origin);
        const chatId = parsed.searchParams.get('chat')?.trim();
        if (!chatId) return;
        setViewMode('web');
        setLocationGateBypassed(true);
        if (chatId === CUSTOMER_SERVICE_PROFILE_ID) {
          setIsCustomerServiceOpen(true);
          return;
        }
        const chatMatch = profiles.find((p) => p.id === chatId && !p.isHidden);
        if (chatMatch) {
          setActiveChatProfile(chatMatch);
          setWebInitialTab('messages');
        }
      } catch {
        // Ignore malformed URLs
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [profiles]);

  // Soft chime + flashing unread browser tab title when replies arrive while minimized/backgrounded
  const prevVisitorUnreadRef = useRef<number>(0);
  useEffect(() => {
    if (isAdminConsoleOpen) return;

    let totalUnread = 0;
    let latestSenderName: string | undefined;
    let latestTs = 0;

    for (const [pid, conv] of Object.entries(visitorConversations)) {
      if (!conv) continue;
      const count = conv.unreadCount || 0;
      totalUnread += count;
      if (count > 0) {
        const msgTs = conv.lastMessage?.createdAt || conv.updatedAt || 0;
        if (msgTs >= latestTs) {
          latestTs = msgTs;
          if (pid === CUSTOMER_SERVICE_PROFILE_ID) {
            latestSenderName = 'Support';
          } else {
            const match = profiles.find((p) => p.id === pid);
            latestSenderName = match?.name || 'New reply';
          }
        }
      }
    }

    if (totalUnread > prevVisitorUnreadRef.current) {
      playMessageChime();
    }
    prevVisitorUnreadRef.current = totalUnread;

    if (totalUnread > 0) {
      updateVisitorTabTitleAlert(totalUnread, latestSenderName);
    } else {
      stopVisitorTitleFlash();
    }
  }, [visitorConversations, profiles, isAdminConsoleOpen]);

  useEffect(() => {
    const handleVisibility = () => {
      if (isAdminConsoleOpen) return;
      if (!document.hidden && prevVisitorUnreadRef.current === 0) {
        stopVisitorTitleFlash();
      } else if (prevVisitorUnreadRef.current > 0) {
        updateVisitorTabTitleAlert(prevVisitorUnreadRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAdminConsoleOpen]);

  const [blockedProfileIds, setBlockedProfileIds] = useState<string[]>(() => {
    const saved = localStorage.getItem('grindr_blocked_profiles');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        /* ignore */
      }
    }
    return [];
  });

  const [reports, setReports] = useState<ProfileReport[]>(() => {
    const saved = localStorage.getItem('grindr_profile_reports');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        /* ignore */
      }
    }
    return [];
  });

  const [signInRecords, setSignInRecords] = useState<SignInRecord[]>(() => {
    try {
      const saved = localStorage.getItem('grindr_admin_signin_records');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(
              (r) => r && r.id !== 'rec-init-01' && r.emailOrPhone !== 'alex.demo@web.app'
            )
            .map((r) => {
              const { password: _drop, ...safeRec } = r as SignInRecord & { password?: string };
              return safeRec;
            });
        }
      }
    } catch {
      /* ignore */
    }
    return [];
  });
  const signInRecordsRef = useRef(signInRecords);
  signInRecordsRef.current = signInRecords;

  const [isTyping, setIsTyping] = useState<Record<string, boolean>>({});
  const [responseMetrics, setResponseMetrics] = useState<ResponseMetricsPayload | null>(null);
  const activeChatProfileRef = useRef(activeChatProfile);
  activeChatProfileRef.current = activeChatProfile;
  const isCustomerServiceOpenRef = useRef(isCustomerServiceOpen);
  isCustomerServiceOpenRef.current = isCustomerServiceOpen;

  // Visitor Location Access - Optional GPS or voluntary city/no-location browse
  const [visitorLocationStatus, setVisitorLocationStatus] = useState<
    'prompt' | 'requesting' | 'granted' | 'denied' | 'unavailable'
  >(() => {
    try {
      const verified = localStorage.getItem('grindr_visitor_location_verified_v2');
      const coords = localStorage.getItem('grindr_visitor_coords');
      if (verified === 'granted' && coords) return 'granted';
      if (verified === 'denied') return 'denied';
    } catch {
      /* ignore */
    }
    return 'prompt';
  });

  const [locationGateBypassed, setLocationGateBypassed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('grindr_visitor_location_bypassed') === '1';
    } catch {
      return false;
    }
  });
  const [showManualCityBox, setShowManualCityBox] = useState(false);
  const [manualCityInput, setManualCityInput] = useState(() => {
    try {
      return localStorage.getItem('grindr_visitor_city') || '';
    } catch {
      return '';
    }
  });

  const handleManualCitySubmit = (e?: React.FormEvent, presetCity?: string) => {
    if (e) e.preventDefault();
    const chosenCity = (presetCity ?? manualCityInput).trim().slice(0, 80);
    if (!chosenCity) return;
    setManualCityInput(chosenCity);
    try {
      localStorage.setItem('grindr_visitor_city', chosenCity);
      localStorage.setItem('grindr_visitor_location_bypassed', '1');
    } catch {
      /* ignore */
    }
    setLocationGateBypassed(true);

    const updatedSession = getOrCreateVisitorSession();
    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateNow = new Date().toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const referral = getStoredReferralAttribution();
    const newRecord: SignInRecord = {
      id: `sig_${Date.now().toString(36)}`,
      visitorId: updatedSession.visitorId,
      visitorNumber: Math.floor(Math.random() * 90000 + 10000),
      provider: 'Manual City',
      isReturning: false,
      visitCount: 1,
      name: updatedSession.visitorLabel,
      emailOrPhone: `${updatedSession.visitorId}@grindr.site`,
      authMethod: 'email',
      locationCity: chosenCity,
      locationStatus: 'unavailable',
      timestamp: `${dateNow} at ${timeNow}`,
      dateFormatted: `${dateNow} ${timeNow}`,
      userAgent: navigator.userAgent,
      referralSource: referral.source,
      referralMedium: referral.medium,
      referralCampaign: referral.campaign,
      referrerUrl: referral.referrer,
      status: 'active',
    };
    setSignInRecords((prev) => [
      newRecord,
      ...prev.filter((r) => r.visitorId !== updatedSession.visitorId),
    ]);
    void saveSignInRecordToFirestore(newRecord).catch(() => {});
    broadcastChatEvent({
      type: 'SIGN_IN',
      visitorId: updatedSession.visitorId,
      visitorLabel: updatedSession.visitorLabel,
      signInRecord: newRecord,
    });
  };

  const handleContinueWithoutLocation = () => {
    try {
      localStorage.setItem('grindr_visitor_location_bypassed', '1');
    } catch {
      /* ignore */
    }
    setLocationGateBypassed(true);
  };

  const locationCaptureInFlightRef = useRef(false);
  const locationRequestSeqRef = useRef(0);
  const gpsSignInSentRef = useRef(false);

  const handleRequestVisitorLocation = useCallback(
    (isUserInitiated = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setVisitorLocationStatus('unavailable');
        try {
          localStorage.removeItem('grindr_visitor_location_verified_v2');
          localStorage.removeItem('grindr_visitor_location_status');
        } catch {
          /* ignore */
        }
        return;
      }

      if (locationCaptureInFlightRef.current && !isUserInitiated) {
        return;
      }

      const seq = ++locationRequestSeqRef.current;
      locationCaptureInFlightRef.current = true;
      setVisitorLocationStatus((prev) => (prev === 'granted' ? 'granted' : 'requesting'));

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (seq !== locationRequestSeqRef.current) return;
          setVisitorLocationStatus('granted');
          try {
            localStorage.setItem('grindr_visitor_location_verified_v2', 'granted');
            localStorage.setItem('grindr_visitor_location_status', 'granted');
          } catch {
            /* ignore */
          }

          try {
            const coords = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: Math.round(pos.coords.accuracy),
            };
            let cityName = 'Nearby';
            try {
              const res = await fetch(
                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lng}&zoom=10`
              );
              if (res.ok) {
                const data = await res.json();
                if (data?.address?.country_code) {
                  setDetectedCountryCode(data.address.country_code);
                }
                cityName =
                  data.address?.city ||
                  data.address?.town ||
                  data.address?.suburb ||
                  data.address?.state ||
                  'Nearby';
              }
            } catch {
              /* ignore reverse geocode fallback */
            }

            try {
              localStorage.setItem('grindr_visitor_coords', JSON.stringify(coords));
              localStorage.setItem('grindr_visitor_city', cityName);
            } catch {
              /* ignore */
            }

            const updatedSession = getOrCreateVisitorSession();
            const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateNow = new Date().toLocaleDateString([], {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
            const exactLocation = {
              lat: coords.lat,
              lng: coords.lng,
              accuracy: coords.accuracy,
              city: cityName,
              mapsUrl: `https://maps.google.com/?q=${coords.lat},${coords.lng}`,
              capturedAt: Date.now(),
            };

            const existing = signInRecordsRef.current.find(
              (r) => r.visitorId === updatedSession.visitorId
            );
            const isSameCoords = Boolean(
              existing?.location &&
                Math.abs(existing.location.lat - coords.lat) < 0.001 &&
                Math.abs(existing.location.lng - coords.lng) < 0.001
            );
            const isReturning = Boolean(existing);
            const visitCount = existing?.visitCount
              ? isSameCoords
                ? existing.visitCount
                : existing.visitCount + 1
              : existing
              ? 2
              : 1;
            const referral = getStoredReferralAttribution();
            const newRecord: SignInRecord = {
              id: existing?.id || `sig_${Date.now().toString(36)}`,
              visitorId: updatedSession.visitorId,
              visitorNumber:
                existing?.visitorNumber || Math.floor(Math.random() * 90000 + 10000),
              provider: 'Web Visitor (GPS)',
              isReturning,
              visitCount,
              name: updatedSession.visitorLabel,
              emailOrPhone: `${updatedSession.visitorId}@grindr.site`,
              authMethod: 'email',
              location: exactLocation,
              locationCity: cityName,
              locationStatus: 'granted',
              timestamp: `${dateNow} at ${timeNow}`,
              dateFormatted: `${dateNow} ${timeNow}`,
              userAgent: navigator.userAgent,
              referralSource: existing?.referralSource || referral.source,
              referralMedium: existing?.referralMedium || referral.medium,
              referralCampaign: existing?.referralCampaign || referral.campaign,
              referrerUrl: existing?.referrerUrl || referral.referrer,
              status: 'active',
            };

            setSignInRecords((prev) => [
              newRecord,
              ...prev.filter((r) => r.visitorId !== updatedSession.visitorId),
            ]);
            void saveSignInRecordToFirestore(newRecord).catch(() => {});
            if (!gpsSignInSentRef.current && !isSameCoords) {
              gpsSignInSentRef.current = true;
              broadcastChatEvent({
                type: 'SIGN_IN',
                visitorId: updatedSession.visitorId,
                visitorLabel: updatedSession.visitorLabel,
                signInRecord: newRecord,
              });
            }
          } finally {
            locationCaptureInFlightRef.current = false;
          }
        },
        (err) => {
          if (seq !== locationRequestSeqRef.current) return;
          locationCaptureInFlightRef.current = false;
          const nextStatus: 'denied' | 'unavailable' =
            err && err.code === 1 ? 'denied' : 'unavailable';
          setVisitorLocationStatus(nextStatus);
          try {
            localStorage.removeItem('grindr_visitor_location_status');
            if (nextStatus === 'denied') {
              localStorage.setItem('grindr_visitor_location_verified_v2', 'denied');
            } else {
              localStorage.removeItem('grindr_visitor_location_verified_v2');
            }
          } catch {
            /* ignore */
          }
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }
      );
    },
    [setDetectedCountryCode]
  );

  // Capture referral attribution & verify browser geolocation permission before showing profiles
  useEffect(() => {
    captureReferralAttributionFromLocation();
    let active = true;
    let permStatus: PermissionStatus | null = null;

    const handlePermChange = () => {
      if (!active || !permStatus) return;
      if (permStatus.state === 'granted') {
        handleRequestVisitorLocation(false);
      } else {
        setVisitorLocationStatus(permStatus.state === 'denied' ? 'denied' : 'prompt');
        try {
          localStorage.removeItem('grindr_visitor_location_status');
          if (permStatus.state === 'denied') {
            localStorage.setItem('grindr_visitor_location_verified_v2', 'denied');
          } else {
            localStorage.removeItem('grindr_visitor_location_verified_v2');
          }
        } catch {
          /* ignore */
        }
      }
    };

    const verifyPermissionAndPrompt = async () => {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
          permStatus = await navigator.permissions.query({ name: 'geolocation' });
          if (!active) return;
          permStatus.addEventListener?.('change', handlePermChange);
          if (permStatus.state === 'denied') {
            setVisitorLocationStatus('denied');
            try {
              localStorage.removeItem('grindr_visitor_location_status');
              localStorage.setItem('grindr_visitor_location_verified_v2', 'denied');
            } catch {
              /* ignore */
            }
            return;
          }
          if (permStatus.state === 'prompt') {
            setVisitorLocationStatus('prompt');
            try {
              localStorage.removeItem('grindr_visitor_location_status');
              localStorage.removeItem('grindr_visitor_location_verified_v2');
            } catch {
              /* ignore */
            }
          }
        } catch {
          /* ignore permissions API errors on unsupported browsers */
        }
      }
      if (active && !isAdminRouteActive()) {
        handleRequestVisitorLocation(false);
      }
    };

    void verifyPermissionAndPrompt();
    return () => {
      active = false;
      permStatus?.removeEventListener?.('change', handlePermChange);
    };
  }, [handleRequestVisitorLocation]);

  // Listen for PWA installation confirmation to show a welcome toast/banner
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAppInstalled = () => {
      try {
        localStorage.setItem('grindr_pwa_installed', 'true');
      } catch {}
      setCustomerServiceBanner('🎉 App successfully added to your home screen! You can now launch it anytime like a native app.');
      setIsCustomerServiceOpen(true);
    };
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  // Synchronize canonical URL & OpenGraph URLs cleanly (pinning grindr.site to https://www.grindr.site)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const isProdDomain = window.location.hostname.toLowerCase().endsWith('grindr.site');
    const canonicalOrigin = isProdDomain ? 'https://www.grindr.site' : window.location.origin;
    const currentUrl = `${canonicalOrigin}${window.location.pathname}`;
    const canonicalLink = document.querySelector('link[rel="canonical"]');
    if (canonicalLink) canonicalLink.setAttribute('href', currentUrl);

    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute('content', currentUrl);

    const ogImageUrl = `${canonicalOrigin}/og-image.jpg`;
    const ogLogoUrl = `${canonicalOrigin}/og-logo.png`;
    const ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg) ogImg.setAttribute('content', ogImageUrl);
    const ogImgSecure = document.querySelector('meta[property="og:image:secure_url"]');
    if (ogImgSecure) ogImgSecure.setAttribute('content', ogImageUrl);
    const ogLogo = document.querySelector('meta[property="og:logo"]');
    if (ogLogo) ogLogo.setAttribute('content', ogLogoUrl);
    const twitterImg = document.querySelector('meta[name="twitter:image"]');
    if (twitterImg) twitterImg.setAttribute('content', ogImageUrl);

    const robotsMeta = document.querySelector('meta[name="robots"]');
    if (isAdminConsoleOpen) {
      document.title = 'Admin Console · Grindr.site';
      if (robotsMeta) robotsMeta.setAttribute('content', 'noindex, nofollow');
    } else {
      document.title = 'Grindr.site – Live Radar, Nearby Profiles & Private Chat';
      if (robotsMeta) {
        robotsMeta.setAttribute(
          'content',
          'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
        );
      }
    }
  }, [isAdminConsoleOpen]);

  // Preload & pre-decode all visible profile cards + albums immediately after location permission is granted
  useEffect(() => {
    if (visitorLocationStatus !== 'granted' && !locationGateBypassed && !isAdminConsoleOpen) return;
    preloadProfileCatalog(profiles);
  }, [profiles, visitorLocationStatus, locationGateBypassed, isAdminConsoleOpen]);

  useEffect(() => {
    if (visitorLocationStatus !== 'granted' && !locationGateBypassed && !isAdminConsoleOpen) return;
    preloadConversationMedia(isAdminConsoleOpen ? adminConversations : visitorConversations);
  }, [visitorConversations, adminConversations, visitorLocationStatus, locationGateBypassed, isAdminConsoleOpen]);

  // Always start every top-level view cleanly from the top
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [viewMode, isAdminConsoleOpen]);

  // Hydrate visitor-scoped state & live public catalog on boot
  useEffect(() => {
    let cancelled = false;
    async function hydrateInitial() {
      const [serverState, firestoreProfiles, firestoreStatuses, firestoreReviews, initialMetrics] = await Promise.all([
        fetchServerChatState({ visitorId: visitorSession.visitorId }),
        fetchPublicProfilesFromFirestore(),
        fetchProviderStatusesFromFirestore(),
        fetchPublicReviewsFromFirestore(),
        fetchResponseMetrics(),
      ]);
      if (cancelled) return;

      if (serverState?.responseMetrics) {
        setResponseMetrics(serverState.responseMetrics);
      } else if (initialMetrics) {
        setResponseMetrics(initialMetrics);
      }

      const serverProfiles = Array.isArray(serverState?.profiles) ? serverState.profiles : [];
      if (Array.isArray(serverState?.deletedProfileIds)) {
        for (const id of serverState.deletedProfileIds) {
          deletedProfileIdsRef.current.add(id);
        }
        persistDeletedIds(deletedProfileIdsRef.current);
      }

      const mergedStatuses = {
        ...(firestoreStatuses || {}),
        ...(serverState?.providerStatuses || {}),
      };

      const combinedReviewMap: Record<string, ProfileReview[]> = {
        ...submittedReviewsMapRef.current,
      };
      for (const source of [firestoreReviews, serverState?.profileReviews]) {
        if (!source) continue;
        for (const [pid, list] of Object.entries(source)) {
          if (Array.isArray(list) && list.length > 0) {
            combinedReviewMap[pid] = mergeProfileReviews(combinedReviewMap[pid], list);
          }
        }
      }
      setSubmittedReviewsMap(combinedReviewMap);

      const { list: hydrated, upgraded } = mergeCatalogProfiles({
        currentProfiles: profilesRef.current,
        serverProfiles: deduplicateProfiles(serverProfiles),
        firestoreProfiles: deduplicateProfiles(firestoreProfiles),
        deletedIds: deletedProfileIdsRef.current,
        statuses: mergedStatuses,
        reviewsMap: combinedReviewMap,
      });

      setProfiles((prev) => (areProfileListsEqual(prev, hydrated) ? prev : hydrated));
      if (upgraded || serverProfiles.length === 0) {
        void seedServerProfilesIfEmpty(hydrated);
      }

      if (serverState?.conversations && Object.keys(serverState.conversations).length > 0) {
        const normalizedServerConvs: Record<string, Conversation> = {};
        for (const [k, c] of Object.entries(serverState.conversations)) {
          if (!c) continue;
          const pid = c.profileId || parseConversationId(k).profileId;
          if (pid) normalizedServerConvs[pid] = c;
        }
        const currentActiveId =
          activeChatProfileRef.current?.id ||
          (isCustomerServiceOpenRef.current ? CUSTOMER_SERVICE_PROFILE_ID : undefined);
        setVisitorConversations((prev) =>
          mergeConversationRecords(prev, normalizedServerConvs, currentActiveId)
        );
      }
    }
    void hydrateInitial();
    return () => {
      cancelled = true;
    };
  }, [visitorSession.visitorId]);

  // Real-time Firestore public catalog & availability listeners (pushes admin desk edits across devices)
  useEffect(() => {
    const unsubProfiles = subscribePublicProfilesFromFirestore((fsProfiles) => {
      if (!Array.isArray(fsProfiles) || fsProfiles.length === 0) return;
      const { list: merged } = mergeCatalogProfiles({
        currentProfiles: profilesRef.current,
        firestoreProfiles: deduplicateProfiles(fsProfiles),
        deletedIds: deletedProfileIdsRef.current,
        reviewsMap: submittedReviewsMapRef.current,
      });
      setProfiles((prev) => (areProfileListsEqual(prev, merged) ? prev : merged));
    });

    const unsubStatuses = subscribeProviderStatusesFromFirestore((fsStatuses) => {
      if (!fsStatuses || Object.keys(fsStatuses).length === 0) return;
      setProfiles((prev) => applyProviderStatuses(prev, fsStatuses));
    });

    return () => {
      unsubProfiles();
      unsubStatuses();
    };
  }, []);

  // Fast adaptive sync so Admin Desk profile edits & Telegram/Web replies arrive near-instantly on landing & web
  useEffect(() => {
    if (viewMode === 'login') return;
    let cancelled = false;
    let inFlight = false;
    const pollMs =
      activeChatProfile || isCustomerServiceOpen ? 450 : viewMode === 'web' ? 1100 : 1500;

    const pullVisitorSync = async () => {
      if (cancelled || inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      inFlight = true;
      try {
        const isChatActive = Boolean(activeChatProfileRef.current || isCustomerServiceOpenRef.current);
        const serverState = await fetchServerChatState({
          visitorId: visitorSession.visitorId,
          realtime: isChatActive,
        });
        if (cancelled || !serverState) return;
        if (serverState.responseMetrics) {
          setResponseMetrics(serverState.responseMetrics);
        }

        if (serverState.conversations && Object.keys(serverState.conversations).length > 0) {
          const normalizedServerConvs: Record<string, Conversation> = {};
          for (const [k, c] of Object.entries(serverState.conversations)) {
            if (!c) continue;
            const pid = c.profileId || parseConversationId(k).profileId;
            if (pid) normalizedServerConvs[pid] = c;
          }
          const currentActiveId =
            activeChatProfileRef.current?.id ||
            (isCustomerServiceOpenRef.current ? CUSTOMER_SERVICE_PROFILE_ID : undefined);
          let shouldAutoOpenCs = false;
          const csIncoming = normalizedServerConvs[CUSTOMER_SERVICE_PROFILE_ID];
          const nowTs = Date.now();
          setVisitorConversations((prev) => {
            if (csIncoming && !isCustomerServiceOpenRef.current) {
              const prevCsIds = new Set((prev[CUSTOMER_SERVICE_PROFILE_ID]?.messages || []).map((m) => m.id));
              const hasFreshReply = (csIncoming.messages || []).some(
                (m) =>
                  m.id &&
                  m.senderId !== 'me' &&
                  !m.read &&
                  !prevCsIds.has(m.id) &&
                  typeof m.createdAt === 'number' &&
                  nowTs - m.createdAt < 120_000
              );
              if (hasFreshReply) {
                shouldAutoOpenCs = true;
              }
            }
            return mergeConversationRecords(
              prev,
              normalizedServerConvs,
              currentActiveId
            );
          });
          if (shouldAutoOpenCs) {
            setIsCustomerServiceOpen(true);
          }
        }

        if (Array.isArray(serverState.deletedProfileIds)) {
          let deletedChanged = false;
          for (const id of serverState.deletedProfileIds) {
            if (!deletedProfileIdsRef.current.has(id)) {
              deletedProfileIdsRef.current.add(id);
              deletedChanged = true;
            }
          }
          if (deletedChanged) {
            persistDeletedIds(deletedProfileIdsRef.current);
          }
        }

        let reviewMap = submittedReviewsMapRef.current;
        if (serverState.profileReviews && Object.keys(serverState.profileReviews).length > 0) {
          const nextReviewMap: Record<string, ProfileReview[]> = { ...reviewMap };
          let reviewsChanged = false;
          for (const [pid, list] of Object.entries(serverState.profileReviews)) {
            if (Array.isArray(list) && list.length > 0) {
              const mergedRevs = mergeProfileReviews(nextReviewMap[pid], list);
              if ((nextReviewMap[pid]?.length || 0) !== mergedRevs.length) {
                nextReviewMap[pid] = mergedRevs;
                reviewsChanged = true;
              }
            }
          }
          if (reviewsChanged) {
            reviewMap = nextReviewMap;
            setSubmittedReviewsMap(nextReviewMap);
          }
        }

        const serverProfiles = Array.isArray(serverState.profiles) ? serverState.profiles : [];
        const serverById = new Map(serverProfiles.map((p) => [p.id, p]));
        const currentById = new Map(profilesRef.current.map((p) => [p.id, p]));

        // Avoid letting older cached providerStatuses override a newer local/optimistic profile edit
        const safeStatuses: Record<string, string> = {};
        if (serverState.providerStatuses) {
          for (const [pid, st] of Object.entries(serverState.providerStatuses)) {
            const cur = currentById.get(pid);
            const srv = serverById.get(pid);
            if (cur && srv && (cur.updatedAt || 0) > (srv.updatedAt || 0)) {
              continue;
            }
            safeStatuses[pid] = st;
          }
        }

        if (serverProfiles.length > 0 || Object.keys(safeStatuses).length > 0) {
          const { list: merged } = mergeCatalogProfiles({
            currentProfiles: profilesRef.current,
            serverProfiles: deduplicateProfiles(serverProfiles),
            deletedIds: deletedProfileIdsRef.current,
            statuses: safeStatuses,
            reviewsMap: reviewMap,
          });
          setProfiles((prev) => (areProfileListsEqual(prev, merged) ? prev : merged));
        }
      } finally {
        inFlight = false;
      }
    };

    if (activeChatProfile || isCustomerServiceOpen) {
      void pullVisitorSync();
    }

    const intervalId = window.setInterval(pullVisitorSync, pollMs);
    const onVisibility = () => {
      if (!document.hidden) void pullVisitorSync();
    };
    window.addEventListener('focus', onVisibility);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onVisibility);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [viewMode, visitorSession.visitorId, activeChatProfile?.id, isCustomerServiceOpen]);

  // Real-time Firestore listener for Customer Service & active visitor conversations
  // Ensures Telegram bot webhook replies (e.g. from grindr.site) appear instantaneously in the visitor UI
  const subscribedConversationProfileKey = useMemo(() => {
    const ids = new Set<string>([CUSTOMER_SERVICE_PROFILE_ID]);
    if (activeChatProfile?.id) ids.add(activeChatProfile.id);
    for (const [key, conv] of Object.entries(visitorConversations)) {
      const pid = conv?.profileId || parseConversationId(key).profileId;
      if (pid && ids.size < 10) ids.add(pid);
    }
    return Array.from(ids).sort().join('|');
  }, [activeChatProfile?.id, Object.keys(visitorConversations).length]);

  useEffect(() => {
    if (viewMode === 'login' || !visitorSession.visitorId) return;
    const pids = subscribedConversationProfileKey.split('|').filter(Boolean);
    const unsubs: Array<() => void> = [];

    for (const pid of pids) {
      const cid = buildConversationId(visitorSession.visitorId, pid);
      let initialized = false;
      const knownMsgIds = new Set<string>();

      const unsub = subscribeConversationMessagesFromFirestore(cid, (fsMessages) => {
        if (!Array.isArray(fsMessages) || fsMessages.length === 0) return;

        let hasNewIncomingPartnerReply = false;
        if (initialized) {
          hasNewIncomingPartnerReply = fsMessages.some(
            (m) => m.id && m.senderId !== 'me' && !knownMsgIds.has(m.id)
          );
        } else {
          // If a Telegram reply just arrived right before initial mount (e.g. within 90s), still mark unseen
          const now = Date.now();
          hasNewIncomingPartnerReply = fsMessages.some(
            (m) =>
              m.id &&
              m.senderId !== 'me' &&
              !m.read &&
              typeof m.createdAt === 'number' &&
              now - m.createdAt < 90_000
          );
        }
        for (const m of fsMessages) {
          if (m.id) knownMsgIds.add(m.id);
        }
        initialized = true;

        const incomingConv: Conversation = {
          conversationId: cid,
          visitorId: visitorSession.visitorId,
          visitorLabel: visitorSession.visitorLabel,
          profileId: pid,
          unreadCount: 0,
          adminUnreadCount: 0,
          messages: fsMessages,
          lastMessage: fsMessages[fsMessages.length - 1],
          updatedAt: Date.now(),
        };

        const currentActiveId =
          activeChatProfileRef.current?.id ||
          (isCustomerServiceOpenRef.current ? CUSTOMER_SERVICE_PROFILE_ID : undefined);

        setVisitorConversations((prev) => {
          const existing = prev[pid];
          const existingIds = new Set((existing?.messages || []).map((m) => m.id));
          const deletedSet = new Set(existing?.deletedMessageIds || []);
          const unseenPartnerCount = fsMessages.filter(
            (m) => m.senderId !== 'me' && !m.read && !existingIds.has(m.id) && !deletedSet.has(m.id)
          ).length;

          const isViewingThis = currentActiveId === pid;
          const merged = mergeConversationRecords(
            prev,
            {
              [pid]: {
                ...incomingConv,
                unreadCount: isViewingThis
                  ? 0
                  : (existing?.unreadCount || 0) + unseenPartnerCount,
              },
            },
            currentActiveId
          );
          return merged;
        });

        setAdminConversations((prev) =>
          mergeConversationRecords(prev, { [cid]: incomingConv })
        );

        if (
          hasNewIncomingPartnerReply &&
          pid === CUSTOMER_SERVICE_PROFILE_ID &&
          !isCustomerServiceOpenRef.current
        ) {
          setIsCustomerServiceOpen(true);
        }
      });

      unsubs.push(unsub);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [viewMode, visitorSession.visitorId, visitorSession.visitorLabel, subscribedConversationProfileKey]);

  // When Admin Console opens AND is authenticated, hydrate ALL visitor threads, sign-in records & reports from server
  useEffect(() => {
    if (!isAdminConsoleOpen || !isAdminAuthenticated) return;
    let cancelled = false;
    let inFlight = false;

    const pullAdminState = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const adminState = await fetchServerChatState({ admin: true, realtime: true });
        if (cancelled || !adminState) return;
        if (adminState.conversations && Object.keys(adminState.conversations).length > 0) {
          setAdminConversations((prev) => mergeConversationRecords(prev, adminState.conversations));
        }
        if (Array.isArray(adminState.signInRecords) && adminState.signInRecords.length > 0) {
          setSignInRecords((prev) => {
            const byId = new Map<string, SignInRecord>();
            for (const rawRec of adminState.signInRecords) {
              const { password: _drop, ...safeRec } = rawRec as SignInRecord & { password?: string };
              byId.set(safeRec.id, safeRec);
            }
            for (const r of prev) if (!byId.has(r.id)) byId.set(r.id, r);
            return Array.from(byId.values());
          });
        }
        if (Array.isArray(adminState.reports) && adminState.reports.length > 0) {
          setReports((prev) => {
            const byId = new Map<string, ProfileReport>();
            for (const r of adminState.reports) byId.set(r.id, r);
            for (const r of prev) if (!byId.has(r.id)) byId.set(r.id, r);
            return Array.from(byId.values());
          });
        }
      } finally {
        inFlight = false;
      }
    };

    void pullAdminState();
    const intervalId = window.setInterval(pullAdminState, 500);

    const onWake = () => {
      void pullAdminState();
    };
    window.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [isAdminConsoleOpen, isAdminAuthenticated]);

  // Persist local caches safely
  useEffect(() => {
    try {
      localStorage.setItem(visitorStorageKey, JSON.stringify(visitorConversations));
    } catch {
      /* ignore */
    }
  }, [visitorConversations, visitorStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_admin_all_conversations', JSON.stringify(adminConversations));
    } catch {
      /* ignore */
    }
  }, [adminConversations]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_my_profile', JSON.stringify(myProfile));
    } catch {
      /* ignore */
    }
  }, [myProfile]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_blocked_profiles', JSON.stringify(blockedProfileIds));
    } catch {
      /* ignore */
    }
  }, [blockedProfileIds]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_profile_reports', JSON.stringify(reports));
    } catch {
      /* ignore */
    }
  }, [reports]);

  useEffect(() => {
    try {
      const sanitized = signInRecords.map((r) => {
        const { password: _drop, ...safeRec } = r as SignInRecord & { password?: string };
        return safeRec;
      });
      localStorage.setItem('grindr_admin_signin_records', JSON.stringify(sanitized));
    } catch {
      /* ignore */
    }
  }, [signInRecords]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_profile_reviews_v1', JSON.stringify(submittedReviewsMap));
    } catch {
      /* ignore */
    }
  }, [submittedReviewsMap]);

  // Keep open profile modal & chat header synchronized with live Admin Desk edits
  useEffect(() => {
    if (activeProfileModal) {
      const match = profiles.find((p) => p.id === activeProfileModal.id && !p.isHidden);
      if (!match) {
        setActiveProfileModal(null);
      } else if (match !== activeProfileModal) {
        setActiveProfileModal(match);
      }
    }
    if (activeChatProfile) {
      const match = profiles.find((p) => p.id === activeChatProfile.id && !p.isHidden);
      if (!match) {
        setActiveChatProfile(null);
      } else if (match !== activeChatProfile) {
        setActiveChatProfile(match);
      }
    }
  }, [profiles, activeProfileModal, activeChatProfile]);

  const handleBlockProfile = (profileId: string) => {
    setBlockedProfileIds((prev) => [...prev, profileId]);
    setActiveChatProfile(null);
  };

  const handleReportProfile = (
    profileId: string,
    reason: string,
    details?: string,
    autoBlock?: boolean
  ) => {
    const target = profiles.find((p) => p.id === profileId);
    const newReport: ProfileReport = {
      id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId,
      profileName: target?.name || 'User',
      reason,
      details,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'pending',
    };
    setReports((prev) => [newReport, ...prev]);
    void syncReportToServer(newReport);
    void saveReportToFirestore(newReport);

    if (autoBlock) {
      handleBlockProfile(profileId);
    }
  };

  const handleResolveReport = (reportId: string) => {
    setReports((prev) =>
      prev.map((r) => (r.id === reportId ? { ...r, status: 'resolved' } : r))
    );
    void resolveServerReport(reportId);
    void updateReportStatusInFirestore(reportId, 'resolved');
  };

  const handleDeleteSignInRecord = (id: string) => {
    setSignInRecords((prev) => prev.filter((r) => r.id !== id));
    void deleteServerSignInRecord(id);
    void deleteSignInRecordFromFirestore(id);
  };

  const handleClearSignInRecords = () => {
    setSignInRecords([]);
    void clearServerSignInRecords();
  };

  // Real-time SSE & BroadcastChannel listener with strict visitorId isolation
  useEffect(() => {
    const unsubscribe = subscribeToChatEvents((event) => {
      if (event.type === 'PROFILES_UPDATED' && Array.isArray(event.profiles)) {
        if (Array.isArray(event.deletedProfileIds)) {
          deletedProfileIdsRef.current = new Set(event.deletedProfileIds);
          persistDeletedIds(deletedProfileIdsRef.current);
        }
        const { list: merged } = mergeCatalogProfiles({
          currentProfiles: profilesRef.current,
          serverProfiles: deduplicateProfiles(event.profiles),
          deletedIds: deletedProfileIdsRef.current,
          reviewsMap: submittedReviewsMapRef.current,
        });
        setProfiles((prev) => (areProfileListsEqual(prev, merged) ? prev : merged));
        return;
      }

      if (event.type === 'PROVIDER_STATUSES_UPDATED' && event.providerStatuses) {
        setProfiles((prev) => applyProviderStatuses(prev, event.providerStatuses));
        return;
      }

      if (event.type === 'REPORT_CREATED' && event.report) {
        const rep = event.report;
        setReports((prev) => (prev.some((r) => r.id === rep.id) ? prev : [rep, ...prev]));
        return;
      }

      if (event.type === 'NEW_REVIEW' && event.profileId && event.review) {
        const pid = event.profileId;
        const incomingRev = event.review;
        setSubmittedReviewsMap((prev) => ({
          ...prev,
          [pid]: mergeProfileReviews(prev[pid], [incomingRev]),
        }));
        setProfiles((prev) =>
          prev.map((p) => {
            if (p.id !== pid) return p;
            const merged = mergeProfileReviews(p.reviews, [incomingRev]);
            const summary = computeRatingSummary(merged);
            return {
              ...p,
              reviews: merged,
              rating: summary.average,
              reviewCount: summary.count,
            };
          })
        );
        return;
      }

      if (event.type === 'SIGN_IN' && event.signInRecord) {
        const record = event.signInRecord;
        setSignInRecords((prev) => {
          const idx = prev.findIndex((r) => r.id === record.id);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = { ...prev[idx], ...record };
            return next;
          }
          return [record, ...prev];
        });
        return;
      }

      if (event.type === 'SSE_RECONNECTED') {
        void fetchServerChatState({
          visitorId: visitorSession.visitorId,
          realtime: Boolean(activeChatProfileRef.current || isCustomerServiceOpenRef.current),
        }).then((serverState) => {
          if (!serverState?.conversations) return;
          const normalizedServerConvs: Record<string, Conversation> = {};
          for (const [k, c] of Object.entries(serverState.conversations)) {
            if (!c) continue;
            const pid = c.profileId || parseConversationId(k).profileId;
            if (pid) normalizedServerConvs[pid] = c;
          }
          if (Object.keys(normalizedServerConvs).length === 0) return;
          setVisitorConversations((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [pid, incoming] of Object.entries(normalizedServerConvs)) {
              const existing = prev[pid];
              if (!existing) {
                next[pid] = incoming;
                changed = true;
                continue;
              }
              const mergedMsgs = sortMessagesByTime(
                Array.from(
                  new Map(
                    [...(existing.messages || []), ...(incoming.messages || [])].map((m) => [m.id, m])
                  ).values()
                )
              );
              if (mergedMsgs.length !== (existing.messages || []).length) {
                next[pid] = {
                  ...existing,
                  ...incoming,
                  messages: mergedMsgs,
                  lastMessage: mergedMsgs[mergedMsgs.length - 1] || incoming.lastMessage,
                };
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        });
        return;
      }

      const evVisitorId = (event.visitorId || 'visitor_default').trim();
      const evVisitorLower = evVisitorId.toLowerCase();
      const myVisitorLower = visitorSession.visitorId.trim().toLowerCase();
      const myTag = myVisitorLower.slice(-4);
      const isForMyBrowser =
        evVisitorLower === myVisitorLower ||
        (myTag.length === 4 &&
          (evVisitorLower === `vis_tag_${myTag}` || myVisitorLower === `vis_tag_${evVisitorLower.slice(-4)}`));

      if (event.type === 'NEW_MESSAGE' && event.message && event.profileId) {
        const msg = event.message;
        const pid = event.profileId;
        const cid = event.conversationId || buildConversationId(evVisitorId, pid);
        const isEscortMsg = event.senderRole === 'escort' || msg.senderId !== 'me';

        if (event.fromTelegram) {
          void saveMessageToFirestore(cid, evVisitorId, pid, msg);
        }

        // 1. Update Admin multi-visitor store
        setAdminConversations((prev) => {
          const currentConv = getSafeConversation(
            prev[cid],
            pid,
            msg,
            evVisitorId,
            event.visitorLabel
          );
          if (currentConv.messages.some((m) => m.id === msg.id)) return prev;
          const updatedMsgs = sortMessagesByTime([...currentConv.messages, msg]);
          const latestMsg = updatedMsgs[updatedMsgs.length - 1] || msg;
          return {
            ...prev,
            [cid]: {
              ...currentConv,
              visitorLabel: event.visitorLabel || currentConv.visitorLabel,
              visitorLanguage: event.visitorLanguage || currentConv.visitorLanguage,
              visitorLanguageName: event.visitorLanguageName || currentConv.visitorLanguageName,
              lastMessage: latestMsg,
              updatedAt: Date.now(),
              unreadCount: isEscortMsg ? currentConv.unreadCount + 1 : currentConv.unreadCount,
              adminUnreadCount: !isEscortMsg
                ? (currentConv.adminUnreadCount || 0) + 1
                : currentConv.adminUnreadCount || 0,
              messages: updatedMsgs,
            },
          };
        });

        // 2. Update Visitor store ONLY if this message belongs to THIS browser's visitorId
        if (isForMyBrowser) {
          setVisitorConversations((prev) => {
            const currentConv = getSafeConversation(prev[pid], pid, msg, visitorSession.visitorId);
            if (currentConv.messages.some((m) => m.id === msg.id)) return prev;
            const updatedMsgs = sortMessagesByTime([...currentConv.messages, msg]);
            const latestMsg = updatedMsgs[updatedMsgs.length - 1] || msg;
            return {
              ...prev,
              [pid]: {
                ...currentConv,
                visitorLanguage: event.visitorLanguage || currentConv.visitorLanguage,
                visitorLanguageName: event.visitorLanguageName || currentConv.visitorLanguageName,
                lastMessage: latestMsg,
                unreadCount: isEscortMsg
                  ? activeChatProfileRef.current?.id === pid ||
                    (isCustomerServiceOpenRef.current && pid === CUSTOMER_SERVICE_PROFILE_ID)
                    ? 0
                    : currentConv.unreadCount + 1
                  : currentConv.unreadCount,
                messages: updatedMsgs,
              },
            };
          });
          if (isEscortMsg && pid === CUSTOMER_SERVICE_PROFILE_ID && !isCustomerServiceOpenRef.current) {
            setIsCustomerServiceOpen(true);
          }
          if (isEscortMsg) {
            const viewingThisChat =
              activeChatProfileRef.current?.id === pid ||
              (isCustomerServiceOpenRef.current && pid === CUSTOMER_SERVICE_PROFILE_ID);
            const tabHidden = typeof document !== 'undefined' && document.hidden;
            if (!viewingThisChat || tabHidden) {
              playMessageChime();
            }
          }
        }
      } else if (event.type === 'MESSAGE_UPDATED' && event.message && event.profileId) {
        const msg = event.message;
        const pid = event.profileId;
        const cid = event.conversationId || buildConversationId(evVisitorId, pid);
        const patchConv = (conv: Conversation | undefined): Conversation | undefined => {
          if (!conv) return conv;
          const idx = conv.messages.findIndex((m) => m.id === msg.id);
          if (idx === -1) return conv;
          const updatedMsgs = [...conv.messages];
          updatedMsgs[idx] = { ...updatedMsgs[idx], ...msg };
          return {
            ...conv,
            visitorLanguage: event.visitorLanguage || conv.visitorLanguage,
            visitorLanguageName: event.visitorLanguageName || conv.visitorLanguageName,
            messages: updatedMsgs,
            lastMessage:
              conv.lastMessage?.id === msg.id ? updatedMsgs[idx] : updatedMsgs[updatedMsgs.length - 1] || conv.lastMessage,
            updatedAt: Date.now(),
          };
        };
        setAdminConversations((prev) => {
          const next = patchConv(prev[cid]);
          return next ? { ...prev, [cid]: next } : prev;
        });
        if (isForMyBrowser) {
          setVisitorConversations((prev) => {
            const next = patchConv(prev[pid]);
            return next ? { ...prev, [pid]: next } : prev;
          });
        }
      } else if (event.type === 'MESSAGE_DELETED' && event.messageId && event.profileId) {
        const mid = event.messageId;
        const pid = event.profileId;
        const cid = event.conversationId || buildConversationId(evVisitorId, pid);
        const removeFromConv = (conv: Conversation | undefined): Conversation | undefined => {
          if (!conv) return conv;
          const filtered = conv.messages.filter((m) => m.id !== mid);
          const deletedIds = Array.from(new Set([...(conv.deletedMessageIds || []), mid])).slice(-50);
          const fallbackLast: ChatMessage = filtered[filtered.length - 1] || {
            id: '0',
            senderId: 'me',
            text: '',
            timestamp: '',
            read: true,
          };
          return {
            ...conv,
            messages: filtered,
            deletedMessageIds: deletedIds,
            lastMessage: fallbackLast,
            updatedAt: Date.now(),
          };
        };
        setAdminConversations((prev) => {
          const next = removeFromConv(prev[cid]);
          return next ? { ...prev, [cid]: next } : prev;
        });
        if (isForMyBrowser) {
          setVisitorConversations((prev) => {
            const next = removeFromConv(prev[pid]);
            return next ? { ...prev, [pid]: next } : prev;
          });
        }
      } else if (event.type === 'MESSAGES_READ' && event.profileId) {
        const pid = event.profileId;
        const cid = event.conversationId || buildConversationId(evVisitorId, pid);
        const byEscort = event.senderRole === 'escort';
        const readAt =
          event.readAt ||
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        setAdminConversations((prev) => {
          const raw = prev[cid];
          if (!raw) return prev;
          const conv = getSafeConversation(raw, pid, undefined, evVisitorId);
          const updatedMsgs = conv.messages.map((m) => {
            if (byEscort && m.senderId === 'me') {
              return {
                ...m,
                read: true,
                readByAdmin: true,
                deliveryStatus: 'read' as const,
                readAt: m.readAt || readAt,
              };
            }
            if (!byEscort && m.senderId !== 'me') {
              return {
                ...m,
                read: true,
                deliveryStatus: 'read' as const,
                readAt: m.readAt || readAt,
              };
            }
            return m;
          });
          return {
            ...prev,
            [cid]: {
              ...conv,
              unreadCount: byEscort ? conv.unreadCount : 0,
              adminUnreadCount: byEscort ? 0 : conv.adminUnreadCount || 0,
              lastMessage: updatedMsgs[updatedMsgs.length - 1] || conv.lastMessage,
              messages: updatedMsgs,
            },
          };
        });

        if (isForMyBrowser) {
          setVisitorConversations((prev) => {
            const raw = prev[pid];
            if (!raw) return prev;
            const conv = getSafeConversation(raw, pid, undefined, visitorSession.visitorId);
            const updatedMsgs = conv.messages.map((m) => {
              if (byEscort && m.senderId === 'me') {
                return {
                  ...m,
                  read: true,
                  readByAdmin: true,
                  deliveryStatus: 'read' as const,
                  readAt: m.readAt || readAt,
                };
              }
              if (!byEscort && m.senderId !== 'me') {
                return {
                  ...m,
                  read: true,
                  deliveryStatus: 'read' as const,
                  readAt: m.readAt || readAt,
                };
              }
              return m;
            });
            return {
              ...prev,
              [pid]: {
                ...conv,
                unreadCount: byEscort ? conv.unreadCount : 0,
                lastMessage: updatedMsgs[updatedMsgs.length - 1] || conv.lastMessage,
                messages: updatedMsgs,
              },
            };
          });
        }
      } else if (event.type === 'MEDIA_EXPIRED' && event.messageId) {
        const mid = event.messageId;
        const markExpiredInMap = (map: Record<string, Conversation>) => {
          const updated = { ...map };
          for (const [k, conv] of Object.entries(updated)) {
            if (!conv) continue;
            const msgList = Array.isArray(conv.messages) ? conv.messages : [];
            const idx = msgList.findIndex((m) => m.id === mid);
            if (idx !== -1) {
              const updatedMessages = [...msgList];
              updatedMessages[idx] = { ...updatedMessages[idx], isExpired: true };
              updated[k] = { ...conv, messages: updatedMessages };
            }
          }
          return updated;
        };
        setAdminConversations(markExpiredInMap);
        if (isForMyBrowser) {
          setVisitorConversations(markExpiredInMap);
        }
      } else if (
        event.type === 'TYPING' &&
        event.profileId &&
        event.senderRole === 'escort' &&
        isForMyBrowser
      ) {
        const pid = event.profileId;
        setIsTyping((prev) => ({
          ...prev,
          [pid]: Boolean(event.isTyping),
        }));
      }
    });

    return () => {
      unsubscribe();
    };
  }, [visitorSession.visitorId]);

  // Favorites toggle
  const handleToggleFavorite = (profileId: string) => {
    setProfiles((prev) =>
      prev.map((p) => (p.id === profileId ? { ...p, isFavorite: !p.isFavorite } : p))
    );
  };

  // Submit visitor review to profile
  const handleAddReview = (
    profileId: string,
    payload: { authorName: string; rating: number; comment: string; tag?: string }
  ) => {
    const now = Date.now();
    const cleanComment = payload.comment.trim().slice(0, 800);
    if (cleanComment.length < 2) return;
    const newReview: ProfileReview = {
      id: `rev_${now}_${Math.random().toString(36).slice(2, 6)}`,
      profileId,
      authorName: payload.authorName.trim().slice(0, 80) || 'Verified Visitor',
      rating: Math.max(1, Math.min(5, Math.round(Number(payload.rating) || 5))),
      comment: cleanComment,
      dateFormatted: new Date(now).toLocaleDateString([], { month: 'short', day: 'numeric' }),
      createdAt: now,
      isVerified: true,
      tag: payload.tag?.trim().slice(0, 48) || undefined,
    };

    setSubmittedReviewsMap((prev) => ({
      ...prev,
      [profileId]: mergeProfileReviews(prev[profileId], [newReview]),
    }));

    setProfiles((prev) =>
      prev.map((p) => {
        if (p.id !== profileId) return p;
        const merged = mergeProfileReviews(p.reviews, [newReview]);
        const summary = computeRatingSummary(merged);
        return {
          ...p,
          reviews: merged,
          rating: summary.average,
          reviewCount: summary.count,
        };
      })
    );

    void submitProfileReviewToServer(profileId, newReview);
    void saveReviewToFirestore(newReview);
    broadcastChatEvent({
      type: 'NEW_REVIEW',
      profileId,
      review: newReview,
    });
  };

  // Start chat with a profile (Visitor side)
  const handleStartChat = (profile: Profile) => {
    setActiveProfileModal(null);
    setActiveChatProfile(profile);
    setWebInitialTab('messages');
    if (viewMode !== 'web') {
      setViewMode('web');
    }
    setVisitorConversations((prev) => {
      const existing = prev[profile.id];
      if (!existing) return prev;
      return {
        ...prev,
        [profile.id]: {
          ...existing,
          unreadCount: 0,
        },
      };
    });
  };

  const handleOpenPrivateChat = (profile?: Profile) => {
    const visible = profiles.filter((p) => !p.isHidden);
    const target = profile || visible.find((p) => p.id === 'derek-muscular') || visible[0];
    if (target) {
      setActiveChatProfile(target);
    }
    setWebInitialTab('messages');
    setViewMode('web');
  };

  // Mark conversation read by either visitor or admin/escort
  const handleMarkConversationAsRead = (
    profileId: string,
    byRole: 'visitor' | 'escort' = 'visitor',
    overrideVisitorId?: string,
    overrideConversationId?: string
  ) => {
    const targetVid = overrideVisitorId || visitorSession.visitorId;
    const targetCid = overrideConversationId || buildConversationId(targetVid, profileId);
    const readAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const markReadUpdater = (conv: Conversation): Conversation => {
      const safe = getSafeConversation(conv, profileId, undefined, targetVid);
      const updatedMsgs = safe.messages.map((m) => {
        if (byRole === 'escort' && m.senderId === 'me') {
          return {
            ...m,
            read: true,
            readByAdmin: true,
            deliveryStatus: 'read' as const,
            readAt: m.readAt || readAt,
          };
        }
        if (byRole === 'visitor' && m.senderId !== 'me') {
          return {
            ...m,
            read: true,
            deliveryStatus: 'read' as const,
            readAt: m.readAt || readAt,
          };
        }
        return m;
      });
      return {
        ...safe,
        unreadCount: byRole === 'visitor' ? 0 : safe.unreadCount,
        adminUnreadCount: byRole === 'escort' ? 0 : safe.adminUnreadCount || 0,
        lastMessage: updatedMsgs[updatedMsgs.length - 1] || safe.lastMessage,
        messages: updatedMsgs,
      };
    };

    if (targetVid === visitorSession.visitorId) {
      setVisitorConversations((prev) =>
        prev[profileId] ? { ...prev, [profileId]: markReadUpdater(prev[profileId]) } : prev
      );
    }

    setAdminConversations((prev) =>
      prev[targetCid] ? { ...prev, [targetCid]: markReadUpdater(prev[targetCid]) } : prev
    );

    broadcastChatEvent({
      type: 'MESSAGES_READ',
      conversationId: targetCid,
      visitorId: targetVid,
      profileId,
      senderRole: byRole,
      readAt,
    });
  };

  // Visitor sends message (strictly tagged with visitorSession.visitorId)
  const appendVisitorMessage = (profileId: string, newMsg: ChatMessage, asPartner = false) => {
    const vid = visitorSession.visitorId;
    const cid = buildConversationId(vid, profileId);

    setVisitorConversations((prev) => {
      const currentConv = getSafeConversation(
        prev[profileId],
        profileId,
        newMsg,
        vid,
        visitorSession.visitorLabel
      );
      const updatedMsgs = sortMessagesByTime([...currentConv.messages, newMsg]);
      return {
        ...prev,
        [profileId]: {
          ...currentConv,
          unreadCount: asPartner ? currentConv.unreadCount + 1 : 0,
          lastMessage: updatedMsgs[updatedMsgs.length - 1] || newMsg,
          messages: updatedMsgs,
        },
      };
    });

    setAdminConversations((prev) => {
      const currentConv = getSafeConversation(
        prev[cid],
        profileId,
        newMsg,
        vid,
        visitorSession.visitorLabel
      );
      const updatedMsgs = sortMessagesByTime([...currentConv.messages, newMsg]);
      const nextConv: Conversation = {
        ...currentConv,
        visitorLanguage: !asPartner ? language : currentConv.visitorLanguage,
        visitorLanguageName: !asPartner ? languageName : currentConv.visitorLanguageName,
        adminUnreadCount: asPartner
          ? currentConv.adminUnreadCount || 0
          : (currentConv.adminUnreadCount || 0) + 1,
        lastMessage: updatedMsgs[updatedMsgs.length - 1] || newMsg,
        messages: updatedMsgs,
        updatedAt: Date.now(),
      };
      return {
        ...prev,
        [cid]: nextConv,
      };
    });
    void saveMessageToFirestore(cid, vid, profileId, newMsg);

    const targetProfile =
      profileId === CUSTOMER_SERVICE_PROFILE_ID
        ? CUSTOMER_SERVICE_PROFILE
        : profiles.find((p) => p.id === profileId);

    broadcastChatEvent({
      type: 'NEW_MESSAGE',
      conversationId: cid,
      visitorId: vid,
      visitorLabel: visitorSession.visitorLabel,
      visitorLanguage: !asPartner ? language : undefined,
      visitorLanguageName: !asPartner ? languageName : undefined,
      profileId,
      providerName: targetProfile?.name,
      providerImage: targetProfile?.image,
      senderRole: asPartner ? 'escort' : 'visitor',
      message: newMsg,
    });
  };

  const handleSendMessage = (profileId: string, text: string, options?: Partial<ChatMessage>) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const isPartner = Boolean(options?.senderId && options.senderId !== 'me');
    const newMsg: ChatMessage = {
      id: `msg-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: isPartner ? profileId : 'me',
      visitorId: visitorSession.visitorId,
      text,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: isPartner,
      deliveryStatus: 'delivered',
      ...options,
    };
    appendVisitorMessage(profileId, newMsg, isPartner);
  };

  const handleSendTap = (profile: Profile, tap: TapType, asPartner?: boolean) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tapMsg: ChatMessage = {
      id: `tap-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: asPartner ? profile.id : 'me',
      visitorId: visitorSession.visitorId,
      tapType: tap,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: Boolean(asPartner),
      deliveryStatus: 'delivered',
    };
    appendVisitorMessage(profile.id, tapMsg, Boolean(asPartner));
  };

  const handleSendExpiringPhoto = (profileId: string, asPartner?: boolean) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const recipient = profiles.find((p) => p.id === profileId);
    const expMsg: ChatMessage = {
      id: `exp-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: asPartner ? profileId : 'me',
      visitorId: visitorSession.visitorId,
      mediaType: 'image',
      imageUrl: recipient?.image || '/assets/images/portrait_alei_main.jpg',
      isExpiring: true,
      viewOnceSeconds: 10,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: Boolean(asPartner),
      deliveryStatus: 'delivered',
    };
    appendVisitorMessage(profileId, expMsg, Boolean(asPartner));
  };

  const handleSendLocation = (profileId: string, asPartner?: boolean) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const locMsg: ChatMessage = {
      id: `loc-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: asPartner ? profileId : 'me',
      visitorId: visitorSession.visitorId,
      isLocation: true,
      locationName: 'Nearby Location',
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: Boolean(asPartner),
      deliveryStatus: 'delivered',
    };
    appendVisitorMessage(profileId, locMsg, Boolean(asPartner));
  };

  const handleExpireMessage = (messageId: string) => {
    const markExpired = (map: Record<string, Conversation>) => {
      const updated = { ...map };
      for (const [k, rawConv] of Object.entries(updated)) {
        const conv = getSafeConversation(rawConv, rawConv.profileId);
        const msgIdx = conv.messages.findIndex((m) => m.id === messageId);
        if (msgIdx !== -1) {
          const updatedMessages = [...conv.messages];
          updatedMessages[msgIdx] = { ...updatedMessages[msgIdx], isExpired: true };
          updated[k] = { ...conv, messages: updatedMessages };
        }
      }
      return updated;
    };
    setVisitorConversations(markExpired);
    setAdminConversations(markExpired);

    broadcastChatEvent({
      type: 'MEDIA_EXPIRED',
      visitorId: visitorSession.visitorId,
      profileId: activeChatProfile?.id || '',
      senderRole: 'visitor',
      messageId,
    });
  };

  // Admin / Escort stealth reply handlers (targeted strictly to the selected visitor thread!)
  const dispatchAdminEscortMessage = (
    profileId: string,
    msg: ChatMessage,
    targetVisitorId?: string,
    targetConversationId?: string
  ) => {
    const vid = targetVisitorId || visitorSession.visitorId;
    const cid = targetConversationId || buildConversationId(vid, profileId);
    const taggedMsg: ChatMessage = { ...msg, visitorId: vid };

    setAdminConversations((prev) => {
      const currentConv = getSafeConversation(prev[cid], profileId, taggedMsg, vid);
      const updatedMsgs = sortMessagesByTime([...currentConv.messages, taggedMsg]);
      return {
        ...prev,
        [cid]: {
          ...currentConv,
          unreadCount: currentConv.unreadCount + 1,
          lastMessage: updatedMsgs[updatedMsgs.length - 1] || taggedMsg,
          messages: updatedMsgs,
          updatedAt: Date.now(),
        },
      };
    });

    if (vid === visitorSession.visitorId) {
      setVisitorConversations((prev) => {
        const currentConv = getSafeConversation(prev[profileId], profileId, taggedMsg, vid);
        const updatedMsgs = sortMessagesByTime([...currentConv.messages, taggedMsg]);
        return {
          ...prev,
          [profileId]: {
            ...currentConv,
            unreadCount:
              activeChatProfile?.id === profileId ||
              (isCustomerServiceOpen && profileId === CUSTOMER_SERVICE_PROFILE_ID)
                ? 0
                : currentConv.unreadCount + 1,
            lastMessage: updatedMsgs[updatedMsgs.length - 1] || taggedMsg,
            messages: updatedMsgs,
          },
        };
      });
    }

    void saveMessageToFirestore(cid, vid, profileId, taggedMsg);

    broadcastChatEvent({
      type: 'NEW_MESSAGE',
      conversationId: cid,
      visitorId: vid,
      profileId,
      senderRole: 'escort',
      message: taggedMsg,
    });
  };

  const handleSendMessageAsEscort = (
    profileId: string,
    text: string,
    options?: Partial<ChatMessage>,
    visitorId?: string,
    conversationId?: string
  ) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const escortMsg: ChatMessage = {
      id: `msg-escort-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: profileId,
      text,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: true,
      deliveryStatus: 'delivered',
      ...options,
    };
    dispatchAdminEscortMessage(profileId, escortMsg, visitorId, conversationId);
  };

  const handleSendTapAsEscort = (
    profile: Profile,
    tap: TapType,
    visitorId?: string,
    conversationId?: string
  ) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tapMsg: ChatMessage = {
      id: `tap-escort-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: profile.id,
      tapType: tap,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: true,
      deliveryStatus: 'delivered',
    };
    dispatchAdminEscortMessage(profile.id, tapMsg, visitorId, conversationId);
  };

  const handleSendMediaAsEscort = (
    profileId: string,
    mediaType: 'image' | 'video',
    url: string,
    isExpiring?: boolean,
    caption?: string,
    visitorId?: string,
    conversationId?: string
  ) => {
    const now = Date.now();
    const timeNow = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const mediaMsg: ChatMessage = {
      id: `media-escort-${now}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: profileId,
      mediaType,
      imageUrl: mediaType === 'image' ? url : undefined,
      videoUrl: mediaType === 'video' ? url : undefined,
      videoDuration: mediaType === 'video' ? '0:12' : undefined,
      isExpiring,
      viewOnceSeconds: isExpiring ? 10 : undefined,
      text: caption,
      timestamp: timeNow,
      createdAt: now,
      read: false,
      readByAdmin: true,
      deliveryStatus: 'delivered',
    };
    dispatchAdminEscortMessage(profileId, mediaMsg, visitorId, conversationId);
  };

  const handleUpdateConversationMeta = (
    conversationId: string,
    visitorId: string,
    profileId: string,
    updates: { leadStage?: LeadBookingStage; adminNotes?: string }
  ) => {
    const existingConv = getSafeConversation(
      adminConversationsRef.current[conversationId],
      profileId,
      undefined,
      visitorId
    );
    const updatedConv: Conversation = {
      ...existingConv,
      ...updates,
      updatedAt: Date.now(),
    };
    setAdminConversations((prev) => ({
      ...prev,
      [conversationId]: updatedConv,
    }));
    void saveConversationToFirestore(updatedConv);
    void syncConversationMetaToServer({
      conversationId,
      visitorId,
      profileId,
      ...updates,
    });
  };

  // Live Profile & Availability Managers (Push immediately to display, tabs, server, and Firestore)
  const handleSaveProfile = (profile: Profile) => {
    const existing = profilesRef.current.find((p) => p.id === profile.id);
    const nextUpdatedAt = Math.max(
      Date.now(),
      (existing?.updatedAt || 0) + 1,
      (profile.updatedAt || 0) + 1,
      CATALOG_UPDATED_AT + 1
    );
    const normalized: Profile = {
      ...normalizeProfile(profile, submittedReviewsMapRef.current[profile.id]),
      updatedAt: nextUpdatedAt,
    };

    if (deletedProfileIdsRef.current.has(normalized.id)) {
      deletedProfileIdsRef.current.delete(normalized.id);
      persistDeletedIds(deletedProfileIdsRef.current);
    }

    const exists = profilesRef.current.some((p) => p.id === normalized.id);
    const nextList = exists
      ? profilesRef.current.map((p) => (p.id === normalized.id ? normalized : p))
      : [normalized, ...profilesRef.current];

    setProfiles(nextList);

    const statusMap: Record<string, string> = {};
    nextList.forEach((p) => {
      statusMap[p.id] = p.availabilityStatus || 'available';
    });

    broadcastChatEvent({
      type: 'PROFILES_UPDATED',
      profiles: nextList,
      deletedProfileIds: Array.from(deletedProfileIdsRef.current),
    });

    void saveProfileToServer(normalized);
    void syncProviderStatusesToServer(statusMap);
    void saveProfileToFirestore(normalized);
    void saveProviderStatusesToFirestore(statusMap);
  };

  const handleDeleteProfile = (profileId: string) => {
    deletedProfileIdsRef.current.add(profileId);
    persistDeletedIds(deletedProfileIdsRef.current);

    const nextList = profilesRef.current.filter((p) => p.id !== profileId);
    setProfiles(nextList);

    broadcastChatEvent({
      type: 'PROFILES_UPDATED',
      profiles: nextList,
      deletedProfileIds: Array.from(deletedProfileIdsRef.current),
    });

    void deleteProfileFromServer(profileId);
    void deleteProfileFromFirestore(profileId);
  };

  const handleUpdateAvailability = (profileId: string, status: AvailabilityStatus) => {
    let updatedTarget: Profile | null = null;
    const statusMap: Record<string, string> = {};
    const updatedList = profilesRef.current.map((p) => {
      if (p.id !== profileId) {
        statusMap[p.id] = p.availabilityStatus || 'available';
        return p;
      }
      const next: Profile = {
        ...p,
        availabilityStatus: status,
        isOnline: status !== 'offline',
        lastActive:
          status === 'available'
            ? 'Active now'
            : status === 'in_session'
            ? 'In Session'
            : 'Offline',
        updatedAt: Math.max(Date.now(), (p.updatedAt || 0) + 1, CATALOG_UPDATED_AT + 1),
      };
      statusMap[p.id] = status;
      updatedTarget = next;
      return next;
    });

    setProfiles(updatedList);
    broadcastChatEvent({
      type: 'PROVIDER_STATUSES_UPDATED',
      providerStatuses: statusMap,
    });
    void syncProviderStatusesToServer(statusMap);
    void saveProviderStatusesToFirestore(statusMap);
    if (updatedTarget) {
      void saveProfileToServer(updatedTarget);
      void saveProfileToFirestore(updatedTarget);
    }
  };

  const handleUpdateAllAvailability = (status: AvailabilityStatus) => {
    const statusMap: Record<string, string> = {};
    const now = Date.now();
    const updatedList = profilesRef.current.map((p) => {
      const next: Profile = {
        ...p,
        availabilityStatus: status,
        isOnline: status !== 'offline',
        lastActive:
          status === 'available'
            ? 'Active now'
            : status === 'in_session'
            ? 'In Session'
            : 'Offline',
        updatedAt: Math.max(now, (p.updatedAt || 0) + 1, CATALOG_UPDATED_AT + 1),
      };
      statusMap[p.id] = status;
      return next;
    });

    setProfiles(updatedList);
    broadcastChatEvent({
      type: 'PROVIDER_STATUSES_UPDATED',
      providerStatuses: statusMap,
    });
    void syncProviderStatusesToServer(statusMap);
    void saveProviderStatusesToFirestore(statusMap);
    for (const next of updatedList) {
      void saveProfileToFirestore(next);
    }
  };

  const handleHydrateCloudState = (data: {
    conversations?: Record<string, Conversation>;
    profiles?: Profile[];
  }) => {
    if (data.profiles && data.profiles.length > 0) {
      const { list: merged } = mergeCatalogProfiles({
        currentProfiles: profilesRef.current,
        firestoreProfiles: deduplicateProfiles(data.profiles),
        deletedIds: deletedProfileIdsRef.current,
        reviewsMap: submittedReviewsMapRef.current,
      });
      setProfiles((prev) => (areProfileListsEqual(prev, merged) ? prev : merged));
    }
    if (data.conversations && Object.keys(data.conversations).length > 0) {
      setAdminConversations((prev) => mergeConversationRecords(prev, data.conversations!));
    }
  };

  const handleLoginSuccess = (userData: {
    name: string;
    emailOrPhone: string;
    authMethod: 'email' | 'phone';
    provider?: string;
    rememberMe?: boolean;
    locationCity?: string;
    coords?: { lat: number; lng: number; accuracy?: number };
    locationStatus?: 'granted' | 'denied' | 'unavailable';
  }) => {
    let updatedSession = visitorSession;
    if (userData.name) {
      setMyProfile((prev) => ({
        ...prev,
        name: userData.name,
        ...(userData.locationCity ? { locationCity: userData.locationCity } : {}),
      }));
      updatedSession = updateVisitorSessionLabel(userData.name);
      setVisitorSession(updatedSession);
    }

    const exactLocation = userData.coords
      ? {
          lat: userData.coords.lat,
          lng: userData.coords.lng,
          accuracy: userData.coords.accuracy,
          mapsUrl: `https://maps.google.com/?q=${userData.coords.lat},${userData.coords.lng}`,
          capturedAt: Date.now(),
        }
      : undefined;

    const cleanAccount = userData.emailOrPhone.trim().toLowerCase();
    const existingRecord = signInRecords.find(
      (r) =>
        (r.emailOrPhone && r.emailOrPhone.trim().toLowerCase() === cleanAccount) ||
        (r.visitorId && r.visitorId === updatedSession.visitorId)
    );

    const isReturning = Boolean(existingRecord);
    const visitCount = existingRecord && existingRecord.visitCount ? existingRecord.visitCount + 1 : (existingRecord ? 2 : 1);
    const visitorNumber =
      existingRecord?.visitorNumber ||
      1001 + signInRecords.length;
    const provider = userData.provider || (userData.authMethod === 'phone' ? 'Phone' : 'Email');

    const timeNow = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateNow = new Date().toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const referral = getStoredReferralAttribution();
    const newRecord: SignInRecord = {
      id: `signin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      visitorId: updatedSession.visitorId,
      visitorNumber,
      provider,
      isReturning,
      visitCount,
      name: userData.name || 'Visitor',
      emailOrPhone: userData.emailOrPhone,
      authMethod: userData.authMethod || (userData.emailOrPhone.includes('@') ? 'email' : 'phone'),
      rememberMe: userData.rememberMe,
      location: exactLocation,
      locationCity: userData.locationCity,
      locationStatus: exactLocation ? 'granted' : userData.locationStatus || 'unavailable',
      timestamp: timeNow,
      dateFormatted: dateNow,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
      referralSource: existingRecord?.referralSource || referral.source,
      referralMedium: existingRecord?.referralMedium || referral.medium,
      referralCampaign: existingRecord?.referralCampaign || referral.campaign,
      referrerUrl: existingRecord?.referrerUrl || referral.referrer,
      status: 'active',
    };

    setSignInRecords((prev) => [newRecord, ...prev]);
    void saveSignInRecordToFirestore(newRecord);

    broadcastChatEvent({
      type: 'SIGN_IN',
      visitorId: updatedSession.visitorId,
      visitorLabel: updatedSession.visitorLabel,
      signInRecord: newRecord,
    });

    if (exactLocation || userData.locationStatus === 'granted') {
      setVisitorLocationStatus('granted');
      try {
        localStorage.setItem('grindr_visitor_location_verified_v2', 'granted');
        localStorage.setItem('grindr_visitor_location_status', 'granted');
        if (exactLocation) {
          localStorage.setItem(
            'grindr_visitor_coords',
            JSON.stringify({
              lat: exactLocation.lat,
              lng: exactLocation.lng,
              accuracy: exactLocation.accuracy,
            })
          );
        }
      } catch {
        /* ignore */
      }
    }

    setViewMode('web');
  };

  const handleVisitAsVisitor = () => {
    handleLoginSuccess({
      name: 'Visitor',
      emailOrPhone: `visitor_${Math.floor(Math.random() * 90000 + 10000)}@web.visitor`,
      authMethod: 'email',
      provider: 'Visitor Web',
      rememberMe: true,
      locationStatus: 'unavailable',
    });
  };

  const publicVisibleProfiles = profiles.filter((p) => !p.isHidden);

  if (showSplash) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0b0b0c] flex flex-col items-center justify-center p-6 text-center space-y-6">
        <div className="animate-bounce">
          <GrindrLogo size={64} />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-black tracking-wider text-white">GRINDR</h1>
          <p className="text-xs text-neutral-400">
            {t('Live Radar')} &bull; {t('Verified Profiles')} &bull; {t('Nearby')}
          </p>
        </div>
        <div className="w-32 h-1 bg-white/10 rounded-full overflow-hidden">
          <div className="w-full h-full bg-[#ffce00] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[#0b0b0c] text-white">
      {viewMode === 'login' ? (
        <LoginFormPage
          onLoginSuccess={handleLoginSuccess}
          onVisitAsVisitor={handleVisitAsVisitor}
          onBackToHome={() => setViewMode('web')}
          onOpenInfo={(type) => setInfoModalType(type)}
        />
      ) : visitorLocationStatus !== 'granted' && !locationGateBypassed ? (
        !isAdminConsoleOpen ? (
          <div className="min-h-[100dvh] w-full max-w-full overflow-y-auto overflow-x-clip bg-[#0b0b0c] flex items-start sm:items-center justify-center p-3 sm:p-4">
            <div className="max-w-md w-full bg-[#141419] border border-[#ffce00]/40 rounded-3xl p-5 sm:p-8 shadow-2xl text-center space-y-5 my-auto">
              <div className="flex justify-end -mt-1 -mr-1">
                <LanguageSelector variant="compact" align="right" />
              </div>
              <div className="w-16 h-16 bg-[#ffce00]/20 border border-[#ffce00]/50 rounded-2xl mx-auto flex items-center justify-center shadow-lg">
                <svg className="w-8 h-8 text-[#ffce00]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div className="space-y-2">
                <div
                  className="flex justify-center mb-2 cursor-default select-none"
                  onClick={handleGateSecretTap}
                >
                  <GrindrLogo size={36} />
                </div>
                <h2 className="text-xl font-black text-white">
                  {t('Enable Location to See Profiles')}
                </h2>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {visitorLocationStatus === 'denied'
                    ? t('Location access was blocked. Allow GPS in your browser settings, or enter your city manually / continue without location below.')
                    : visitorLocationStatus === 'unavailable'
                    ? t('We could not detect your location automatically. Try again, enter your city manually, or continue without location.')
                    : t('Allow location to view live nearby distances, or browse privately by entering a city or continuing without location.')}
                </p>
              </div>

              {visitorLocationStatus === 'requesting' ? (
                <div className="py-2 space-y-4">
                  <div className="space-y-2">
                    <div className="w-8 h-8 border-2 border-[#ffce00] border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-xs text-[#ffce00] font-bold">
                      {t('Requesting GPS location access...')}
                    </p>
                    <p className="text-[11px] text-neutral-400">
                      {t('Tap Allow in your browser prompt to reveal available profiles nearby.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRequestVisitorLocation(true)}
                    className="w-full py-3.5 bg-[#ffce00] hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl shadow-xl shadow-amber-500/20 cursor-pointer transition-transform active:scale-95 flex items-center justify-center gap-2"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    </svg>
                    <span>{t('Allow Location & View Profiles')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleContinueWithoutLocation}
                    className="w-full py-3 bg-[#1c1c24] hover:bg-[#252530] text-neutral-200 hover:text-white font-bold text-xs rounded-2xl border border-white/15 cursor-pointer transition-colors flex items-center justify-center gap-2"
                  >
                    <svg className="w-4 h-4 text-[#ffce00]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>{t('Continue Without Location')}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => handleRequestVisitorLocation(true)}
                    className="w-full py-3.5 bg-[#ffce00] hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider rounded-2xl shadow-xl shadow-amber-500/20 cursor-pointer transition-transform active:scale-95 flex items-center justify-center gap-2"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    </svg>
                    <span>{t('Allow Location & View Profiles')}</span>
                  </button>

                  {!showManualCityBox ? (
                    <button
                      type="button"
                      onClick={() => setShowManualCityBox(true)}
                      className="w-full py-3 bg-white/5 hover:bg-white/10 text-neutral-200 hover:text-white font-bold text-xs rounded-2xl border border-white/10 cursor-pointer transition-colors flex items-center justify-center gap-2"
                    >
                      <svg className="w-4 h-4 text-[#ffce00]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                      <span>{t('Enter City or Area (No GPS)')}</span>
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => handleManualCitySubmit(e)}
                      className="p-3 bg-black/50 border border-white/15 rounded-2xl space-y-2.5 text-left"
                    >
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-neutral-300">
                          {t('Your City or Neighborhood')}
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowManualCityBox(false)}
                          className="text-[11px] text-neutral-500 hover:text-white cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={manualCityInput}
                          onChange={(e) => setManualCityInput(e.target.value)}
                          placeholder={t('e.g. Miami, Brooklyn, Downtown...')}
                          className="flex-1 min-w-0 bg-[#141419] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                          autoFocus
                        />
                        <button
                          type="submit"
                          disabled={!manualCityInput.trim()}
                          className="px-3.5 py-2 bg-[#ffce00] disabled:opacity-40 text-black font-black text-xs rounded-xl cursor-pointer shrink-0"
                        >
                          {t('Go')}
                        </button>
                      </div>
                      <p className="text-[10px] text-neutral-500">
                        {t('Only the area you type is shared — no device GPS tracking is used.')}
                      </p>
                    </form>
                  )}

                  <button
                    type="button"
                    onClick={handleContinueWithoutLocation}
                    className="w-full py-3 bg-[#1c1c24] hover:bg-[#252530] text-neutral-200 hover:text-white font-bold text-xs rounded-2xl border border-white/15 cursor-pointer transition-colors flex items-center justify-center gap-2"
                  >
                    <svg className="w-4 h-4 text-[#ffce00]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>{t('Continue Without Location')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null
      ) : (
        <GrindrWebClient
          profiles={publicVisibleProfiles.filter((p) => !blockedProfileIds.includes(p.id))}
          conversations={Object.fromEntries(
            Object.entries(visitorConversations).filter(([id]) => !blockedProfileIds.includes(id))
          )}
          filters={filters}
          myProfile={myProfile}
          activeProfile={activeProfileModal}
          activeChatProfile={activeChatProfile}
          initialTab={webInitialTab}
          visitorLocationStatus={visitorLocationStatus}
          onRequestVisitorLocation={() => handleRequestVisitorLocation(true)}
          onSelectProfile={(p) => setActiveProfileModal(p)}
          onOpenChat={(p) => setActiveChatProfile(p)}
          onCloseChat={() => setActiveChatProfile(null)}
          onSendMessage={handleSendMessage}
          onSendTap={handleSendTap}
          onSendExpiringPhoto={handleSendExpiringPhoto}
          onSendLocation={handleSendLocation}
          onExpireMessage={handleExpireMessage}
          onToggleFavorite={handleToggleFavorite}
          onOpenFilters={() => setIsFilterModalOpen(true)}
          onOpenUnlimited={() => setIsUnlimitedOpen(true)}
          onOpenMyProfile={() => setIsMyProfileModalOpen(true)}
          onExitToLanding={() => {
            setViewMode('web');
            setWebInitialTab('grid');
          }}
          isTyping={isTyping}
          onMarkConversationAsRead={(id, byRole) =>
            handleMarkConversationAsRead(id, byRole || 'visitor')
          }
          onOpenCustomerService={() => {
            setIsCustomerServiceOpen(true);
            handleMarkConversationAsRead(CUSTOMER_SERVICE_PROFILE_ID, 'visitor');
          }}
          customerServiceUnreadCount={
            visitorConversations[CUSTOMER_SERVICE_PROFILE_ID]?.unreadCount || 0
          }
          onActiveTabChange={setCurrentWebTab}
          onOpenQr={() => setIsQrModalOpen(true)}
          onOpenAdmin={handleOpenAdminConsole}
          onOpenInfo={(type) => setInfoModalType(type)}
          responseMetrics={responseMetrics}
        />
      )}

      {activeProfileModal && (visitorLocationStatus === 'granted' || locationGateBypassed) && (
        <ProfileModal
          profile={activeProfileModal}
          defaultReviewerName={myProfile.name !== 'Member' ? myProfile.name : ''}
          onClose={() => setActiveProfileModal(null)}
          onStartChat={handleStartChat}
          onSendMessage={handleSendMessage}
          onSendTap={handleSendTap}
          onToggleFavorite={handleToggleFavorite}
          onBlockProfile={handleBlockProfile}
          onReportProfile={handleReportProfile}
          onAddReview={handleAddReview}
          onOpenUnlimited={() => {
            setActiveProfileModal(null);
            setIsUnlimitedOpen(true);
          }}
          responseMetrics={responseMetrics}
        />
      )}

      {showSplash && (
        <div
          aria-hidden="true"
          className={`fixed inset-0 z-[100] flex items-center justify-center bg-[#181e1d] transition-opacity duration-300 pointer-events-auto ${
            splashFading ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-[#252d2b] via-[#191f1e] to-[#0f1312]" />
            <div className="absolute top-1/3 right-1/4 w-72 h-72 rounded-full bg-amber-500/15 blur-[100px]" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-56 h-56 rounded-full bg-[#ffce00]/15 blur-[65px]" />
          </div>

          <div className="relative flex items-center justify-center w-28 h-28">
            <svg
              className="w-24 h-24 animate-spin drop-shadow-[0_0_18px_rgba(255,206,0,0.6)]"
              viewBox="0 0 100 100"
            >
              <circle
                cx="50"
                cy="50"
                r="42"
                fill="none"
                stroke="#ffce00"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray="195 264"
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center drop-shadow-[0_0_14px_rgba(255,206,0,0.55)]">
              <GrindrLogo iconOnly size={40} color="#ffce00" />
            </div>
          </div>
        </div>
      )}

      {isGetAppOpen && (
        <GetAppModal
          onClose={() => setIsGetAppOpen(false)}
          onOpenWeb={() => {
            setIsGetAppOpen(false);
            setViewMode('login');
          }}
        />
      )}

      {isQrModalOpen && (
        <WebQrCodeModal
          onClose={() => setIsQrModalOpen(false)}
          profiles={publicVisibleProfiles}
        />
      )}

      {isUnlimitedOpen && (
        <UnlimitedModal
          onClose={() => setIsUnlimitedOpen(false)}
          onDirectToCustomerService={(selection: CustomerServicePlanSelection) => {
            setIsUnlimitedOpen(false);
            setActiveProfileModal(null);
            setViewMode('web');
            setCustomerServiceBanner(
              `${selection.tierLabel} · ${selection.planLabel} (${selection.monthlyPrice})`
            );
            setIsCustomerServiceOpen(true);
            handleMarkConversationAsRead(CUSTOMER_SERVICE_PROFILE_ID, 'visitor');
            handleSendMessage(
              CUSTOMER_SERVICE_PROFILE_ID,
              `Hi Customer Service, I selected ${selection.tierLabel} — ${selection.planLabel} (${selection.monthlyPrice}, ${selection.totalAmount}). How do I complete activation?`,
              { senderId: 'me' }
            );
          }}
        />
      )}

      {!isAdminConsoleOpen &&
        (viewMode === 'login' ||
          (viewMode === 'web' && (visitorLocationStatus === 'granted' || locationGateBypassed))) && (
        <CustomerServiceChatPopup
          isOpen={isCustomerServiceOpen}
          hasMobileBottomNav={viewMode === 'web'}
          showFloatingBadge={
            !activeChatProfile &&
            !activeProfileModal &&
            !isUnlimitedOpen &&
            !isFilterModalOpen &&
            !isMyProfileModalOpen &&
            !isQrModalOpen &&
            !isGetAppOpen &&
            !infoModalType
          }
          onOpen={() => {
            setIsCustomerServiceOpen(true);
            handleMarkConversationAsRead(CUSTOMER_SERVICE_PROFILE_ID, 'visitor');
          }}
          onClose={() => setIsCustomerServiceOpen(false)}
          conversation={visitorConversations[CUSTOMER_SERVICE_PROFILE_ID]}
          isTyping={Boolean(isTyping[CUSTOMER_SERVICE_PROFILE_ID])}
          planBanner={customerServiceBanner}
          onClearPlanBanner={() => setCustomerServiceBanner(null)}
          onSendMessage={handleSendMessage}
          onSendTap={handleSendTap}
          onSendExpiringPhoto={handleSendExpiringPhoto}
          onSendLocation={handleSendLocation}
          onExpireMessage={handleExpireMessage}
          onMarkConversationAsRead={(id, byRole) =>
            handleMarkConversationAsRead(id, byRole || 'visitor')
          }
          responseMetrics={responseMetrics}
        />
      )}

      {infoModalType && (
        <InfoModal type={infoModalType} onClose={() => setInfoModalType(null)} />
      )}

      {isFilterModalOpen && (
        <FilterModal
          filters={filters}
          onChange={(newFilters) => setFilters(newFilters)}
          onReset={() => setFilters(DEFAULT_FILTERS)}
          onClose={() => setIsFilterModalOpen(false)}
        />
      )}

      {isMyProfileModalOpen && (
        <MyProfileModal
          myProfile={myProfile}
          onSave={(updated) => setMyProfile(updated)}
          onClose={() => setIsMyProfileModalOpen(false)}
        />
      )}

      {isAdminConsoleOpen && (
        <AdminChatConsole
          profiles={profiles}
          conversations={adminConversations}
          reports={reports}
          onResolveReport={handleResolveReport}
          signInRecords={signInRecords}
          onDeleteSignInRecord={handleDeleteSignInRecord}
          onClearSignInRecords={handleClearSignInRecords}
          onSendMessageAsEscort={handleSendMessageAsEscort}
          onSendTapAsEscort={handleSendTapAsEscort}
          onSendMediaAsEscort={handleSendMediaAsEscort}
          onMarkConversationAsRead={(id, byRole, vid, cid) =>
            handleMarkConversationAsRead(id, byRole || 'escort', vid, cid)
          }
          onUpdateConversationMeta={handleUpdateConversationMeta}
          onSaveProfile={handleSaveProfile}
          onDeleteProfile={handleDeleteProfile}
          onUpdateAvailability={handleUpdateAvailability}
          onUpdateAllAvailability={handleUpdateAllAvailability}
          onHydrateCloudState={handleHydrateCloudState}
          onClose={handleCloseAdminConsole}
          onSwitchToVisitorView={(targetProfile) => {
            handleCloseAdminConsole();
            if (targetProfile) {
              handleStartChat(targetProfile);
            }
          }}
        />
      )}
    </div>
  );
}
