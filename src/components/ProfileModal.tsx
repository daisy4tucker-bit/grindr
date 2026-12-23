import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  MessageSquare,
  Flame,
  Star,
  Navigation,
  Ruler,
  ArrowUp,
  ArrowDownLeft,
  ArrowUpDown,
  Users,
  Globe,
  Heart,
  Home,
  Camera,
  Clock,
  ShieldCheck,
  Flag,
  ShieldAlert,
  ArrowLeft,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Lock,
  Instagram,
  Music,
  Syringe,
  Ribbon,
  UserX,
  Info,
  Calendar,
  Maximize2,
  Link2,
  Check,
  Zap,
} from 'lucide-react';
import { Profile, ProfileReview, ChatMessage, TapType } from '../types';
import { computeRatingSummary } from '../data/profileReviews';
import { IdVerifiedBadge, ProfileTierBadge } from './IdVerifiedBadge';
import { formatDistanceLabel, useTranslation } from '../utils/i18n';
import { LanguageSelector } from './LanguageSelector';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
  resolveMemberSince,
} from '../utils/profileUtils';
import { preloadProfileGallery } from '../utils/imagePreloader';
import { VisitorReplyAlertsCard } from './VisitorReplyAlertsCard';
import { buildResponseCue, ResponseMetricsPayload } from '../utils/responseMetrics';

interface ProfileModalProps {
  profile: Profile | null;
  defaultReviewerName?: string;
  onClose: () => void;
  onStartChat: (profile: Profile) => void;
  onSendMessage?: (profileId: string, text: string, options?: Partial<ChatMessage>) => void;
  onSendTap: (profile: Profile, tap: TapType) => void;
  onToggleFavorite: (profileId: string) => void;
  onBlockProfile: (profileId: string) => void;
  onReportProfile?: (
    profileId: string,
    reason: string,
    details?: string,
    autoBlock?: boolean
  ) => void;
  onAddReview?: (
    profileId: string,
    review: { authorName: string; rating: number; comment: string; tag?: string }
  ) => void;
  onOpenUnlimited?: () => void;
  hasPremiumAccess?: boolean;
  responseMetrics?: ResponseMetricsPayload | null;
}

