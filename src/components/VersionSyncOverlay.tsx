import React from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { t } from '../lib/i18n';
import { VersionSyncProgress } from '../lib/versionSync';
import { AppLanguage } from '../types/chat';
import { LoopLyLogo } from './LoopLyLogo';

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

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#f6f8fc] dark:bg-[#080a0f] p-6 select-none"
    >
      <div className="w-full max-w-sm rounded-3xl glass-panel border border-slate-200/80 dark:border-white/[0.08] p-6 sm:p-7 shadow-2xl flex flex-col items-center text-center space-y-5">
        <LoopLyLogo variant="splash" className="scale-90" />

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

        {isBusy && (
          <div className="w-full space-y-2.5">
            <div className="w-full h-2 rounded-full bg-slate-200/90 dark:bg-[#141924] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--looply-accent)] transition-all duration-300 ease-out"
                style={{ width: `${Math.max(8, progress.percent)}%` }}
              />
            </div>
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[var(--looply-accent-text)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="font-mono-tabular">{progress.percent}%</span>
            </div>
          </div>
        )}

        {progress.phase === 'uptodate' && (
          <div className="w-full space-y-2.5">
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
          </div>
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
      </div>
    </div>
  );
};
