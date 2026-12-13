import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Timestamp } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Info,
  Loader2,
  Pause,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Play,
  Plus,
  Reply,
  Send,
  Smile,
  Trash2,
  Video,
} from 'lucide-react';
import { formatFileSize, triggerFileDownload } from '../lib/attachments';
import {
  formatCallDurationClock,
  formatCallTimeRange,
  parseCallLogText,
} from '../lib/callLog';
import { t } from '../lib/i18n';
import {
  AppLanguage,
  AttachmentType,
  EXTRA_REACTION_EMOJIS,
  REACTION_EMOJIS,
  ReactionEmoji,
} from '../types/chat';

export interface AggregatedReaction {
  emoji: ReactionEmoji;
  count: number;
  reactedByMe: boolean;
}

interface Props {
  id: string;
  lang?: AppLanguage;
  currentUid?: string;
  text: string;
  senderName: string;
  timestampText: string;
  isMe: boolean;
  replyToText?: string;
  attachmentType?: AttachmentType;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentData?: string;
  deliveredAt?: Timestamp | null;
  readAt?: Timestamp | null;
  optimistic?: boolean;
  pendingSync?: boolean;
  justSent?: boolean;
  justArrived?: boolean;
  reactions: AggregatedReaction[];
  onReact: (emoji: ReactionEmoji) => void;
  onReply?: () => void;
  onCopy?: () => void;
  onShowInfo?: () => void;
  onDelete?: () => Promise<void> | void;
  onBeforeDeleteSand?: (rect: DOMRect, isMe: boolean) => void;
  onPreviewImage?: (dataUrl: string, name: string) => void;
  onResolveAttachment?: (messageId: string, marker: string) => Promise<string>;
  searchQuery?: string;
  isActiveSearchMatch?: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(
  content: string,
  query: string,
  isMe: boolean,
  isActiveMatch: boolean
): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed || !content) return content;
  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = content.split(regex);
  if (parts.length <= 1) return content;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark
        key={i}
        className={`rounded px-0.5 font-semibold ${
          isActiveMatch
            ? 'bg-amber-300 text-slate-950 ring-1 ring-amber-500/70'
            : isMe
            ? 'bg-[var(--looply-bubble-fg)] text-[var(--looply-bubble-bg)]'
            : 'bg-amber-200 dark:bg-[var(--looply-accent)] text-slate-950 dark:text-[var(--looply-accent-fg)]'
        }`}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

function formatAudioSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const MessageBubbleInner: React.FC<Props> = ({
  id,
  lang = 'en',
  currentUid,
  text,
  senderName,
  timestampText,
  isMe,
  replyToText,
  attachmentType = 'none',
  attachmentName = '',
  attachmentMime = '',
  attachmentSize = 0,
  attachmentData = '',
  deliveredAt = null,
  readAt = null,
  optimistic = false,
  pendingSync = false,
  justSent = false,
  justArrived = false,
  reactions,
  onReact,
  onReply,
  onCopy,
  onShowInfo,
  onDelete,
  onBeforeDeleteSand,
  onPreviewImage,
  onResolveAttachment,
  searchQuery = '',
  isActiveSearchMatch = false,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openDirection, setOpenDirection] = useState<'up' | 'down'>('up');
  const [showMoreEmojis, setShowMoreEmojis] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingMsg, setDeletingMsg] = useState(false);
  const [sandDissolving, setSandDissolving] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string>(() =>
    attachmentData && !attachmentData.startsWith('chunked:') ? attachmentData : ''
  );
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [loadingChunkedImage, setLoadingChunkedImage] = useState(false);
  const [loadingChunkedVideo, setLoadingChunkedVideo] = useState(false);

  // Voice message audio player state
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioSpeed, setAudioSpeed] = useState<1 | 1.5 | 2>(1);

  const longPressTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const bubbleCardRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const callLog = parseCallLogText(text);
  const hasImage = attachmentType === 'image' && Boolean(attachmentData);
  const hasFile = attachmentType === 'file' && Boolean(attachmentData);
  const isAudioAttachment =
    hasFile &&
    (attachmentMime.startsWith('audio/') ||
      /\.(webm|ogg|mp3|wav|m4a|aac)$/i.test(attachmentName || '') ||
      /^voice\s*message/i.test(attachmentName || ''));
  const isVideoAttachment =
    hasFile &&
    !isAudioAttachment &&
    (attachmentMime.startsWith('video/') ||
      /\.(mp4|mov|m4v|ogv|avi|mkv)$/i.test(attachmentName || ''));

  const labelDurationMatch = attachmentName.match(/\((\d+:\d{2})\)/);
  const fallbackDurationLabel = labelDurationMatch ? labelDurationMatch[1] : '';

  useEffect(() => {
    if (!attachmentData) {
      setResolvedUrl('');
      return;
    }
    if (!attachmentData.startsWith('chunked:')) {
      setResolvedUrl(attachmentData);
      return;
    }
    const shouldAutoLoadVideo = isVideoAttachment && attachmentSize <= 15 * 1024 * 1024;
    if ((attachmentType === 'image' || isAudioAttachment || shouldAutoLoadVideo) && onResolveAttachment && !resolvedUrl) {
      let cancelled = false;
      if (attachmentType === 'image') setLoadingChunkedImage(true);
      if (isVideoAttachment) setLoadingChunkedVideo(true);
      onResolveAttachment(id, attachmentData)
        .then((url) => {
          if (!cancelled && url) setResolvedUrl(url);
        })
        .catch(() => {
          // Fallback to manual download/play trigger if preload fails
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingChunkedImage(false);
            setLoadingChunkedVideo(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }
  }, [id, attachmentData, attachmentType, attachmentSize, isAudioAttachment, isVideoAttachment, onResolveAttachment, resolvedUrl]);

  useEffect(() => {
    if (!pickerOpen) {
      setShowMoreEmojis(false);
      setConfirmingDelete(false);
      return;
    }
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [pickerOpen]);

  useLayoutEffect(() => {
    if (!pickerOpen || !containerRef.current) return;
    const el = containerRef.current;
    const scrollParent = el.closest('.overflow-y-auto');
    const elRect = el.getBoundingClientRect();
    const parentRect = scrollParent
      ? scrollParent.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    const spaceAbove = elRect.top - parentRect.top;
    const spaceBelow = parentRect.bottom - elRect.bottom;
    if (spaceAbove < 150 && spaceBelow > spaceAbove + 40) {
      setOpenDirection('down');
    } else {
      setOpenDirection('up');
    }
  }, [pickerOpen]);

  const startLongPress = () => {
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      setPickerOpen(true);
    }, 420);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleSelectEmoji = (emoji: ReactionEmoji) => {
    onReact(emoji);
    setPickerOpen(false);
  };

  const handleDeleteAction = async () => {
    if (!onDelete || deletingMsg || sandDissolving) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setDeletingMsg(true);
    setPickerOpen(false);
    setConfirmingDelete(false);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!prefersReduced && bubbleCardRef.current && onBeforeDeleteSand) {
      const rect = bubbleCardRef.current.getBoundingClientRect();
      setSandDissolving(true);
      onBeforeDeleteSand(rect, isMe);
      await new Promise((resolve) => window.setTimeout(resolve, 310));
    }

    try {
      await onDelete();
    } catch {
      setSandDissolving(false);
    } finally {
      setDeletingMsg(false);
    }
  };

  const handleDownloadFile = async () => {
    if (downloadingFile) return;
    let url = resolvedUrl;
    if (!url && attachmentData && onResolveAttachment) {
      setDownloadingFile(true);
      try {
        url = await onResolveAttachment(id, attachmentData);
        if (url) setResolvedUrl(url);
      } finally {
        setDownloadingFile(false);
      }
    }
    if (url) {
      triggerFileDownload(url, attachmentName || 'file');
    }
  };

  const handleToggleAudio = async () => {
    let url = resolvedUrl;
    if (!url && attachmentData && onResolveAttachment) {
      setLoadingAudio(true);
      try {
        url = await onResolveAttachment(id, attachmentData);
        if (url) setResolvedUrl(url);
      } finally {
        setLoadingAudio(false);
      }
    }
    if (!url) return;

    const audio = audioRef.current;
    if (!audio) return;

    if (audio.src !== url) {
      audio.src = url;
    }
    audio.playbackRate = audioSpeed;

    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
    } else {
      try {
        await audio.play();
        setIsPlayingAudio(true);
      } catch {
        setIsPlayingAudio(false);
      }
    }
  };

  const handleCycleAudioSpeed = () => {
    const nextSpeed: 1 | 1.5 | 2 = audioSpeed === 1 ? 1.5 : audioSpeed === 1.5 ? 2 : 1;
    setAudioSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  const handleSeekAudio = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * audio.duration;
    audio.currentTime = nextTime;
    setAudioCurrentTime(nextTime);
  };

  const animateArrival = justArrived && !isMe;
  const animateSend = justSent && isMe;

  const effectiveDuration = Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration : 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, (audioCurrentTime / effectiveDuration) * 100) : 0;

  const bubbleBody = (
    <>
      {/* Floating Reaction + Long-Press Action Menu Popover */}
      <AnimatePresence>
        {pickerOpen && (
          <motion.div
            initial={{ opacity: 0, y: openDirection === 'up' ? 8 : -8, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openDirection === 'up' ? 6 : -6, scale: 0.95 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute z-30 w-max max-w-[calc(100vw-32px)] sm:max-w-[360px] p-2.5 rounded-2xl bg-white/95 dark:bg-[#141924]/95 backdrop-blur-2xl border border-slate-200/85 dark:border-white/[0.1] shadow-2xl flex flex-col gap-1.5 ${
              openDirection === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
            } ${
              isMe
                ? openDirection === 'up'
                  ? 'right-0 origin-bottom-right'
                  : 'right-0 origin-top-right'
                : openDirection === 'up'
                ? 'left-0 origin-bottom-left'
                : 'left-0 origin-top-left'
            }`}
          >
            {/* Primary Quick Reactions + "+" More Emojis Button */}
            <div className="flex items-center gap-0.5 flex-wrap">
              {REACTION_EMOJIS.map((emoji) => (
                <motion.button
                  key={emoji}
                  type="button"
                  whileHover={{ scale: 1.22 }}
                  whileTap={{ scale: 0.88 }}
                  onClick={() => handleSelectEmoji(emoji)}
                  className="w-8 h-8 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1c2333] flex items-center justify-center text-lg transition-colors"
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </motion.button>
              ))}
              <motion.button
                type="button"
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => setShowMoreEmojis((prev) => !prev)}
                aria-label={t(lang, 'msgMoreEmojisLabel')}
                title={t(lang, 'msgMoreEmojisLabel')}
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                  showMoreEmojis
                    ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-sm'
                    : 'bg-slate-100 dark:bg-[#1c2333] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#232c40]'
                }`}
              >
                <Plus className={`w-4 h-4 transition-transform duration-200 ${showMoreEmojis ? 'rotate-45' : ''}`} />
              </motion.button>
            </div>

            {/* Expandable Full Emoji Drawer */}
            <AnimatePresence initial={false}>
              {showMoreEmojis && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden border-t border-slate-100 dark:border-white/[0.08] pt-1.5"
                >
                  <div className="grid grid-cols-7 gap-0.5 max-h-36 overflow-y-auto">
                    {EXTRA_REACTION_EMOJIS.map((emoji) => (
                      <motion.button
                        key={emoji}
                        type="button"
                        whileHover={{ scale: 1.18 }}
                        whileTap={{ scale: 0.88 }}
                        onClick={() => handleSelectEmoji(emoji)}
                        className="w-8 h-8 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1c2333] flex items-center justify-center text-lg transition-colors"
                        aria-label={`React with ${emoji}`}
                      >
                        {emoji}
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Long-Press Actions: Info, Reply, Copy, Delete */}
            {(onShowInfo || onReply || (onCopy && text) || onDelete) && (
              <div className="pt-1.5 border-t border-slate-100 dark:border-white/[0.08] flex items-center gap-1.5 flex-wrap">
                {onShowInfo && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      onShowInfo();
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl bg-slate-100/85 dark:bg-[#1c2333] hover:bg-slate-200 dark:hover:bg-[#232c40] text-slate-700 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Info className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                    <span>{t(lang, 'msgInfoBtn')}</span>
                  </button>
                )}
                {onReply && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      onReply();
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl bg-slate-100/85 dark:bg-[#1c2333] hover:bg-slate-200 dark:hover:bg-[#232c40] text-slate-700 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>{t(lang, 'msgReplyBtn')}</span>
                  </button>
                )}
                {onCopy && text && (
                  <button
                    type="button"
                    onClick={() => {
                      onCopy();
                      setCopiedText(true);
                      window.setTimeout(() => setCopiedText(false), 1600);
                      setPickerOpen(false);
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl bg-slate-100/85 dark:bg-[#1c2333] hover:bg-slate-200 dark:hover:bg-[#232c40] text-slate-700 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t(lang, 'msgCopyBtn')}</span>
                  </button>
                )}
                {onDelete && !optimistic && (
                  <button
                    type="button"
                    disabled={deletingMsg}
                    onClick={handleDeleteAction}
                    className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      confirmingDelete
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : 'bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-950/80 text-red-600 dark:text-red-400'
                    }`}
                  >
                    {deletingMsg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {confirmingDelete ? t(lang, 'msgDeleteConfirmBtn') : t(lang, 'msgDeleteBtn')}
                    </span>
                  </button>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className={`relative flex items-end gap-1 max-w-full ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
        {/* Message Bubble (supports 420ms long-press on touch or mouse + desert-sand wind dissolve on delete) */}
        <motion.div
          ref={bubbleCardRef}
          onPointerDown={startLongPress}
          onPointerUp={clearLongPress}
          onPointerCancel={clearLongPress}
          onPointerMove={clearLongPress}
          onContextMenu={(e) => {
            e.preventDefault();
            setPickerOpen(true);
          }}
          initial={false}
          animate={
            sandDissolving
              ? {
                  opacity: 0,
                  x: 20,
                  y: -4,
                  scale: 0.96,
                  clipPath: 'inset(0 0 0 100%)',
                }
              : {
                  opacity: 1,
                  x: 0,
                  y: 0,
                  scale: 1,
                  clipPath: 'inset(0 0 0 0%)',
                }
          }
          transition={{ duration: sandDissolving ? 0.34 : 0.16, ease: [0.32, 0, 0.67, 0] }}
          className={`relative overflow-hidden select-text max-w-[84vw] sm:max-w-md lg:max-w-lg rounded-[18px] transition-shadow duration-200 ease-out active:scale-[0.985] ${
            hasImage && !text && !replyToText ? 'p-1.5' : 'px-3.5 sm:px-4 py-2.5'
          } ${
            isMe
              ? 'bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] rounded-br-[5px] shadow-[0_6px_18px_-6px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'bg-white dark:bg-[#161c28] border border-slate-200/85 dark:border-white/[0.08] text-slate-900 dark:text-slate-100 rounded-bl-[5px] shadow-[0_3px_12px_-4px_rgba(15,23,42,0.07)]'
          } ${
            isActiveSearchMatch
              ? 'ring-2 ring-amber-400 dark:ring-[var(--looply-accent)] ring-offset-2 ring-offset-[#f6f8fc] dark:ring-offset-[#080a0f]'
              : ''
          }`}
        >
          {animateSend && !sandDissolving && (
            <motion.span
              aria-hidden="true"
              initial={{ x: '-120%', opacity: 0.55 }}
              animate={{ x: '160%', opacity: 0 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent -skew-x-12"
            />
          )}
          {replyToText && (
            <div
              className={`mb-1.5 pb-1.5 border-b text-xs truncate ${
                isMe
                  ? 'border-[var(--looply-bubble-subtle-border)] text-[var(--looply-bubble-muted)]'
                  : 'border-slate-100 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
              }`}
            >
              “{renderHighlightedText(replyToText, searchQuery, isMe, isActiveSearchMatch)}”
            </div>
          )}

          {hasImage && (
            resolvedUrl ? (
              <button
                type="button"
                onClick={() => onPreviewImage?.(resolvedUrl, attachmentName || 'image.jpg')}
                className={`block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-400 ${
                  text ? 'mb-2' : ''
                }`}
              >
                <img
                  src={resolvedUrl}
                  alt={attachmentName || 'Uploaded image'}
                  referrerPolicy="no-referrer"
                  className="max-h-64 w-auto max-w-full rounded-xl object-cover hover:opacity-95 transition-opacity cursor-zoom-in"
                />
              </button>
            ) : (
              <div
                className={`w-52 h-36 rounded-xl flex flex-col items-center justify-center gap-2 ${
                  text ? 'mb-2' : ''
                } ${
                  isMe ? 'bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-fg)]' : 'bg-slate-100 dark:bg-[#141924] text-slate-500 dark:text-slate-400'
                }`}
              >
                {loadingChunkedImage ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <button
                    type="button"
                    onClick={handleDownloadFile}
                    className="text-xs font-medium underline flex items-center gap-1"
                  >
                    <Download className="w-4 h-4" />
                    {attachmentName || 'Download image'}
                  </button>
                )}
              </div>
            )
          )}

          {hasFile && isAudioAttachment && (
            <div
              className={`w-full min-w-[195px] max-w-[78vw] sm:min-w-[260px] sm:max-w-[320px] flex items-center gap-2 sm:gap-2.5 p-2 sm:p-2.5 rounded-xl border touch-manipulation ${
                text ? 'mb-2' : ''
              } ${
                isMe
                  ? 'bg-[var(--looply-bubble-subtle)] border-[var(--looply-bubble-subtle-border)] text-[var(--looply-bubble-fg)]'
                  : 'bg-slate-50 dark:bg-[#141924]/95 border-slate-200 dark:border-white/[0.08] text-slate-900 dark:text-slate-100'
              }`}
            >
              <audio
                ref={audioRef}
                preload="metadata"
                src={resolvedUrl || undefined}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setAudioDuration(d);
                  e.currentTarget.playbackRate = audioSpeed;
                }}
                onTimeUpdate={(e) => {
                  setAudioCurrentTime(e.currentTarget.currentTime);
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setAudioDuration(d);
                }}
                onEnded={() => {
                  setIsPlayingAudio(false);
                  setAudioCurrentTime(0);
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleToggleAudio}
                disabled={loadingAudio}
                aria-label={isPlayingAudio ? 'Pause voice message' : 'Play voice message'}
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-92 touch-manipulation ${
                  isMe
                    ? 'bg-[var(--looply-bubble-fg)] text-[var(--looply-bubble-bg)]'
                    : 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)]'
                }`}
              >
                {loadingAudio ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlayingAudio ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1 truncate">
                    <AudioLines className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    <span className="truncate">{t(lang, 'voiceBtn')}</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCycleAudioSpeed}
                      title={t(lang, 'playbackSpeedTitle')}
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono-tabular font-bold transition-colors touch-manipulation ${
                        isMe
                          ? 'bg-[var(--looply-bubble-subtle)] hover:opacity-85 text-[var(--looply-bubble-fg)]'
                          : 'bg-slate-200/80 dark:bg-white/10 hover:bg-slate-300/80 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {audioSpeed}x
                    </button>
                    <span className="font-mono-tabular shrink-0 opacity-90">
                      {isPlayingAudio || audioCurrentTime > 0
                        ? formatAudioSeconds(audioCurrentTime)
                        : effectiveDuration > 0
                        ? formatAudioSeconds(effectiveDuration)
                        : fallbackDurationLabel || '0:00'}
                    </span>
                  </div>
                </div>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Seek voice message"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(effectiveDuration)}
                  aria-valuenow={Math.round(audioCurrentTime)}
                  onClick={handleSeekAudio}
                  className={`py-1 cursor-pointer touch-manipulation`}
                >
                  <div
                    className={`h-1.5 rounded-full overflow-hidden ${
                      isMe ? 'bg-[var(--looply-bubble-subtle)]' : 'bg-slate-200 dark:bg-white/15'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-100 ${
                        isMe ? 'bg-[var(--looply-bubble-fg)]' : 'bg-[var(--looply-accent)]'
                      }`}
                      style={{ width: `${isPlayingAudio && progressPercent === 0 ? 35 : progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDownloadFile}
                disabled={downloadingFile}
                aria-label="Download voice message"
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors touch-manipulation ${
                  isMe
                    ? 'hover:bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-muted)]'
                    : 'hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400'
                }`}
              >
                {downloadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}

          {hasFile && isVideoAttachment && (
            <div className={text ? 'mb-2' : ''}>
              {resolvedUrl ? (
                <div className="w-[min(74vw,320px)] sm:w-[320px] max-w-full rounded-xl overflow-hidden bg-black/95 border border-black/20">
                  <video
                    src={resolvedUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-auto max-h-[52vh] sm:max-h-72 object-contain block"
                  />
                </div>
              ) : loadingChunkedVideo ? (
                <div
                  className={`w-[min(70vw,280px)] h-36 rounded-xl flex flex-col items-center justify-center gap-2 text-xs ${
                    isMe
                      ? 'bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-fg)]'
                      : 'bg-slate-100 dark:bg-[#141924] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{t(lang, 'loadingVideoLabel')}</span>
                </div>
              ) : (
                <div
                  className={`w-[min(74vw,300px)] sm:w-[300px] max-w-full rounded-xl border p-2.5 flex items-center gap-2.5 ${
                    isMe
                      ? 'bg-[var(--looply-bubble-subtle)] border-[var(--looply-bubble-subtle-border)] text-[var(--looply-bubble-fg)]'
                      : 'bg-slate-50 dark:bg-[#141924]/95 border-slate-200 dark:border-white/[0.08] text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={async () => {
                      if (!onResolveAttachment || loadingChunkedVideo) return;
                      setLoadingChunkedVideo(true);
                      try {
                        const url = await onResolveAttachment(id, attachmentData);
                        if (url) setResolvedUrl(url);
                      } finally {
                        setLoadingChunkedVideo(false);
                      }
                    }}
                    disabled={loadingChunkedVideo}
                    aria-label="Play video"
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-transform active:scale-95 touch-manipulation ${
                      isMe
                        ? 'bg-white/20 text-white hover:bg-white/30'
                        : 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] hover:opacity-95'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                  <div className="min-w-0 flex-1 text-left">
                    <div className="text-xs font-semibold truncate">
                      {attachmentName || 'Video'}
                    </div>
                    <div
                      className={`text-[11px] font-mono-tabular ${
                        isMe ? 'text-[var(--looply-bubble-muted)]' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatFileSize(attachmentSize)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadFile}
                    disabled={downloadingFile}
                    aria-label="Download video"
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors touch-manipulation ${
                      isMe
                        ? 'hover:bg-white/20 text-[var(--looply-bubble-fg)]'
                        : 'hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {downloadingFile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          )}

          {hasFile && !isAudioAttachment && !isVideoAttachment && (
            <button
              type="button"
              onClick={handleDownloadFile}
              disabled={downloadingFile}
              className={`w-full flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                text ? 'mb-2' : ''
              } ${
                isMe
                  ? 'bg-[var(--looply-bubble-subtle)] border-[var(--looply-bubble-subtle-border)] hover:opacity-95 text-[var(--looply-bubble-fg)]'
                  : 'bg-slate-50 dark:bg-[#141924]/95 border-slate-200 dark:border-white/[0.08] hover:bg-slate-100 dark:hover:bg-[#1c2333] text-slate-900 dark:text-slate-100'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  isMe
                    ? 'bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-fg)]'
                    : 'bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)]'
                }`}
              >
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 text-left">
                <div className="text-xs font-semibold truncate">
                  {renderHighlightedText(attachmentName || 'Attachment', searchQuery, isMe, isActiveSearchMatch)}
                </div>
                <div
                  className={`text-[11px] font-mono-tabular ${
                    isMe ? 'text-[var(--looply-bubble-muted)]' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {formatFileSize(attachmentSize)}
                </div>
              </div>
              {downloadingFile ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Download className="w-4 h-4 shrink-0 opacity-85" />
              )}
            </button>
          )}

          {callLog ? (
            (() => {
              const isMissedOrDeclined =
                callLog.outcome === 'missed' || callLog.outcome === 'declined';
              const isOutgoing = currentUid ? callLog.callerUid === currentUid : isMe;
              const modeLabel = t(lang, callLog.mode === 'video' ? 'videoCall' : 'voiceCall');
              const titleText =
                callLog.outcome === 'missed'
                  ? `${t(lang, 'callMissed')} · ${modeLabel}`
                  : callLog.outcome === 'declined'
                  ? `${t(lang, 'callDeclined')} · ${modeLabel}`
                  : `${isOutgoing ? t(lang, 'callOutgoingLabel') : t(lang, 'callIncomingLabel')} ${modeLabel}`;
              const timeRangeStr = formatCallTimeRange(callLog.startMs, callLog.endMs, lang);
              const durationStr =
                !isMissedOrDeclined && callLog.durationSec > 0
                  ? formatCallDurationClock(callLog.durationSec)
                  : callLog.outcome === 'ended'
                  ? '00:00'
                  : t(lang, 'callNotAnswered');

              const CallIcon = isMissedOrDeclined
                ? PhoneMissed
                : callLog.mode === 'video'
                ? Video
                : isOutgoing
                ? PhoneOutgoing
                : PhoneIncoming;

              return (
                <div
                  className={`min-w-[220px] sm:min-w-[252px] flex items-center gap-3 p-2.5 rounded-xl border ${
                    isMe
                      ? 'bg-[var(--looply-bubble-subtle)] border-[var(--looply-bubble-subtle-border)] text-[var(--looply-bubble-fg)]'
                      : isMissedOrDeclined
                      ? 'bg-rose-50/85 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-slate-900 dark:text-slate-100'
                      : 'bg-emerald-50/75 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-500/20 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isMe
                        ? isMissedOrDeclined
                          ? 'bg-rose-500/25 text-rose-100'
                          : 'bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-fg)]'
                        : isMissedOrDeclined
                        ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400'
                        : 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    <CallIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold leading-snug truncate">
                      {renderHighlightedText(titleText, searchQuery, isMe, isActiveSearchMatch)}
                    </div>
                    <div
                      className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular ${
                        isMe ? 'text-[var(--looply-bubble-muted)]' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 shrink-0 opacity-80" />
                        <span>{timeRangeStr}</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                          isMe
                            ? 'bg-[var(--looply-bubble-subtle)] text-[var(--looply-bubble-fg)]'
                            : isMissedOrDeclined
                            ? 'bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-100 dark:bg-[var(--looply-accent-soft)] text-emerald-700 dark:text-[var(--looply-accent-text)]'
                        }`}
                      >
                        {durationStr}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            text && (
              <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                {renderHighlightedText(text, searchQuery, isMe, isActiveSearchMatch)}
              </p>
            )
          )}

          <div
            className={`mt-1.5 flex items-center gap-1.5 text-[11px] leading-none font-mono-tabular whitespace-nowrap ${
              hasImage && !text && !replyToText ? 'px-2 pb-1' : ''
            } ${
              isMe
                ? 'text-[var(--looply-bubble-fg)] opacity-90 justify-end'
                : 'text-slate-500 dark:text-slate-300/90 justify-start'
            }`}
          >
            <span className="truncate max-w-[180px] sm:max-w-none">
              {isMe ? timestampText : `${senderName} · ${timestampText}`}
            </span>
            {isMe && (() => {
              const isQueuedOffline = !readAt && !deliveredAt && (optimistic || pendingSync);
              if (isQueuedOffline) {
                const queuedLabel = t(lang, 'msgQueuedOfflineLabel');
                return (
                  <span title={queuedLabel} className="inline-flex items-center shrink-0">
                    <Clock
                      className="w-3.5 h-3.5 text-[var(--looply-bubble-fg)] opacity-75 animate-pulse"
                      strokeWidth={2.2}
                      aria-label={queuedLabel}
                    />
                  </span>
                );
              }
              const deliveryState = readAt ? 'seen' : deliveredAt ? 'delivered' : 'sent';
              const planeColorClass =
                deliveryState === 'seen'
                  ? 'text-emerald-300 fill-emerald-300/25'
                  : deliveryState === 'delivered'
                  ? 'text-amber-300 fill-amber-300/25'
                  : 'text-[var(--looply-bubble-fg)] opacity-90';
              const statusLabel =
                deliveryState === 'seen'
                  ? t(lang, 'msgSeenLabel')
                  : deliveryState === 'delivered'
                  ? t(lang, 'msgDeliveredLabel')
                  : t(lang, 'msgSentLabel');
              return (
                <span title={statusLabel} className="inline-flex items-center shrink-0">
                  <Send
                    className={`w-3.5 h-3.5 -rotate-12 transition-colors duration-150 ${planeColorClass}`}
                    strokeWidth={2.3}
                    aria-label={statusLabel}
                  />
                </span>
              );
            })()}
          </div>
        </motion.div>

        {/* Inline Action Controls (mobile stays ultra-clean with quick react/menu dot; desktop shows full hover controls) */}
        <div className="flex items-center gap-0.5 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            aria-label="Message actions & reactions"
            className="min-h-[30px] min-w-[30px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <Smile className="w-3.5 h-3.5" />
          </button>
          {onCopy && text && (
            <button
              type="button"
              onClick={() => {
                onCopy();
                setCopiedText(true);
                window.setTimeout(() => setCopiedText(false), 1600);
              }}
              aria-label="Copy message"
              className="hidden sm:flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}
          {onReply && (
            <button
              type="button"
              onClick={onReply}
              aria-label="Reply"
              className="hidden sm:flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <Reply className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Reaction Counts & Emoji Types next to Bubble */}
      {reactions.length > 0 && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-1 ${
            isMe ? 'justify-end' : 'justify-start'
          }`}
        >
          {reactions.map((r) => (
            <button
              key={r.emoji}
              type="button"
              onClick={() => onReact(r.emoji)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-xs font-mono-tabular active:scale-95 transition-all ${
                r.reactedByMe
                  ? 'bg-[var(--looply-accent-soft)] border-[var(--looply-accent-border)] text-[var(--looply-accent-text)]'
                  : 'bg-white/95 dark:bg-[#161c28] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1d2535]'
              }`}
            >
              <span>{r.emoji}</span>
              <span>{r.count}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPickerOpen(true);
              setShowMoreEmojis(true);
            }}
            aria-label={t(lang, 'msgMoreEmojisLabel')}
            title={t(lang, 'msgMoreEmojisLabel')}
            className="inline-flex items-center justify-center w-6 h-6 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#161c28] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1d2535] active:scale-95 transition-all"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      )}
    </>
  );

  if (animateSend || animateArrival) {
    return (
      <motion.div
        ref={containerRef}
        data-msg-id={id}
        initial={
          animateSend
            ? { opacity: 0, y: 18, x: 10, scale: 0.91 }
            : { opacity: 0, y: 10, x: -12, scale: 0.95 }
        }
        animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 26, mass: 0.85 }}
        className={`group relative flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
      >
        {bubbleBody}
      </motion.div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-msg-id={id}
      className={`group relative flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
    >
      {bubbleBody}
    </div>
  );
};

export const MessageBubble = React.memo(MessageBubbleInner, (prev, next) => {
  if (
    prev.id !== next.id ||
    prev.lang !== next.lang ||
    prev.currentUid !== next.currentUid ||
    prev.text !== next.text ||
    prev.senderName !== next.senderName ||
    prev.timestampText !== next.timestampText ||
    prev.isMe !== next.isMe ||
    prev.replyToText !== next.replyToText ||
    prev.attachmentType !== next.attachmentType ||
    prev.attachmentName !== next.attachmentName ||
    prev.attachmentData !== next.attachmentData ||
    prev.optimistic !== next.optimistic ||
    prev.justSent !== next.justSent ||
    prev.justArrived !== next.justArrived ||
    prev.searchQuery !== next.searchQuery ||
    prev.isActiveSearchMatch !== next.isActiveSearchMatch ||
    (prev.deliveredAt?.toMillis?.() ?? 0) !== (next.deliveredAt?.toMillis?.() ?? 0) ||
    (prev.readAt?.toMillis?.() ?? 0) !== (next.readAt?.toMillis?.() ?? 0)
  ) {
    return false;
  }
  if (prev.reactions.length !== next.reactions.length) return false;
  for (let i = 0; i < prev.reactions.length; i++) {
    const a = prev.reactions[i];
    const b = next.reactions[i];
    if (a.emoji !== b.emoji || a.count !== b.count || a.reactedByMe !== b.reactedByMe) {
      return false;
    }
  }
  return true;
});
