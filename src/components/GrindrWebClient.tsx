import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Grid, MessageSquare, Star, Sparkles,
  SlidersHorizontal, Volume2,
  Flame, Lock, QrCode,
  Video, Image as ImageIcon, Plus, Home, MapPin, Headphones, MoreHorizontal, Camera,
  Search, X, ArrowUpDown, Clock, Zap
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { Profile, ChatMessage, Conversation, FilterState, TapType } from '../types';
import { ChatView } from './ChatView';
import { MyProfileData } from './MyProfileModal';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { ProfileCarousel } from './ProfileCarousel';
import { getConversationRecencyScore } from '../utils/timeUtils';
import { formatDistanceLabel, useTranslation } from '../utils/i18n';
import { LanguageSelector } from './LanguageSelector';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
} from '../utils/profileUtils';
import { CUSTOMER_SERVICE_PROFILE_ID } from '../data/customerService';
import { InfoModalType } from './InfoModal';
import { preloadProfileGallery } from '../utils/imagePreloader';
import { PushNotificationButton } from './PushNotificationButton';
import { buildResponseCue, ResponseMetricsPayload } from '../utils/responseMetrics';

const getProfilePhotoCount = (profile: Profile): number => {
  const urls = new Set<string>();
  if (profile.image) urls.add(profile.image);
  if (Array.isArray(profile.album)) {
    for (const url of profile.album) {
      if (url) urls.add(url);
    }
  }
  return urls.size;
};

const isAvailableOnline = (profile: Profile): boolean =>
  Boolean(
    profile.isOnline &&
      profile.availabilityStatus !== 'offline' &&
      profile.availabilityStatus !== 'in_session'
  );

type SortOption = 'default' | 'online' | 'closest' | 'vip' | 'rating';

const RECENTLY_VIEWED_KEY = 'grindr_recently_viewed_ids';
const TIP_DISMISSED_KEY = 'grindr_tip_banner_dismissed';

interface GrindrWebClientProps {
  profiles: Profile[];
  conversations: Record<string, Conversation>;
  filters: FilterState;
  myProfile: MyProfileData;
  activeProfile: Profile | null;
  activeChatProfile: Profile | null;
  isTyping?: Record<string, boolean>;
  initialTab?: WebTab;
  onSelectProfile: (profile: Profile) => void;
  onOpenChat: (profile: Profile) => void;
  onCloseChat: () => void;
  onSendMessage: (profileId: string, text: string, options?: Partial<ChatMessage>) => void;
  onSendTap: (profile: Profile, tap: TapType, asPartner?: boolean) => void;
  onSendExpiringPhoto: (profileId: string, asPartner?: boolean) => void;
  onSendLocation: (profileId: string, asPartner?: boolean) => void;
  onExpireMessage?: (messageId: string) => void;
  onToggleFavorite: (profileId: string) => void;
  onOpenFilters: () => void;
  onOpenUnlimited: () => void;
  onOpenMyProfile: () => void;
  onExitToLanding: () => void;
  onMarkConversationAsRead?: (profileId: string, byRole: 'visitor' | 'escort') => void;
  visitorLocationStatus?: 'prompt' | 'requesting' | 'granted' | 'denied' | 'unavailable';
  onRequestVisitorLocation?: () => void;
  onOpenCustomerService?: () => void;
  customerServiceUnreadCount?: number;
  onActiveTabChange?: (tab: WebTab) => void;
  onOpenQr?: () => void;
  onOpenAdmin?: () => void;
  onOpenInfo?: (type: InfoModalType) => void;
  responseMetrics?: ResponseMetricsPayload | null;
}

export type WebTab = 'grid' | 'messages' | 'favorites' | 'profile';

