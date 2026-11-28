import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Crop,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { t } from '../lib/i18n';
import { AppLanguage } from '../types/chat';

interface Props {
  isOpen: boolean;
  sourceBlob: Blob | null;
  lang: AppLanguage;
  onConfirmCropped: (croppedBlob: Blob) => Promise<void> | void;
  onCancel: () => void;
}

const CROP_OUTPUT_PX = 360;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

export const AvatarCropModal: React.FC<Props> = ({
  isOpen,
  sourceBlob,
  lang,
  onConfirmCropped,
  onCancel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [savingCrop, setSavingCrop] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !sourceBlob) {
      setImgEl(null);
      setLoadError('');
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(sourceBlob);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setImgEl(img);
      setLoadError('');
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
    };
    img.onerror = () => {
      if (cancelled) return;
      setImgEl(null);
      setLoadError('Could not load selected image for cropping.');
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [isOpen, sourceBlob]);

  const clampOffset = useCallback(
    (
      rawX: number,
      rawY: number,
      targetZoom: number,
      targetRotation: 0 | 90 | 180 | 270,
      img: HTMLImageElement | null
    ): { x: number; y: number } => {
      if (!img) return { x: 0, y: 0 };
      const rotated = targetRotation === 90 || targetRotation === 270;
      const effW = rotated ? img.naturalHeight : img.naturalWidth;
      const effH = rotated ? img.naturalWidth : img.naturalHeight;
      const baseScale = Math.max(CROP_OUTPUT_PX / Math.max(1, effW), CROP_OUTPUT_PX / Math.max(1, effH));
      const drawW = effW * baseScale * targetZoom;
      const drawH = effH * baseScale * targetZoom;
      const maxPanX = Math.max(0, (drawW - CROP_OUTPUT_PX) / 2);
      const maxPanY = Math.max(0, (drawH - CROP_OUTPUT_PX) / 2);
      return {
        x: Math.min(maxPanX, Math.max(-maxPanX, rawX)),
        y: Math.min(maxPanY, Math.max(-maxPanY, rawY)),
      };
    },
    []
  );

  // Render live cropped preview onto WYSIWYG canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rotated = rotation === 90 || rotation === 270;
    const effW = rotated ? imgEl.naturalHeight : imgEl.naturalWidth;
    const effH = rotated ? imgEl.naturalWidth : imgEl.naturalHeight;
    const baseScale = Math.max(
      CROP_OUTPUT_PX / Math.max(1, effW),
      CROP_OUTPUT_PX / Math.max(1, effH)
    );
    const totalScale = baseScale * zoom;

    ctx.clearRect(0, 0, CROP_OUTPUT_PX, CROP_OUTPUT_PX);
    ctx.fillStyle = '#0c0d10';
    ctx.fillRect(0, 0, CROP_OUTPUT_PX, CROP_OUTPUT_PX);

    ctx.save();
    ctx.translate(CROP_OUTPUT_PX / 2 + offset.x, CROP_OUTPUT_PX / 2 + offset.y);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(totalScale, totalScale);
    ctx.drawImage(
      imgEl,
      -imgEl.naturalWidth / 2,
      -imgEl.naturalHeight / 2,
      imgEl.naturalWidth,
      imgEl.naturalHeight
    );
    ctx.restore();
  }, [imgEl, zoom, rotation, offset]);

  if (!isOpen || !sourceBlob) return null;

  const handleZoomChange = (nextZoomRaw: number) => {
    const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(2))));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom, rotation, imgEl));
  };

  const handleRotate = () => {
    const nextRot = (((rotation + 90) % 360) as 0 | 90 | 180 | 270);
    setRotation(nextRot);
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom, nextRot, imgEl));
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imgEl || savingCrop) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId || !imgEl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleFactor = rect.width > 0 ? CROP_OUTPUT_PX / rect.width : 1;
    const dx = (e.clientX - drag.startX) * scaleFactor;
    const dy = (e.clientY - drag.startY) * scaleFactor;
    setOffset(clampOffset(drag.originX + dx, drag.originY + dy, zoom, rotation, imgEl));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      setIsDragging(false);
    }
  };

  const handleConfirm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl || savingCrop) return;
    setSavingCrop(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => {
            if (result) resolve(result);
            else reject(new Error('Could not export cropped photo.'));
          },
          'image/jpeg',
          0.92
        );
      });
      await onConfirmCropped(blob);
    } finally {
      setSavingCrop(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        onClick={() => !savingCrop && onCancel()}
        className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-white/95 dark:bg-[#15161b]/98 backdrop-blur-2xl border border-slate-200 dark:border-[#2b2c33] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl mobile-sheet-safe"
        >
          <div className="sm:hidden flex justify-center pt-2.5 pb-0.5">
            <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-[#3a3a42]" />
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#24252c] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[var(--looply-accent-soft)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                <Crop className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-[#f4f2f0] truncate">
                  {t(lang, 'cropPhotoTitle')}
                </h3>
              </div>
            </div>
            <button
              type="button"
              disabled={savingCrop}
              onClick={onCancel}
              aria-label={t(lang, 'cancel')}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#a6a4ad] hover:bg-slate-100 dark:hover:bg-[#23242b]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <p className="text-xs text-slate-500 dark:text-[#a6a4ad] text-center">
              {t(lang, 'cropPhotoHint')}
            </p>

            {loadError ? (
              <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 text-center">
                {loadError}
              </div>
            ) : (
              <div className="flex justify-center">
                <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-2xl overflow-hidden bg-[#0c0d10] border border-slate-200 dark:border-[#2b2c33] shadow-inner select-none">
                  <canvas
                    ref={canvasRef}
                    width={CROP_OUTPUT_PX}
                    height={CROP_OUTPUT_PX}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                    onWheel={(e) => {
                      e.preventDefault();
                      const step = e.deltaY < 0 ? 0.14 : -0.14;
                      handleZoomChange(zoom + step);
                    }}
                    className={`w-full h-full touch-none ${
                      isDragging ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                  />

                  {/* Circular avatar crop spotlight mask */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-3 rounded-full ring-[999px] ring-black/55 border-2 border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
                  />

                  {/* Subtle rule-of-thirds crosshairs while adjusting */}
                  {isDragging && (
                    <div aria-hidden="true" className="pointer-events-none absolute inset-3 rounded-full overflow-hidden opacity-50">
                      <div className="absolute inset-x-0 top-1/3 h-px bg-white/70" />
                      <div className="absolute inset-x-0 top-2/3 h-px bg-white/70" />
                      <div className="absolute inset-y-0 left-1/3 w-px bg-white/70" />
                      <div className="absolute inset-y-0 left-2/3 w-px bg-white/70" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Zoom slider + Rotate & Reset actions */}
            <div className="space-y-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1b1c22] border border-slate-200 dark:border-[#2b2c33]">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={!imgEl || savingCrop || zoom <= MIN_ZOOM}
                  onClick={() => handleZoomChange(zoom - 0.2)}
                  aria-label="Zoom out"
                  className="min-h-[34px] min-w-[34px] rounded-xl bg-white dark:bg-[#15161b] border border-slate-200 dark:border-[#2b2c33] text-slate-700 dark:text-[#f4f2f0] disabled:opacity-40 flex items-center justify-center shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>

                <div className="flex-1 flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-[#a6a4ad]">
                    <span>{t(lang, 'cropZoomLabel')}</span>
                    <span className="font-mono-tabular">{zoom.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_ZOOM}
                    max={MAX_ZOOM}
                    step={0.05}
                    value={zoom}
                    disabled={!imgEl || savingCrop}
                    onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
                    className="w-full accent-[var(--looply-accent)] cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  disabled={!imgEl || savingCrop || zoom >= MAX_ZOOM}
                  onClick={() => handleZoomChange(zoom + 0.2)}
                  aria-label="Zoom in"
                  className="min-h-[34px] min-w-[34px] rounded-xl bg-white dark:bg-[#15161b] border border-slate-200 dark:border-[#2b2c33] text-slate-700 dark:text-[#f4f2f0] disabled:opacity-40 flex items-center justify-center shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!imgEl || savingCrop}
                  onClick={handleRotate}
                  className="flex-1 min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#15161b] border border-slate-200 dark:border-[#2b2c33] hover:bg-slate-100 dark:hover:bg-[#23242b] text-xs font-semibold text-slate-700 dark:text-[#f4f2f0] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[var(--looply-accent-text)]" />
                  <span>{t(lang, 'cropRotateBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={!imgEl || savingCrop}
                  onClick={handleReset}
                  className="flex-1 min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#15161b] border border-slate-200 dark:border-[#2b2c33] hover:bg-slate-100 dark:hover:bg-[#23242b] text-xs font-semibold text-slate-700 dark:text-[#f4f2f0] flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t(lang, 'cropResetBtn')}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingCrop}
                onClick={onCancel}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-[#2f3038] text-xs font-semibold text-slate-700 dark:text-[#c7c5cc] hover:bg-slate-50 dark:hover:bg-[#23242b]"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={!imgEl || savingCrop || Boolean(loadError)}
                onClick={() => void handleConfirm()}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
              >
                {savingCrop ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t(lang, 'saving')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{t(lang, 'cropSaveBtn')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
