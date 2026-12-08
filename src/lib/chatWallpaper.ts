export type ChatWallpaperPresetId =
  | 'default'
  | 'doodle-mesh'
  | 'ocean-mist'
  | 'midnight-aurora'
  | 'warm-sand'
  | 'botanical-sage'
  | 'solid-custom'
  | 'custom-image';

export type WallpaperDimStrength = 'light' | 'medium' | 'deep';

export interface ChatWallpaperConfig {
  presetId: ChatWallpaperPresetId;
  customTintHex: string;
  dimStrength: WallpaperDimStrength;
  hasCustomImage?: boolean;
}

export interface ChatWallpaperPresetMeta {
  id: Exclude<ChatWallpaperPresetId, 'solid-custom' | 'custom-image'>;
  labelEn: string;
  labelBn: string;
  thumbClass: string;
}

export const CHAT_WALLPAPER_PRESETS: ChatWallpaperPresetMeta[] = [
  {
    id: 'default',
    labelEn: 'Clean',
    labelBn: 'ডিফল্ট',
    thumbClass: 'wp-thumb-default',
  },
  {
    id: 'doodle-mesh',
    labelEn: 'Pattern',
    labelBn: 'প্যাটার্ন',
    thumbClass: 'wp-thumb-doodle-mesh',
  },
  {
    id: 'ocean-mist',
    labelEn: 'Ocean',
    labelBn: 'ওশান',
    thumbClass: 'wp-thumb-ocean-mist',
  },
  {
    id: 'midnight-aurora',
    labelEn: 'Aurora',
    labelBn: 'অরোরা',
    thumbClass: 'wp-thumb-midnight-aurora',
  },
  {
    id: 'warm-sand',
    labelEn: 'Sand',
    labelBn: 'স্যান্ড',
    thumbClass: 'wp-thumb-warm-sand',
  },
  {
    id: 'botanical-sage',
    labelEn: 'Sage',
    labelBn: 'সেজ',
    thumbClass: 'wp-thumb-botanical-sage',
  },
];

const WALLPAPER_STORAGE_KEY = 'kl_chat_wallpaper_v1';
const WALLPAPER_IMAGE_STORAGE_KEY = 'kl_chat_wallpaper_img_v1';

export const DEFAULT_CHAT_WALLPAPER: ChatWallpaperConfig = {
  presetId: 'default',
  customTintHex: '#2563eb',
  dimStrength: 'medium',
  hasCustomImage: false,
};

function normalizeHex(raw: string | undefined): string {
  const cleaned = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return '#2563eb';
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(
    a.r * (1 - t) + b.r * t,
    a.g * (1 - t) + b.g * t,
    a.b * (1 - t) + b.b * t
  );
}

function buildDoodlePatternSvgUrl(isDark: boolean): string {
  const stroke = isDark ? 'rgba(148,163,184,0.11)' : 'rgba(51,65,85,0.08)';
  const accent = isDark ? 'rgba(96,165,250,0.10)' : 'rgba(37,99,235,0.07)';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none"><rect x="16" y="18" width="38" height="24" rx="10" stroke="${stroke}" stroke-width="1.5"/><path d="M22 42l-4 7 9-4" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="118" cy="30" r="11" stroke="${accent}" stroke-width="1.5"/><path d="M113 30l3.5 3.5 7-7" stroke="${accent}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="86" y="76" width="44" height="24" rx="10" stroke="${stroke}" stroke-width="1.5"/><path d="M124 100l4 7-9-4" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 98c8-10 20-10 28 0s20 10 28 0" stroke="${accent}" stroke-width="1.4" stroke-linecap="round"/><circle cx="42" cy="134" r="3.5" stroke="${stroke}" stroke-width="1.4"/><path d="M110 134h18M119 125v18" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function loadWallpaperImageDataUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const val = localStorage.getItem(WALLPAPER_IMAGE_STORAGE_KEY) || '';
    return val.startsWith('data:image/') ? val : '';
  } catch {
    return '';
  }
}

export function saveWallpaperImageDataUrl(dataUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (!dataUrl) {
      localStorage.removeItem(WALLPAPER_IMAGE_STORAGE_KEY);
      return true;
    }
    localStorage.setItem(WALLPAPER_IMAGE_STORAGE_KEY, dataUrl);
    return true;
  } catch {
    return false;
  }
}

export async function prepareWallpaperImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image.'));
      el.src = objectUrl;
    });

    const maxSide = 1080;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxSide) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxSide) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    let result = canvas.toDataURL('image/jpeg', 0.78);
    if (result.length > 750_000) {
      result = canvas.toDataURL('image/jpeg', 0.6);
    }
    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function loadChatWallpaper(): ChatWallpaperConfig {
  if (typeof window === 'undefined') return DEFAULT_CHAT_WALLPAPER;
  try {
    const raw = localStorage.getItem(WALLPAPER_STORAGE_KEY);
    const hasImg = Boolean(loadWallpaperImageDataUrl());
    if (!raw) {
      return { ...DEFAULT_CHAT_WALLPAPER, hasCustomImage: hasImg };
    }
    const parsed = JSON.parse(raw) as Partial<ChatWallpaperConfig>;
    const validIds: ChatWallpaperPresetId[] = [
      'default',
      'doodle-mesh',
      'ocean-mist',
      'midnight-aurora',
      'warm-sand',
      'botanical-sage',
      'solid-custom',
      'custom-image',
    ];
    const presetId =
      parsed.presetId && validIds.includes(parsed.presetId)
        ? parsed.presetId
        : 'default';
    const dimStrength: WallpaperDimStrength =
      parsed.dimStrength === 'light' ||
      parsed.dimStrength === 'medium' ||
      parsed.dimStrength === 'deep'
        ? parsed.dimStrength
        : 'medium';

    return {
      presetId: presetId === 'custom-image' && !hasImg ? 'default' : presetId,
      customTintHex: normalizeHex(parsed.customTintHex),
      dimStrength,
      hasCustomImage: hasImg,
    };
  } catch {
    return DEFAULT_CHAT_WALLPAPER;
  }
}

