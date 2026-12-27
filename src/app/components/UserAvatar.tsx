'use client';

import { useState } from 'react';
import SmartImage from '@/app/components/SmartImage';

const sizes = {
  xxs: 'h-[18px] w-[18px] text-[8px]',
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
  xl: 'h-20 w-20 text-2xl',
  profile: 'h-32 w-32 text-5xl sm:h-36 sm:w-36 sm:text-6xl',
  cover: 'h-full w-full text-8xl',
};

const SQUIRCLE_RADIUS: Record<keyof typeof sizes, string> = {
  xxs: 'rounded-[5px]',
  xs: 'rounded-[7px]',
  sm: 'rounded-[10px]',
  md: 'rounded-[12px]',
  lg: 'rounded-[16px]',
  xl: 'rounded-[18px]',
  profile: 'rounded-[24px]',
  cover: 'rounded-none',
};

const PIXEL_SIZES: Record<keyof typeof sizes, number> = {
  xxs: 18,
  xs: 24,
  sm: 32,
  md: 40,
  lg: 64,
  xl: 80,
  profile: 144,
  cover: 640,
};

export default function UserAvatar({
  username,
  src,
  gender,
  size = 'md',
  shape = 'circle',
  thinRing,
  className = '',
}: {
  username: string;
  src?: string | null;
  gender?: string | null;
  size?: keyof typeof sizes;
  shape?: 'circle' | 'squircle';
  thinRing?: boolean;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = Boolean(src && failedSrc === src);
  const ringClass =
    gender === 'male' ? 'avatar-ring-male' : gender === 'female' ? 'avatar-ring-female' : 'avatar-ring-neutral';
  const useThin = thinRing ?? size === 'xxs';
  const px = PIXEL_SIZES[size];
  const radiusClass = shape === 'squircle' ? SQUIRCLE_RADIUS[size] : 'rounded-full';
  return (
    <span
      className={
        `relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden ${radiusClass} bg-[var(--surface-secondary)] font-semibold uppercase text-[var(--text-primary)] ` +
        ringClass +
        (useThin ? ' avatar-ring-thin ' : ' ') +
        sizes[size] +
        ' ' +
        className
      }
    >
      {src && !failed ? (
        <SmartImage
          src={src}
          alt={username + ' profile'}
          width={px}
          height={px}
          sizes={size === 'cover' ? '100vw' : `${px}px`}
          quality={65}
          loading="eager"
          onError={() => setFailedSrc(src ?? null)}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : gender === 'female' ? (
        <svg viewBox="0 0 36 36" aria-hidden="true" className="h-[72%] w-[72%] text-pink-400">
          <path
            d="M18 5.5c-4.2 0-7.2 3.1-7.2 7.2 0 1.4.4 2.8 1 4-.8 1.5-1.4 3.1-1.5 4.4 1.2-.5 2.4-.8 3.6-.8a7.4 7.4 0 0 0 8.2 0c1.2 0 2.4.3 3.6.8-.1-1.3-.7-2.9-1.5-4.4.6-1.2 1-2.6 1-4 0-4.1-3-7.2-7.2-7.2z"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <circle cx="18" cy="13.2" r="4.8" fill="currentColor" />
          <path d="M8.5 30.5c.8-4.7 4.7-7.8 9.5-7.8s8.7 3.1 9.5 7.8" fill="currentColor" fillOpacity="0.88" />
        </svg>
      ) : gender === 'male' ? (
        <svg viewBox="0 0 36 36" aria-hidden="true" className="h-[72%] w-[72%] text-sky-400">
          <circle cx="18" cy="13" r="5.2" fill="currentColor" />
          <path d="M8.2 30.5c.9-4.9 4.8-8 9.8-8s8.9 3.1 9.8 8" fill="currentColor" fillOpacity="0.88" />
        </svg>
      ) : (
        <svg viewBox="0 0 36 36" aria-hidden="true" className="h-[72%] w-[72%] text-[var(--accent-text)]">
          <circle cx="18" cy="13" r="5" fill="currentColor" />
          <path d="M8.5 30.5c.9-4.7 4.7-7.8 9.5-7.8s8.6 3.1 9.5 7.8" fill="currentColor" fillOpacity="0.85" />
        </svg>
      )}
    </span>
  );
}
