import type { Limits } from './convert/fit';
import { TYPE_LABELS, type OutputFormat } from './convert/types';
import { isPaper, isPrint, type Preset, type Size } from './crop';
import { editedSize } from './edit';
import { formatSize } from './format';
import { feedCrop } from './frame';
import { goalLimits, MAX_FORM_KB, parseFormKb, type Goal } from './goals';
import type { Lang, MessageKey } from './i18n';
import { startLook, toEdit, type Look } from './look';
import { REMOVE_NOTHING, type Remove } from './metadata/metadata';
import type { Order } from './prepare';
import { mostPixels, paperCrop, printLabel, printSize, printSharpness, type Paper, type PrintSize, type Sharpness } from './print';
import type { Space } from './report';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** A place the photos are for, or one of the two ways to leave their size alone. */
export type Purpose = Goal | 'same' | 'format';

/** What is wanted for all photos alike. How each one looks is kept with the photo. */
export interface Wish {
  purpose: Purpose;
  /** Used when only the type should change. */
  format: OutputFormat;
  web: 'webp' | 'jpg';
  paper: Paper;
  /** As it was typed, so it may be no number at all. */
  kb: string;
  addSpace: boolean;
  space: Space;
  remove: Remove;
}

export const START_WISH: Wish = {
  purpose: 'same', format: 'jpg', web: 'webp', paper: '10x15', kb: '200', addSpace: false, space: 'white', remove: REMOVE_NOTHING,
};

export const sameWish = (a: Wish, b: Wish) => JSON.stringify(a) === JSON.stringify(b);

/** The first screen's way of doing nothing; the choices behind the purposes are kept for later. */
export const isConverting = ({ purpose }: Wish) => purpose !== 'same';

const isGoal = (purpose: Purpose): purpose is Goal => purpose !== 'same' && purpose !== 'format';

/** False while the KB box holds something that cannot be used. */
export const isUsable = ({ purpose, kb }: Wish) => purpose !== 'form' || parseFormKb(kb) !== null;

/** Null leaves the type alone. */
export const wishedFormat = ({ purpose, format, web }: Wish): OutputFormat | null =>
  (purpose === 'same' ? null : purpose === 'format' ? format : purpose === 'website' ? web : 'jpg');

export const wishedLimits = ({ purpose, kb }: Wish, photos: number): Limits =>
  (isGoal(purpose) ? goalLimits(purpose, photos, parseFormKb(kb) ?? MAX_FORM_KB) : {});

/** The size on paper that a photo was cut to, the way it lies. */
function printOf({ preset, upright }: Look): PrintSize | null {
  if (!isPrint(preset)) return null;
  const [width, height] = printSize(preset);
  return isPaper(preset) && !upright ? [height, width] : [width, height];
}

/** Everything for one of `photos` photos. Without a look it stays the way it was chosen. */
export function orderFor(wish: Wish, size: Size, look: Look | null, photos: number): Order {
  const { purpose, addSpace, space, paper, remove } = wish;
  const preset = look?.preset ?? 'free';
  const limits = wishedLimits(wish, photos);
  const most = mostPixels(preset);
  return {
    edit: toEdit(look ?? startLook(size)), format: wishedFormat(wish), remove, print: look && printOf(look),
    limits: Math.max(...size) > most ? { ...limits, maxSide: Math.min(limits.maxSide ?? most, most) } : limits,
    feed: purpose === 'instagram' ? { space: addSpace ? space : null } : null,
    // One that is cut to a size of its own is not going to fill the whole paper.
    paper: purpose === 'print' && !(isPrint(preset) && !isPaper(preset)) ? paper : null,
  };
}

/** One sentence about what the files will be. */
export function planText(t: Translate, lang: Lang, wish: Wish, photos: number): string {
  const { purpose } = wish;
  if (!isGoal(purpose) || !isUsable(wish)) return '';
  if (purpose === 'print') return t('planPrint');
  const { maxSide, maxWidth, maxBytes } = wishedLimits(wish, photos);
  if (maxWidth) return t('planWidth', { n: maxWidth });
  if (maxSide) return t('planSide', { type: TYPE_LABELS[wishedFormat(wish)!], n: maxSide });
  const size = formatSize(maxBytes!, lang);
  if (purpose === 'email' && photos > 1) return t('planEmail', { size, total: formatSize(maxBytes! * photos, lang) });
  return t(photos > 1 ? 'planEach' : 'planOne', { size });
}

const PRINT_COUNTS: Record<Sharpness, MessageKey> = { sharp: 'printSharpCount', soft: 'printSoftCount', blurry: 'printBlurryCount' };
const PRINT_ONE: Record<Sharpness, MessageKey> = { sharp: 'repPrintSharp', soft: 'repPrintSoft', blurry: 'repPrintBlurry' };

/** How the photos will look on that paper. */
export function printText(t: Translate, lang: Lang, paper: Paper, sizes: readonly [number, number][]): string {
  const all = sizes.map((size) => printSharpness(size, paper));
  if (all.length === 1) return `${t(PRINT_ONE[all[0]!], { paper: printLabel(paper, lang) })}.`;
  return (['sharp', 'soft', 'blurry'] as const).map((level) => [level, all.filter((one) => one === level).length] as const)
    .filter(([, n]) => n > 0).map(([level, n]) => t(PRINT_COUNTS[level], { n })).join(' · ');
}

/** Upright photos up to this shape already fill most of the feed. */
const UPRIGHT = 4 / 5;

export interface Advice { preset: Preset; reason: MessageKey; label: string }

/** A cut that would suit the purpose better than the photo as it is now; null when it fits well. */
export function adviseCrop(lang: Lang, { purpose, addSpace, paper }: Wish, size: Size, look: Look): Advice | null {
  if (isPrint(look.preset) && !isPaper(look.preset)) return null; // Cut to a size that it has to keep.
  const [width, height] = editedSize(size, toEdit(look));
  if (purpose === 'print') return paperCrop([width, height], paper) ? { preset: paper, reason: 'tipPrint', label: printLabel(paper, lang) } : null;
  if (purpose !== 'instagram') return null;
  const cut = feedCrop([width, height]);
  if (cut && addSpace) return null;
  if (cut === 'ends') return { preset: 'tallPost', reason: 'tipFeedTall', label: '3:4' };
  // A square was chosen on purpose.
  if (look.preset === 'profile' || width / height <= UPRIGHT * 1.01) return null;
  return { preset: 'post', reason: 'tipFeedWide', label: '4:5' };
}

