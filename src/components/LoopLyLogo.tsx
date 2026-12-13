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
}

// 3 concentric staggered halftone rings forming the LoopLy dotted "O" emblem
const RING_0_DOTS: HalftoneDot[] = [
  { cx: 32.0, cy: 20.8, r: 1.37 },
  { cx: 38.58, cy: 22.94, r: 1.55 },
  { cx: 42.65, cy: 28.54, r: 1.89 },
  { cx: 42.65, cy: 35.46, r: 2.27 },
  { cx: 38.58, cy: 41.06, r: 2.52 },
  { cx: 32.0, cy: 43.2, r: 2.52 },
  { cx: 25.42, cy: 41.06, r: 2.27 },
  { cx: 21.35, cy: 35.46, r: 1.89 },
  { cx: 21.35, cy: 28.54, r: 1.55 },
  { cx: 25.42, cy: 22.94, r: 1.37 },
];

const RING_1_DOTS: HalftoneDot[] = [
  { cx: 36.35, cy: 14.53, r: 1.53 },
  { cx: 43.97, cy: 18.56, r: 1.75 },
  { cx: 48.85, cy: 25.66, r: 2.09 },
  { cx: 49.86, cy: 34.22, r: 2.46 },
  { cx: 46.79, cy: 42.26, r: 2.78 },
  { cx: 40.32, cy: 47.96, r: 2.94 },
  { cx: 31.95, cy: 50.0, r: 2.91 },
  { cx: 23.59, cy: 47.92, r: 2.69 },
  { cx: 17.16, cy: 42.19, r: 2.35 },
  { cx: 14.13, cy: 34.12, r: 1.98 },
  { cx: 15.19, cy: 25.57, r: 1.67 },
  { cx: 20.1, cy: 18.49, r: 1.49 },
  { cx: 27.74, cy: 14.51, r: 1.45 },
];

const RING_2_DOTS: HalftoneDot[] = [
  { cx: 36.92, cy: 7.28, r: 1.22 },
  { cx: 46.0, cy: 11.05, r: 1.39 },
  { cx: 52.95, cy: 18.0, r: 1.65 },
  { cx: 56.72, cy: 27.08, r: 1.97 },
  { cx: 56.72, cy: 36.92, r: 2.29 },
  { cx: 52.95, cy: 46.0, r: 2.55 },
  { cx: 46.0, cy: 52.95, r: 2.72 },
  { cx: 36.92, cy: 56.72, r: 2.74 },
  { cx: 27.08, cy: 56.72, r: 2.63 },
  { cx: 18.0, cy: 52.95, r: 2.4 },
  { cx: 11.05, cy: 46.0, r: 2.1 },
  { cx: 7.28, cy: 36.92, r: 1.77 },
  { cx: 7.28, cy: 27.08, r: 1.48 },
  { cx: 11.05, cy: 18.0, r: 1.27 },
  { cx: 18.0, cy: 11.05, r: 1.17 },
  { cx: 27.08, cy: 7.28, r: 1.15 },
];

/**
 * Concentric halftone dotted "O" emblem shared across App Icon, wordmark "o", and splash.
 * Uses 3 GPU-composited ring <g> elements instead of 39 per-circle JS tweens for 60fps mobile launch.
 */
const DotLoopMark: React.FC<{
  animated?: boolean;
  tone?: 'icon' | 'wordmark';
  className?: string;
}> = React.memo(({ animated = false, tone = 'icon', className = 'w-6 h-6' }) => {
  const shouldReduceMotion = useReducedMotion();
  const runBloom = animated && !shouldReduceMotion;
  const fill = tone === 'wordmark' ? 'currentColor' : '#ffffff';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <g className={runBloom ? 'looply-ring-0' : undefined}>
        {RING_0_DOTS.map((dot, idx) => (
          <circle key={idx} cx={dot.cx} cy={dot.cy} r={dot.r} fill={fill} />
        ))}
      </g>
      <g className={runBloom ? 'looply-ring-1' : undefined}>
        {RING_1_DOTS.map((dot, idx) => (
          <circle key={idx} cx={dot.cx} cy={dot.cy} r={dot.r} fill={fill} />
        ))}
      </g>
      <g className={runBloom ? 'looply-ring-2' : undefined}>
        {RING_2_DOTS.map((dot, idx) => (
          <circle key={idx} cx={dot.cx} cy={dot.cy} r={dot.r} fill={fill} />
        ))}
      </g>
    </svg>
  );
});