export function saveChatWallpaper(config: ChatWallpaperConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      WALLPAPER_STORAGE_KEY,
      JSON.stringify({
        presetId: config.presetId,
        customTintHex: normalizeHex(config.customTintHex),
        dimStrength: config.dimStrength,
        hasCustomImage: Boolean(loadWallpaperImageDataUrl()),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function applyWallpaperCssVariables(
  config: ChatWallpaperConfig,
  isDark: boolean
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  const tintHex = normalizeHex(config.customTintHex);
  const customSwatch = isDark
    ? mixHex('#080a0f', tintHex, 0.36)
    : mixHex('#f8fafc', tintHex, 0.24);
  root.setProperty('--looply-wallpaper-custom-swatch', customSwatch);

  let bg = isDark ? '#080a0f' : '#f4f6fb';
  let bgImage = 'none';
  let bgSize = 'cover';
  let bgRepeat = 'no-repeat';
  let scrim = 'transparent';

  switch (config.presetId) {
    case 'doodle-mesh': {
      bg = isDark ? '#0a0d14' : '#f3f6fb';
      bgImage = buildDoodlePatternSvgUrl(isDark);
      bgSize = '160px 160px';
      bgRepeat = 'repeat';
      break;
    }
    case 'ocean-mist': {
      bg = isDark
        ? 'linear-gradient(155deg, #071324 0%, #0b1d33 52%, #09101d 100%)'
        : 'linear-gradient(155deg, #eef6ff 0%, #e0f2fe 52%, #f1f5f9 100%)';
      bgImage = buildDoodlePatternSvgUrl(isDark);
      bgSize = '160px 160px';
      bgRepeat = 'repeat';
      break;
    }
    case 'midnight-aurora': {
      bg = isDark
        ? 'linear-gradient(145deg, #071b22 0%, #0d1631 52%, #180f2b 100%)'
        : 'linear-gradient(145deg, #ecfeff 0%, #eef2ff 50%, #f5f3ff 100%)';
      break;
    }
    case 'warm-sand': {
      bg = isDark
        ? 'linear-gradient(150deg, #16120e 0%, #1d1712 55%, #0e0c0a 100%)'
        : 'linear-gradient(150deg, #faf7f2 0%, #f4ede2 55%, #f8fafc 100%)';
      break;
    }
    case 'botanical-sage': {
      bg = isDark
        ? 'linear-gradient(150deg, #081812 0%, #0c231b 52%, #080f0d 100%)'
        : 'linear-gradient(150deg, #f0fdf4 0%, #e6f9ef 52%, #f1f5f9 100%)';
      break;
    }
    case 'solid-custom': {
      const strengthMix =
        config.dimStrength === 'light'
          ? isDark
            ? 0.16
            : 0.12
          : config.dimStrength === 'deep'
          ? isDark
            ? 0.34
            : 0.28
          : isDark
          ? 0.24
          : 0.19;
      bg = isDark
        ? mixHex('#080a0f', tintHex, strengthMix)
        : mixHex('#f8fafc', tintHex, strengthMix);
      break;
    }
    case 'custom-image': {
      const imgData = loadWallpaperImageDataUrl();
      if (imgData) {
        bg = isDark ? '#080a0f' : '#f4f6fb';
        bgImage = `url("${imgData}")`;
        bgSize = 'cover';
        bgRepeat = 'no-repeat';
        if (config.dimStrength === 'light') {
          scrim = isDark ? 'rgba(8, 10, 15, 0.28)' : 'rgba(248, 250, 252, 0.24)';
        } else if (config.dimStrength === 'deep') {
          scrim = isDark ? 'rgba(8, 10, 15, 0.72)' : 'rgba(244, 246, 251, 0.68)';
        } else {
          scrim = isDark ? 'rgba(8, 10, 15, 0.50)' : 'rgba(248, 250, 252, 0.46)';
        }
      }
      break;
    }
    case 'default':
    default: {
      bg = isDark ? '#080a0f' : '#f4f6fb';
      break;
    }
  }

  root.setProperty('--looply-wallpaper-bg', bg);
  root.setProperty('--looply-wallpaper-image', bgImage);
  root.setProperty('--looply-wallpaper-size', bgSize);
  root.setProperty('--looply-wallpaper-repeat', bgRepeat);
  root.setProperty('--looply-wallpaper-scrim', scrim);
  root.setProperty(
    '--looply-wallpaper-custom-photo',
    loadWallpaperImageDataUrl() ? `url("${loadWallpaperImageDataUrl()}")` : 'none'
  );
}
