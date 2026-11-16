/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { LandingPage } from './components/LandingPage';
import { GrindrWebClient } from './components/GrindrWebClient';
import { LoginFormPage } from './components/LoginFormPage';
import { GrindrLogo } from './components/GrindrLogo';
import { ProfileModal } from './components/ProfileModal';
import { GetAppModal } from './components/GetAppModal';
import { UnlimitedModal } from './components/UnlimitedModal';
import { InfoModal, InfoModalType } from './components/InfoModal';
import { FilterModal } from './components/FilterModal';
import { MyProfileModal, MyProfileData } from './components/MyProfileModal';
import { AdminChatConsole } from './components/AdminChatConsole';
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
import { INITIAL_PROFILES } from './data/mockProfiles';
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
  VisitorSession,
} from './utils/chatSync';
import { sortMessagesByTime } from './utils/timeUtils';
import {
  fetchPublicProfilesFromFirestore,
  fetchProviderStatusesFromFirestore,
  fetchPublicReviewsFromFirestore,
  saveProfileToFirestore,
  deleteProfileFromFirestore,
  saveProviderStatusesToFirestore,
  saveMessageToFirestore,
  saveConversationToFirestore,
  saveSignInRecordToFirestore,
  deleteSignInRecordFromFirestore,
  saveReportToFirestore,
  updateReportStatusInFirestore,
  saveReviewToFirestore,
} from './services/firestoreSync';

const DEFAULT_FILTERS: FilterState = {
  onlineOnly: false,
  photosOnly: false,
  maxDistanceKm: 25,
  minAge: 18,
  maxAge: 50,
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
    const combinedMap = new Map<string, ChatMessage>();
    for (const m of localConv?.messages || []) {
      if (m?.id) combinedMap.set(m.id, m);
    }
    for (const m of serverConv?.messages || []) {
      if (m?.id) {
        const existing = combinedMap.get(m.id);
        combinedMap.set(m.id, existing ? { ...existing, ...m } : m);
      }
    }
    const sorted = sortMessagesByTime(Array.from(combinedMap.values()));
    const lastMsg = sorted[sorted.length - 1] || serverConv.lastMessage || localConv?.lastMessage;
    const pid = serverConv.profileId || localConv?.profileId || parseConversationId(key).profileId;
    const nextUnread =
      activeProfileId && pid === activeProfileId
        ? 0
        : serverConv.unreadCount ?? localConv?.unreadCount ?? 0;

    if (
      localConv &&
      localConv.messages.length === sorted.length &&
      localConv.lastMessage?.id === lastMsg?.id &&
      localConv.lastMessage?.isExpired === lastMsg?.isExpired &&
      localConv.unreadCount === nextUnread &&
      localConv.adminUnreadCount === (serverConv.adminUnreadCount ?? localConv.adminUnreadCount ?? 0)
    ) {
      continue;
    }

    hasAnyChange = true;
    merged[key] = {
      ...localConv,
      ...serverConv,
      profileId: pid,
      unreadCount: nextUnread,
      adminUnreadCount: serverConv.adminUnreadCount ?? localConv?.adminUnreadCount ?? 0,
      lastMessage: lastMsg,
      messages: sorted,
    };
  }
  return hasAnyChange ? merged : prev;
}

