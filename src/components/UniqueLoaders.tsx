import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AppLanguage } from '../types/chat';

/**
 * 3-dot staggered harmonic wave echoing LoopLy's halftone dots.
 * Pure GPU transform + opacity (60fps on mobile).
 */
export const LoopLyDotsWave: React.FC<{
  size?: 'sm' | 'md';
  className?: string;
}> = ({ size = 'sm', className = '' }) => {
  const dotCls =
    size === 'md'
      ? 'w-1.5 h-1.5 rounded-full bg-current looply-dot-wave-item'
      : 'w-1 h-1 rounded-full bg-current looply-dot-wave-item';

  return (
    <span
      className={`inline-flex items-center gap-1 ${className}`}
      aria-hidden="true"
    >
      <span className={dotCls} style={{ animationDelay: '0ms' }} />
      <span className={dotCls} style={{ animationDelay: '130ms' }} />
      <span className={dotCls} style={{ animationDelay: '260ms' }} />
    </span>
  );
};

/**
 * Official LoopLy halftone dotted-"O" mark for session & handshake screens.
 */
const LoopLyEmblemSvg: React.FC<{ className?: string }> = ({ className = 'w-9 h-9' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="#ffffff"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <circle cx="32.0" cy="20.8" r="1.37" />
    <circle cx="38.58" cy="22.94" r="1.55" />
    <circle cx="42.65" cy="28.54" r="1.89" />
    <circle cx="42.65" cy="35.46" r="2.27" />
    <circle cx="38.58" cy="41.06" r="2.52" />
    <circle cx="32.0" cy="43.2" r="2.52" />
    <circle cx="25.42" cy="41.06" r="2.27" />
    <circle cx="21.35" cy="35.46" r="1.89" />
    <circle cx="21.35" cy="28.54" r="1.55" />
    <circle cx="25.42" cy="22.94" r="1.37" />
    <circle cx="36.35" cy="14.53" r="1.53" />
    <circle cx="43.97" cy="18.56" r="1.75" />
    <circle cx="48.85" cy="25.66" r="2.09" />
    <circle cx="49.86" cy="34.22" r="2.46" />
    <circle cx="46.79" cy="42.26" r="2.78" />
    <circle cx="40.32" cy="47.96" r="2.94" />
    <circle cx="31.95" cy="50.0" r="2.91" />
    <circle cx="23.59" cy="47.92" r="2.69" />
    <circle cx="17.16" cy="42.19" r="2.35" />
    <circle cx="14.13" cy="34.12" r="1.98" />
    <circle cx="15.19" cy="25.57" r="1.67" />
    <circle cx="20.1" cy="18.49" r="1.49" />
    <circle cx="27.74" cy="14.51" r="1.45" />
    <circle cx="36.92" cy="7.28" r="1.22" />
    <circle cx="46.0" cy="11.05" r="1.39" />
    <circle cx="52.95" cy="18.0" r="1.65" />
    <circle cx="56.72" cy="27.08" r="1.97" />
    <circle cx="56.72" cy="36.92" r="2.29" />
    <circle cx="52.95" cy="46.0" r="2.55" />
    <circle cx="46.0" cy="52.95" r="2.72" />
    <circle cx="36.92" cy="56.72" r="2.74" />
    <circle cx="27.08" cy="56.72" r="2.63" />
    <circle cx="18.0" cy="52.95" r="2.4" />
    <circle cx="11.05" cy="46.0" r="2.1" />
    <circle cx="7.28" cy="36.92" r="1.77" />
    <circle cx="7.28" cy="27.08" r="1.48" />
    <circle cx="11.05" cy="18.0" r="1.27" />
    <circle cx="18.0" cy="11.05" r="1.17" />
    <circle cx="27.08" cy="7.28" r="1.15" />
  </svg>
);

const SESSION_MESSAGES: Record<'en' | 'bn', string[]> = {
  en: [
    'Opening encrypted workspace...',
    'Restoring live message stream...',
    'Preparing your chats...',
  ],
  bn: [
    'এনক্রিপ্টেড চ্যাট চালু হচ্ছে...',
    'মেসেজ সিঙ্ক হচ্ছে...',
    'আপনার চ্যাট প্রস্তুত হচ্ছে...',
  ],
};

/**
 * Full-screen Session Handshake Loader.
 * Features ONLY the official LoopLy emblem with dual signal echo rings,
 * rotating micro-status prose, and a smooth sweeping shimmer bar.
 */
export const LoopLySessionLoader: React.FC<{ lang?: AppLanguage }> = ({ lang = 'en' }) => {
  const bucket = lang === 'bn' ? 'bn' : 'en';
  const lines = SESSION_MESSAGES[bucket];
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % lines.length);
    }, 1150);
    return () => window.clearInterval(id);
  }, [lines.length]);

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none">
      <div className="flex flex-col items-center gap-5 max-w-xs text-center">
        <div className="relative flex items-center justify-center w-24 h-24">
          <motion.span
            className="absolute inset-1 rounded-[26px] border border-[var(--looply-accent)]/35"
            animate={{ scale: [0.92, 1.38], opacity: [0.55, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeOut' }}
          />
          <motion.span
            className="absolute inset-1 rounded-[26px] border border-[var(--looply-accent)]/25"
            animate={{ scale: [0.92, 1.38], opacity: [0.45, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeOut', delay: 0.6 }}
          />
          <motion.div
            animate={{ scale: [1, 1.04, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            className="relative z-10 w-15 h-15 rounded-[19px] bg-[#0f141e] dark:bg-[#141924] border border-slate-800/80 dark:border-white/15 shadow-xl shadow-slate-900/20 dark:shadow-black/60 flex items-center justify-center"
          >
            <LoopLyEmblemSvg className="w-10 h-10" />
          </motion.div>
        </div>

        <div className="space-y-2 w-full">
          <div className="w-36 h-1.5 mx-auto rounded-full bg-slate-200/80 dark:bg-[#141924] overflow-hidden">
            <motion.div
              className="h-full w-1/2 rounded-full bg-[var(--looply-accent)]"
              animate={{ x: ['-100%', '220%'] }}
              transition={{ duration: 1.15, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>
          <motion.p
            key={stepIdx}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            {lines[stepIdx]}
          </motion.p>
        </div>
      </div>
    </div>
  );
};

/**
 * Unique People Discovery Radar + Shimmer Contact Skeletons.
 */
export const RadarSearchLoader: React.FC<{ label: string; compact?: boolean }> = ({
  label,
  compact = false,
}) => (
  <div className="py-3 px-1.5 space-y-2.5">
    <div className="flex items-center justify-center gap-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span className="relative flex items-center justify-center w-6 h-6">
        <motion.span
          className="absolute inset-0 rounded-full border border-[var(--looply-accent)]/45"
          animate={{ scale: [0.55, 1.25], opacity: [0.85, 0] }}
          transition={{ duration: 1.25, repeat: Infinity, ease: 'easeOut' }}
        />
        <span className="w-2 h-2 rounded-full bg-[var(--looply-accent)]" />
      </span>
      <span>{label}</span>
      <LoopLyDotsWave size="sm" className="text-[var(--looply-accent-text)]" />
    </div>

    {!compact && (
      <div className="space-y-2">
        {[0, 1].map((row) => (
          <div
            key={row}
            className="px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-[#141924] border border-slate-200/70 dark:border-white/[0.06] flex items-center gap-2.5 overflow-hidden"
          >
            <motion.div
              animate={{ opacity: [0.45, 0.85, 0.45] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: row * 0.16 }}
              className="w-9 h-9 rounded-full bg-slate-200 dark:bg-[#1f2636] shrink-0"
            />
            <div className="flex-1 space-y-1.5 min-w-0">
              <motion.div
                animate={{ opacity: [0.45, 0.85, 0.45] }}
                transition={{ duration: 1.1, repeat: Infinity, delay: row * 0.16 + 0.08 }}
                className="h-3 w-28 rounded-md bg-slate-200 dark:bg-[#1f2636]"
              />
              <motion.div
                animate={{ opacity: [0.35, 0.7, 0.35] }}
                transition={{ duration: 1.1, repeat: Infinity, delay: row * 0.16 + 0.14 }}
                className="h-2.5 w-40 rounded-md bg-slate-200/80 dark:bg-[#1a2130]"
              />
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);

/**
 * Animated signal equalizer + shimmer upload bar for chat attachments.
 */
export const MediaUploadWaveBar: React.FC<{
  label: string;
  progress?: number | null;
}> = ({ label, progress }) => (
  <div className="flex-1 flex items-center gap-3 min-w-0">
    <div className="w-8 h-8 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex items-end justify-center gap-0.5 p-2 shrink-0">
      {[0, 1, 2, 3].map((bar) => (
        <motion.span
          key={bar}
          className="w-0.5 rounded-full bg-[var(--looply-accent)]"
          style={{ height: '100%', transformOrigin: 'bottom' }}
          animate={{ scaleY: [0.3, 1, 0.45, 0.85, 0.3] }}
          transition={{
            duration: 0.9,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: bar * 0.12,
          }}
        />
      ))}
    </div>
    <div className="flex-1 space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
        <span className="truncate flex items-center gap-1.5">
          <span>{label}</span>
          {typeof progress !== 'number' && (
            <LoopLyDotsWave size="sm" className="text-[var(--looply-accent-text)]" />
          )}
        </span>
        {typeof progress === 'number' && (
          <span className="font-mono-tabular text-[var(--looply-accent-text)] font-semibold shrink-0">
            {progress}%
          </span>
        )}
      </div>
      <div className="h-1.5 rounded-full bg-slate-200/90 dark:bg-[#141924] overflow-hidden relative">
        {typeof progress === 'number' ? (
          <div
            className="h-full rounded-full bg-[var(--looply-accent)] transition-all duration-200 relative overflow-hidden"
            style={{ width: `${Math.max(6, progress)}%` }}
          >
            <motion.span
              className="absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent"
              animate={{ x: ['-100%', '150%'] }}
              transition={{ duration: 1.0, repeat: Infinity, ease: 'linear' }}
            />
          </div>
        ) : (
          <motion.div
            className="h-full w-2/5 rounded-full bg-[var(--looply-accent)]"
            animate={{ x: ['-100%', '260%'] }}
            transition={{ duration: 1.0, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}
      </div>
    </div>
  </div>
);