export const GrindrWebClient: React.FC<GrindrWebClientProps> = ({
  profiles,
  conversations,
  filters,
  myProfile,
  activeProfile,
  activeChatProfile,
  isTyping,
  initialTab,
  onSelectProfile,
  onOpenChat,
  onCloseChat,
  onSendMessage,
  onSendTap,
  onSendExpiringPhoto,
  onSendLocation,
  onExpireMessage,
  onToggleFavorite,
  onOpenFilters,
  onOpenUnlimited,
  onOpenMyProfile,
  onExitToLanding,
  onMarkConversationAsRead,
  visitorLocationStatus,
  onRequestVisitorLocation,
  onOpenCustomerService,
  customerServiceUnreadCount = 0,
  onActiveTabChange,
  onOpenQr,
  onOpenAdmin,
  onOpenInfo,
  responseMetrics = null,
}) => {
  const { t, language, requestTranslations } = useTranslation();
  const [activeTab, setActiveTab] = useState<WebTab>(initialTab || 'grid');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    onActiveTabChange?.(activeTab);
    requestAnimationFrame(() => {
      if (activeTab === 'grid' || activeTab === 'favorites') {
        gridScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } else if (activeTab === 'messages') {
        messagesListScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } else if (activeTab === 'profile') {
        profileTabScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    });
  }, [activeTab, onActiveTabChange]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewChatPicker, setShowNewChatPicker] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesListScrollRef = useRef<HTMLDivElement | null>(null);
  const profileTabScrollRef = useRef<HTMLDivElement | null>(null);
  const secretClickCountRef = useRef(0);
  const secretResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!showMobileMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setShowMobileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showMobileMenu]);

  useEffect(() => {
    return () => {
      if (secretResetTimerRef.current) {
        window.clearTimeout(secretResetTimerRef.current);
      }
    };
  }, []);

  const handleSecretAccessClick = () => {
    if (secretResetTimerRef.current) {
      window.clearTimeout(secretResetTimerRef.current);
    }
    secretClickCountRef.current += 1;
    if (secretClickCountRef.current >= 3) {
      secretClickCountRef.current = 0;
      secretResetTimerRef.current = null;
      onOpenAdmin?.();
      return;
    }
    secretResetTimerRef.current = window.setTimeout(() => {
      secretClickCountRef.current = 0;
      secretResetTimerRef.current = null;
    }, 2000);
  };
  const [showLocationBanner, setShowLocationBanner] = useState<boolean>(() => {
    try {
      return localStorage.getItem('grindr_visitor_location_dismissed') !== 'true';
    } catch {
      return true;
    }
  });
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'female' | 'gay' | 'massage' | 'trans'>('all');
  const [onlineQuickFilter, setOnlineQuickFilter] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('default');

  useEffect(() => {
    requestAnimationFrame(() => {
      gridScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
  }, [selectedCategory, onlineQuickFilter, sortBy]);
  const [tipDismissed, setTipDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TIP_DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENTLY_VIEWED_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });

  const handleSelectProfile = (profile: Profile) => {
    setRecentlyViewedIds((prev) => {
      const next = [profile.id, ...prev.filter((id) => id !== profile.id)].slice(0, 10);
      try {
        localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
    onSelectProfile(profile);
  };

  const handleDismissTip = () => {
    setTipDismissed(true);
    try {
      localStorage.setItem(TIP_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const handleGoHome = () => {
    setActiveTab('grid');
    setSelectedCategory('all');
    setOnlineQuickFilter(false);
    setSortBy('default');
    setSearchQuery('');
    onCloseChat();
    requestAnimationFrame(() => {
      gridScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const recentlyViewedProfiles = useMemo(() => {
    if (recentlyViewedIds.length === 0) return [];
    const byId = new Map(profiles.map((p) => [p.id, p]));
    return recentlyViewedIds
      .map((id) => byId.get(id))
      .filter((p): p is Profile => Boolean(p && !p.isHidden));
  }, [recentlyViewedIds, profiles]);

  useEffect(() => {
    if (language !== 'en') {
      requestTranslations(
        profiles
          .flatMap((p) => [p.headline, p.locationCity, p.lastActive, ...(p.tribes || [])])
          .filter((h): h is string => Boolean(h && h.trim()))
      );
    }
  }, [language, profiles, requestTranslations]);

  // Calculate unread message count across dating profile chats
  const totalUnread = Object.values(conversations).reduce(
    (acc, curr) =>
      acc + (curr.profileId === CUSTOMER_SERVICE_PROFILE_ID ? 0 : curr.unreadCount || 0),
    0
  );

  // Only list providers that this visitor has actively chatted with, sorted by recency
  const allMergedChats = useMemo(() => {
    return profiles
      .filter((p) => {
        const conv = conversations[p.id];
        return Boolean(conv && Array.isArray(conv.messages) && conv.messages.length > 0);
      })
      .sort((a, b) => {
        const convA = conversations[a.id];
        const convB = conversations[b.id];
        const scoreA = getConversationRecencyScore(convA);
        const scoreB = getConversationRecencyScore(convB);
        if (scoreA !== scoreB) return scoreB - scoreA;
        const unreadA = convA?.unreadCount || 0;
        const unreadB = convB?.unreadCount || 0;
        if (unreadA !== unreadB) return unreadB - unreadA;
        return a.name.localeCompare(b.name);
      });
  }, [profiles, conversations]);

  // Filter profiles based on current filters and search, ensuring no repeated profile name or image
  const seenNames = new Set<string>();
  const seenImages = new Set<string>();

  const visibleProfiles = profiles.filter((p) => {
    if (activeTab === 'favorites' && !p.isFavorite) return false;
    if (filters.onlineOnly && !p.isOnline) return false;
    if (p.age > filters.maxAge || p.age < filters.minAge) return false;

    if (filters.selectedTribes.length > 0) {
      const hasTribe = p.tribes.some((t) => filters.selectedTribes.includes(t));
      if (!hasTribe) return false;
    }

    if (filters.selectedLookingFor.length > 0) {
      const hasLooking = p.lookingFor.some((l) => filters.selectedLookingFor.includes(l));
      if (!hasLooking) return false;
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const matchName = p.name.toLowerCase().includes(query);
      const matchBio = p.bio.toLowerCase().includes(query);
      const matchTribe = p.tribes.some((t) => t.toLowerCase().includes(query));
      if (!matchName && !matchBio && !matchTribe) return false;
    }

    const nameKey = p.name.trim().toLowerCase();
    if (seenNames.has(nameKey) || seenImages.has(p.image)) {
      return false;
    }
    seenNames.add(nameKey);
    seenImages.add(p.image);

    return true;
  });

  const categoryCounts = useMemo(() => {
    let female = 0;
    let gay = 0;
    let massage = 0;
    let trans = 0;
    for (const p of visibleProfiles) {
      if (p.tribes.includes('Female Escort')) {
        female += 1;
      } else if (p.tribes.includes('Trans')) {
        trans += 1;
      } else if (p.tribes.includes('Massage Therapist')) {
        massage += 1;
      } else {
        gay += 1;
      }
    }
    return {
      all: visibleProfiles.length,
      female,
      gay,
      massage,
      trans,
    };
  }, [visibleProfiles]);

  const baseCategorizedProfiles = useMemo(() => {
    if (selectedCategory === 'all') return visibleProfiles;
    if (selectedCategory === 'female') {
      return visibleProfiles.filter((p) => p.tribes.includes('Female Escort'));
    }
    if (selectedCategory === 'trans') {
      return visibleProfiles.filter((p) => p.tribes.includes('Trans'));
    }
    if (selectedCategory === 'massage') {
      return visibleProfiles.filter((p) => p.tribes.includes('Massage Therapist'));
    }
    return visibleProfiles.filter(
      (p) =>
        !p.tribes.includes('Female Escort') &&
        !p.tribes.includes('Trans') &&
        !p.tribes.includes('Massage Therapist')
    );
  }, [visibleProfiles, selectedCategory]);

  const onlineCategoryCount = useMemo(
    () => baseCategorizedProfiles.filter(isAvailableOnline).length,
    [baseCategorizedProfiles]
  );

  const isOnlineQuickActive = filters.onlineOnly || onlineQuickFilter;

  const categorizedProfiles = useMemo(() => {
    if (onlineQuickFilter && !filters.onlineOnly) {
      return baseCategorizedProfiles.filter(isAvailableOnline);
    }
    return baseCategorizedProfiles;
  }, [baseCategorizedProfiles, onlineQuickFilter, filters.onlineOnly]);

  const { spotlightProfiles, nearbyGridProfiles } = useMemo(() => {
    const sortedProfiles = [...categorizedProfiles];
    if (sortBy === 'online') {
      sortedProfiles.sort((a, b) => Number(isAvailableOnline(b)) - Number(isAvailableOnline(a)));
    } else if (sortBy === 'closest') {
      sortedProfiles.sort((a, b) => (a.distanceMeters ?? 999999) - (b.distanceMeters ?? 999999));
    } else if (sortBy === 'vip') {
      sortedProfiles.sort((a, b) => {
        const rank = (p: Profile) => (isProfileVip(p) ? 2 : isProfileFeatured(p) ? 1 : 0);
        return rank(b) - rank(a);
      });
    } else if (sortBy === 'rating') {
      sortedProfiles.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    if (activeTab !== 'grid' || sortedProfiles.length === 0) {
      return {
        spotlightProfiles: [] as Profile[],
        nearbyGridProfiles: sortedProfiles,
      };
    }

    const vipAndFeatured = categorizedProfiles.filter(
      (p) => isProfileVip(p) || isProfileFeatured(p)
    );

    const chosenSpotlight =
      vipAndFeatured.length > 0
        ? vipAndFeatured
        : categorizedProfiles.filter((p) => (p.rating || 0) >= 4.9).slice(0, 6);

    return {
      spotlightProfiles: chosenSpotlight,
      nearbyGridProfiles: sortedProfiles,
    };
  }, [activeTab, categorizedProfiles, sortBy]);

  return (
    <div className="flex h-[100dvh] w-full max-w-full bg-[#0d0d0f] text-white overflow-hidden select-none">
      {/* ============================================================ */}
      {/* DESKTOP APP RAIL (LEFT) */}
      {/* ============================================================ */}
      <aside className="hidden md:flex flex-col items-center justify-between w-18 lg:w-20 bg-[#141416] border-r border-white/10 py-5 shrink-0 z-20">
        <div className="flex flex-col items-center gap-6 w-full">
          {/* Logo mask button */}
          <button
            type="button"
            onClick={handleGoHome}
            className="w-12 h-12 rounded-2xl bg-[#ffce00] flex items-center justify-center shadow-lg shadow-[#ffce00]/20 transition-transform active:scale-95 cursor-pointer group"
            title={t('Home')}
            aria-label={t('Home')}
          >
            <GrindrLogo iconOnly size={28} color="#000" />
          </button>

          {/* Navigation items */}
          <nav className="flex flex-col items-center gap-2 w-full px-2">
            <button
              onClick={() => setActiveTab('grid')}
              className={`w-full py-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
                activeTab === 'grid'
                  ? 'bg-white/10 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
              title={t('Nearby Radar')}
            >
              <Grid className="w-5 h-5" />
              <span className="text-[10px] font-bold">{t('Nearby')}</span>
            </button>

            <button
              onClick={() => setActiveTab('messages')}
              className={`w-full py-3 rounded-2xl flex flex-col items-center gap-1 relative transition-all ${
                activeTab === 'messages'
                  ? 'bg-white/10 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
              title={t('Messages')}
            >
              <div className="relative">
                <MessageSquare className="w-5 h-5" />
                {totalUnread > 0 && (
                  <span className="absolute -top-1.5 -right-2 bg-[#ffce00] text-black font-black text-[9px] w-4 h-4 rounded-full flex items-center justify-center">
                    {totalUnread}
                  </span>
                )}
              </div>
              <span className="text-[9px] font-extrabold tracking-tight">{t('Messages')}</span>
            </button>

            <button
              onClick={() => setActiveTab('favorites')}
              className={`w-full py-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
                activeTab === 'favorites'
                  ? 'bg-white/10 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
              title={t('Favorites')}
            >
              <Star className="w-5 h-5" />
              <span className="text-[10px] font-bold">{t('Starred')}</span>
            </button>

          </nav>
        </div>
      </aside>

      {/* ============================================================ */}
      {/* MAIN CONTENT / APP BODY */}
      {/* ============================================================ */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* Top App Bar */}
        <header className="px-3 sm:px-6 py-2 sm:py-3 bg-[#141416] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 relative z-30">
          {/* Mobile Brand Mark (always works as Home button) */}
          <button
            type="button"
            onClick={handleGoHome}
            className="flex sm:hidden items-center gap-2 min-h-[40px] pr-2 text-white cursor-pointer shrink-0 whitespace-nowrap active:scale-95 transition-transform"
            title={t('Home')}
            aria-label={t('Home')}
          >
            <span className="w-8 h-8 rounded-xl bg-[#ffce00] flex items-center justify-center shrink-0">
              <GrindrLogo iconOnly size={18} color="#000" />
            </span>
            <span className="text-sm font-black tracking-tight">Grindr</span>
          </button>

          {/* Desktop Home Label */}
          <div className="hidden sm:flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleGoHome}
              className="px-2 py-1.5 min-h-[40px] rounded-xl text-white hover:text-[#ffce00] transition-colors flex items-center gap-2 text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
              title={t('Home')}
            >
              <Home className="w-4 h-4 text-[#ffce00] shrink-0" />
              <span>{t('Home')}</span>
            </button>
            <span className="text-neutral-600 select-none" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-neutral-400 truncate">
              {t('Live Radar')}
            </span>
          </div>

          {/* Filter, Alerts, Language, QR & Unlimited tools */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1">
              <PushNotificationButton role="visitor" variant="icon" />
              <LanguageSelector variant="compact" align="right" />
            </div>

            <button
              onClick={onOpenFilters}
              className={`px-2.5 sm:px-3 py-2 min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center gap-1.5 text-xs font-bold transition-all cursor-pointer ${
                filters.onlineOnly || filters.selectedTribes.length > 0 || filters.selectedLookingFor.length > 0
                  ? 'bg-[#ffce00] text-black border-[#ffce00]'
                  : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
              }`}
              title={t('Filters')}
              aria-label={t('Filters')}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">{t('Filters')}</span>
            </button>

            {onOpenQr && (
              <button
                type="button"
                onClick={onOpenQr}
                className="hidden sm:flex px-3 py-2 min-h-[40px] bg-white/5 hover:bg-white/10 text-white border border-white/15 hover:border-[#ffce00]/50 rounded-xl text-xs font-extrabold items-center gap-1.5 transition-all cursor-pointer"
                title={t('Web QR Barcode')}
                aria-label={t('Generate Web QR Barcode')}
              >
                <QrCode className="w-4 h-4 text-[#ffce00]" />
                <span>{t('QR Code')}</span>
              </button>
            )}

            <button
              onClick={onOpenUnlimited}
              className="px-2.5 sm:px-3.5 py-2 min-h-[40px] bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={t('UNLIMITED')}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('UNLIMITED')}</span>
            </button>

            {/* Mobile Overflow Menu (Language + QR Code) */}
            <div ref={mobileMenuRef} className="relative sm:hidden">
              <button
                type="button"
                onClick={() => setShowMobileMenu((prev) => !prev)}
                className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={t('More options')}
                aria-expanded={showMobileMenu}
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>

              {showMobileMenu && (
                <div className="absolute right-0 top-12 w-56 rounded-2xl bg-[#18181d] border border-white/15 shadow-2xl p-2.5 space-y-2 z-50">
                  <div className="px-1.5 pt-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block mb-1.5">
                      {t('Language')}
                    </span>
                    <LanguageSelector variant="compact" align="right" />
                  </div>
                  {onOpenQr && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileMenu(false);
                        onOpenQr();
                      }}
                      className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <QrCode className="w-4 h-4 text-[#ffce00]" />
                      <span>{t('Web QR Barcode')}</span>
                    </button>
                  )}
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-xs font-bold text-white">
                      {t('Offline Message Alerts')}
                    </span>
                    <PushNotificationButton role="visitor" variant="icon" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Sticky Category Bar directly under Top Header */}
        {(activeTab === 'grid' || activeTab === 'favorites') && (
          <div className="md:hidden shrink-0 px-3 py-2 bg-[#141416]/95 backdrop-blur-md border-b border-white/10 z-20">
            <div
              role="tablist"
              aria-label={t('Profile categories')}
              className="flex items-center gap-1 overflow-x-auto no-scrollbar"
            >
              {(
                [
                  { id: 'all', label: t('All'), count: categoryCounts.all },
                  { id: 'female', label: t('Female'), count: categoryCounts.female },
                  { id: 'gay', label: t('Gay'), count: categoryCounts.gay },
                  { id: 'massage', label: t('Massage'), count: categoryCounts.massage },
                  { id: 'trans', label: t('Trans'), count: categoryCounts.trans },
                ] as const
              ).map((cat) => {
                const isActive = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#ffce00] text-black font-bold'
                        : 'bg-white/[0.04] text-neutral-300 active:bg-white/10'
                    }`}
                  >
                    <span>{cat.label}</span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        isActive ? 'text-black/75 font-bold' : 'text-neutral-500'
                      }`}
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}

              <span className="w-px h-5 bg-white/10 shrink-0 mx-0.5" aria-hidden="true" />

              <button
                type="button"
                aria-pressed={isOnlineQuickActive}
                onClick={() => {
                  if (filters.onlineOnly && !onlineQuickFilter) {
                    onOpenFilters();
                    return;
                  }
                  setOnlineQuickFilter((prev) => !prev);
                }}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 border ${
                  isOnlineQuickActive
                    ? 'bg-[#00e676]/15 text-[#00e676] border-[#00e676]/45 font-bold'
                    : 'bg-white/[0.04] text-neutral-300 border-white/10 active:bg-white/10'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isOnlineQuickActive
                      ? 'bg-[#00e676] shadow-[0_0_6px_rgba(0,230,118,0.8)]'
                      : 'bg-[#00e676]/75'
                  }`}
                />
                <span>{t('Online')}</span>
                <span
                  className={`text-[10px] tabular-nums ${
                    isOnlineQuickActive ? 'text-[#00e676]/85 font-bold' : 'text-neutral-500'
                  }`}
                >
                  {onlineCategoryCount}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Area (Split Dual-Pane or Single View) */}
        <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden relative">
          {/* ============================================================ */}
          {/* TAB 1: RADAR GRID OR FAVORITES */}
          {/* ============================================================ */}
          {(activeTab === 'grid' || activeTab === 'favorites') && (
            <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
              {/* Profile Grid Scroll Area */}
              <div
                ref={gridScrollRef}
                className="flex-1 min-w-0 overflow-y-auto overscroll-contain px-2 sm:px-6 py-2.5 sm:py-5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-24 space-y-3 sm:space-y-6"
              >
                {activeTab === 'grid' && !tipDismissed && allMergedChats.length === 0 && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl bg-[#ffce00]/10 border border-[#ffce00]/25 text-xs text-neutral-100">
                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#ffce00] shrink-0" />
                      <p className="leading-snug">
                        <span className="font-bold text-[#ffce00]">{t('Ready to connect?')}</span>{' '}
                        {t('Click your preferred escort below to view their profile, or tap the chat icon to message right away.')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDismissTip}
                      aria-label={t('Dismiss tip')}
                      className="w-7 h-7 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* VIP & Featured Spotlight Strip */}
                {activeTab === 'grid' && spotlightProfiles.length > 0 && (
                  <ProfileCarousel
                    profiles={spotlightProfiles}
                    onSelectProfile={handleSelectProfile}
                    onOpenChat={onOpenChat}
                    title="VIP & Featured"
                  />
                )}

                {/* Recently Viewed Strip */}
                {activeTab === 'grid' && recentlyViewedProfiles.length > 0 && !searchQuery.trim() && (
                  <section aria-label={t('Recently Viewed')} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-300">
                        <Clock className="w-3.5 h-3.5 text-[#ffce00]" />
                        <span>{t('Recently Viewed')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRecentlyViewedIds([]);
                          try {
                            localStorage.removeItem(RECENTLY_VIEWED_KEY);
                          } catch {
                            // Ignore storage errors
                          }
                        }}
                        className="text-[11px] font-medium text-neutral-500 hover:text-neutral-300 cursor-pointer transition-colors"
                      >
                        {t('Clear')}
                      </button>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {recentlyViewedProfiles.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectProfile(p)}
                          className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full bg-[#161619] hover:bg-white/10 border border-white/10 hover:border-[#ffce00]/40 transition-colors cursor-pointer shrink-0"
                        >
                          <span className="relative w-7 h-7 rounded-full overflow-hidden shrink-0">
                            <img
                              src={p.image}
                              alt={p.name}
                              className="w-full h-full object-cover object-top"
                            />
                            {isAvailableOnline(p) && (
                              <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-[#00e676] border border-[#161619]" />
                            )}
                          </span>
                          <span className="text-[11px] font-semibold text-white whitespace-nowrap">
                            {p.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Unified Nearby Header + Search/Sort + Category Filter Tabs */}
                <section
                  aria-label={t('Nearby')}
                  className={`space-y-3 sm:space-y-4 ${
                    activeTab === 'grid' && spotlightProfiles.length > 0
                      ? 'border-t border-white/10 pt-3.5 sm:pt-5'
                      : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                          {activeTab === 'favorites' ? t('Starred') : t('Nearby')}
                        </h1>
                        <span className="text-xs text-neutral-400 tabular-nums">
                          {nearbyGridProfiles.length}{' '}
                          {nearbyGridProfiles.length === 1 ? t('profile') : t('profiles')}
                        </span>
                      </div>

                      <div className="flex sm:hidden items-center gap-1.5">
                        {visitorLocationStatus !== 'granted' && onRequestVisitorLocation && (
                          <button
                            type="button"
                            onClick={onRequestVisitorLocation}
                            className="px-2.5 py-1.5 min-h-[34px] rounded-xl bg-[#ffce00]/15 hover:bg-[#ffce00]/25 text-[#ffce00] border border-[#ffce00]/30 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                            title={t('Enable GPS')}
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#ffce00]" />
                            <span>{t('GPS')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Minimal inline Search + Sort controls */}
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                      <div className="relative flex-1 sm:w-52 sm:flex-none">
                        <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={t('Search name or vibe...')}
                          aria-label={t('Search profiles')}
                          className="w-full h-9 pl-8 pr-7 rounded-xl bg-[#161619] border border-white/10 focus:border-[#ffce00]/60 text-xs text-white placeholder-neutral-500 focus:outline-none transition-colors"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            aria-label={t('Clear search')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="relative shrink-0">
                        <ArrowUpDown className="w-3 h-3 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value as SortOption)}
                          aria-label={t('Sort profiles')}
                          className="h-9 pl-7 pr-6 rounded-xl bg-[#161619] border border-white/10 focus:border-[#ffce00]/60 text-xs font-semibold text-neutral-200 focus:outline-none cursor-pointer appearance-none"
                        >
                          <option value="default">{t('Featured')}</option>
                          <option value="online">{t('Online First')}</option>
                          <option value="closest">{t('Closest')}</option>
                          <option value="vip">{t('VIP First')}</option>
                          <option value="rating">{t('Top Rated')}</option>
                        </select>
                      </div>

                      <div className="hidden sm:flex items-center gap-2">
                        {visitorLocationStatus !== 'granted' && onRequestVisitorLocation && (
                          <button
                            type="button"
                            onClick={onRequestVisitorLocation}
                            className="px-3 py-1.5 min-h-[36px] rounded-xl bg-[#ffce00]/15 hover:bg-[#ffce00]/25 text-[#ffce00] border border-[#ffce00]/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                            title={t('Enable GPS')}
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#ffce00]" />
                            <span>{t('Enable GPS')}</span>
                          </button>
                        )}

                        {myProfile.incognito && (
                          <span className="text-xs font-semibold text-amber-400 whitespace-nowrap">
                            {t('Ghost Mode Active')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Desktop Category Filter Bar + One-Tap Online Toggle */}
                  <div className="hidden md:flex items-center flex-wrap gap-2">
                    <div
                      role="tablist"
                      aria-label={t('Profile categories')}
                      className="flex items-center gap-1 p-1 rounded-xl bg-[#161619] border border-white/10 overflow-x-auto no-scrollbar w-fit"
                    >
                      {(
                        [
                          { id: 'all', label: t('All'), count: categoryCounts.all },
                          { id: 'female', label: t('Female'), count: categoryCounts.female },
                          { id: 'gay', label: t('Gay'), count: categoryCounts.gay },
                          { id: 'massage', label: t('Massage'), count: categoryCounts.massage },
                          { id: 'trans', label: t('Trans'), count: categoryCounts.trans },
                        ] as const
                      ).map((cat) => {
                        const isActive = selectedCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => setSelectedCategory(cat.id)}
                            className={`px-2.5 sm:px-3 py-1.5 min-h-[34px] sm:min-h-[36px] rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-[#ffce00] text-black font-bold'
                                : 'text-neutral-300 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            <span>{cat.label}</span>
                            <span
                              className={`text-[10px] sm:text-[11px] tabular-nums ${
                                isActive ? 'text-black/75 font-bold' : 'text-neutral-500'
                              }`}
                            >
                              {cat.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      aria-pressed={isOnlineQuickActive}
                      onClick={() => {
                        if (filters.onlineOnly && !onlineQuickFilter) {
                          onOpenFilters();
                          return;
                        }
                        setOnlineQuickFilter((prev) => !prev);
                      }}
                      className={`px-3.5 py-2 min-h-[44px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                        isOnlineQuickActive
                          ? 'bg-[#00e676]/15 text-[#00e676] border-[#00e676]/45 font-bold'
                          : 'bg-[#161619] text-neutral-200 border-white/10 hover:bg-white/5 hover:border-white/20'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isOnlineQuickActive
                            ? 'bg-[#00e676] shadow-[0_0_8px_rgba(0,230,118,0.85)]'
                            : 'bg-[#00e676]/75'
                        }`}
                      />
                      <span>{t('Online Now')}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          isOnlineQuickActive ? 'text-[#00e676]/85 font-bold' : 'text-neutral-400'
                        }`}
                      >
                        {onlineCategoryCount}
                      </span>
                    </button>
                  </div>

                  {/* Direct Nearby Profile Grid */}
                  {nearbyGridProfiles.length === 0 ? (
                    <div className="text-center py-16 rounded-2xl border border-white/10 bg-[#141417] p-6 space-y-3">
                      <p className="text-neutral-400 text-sm">
                        {activeTab === 'favorites'
                          ? t('No starred profiles in this category yet.')
                          : t('No profiles match your current filter settings.')}
                      </p>
                      <div className="flex items-center justify-center flex-wrap gap-2">
                        {onlineQuickFilter && (
                          <button
                            type="button"
                            onClick={() => setOnlineQuickFilter(false)}
                            className="px-4 py-2 min-h-[40px] bg-white/10 hover:bg-white/15 text-white font-semibold text-xs rounded-xl cursor-pointer transition-colors"
                          >
                            {t('Show All Statuses')}
                          </button>
                        )}
                        {selectedCategory !== 'all' && (
                          <button
                            type="button"
                            onClick={() => setSelectedCategory('all')}
                            className="px-4 py-2 min-h-[40px] bg-white/10 hover:bg-white/15 text-white font-semibold text-xs rounded-xl cursor-pointer transition-colors"
                          >
                            {t('Show All Categories')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onOpenFilters}
                          className="px-4 py-2 min-h-[40px] bg-[#ffce00] hover:bg-[#ebd200] text-black font-bold text-xs rounded-xl cursor-pointer transition-colors"
                        >
                          {t('Adjust Filters')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1.5 sm:gap-3.5">
                      {nearbyGridProfiles.map((p, idx) => {
                        const isOnlineNow = isAvailableOnline(p);
                        const isInSession = p.availabilityStatus === 'in_session';
                        const isVip = isProfileVip(p);
                        const photoCount = getProfilePhotoCount(p);
                        const cardCue = buildResponseCue(p, responseMetrics);

                        return (
                          <div
                            key={p.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSelectProfile(p)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectProfile(p);
                              }
                            }}
                            onPointerEnter={() => preloadProfileGallery(p)}
                            onTouchStart={() => preloadProfileGallery(p)}
                            aria-label={`View ${p.name}'s profile`}
                            className={`group card-contain relative aspect-4/5 rounded-xl sm:rounded-2xl overflow-hidden bg-neutral-900 border transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffce00] ${
                              isVip
                                ? 'border-[#ffce00]/45 hover:border-[#ffce00] shadow-[0_0_16px_rgba(255,206,0,0.08)]'
                                : 'border-white/10 hover:border-[#ffce00]/75'
                            }`}
                          >
                            <img
                              src={p.image}
                              alt={p.name}
                              loading="eager"
                              decoding="async"
                              fetchPriority={idx < 12 ? 'high' : 'auto'}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                              }}
                              className="w-full h-full object-cover object-top transition-transform duration-200 sm:group-hover:scale-105"
                            />
                            <div className="absolute inset-x-0 bottom-0 h-16 sm:h-24 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                            <div className="absolute top-1.5 left-1.5 right-1.5 sm:top-2 sm:left-2 sm:right-2 z-10 flex items-center justify-between gap-1 pointer-events-none">
                              <div className="relative flex items-center">
                                {isInSession ? (
                                  <span className="inline-flex items-center gap-1 px-1 sm:px-2 py-0.5 rounded-md bg-black/75 border border-amber-400/40 text-[8px] sm:text-[9px] font-semibold text-amber-300 whitespace-nowrap transition-opacity duration-150 sm:group-hover:opacity-0">
                                    <span>{t('Busy')}</span>
                                  </span>
                                ) : photoCount > 1 ? (
                                  <span className="inline-flex items-center gap-0.5 sm:gap-1 px-1 sm:px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-xs border border-white/15 text-[8px] sm:text-[9px] font-semibold text-white/95 whitespace-nowrap tabular-nums transition-opacity duration-150 sm:group-hover:opacity-0">
                                    <Camera className="w-2.5 h-2.5 text-white/85" />
                                    <span>{photoCount}</span>
                                  </span>
                                ) : (
                                  <span />
                                )}

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenChat(p);
                                  }}
                                  aria-label={`${t('Message')} ${p.name}`}
                                  title={`${t('Message')} ${p.name}`}
                                  className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ffce00] hover:bg-[#ebd200] text-black text-[10px] font-extrabold shadow-lg pointer-events-auto cursor-pointer opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 absolute left-0 top-0 whitespace-nowrap"
                                >
                                  <MessageSquare className="w-2.5 h-2.5 fill-black/15" />
                                  <span>{t('Chat')}</span>
                                </button>
                              </div>

                              {(isVip || isProfileFeatured(p)) && (
                                <div className="shrink-0">
                                  {isVip ? (
                                    <ProfileTierBadge type="vip" compact />
                                  ) : (
                                    <ProfileTierBadge type="featured" compact />
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="absolute bottom-1.5 left-1.5 right-1.5 sm:bottom-2.5 sm:left-3 sm:right-3 pr-7 sm:pr-0 z-10 pointer-events-none">
                              <div className="flex items-center gap-1 sm:gap-1.5">
                                {isOnlineNow && (
                                  <span
                                    title={t('Online Now')}
                                    aria-label={t('Online Now')}
                                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-[#00e676] shrink-0 shadow-[0_0_6px_rgba(0,230,118,0.6)]"
                                  />
                                )}
                                <span className="text-white font-bold text-[10.5px] sm:text-sm truncate leading-tight">
                                  {p.name}
                                  <span className="hidden sm:inline">, {p.age}</span>
                                </span>
                                {isProfilePhotoVerified(p) && (
                                  <span className="hidden sm:inline-flex">
                                    <IdVerifiedBadge variant="icon" />
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1 mt-0.5 text-[9.5px] sm:text-[11px] text-neutral-300 leading-tight">
                                <span className="truncate">
                                  {formatDistanceLabel(p.distance, t)}
                                </span>
                                {cardCue.shortReplyLabel && isOnlineNow ? (
                                  <span
                                    title={cardCue.replySpeedLabel ? t(cardCue.replySpeedLabel) : undefined}
                                    className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#ffce00] shrink-0 whitespace-nowrap"
                                  >
                                    <Zap className="w-2.5 h-2.5 fill-[#ffce00]/30 shrink-0" />
                                    <span>{t(cardCue.shortReplyLabel)}</span>
                                  </span>
                                ) : typeof p.rating === 'number' ? (
                                  <span className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#ffce00] shrink-0 tabular-nums">
                                    <Star className="w-2.5 h-2.5 fill-[#ffce00]" />
                                    <span>{p.rating.toFixed(1)}</span>
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            {/* Mobile direct quick-message button */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenChat(p);
                              }}
                              aria-label={`${t('Message')} ${p.name}`}
                              className="sm:hidden absolute bottom-1.5 right-1.5 z-20 w-6 h-6 rounded-lg bg-[#ffce00] active:bg-[#ebd200] text-black flex items-center justify-center shadow-md cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3 fill-black/15" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {activeTab === 'grid' && (
                  <footer className="mt-5 sm:mt-8 pt-4 sm:pt-6 pb-2 border-t border-white/10 space-y-3 sm:space-y-4 text-[11px] text-neutral-500">
                    <section aria-label={t('About Grindr Web on www.grindr.site')} className="space-y-1.5 text-left max-w-3xl">
                      <h2 className="text-xs font-semibold text-neutral-300">
                        {t('www.grindr.site · Live Radar, Verified Profiles & Private Web Chat')}
                      </h2>
                      <p className="text-[11px] text-neutral-400 leading-relaxed">
                        {t('Browse photo-verified nearby profiles on www.grindr.site with real-time proximity radar, live availability updates, verified member reviews, and instant private messaging across mobile and desktop browsers.')}
                      </p>
                    </section>

                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={handleSecretAccessClick}
                        className="text-center sm:text-left hover:text-neutral-400 transition-colors cursor-default select-none bg-transparent border-0 p-0 text-[11px] text-neutral-500"
                      >
                        {t('© 2026 Grindr LLC · www.grindr.site. All rights reserved.')}
                      </button>
                      {onOpenInfo && (
                        <div className="flex items-center flex-wrap justify-center gap-4">
                          <button
                            type="button"
                            onClick={() => onOpenInfo('guidelines')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            {t('Guidelines')}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInfo('terms')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            {t('Terms')}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInfo('privacy')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            {t('Privacy')}
                          </button>
                        </div>
                      )}
                    </div>
                  </footer>
                )}
              </div>

              {/* Desktop Active Chat Pane on right side if selected */}
              {activeChatProfile && (
                <div className="hidden lg:block w-96 xl:w-120 h-full border-l border-white/10 shrink-0">
                  <ChatView
                    profile={activeChatProfile}
                    messages={conversations[activeChatProfile.id]?.messages || []}
                    isTyping={Boolean(isTyping?.[activeChatProfile.id])}
                    onSendMessage={onSendMessage}
                    onSendTap={onSendTap}
                    onSendExpiringPhoto={onSendExpiringPhoto}
                    onSendLocation={onSendLocation}
                    onExpireMessage={onExpireMessage}
                    onMarkConversationAsRead={onMarkConversationAsRead}
                    onClose={onCloseChat}
                    onViewProfile={() => onSelectProfile(activeChatProfile)}
                    responseMetrics={responseMetrics}
                  />
                </div>
              )}
            </div>
          )}


          {/* ============================================================ */}
          {/* TAB 3: SECURE PRIVATE CHAT WORKSPACE */}
          {/* ============================================================ */}
          {activeTab === 'messages' && (
            <div className="flex-1 flex overflow-hidden">
              {/* Inbox / Conversations Sidebar */}
              <div className="w-full lg:w-84 xl:w-96 border-r border-white/10 flex flex-col bg-[#111114]">
                {/* Private Chat Header */}
                <div className="p-4 border-b border-white/10 flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-[#ffce00]/20 text-[#ffce00]">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                        <span>{t('Private Chat')}</span>
                        <span className="px-1.5 py-0.2 bg-[#ffce00] text-black text-[9px] font-black rounded-full">
                          {allMergedChats.length}
                        </span>
                      </h2>
                      <span className="text-[10px] text-neutral-400">
                        {t('Expiring media · Video · Taps')}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowNewChatPicker(!showNewChatPicker)}
                    className="p-1.5 px-2.5 bg-white/5 hover:bg-white/10 text-neutral-200 hover:text-white rounded-xl border border-white/10 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title={t('Start new private chat')}
                  >
                    <Plus className="w-3.5 h-3.5 text-[#ffce00]" />
                    <span>{t('New Chat')}</span>
                  </button>
                </div>

                {/* Offline Push Notification Opt-In Banner */}
                <PushNotificationButton role="visitor" variant="banner" />

                {/* Quick New Chat Picker Dropdown */}
                {showNewChatPicker && (
                  <div className="p-3 bg-neutral-900 border-b border-white/10 animate-in slide-in-from-top-2 duration-150 shrink-0">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-extrabold text-[#ffce00] uppercase tracking-wider">
                        {t('Start Chat With Nearby Guy')}
                      </span>
                      <button
                        onClick={() => setShowNewChatPicker(false)}
                        className="text-neutral-400 hover:text-white text-xs"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-2 max-h-48 overflow-y-auto p-1">
                      {visibleProfiles.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => {
                            onOpenChat(p);
                            setShowNewChatPicker(false);
                          }}
                          className="flex flex-col items-center gap-1 p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 hover:border-[#ffce00]/50 transition-all text-center group cursor-pointer"
                        >
                          <img
                            src={p.image}
                            alt={p.name}
                            className="w-10 h-10 rounded-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="text-[10px] font-bold text-white truncate w-full">
                            {p.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Online Chatted Providers Bar */}
                {allMergedChats.some((p) => p.isOnline) && (
                  <div className="px-3 py-2 border-b border-white/5 bg-black/20 shrink-0">
                    <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block mb-1.5">
                      {t('Online in Your Chats')}
                    </span>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {allMergedChats
                        .filter((p) => p.isOnline)
                        .map((p) => (
                          <button
                            key={p.id}
                            onClick={() => onOpenChat(p)}
                            className="flex flex-col items-center shrink-0 group cursor-pointer"
                            title={`${t('Chat with')} ${p.name}`}
                          >
                            <div className="relative">
                              <img
                                src={p.image}
                                alt={p.name}
                                className={`w-10 h-10 rounded-full object-cover border-2 transition-transform group-hover:scale-105 ${
                                  activeChatProfile?.id === p.id
                                    ? 'border-[#ffce00]'
                                    : 'border-transparent group-hover:border-white/40'
                                }`}
                              />
                              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#00e676] border border-black" />
                            </div>
                            <span className="text-[9px] font-medium text-neutral-300 truncate max-w-10 mt-0.5">
                              {p.name}
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {/* Conversations List - Only providers chatted by this visitor */}
                <div ref={messagesListScrollRef} className="flex-1 overflow-y-auto overscroll-contain p-2 pb-24 md:pb-2 space-y-1">
                  {allMergedChats.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12">
                      <div className="w-12 h-12 rounded-2xl bg-[#ffce00]/10 border border-[#ffce00]/25 flex items-center justify-center text-[#ffce00] mb-3">
                        <MessageSquare className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-extrabold text-white">{t('No Active Chats Yet')}</h4>
                      <p className="text-xs text-neutral-400 mt-1 max-w-xs leading-relaxed">
                        {t('Only providers you message will appear in your Private Chat session.')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('grid')}
                        className="mt-4 px-4 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black text-xs font-black rounded-xl shadow cursor-pointer transition-transform active:scale-95"
                      >
                        {t('Browse Nearby Profiles')}
                      </button>
                    </div>
                  ) : (
                    allMergedChats.map((prof) => {
                    const conv = conversations[prof.id];
                    const isSelected = activeChatProfile?.id === prof.id;
                    const lastMsg = conv?.lastMessage;
                    const hasMessages = Boolean(conv && Array.isArray(conv.messages) && conv.messages.length > 0);
                    const hasUnread = Boolean(conv && conv.unreadCount > 0);

                    return (
                      <div
                        key={prof.id}
                        onClick={() => onOpenChat(prof)}
                        className={`p-3 rounded-2xl flex items-center gap-3 cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-[#ffce00]/15 border border-[#ffce00]/40'
                            : 'hover:bg-white/5 border border-transparent'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <img
                            src={prof.image}
                            alt={prof.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-full object-cover"
                          />
                          <span
                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#141416] ${
                              prof.availabilityStatus === 'in_session'
                                ? 'bg-amber-400'
                                : prof.availabilityStatus === 'offline' || !prof.isOnline
                                ? 'bg-neutral-500'
                                : 'bg-[#00e676]'
                            }`}
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-0.5 gap-1.5">
                            <div className="flex items-center gap-1 min-w-0">
                              <h4 className="font-bold text-sm text-white truncate">{prof.name}</h4>
                              {isProfilePhotoVerified(prof) && <IdVerifiedBadge variant="icon" />}
                            </div>
                            <span className={`text-[10px] shrink-0 ${hasUnread ? 'text-[#ffce00] font-bold' : 'text-neutral-400'}`}>
                              {hasMessages && lastMsg?.timestamp ? lastMsg.timestamp : formatDistanceLabel(prof.distance, t)}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-300 truncate flex items-center gap-1">
                            {hasMessages ? (
                              lastMsg?.tapType ? (
                                <span className="text-[#ffce00] font-semibold flex items-center gap-1">
                                  <Flame className="w-3 h-3 fill-orange-500 text-orange-500" />
                                  <span>{t('Sent a tap')}</span>
                                </span>
                              ) : lastMsg?.mediaType === 'video' || lastMsg?.videoUrl ? (
                                <span className="text-[#ffce00] font-semibold flex items-center gap-1">
                                  <Video className="w-3 h-3" />
                                  <span>
                                    {t('Video clip')} {lastMsg?.text ? `· ${t(lastMsg.text)}` : ''}
                                  </span>
                                </span>
                              ) : lastMsg?.mediaType === 'image' || lastMsg?.imageUrl ? (
                                <span className="text-white font-medium flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3 text-[#ffce00]" />
                                  <span>
                                    {lastMsg?.isExpiring ? t('View-once photo') : t('Photo')}
                                  </span>
                                </span>
                              ) : lastMsg?.isAudio ? (
                                <span className="text-neutral-300 flex items-center gap-1">
                                  <Volume2 className="w-3 h-3 text-[#ffce00]" />
                                  <span>
                                    {t('Voice note')} ({lastMsg?.audioDuration || '0:14'})
                                  </span>
                                </span>
                              ) : (
                                <span>
                                  {language !== 'en' && lastMsg?.text && lastMsg.senderId !== 'me'
                                    ? t(lastMsg.text)
                                    : lastMsg?.text}
                                </span>
                              )
                            ) : (
                              <span className="text-neutral-500 italic">
                                {prof.headline ? t(prof.headline) : t('Tap to chat')}
                              </span>
                            )}
                          </p>
                        </div>

                        {hasUnread && (
                          <span className="w-5 h-5 rounded-full bg-[#ffce00] text-black font-black text-[10px] flex items-center justify-center shrink-0">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    );
                  })
                  )}
                </div>
              </div>

              {/* Chat View in Messages tab (Desktop Pane) */}
              <div className="hidden lg:flex flex-1 h-full">
                {activeChatProfile ? (
                  <ChatView
                    profile={activeChatProfile}
                    messages={conversations[activeChatProfile.id]?.messages || []}
                    isTyping={Boolean(isTyping?.[activeChatProfile.id])}
                    onSendMessage={onSendMessage}
                    onSendTap={onSendTap}
                    onSendExpiringPhoto={onSendExpiringPhoto}
                    onSendLocation={onSendLocation}
                    onExpireMessage={onExpireMessage}
                    onMarkConversationAsRead={onMarkConversationAsRead}
                    onClose={onCloseChat}
                    onViewProfile={() => onSelectProfile(activeChatProfile)}
                    responseMetrics={responseMetrics}
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-neutral-400 bg-[#0d0d0f]">
                    <div className="w-16 h-16 rounded-3xl bg-[#ffce00]/10 border border-[#ffce00]/30 flex items-center justify-center text-[#ffce00] mb-4">
                      <Lock className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-black text-white">{t('Private Chat Room')}</h3>
                    <p className="text-xs text-neutral-400 max-w-sm mt-1 mb-6">
                      {allMergedChats.length > 0
                        ? t('Select a conversation on the left to continue exchanging private photos, videos, view-once media, and taps.')
                        : t('You have no active conversations yet. Browse nearby profiles or tap New Chat to message a provider.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('grid')}
                      className="px-5 py-2.5 bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-black transition-all cursor-pointer shadow-lg shadow-[#ffce00]/20"
                    >
                      {t('Explore Nearby Profiles')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 4: MY PROFILE */}
          {/* ============================================================ */}
          {activeTab === 'profile' && (
            <div ref={profileTabScrollRef} className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-28 md:pb-20 max-w-xl mx-auto w-full">
              <div className="bg-[#161618] border border-white/10 rounded-3xl p-6 sm:p-8 space-y-6">
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl bg-neutral-800 border-2 border-[#ffce00] flex items-center justify-center text-3xl font-black text-[#ffce00] overflow-hidden shrink-0">
                    {myProfile.avatarUrl ? (
                      <img src={myProfile.avatarUrl} alt={myProfile.name} className="w-full h-full object-cover" />
                    ) : (
                      myProfile.name.charAt(0) || 'M'
                    )}
                  </div>
                  <div>
                    <h2 className="text-2xl font-black text-white">
                      {myProfile.name}, {myProfile.age}
                    </h2>
                    <p className="text-xs text-[#ffce00] font-semibold mt-0.5">
                      {myProfile.headline ? t(myProfile.headline) : t('No headline set')}
                    </p>
                    <span className="text-[11px] text-neutral-400 block mt-1">
                      {t('Online Now')}
                    </span>
                  </div>
                </div>

                <div className="p-4 bg-white/3 rounded-2xl border border-white/5 space-y-2 text-xs">
                  <h4 className="font-bold text-neutral-400 uppercase tracking-wider text-[10px]">
                    {t('About Me')}
                  </h4>
                  <p className="text-neutral-200">
                    {myProfile.bio
                      ? t(myProfile.bio)
                      : t('Add a bio describing yourself and what you are looking for.')}
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    onClick={onOpenMyProfile}
                    className="w-full py-3 bg-[#ffce00] hover:bg-[#ebd200] text-black font-extrabold text-sm rounded-2xl shadow transition-transform active:scale-98"
                  >
                    {t('Edit Profile & Photos')}
                  </button>
                  <button
                    onClick={onOpenUnlimited}
                    className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-bold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#ffce00]" />
                    <span>{t('Manage Grindr Unlimited')}</span>
                  </button>
                  {onOpenQr && (
                    <button
                      type="button"
                      onClick={onOpenQr}
                      className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-bold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4 text-[#ffce00]" />
                      <span>{t('Direct Web QR Barcode')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* MOBILE BOTTOM NAVIGATION BAR (4 even tabs including Support) */}
      {/* ============================================================ */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#141416]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4 items-center pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] px-1">
        <button
          type="button"
          onClick={() => setActiveTab('grid')}
          className={`flex flex-col items-center justify-center gap-1 py-1 min-h-[44px] rounded-xl cursor-pointer ${
            activeTab === 'grid' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
        >
          <Grid className="w-5 h-5" />
          <span className="text-[10px] font-bold">{t('Nearby')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('messages')}
          className={`flex flex-col items-center justify-center gap-1 py-1 min-h-[44px] rounded-xl relative cursor-pointer ${
            activeTab === 'messages' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
          title={t('Messages')}
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5" />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[#ffce00] text-black font-black text-[9px] w-4 h-4 rounded-full flex items-center justify-center tabular-nums">
                {totalUnread}
              </span>
            )}
          </div>
          <span className="text-[10px] font-bold">{t('Messages')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('favorites')}
          className={`flex flex-col items-center justify-center gap-1 py-1 min-h-[44px] rounded-xl cursor-pointer ${
            activeTab === 'favorites' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
        >
          <Star className="w-5 h-5" />
          <span className="text-[10px] font-bold">{t('Starred')}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenCustomerService?.()}
          className="flex flex-col items-center justify-center gap-1 py-1 min-h-[44px] rounded-xl relative text-neutral-400 active:text-[#ffce00] cursor-pointer"
          title={t('24/7 Support')}
          aria-label={t('Open 24/7 Support live chat')}
        >
          <div className="relative">
            <Headphones className="w-5 h-5" />
            {customerServiceUnreadCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[#ffce00] text-black font-black text-[9px] w-4 h-4 rounded-full flex items-center justify-center tabular-nums">
                {customerServiceUnreadCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-bold">{t('Support')}</span>
        </button>
      </div>

      {/* Mobile Full Screen Chat Screen overlay */}
      {activeChatProfile && (
        <div className="lg:hidden fixed inset-0 z-40 h-[100dvh] w-full bg-black">
            <ChatView
              profile={activeChatProfile}
              messages={conversations[activeChatProfile.id]?.messages || []}
              isTyping={Boolean(isTyping?.[activeChatProfile.id])}
              onSendMessage={onSendMessage}
              onSendTap={onSendTap}
              onSendExpiringPhoto={onSendExpiringPhoto}
              onSendLocation={onSendLocation}
              onExpireMessage={onExpireMessage}
              onMarkConversationAsRead={onMarkConversationAsRead}
              onClose={onCloseChat}
              onViewProfile={() => onSelectProfile(activeChatProfile)}
              responseMetrics={responseMetrics}
            />
        </div>
      )}
      {/* Visitor Location Request Prompt on visitation */}
      {showLocationBanner && visitorLocationStatus !== 'granted' && onRequestVisitorLocation && (
        <aside
          role="region"
          aria-label={t('Location permission')}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-[#161619]/95 border border-[#ffce00]/40 rounded-2xl p-4 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-5 h-5 text-[#ffce00]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-white">{t('Enable Radar Location')}</h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowLocationBanner(false);
                    try {
                      localStorage.setItem('grindr_visitor_location_dismissed', 'true');
                    } catch {}
                  }}
                  className="text-neutral-400 hover:text-white text-xs p-1 cursor-pointer"
                  aria-label={t('Dismiss location request')}
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-neutral-300 mt-1 leading-relaxed">
                {t('Allow location access to view verified companions, escorts & therapists closest to your exact position.')}
              </p>
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    onRequestVisitorLocation();
                  }}
                  className="px-4 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black font-extrabold text-xs rounded-xl transition-all cursor-pointer shadow-md flex items-center gap-1.5 active:scale-95"
                >
                  <MapPin className="w-3.5 h-3.5 fill-black" />
                  <span>{t('Allow Exact Location')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLocationBanner(false);
                    try {
                      localStorage.setItem('grindr_visitor_location_dismissed', 'true');
                    } catch {}
                  }}
                  className="px-3 py-2 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  {t('Not Now')}
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
