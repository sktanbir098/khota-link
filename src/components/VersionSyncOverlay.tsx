import React from 'react';
import { motion } from 'motion/react';
import { Check, RefreshCw } from 'lucide-react';
import { t } from '../lib/i18n';
import { VersionSyncProgress } from '../lib/versionSync';
import { AppLanguage } from '../types/chat';
import { LoopLyLogo } from './LoopLyLogo';
import { LoopLyDotsWave } from './UniqueLoaders';

interface Props {
  open: boolean;
  lang: AppLanguage;
  progress: VersionSyncProgress;
  onRetry: () => void;
  onForceRefresh: () => void;
  onClose: () => void;
}

export const VersionSyncOverlay: React.FC<Props> = ({
  open,
  lang,
  progress,
  onRetry,
  onForceRefresh,
  onClose,
}) => {
  if (!open) return null;

  const isBusy =
    progress.phase === 'checking' ||
    progress.phase === 'downloading' ||
    progress.phase === 'applying';

  const stageIndex =
    progress.phase === 'checking'
      ? 0
      : progress.phase === 'downloading'
      ? 1
      : progress.phase === 'applying'
      ? 2
      : progress.phase === 'uptodate'
      ? 3
      : -1;

  const stages =
    lang === 'bn'
      ? ['যাচাই', 'ডাউনলোড', 'আপডেট']
      : ['Verify', 'Download', 'Activate'];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none"
    >
      <motion.div
        initial={{ opacity: 0, y: 22, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28, mass: 0.85 }}
        className="w-full max-w-sm rounded-3xl glass-panel border border-slate-200/80 dark:border-white/[0.08] p-6 sm:p-7 shadow-2xl flex flex-col items-center text-center space-y-5"
      >
        <div className="relative flex items-center justify-center">
          {isBusy && (
            <motion.span
              className="absolute -inset-2 rounded-3xl border border-[var(--looply-accent)]/35 pointer-events-none"
              animate={{ scale: [0.95, 1.08, 0.95], opacity: [0.45, 0.15, 0.45] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
          <LoopLyLogo variant="splash" className="scale-90" />
        </div>

        <div className="space-y-1.5 w-full">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            {t(lang, 'syncLoadingTitle')}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-h-[2.2em] flex items-center justify-center">
            {progress.phase === 'checking'
              ? t(lang, 'syncCheckingStep')
              : progress.phase === 'downloading'
              ? t(lang, 'syncDownloadingStep')
              : progress.phase === 'applying'
              ? t(lang, 'syncApplyingStep')
              : progress.phase === 'uptodate'
              ? t(lang, 'syncDoneLatestStep')
              : progress.phase === 'offline'
              ? t(lang, 'syncOfflineError')
              : t(lang, 'syncFailedError')}
          </p>
        </div>

        {progress.version && (
          <span className="px-2.5 py-1 rounded-lg bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] text-[11px] font-mono font-semibold">
            {t(lang, 'syncVersionBadgeLabel')} v{progress.version.slice(0, 8)}
          </span>
        )}

        {/* 3-Step Live Sync Constellation */}
        {stageIndex >= 0 && (
          <div className="w-full grid grid-cols-3 gap-2 pt-0.5">
            {stages.map((label, idx) => {
              const done = stageIndex > idx;
              const active = stageIndex === idx;
              return (
                <div
                  key={label}
                  className={`px-2 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    done
                      ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : active
                      ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)] text-[var(--looply-accent-text)]'
                      : 'bg-slate-100/75 dark:bg-[#141924] border-slate-200/70 dark:border-white/[0.06] text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {done ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : active ? (
                    <motion.span
                      className="w-2 h-2 rounded-full bg-[var(--looply-accent)] shrink-0"
                      animate={{ scale: [0.8, 1.3, 0.8], opacity: [0.6, 1, 0.6] }}
                      transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
                    />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-40 shrink-0" />
                  )}
                  <span className="truncate">{label}</span>
                </div>
              );
            })}
          </div>
        )}

        {isBusy && (
          <div className="w-full space-y-2.5">
            <div className="w-full h-2 rounded-full bg-slate-200/90 dark:bg-[#141924] overflow-hidden relative">
              <div
                className="h-full rounded-full bg-[var(--looply-accent)] transition-all duration-300 ease-out relative overflow-hidden"
                style={{ width: `${Math.max(10, progress.percent)}%` }}
              >
                <motion.span
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                  animate={{ x: ['-100%', '160%'] }}
                  transition={{ duration: 0.95, repeat: Infinity, ease: 'linear' }}
                />
              </div>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[var(--looply-accent-text)]">
              <LoopLyDotsWave size="md" />
              <span className="font-mono-tabular">{progress.percent}%</span>
            </div>
          </div>
        )}

        {progress.phase === 'uptodate' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            className="w-full space-y-2.5"
          >
            <div className="w-11 h-11 mx-auto rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onForceRefresh}
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#141924] hover:bg-slate-50 dark:hover:bg-[#181e2c] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t(lang, 'syncReloadNowBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold"
              >
                {t(lang, 'syncDoneBtn')}
              </button>
            </div>
          </motion.div>
        )}

        {(progress.phase === 'offline' || progress.phase === 'error') && (
          <div className="w-full flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#141924] text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {t(lang, 'syncDoneBtn')}
            </button>
            <button
              type="button"
              onClick={onRetry}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t(lang, 'syncRetryBtn')}</span>
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
