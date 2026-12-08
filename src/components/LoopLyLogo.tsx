import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface Props {
  variant?: 'hero' | 'compact' | 'splash';
  className?: string;
  wordmarkDotClassName?: string;
  iconBgClassName?: string;
}

const EASE_FLUID = [0.22, 1, 0.36, 1] as const;

interface HalftoneDot {
  cx: number;
  cy: number;
  r: number;
  ring: number;
}

// 3 concentric staggered halftone rings forming the LoopLy dotted "O" emblem
const HALFTONE_DOTS: HalftoneDot[] = [
  // Inner ring (10 dots)
  { cx: 32.0, cy: 20.8, r: 1.37, ring: 0 },
  { cx: 38.58, cy: 22.94, r: 1.55, ring: 0 },
  { cx: 42.65, cy: 28.54, r: 1.89, ring: 0 },
  { cx: 42.65, cy: 35.46, r: 2.27, ring: 0 },
  { cx: 38.58, cy: 41.06, r: 2.52, ring: 0 },
  { cx: 32.0, cy: 43.2, r: 2.52, ring: 0 },
  { cx: 25.42, cy: 41.06, r: 2.27, ring: 0 },
  { cx: 21.35, cy: 35.46, r: 1.89, ring: 0 },
  { cx: 21.35, cy: 28.54, r: 1.55, ring: 0 },
  { cx: 25.42, cy: 22.94, r: 1.37, ring: 0 },
  // Middle ring (13 dots)
  { cx: 36.35, cy: 14.53, r: 1.53, ring: 1 },
  { cx: 43.97, cy: 18.56, r: 1.75, ring: 1 },
  { cx: 48.85, cy: 25.66, r: 2.09, ring: 1 },
  { cx: 49.86, cy: 34.22, r: 2.46, ring: 1 },
  { cx: 46.79, cy: 42.26, r: 2.78, ring: 1 },
  { cx: 40.32, cy: 47.96, r: 2.94, ring: 1 },
  { cx: 31.95, cy: 50.0, r: 2.91, ring: 1 },
  { cx: 23.59, cy: 47.92, r: 2.69, ring: 1 },
  { cx: 17.16, cy: 42.19, r: 2.35, ring: 1 },
  { cx: 14.13, cy: 34.12, r: 1.98, ring: 1 },
  { cx: 15.19, cy: 25.57, r: 1.67, ring: 1 },
  { cx: 20.1, cy: 18.49, r: 1.49, ring: 1 },
  { cx: 27.74, cy: 14.51, r: 1.45, ring: 1 },
  // Outer ring (16 dots)
  { cx: 36.92, cy: 7.28, r: 1.22, ring: 2 },
  { cx: 46.0, cy: 11.05, r: 1.39, ring: 2 },
  { cx: 52.95, cy: 18.0, r: 1.65, ring: 2 },
  { cx: 56.72, cy: 27.08, r: 1.97, ring: 2 },
  { cx: 56.72, cy: 36.92, r: 2.29, ring: 2 },
  { cx: 52.95, cy: 46.0, r: 2.55, ring: 2 },
  { cx: 46.0, cy: 52.95, r: 2.72, ring: 2 },
  { cx: 36.92, cy: 56.72, r: 2.74, ring: 2 },
  { cx: 27.08, cy: 56.72, r: 2.63, ring: 2 },
  { cx: 18.0, cy: 52.95, r: 2.4, ring: 2 },
  { cx: 11.05, cy: 46.0, r: 2.1, ring: 2 },
  { cx: 7.28, cy: 36.92, r: 1.77, ring: 2 },
  { cx: 7.28, cy: 27.08, r: 1.48, ring: 2 },
  { cx: 11.05, cy: 18.0, r: 1.27, ring: 2 },
  { cx: 18.0, cy: 11.05, r: 1.17, ring: 2 },
  { cx: 27.08, cy: 7.28, r: 1.15, ring: 2 },
];

/**
 * Concentric halftone dotted "O" emblem shared across App Icon, wordmark "o", and splash.
 */
const DotLoopMark: React.FC<{
  animated?: boolean;
  delayBase?: number;
  tone?: 'icon' | 'wordmark';
  className?: string;
}> = ({ animated = false, delayBase = 0.04, tone = 'icon', className = 'w-6 h-6' }) => {
  const shouldReduceMotion = useReducedMotion();
  const runBloom = animated && !shouldReduceMotion;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {HALFTONE_DOTS.map((dot, idx) =>
        runBloom ? (
          <motion.circle
            key={idx}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={tone === 'wordmark' ? 'currentColor' : '#ffffff'}
            initial={{ scale: 0.2, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{
              duration: 0.34,
              delay: delayBase + dot.ring * 0.055 + (idx % 6) * 0.012,
              ease: EASE_FLUID,
            }}
            style={{ transformOrigin: `${dot.cx}px ${dot.cy}px` }}
          />
        ) : (
          <circle
            key={idx}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={tone === 'wordmark' ? 'currentColor' : '#ffffff'}
          />
        )
      )}
    </svg>
  );
};

