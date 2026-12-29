import type { Lang } from './i18n';

/** Width and height in centimetres. */
export type PrintSize = readonly [width: number, height: number];

/** Paper sizes in centimetres, short side first. */
export const PAPERS = { '10x15': [10, 15], '13x18': [13, 18], a4: [21, 29.7] } as const;
export type Paper = keyof typeof PAPERS;

interface DocumentRule {
  size: PrintSize;
  /** The least and the most that may lie between the chin and the top of the head. */
  face: readonly [least: number, most: number];
  /** From the upper edge to the chin. */
  chin: number;
}

/**
 * Photos for documents, checked in December 2026.
 * - id: the Turkish population office asks for 50 × 60 mm (nvi.gov.tr, "Biyometrik Fotoğraf Özellikleri") and its
 *   instructions for passports and driving licences for a face of 32 to 36 mm.
 * - schengen: 35 × 45 mm with a face of 32 to 36 mm (diplo.de, "Sample photos").
 * - us: 2 × 2 inches with a head of 25 to 35 mm and the eyes 28 to 35 mm above the lower edge (travel.state.gov).
 * Only the heights are rules. The chin is placed so that the eyes end up where the last two want them; for 50 × 60 mm
 * nobody says where, so there it is as if the 35 × 45 mm photo lay in the middle.
 */
export const DOCUMENTS = {
  id: { size: [5, 6], face: [3.2, 3.6], chin: 4.45 },
  schengen: { size: [3.5, 4.5], face: [3.2, 3.6], chin: 3.7 },
  us: { size: [5.1, 5.1], face: [2.5, 3.5], chin: 3.6 },
} as const satisfies Record<string, DocumentRule>;
export type DocumentPhoto = keyof typeof DOCUMENTS;

/** A size that was typed in, such as "cm:4.5x6". */
export type OwnSize = `cm:${number}x${number}`;

/** Everything with a size on paper. */
export type Print = Paper | DocumentPhoto | OwnSize;
export type Sharpness = 'sharp' | 'soft' | 'blurry';

export const isDocument = (name: string): name is DocumentPhoto => Object.hasOwn(DOCUMENTS, name);
export const isOwnSize = (name: string): name is OwnSize => name.startsWith('cm:');
export const ownSize = (width: number, height: number): OwnSize => `cm:${width}x${height}`;

export function printSize(print: Print): PrintSize {
  if (isOwnSize(print)) {
    const [width, height] = print.slice(3).split('x').map(Number);
    return [width!, height!];
  }
  return isDocument(print) ? DOCUMENTS[print].size : PAPERS[print];
}

export const MIN_CM = 1;
export const MAX_CM = 100;

/** Reads centimetres the way people write them, with a comma or a point. */
export function parseCm(text: string): number | null {
  const value = /^\s*\d+([.,]\d{1,2})?\s*$/.test(text) ? Number(text.replace(',', '.')) : NaN;
  return value >= MIN_CM && value <= MAX_CM ? value : null;
}

export const formatCm = (value: number, lang: Lang) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2, useGrouping: false }).format(value);

export function printLabel(print: Print, lang: Lang): string {
  if (print === 'a4') return 'A4';
  return `${printSize(print).map((side) => formatCm(side, lang)).join('\u00a0×\u00a0')}\u00a0cm`;
}

/** Applications on the internet take a photo for the USA only up to this size; on paper it is still 600 dpi. */
const MOST_PIXELS: Partial<Record<string, number>> = { us: 1200 };
export const mostPixels = (preset: string) => MOST_PIXELS[preset] ?? Infinity;

/** Photo labs aim for 300 dots per inch, find 240 to 250 still good, and call 150 the least they accept. */
const SHARP_DPI = 250;
const LEAST_DPI = 150;
const CM_PER_INCH = 2.54;
/** Less than this is lost to trimming anyway. */
const SHAPE_TOLERANCE = 0.01;

/** Dots per inch when the photo fills the whole paper, which is turned to suit the photo. */
export function printDpi(size: [width: number, height: number], print: Print): number {
  const sides = printSize(print);
  return Math.round(Math.min(Math.min(...size) / Math.min(...sides), Math.max(...size) / Math.max(...sides)) * CM_PER_INCH);
}

/** Dots per inch that make a picture exactly that large; null when it has another shape. */
export function dpiAt([width, height]: readonly [width: number, height: number], [wide, high]: PrintSize): number | null {
  const [across, along] = [(width / wide) * CM_PER_INCH, (height / high) * CM_PER_INCH];
  // Whole pixels make small pictures miss the shape by a little.
  if (Math.abs(width - (height * wide) / high) > Math.max(1.5, width * SHAPE_TOLERANCE)) return null;
  return Math.max(1, Math.min(Math.round((across + along) / 2), 0xffff));
}

export function printSharpness(size: [width: number, height: number], print: Print): Sharpness {
  const dpi = printDpi(size, print);
  if (dpi >= SHARP_DPI) return 'sharp';
  return dpi >= LEAST_DPI ? 'soft' : 'blurry';
}

/** Which part is cut off when the photo fills the whole paper; null when the shapes match. */
export function paperCrop([width, height]: [width: number, height: number], paper: Paper): 'ends' | 'sides' | null {
  const [short, long] = PAPERS[paper];
  const difference = (width / height) / (width >= height ? long / short : short / long);
  if (Math.abs(difference - 1) <= SHAPE_TOLERANCE) return null;
  return difference < 1 ? 'ends' : 'sides';
}
