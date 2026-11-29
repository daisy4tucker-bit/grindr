import React from 'react';
import { BadgeCheck, Crown, Sparkles } from 'lucide-react';
import { useTranslation } from '../utils/i18n';

interface IdVerifiedBadgeProps {
  variant?: 'overlay' | 'inline' | 'icon';
  className?: string;
}

export const IdVerifiedBadge: React.FC<IdVerifiedBadgeProps> = ({
  variant = 'inline',
  className = '',
}) => {
  const { t } = useTranslation();
  const label = t('Photo Verified');

  if (variant === 'icon') {
    return (
      <span
        title={label}
        aria-label={label}
        className={`inline-flex items-center justify-center shrink-0 text-emerald-400 ${className}`}
      >
        <BadgeCheck className="w-3.5 h-3.5 fill-emerald-500/20 text-emerald-400" />
      </span>
    );
  }

  if (variant === 'overlay') {
    return (
      <span
        title={label}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-md border border-emerald-400/50 text-emerald-300 text-[9px] font-extrabold tracking-tight shadow-md pointer-events-none select-none ${className}`}
      >
        <BadgeCheck className="w-3 h-3 text-emerald-400 fill-emerald-500/25 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      title={label}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] font-black tracking-tight shrink-0 select-none ${className}`}
    >
      <BadgeCheck className="w-3 h-3 text-emerald-400 fill-emerald-500/20 shrink-0" />
      <span>{label}</span>
    </span>
  );
};

interface TierBadgeProps {
  type: 'vip' | 'featured';
  compact?: boolean;
  className?: string;
}

export const ProfileTierBadge: React.FC<TierBadgeProps> = ({
  type,
  compact = false,
  className = '',
}) => {
  const { t } = useTranslation();

  if (type === 'vip') {
    const label = t('VIP');
    return (
      <span
        title={`${label} Member`}
        className={`inline-flex items-center gap-0.5 ${
          compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
        } rounded-md bg-gradient-to-r from-[#ffce00] to-amber-500 text-black font-black tracking-wider uppercase shadow-md pointer-events-none select-none shrink-0 ${className}`}
      >
        <Crown className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} fill-black/20 shrink-0`} />
        <span>{label}</span>
      </span>
    );
  }

  const label = t('Featured');
  return (
    <span
      title={label}
      className={`inline-flex items-center gap-0.5 ${
        compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
      } rounded-md bg-purple-600/90 backdrop-blur-md border border-purple-300/40 text-white font-extrabold tracking-tight shadow-md pointer-events-none select-none shrink-0 ${className}`}
    >
      <Sparkles className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} text-amber-300 shrink-0`} />
      <span>{label}</span>
    </span>
  );
};
