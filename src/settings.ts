import { LANGS, type Lang } from './i18n';

export const PALETTES = ['murekkep', 'cini', 'kiremit', 'erik', 'altin'] as const;
export const MODES = ['light', 'dark', 'auto'] as const;
export type Palette = (typeof PALETTES)[number];
export type Mode = (typeof MODES)[number];

export interface Settings {
  lang: Lang;
  palette: Palette;
  mode: Mode;
  /** Black + gold opens in dark only the first time it is picked. */
  goldOpened: boolean;
  /** The phone's gallery gave a photo that could not be read, so its file list opens instead. */
  fromFiles: boolean;
}

/** index.html reads the same key before first paint; keep them in step. */
export const STORAGE_KEY = 'evir.settings';

export const langFromBrowser = (languages: readonly string[]): Lang =>
  languages[0]?.toLowerCase().startsWith('tr') ? 'tr' : 'en';

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.find((item) => item === value) ?? fallback;

/** Stored text may be missing, damaged or from another version: every field falls back on its own. */
export function parseSettings(raw: string | null, browserLang: Lang): Settings {
  let stored: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (value && typeof value === 'object') stored = value as Record<string, unknown>;
  } catch {
    // Damaged value: use the defaults.
  }
  return {
    lang: oneOf(LANGS, stored.lang, browserLang),
    palette: oneOf(PALETTES, stored.palette, 'murekkep'),
    mode: oneOf(MODES, stored.mode, 'auto'),
    goldOpened: stored.goldOpened === true,
    fromFiles: stored.fromFiles === true,
  };
}

export function pickPalette(settings: Settings, palette: Palette): Settings {
  const firstGold = palette === 'altin' && !settings.goldOpened;
  return firstGold
    ? { ...settings, palette, mode: 'dark', goldOpened: true }
    : { ...settings, palette };
}

export const resolveTheme = (mode: Mode, systemDark: boolean): 'light' | 'dark' =>
  mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;
