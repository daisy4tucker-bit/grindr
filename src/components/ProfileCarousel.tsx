import React, { useRef, useState, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Star, Camera, MessageSquare } from 'lucide-react';
import { Profile } from '../types';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { formatDistanceLabel, useTranslation } from '../utils/i18n';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
} from '../utils/profileUtils';
import { preloadProfileGallery } from '../utils/imagePreloader';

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

interface ProfileCarouselProps {
  profiles: Profile[];
  onSelectProfile?: (profile: Profile) => void;
  onOpenChat?: (profile: Profile) => void;
  title?: string;
}

export const ProfileCarousel: React.FC<ProfileCarouselProps> = ({
  profiles,
  onSelectProfile,
  onOpenChat,
  title,
}) => {
  const { t } = useTranslation();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [isHovered, setIsHovered] = useState(false);

  const isDragging = useRef(false);
  const hasDragged = useRef(false);
  const startX = useRef(0);
  const scrollLeftStart = useRef(0);

  const uniqueVisibleProfiles = useMemo(() => {
    const seenNames = new Set<string>();
    const seenImages = new Set<string>();
    const seenIds = new Set<string>();
    const result: Profile[] = [];

    for (const p of profiles) {
      if (!p || p.isHidden) continue;
      const nameKey = p.name.trim().toLowerCase();
      if (seenIds.has(p.id) || seenNames.has(nameKey) || seenImages.has(p.image)) {
        continue;
      }
      seenIds.add(p.id);
      seenNames.add(nameKey);
      seenImages.add(p.image);
      result.push(p);
    }
    return result;
  }, [profiles]);

  const checkScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
    setCanScrollLeft(scrollLeft > 12);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 12);
  };

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
    checkScroll();
  }, [uniqueVisibleProfiles.length]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    checkScroll();
    return () => el.removeEventListener('scroll', checkScroll);
  }, [uniqueVisibleProfiles]);

  // Subtle auto-glide paused on hover/drag/hidden tab or reduced motion
  useEffect(() => {
    if (isHovered || uniqueVisibleProfiles.length <= 2) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const interval = setInterval(() => {
      if (document.hidden || !scrollContainerRef.current || isDragging.current) return;
      const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
      if (scrollWidth <= clientWidth + 4) return;

      if (scrollLeft + clientWidth >= scrollWidth - 16) {
        scrollContainerRef.current.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        const firstCard = scrollContainerRef.current.firstElementChild as HTMLElement | null;
        const cardStep = firstCard ? firstCard.offsetWidth + 10 : 134;
        scrollContainerRef.current.scrollBy({ left: cardStep, behavior: 'smooth' });
      }
    }, 3400);

    return () => clearInterval(interval);
  }, [isHovered, uniqueVisibleProfiles.length]);

  const scroll = (direction: 'left' | 'right') => {
    if (!scrollContainerRef.current) return;
    const scrollAmount = Math.max(240, scrollContainerRef.current.clientWidth * 0.65);
    scrollContainerRef.current.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth',
    });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollContainerRef.current) return;
    isDragging.current = true;
    hasDragged.current = false;
    startX.current = e.pageX - scrollContainerRef.current.offsetLeft;
    scrollLeftStart.current = scrollContainerRef.current.scrollLeft;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current || !scrollContainerRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollContainerRef.current.offsetLeft;
    const walk = (x - startX.current) * 1.4;
    if (Math.abs(walk) > 6) {
      hasDragged.current = true;
    }
    scrollContainerRef.current.scrollLeft = scrollLeftStart.current - walk;
  };

  const handleMouseUp = () => {
    isDragging.current = false;
  };

  if (uniqueVisibleProfiles.length === 0) return null;
  const resolvedTitle = title ? t(title) : t('Live Profiles');

  return (
    <section
      aria-label={resolvedTitle}
      className="relative w-full select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        isDragging.current = false;
      }}
      onTouchStart={() => setIsHovered(true)}
      onTouchEnd={() => {
        setTimeout(() => setIsHovered(false), 2000);
        isDragging.current = false;
      }}
    >
      {/* Clean Header Row with Unobstructed Navigation Controls */}
      <div className="flex items-center justify-between gap-2 mb-2 sm:mb-3 px-0.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
            {resolvedTitle}
          </h2>
          <span className="text-xs text-neutral-400 tabular-nums shrink-0">
            · {uniqueVisibleProfiles.length} {t('active')}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scroll('left')}
            disabled={!canScrollLeft}
            aria-label="Scroll left"
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center transition-colors ${
              canScrollLeft
                ? 'bg-white/5 border-white/10 text-neutral-200 hover:bg-white/10 hover:text-white cursor-pointer'
                : 'bg-transparent border-white/5 text-neutral-700 cursor-default'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scroll('right')}
            disabled={!canScrollRight}
            aria-label="Scroll right"
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center transition-colors ${
              canScrollRight
                ? 'bg-white/5 border-white/10 text-neutral-200 hover:bg-white/10 hover:text-white cursor-pointer'
                : 'bg-transparent border-white/5 text-neutral-700 cursor-default'
            }`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Horizontal Card Track with Right-Edge Scroll Fade */}
      <div className="relative">
        <div
          ref={scrollContainerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className="flex gap-2.5 sm:gap-3 overflow-x-auto pb-0.5 scroll-smooth snap-x snap-mandatory touch-pan-x cursor-grab active:cursor-grabbing focus:outline-none"
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
        >
          {uniqueVisibleProfiles.map((profile, idx) => {
            const isOnlineNow =
              profile.isOnline &&
              profile.availabilityStatus !== 'offline' &&
              profile.availabilityStatus !== 'in_session';
            const isInSession = profile.availabilityStatus === 'in_session';
            const isVip = isProfileVip(profile);
            const photoCount = getProfilePhotoCount(profile);

            return (
              <div
                key={profile.id}
                onClick={() => {
                  if (!hasDragged.current && onSelectProfile) {
                    onSelectProfile(profile);
                  }
                }}
                onPointerEnter={() => preloadProfileGallery(profile)}
                onTouchStart={() => preloadProfileGallery(profile)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectProfile?.(profile);
                  }
                }}
                aria-label={`View ${profile.name}'s profile`}
                className={`group/card card-contain relative shrink-0 w-[104px] sm:w-36 md:w-40 aspect-4/5 rounded-xl sm:rounded-2xl overflow-hidden bg-neutral-900 border transition-colors duration-150 select-none snap-start cursor-pointer ${
                  isVip
                    ? 'border-[#ffce00]/45 hover:border-[#ffce00] shadow-[0_0_16px_rgba(255,206,0,0.08)]'
                    : 'border-white/10 hover:border-[#ffce00]/70'
                }`}
              >
                <img
                  src={profile.image}
                  alt={profile.name}
                  loading="eager"
                  decoding="async"
                  fetchPriority={idx < 6 ? 'high' : 'auto'}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full object-cover object-top transition-transform duration-200 sm:group-hover/card:scale-105 pointer-events-none"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                  }}
                />

                <div className="absolute inset-x-0 bottom-0 h-22 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                {/* Top row: photo count / busy indicator (swaps to Message button on desktop hover) + tier badge */}
                <div className="absolute top-1.5 left-1.5 right-1.5 sm:top-2 sm:left-2 sm:right-2 z-10 flex items-center justify-between gap-1 pointer-events-none">
                  <div className="relative flex items-center">
                    {isInSession ? (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/75 border border-amber-400/40 text-[8.5px] sm:text-[9px] font-semibold text-amber-300 whitespace-nowrap transition-opacity duration-150 ${
                          onOpenChat ? 'sm:group-hover/card:opacity-0' : ''
                        }`}
                      >
                        <span>{t('Busy')}</span>
                      </span>
                    ) : photoCount > 1 ? (
                      <span
                        className={`inline-flex items-center gap-0.5 sm:gap-1 px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-xs border border-white/15 text-[8.5px] sm:text-[9px] font-semibold text-white/95 whitespace-nowrap tabular-nums transition-opacity duration-150 ${
                          onOpenChat ? 'sm:group-hover/card:opacity-0' : ''
                        }`}
                      >
                        <Camera className="w-2.5 h-2.5 text-white/85" />
                        <span>{photoCount}</span>
                      </span>
                    ) : (
                      <span />
                    )}

                    {onOpenChat && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!hasDragged.current) {
                            onOpenChat(profile);
                          }
                        }}
                        aria-label={`${t('Message')} ${profile.name}`}
                        title={`${t('Message')} ${profile.name}`}
                        className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ffce00] hover:bg-[#ebd200] text-black text-[10px] font-extrabold shadow-lg pointer-events-auto cursor-pointer opacity-0 sm:group-hover/card:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 absolute left-0 top-0 whitespace-nowrap"
                      >
                        <MessageSquare className="w-2.5 h-2.5 fill-black/15" />
                        <span>{t('Chat')}</span>
                      </button>
                    )}
                  </div>

                  {(isVip || isProfileFeatured(profile)) && (
                    <div className="shrink-0">
                      {isVip ? (
                        <ProfileTierBadge type="vip" compact />
                      ) : (
                        <ProfileTierBadge type="featured" compact />
                      )}
                    </div>
                  )}
                </div>

              <div className="absolute bottom-1.5 left-1.5 right-1.5 sm:bottom-2.5 sm:left-2.5 sm:right-2.5 pr-7 sm:pr-0 z-10 pointer-events-none">
                <div className="flex items-center gap-1 sm:gap-1.5 max-w-full">
                  {isOnlineNow && (
                    <span
                      title={t('Online Now')}
                      aria-label={t('Online Now')}
                      className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-[#00e676] shrink-0 shadow-[0_0_6px_rgba(0,230,118,0.6)]"
                    />
                  )}
                  <span className="text-white font-bold text-[10.5px] sm:text-sm tracking-tight truncate leading-tight">
                    {profile.name}
                    <span className="hidden sm:inline">, {profile.age}</span>
                  </span>
                  {isProfilePhotoVerified(profile) && (
                    <span className="hidden sm:inline-flex">
                      <IdVerifiedBadge variant="icon" />
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className="text-[9.5px] sm:text-[11px] text-neutral-300 truncate leading-tight">
                    {formatDistanceLabel(profile.distance, t)}
                  </span>
                  {typeof profile.rating === 'number' && (
                    <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#ffce00] shrink-0 tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-[#ffce00]" />
                      <span>{profile.rating.toFixed(1)}</span>
                    </span>
                  )}
                </div>
              </div>

              {onOpenChat && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!hasDragged.current) {
                      onOpenChat(profile);
                    }
                  }}
                  aria-label={`${t('Message')} ${profile.name}`}
                  className="sm:hidden absolute bottom-1.5 right-1.5 z-20 w-6 h-6 rounded-lg bg-[#ffce00] active:bg-[#ebd200] text-black flex items-center justify-center shadow-md cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3 fill-black/15" />
                </button>
              )}
            </div>
          );
        })}
        </div>

        {/* Subtle right-edge fade signaling horizontal swipe */}
        {canScrollRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 sm:w-14 bg-gradient-to-l from-[#0d0d0f] via-[#0d0d0f]/65 to-transparent z-10"
          />
        )}
      </div>
    </section>
  );
};