const REPORT_REASONS = [
  {
    id: 'underage',
    label: 'Underage or Minor Concern',
    desc: 'Anyone under 18 is strictly prohibited on Grindr',
  },
  {
    id: 'harassment',
    label: 'Harassment, Hate Speech or Bullying',
    desc: 'Threats, abusive language, or discrimination',
  },
  {
    id: 'nudity',
    label: 'Inappropriate Photos or Content',
    desc: 'Prohibited public nudity, non-consensual media, or violence',
  },
  {
    id: 'scam',
    label: 'Spam, Commercial Advertising or Scam',
    desc: 'Phishing links, selling services, or fraudulent requests',
  },
  {
    id: 'impersonation',
    label: 'Impersonation or Stolen Pictures',
    desc: 'Pretending to be someone else or using celebrity photos',
  },
  {
    id: 'solicitation',
    label: 'Illegal Substances or Solicitation',
    desc: 'Buying/selling controlled items or illegal services',
  },
  {
    id: 'other',
    label: 'Other Guideline Violation',
    desc: 'Behavior that makes the community unsafe',
  },
];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  profile,
  defaultReviewerName = '',
  onClose,
  onStartChat,
  onSendTap,
  onToggleFavorite,
  onBlockProfile,
  onReportProfile,
  onAddReview,
  onOpenUnlimited,
  hasPremiumAccess = false,
  responseMetrics = null,
}) => {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [isFullPhotoOpen, setIsFullPhotoOpen] = useState(false);
  const [tapSentMessage, setTapSentMessage] = useState<string | null>(null);
  const [isScrolledPastPhoto, setIsScrolledPastPhoto] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Reviews State
  const [isWritingReview, setIsWritingReview] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewAuthor, setReviewAuthor] = useState(defaultReviewerName);
  const [reviewTag, setReviewTag] = useState('Verified Meet');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState(false);
  const [showAllReviews, setShowAllReviews] = useState(false);

  // Reporting & Block State
  const [isReporting, setIsReporting] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string>(REPORT_REASONS[0].id);
  const [reportDetails, setReportDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [showOriginalBio, setShowOriginalBio] = useState(false);

  const { t, language, requestTranslations, isTranslatingText } = useTranslation();
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const reviewsSectionRef = useRef<HTMLElement | null>(null);
  const profileScrollRef = useRef<HTMLDivElement | null>(null);
  const reportScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActivePhotoIdx(0);
    setIsFullPhotoOpen(false);
    setIsScrolledPastPhoto(false);
    setCopiedLink(false);
    setConfirmBlock(false);
    setShowOriginalBio(false);
    setIsReporting(false);
    setIsSubmitted(false);
    setIsWritingReview(false);
    setReviewRating(5);
    setReviewAuthor(defaultReviewerName);
    setReviewTag('Verified Meet');
    setReviewComment('');
    setReviewError(null);
    setReviewSuccess(false);
    setShowAllReviews(false);
    requestAnimationFrame(() => {
      if (profileScrollRef.current) profileScrollRef.current.scrollTop = 0;
      if (reportScrollRef.current) reportScrollRef.current.scrollTop = 0;
    });
  }, [profile?.id, defaultReviewerName]);

  useEffect(() => {
    requestAnimationFrame(() => {
      if (isReporting && reportScrollRef.current) {
        reportScrollRef.current.scrollTop = 0;
      } else if (!isReporting && profileScrollRef.current) {
        profileScrollRef.current.scrollTop = 0;
      }
    });
  }, [isReporting]);

  useEffect(() => {
    if (!profile || language === 'en') return;
    const reviewTexts = Array.isArray(profile.reviews)
      ? profile.reviews.flatMap((rev) => [rev.comment, rev.tag || '', rev.dateFormatted || ''])
      : [];

    requestTranslations(
      [
        profile.headline,
        profile.bio,
        profile.rates,
        profile.lastActive,
        profile.position,
        profile.bodyType,
        profile.ethnicity,
        profile.relationshipStatus,
        profile.locationCity,
        ...(profile.tribes || []),
        ...(profile.lookingFor || []),
        profile.escortInfo?.orientation,
        profile.escortInfo?.size,
        profile.escortInfo?.foreskin,
        profile.escortInfo?.bodyHair,
        profile.escortInfo?.smoking,
        profile.escortInfo?.zodiac,
        profile.escortInfo?.tattoos,
        profile.escortInfo?.safeBb,
        ...(profile.escortInfo?.intoTags || []),
        ...(profile.escortInfo?.services || []),
        profile.health?.testedDate,
        ...REPORT_REASONS.flatMap((r) => [r.label, r.desc]),
        ...reviewTexts,
        'Send a Tap',
        'Album',
        'Replies in ~5m',
        'Message',
        'Tap photo for next',
        'Main',
        'Flame',
        'Looking',
        'Wave',
        'Wet',
        'Coffee',
        'Private Album',
        'Locked Vault',
        'About Me',
        'Stats',
        'Preferences',
        'Health',
        'Reviews',
      ].filter((s): s is string => Boolean(s && s.trim()))
    );
  }, [profile, language, requestTranslations]);

  useEffect(() => {
    if (profile) {
      preloadProfileGallery(profile);
    }
  }, [profile]);

  if (!profile) return null;

  const rawAlbum = Array.isArray(profile.album)
    ? profile.album.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
    : [];
  const albumPhotos = Array.from(
    new Set(rawAlbum.length > 0 ? rawAlbum : [profile.image].filter(Boolean))
  );
  const mediaItems: Array<{
    type: 'image' | 'video';
    url: string;
    thumbnail?: string;
    duration?: string;
  }> = [
    ...albumPhotos.map((url) => ({
      type: 'image' as const,
      url,
    })),
    ...(profile.videoUrl
      ? [
          {
            type: 'video' as const,
            url: profile.videoUrl,
            thumbnail: profile.videoThumbnail || profile.image,
            duration: profile.videoDuration || '0:06',
          },
        ]
      : []),
  ];
  // The private lock badge is placed directly after the last picture in each profile
  const totalSlides = mediaItems.length + 1;
  const isLockSlide = activePhotoIdx === mediaItems.length;
  const currentMedia =
    !isLockSlide && mediaItems[activePhotoIdx]
      ? mediaItems[activePhotoIdx]
      : mediaItems[0] || { type: 'image' as const, url: profile.image };

  const handleTap = (type: TapType) => {
    onSendTap(profile, type);
    const tapLabels: Record<TapType, string> = {
      flame: t('Flame sent 🔥'),
      devil: t('Looking sent 😈'),
      wave: t('Wave sent 👋'),
      water: t('Water sent 💦'),
      coffee: t('Coffee sent ☕'),
    };
    setTapSentMessage(tapLabels[type]);
    setTimeout(() => setTapSentMessage(null), 2400);
  };

  const handleCopyProfileLink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?profile=${encodeURIComponent(profile.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
    }
    setCopiedLink(true);
    setTapSentMessage(t('Profile link copied'));
    setTimeout(() => {
      setCopiedLink(false);
      setTapSentMessage(null);
    }, 2200);
  };

  const handleSubmitReport = (e: React.FormEvent) => {
    e.preventDefault();
    const reasonObj = REPORT_REASONS.find((r) => r.id === selectedReason);
    const reasonLabel = reasonObj?.label || selectedReason;

    if (onReportProfile) {
      onReportProfile(profile.id, reasonLabel, reportDetails.trim(), alsoBlock);
    }

    if (alsoBlock) {
      onBlockProfile(profile.id);
    }

    setIsSubmitted(true);
    setTimeout(() => {
      onClose();
    }, 2400);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const goToMediaIndex = (nextIdx: number) => {
    if (nextIdx >= totalSlides) {
      setActivePhotoIdx(0);
    } else if (nextIdx < 0) {
      setActivePhotoIdx(totalSlides - 1);
    } else {
      setActivePhotoIdx(nextIdx);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null || totalSlides <= 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
      const nextIdx =
        dx < 0
          ? activePhotoIdx < totalSlides - 1
            ? activePhotoIdx + 1
            : 0
          : activePhotoIdx > 0
          ? activePhotoIdx - 1
          : totalSlides - 1;
      goToMediaIndex(nextIdx);
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  const mergedTags = Array.from(
    new Set([
      ...(profile.tribes || []),
      ...(profile.escortInfo?.intoTags || []),
      ...(profile.lookingFor || []),
    ])
  )
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);

  const PositionIcon =
    profile.position?.toLowerCase() === 'top'
      ? ArrowUp
      : profile.position?.toLowerCase().includes('bottom')
      ? ArrowDownLeft
      : ArrowUpDown;

  const isAvailable = profile.availabilityStatus !== 'offline' && profile.isOnline;

  const profileReviews: ProfileReview[] = Array.isArray(profile.reviews) ? profile.reviews : [];
  const ratingSummary = computeRatingSummary(profileReviews);
  const visibleReviews = showAllReviews ? profileReviews : profileReviews.slice(0, 3);

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reviewComment.trim();
    if (trimmed.length < 4) {
      setReviewError(t('Please write a short comment (at least 4 characters).'));
      return;
    }
    setReviewError(null);
    onAddReview?.(profile.id, {
      authorName: reviewAuthor.trim() || t('Verified Visitor'),
      rating: reviewRating,
      comment: trimmed,
      tag: reviewTag,
    });
    setReviewComment('');
    setIsWritingReview(false);
    setReviewSuccess(true);
    setTimeout(() => setReviewSuccess(false), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start md:items-center justify-center p-0 md:p-4 bg-black/90 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[460px] bg-black border-0 md:border md:border-white/10 rounded-none md:rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] md:h-[min(90dvh,820px)] md:max-h-[calc(100dvh-2rem)] my-0 md:my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {isReporting ? (
          /* ============================================================ */
          /* REPORT FORM VIEW */
          /* ============================================================ */
          <div className="flex flex-col h-full overflow-hidden bg-[#0c0c0e]">
            <div className="px-4 py-3.5 bg-[#121215] border-b border-white/10 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                {!isSubmitted && (
                  <button
                    onClick={() => setIsReporting(false)}
                    className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                    aria-label="Back to profile"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-bold text-white">
                    {t('Report')} {profile.name}
                  </h3>
                </div>
              </div>

              <button
                onClick={onClose}
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                aria-label={t('Close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div ref={reportScrollRef} className="flex-1 overflow-y-auto overscroll-contain p-5">
              {isSubmitted ? (
                <div className="py-12 px-4 text-center max-w-md mx-auto space-y-4 animate-in zoom-in-95 duration-200">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <h4 className="text-xl font-bold text-white">{t('Report Submitted')}</h4>
                  <p className="text-xs text-neutral-300 leading-relaxed">
                    {t('Thank you for helping keep the community safe. Our safety team has received your report regarding')}{' '}
                    <strong>{profile.name}</strong>.
                  </p>
                  {alsoBlock && (
                    <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-300">
                      ✓ {profile.name} {t('has also been blocked and can no longer contact you.')}
                    </div>
                  )}
                  <button
                    onClick={onClose}
                    className="px-6 py-2.5 bg-[#ffce00] hover:bg-[#e6ba00] text-black font-bold text-xs rounded-full transition-transform active:scale-95 cursor-pointer"
                  >
                    {t('Done')}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitReport} className="space-y-5">
                  <div className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-neutral-200 leading-relaxed">
                      <p className="font-bold text-amber-300 mb-0.5">{t('Community Safety Notice')}</p>
                      {t('Your report is anonymous. Select the reason that best describes the issue:')}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider block">
                      {t('Reason for Report')}
                    </label>
                    <div className="space-y-2">
                      {REPORT_REASONS.map((reason) => {
                        const isSelected = selectedReason === reason.id;
                        return (
                          <label
                            key={reason.id}
                            className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
                              isSelected
                                ? 'bg-amber-500/15 border-amber-400 text-white'
                                : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06] text-neutral-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name="reportReason"
                              value={reason.id}
                              checked={isSelected}
                              onChange={() => setSelectedReason(reason.id)}
                              className="accent-amber-400 mt-1"
                            />
                            <div className="flex-1">
                              <span className="text-xs font-bold block text-white">
                                {t(reason.label)}
                              </span>
                              <span className="text-[11px] text-neutral-400 block mt-0.5">
                                {t(reason.desc)}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider block">
                      {t('Additional Details (Optional)')}
                    </label>
                    <textarea
                      rows={3}
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                      placeholder={t('Provide any additional context...')}
                      className="w-full bg-black/60 border border-white/15 rounded-2xl p-3 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-amber-400 resize-none"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 p-3 bg-white/[0.03] rounded-xl border border-white/10 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alsoBlock}
                      onChange={(e) => setAlsoBlock(e.target.checked)}
                      className="accent-amber-400 w-4 h-4 rounded"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-white block">
                        {t('Also block')} {profile.name}
                      </span>
                      <span className="text-[11px] text-neutral-400">
                        {t('Remove from grid and block messages')}
                      </span>
                    </div>
                  </label>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsReporting(false)}
                      className="px-4 py-2.5 text-xs font-bold text-neutral-300 hover:text-white cursor-pointer"
                    >
                      {t('Cancel')}
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold text-xs rounded-full transition-transform active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5 fill-current" />
                      <span>{t('Submit Report')}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* ============================================================ */
          /* NATIVE PROFILE VIEW */
          /* ============================================================ */
          <>
            {/* Floating Overlay Header (becomes compact sticky bar when scrolled past photo) */}
            <div
              className={`absolute top-0 inset-x-0 z-30 flex items-center justify-between px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 transition-colors duration-200 ${
                isScrolledPastPhoto
                  ? 'bg-black/95 backdrop-blur-md border-b border-white/10'
                  : 'bg-gradient-to-b from-black/70 via-black/30 to-transparent'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={onClose}
                  className="w-10 h-10 -ml-1 flex items-center justify-center text-white hover:opacity-80 transition-opacity cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-6 h-6 drop-shadow" />
                </button>

                {isScrolledPastPhoto && (
                  <div className="min-w-0 animate-in fade-in duration-150">
                    <div className="flex items-baseline gap-1.5 truncate">
                      <span className="text-[17px] font-bold text-white truncate">
                        {profile.name}
                      </span>
                      <span className="text-[16px] font-normal text-white/90 shrink-0">
                        {profile.age}
                      </span>
                    </div>
                    <span className="text-[12px] text-neutral-300 block truncate">
                      {formatDistanceLabel(profile.distance, t)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <LanguageSelector variant="inline" align="right" />

                <button
                  type="button"
                  onClick={handleCopyProfileLink}
                  className={`w-10 h-10 flex items-center justify-center transition-colors cursor-pointer ${
                    copiedLink ? 'text-[#00e676]' : 'text-white hover:text-[#ffce00]'
                  }`}
                  title={copiedLink ? t('Copied!') : t('Copy profile link')}
                  aria-label={t('Copy profile link')}
                >
                  {copiedLink ? (
                    <Check className="w-5 h-5 drop-shadow" />
                  ) : (
                    <Link2 className="w-5 h-5 drop-shadow" />
                  )}
                </button>

                <button
                  onClick={() => setConfirmBlock((prev) => !prev)}
                  className="w-10 h-10 flex items-center justify-center text-white hover:text-red-400 transition-colors cursor-pointer"
                  title={t('Block Profile')}
                  aria-label={t('Block Profile')}
                >
                  <UserX className="w-5 h-5 drop-shadow" />
                </button>

                <button
                  onClick={() => onToggleFavorite(profile.id)}
                  className={`w-10 h-10 flex items-center justify-center transition-colors cursor-pointer ${
                    profile.isFavorite ? 'text-[#ffce00]' : 'text-white hover:text-[#ffce00]'
                  }`}
                  title={profile.isFavorite ? t('Favorited') : t('Add to Favorites')}
                  aria-label={t('Toggle Favorite')}
                >
                  <Star
                    className={`w-6 h-6 drop-shadow ${
                      profile.isFavorite ? 'fill-[#ffce00]' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Inline Block Confirmation Bar */}
            {confirmBlock && (
              <div className="absolute top-16 inset-x-4 z-40 bg-[#1a1a1d] border border-red-500/40 rounded-2xl p-3.5 shadow-2xl flex items-center justify-between gap-3 animate-in fade-in duration-150">
                <span className="text-xs font-semibold text-white">
                  {t('Block')} {profile.name} {t('from grid & messages?')}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmBlock(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-neutral-300 hover:text-white rounded-full bg-white/10 cursor-pointer"
                  >
                    {t('Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onBlockProfile(profile.id);
                      onClose();
                    }}
                    className="px-3.5 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-full cursor-pointer"
                  >
                    {t('Block')}
                  </button>
                </div>
              </div>
            )}

            {/* Scrollable Profile Feed */}
            <div
              ref={profileScrollRef}
              className="flex-1 overflow-y-auto overscroll-contain bg-[#111114]"
              onScroll={(e) => {
                const top = e.currentTarget.scrollTop;
                setIsScrolledPastPhoto(top > 240);
              }}
            >
              {/* Full-bleed Portrait Carousel with Bottom Overlay (Name, Age, Badge, Online status + Distance) */}
              <div
                onClick={() => {
                  if (isLockSlide) {
                    onOpenUnlimited?.();
                  } else if (mediaItems.length > 0 && currentMedia.type !== 'video') {
                    const nextIdx = (activePhotoIdx + 1) % totalSlides;
                    goToMediaIndex(nextIdx);
                  }
                }}
                className={`relative w-full h-[46vh] min-h-[320px] max-h-[430px] bg-[#0a0a0c] overflow-hidden group select-none cursor-pointer`}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                {isLockSlide ? (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenUnlimited?.();
                    }}
                    className="relative w-full h-full flex flex-col items-center justify-center p-6 bg-black/95 select-none overflow-hidden cursor-pointer"
                  >
                    {/* Blurred background teaser from profile photo */}
                    <img
                      src={profile.image}
                      alt={`${profile.name} Private Vault`}
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover object-top filter blur-2xl scale-110 opacity-30"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#111114] via-black/80 to-black/60 pointer-events-none" />

                    {/* Centered Lock Badge Card */}
                    <div className="relative z-10 flex flex-col items-center text-center max-w-[320px]">
                      <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-3xl bg-gradient-to-br from-[#ffce00]/25 to-amber-500/20 border-2 border-[#ffce00] flex items-center justify-center shadow-[0_0_30px_rgba(255,206,0,0.4)] mb-3 animate-pulse">
                        <Lock className="w-8 h-8 text-[#ffce00] drop-shadow" />
                      </div>

                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ffce00]/15 border border-[#ffce00]/40 text-[#ffce00] text-[10.5px] font-black uppercase tracking-wider mb-2">
                        <Sparkles className="w-3 h-3 text-[#ffce00]" />
                        <span>{t('Private Photo Album · Locked')}</span>
                      </div>

                      <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight leading-snug drop-shadow font-display">
                        {profile.name} · {t('Private Album')}
                      </h3>

                      <p className="text-xs sm:text-[13px] text-neutral-300 mt-1.5 leading-relaxed drop-shadow">
                        {t('Unlock private photo vault, exclusive intimate galleries & VIP messaging with Grindr UNLIMITED.')}
                      </p>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenUnlimited?.();
                        }}
                        className="mt-4 px-6 py-2.5 rounded-full bg-[#ffce00] hover:bg-amber-300 text-black font-black text-xs flex items-center gap-2 shadow-lg shadow-[#ffce00]/25 active:scale-95 transition-all cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 fill-black text-black" />
                        <span>{t('Unlock Private Album')}</span>
                      </button>
                    </div>
                  </div>
                ) : currentMedia.type === 'video' ? (
                  <video
                    key={currentMedia.url}
                    src={currentMedia.url}
                    poster={currentMedia.thumbnail}
                    autoPlay
                    loop
                    playsInline
                    controls
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="relative w-full h-full">
                    {mediaItems
                      .filter((item): item is { type: 'image'; url: string } => item.type === 'image')
                      .map((item) => {
                        const isVisible = item.url === currentMedia.url;
                        return (
                          <img
                            key={item.url}
                            src={item.url}
                            alt={profile.name}
                            loading="eager"
                            decoding={isVisible ? 'sync' : 'async'}
                            fetchPriority={isVisible ? 'high' : 'auto'}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                            }}
                            className={`absolute inset-0 w-full h-full object-cover object-top ${
                              isVisible ? 'opacity-100 z-[1]' : 'opacity-0 pointer-events-none z-0'
                            }`}
                          />
                        );
                      })}
                  </div>
                )}

                {!isLockSlide && (
                  <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#111114] via-black/65 to-transparent pointer-events-none" />
                )}

                {/* Tap Confirmation Toast */}
                {tapSentMessage && (
                  <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 bg-black/85 backdrop-blur-md border border-[#ffce00]/40 text-[#ffce00] text-xs font-bold px-4 py-2 rounded-full shadow-lg animate-in fade-in">
                    {tapSentMessage}
                  </div>
                )}

                {/* VIP / Featured Badges Overlay (Bottom-Right inside photo) */}
                {!isLockSlide && (isProfileVip(profile) || isProfileFeatured(profile)) && (
                  <div className="absolute bottom-3.5 right-3.5 z-20 flex items-center gap-1.5 pointer-events-none">
                    {isProfileVip(profile) && <ProfileTierBadge type="vip" />}
                    {isProfileFeatured(profile) && <ProfileTierBadge type="featured" />}
                  </div>
                )}

                {/* Name + Age + Photo Verified + Online status + Distance overlaid at bottom-left of photo */}
                {!isLockSlide && (
                  <div className="absolute bottom-3 left-4 right-24 z-20 pointer-events-none">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-[24px] sm:text-[26px] font-black tracking-tight text-white leading-tight font-display drop-shadow">
                        {profile.name}
                      </h2>
                      <span className="text-[23px] sm:text-[25px] font-bold text-white/95 leading-tight tabular-nums drop-shadow">
                        {profile.age}
                      </span>
                      {isProfilePhotoVerified(profile) && <IdVerifiedBadge variant="inline" />}
                    </div>

                    {(() => {
                      const responseCue = buildResponseCue(profile, responseMetrics);
                      return (
                        <div className="flex items-center gap-2.5 text-[12.5px] mt-1 flex-wrap drop-shadow">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                profile.availabilityStatus === 'in_session'
                                  ? 'bg-amber-400'
                                  : isAvailable
                                  ? 'bg-[#00e676]'
                                  : 'bg-neutral-500'
                              }`}
                            />
                            <span
                              className={
                                profile.availabilityStatus === 'in_session'
                                  ? 'text-amber-300 font-semibold'
                                  : isAvailable
                                  ? 'text-[#00e676] font-semibold'
                                  : 'text-neutral-200 font-medium'
                              }
                            >
                              {responseCue.lastActiveLabel
                                ? t(responseCue.lastActiveLabel)
                                : t(profile.lastActive)}
                            </span>
                          </span>

                          <span className="inline-flex items-center gap-1 text-white/95 font-medium">
                            <Navigation className="w-3 h-3 fill-[#ffce00] text-[#ffce00]" />
                            <span>{formatDistanceLabel(profile.distance, t)}</span>
                          </span>

                          {responseCue.replySpeedLabel && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/65 border border-[#ffce00]/35 text-[11px] font-semibold text-[#ffce00]">
                              <Zap className="w-3 h-3 fill-[#ffce00]/30 shrink-0" />
                              <span>{t(responseCue.replySpeedLabel)}</span>
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Touch-friendly Prev / Next Arrow Buttons */}
                {totalSlides > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const prevIdx = activePhotoIdx > 0 ? activePhotoIdx - 1 : totalSlides - 1;
                        goToMediaIndex(prevIdx);
                      }}
                      className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white shadow-lg transition-all cursor-pointer"
                      aria-label={t('Previous photo')}
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextIdx = (activePhotoIdx + 1) % totalSlides;
                        goToMediaIndex(nextIdx);
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white shadow-lg transition-all cursor-pointer"
                      aria-label={t('Next photo')}
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}

                {!isLockSlide && currentMedia.type === 'image' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFullPhotoOpen(true);
                    }}
                    className="absolute top-14 right-3.5 z-20 px-2.5 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/20 flex items-center gap-1.5 text-[11px] font-bold text-white shadow-lg transition-all cursor-pointer"
                    aria-label={t('View full photo')}
                    title={t('View full photo')}
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-[#ffce00]" />
                    <span>{t('Full Photo')}</span>
                  </button>
                )}
              </div>

              {/* Compact Summary Strip below photo matching screenshot */}
              <div className="px-4 pt-3 pb-3.5 space-y-2 bg-[#111114] border-b border-white/10">
                {/* Line 1: Position · Height · Weight · Body Type */}
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[13px] font-semibold text-white tabular-nums">
                  {profile.position && <span>{t(profile.position)}</span>}
                  {profile.height && (
                    <>
                      <span className="text-neutral-500">·</span>
                      <span>{profile.height}</span>
                    </>
                  )}
                  {profile.weight && (
                    <>
                      <span className="text-neutral-500">·</span>
                      <span>{profile.weight}</span>
                    </>
                  )}
                  {profile.bodyType && (
                    <>
                      <span className="text-neutral-500">·</span>
                      <span>{t(profile.bodyType)}</span>
                    </>
                  )}
                </div>

                {/* Line 2: Photo indicator with Private Lock info */}
                <div className="flex items-center justify-between gap-2 text-[12px] font-bold tabular-nums">
                  {isLockSlide ? (
                    <button
                      type="button"
                      onClick={() => onOpenUnlimited?.()}
                      className="text-[#ffce00] hover:text-amber-300 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#ffce00]" />
                      <span>{t('Private Album')} ({mediaItems.length + 1}/{totalSlides}) · {t('Tap to Unlock')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setActivePhotoIdx((prev) => (prev < totalSlides - 1 ? prev + 1 : 0))
                      }
                      className="text-[#ffce00] hover:text-amber-300 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>
                        {t('Tap photo for next')} ({activePhotoIdx + 1}/{mediaItems.length})
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (isLockSlide) {
                        onOpenUnlimited?.();
                      } else {
                        setActivePhotoIdx(mediaItems.length);
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-black uppercase transition-all cursor-pointer ${
                      isLockSlide
                        ? 'bg-[#ffce00] text-black shadow-md'
                        : 'bg-amber-500/15 text-[#ffce00] border border-amber-500/35 hover:bg-amber-500/25'
                    }`}
                  >
                    <Lock className="w-2.5 h-2.5 fill-current" />
                    <span>{isLockSlide ? t('Locked Vault') : t('Private Album')}</span>
                  </button>
                </div>

                {/* Line 3: Rating · Reviews · Photo Verified · Member Since */}
                <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[12px] text-neutral-300 pt-0.5 tabular-nums">
                  {ratingSummary.count > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          reviewsSectionRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          })
                        }
                        className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-[#ffce00] text-[#ffce00]" />
                        <span className="font-bold text-white">
                          {ratingSummary.average.toFixed(1)}
                        </span>
                        <span className="text-neutral-500">·</span>
                        <span>
                          {ratingSummary.count}{' '}
                          {ratingSummary.count === 1 ? t('review') : t('reviews')}
                        </span>
                      </button>
                      <span className="text-neutral-600">·</span>
                    </>
                  )}

                  {isProfilePhotoVerified(profile) && (
                    <>
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('Photo Verified')}</span>
                      </span>
                      <span className="text-neutral-600">·</span>
                    </>
                  )}

                  <span className="inline-flex items-center gap-1 text-neutral-300">
                    <Calendar className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span>
                      {t('Member since')} {resolveMemberSince(profile)}
                    </span>
                  </span>
                </div>

                {/* Line 4: Replies in ~5m */}
                <div className="flex items-center gap-1.5 text-[12px] text-neutral-300">
                  <Clock className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
                  <span>{t('Replies in ~5m')}</span>
                </div>
              </div>

              {/* ALBUM Thumbnail Strip with Private Lock Badge directly after last picture */}
              {mediaItems.length > 0 && (
                <div className="px-4 py-3.5 bg-[#111114] border-b border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-neutral-300">
                      <Camera className="w-3.5 h-3.5 text-[#ffce00]" />
                      <span>
                        {t('Album').toUpperCase()} ({mediaItems.length})
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[9px] font-black text-[#ffce00]">
                        <Lock className="w-2.5 h-2.5" />
                        <span>+1 {t('PRIVATE').toUpperCase()}</span>
                      </span>
                    </div>
                    <span className="text-[11px] text-neutral-400 font-medium">
                      {t('Tap any photo to view')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
                    {/* All public album photos are 100% visible and unblurred */}
                    {mediaItems.map((item, idx) => {
                      const isActive = activePhotoIdx === idx;
                      const thumbLabel =
                        item.type === 'video'
                          ? t('Video')
                          : idx === 0
                          ? t('Main')
                          : idx === 1
                          ? '2nd'
                          : idx === 2
                          ? '3rd'
                          : `${idx + 1}th`;
                      return (
                        <button
                          key={`${item.url}-${idx}`}
                          type="button"
                          onClick={() => {
                            setActivePhotoIdx(idx);
                          }}
                          className={`relative w-16 h-16 sm:w-18 sm:h-18 rounded-xl overflow-hidden shrink-0 transition-all cursor-pointer ${
                            isActive
                              ? 'border-2 border-[#ffce00] shadow-[0_0_12px_rgba(255,206,0,0.3)] ring-1 ring-[#ffce00]'
                              : 'border border-white/15 opacity-85 hover:opacity-100'
                          }`}
                          aria-label={`${t('Select media')} ${idx + 1}`}
                        >
                          <img
                            src={item.type === 'video' ? item.thumbnail || profile.image : item.url}
                            alt={`${profile.name} ${thumbLabel}`}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                            }}
                            className="w-full h-full object-cover object-top"
                          />
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent py-0.5 text-center">
                            <span className="text-[10px] font-bold text-white leading-none">
                              {thumbLabel}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    {/* Private Lock Badge thumbnail directly AFTER the last pic in each profile */}
                    <button
                      type="button"
                      onClick={() => {
                        setActivePhotoIdx(mediaItems.length);
                      }}
                      className={`relative w-16 h-16 sm:w-18 sm:h-18 rounded-xl overflow-hidden shrink-0 transition-all cursor-pointer group ${
                        activePhotoIdx === mediaItems.length
                          ? 'border-2 border-[#ffce00] shadow-[0_0_14px_rgba(255,206,0,0.45)] ring-2 ring-[#ffce00]/40'
                          : 'border border-amber-500/40 hover:border-[#ffce00] bg-black/70'
                      }`}
                      aria-label={t('Private Album (Locked)')}
                      title={t('Private Album · Unlock with Unlimited')}
                    >
                      <img
                        src={profile.image}
                        alt={`${profile.name} ${t('Private Album')}`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
                        }}
                        className="w-full h-full object-cover object-top filter blur-[3px] brightness-40 group-hover:brightness-50 transition-all"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/60 flex flex-col items-center justify-center gap-0.5 p-1">
                        <div className="w-6 h-6 rounded-full bg-[#ffce00]/25 border border-[#ffce00] flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                          <Lock className="w-3.5 h-3.5 text-[#ffce00]" />
                        </div>
                        <span className="text-[9px] font-black uppercase text-[#ffce00] tracking-wider leading-none mt-0.5">
                          {t('Private')}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* HEADLINE & BIO (Visible immediately below album) */}
              {(profile.headline || profile.bio || profile.rates) && (
                <section className="px-4 py-4 bg-[#111114] border-b border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                      {t('About Me')}
                    </h3>
                    <div className="flex items-center gap-2">
                      {language !== 'en' && (isTranslatingText(profile.bio) || isTranslatingText(profile.headline)) && (
                        <span className="text-[10.5px] font-medium text-[#ffce00] animate-pulse">
                          {t('Translating...')}
                        </span>
                      )}
                      {language !== 'en' && (profile.bio || profile.headline) && (
                        <button
                          type="button"
                          onClick={() => setShowOriginalBio((prev) => !prev)}
                          className="text-[10.5px] font-semibold text-neutral-400 hover:text-white underline underline-offset-2 cursor-pointer"
                        >
                          {showOriginalBio ? t('Show Translation') : t('Show Original')}
                        </button>
                      )}
                    </div>
                  </div>
                  {profile.headline && (
                    <h4 className="text-[17px] font-bold text-white leading-snug">
                      {showOriginalBio ? profile.headline : t(profile.headline)}
                    </h4>
                  )}
                  {profile.bio && (
                    <p className="text-[14px] leading-relaxed text-neutral-300 whitespace-pre-line">
                      {showOriginalBio ? profile.bio : t(profile.bio)}
                    </p>
                  )}
                  {profile.rates && (
                    <div className="pt-1.5">
                      <div className="bg-[#1a1a1d] border border-white/10 rounded-xl px-3.5 py-2.5 text-[13px] text-[#ffce00] font-semibold">
                        {t('Rates')}:{' '}
                        <span className="text-white font-medium">
                          {showOriginalBio ? profile.rates : t(profile.rates)}
                        </span>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* SEND A TAP 5-Column Grid */}
              <div className="px-4 py-4 bg-[#111114] border-b border-white/10">
                <h3 className="text-[11px] font-bold tracking-wider text-neutral-400 uppercase mb-2.5">
                  {t('Send a Tap').toUpperCase()}
                </h3>
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {(
                    [
                      { type: 'flame' as TapType, icon: '🔥', label: 'Flame' },
                      { type: 'devil' as TapType, icon: '😈', label: 'Looking' },
                      { type: 'wave' as TapType, icon: '👋', label: 'Wave' },
                      { type: 'water' as TapType, icon: '💦', label: 'Wet' },
                      { type: 'coffee' as TapType, icon: '☕', label: 'Coffee' },
                    ] as const
                  ).map((tapItem) => (
                    <button
                      key={tapItem.type}
                      type="button"
                      onClick={() => handleTap(tapItem.type)}
                      className="min-h-[58px] py-2 px-1 rounded-xl bg-[#1b1b1f] hover:bg-[#25252b] border border-white/10 hover:border-[#ffce00]/40 flex flex-col items-center justify-center gap-1 transition-all active:scale-95 cursor-pointer"
                    >
                      <span className="text-lg leading-none" aria-hidden="true">
                        {tapItem.icon}
                      </span>
                      <span className="text-[11px] font-semibold text-white/95 truncate max-w-full">
                        {t(tapItem.label)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Stacked Profile Sections */}
              <div className="px-4 pt-4 pb-8 space-y-6 bg-[#111114]">

                {/* MY TAGS */}
                {mergedTags.length > 0 && (
                  <section>
                    <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase mb-3">
                      {t('My Tags').toUpperCase()}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {mergedTags.map((tag, idx) => (
                        <span
                          key={idx}
                          className="px-4 py-1.5 rounded-full bg-[#202024] text-white text-[13px] font-medium"
                        >
                          {t(tag)}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {/* STATS */}
                <section>
                  <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase mb-3.5">
                    {t('Stats').toUpperCase()}
                  </h3>
                  <div className="space-y-4 text-[14px] text-white">
                    <div className="flex items-center gap-3.5 tabular-nums">
                      <Ruler className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span>
                        {profile.height} <span className="text-neutral-600 px-1.5">|</span>{' '}
                        {profile.weight} <span className="text-neutral-600 px-1.5">|</span>{' '}
                        {t(profile.bodyType)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3.5">
                      <PositionIcon className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span>{t(profile.position)}</span>
                    </div>

                    <div className="flex items-center gap-3.5">
                      <Info className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span>
                        {t(profile.escortInfo?.orientation || 'Cis Man')}{' '}
                        <span className="text-neutral-600 px-1.5">|</span> {t('He/Him/His')}
                      </span>
                    </div>

                    {profile.tribes && profile.tribes.length > 0 && (
                      <div className="flex items-center gap-3.5">
                        <Users className="w-4 h-4 text-neutral-400 shrink-0" />
                        <span>{profile.tribes.map((tr) => t(tr)).join(', ')}</span>
                      </div>
                    )}

                    <div className="flex items-center gap-3.5">
                      <Globe className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span>{t(profile.ethnicity)}</span>
                    </div>

                    <div className="flex items-center gap-3.5">
                      <Heart className="w-4 h-4 text-neutral-400 shrink-0" />
                      <span>{t(profile.relationshipStatus)}</span>
                    </div>

                    {profile.escortInfo && (
                      <div className="pt-2 grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs text-neutral-300 border-t border-white/10">
                        {profile.escortInfo.size && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Size')}:</span>
                            <span className="text-white font-medium">{t(profile.escortInfo.size)}</span>
                          </div>
                        )}
                        {profile.escortInfo.foreskin && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Foreskin')}:</span>
                            <span className="text-white font-medium">
                              {t(profile.escortInfo.foreskin)}
                            </span>
                          </div>
                        )}
                        {profile.escortInfo.bodyHair && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Body Hair')}:</span>
                            <span className="text-white font-medium">
                              {t(profile.escortInfo.bodyHair)}
                            </span>
                          </div>
                        )}
                        {profile.escortInfo.smoking && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Smoking')}:</span>
                            <span className="text-white font-medium">
                              {t(profile.escortInfo.smoking)}
                            </span>
                          </div>
                        )}
                        {profile.escortInfo.zodiac && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Zodiac')}:</span>
                            <span className="text-white font-medium">
                              {t(profile.escortInfo.zodiac)}
                            </span>
                          </div>
                        )}
                        {profile.escortInfo.tattoos && (
                          <div>
                            <span className="text-neutral-500 mr-1.5">{t('Tattoos')}:</span>
                            <span className="text-white font-medium">
                              {t(profile.escortInfo.tattoos)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </section>

                {/* PREFERENCES */}
                <section>
                  <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase mb-3.5">
                    {t('Preferences').toUpperCase()}
                  </h3>
                  <div className="space-y-4 text-[14px]">
                    <div className="flex items-start gap-3.5">
                      <Users className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t("I'm into")}</span>
                        <span className="text-white">
                          {(profile.escortInfo?.intoTags?.length
                            ? profile.escortInfo.intoTags
                            : profile.tribes
                          )
                            .map((tag) => t(tag))
                            .join(', ')}
                        </span>
                      </div>
                    </div>

                    {profile.lookingFor && profile.lookingFor.length > 0 && (
                      <div className="flex items-start gap-3.5">
                        <Sparkles className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="text-neutral-400 mr-1.5">{t('Looking for')}</span>
                          <span className="text-white">
                            {profile.lookingFor.map((item) => t(item)).join(', ')}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-start gap-3.5">
                      <Home className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t('Meet in')}</span>
                        <span className="text-white">{t(profile.locationCity)}</span>
                      </div>
                    </div>

                    <div className="flex items-start gap-3.5">
                      <Camera className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t('NSFW pics?')}</span>
                        <span className="text-white">
                          {t(profile.escortInfo?.safeBb || 'Yes Please')}
                        </span>
                      </div>
                    </div>

                    {profile.escortInfo?.services && profile.escortInfo.services.length > 0 && (
                      <div className="flex items-start gap-3.5">
                        <Info className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="text-neutral-400 mr-1.5">{t('Services')}</span>
                          <span className="text-white">
                            {profile.escortInfo.services.map((srv) => t(srv)).join(', ')}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* HEALTH */}
                <section>
                  <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase mb-3.5">
                    {t('Health').toUpperCase()}
                  </h3>
                  <div className="space-y-4 text-[14px]">
                    <div className="flex items-center gap-3.5">
                      <Ribbon className="w-4 h-4 text-neutral-400 shrink-0" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t('HIV status')}</span>
                        <span className="text-white">
                          {profile.health.prep ? t('Negative, on PrEP') : t('Negative')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5">
                      <Clock className="w-4 h-4 text-neutral-400 shrink-0" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t('Last tested')}</span>
                        <span className="text-white">{t(profile.health.testedDate)}</span>
                      </div>
                    </div>

                    <div className="flex items-start gap-3.5">
                      <Syringe className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-neutral-400 mr-1.5">{t('Vaccinated for')}</span>
                        <span className="text-white">
                          {profile.health.covidVaccinated
                            ? t('COVID-19, Mpox, Meningitis')
                            : t('Standard')}
                        </span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* REVIEWS */}
                <section ref={reviewsSectionRef} id="profile-reviews-section">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                      {t('Reviews').toUpperCase()} ({ratingSummary.count})
                    </h3>
                    {onAddReview && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsWritingReview((prev) => !prev);
                          setReviewError(null);
                        }}
                        className="text-xs font-bold text-[#ffce00] hover:text-amber-300 transition-colors cursor-pointer"
                      >
                        {isWritingReview ? t('Cancel') : `+ ${t('Write a Review')}`}
                      </button>
                    )}
                  </div>

                  {/* Rating Overview Card */}
                  <div className="bg-[#1c1c1e] rounded-2xl p-4 mb-3 flex items-center gap-4">
                    <div className="text-center pr-4 border-r border-white/10 shrink-0">
                      <div className="text-3xl font-bold text-white leading-none tabular-nums">
                        {ratingSummary.average.toFixed(1)}
                      </div>
                      <div className="flex items-center justify-center gap-0.5 mt-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`w-3 h-3 ${
                              n <= Math.round(ratingSummary.average)
                                ? 'fill-[#ffce00] text-[#ffce00]'
                                : 'text-neutral-600'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="text-[11px] text-neutral-400 mt-1 tabular-nums">
                        {ratingSummary.count}{' '}
                        {ratingSummary.count === 1 ? t('review') : t('reviews')}
                      </div>
                    </div>

                    <div className="flex-1 space-y-1.5">
                      {([5, 4, 3, 2, 1] as const).map((starLevel) => {
                        const countForLevel = ratingSummary.breakdown[starLevel] || 0;
                        const pct =
                          ratingSummary.count > 0
                            ? Math.round((countForLevel / ratingSummary.count) * 100)
                            : 0;
                        return (
                          <div key={starLevel} className="flex items-center gap-2 text-[11px] tabular-nums">
                            <span className="w-3 text-neutral-400 font-medium">{starLevel}</span>
                            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#ffce00] transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {reviewSuccess && (
                    <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300 font-medium">
                      {t('Thank you — your review is now live on')} {profile.name}.
                    </div>
                  )}

                  {/* Write a Review Form */}
                  {isWritingReview && onAddReview && (
                    <form
                      onSubmit={handleReviewSubmit}
                      className="bg-[#161618] border border-[#ffce00]/30 rounded-2xl p-4 mb-3 space-y-3 animate-in fade-in duration-150"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">{t('Your Rating')}</span>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setReviewRating(star)}
                              className="p-1 transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                              aria-label={`${t('Rate')} ${star}`}
                            >
                              <Star
                                className={`w-5 h-5 ${
                                  star <= reviewRating
                                    ? 'fill-[#ffce00] text-[#ffce00]'
                                    : 'text-neutral-600'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {['Verified Meet', 'Incall', 'Outcall', 'Great Vibes'].map((tagOption) => (
                          <button
                            key={tagOption}
                            type="button"
                            onClick={() => setReviewTag(tagOption)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                              reviewTag === tagOption
                                ? 'bg-[#ffce00] text-black font-bold'
                                : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                            }`}
                          >
                            {t(tagOption)}
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        value={reviewAuthor}
                        onChange={(e) => setReviewAuthor(e.target.value)}
                        maxLength={60}
                        placeholder={t('Your display name (e.g. Alex M.)')}
                        className="w-full bg-black/70 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                      />

                      <textarea
                        rows={3}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        maxLength={600}
                        placeholder={`${t('Share your experience with')} ${profile.name}...`}
                        className="w-full bg-black/70 border border-white/15 rounded-xl p-3 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] resize-none"
                      />

                      {reviewError && (
                        <p className="text-[11px] text-red-400 font-medium">{reviewError}</p>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsWritingReview(false)}
                          className="px-3.5 py-1.5 text-xs font-semibold text-neutral-400 hover:text-white cursor-pointer"
                        >
                          {t('Cancel')}
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-[#ffce00] hover:bg-[#ebd200] text-black font-bold text-xs rounded-full transition-transform active:scale-95 cursor-pointer"
                        >
                          {t('Post Review')}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Reviews List */}
                  {profileReviews.length === 0 ? (
                    <div className="bg-[#1c1c1e] rounded-2xl p-4 text-xs text-neutral-400">
                      {t('No reviews yet. Be the first to leave a review for')} {profile.name}.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {visibleReviews.map((rev) => (
                        <div key={rev.id} className="bg-[#1c1c1e] rounded-2xl p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-white/10 text-[#ffce00] text-xs font-bold flex items-center justify-center shrink-0">
                                {(rev.authorName || 'V').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 truncate">
                                  <span className="text-[13px] font-semibold text-white truncate">
                                    {rev.authorName}
                                  </span>
                                  {rev.tag && (
                                    <span className="text-[11px] text-neutral-400 shrink-0">
                                      · {t(rev.tag)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="flex items-center gap-0.5">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <Star
                                    key={n}
                                    className={`w-3 h-3 ${
                                      n <= rev.rating
                                        ? 'fill-[#ffce00] text-[#ffce00]'
                                        : 'text-neutral-600'
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="text-[11px] text-neutral-500">
                                {t(rev.dateFormatted)}
                              </span>
                            </div>
                          </div>

                          <p className="text-[13px] leading-relaxed text-neutral-200">
                            {t(rev.comment)}
                          </p>
                        </div>
                      ))}

                      {profileReviews.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setShowAllReviews((prev) => !prev)}
                          className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-neutral-300 hover:text-white transition-colors cursor-pointer"
                        >
                          {showAllReviews
                            ? t('Show fewer reviews')
                            : `${t('View all')} ${profileReviews.length} ${t('reviews')}`}
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* Social handles */}
                {profile.social && (profile.social.instagram || profile.social.spotify) && (
                  <div className="flex items-center gap-5 pt-2 border-t border-white/10 text-xs text-neutral-300">
                    {profile.social.instagram && (
                      <div className="flex items-center gap-1.5">
                        <Instagram className="w-4 h-4 text-pink-400" />
                        <span>{profile.social.instagram}</span>
                      </div>
                    )}
                    {profile.social.spotify && (
                      <div className="flex items-center gap-1.5">
                        <Music className="w-4 h-4 text-emerald-400" />
                        <span>{profile.social.spotify}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Optional Email / Phone / Telegram reply alerts card shown on all profiles */}
                <VisitorReplyAlertsCard
                  profileId={profile.id}
                  profileName={profile.name}
                />

                {/* Report & Block links */}
                <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-neutral-400">
                  <button
                    type="button"
                    onClick={() => setIsReporting(true)}
                    className="inline-flex items-center gap-1.5 py-2 hover:text-amber-400 transition-colors cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{t('Report Profile')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBlock(true)}
                    className="inline-flex items-center gap-1.5 py-2 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>{t('Block Profile')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Sticky Bottom Bar matching reference: Flame square + Star square + Message {name} yellow CTA */}
            <div className="shrink-0 bg-[#111114]/95 backdrop-blur-md border-t border-white/10 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleTap('flame')}
                className="w-11 h-11 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-white/10 flex items-center justify-center text-orange-400 hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
                title={t('Send Flame Tap')}
                aria-label={t('Send Flame Tap')}
              >
                <Flame className="w-5 h-5 fill-orange-500 text-orange-500" />
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(profile.id)}
                className={`w-11 h-11 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-white/10 flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0 ${
                  profile.isFavorite ? 'text-[#ffce00]' : 'text-neutral-300 hover:text-[#ffce00]'
                }`}
                title={profile.isFavorite ? t('Favorited') : t('Add to Favorites')}
                aria-label={t('Toggle Favorite')}
              >
                <Star
                  className={`w-5 h-5 ${profile.isFavorite ? 'fill-[#ffce00] text-[#ffce00]' : ''}`}
                />
              </button>

              <button
                type="button"
                onClick={() => onStartChat(profile)}
                className="flex-1 h-11 rounded-xl bg-[#ffce00] hover:bg-[#f0c000] text-black font-bold text-[14px] flex items-center justify-center gap-2 shadow-lg shadow-[#ffce00]/15 active:scale-[0.99] transition-all cursor-pointer min-w-0 px-4"
              >
                <MessageSquare className="w-4 h-4 fill-black text-black shrink-0" />
                <span className="truncate">
                  {t('Message')} {profile.name}
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Fullscreen Uncropped Photo Lightbox */}
      {isFullPhotoOpen && !isLockSlide && currentMedia.type === 'image' && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setIsFullPhotoOpen(false);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsFullPhotoOpen(false);
            }}
            className="absolute top-4 right-4 z-20 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close')}
          >
            <X className="w-6 h-6" />
          </button>

          {mediaItems.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const prevIdx = activePhotoIdx > 0 ? activePhotoIdx - 1 : mediaItems.length - 1;
                  setActivePhotoIdx(prevIdx);
                }}
                className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label={t('Previous photo')}
              >
                <ChevronLeft className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const nextIdx = (activePhotoIdx + 1) % mediaItems.length;
                  setActivePhotoIdx(nextIdx);
                }}
                className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label={t('Next photo')}
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div
            className="relative max-w-3xl max-h-[88dvh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={currentMedia.url}
              alt={`${profile.name} ${activePhotoIdx + 1}`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.target as HTMLImageElement).src = '/assets/images/portrait_alei_main.jpg';
              }}
              className="max-h-[82dvh] w-auto max-w-full object-contain rounded-2xl shadow-2xl"
            />
            <span className="mt-3 text-xs font-bold text-neutral-300 tabular-nums">
              {profile.name} · {activePhotoIdx + 1} / {mediaItems.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
