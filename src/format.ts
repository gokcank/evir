import type { FileFormat, InputType } from './convert/types';
import type { Lang } from './i18n';

/** Decimal units, the way phones and upload forms count them. */
export function formatSize(bytes: number, lang: Lang): string {
  const kilobytes = bytes < 1000 ? Math.ceil(bytes / 1000) : Math.round(bytes / 1000); // Never "0 KB" for a real file.
  const [value, unit] = kilobytes < 1000 ? [kilobytes, 'KB'] : [bytes / 1e6, 'MB'];
  const digits = unit === 'MB' && value < 99.95 ? 1 : 0;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(value)} ${unit}`;
}

/** How much the size changed: -0.82 means 82% smaller. */
export const sizeChange = (before: number, after: number) => (before > 0 ? after / before - 1 : 0);

/** Nothing shrinks by 100%, so rounding stops at 99%. */
export const formatPercent = (ratio: number, lang: Lang) =>
  new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(ratio < 0 ? Math.min(-ratio, 0.99) : ratio);

export const formatAngle = (angle: number, lang: Lang) =>
  `${new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(angle)}°`;

/** "+20", "-5" or "0". */
export const formatSigned = (value: number, lang: Lang) => new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' }).format(value);

const splitName = (name: string): [string, string] => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ''];
};

export const outputName = (name: string, format: FileFormat) => `${splitName(name)[0]}.${format}`;

/** Numbers names that are taken; Windows treats upper and lower case as the same. */
export function uniqueNames(names: readonly string[]): string[] {
  const all = new Set(names.map((name) => name.toLowerCase()));
  const used = new Set<string>();
  return names.map((name) => {
    const [base, extension] = splitName(name);
    let unique = name;
    for (let n = 2; used.has(unique.toLowerCase()); n++) {
      const next = `${base} (${n}).${extension}`;
      if (!all.has(next.toLowerCase())) unique = next;
    }
    used.add(unique.toLowerCase());
    return unique;
  });
}

const EXTENSIONS: Record<InputType, readonly string[]> = {
  jpeg: ['jpg', 'jpeg', 'jpe', 'jfif'], png: ['png', 'apng'], webp: ['webp'], avif: ['avif'],
  heic: ['heic', 'heif', 'hif'], gif: ['gif'], bmp: ['bmp', 'dib'], svg: ['svg'],
};

/** The extension when it does not match the content, otherwise null. */
export function wrongExtension(name: string, type: InputType): string | null {
  const extension = splitName(name)[1];
  return extension && !EXTENSIONS[type].includes(extension.toLowerCase()) ? extension : null;
}