export const LaunchSplash: React.FC<{ visible: boolean; onDismiss?: () => void }> = ({
  visible,
  onDismiss,
}) => (
  <AnimatePresence>
    {visible && (
      <motion.div
        key="looply-launch-splash"
        initial={{ opacity: 1 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, scale: 1.015 }}
        transition={{ duration: 0.28, ease: EASE_FLUID }}
        onClick={onDismiss}
        role="presentation"
        className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none"
      >
        <LoopLyLogo variant="splash" />
      </motion.div>
    )}
  </AnimatePresence>
);

export const LoopLyLogo: React.FC<Props> = ({
  variant = 'compact',
  className = '',
  wordmarkDotClassName,
  iconBgClassName,
}) => {
  const shouldReduceMotion = useReducedMotion();

  if (variant === 'hero' || variant === 'splash') {
    const isSplash = variant === 'splash';
    return (
      <div className={`relative inline-flex items-center justify-center select-none ${className}`}>
        <div className="relative flex items-center">
          {/* Phase 1: Dotted-O App Icon lands cleanly on top (z-20) */}
          <motion.div
            initial={shouldReduceMotion ? false : { scale: 0.68, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.38, ease: EASE_FLUID }}
            className={`relative z-20 ${
              isSplash ? 'w-16 h-16' : 'w-14 h-14'
            } flex items-center justify-center shrink-0`}
          >
            {/* Subtle crisp halo */}
            <motion.div
              initial={shouldReduceMotion ? false : { scale: 0.85, opacity: 0 }}
              animate={{ scale: [0.92, 1.14, 1], opacity: [0, 0.24, 0.14] }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
              className="absolute inset-0 rounded-2xl bg-[var(--looply-accent-soft)] blur-[2px]"
            />

            <motion.div
              initial={shouldReduceMotion ? false : { rotate: -14, scale: 0.86 }}
              animate={{ rotate: 0, scale: 1 }}
              whileHover={isSplash ? undefined : { rotate: -6, scale: 1.05 }}
              transition={{ duration: 0.44, ease: EASE_FLUID }}
              className={`relative ${
                isSplash ? 'w-15 h-15 rounded-[19px]' : 'w-13 h-13 rounded-2xl'
              } bg-[#0f141e] dark:bg-[#141924] border border-slate-800/80 dark:border-white/15 shadow-xl shadow-slate-900/20 dark:shadow-black/60 flex items-center justify-center overflow-hidden`}
            >
              <DotLoopMark
                animated
                tone="icon"
                className={isSplash ? 'w-10 h-10' : 'w-9 h-9'}
              />
            </motion.div>
          </motion.div>

          {/* Phase 2: "LoopLy" wordmark slides smoothly out FROM BEHIND the z-20 App Icon */}
          <motion.div
            initial={shouldReduceMotion ? false : { maxWidth: 0, opacity: 0 }}
            animate={{ maxWidth: 280, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.28, ease: EASE_FLUID }}
            className="relative z-10 overflow-hidden flex items-center -ml-2.5"
          >
            <div className="pl-5 pr-1 flex flex-col whitespace-nowrap">
              <motion.span
                initial={shouldReduceMotion ? false : { x: -120, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.52, delay: 0.3, ease: EASE_FLUID }}
                className={`font-display font-bold tracking-tight leading-none inline-flex items-baseline ${
                  isSplash ? 'text-[32px] sm:text-[36px]' : 'text-[26px] sm:text-[28px]'
                }`}
              >
                <span className="text-slate-900 dark:text-slate-100 inline-flex items-center">
                  <span>L</span>
                  <DotLoopMark
                    animated
                    delayBase={0.42}
                    tone="wordmark"
                    className="inline-block w-[0.74em] h-[0.74em] mx-[0.025em] translate-y-[0.04em] shrink-0"
                  />
                  <span>op</span>
                </span>
                <span className="text-[var(--looply-accent-text)]">Ly</span>
              </motion.span>
              <motion.span
                initial={shouldReduceMotion ? false : { x: -64, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.38, delay: 0.48, ease: EASE_FLUID }}
                className={`${
                  isSplash ? 'text-xs mt-1.5' : 'text-[11px] mt-1'
                } font-medium text-slate-500 dark:text-slate-400 tracking-wide`}
              >
                Instant · Direct · Secure
              </motion.span>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <motion.span
        whileHover={{ scale: 1.06, rotate: -6 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className={`w-8 h-8 rounded-xl ${
          iconBgClassName ||
          'bg-[#0f141e] dark:bg-[#141924] border border-slate-800/80 dark:border-white/15 shadow-sm'
        } flex items-center justify-center shrink-0`}
      >
        <DotLoopMark tone="icon" className="w-5.5 h-5.5" />
      </motion.span>
      <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap inline-flex items-baseline">
        <span className="text-slate-900 dark:text-slate-100 inline-flex items-center">
          <span>L</span>
          <DotLoopMark
            tone="wordmark"
            className={
              wordmarkDotClassName ||
              'inline-block w-[0.74em] h-[0.74em] mx-[0.02em] translate-y-[0.04em] shrink-0'
            }
          />
          <span>op</span>
        </span>
        <span className="text-[var(--looply-accent-text)]">Ly</span>
      </span>
    </span>
  );
};
