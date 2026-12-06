import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Grid, MessageSquare, Star, Sparkles,
  SlidersHorizontal, Volume2,
  Flame, Lock, QrCode,
  Video, Image as ImageIcon, Plus, Home, MapPin, Globe
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { Profile, ChatMessage, Conversation, FilterState, TapType } from '../types';
import { ChatView } from './ChatView';
import { MyProfileData } from './MyProfileModal';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { ProfileCarousel } from './ProfileCarousel';
import { getConversationRecencyScore } from '../utils/timeUtils';
import { useTranslation, LANGUAGE_OPTIONS } from '../utils/i18n';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
} from '../utils/profileUtils';
import { CUSTOMER_SERVICE_PROFILE_ID } from '../data/customerService';
import { InfoModalType } from './InfoModal';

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
}) => {
  const { t, language, langPref, setLangPref, requestTranslations } = useTranslation();
  const [activeTab, setActiveTab] = useState<WebTab>(initialTab || 'grid');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    onActiveTabChange?.(activeTab);
  }, [activeTab, onActiveTabChange]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewChatPicker, setShowNewChatPicker] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const secretClickCountRef = useRef(0);
  const secretResetTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    if (language !== 'en') {
      requestTranslations(
        profiles
          .map((p) => p.headline)
          .filter((h): h is string => Boolean(h && h.trim()))
      );
    }
  }, [language, profiles, requestTranslations]);

  useEffect(() => {
    if (!showLangMenu) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setShowLangMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [showLangMenu]);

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

  const categorizedProfiles = useMemo(() => {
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

  const { spotlightProfiles, nearbyGridProfiles } = useMemo(() => {
    if (activeTab !== 'grid' || categorizedProfiles.length <= 3) {
      return {
        spotlightProfiles: [] as Profile[],
        nearbyGridProfiles: categorizedProfiles,
      };
    }

    const vipAndFeatured = categorizedProfiles.filter(
      (p) => isProfileVip(p) || isProfileFeatured(p)
    );

    let chosenSpotlight: Profile[];
    if (vipAndFeatured.length > 0 && vipAndFeatured.length < categorizedProfiles.length) {
      chosenSpotlight = vipAndFeatured;
    } else if (vipAndFeatured.length === categorizedProfiles.length) {
      chosenSpotlight = vipAndFeatured.slice(0, Math.max(1, Math.floor(vipAndFeatured.length / 2)));
    } else {
      chosenSpotlight = categorizedProfiles
        .filter((p) => (p.rating || 0) >= 4.9)
        .slice(0, Math.min(4, categorizedProfiles.length - 2));
    }

    if (chosenSpotlight.length === 0) {
      return {
        spotlightProfiles: [] as Profile[],
        nearbyGridProfiles: categorizedProfiles,
      };
    }

    const spotlightIds = new Set(chosenSpotlight.map((p) => p.id));
    return {
      spotlightProfiles: chosenSpotlight,
      nearbyGridProfiles: categorizedProfiles.filter((p) => !spotlightIds.has(p.id)),
    };
  }, [activeTab, categorizedProfiles]);

  return (
    <div className="flex h-[100dvh] w-full max-w-full bg-[#0d0d0f] text-white overflow-hidden select-none">
      {/* ============================================================ */}
      {/* DESKTOP APP RAIL (LEFT) */}
      {/* ============================================================ */}
      <aside className="hidden md:flex flex-col items-center justify-between w-18 lg:w-20 bg-[#141416] border-r border-white/10 py-5 shrink-0 z-20">
        <div className="flex flex-col items-center gap-6 w-full">
          {/* Logo mask button */}
          <button
            onClick={() => setActiveTab('grid')}
            className="w-12 h-12 rounded-2xl bg-[#ffce00] flex items-center justify-center shadow-lg shadow-[#ffce00]/20 transition-transform active:scale-95 group"
            title="Grindr Radar Grid"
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
              title="Nearby Radar"
            >
              <Grid className="w-5 h-5" />
              <span className="text-[10px] font-bold">Nearby</span>
            </button>

            <button
              onClick={() => setActiveTab('messages')}
              className={`w-full py-3 rounded-2xl flex flex-col items-center gap-1 relative transition-all ${
                activeTab === 'messages'
                  ? 'bg-white/10 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
              title="Messages"
            >
              <div className="relative">
                <MessageSquare className="w-5 h-5" />
                {totalUnread > 0 && (
                  <span className="absolute -top-1.5 -right-2 bg-[#ffce00] text-black font-black text-[9px] w-4 h-4 rounded-full flex items-center justify-center">
                    {totalUnread}
                  </span>
                )}
              </div>
              <span className="text-[9px] font-extrabold tracking-tight">Messages</span>
            </button>

            <button
              onClick={() => setActiveTab('favorites')}
              className={`w-full py-3 rounded-2xl flex flex-col items-center gap-1 transition-all ${
                activeTab === 'favorites'
                  ? 'bg-white/10 text-[#ffce00]'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
              title="Favorites"
            >
              <Star className="w-5 h-5" />
              <span className="text-[10px] font-bold">Starred</span>
            </button>

          </nav>
        </div>

        {/* Bottom utility icons */}
        <div className="flex flex-col items-center gap-2.5 w-full px-2">

          <button
            onClick={onOpenUnlimited}
            className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#ffce00] to-amber-300 text-black flex items-center justify-center shadow transition-transform active:scale-95"
            title="Grindr Unlimited"
          >
            <Sparkles className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              setActiveTab('grid');
              setSelectedCategory('all');
              setSearchQuery('');
              onCloseChat();
            }}
            className="w-10 h-10 rounded-xl text-neutral-400 hover:text-white hover:bg-white/5 flex items-center justify-center transition-colors"
            title="Reset Home View"
          >
            <Home className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* ============================================================ */}
      {/* MAIN CONTENT / APP BODY */}
      {/* ============================================================ */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* Top App Bar */}
        <header className="px-3 sm:px-6 py-2.5 sm:py-3 bg-[#141416] border-b border-white/10 flex items-center justify-between gap-3 shrink-0 relative z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => {
                setActiveTab('grid');
                setSelectedCategory('all');
                setSearchQuery('');
                onCloseChat();
              }}
              className="px-2 py-1.5 min-h-[40px] rounded-xl text-white hover:text-[#ffce00] transition-colors flex items-center gap-2 text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
              title={t('Home')}
            >
              <Home className="w-4 h-4 text-[#ffce00] shrink-0" />
              <span>{t('Home')}</span>
            </button>
            <span className="hidden sm:inline text-neutral-600 select-none" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-xs font-medium text-neutral-400 truncate">
              {t('Live Radar')}
            </span>
          </div>

          {/* Filter, Language & Unlimited tools */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Compact Language Switcher */}
            <div className="relative" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => setShowLangMenu((prev) => !prev)}
                className={`px-2 sm:px-2.5 py-2 min-h-[40px] rounded-xl border flex items-center gap-1 text-xs font-bold transition-all cursor-pointer ${
                  language !== 'en'
                    ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                    : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
                }`}
                title={t('Language')}
                aria-label={t('Language')}
              >
                <Globe className="w-4 h-4 shrink-0" />
                <span className="uppercase text-[11px] font-black">{language}</span>
              </button>

              {showLangMenu && (
                <div className="absolute right-0 mt-2 w-52 max-h-72 overflow-y-auto rounded-2xl bg-[#18181d] border border-white/15 shadow-2xl p-1.5 z-50 animate-in fade-in duration-150">
                  <button
                    type="button"
                    onClick={() => {
                      setLangPref('auto');
                      setShowLangMenu(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between cursor-pointer ${
                      langPref === 'auto'
                        ? 'bg-[#ffce00] text-black'
                        : 'text-neutral-200 hover:bg-white/10'
                    }`}
                  >
                    <span>🌐 {t('Auto')}</span>
                    <span className="text-[10px] opacity-80 uppercase">{language}</span>
                  </button>
                  <div className="my-1 border-t border-white/10" />
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const isSelected = langPref === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => {
                          setLangPref(opt.code);
                          setShowLangMenu(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-[#ffce00] text-black font-bold'
                            : 'text-neutral-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{opt.nativeName}</span>
                        <span className="text-[10px] opacity-70 uppercase ml-2 shrink-0">
                          {opt.code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={onOpenFilters}
              className={`px-2.5 sm:px-3 py-2 min-h-[40px] rounded-xl border flex items-center gap-1.5 text-xs font-bold transition-all cursor-pointer ${
                filters.onlineOnly || filters.selectedTribes.length > 0 || filters.selectedLookingFor.length > 0
                  ? 'bg-[#ffce00] text-black border-[#ffce00]'
                  : 'bg-white/5 text-neutral-300 border-white/10 hover:bg-white/10'
              }`}
              title={t('Filters')}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">{t('Filters')}</span>
            </button>

            {onOpenQr && (
              <button
                type="button"
                onClick={onOpenQr}
                className="px-2.5 sm:px-3 py-2 min-h-[40px] bg-white/5 hover:bg-white/10 text-white border border-white/15 hover:border-[#ffce00]/50 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer"
                title="Web QR Barcode"
                aria-label="Generate Web QR Barcode"
              >
                <QrCode className="w-4 h-4 text-[#ffce00]" />
                <span className="hidden sm:inline">QR Code</span>
              </button>
            )}

            <button
              onClick={onOpenUnlimited}
              className="px-3 sm:px-3.5 py-2 min-h-[40px] bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={t('UNLIMITED')}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('UNLIMITED')}</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Area (Split Dual-Pane or Single View) */}
        <div className="flex-1 flex overflow-hidden relative">
          {/* ============================================================ */}
          {/* TAB 1: RADAR GRID OR FAVORITES */}
          {/* ============================================================ */}
          {(activeTab === 'grid' || activeTab === 'favorites') && (
            <div className="flex-1 flex overflow-hidden">
              {/* Profile Grid Scroll Area */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 pb-32 md:pb-24 space-y-6">
                {/* VIP & Featured Spotlight Strip (never duplicated in Nearby grid below) */}
                {activeTab === 'grid' && spotlightProfiles.length > 0 && (
                  <ProfileCarousel
                    profiles={spotlightProfiles}
                    onSelectProfile={onSelectProfile}
                    title="VIP & Featured"
                  />
                )}

                {/* Unified Nearby Header + Category Filter Tabs */}
                <section
                  aria-label={t('Nearby')}
                  className={`space-y-4 ${
                    activeTab === 'grid' && spotlightProfiles.length > 0
                      ? 'border-t border-white/10 pt-5'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-baseline gap-2.5">
                      <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                        {activeTab === 'favorites' ? 'Starred' : t('Nearby')}
                      </h1>
                      <span className="text-xs text-neutral-400 tabular-nums">
                        {nearbyGridProfiles.length} {nearbyGridProfiles.length === 1 ? 'profile' : 'profiles'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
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
                        <span className="text-xs font-semibold text-amber-400">
                          {t('Ghost Mode Active')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Single Clean Category Filter Bar */}
                  <div
                    role="tablist"
                    aria-label="Profile categories"
                    className="flex items-center gap-1 p-1 rounded-xl bg-[#161619] border border-white/10 overflow-x-auto no-scrollbar w-full sm:w-fit"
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
                          className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            isActive
                              ? 'bg-[#ffce00] text-black font-bold'
                              : 'text-neutral-300 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <span>{cat.label}</span>
                          <span
                            className={`text-[11px] tabular-nums ${
                              isActive ? 'text-black/75 font-bold' : 'text-neutral-500'
                            }`}
                          >
                            {cat.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Direct Nearby Profile Grid */}
                  {nearbyGridProfiles.length === 0 ? (
                    <div className="text-center py-16 rounded-2xl border border-white/10 bg-[#141417] p-6 space-y-3">
                      <p className="text-neutral-400 text-sm">
                        {activeTab === 'favorites'
                          ? 'No starred profiles in this category yet.'
                          : 'No profiles match your current filter settings.'}
                      </p>
                      <div className="flex items-center justify-center gap-2">
                        {selectedCategory !== 'all' && (
                          <button
                            type="button"
                            onClick={() => setSelectedCategory('all')}
                            className="px-4 py-2 min-h-[40px] bg-white/10 hover:bg-white/15 text-white font-semibold text-xs rounded-xl cursor-pointer transition-colors"
                          >
                            Show All Categories
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onOpenFilters}
                          className="px-4 py-2 min-h-[40px] bg-[#ffce00] hover:bg-[#ebd200] text-black font-bold text-xs rounded-xl cursor-pointer transition-colors"
                        >
                          Adjust Filters
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                      {nearbyGridProfiles.map((p) => {
                        const isOnlineNow =
                          p.isOnline &&
                          p.availabilityStatus !== 'offline' &&
                          p.availabilityStatus !== 'in_session';
                        const isInSession = p.availabilityStatus === 'in_session';

                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => onSelectProfile(p)}
                            className="group relative aspect-4/5 rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 hover:border-[#ffce00]/75 transition-colors duration-200 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffce00]"
                          >
                            <img
                              src={p.image}
                              alt={p.name}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                              }}
                              className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                            <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-1 pointer-events-none">
                              {isOnlineNow ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm border border-emerald-400/35 text-[9px] font-bold text-[#00e676] whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#00e676] shrink-0" />
                                  <span>Online Now</span>
                                </span>
                              ) : isInSession ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm border border-amber-400/35 text-[9px] font-bold text-amber-300 whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                                  <span>Busy</span>
                                </span>
                              ) : (
                                <span />
                              )}

                              {(isProfileVip(p) || isProfileFeatured(p)) && (
                                <div className="shrink-0">
                                  {isProfileVip(p) ? (
                                    <ProfileTierBadge type="vip" compact />
                                  ) : (
                                    <ProfileTierBadge type="featured" compact />
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="absolute bottom-2.5 left-3 right-3 z-10 pointer-events-none">
                              <div className="flex items-center gap-1.5">
                                <span className="text-white font-bold text-xs sm:text-sm truncate">
                                  {p.name}, {p.age}
                                </span>
                                {isProfilePhotoVerified(p) && <IdVerifiedBadge variant="icon" />}
                              </div>
                              <div className="flex items-center justify-between gap-1.5 mt-0.5 text-[11px] text-neutral-300">
                                <span className="truncate">{p.distance}</span>
                                {typeof p.rating === 'number' && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#ffce00] shrink-0 tabular-nums">
                                    <Star className="w-2.5 h-2.5 fill-[#ffce00]" />
                                    <span>{p.rating.toFixed(1)}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                {activeTab === 'grid' && (
                  <footer className="mt-8 pt-6 pb-4 border-t border-white/10 space-y-4 text-[11px] text-neutral-500">
                    <section aria-label="About Grindr Web on www.grindr.site" className="space-y-1.5 text-left max-w-3xl">
                      <h2 className="text-xs font-semibold text-neutral-300">
                        www.grindr.site · Live Radar, Verified Profiles &amp; Private Web Chat
                      </h2>
                      <p className="text-[11px] text-neutral-400 leading-relaxed">
                        Browse photo-verified nearby profiles on <strong className="text-neutral-200">www.grindr.site</strong> with real-time proximity radar, live availability updates, verified member reviews, and instant private messaging across mobile and desktop browsers.
                      </p>
                    </section>

                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={handleSecretAccessClick}
                        className="text-center sm:text-left hover:text-neutral-400 transition-colors cursor-default select-none bg-transparent border-0 p-0 text-[11px] text-neutral-500"
                      >
                        © 2026 Grindr LLC · www.grindr.site. All rights reserved.
                      </button>
                      {onOpenInfo && (
                        <div className="flex items-center flex-wrap justify-center gap-4">
                          <button
                            type="button"
                            onClick={() => onOpenInfo('guidelines')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            Guidelines
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInfo('terms')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            Terms
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInfo('privacy')}
                            className="hover:text-[#ffce00] transition-colors cursor-pointer"
                          >
                            Privacy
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
                        <span>Private Chat</span>
                        <span className="px-1.5 py-0.2 bg-[#ffce00] text-black text-[9px] font-black rounded-full">
                          {allMergedChats.length}
                        </span>
                      </h2>
                      <span className="text-[10px] text-neutral-400">Expiring media · Video · Taps</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowNewChatPicker(!showNewChatPicker)}
                    className="p-1.5 px-2.5 bg-white/5 hover:bg-white/10 text-neutral-200 hover:text-white rounded-xl border border-white/10 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Start new private chat"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#ffce00]" />
                    <span>New Chat</span>
                  </button>
                </div>

                {/* Quick New Chat Picker Dropdown */}
                {showNewChatPicker && (
                  <div className="p-3 bg-neutral-900 border-b border-white/10 animate-in slide-in-from-top-2 duration-150 shrink-0">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-extrabold text-[#ffce00] uppercase tracking-wider">
                        Start Chat With Nearby Guy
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
                      Online in Your Chats
                    </span>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {allMergedChats
                        .filter((p) => p.isOnline)
                        .map((p) => (
                          <button
                            key={p.id}
                            onClick={() => onOpenChat(p)}
                            className="flex flex-col items-center shrink-0 group cursor-pointer"
                            title={`Chat with ${p.name}`}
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
                <div className="flex-1 overflow-y-auto p-2 pb-24 md:pb-2 space-y-1">
                  {allMergedChats.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12">
                      <div className="w-12 h-12 rounded-2xl bg-[#ffce00]/10 border border-[#ffce00]/25 flex items-center justify-center text-[#ffce00] mb-3">
                        <MessageSquare className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-extrabold text-white">No Active Chats Yet</h4>
                      <p className="text-xs text-neutral-400 mt-1 max-w-xs leading-relaxed">
                        Only providers you message will appear in your Private Chat session.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('grid')}
                        className="mt-4 px-4 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black text-xs font-black rounded-xl shadow cursor-pointer transition-transform active:scale-95"
                      >
                        Browse Nearby Profiles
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
                              {hasMessages && lastMsg?.timestamp ? lastMsg.timestamp : prof.distance}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-300 truncate flex items-center gap-1">
                            {hasMessages ? (
                              lastMsg?.tapType ? (
                                <span className="text-[#ffce00] font-semibold flex items-center gap-1">
                                  <Flame className="w-3 h-3 fill-orange-500 text-orange-500" />
                                  <span>Sent a tap</span>
                                </span>
                              ) : lastMsg?.mediaType === 'video' || lastMsg?.videoUrl ? (
                                <span className="text-[#ffce00] font-semibold flex items-center gap-1">
                                  <Video className="w-3 h-3" />
                                  <span>Video clip {lastMsg?.text ? `· ${lastMsg.text}` : ''}</span>
                                </span>
                              ) : lastMsg?.mediaType === 'image' || lastMsg?.imageUrl ? (
                                <span className="text-white font-medium flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3 text-[#ffce00]" />
                                  <span>{lastMsg?.isExpiring ? 'View-once photo' : 'Photo'}</span>
                                </span>
                              ) : lastMsg?.isAudio ? (
                                <span className="text-neutral-300 flex items-center gap-1">
                                  <Volume2 className="w-3 h-3 text-[#ffce00]" />
                                  <span>Voice note ({lastMsg?.audioDuration || '0:14'})</span>
                                </span>
                              ) : (
                                <span>{lastMsg?.text}</span>
                              )
                            ) : (
                              <span className="text-neutral-500 italic">
                                {prof.headline ? t(prof.headline) : 'Tap to chat'}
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
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-neutral-400 bg-[#0d0d0f]">
                    <div className="w-16 h-16 rounded-3xl bg-[#ffce00]/10 border border-[#ffce00]/30 flex items-center justify-center text-[#ffce00] mb-4">
                      <Lock className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-black text-white">Private Chat Room</h3>
                    <p className="text-xs text-neutral-400 max-w-sm mt-1 mb-6">
                      {allMergedChats.length > 0
                        ? 'Select a conversation on the left to continue exchanging private photos, videos, view-once media, and taps.'
                        : 'You have no active conversations yet. Browse nearby profiles or tap New Chat to message a provider.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('grid')}
                      className="px-5 py-2.5 bg-[#ffce00] hover:bg-[#ebd200] text-black rounded-xl text-xs font-black transition-all cursor-pointer shadow-lg shadow-[#ffce00]/20"
                    >
                      Explore Nearby Profiles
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
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-28 md:pb-20 max-w-xl mx-auto w-full">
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
                      {myProfile.headline || 'No headline set'}
                    </p>
                    <span className="text-[11px] text-neutral-400 block mt-1">
                      Online Now
                    </span>
                  </div>
                </div>

                <div className="p-4 bg-white/3 rounded-2xl border border-white/5 space-y-2 text-xs">
                  <h4 className="font-bold text-neutral-400 uppercase tracking-wider text-[10px]">
                    About Me
                  </h4>
                  <p className="text-neutral-200">
                    {myProfile.bio || 'Add a bio describing yourself and what you are looking for.'}
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    onClick={onOpenMyProfile}
                    className="w-full py-3 bg-[#ffce00] hover:bg-[#ebd200] text-black font-extrabold text-sm rounded-2xl shadow transition-transform active:scale-98"
                  >
                    Edit Profile & Photos
                  </button>
                  <button
                    onClick={onOpenUnlimited}
                    className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-bold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#ffce00]" />
                    <span>Manage Grindr Unlimited</span>
                  </button>
                  {onOpenQr && (
                    <button
                      type="button"
                      onClick={onOpenQr}
                      className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-bold text-sm rounded-2xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4 text-[#ffce00]" />
                      <span>Direct Web QR Barcode</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* MOBILE BOTTOM NAVIGATION BAR */}
      {/* ============================================================ */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#141416]/95 backdrop-blur-md border-t border-white/10 flex items-center justify-around pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] px-1">
        <button
          onClick={() => setActiveTab('grid')}
          className={`flex flex-col items-center justify-center gap-1 py-1 px-3 min-h-[44px] rounded-xl ${
            activeTab === 'grid' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
        >
          <Grid className="w-5 h-5" />
          <span className="text-[10px] font-bold">Nearby</span>
        </button>


        <button
          onClick={() => setActiveTab('messages')}
          className={`flex flex-col items-center justify-center gap-1 py-1 px-3 min-h-[44px] rounded-xl relative ${
            activeTab === 'messages' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
          title="Messages"
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5" />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[#ffce00] text-black font-black text-[9px] w-4 h-4 rounded-full flex items-center justify-center">
                {totalUnread}
              </span>
            )}
          </div>
          <span className="text-[9px] font-extrabold tracking-tight">Messages</span>
        </button>

        <button
          onClick={() => setActiveTab('favorites')}
          className={`flex flex-col items-center justify-center gap-1 py-1 px-3 min-h-[44px] rounded-xl ${
            activeTab === 'favorites' ? 'text-[#ffce00]' : 'text-neutral-400'
          }`}
        >
          <Star className="w-5 h-5" />
          <span className="text-[10px] font-bold">Starred</span>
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
            />
        </div>
      )}
      {/* Visitor Location Request Prompt on visitation */}
      {showLocationBanner && visitorLocationStatus !== 'granted' && onRequestVisitorLocation && (
        <aside
          role="region"
          aria-label="Location permission"
          className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-md bg-[#161619]/95 border border-[#ffce00]/40 rounded-2xl p-4 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-5 h-5 text-[#ffce00]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-white">Enable Radar Location</h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowLocationBanner(false);
                    try {
                      localStorage.setItem('grindr_visitor_location_dismissed', 'true');
                    } catch {}
                  }}
                  className="text-neutral-400 hover:text-white text-xs p-1 cursor-pointer"
                  aria-label="Dismiss location request"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-neutral-300 mt-1 leading-relaxed">
                Allow location access to view verified companions, escorts & therapists closest to your exact position.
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
                  <span>Allow Exact Location</span>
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
                  Not Now
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
