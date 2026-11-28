export type AccentPresetId =
  | 'classic-blue'
  | 'afterglow-lime'
  | 'emerald'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'cyan'
  | 'indigo';

export interface AccentThemeConfig {
  presetId: AccentPresetId | 'custom';
  customHex: string;
}

export interface AccentPresetOption {
  id: AccentPresetId;
  labelEn: string;
  labelBn: string;
  lightHex: string;
  darkHex: string;
  swatchHex: string;
}

export const ACCENT_PRESETS: AccentPresetOption[] = [
  {
    id: 'classic-blue',
    labelEn: 'Classic Blue',
    labelBn: 'আগের নীল (Classic)',
    lightHex: '#2563eb',
    darkHex: '#2563eb',
    swatchHex: '#2563eb',
  },
  {
    id: 'afterglow-lime',
    labelEn: 'Afterglow Lime',
    labelBn: 'সেজ-লাইম',
    lightHex: '#3f6212',
    darkHex: '#d2f885',
    swatchHex: '#d2f885',
  },
  {
    id: 'emerald',
    labelEn: 'Emerald',
    labelBn: 'এমেরাল্ড সবুজ',
    lightHex: '#059669',
    darkHex: '#10b981',
    swatchHex: '#10b981',
  },
  {
    id: 'violet',
    labelEn: 'Violet',
    labelBn: 'বেগুনি (Violet)',
    lightHex: '#7c3aed',
    darkHex: '#7c3aed',
    swatchHex: '#7c3aed',
  },
  {
    id: 'rose',
    labelEn: 'Rose',
    labelBn: 'রোজ লাল',
    lightHex: '#e11d48',
    darkHex: '#e11d48',
    swatchHex: '#e11d48',
  },
  {
    id: 'amber',
    labelEn: 'Amber',
    labelBn: 'সোনালী আম্বার',
    lightHex: '#d97706',
    darkHex: '#f59e0b',
    swatchHex: '#f59e0b',
  },
  {
    id: 'cyan',
    labelEn: 'Ocean Cyan',
    labelBn: 'আকাশি সায়ান',
    lightHex: '#0891b2',
    darkHex: '#06b6d4',
    swatchHex: '#06b6d4',
  },
  {
    id: 'indigo',
    labelEn: 'Deep Indigo',
    labelBn: 'ইন্ডিগো',
    lightHex: '#4f46e5',
    darkHex: '#6366f1',
    swatchHex: '#6366f1',
  },
];

const ACCENT_STORAGE_KEY = 'kl_accent_theme_v1';

export const DEFAULT_ACCENT_THEME: AccentThemeConfig = {
  presetId: 'classic-blue',
  customHex: '#2563eb',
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

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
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

export interface ResolvedAccentPalette {
  bg: string;
  hover: string;
  fg: string;
  mutedFg: string;
  subtleBg: string;
  subtleBorder: string;
  textOnCanvas: string;
  softBg: string;
  softBorder: string;
}

export function resolveAccentPalette(
  config: AccentThemeConfig,
  isDark: boolean
): ResolvedAccentPalette {
  const preset =
    config.presetId === 'custom'
      ? null
      : ACCENT_PRESETS.find((p) => p.id === config.presetId) || ACCENT_PRESETS[0];

  const baseHex = preset ? (isDark ? preset.darkHex : preset.lightHex) : normalizeHex(config.customHex);
  const lum = relativeLuminance(baseHex);
  const isLightFill = lum > 0.44;

  const fg = isLightFill ? '#162010' : '#ffffff';
  const mutedFg = isLightFill ? 'rgba(22, 32, 16, 0.76)' : 'rgba(255, 255, 255, 0.80)';
  const subtleBg = isLightFill ? 'rgba(22, 32, 16, 0.09)' : 'rgba(255, 255, 255, 0.14)';
  const subtleBorder = isLightFill ? 'rgba(22, 32, 16, 0.18)' : 'rgba(255, 255, 255, 0.22)';
  const hover = isLightFill ? mixHex(baseHex, '#ffffff', 0.16) : mixHex(baseHex, '#000000', 0.14);

  const { r, g, b } = hexToRgb(baseHex);
  const textOnCanvas = isDark
    ? lum < 0.25
      ? mixHex(baseHex, '#ffffff', 0.42)
      : baseHex
    : lum > 0.48
    ? mixHex(baseHex, '#000000', 0.42)
    : baseHex;

  return {
    bg: baseHex,
    hover,
    fg,
    mutedFg,
    subtleBg,
    subtleBorder,
    textOnCanvas,
    softBg: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.18 : 0.12})`,
    softBorder: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.36 : 0.28})`,
  };
}

export function loadAccentTheme(): AccentThemeConfig {
  if (typeof window === 'undefined') return DEFAULT_ACCENT_THEME;
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (!raw) return DEFAULT_ACCENT_THEME;
    const parsed = JSON.parse(raw) as Partial<AccentThemeConfig>;
    if (parsed.presetId === 'custom') {
      return { presetId: 'custom', customHex: normalizeHex(parsed.customHex) };
    }
    if (parsed.presetId && ACCENT_PRESETS.some((p) => p.id === parsed.presetId)) {
      return {
        presetId: parsed.presetId as AccentPresetId,
        customHex: normalizeHex(parsed.customHex),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_ACCENT_THEME;
}

export function saveAccentTheme(config: AccentThemeConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      ACCENT_STORAGE_KEY,
      JSON.stringify({
        presetId: config.presetId,
        customHex: normalizeHex(config.customHex),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function applyAccentCssVariables(config: AccentThemeConfig, isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const palette = resolveAccentPalette(config, isDark);
  const root = document.documentElement.style;
  root.setProperty('--looply-accent', palette.bg);
  root.setProperty('--looply-accent-hover', palette.hover);
  root.setProperty('--looply-accent-fg', palette.fg);
  root.setProperty('--looply-accent-text', palette.textOnCanvas);
  root.setProperty('--looply-accent-soft', palette.softBg);
  root.setProperty('--looply-accent-border', palette.softBorder);
  root.setProperty('--looply-bubble-bg', palette.bg);
  root.setProperty('--looply-bubble-fg', palette.fg);
  root.setProperty('--looply-bubble-muted', palette.mutedFg);
  root.setProperty('--looply-bubble-subtle', palette.subtleBg);
  root.setProperty('--looply-bubble-subtle-border', palette.subtleBorder);
}