DotLoopMark.displayName = 'DotLoopMark';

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
        exit={{ opacity: 0, scale: 1.01 }}
        transition={{ duration: 0.18, ease: EASE_FLUID }}
        onClick={onDismiss}
        role="presentation"
        className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none will-change-[opacity,transform]"
      >
        <LoopLyLogo variant="splash" />
      </motion.div>
    )}
  </AnimatePresence>
);

export const LoopLyLogo: React.FC<Props> = React.memo(({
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
          {/* App Icon Emblem with multi-layered shadow & crisp inner backdrop highlight */}
          <div
            className={`relative z-20 ${
              isSplash ? 'w-16 h-16' : 'w-14 h-14'
            } flex items-center justify-center shrink-0 ${
              shouldReduceMotion ? '' : 'looply-emblem-enter'
            }`}
          >
            <div
              className={`relative ${
                isSplash ? 'w-15 h-15 rounded-[19px]' : 'w-13 h-13 rounded-2xl'
              } bg-[#0f141e] dark:bg-[#141924] border border-slate-700/80 dark:border-white/15 ring-1 ring-inset ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_10px_rgba(15,23,42,0.22),0_14px_28px_-8px_rgba(15,23,42,0.34)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_14px_rgba(0,0,0,0.45),0_18px_36px_-10px_rgba(0,0,0,0.72)] flex items-center justify-center overflow-hidden`}
            >
              {isSplash && !shouldReduceMotion && (
                <span
                  aria-hidden="true"
                  className="looply-sheen-sweep absolute inset-y-0 w-7 bg-gradient-to-r from-transparent via-white/20 to-transparent pointer-events-none"
                />
              )}
              <DotLoopMark
                animated={!shouldReduceMotion}
                tone="icon"
                className={isSplash ? 'w-10 h-10' : 'w-9 h-9'}
              />
            </div>
          </div>

          {/* Wordmark emerges smoothly from behind the z-20 emblem using GPU transform + opacity only */}
          <div className="relative z-10 overflow-hidden flex items-center -ml-3 pl-1">
            <div className="pl-5 pr-1 flex flex-col whitespace-nowrap">
              <span
                className={`font-display font-bold tracking-tight leading-none inline-flex items-baseline ${
                  isSplash ? 'text-[32px] sm:text-[36px]' : 'text-[26px] sm:text-[28px]'
                } ${shouldReduceMotion ? '' : 'looply-wordmark-enter'}`}
              >
                <span className="text-slate-900 dark:text-slate-100 inline-flex items-center">
                  <span>L</span>
                  <DotLoopMark
                    animated={false}
                    tone="wordmark"
                    className="inline-block w-[0.74em] h-[0.74em] mx-[0.025em] translate-y-[0.04em] shrink-0"
                  />
                  <span>op</span>
                </span>
                <span className="text-[var(--looply-accent-text)]">Ly</span>
              </span>
              <span
                className={`${
                  isSplash ? 'text-xs mt-1.5' : 'text-[11px] mt-1'
                } font-medium text-slate-500 dark:text-slate-400 tracking-wide ${
                  shouldReduceMotion ? '' : 'looply-subline-enter'
                }`}
              >
                Instant · Direct · Secure
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span
        className={`w-8 h-8 rounded-xl ${
          iconBgClassName ||
          'bg-[#0f141e] dark:bg-[#141924] border border-slate-700/80 dark:border-white/15 ring-1 ring-inset ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_2px_6px_rgba(15,23,42,0.16)]'
        } flex items-center justify-center shrink-0 transition-transform duration-150 active:scale-95`}
      >
        <DotLoopMark tone="icon" className="w-5.5 h-5.5" />
      </span>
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
});

LoopLyLogo.displayName = 'LoopLyLogo';