export default function App() {
  const [visitorSession, setVisitorSession] = useState<VisitorSession>(() =>
    getOrCreateVisitorSession()
  );

  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setSplashFading(true), 1100);
    const hideTimer = window.setTimeout(() => setShowSplash(false), 1450);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  const [viewMode, setViewMode] = useState<'landing' | 'login' | 'web'>(() => {
    try {
      const saved = localStorage.getItem('grindr_view_mode_v2');
      if (saved === 'web' || saved === 'login') return saved;
    } catch {
      /* ignore */
    }
    return 'login';
  });

  useEffect(() => {
    try {
      localStorage.setItem('grindr_view_mode_v2', viewMode);
    } catch {
      /* ignore */
    }
  }, [viewMode]);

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

  const [profiles, setProfiles] = useState<Profile[]>(() =>
    deduplicateProfiles(INITIAL_PROFILES).map((p) =>
      enrichProfileWithReviews(p, submittedReviewsMap[p.id])
    )
  );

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
  const [webInitialTab, setWebInitialTab] = useState<'grid' | 'messages' | 'favorites' | 'profile'>(
    'grid'
  );
  const [isGetAppOpen, setIsGetAppOpen] = useState(false);
  const [isUnlimitedOpen, setIsUnlimitedOpen] = useState(false);
  const [infoModalType, setInfoModalType] = useState<InfoModalType | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isMyProfileModalOpen, setIsMyProfileModalOpen] = useState(false);
  const [isAdminConsoleOpen, setIsAdminConsoleOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (
        params.get('admin') === 'true' ||
        params.get('admin') === '1' ||
        params.get('portal') === 'admin' ||
        window.location.hash === '#admin'
      ) {
        return true;
      }
    }
    return false;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handleHashOrQuery = () => {
        const params = new URLSearchParams(window.location.search);
        if (
          params.get('admin') === 'true' ||
          params.get('admin') === '1' ||
          params.get('portal') === 'admin' ||
          window.location.hash === '#admin'
        ) {
          setIsAdminConsoleOpen(true);
        }
      };
      const handleSecretShortcut = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          setIsAdminConsoleOpen((prev) => !prev);
        }
      };
      window.addEventListener('hashchange', handleHashOrQuery);
      window.addEventListener('keydown', handleSecretShortcut);
      return () => {
        window.removeEventListener('hashchange', handleHashOrQuery);
        window.removeEventListener('keydown', handleSecretShortcut);
      };
    }
  }, []);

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
    const saved = localStorage.getItem('grindr_admin_signin_records');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (r) => r && r.id !== 'rec-init-01' && r.emailOrPhone !== 'alex.demo@web.app'
          );
        }
      } catch {
        /* ignore */
      }
    }
    return [];
  });

  const [isTyping, setIsTyping] = useState<Record<string, boolean>>({});
  const activeChatProfileRef = useRef(activeChatProfile);
  activeChatProfileRef.current = activeChatProfile;

  // Hydrate visitor-scoped state & live public catalog on boot
  useEffect(() => {
    let cancelled = false;
    async function hydrateInitial() {
      const [serverState, firestoreProfiles, firestoreStatuses, firestoreReviews] = await Promise.all([
        fetchServerChatState({ visitorId: visitorSession.visitorId }),
        fetchPublicProfilesFromFirestore(),
        fetchProviderStatusesFromFirestore(),
        fetchPublicReviewsFromFirestore(),
      ]);
      if (cancelled) return;

      const serverProfiles = Array.isArray(serverState?.profiles) ? serverState.profiles : [];
      const mergedStatuses = {
        ...(firestoreStatuses || {}),
        ...(serverState?.providerStatuses || {}),
      };

      const combinedReviewMap: Record<string, ProfileReview[]> = { ...submittedReviewsMap };
      for (const source of [firestoreReviews, serverState?.profileReviews]) {
        if (!source) continue;
        for (const [pid, list] of Object.entries(source)) {
          if (Array.isArray(list) && list.length > 0) {
            combinedReviewMap[pid] = mergeProfileReviews(combinedReviewMap[pid], list);
          }
        }
      }
      setSubmittedReviewsMap(combinedReviewMap);

      const attachStoredReviews = (list: Profile[]) =>
        list.map((p) => enrichProfileWithReviews(p, combinedReviewMap[p.id]));

      if (serverProfiles.length > 0) {
        setProfiles(
          attachStoredReviews(applyProviderStatuses(deduplicateProfiles(serverProfiles), mergedStatuses))
        );
      } else if (firestoreProfiles.length > 0) {
        const hydrated = attachStoredReviews(
          applyProviderStatuses(deduplicateProfiles(firestoreProfiles), mergedStatuses)
        );
        setProfiles(hydrated);
        void seedServerProfilesIfEmpty(hydrated);
      } else {
        const defaults = attachStoredReviews(
          applyProviderStatuses(deduplicateProfiles(INITIAL_PROFILES), mergedStatuses)
        );
        setProfiles(defaults);
        void seedServerProfilesIfEmpty(defaults);
      }

      if (serverState?.conversations && Object.keys(serverState.conversations).length > 0) {
        setVisitorConversations((prev) =>
          mergeConversationRecords(prev, serverState.conversations, activeChatProfileRef.current?.id)
        );
      }
    }
    void hydrateInitial();
    return () => {
      cancelled = true;
    };
  }, [visitorSession.visitorId]);

  // Fast adaptive sync so Telegram & Web replies arrive near-instantly (even on serverless where SSE sockets close)
  useEffect(() => {
    if (viewMode !== 'web') return;
    let cancelled = false;
    let inFlight = false;
    const pollMs = activeChatProfile ? 850 : 2200;

    const pullVisitorSync = async () => {
      if (cancelled || inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      inFlight = true;
      try {
        const serverState = await fetchServerChatState({ visitorId: visitorSession.visitorId });
        if (cancelled || !serverState) return;

        if (serverState.conversations && Object.keys(serverState.conversations).length > 0) {
          setVisitorConversations((prev) =>
            mergeConversationRecords(
              prev,
              serverState.conversations,
              activeChatProfileRef.current?.id
            )
          );
        }
        if (serverState.providerStatuses && Object.keys(serverState.providerStatuses).length > 0) {
          setProfiles((prev) => applyProviderStatuses(prev, serverState.providerStatuses));
        }
      } finally {
        inFlight = false;
      }
    };

    if (activeChatProfile) {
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
  }, [viewMode, visitorSession.visitorId, activeChatProfile?.id]);

  // When Admin Console opens, hydrate ALL visitor threads, sign-in records & reports from server (and keep fresh)
  useEffect(() => {
    if (!isAdminConsoleOpen) return;
    let cancelled = false;
    let inFlight = false;

    const pullAdminState = async () => {
      if (cancelled || inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      inFlight = true;
      try {
        const adminState = await fetchServerChatState({ admin: true });
        if (cancelled || !adminState) return;
        if (adminState.conversations && Object.keys(adminState.conversations).length > 0) {
          setAdminConversations((prev) => mergeConversationRecords(prev, adminState.conversations));
        }
        if (Array.isArray(adminState.signInRecords) && adminState.signInRecords.length > 0) {
          setSignInRecords((prev) => {
            const byId = new Map<string, SignInRecord>();
            for (const r of adminState.signInRecords) byId.set(r.id, r);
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
    const intervalId = window.setInterval(pullAdminState, 1200);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isAdminConsoleOpen]);

  // Persist local caches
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
    localStorage.setItem('grindr_my_profile', JSON.stringify(myProfile));
  }, [myProfile]);

  useEffect(() => {
    localStorage.setItem('grindr_blocked_profiles', JSON.stringify(blockedProfileIds));
  }, [blockedProfileIds]);

  useEffect(() => {
    localStorage.setItem('grindr_profile_reports', JSON.stringify(reports));
  }, [reports]);

  useEffect(() => {
    localStorage.setItem('grindr_admin_signin_records', JSON.stringify(signInRecords));
  }, [signInRecords]);

  useEffect(() => {
    try {
      localStorage.setItem('grindr_profile_reviews_v1', JSON.stringify(submittedReviewsMap));
    } catch {
      /* ignore */
    }
  }, [submittedReviewsMap]);

  // Keep active profile modal updated if profile edits happen live
  useEffect(() => {
    if (activeProfileModal) {
      const match = profiles.find((p) => p.id === activeProfileModal.id);
      if (match && match !== activeProfileModal) {
        setActiveProfileModal(match);
      }
    }
  }, [profiles, activeProfileModal]);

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
        setProfiles(deduplicateProfiles(event.profiles));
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

      const evVisitorId = event.visitorId || 'visitor_default';
      const isForMyBrowser = evVisitorId === visitorSession.visitorId;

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
                lastMessage: latestMsg,
                unreadCount: isEscortMsg
                  ? activeChatProfileRef.current?.id === pid
                    ? 0
                    : currentConv.unreadCount + 1
                  : currentConv.unreadCount,
                messages: updatedMsgs,
              },
            };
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
        adminUnreadCount: asPartner
          ? currentConv.adminUnreadCount || 0
          : (currentConv.adminUnreadCount || 0) + 1,
        lastMessage: updatedMsgs[updatedMsgs.length - 1] || newMsg,
        messages: updatedMsgs,
        updatedAt: Date.now(),
      };
      void saveMessageToFirestore(cid, vid, profileId, newMsg);
      return {
        ...prev,
        [cid]: nextConv,
      };
    });

    const targetProfile = profiles.find((p) => p.id === profileId);

    broadcastChatEvent({
      type: 'NEW_MESSAGE',
      conversationId: cid,
      visitorId: vid,
      visitorLabel: visitorSession.visitorLabel,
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
              activeChatProfile?.id === profileId ? 0 : currentConv.unreadCount + 1,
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
    setAdminConversations((prev) => {
      const existing = getSafeConversation(prev[conversationId], profileId, undefined, visitorId);
      const updated: Conversation = {
        ...existing,
        ...updates,
        updatedAt: Date.now(),
      };
      void saveConversationToFirestore(updated);
      return {
        ...prev,
        [conversationId]: updated,
      };
    });
    void syncConversationMetaToServer({
      conversationId,
      visitorId,
      profileId,
      ...updates,
    });
  };

  // Live Profile & Availability Managers (Feature 3)
  const handleSaveProfile = (profile: Profile) => {
    const normalized = normalizeProfile(profile);
    setProfiles((prev) => {
      const exists = prev.some((p) => p.id === normalized.id);
      if (exists) {
        return prev.map((p) => (p.id === normalized.id ? normalized : p));
      }
      return [normalized, ...prev];
    });
    void saveProfileToServer(normalized);
    void saveProfileToFirestore(normalized);
  };

  const handleDeleteProfile = (profileId: string) => {
    setProfiles((prev) => prev.filter((p) => p.id !== profileId));
    void deleteProfileFromServer(profileId);
    void deleteProfileFromFirestore(profileId);
  };

  const handleUpdateAvailability = (profileId: string, status: AvailabilityStatus) => {
    setProfiles((prev) => {
      const updatedList = prev.map((p) => {
        if (p.id !== profileId) return p;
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
          updatedAt: Date.now(),
        };
        void saveProfileToFirestore(next);
        return next;
      });
      const statusMap: Record<string, string> = {};
      updatedList.forEach((p) => {
        statusMap[p.id] = p.availabilityStatus || 'available';
      });
      void syncProviderStatusesToServer(statusMap);
      void saveProviderStatusesToFirestore(statusMap);
      return updatedList;
    });
  };

  const handleUpdateAllAvailability = (status: AvailabilityStatus) => {
    setProfiles((prev) => {
      const statusMap: Record<string, string> = {};
      const updatedList = prev.map((p) => {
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
          updatedAt: Date.now(),
        };
        statusMap[p.id] = status;
        void saveProfileToFirestore(next);
        return next;
      });
      void syncProviderStatusesToServer(statusMap);
      void saveProviderStatusesToFirestore(statusMap);
      return updatedList;
    });
  };

  const handleHydrateCloudState = (data: {
    conversations?: Record<string, Conversation>;
    profiles?: Profile[];
  }) => {
    if (data.profiles && data.profiles.length > 0) {
      setProfiles((prev) => {
        const byId = new Map<string, Profile>();
        prev.forEach((p) => byId.set(p.id, p));
        data.profiles?.forEach((p) => {
          const existing = byId.get(p.id);
          if (!existing || (p.updatedAt || 0) >= (existing.updatedAt || 0)) {
            byId.set(p.id, normalizeProfile(p));
          }
        });
        return Array.from(byId.values());
      });
    }
    if (data.conversations && Object.keys(data.conversations).length > 0) {
      setAdminConversations((prev) => mergeConversationRecords(prev, data.conversations!));
    }
  };

  const handleLoginSuccess = (userData: {
    name: string;
    emailOrPhone: string;
    password?: string;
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
      password: userData.password,
      rememberMe: userData.rememberMe,
      location: exactLocation,
      locationCity: userData.locationCity,
      locationStatus: exactLocation ? 'granted' : userData.locationStatus || 'unavailable',
      timestamp: timeNow,
      dateFormatted: dateNow,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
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

    setViewMode('web');
  };

  const publicVisibleProfiles = profiles.filter((p) => !p.isHidden);

  return (
    <div className="min-h-screen bg-[#0b0b0c] text-white">
      {viewMode === 'landing' ? (
        <LandingPage
          profiles={publicVisibleProfiles}
          onSelectProfile={(p) => setActiveProfileModal(p)}
          onOpenWebClient={() => setViewMode('login')}
          onOpenPrivateChat={handleOpenPrivateChat}
          onOpenGetApp={() => setIsGetAppOpen(true)}
          onOpenUnlimited={() => setIsUnlimitedOpen(true)}
          onOpenInfo={(type) => setInfoModalType(type)}
          onOpenBackendAccess={() => setIsAdminConsoleOpen(true)}
        />
      ) : viewMode === 'login' ? (
        <LoginFormPage
          onLoginSuccess={handleLoginSuccess}
          onBackToHome={() => setViewMode('landing')}
          onOpenInfo={(type) => setInfoModalType(type)}
        />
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
          onExitToLanding={() => setViewMode('landing')}
          onOpenBackendAccess={() => setIsAdminConsoleOpen(true)}
          isTyping={isTyping}
          onMarkConversationAsRead={(id, byRole) =>
            handleMarkConversationAsRead(id, byRole || 'visitor')
          }
        />
      )}

      {activeProfileModal && (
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

      {isUnlimitedOpen && <UnlimitedModal onClose={() => setIsUnlimitedOpen(false)} />}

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
          onClose={() => setIsAdminConsoleOpen(false)}
          onSwitchToVisitorView={(targetProfile) => {
            setIsAdminConsoleOpen(false);
            if (targetProfile) {
              handleStartChat(targetProfile);
            }
          }}
        />
      )}
    </div>
  );
}
