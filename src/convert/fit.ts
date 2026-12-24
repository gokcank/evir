import { ConvertError } from './types';

export interface Limits {
  /** Longest side in pixels. */
  maxSide?: number;
  maxWidth?: number;
  maxBytes?: number;
}

export interface Fitted<T> {
  blob: T;
  width: number;
  height: number;
}

const BEST = 0.9;
/** Below this JPG blocks start to show, so the photo is made smaller instead. */
const GOOD = 0.6;
/** Only for limits that even the smallest size cannot meet otherwise. */
const LAST_RESORT = 0.35;
const MIN_SIDE = 320;
const SEARCH_STEPS = 5;

/** How much a photo has to shrink for the pixel limits; never more than 1, so nothing is enlarged. */
const scaleWithin = (width: number, height: number, { maxSide = Infinity, maxWidth = Infinity }: Limits) =>
  Math.min(1, maxSide / Math.max(width, height), maxWidth / width);

const scaled = (width: number, height: number, scale: number) =>
  [width, height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];

export const sizeWithin = (width: number, height: number, limits: Limits) =>
  scaled(width, height, scaleWithin(width, height, limits));

/** Finds the largest and clearest version that stays within the limits. */
export async function fit<T extends { size: number }>(
  width: number,
  height: number,
  limits: Limits,
  encodeAt: (width: number, height: number, quality: number) => Promise<T>,
): Promise<Fitted<T>> {
  const { maxBytes = Infinity } = limits;
  let scale = scaleWithin(width, height, limits);
  const smallest = Math.min(scale, MIN_SIDE / Math.max(width, height));
  const attempt = async (quality: number): Promise<Fitted<T>> => {
    const size = scaled(width, height, scale);
    return { blob: await encodeAt(...size, quality), width: size[0], height: size[1] };
  };

  let best = await attempt(BEST);
  if (best.blob.size <= maxBytes) return best;

  best = await attempt(GOOD);
  while (best.blob.size > maxBytes && scale > smallest) {
    // Bytes follow the number of pixels only roughly, so aim a little lower and look again.
    scale = Math.max(smallest, scale * Math.min(0.9, Math.sqrt(maxBytes / best.blob.size) * 0.97));
    best = await attempt(GOOD);
  }
  let low = GOOD;
  let high = BEST;
  if (best.blob.size > maxBytes) {
    [low, high] = [LAST_RESORT, GOOD];
    best = await attempt(LAST_RESORT);
    if (best.blob.size > maxBytes) throw new ConvertError('cannotFit');
  }

  // Use up the room that is left with better quality.
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const middle = (low + high) / 2;
    const next = await attempt(middle);
    if (next.blob.size <= maxBytes) {
      best = next;
      low = middle;
    } else {
      high = middle;
    }
  }
  return best;
}
