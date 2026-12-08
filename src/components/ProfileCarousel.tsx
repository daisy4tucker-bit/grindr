import React, { useRef, useState, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Star } from 'lucide-react';
import { Profile } from '../types';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { formatDistanceLabel, useTranslation } from '../utils/i18n';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
} from '../utils/profileUtils';
import { preloadProfileGallery } from '../utils/imagePreloader';

interface ProfileCarouselProps {
  profiles: Profile[];
  onSelectProfile?: (profile: Profile) => void;
  title?: string;
}

export const ProfileCarousel: React.FC<ProfileCarouselProps> = ({
  profiles,
  onSelectProfile,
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

        <div className="flex items-center gap-1.5 shrink-0">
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

      {/* Horizontal Card Track */}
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
              className="group/card card-contain relative shrink-0 w-[124px] sm:w-36 md:w-40 aspect-4/5 rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 hover:border-[#ffce00]/70 transition-colors duration-150 select-none snap-start cursor-pointer"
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

              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/40 to-transparent pointer-events-none" />

              {/* Top status & tier badges */}
              <div className="absolute top-2 left-2 right-2 z-10 flex items-center justify-between gap-1 pointer-events-none">
                {isOnlineNow ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 border border-emerald-400/35 text-[9px] font-bold text-[#00e676] whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00e676] shrink-0" />
                    <span>{t('Online Now')}</span>
                  </span>
                ) : isInSession ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 border border-amber-400/35 text-[9px] font-bold text-amber-300 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span>{t('Busy')}</span>
                  </span>
                ) : (
                  <span />
                )}

                {(isProfileVip(profile) || isProfileFeatured(profile)) && (
                  <div className="shrink-0">
                    {isProfileVip(profile) ? (
                      <ProfileTierBadge type="vip" compact />
                    ) : (
                      <ProfileTierBadge type="featured" compact />
                    )}
                  </div>
                )}
              </div>

              <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 pointer-events-none">
                <div className="flex items-center gap-1.5 max-w-full">
                  <span className="text-white font-bold text-xs sm:text-sm tracking-tight truncate">
                    {profile.name}
                  </span>
                  {isProfilePhotoVerified(profile) && <IdVerifiedBadge variant="icon" />}
                </div>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className="text-[11px] text-neutral-300 truncate">
                    {formatDistanceLabel(profile.distance, t)}
                  </span>
                  {typeof profile.rating === 'number' && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#ffce00] shrink-0 tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-[#ffce00]" />
                      <span>{profile.rating.toFixed(1)}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
