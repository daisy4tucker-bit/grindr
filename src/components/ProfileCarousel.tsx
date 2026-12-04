import React, { useRef, useState, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, Star, Camera, Lock } from 'lucide-react';
import { Profile } from '../types';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { useTranslation } from '../utils/i18n';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
} from '../utils/profileUtils';

type CarouselCategory = 'all' | 'female' | 'gay' | 'trans' | 'massage';

interface ProfileCarouselProps {
  profiles: Profile[];
  onSelectProfile?: (profile: Profile) => void;
}

export const ProfileCarousel: React.FC<ProfileCarouselProps> = ({
  profiles,
  onSelectProfile,
}) => {
  const { t } = useTranslation();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [isAutoPlaying] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [activeCategory, setActiveCategory] = useState<CarouselCategory>('all');

  // Drag-to-scroll state
  const isDragging = useRef(false);
  const hasDragged = useRef(false);
  const startX = useRef(0);
  const scrollLeftStart = useRef(0);

  // Deduplicate and exclude hidden profiles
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

  const categoryCounts = useMemo(() => {
    let female = 0;
    let gay = 0;
    let trans = 0;
    let massage = 0;
    for (const p of uniqueVisibleProfiles) {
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
      all: uniqueVisibleProfiles.length,
      female,
      gay,
      trans,
      massage,
    };
  }, [uniqueVisibleProfiles]);

  const filteredProfiles = useMemo(() => {
    if (activeCategory === 'all') return uniqueVisibleProfiles;
    if (activeCategory === 'female') {
      return uniqueVisibleProfiles.filter((p) => p.tribes.includes('Female Escort'));
    }
    if (activeCategory === 'trans') {
      return uniqueVisibleProfiles.filter((p) => p.tribes.includes('Trans'));
    }
    if (activeCategory === 'massage') {
      return uniqueVisibleProfiles.filter((p) => p.tribes.includes('Massage Therapist'));
    }
    return uniqueVisibleProfiles.filter(
      (p) =>
        !p.tribes.includes('Female Escort') &&
        !p.tribes.includes('Trans') &&
        !p.tribes.includes('Massage Therapist')
    );
  }, [uniqueVisibleProfiles, activeCategory]);

  const checkScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
    setCanScrollLeft(scrollLeft > 15);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 15);

    const stepWidth = 160;
    const index = Math.round(scrollLeft / (stepWidth * 3));
    const maxDots = Math.max(1, Math.ceil(filteredProfiles.length / 3));
    setActiveSlide(Math.min(index, maxDots - 1));
  };

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
    checkScroll();
  }, [activeCategory]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    checkScroll();
    return () => el.removeEventListener('scroll', checkScroll);
  }, [filteredProfiles]);

  // Live auto-gliding every 1.7s
  useEffect(() => {
    if (!isAutoPlaying || isHovered || filteredProfiles.length <= 1) return;

    const interval = setInterval(() => {
      if (!scrollContainerRef.current || isDragging.current) return;
      const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
      if (scrollWidth <= clientWidth + 4) return;

      if (scrollLeft + clientWidth >= scrollWidth - 16) {
        scrollContainerRef.current.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        const firstCard = scrollContainerRef.current.firstElementChild as HTMLElement | null;
        const cardStep = firstCard ? firstCard.offsetWidth + 12 : 160;
        scrollContainerRef.current.scrollBy({ left: cardStep, behavior: 'smooth' });
      }
    }, 1700);

    return () => clearInterval(interval);
  }, [isAutoPlaying, isHovered, filteredProfiles.length]);

  const scroll = (direction: 'left' | 'right') => {
    if (!scrollContainerRef.current) return;
    const scrollAmount = Math.max(220, scrollContainerRef.current.clientWidth * 0.6);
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
    const walk = (x - startX.current) * 1.5;
    if (Math.abs(walk) > 6) {
      hasDragged.current = true;
    }
    scrollContainerRef.current.scrollLeft = scrollLeftStart.current - walk;
  };

  const handleMouseUp = () => {
    isDragging.current = false;
  };

  const totalDots = Math.min(8, Math.max(1, Math.ceil(filteredProfiles.length / 3)));

  const categories: Array<{ id: CarouselCategory; label: string; count: number }> = [
    { id: 'all', label: t('All'), count: categoryCounts.all },
    { id: 'female', label: t('Female'), count: categoryCounts.female },
    { id: 'gay', label: t('Gay'), count: categoryCounts.gay },
    { id: 'massage', label: t('Massage'), count: categoryCounts.massage },
    { id: 'trans', label: t('Trans'), count: categoryCounts.trans },
  ];

  return (
    <div
      className="relative w-full my-3.5 select-none bg-gradient-to-b from-white/5 to-transparent border border-white/10 rounded-2xl p-2.5 sm:p-3.5 shadow-xl backdrop-blur-md overflow-hidden"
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
      {/* Subtle background glow */}
      <div className="absolute top-1/2 left-1/3 -translate-y-1/2 w-64 h-64 bg-[#ffce00]/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header + Quick Category Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 px-1 relative z-10">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#00e676] animate-pulse shrink-0" />
          <h3 className="text-sm font-bold tracking-tight text-white">
            {t('Live Profiles')}
          </h3>
          <span className="text-xs text-neutral-400 tabular-nums">
            · {filteredProfiles.length} {t('active')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {categories.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-3 py-1.5 min-h-[36px] rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#ffce00] text-black shadow-sm shadow-[#ffce00]/30'
                    : 'bg-white/5 text-neutral-300 hover:bg-white/10 hover:text-white border border-white/10'
                }`}
              >
                <span>{cat.label}</span>
                <span className={`text-[10px] font-black tabular-nums ${isActive ? 'text-black/75' : 'text-neutral-400'}`}>
                  {cat.count}
                </span>
              </button>
            );
          })}
          <div className="hidden lg:flex items-center gap-1 text-[11px] font-medium text-neutral-400 pl-1 whitespace-nowrap shrink-0">
            <Sparkles className="w-3 h-3 text-[#ffce00]" />
            <span>{t('Click to view')}</span>
          </div>
        </div>
      </div>

      {/* Carousel Track */}
      <div className="relative group">
        {/* Floating Left Arrow Button */}
        <button
          onClick={() => scroll('left')}
          disabled={!canScrollLeft}
          className={`absolute left-1 sm:-left-2 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 shadow-xl backdrop-blur-md border ${
            canScrollLeft
              ? 'bg-black/85 border-[#ffce00] text-[#ffce00] hover:bg-[#ffce00] hover:text-black hover:scale-105 active:scale-95 shadow-[#ffce00]/30 cursor-pointer'
              : 'bg-black/40 border-white/5 text-neutral-600 opacity-0 pointer-events-none'
          }`}
          aria-label="Scroll left"
        >
          <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
        </button>

        {/* Floating Right Arrow Button */}
        <button
          onClick={() => scroll('right')}
          disabled={!canScrollRight}
          className={`absolute right-1 sm:-right-2 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 shadow-xl backdrop-blur-md border ${
            canScrollRight
              ? 'bg-black/85 border-[#ffce00] text-[#ffce00] hover:bg-[#ffce00] hover:text-black hover:scale-105 active:scale-95 shadow-[#ffce00]/30 cursor-pointer'
              : 'bg-black/40 border-white/5 text-neutral-600 opacity-0 pointer-events-none'
          }`}
          aria-label="Scroll right"
        >
          <ChevronRight className="w-5 h-5 stroke-[2.5]" />
        </button>

        {canScrollLeft && (
          <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-black/70 to-transparent z-20 pointer-events-none rounded-l-xl" />
        )}
        {canScrollRight && (
          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-black/70 to-transparent z-20 pointer-events-none rounded-r-xl" />
        )}

        <div
          ref={scrollContainerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className="flex gap-2.5 sm:gap-3 overflow-x-auto pb-2.5 pt-0.5 px-0.5 sm:px-1 scroll-smooth snap-x snap-mandatory cursor-grab active:cursor-grabbing focus:outline-none"
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
        >
          {filteredProfiles.map((profile) => {
            const dotClass =
              profile.availabilityStatus === 'in_session'
                ? 'bg-amber-400'
                : profile.availabilityStatus === 'offline' || !profile.isOnline
                ? 'bg-neutral-500'
                : 'bg-[#00e676]';

            return (
              <div
                key={profile.id}
                onClick={() => {
                  if (!hasDragged.current && onSelectProfile) {
                    onSelectProfile(profile);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectProfile?.(profile);
                  }
                }}
                aria-label={`View ${profile.name}'s profile`}
                className="group/card relative shrink-0 w-32 sm:w-36 md:w-40 aspect-4/5 rounded-xl sm:rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 hover:border-[#ffce00] transition-all duration-200 shadow-lg shadow-black/60 select-none snap-start cursor-pointer active:scale-97"
              >
                <img
                  src={profile.image}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full object-cover object-top transition-transform duration-300 group-hover/card:scale-105 pointer-events-none"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                  }}
                />

                <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                {/* Top VIP / Featured / Photo Verified Badges */}
                <div className="absolute top-2 left-2 right-2 z-10 flex items-start justify-between gap-1 pointer-events-none">
                  <div className="flex items-center gap-1 flex-wrap">
                    {isProfileVip(profile) && <ProfileTierBadge type="vip" compact />}
                    {isProfileFeatured(profile) && <ProfileTierBadge type="featured" compact />}
                    {Array.isArray(profile.album) && profile.album.length > 1 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm border border-amber-500/35 text-[9px] font-black text-[#ffce00] flex items-center gap-1 shadow-sm">
                        <Camera className="w-2.5 h-2.5" />
                        <span>{profile.album.length}</span>
                        <Lock className="w-2 h-2 text-amber-400" />
                      </span>
                    )}
                  </div>
                </div>

                <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 pointer-events-none">
                  <div className="flex items-center gap-1.5 max-w-full">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                    <span className="text-white font-bold text-xs sm:text-sm tracking-tight truncate drop-shadow-sm">
                      {profile.name}
                    </span>
                    {isProfilePhotoVerified(profile) && (
                      <IdVerifiedBadge variant="icon" />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-0.5">
                    <span className="text-[11px] text-neutral-300 truncate">
                      {profile.distance}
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
      </div>

      {/* Compact Pagination Dots */}
      <div className="flex items-center justify-center gap-1.5 mt-2">
        {Array.from({ length: totalDots }).map((_, idx) => (
          <button
            key={idx}
            onClick={() => {
              if (!scrollContainerRef.current) return;
              const stepWidth = 160 * 3;
              scrollContainerRef.current.scrollTo({
                left: idx * stepWidth,
                behavior: 'smooth',
              });
            }}
            className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
              idx === activeSlide
                ? 'w-6 bg-[#ffce00] shadow-xs shadow-[#ffce00]/50'
                : 'w-1.5 bg-white/25 hover:bg-white/50'
            }`}
            aria-label={`Go to slide ${idx + 1}`}
          />
        ))}
      </div>
    </div>
  );
};
