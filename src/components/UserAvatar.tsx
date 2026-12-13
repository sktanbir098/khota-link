import React, { useEffect, useState } from 'react';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<
  AvatarSize,
  { container: string; text: string; ringPad: string }
> = {
  xs: {
    container: 'w-8 h-8',
    text: 'text-xs',
    ringPad: 'p-[1.5px]',
  },
  sm: {
    container: 'w-9 h-9',
    text: 'text-sm',
    ringPad: 'p-[2px]',
  },
  md: {
    container: 'w-10 h-10',
    text: 'text-sm',
    ringPad: 'p-[2px]',
  },
  lg: {
    container: 'w-11 h-11',
    text: 'text-sm',
    ringPad: 'p-[2px]',
  },
  xl: {
    container: 'w-20 h-20',
    text: 'text-2xl',
    ringPad: 'p-[3px]',
  },
};

interface Props {
  name: string;
  photoUrl?: string | null;
  size?: AvatarSize;
  isOnline?: boolean;
  hasStatus?: boolean;
  hasUnread?: boolean;
  presenceTitle?: string;
  className?: string;
  ringColorClass?: string;
}

const UserAvatarInner: React.FC<Props> = ({
  name,
  photoUrl,
  size = 'md',
  isOnline,
  hasStatus = false,
  presenceTitle,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  const sz = SIZE_MAP[size];
  const initial = (name || 'U').trim().slice(0, 1).toUpperCase();
  const showImage = Boolean(photoUrl && !imgError);
  const onlineActive = isOnline === true;
  const hasRing = hasStatus || onlineActive;

  const outerRingClass = hasStatus
    ? `ring-[2.5px] ring-lime-500 dark:ring-lime-400 ${sz.ringPad}`
    : onlineActive
    ? `ring-[2.5px] ring-emerald-500 dark:ring-emerald-400 ${sz.ringPad}`
    : '';

  const innerSurfaceClass =
    !hasStatus && onlineActive
      ? 'bg-emerald-500/12 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300'
      : hasRing
      ? 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)]'
      : 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] border border-slate-200/80 dark:border-white/[0.1]';

  return (
    <div
      title={presenceTitle}
      aria-label={presenceTitle}
      className={`relative ${sz.container} shrink-0 rounded-full ${outerRingClass} ${className}`}
    >
      <div
        className={`relative w-full h-full rounded-full overflow-hidden flex items-center justify-center font-bold ${sz.text} ${innerSurfaceClass}`}
      >
        {showImage ? (
          <img
            src={photoUrl!}
            alt={name}
            referrerPolicy="no-referrer"
            decoding="async"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initial}</span>
        )}
      </div>
    </div>
  );
};

export const UserAvatar = React.memo(UserAvatarInner);
