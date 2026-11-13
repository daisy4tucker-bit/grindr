import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface IdVerifiedBadgeProps {
  variant?: 'overlay' | 'inline' | 'icon';
  className?: string;
}

export const IdVerifiedBadge: React.FC<IdVerifiedBadgeProps> = ({
  variant = 'inline',
  className = '',
}) => {
  if (variant === 'icon') {
    return (
      <span
        title="ID Verified"
        aria-label="ID Verified"
        className={`inline-flex items-center justify-center shrink-0 text-emerald-400 ${className}`}
      >
        <BadgeCheck className="w-3.5 h-3.5 fill-emerald-500/20 text-emerald-400" />
      </span>
    );
  }

  if (variant === 'overlay') {
    return (
      <span
        title="ID Verified Profile"
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-md border border-emerald-400/50 text-emerald-300 text-[9px] font-extrabold tracking-tight shadow-md pointer-events-none select-none ${className}`}
      >
        <BadgeCheck className="w-3 h-3 text-emerald-400 fill-emerald-500/25 shrink-0" />
        <span>ID Verified</span>
      </span>
    );
  }

  return (
    <span
      title="ID Verified Profile"
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[9px] font-black tracking-tight shrink-0 select-none ${className}`}
    >
      <BadgeCheck className="w-3 h-3 text-emerald-400 fill-emerald-500/20 shrink-0" />
      <span>ID Verified</span>
    </span>
  );
};
