import type { Cover } from './cover';
import { pixelArea, turnedSize, type Area, type Size } from './crop';
import { isLit, NO_LIGHT, type Light } from './light';

/** Everything that changes how one photo looks. The file itself stays as it was; this is applied when a new one is made. */
export interface Edit {
  /** Mirrored left to right, before anything else. */
  flip: boolean;
  /** Quarter turns to the right, 0 to 3. */
  turns: number;
  /** Fine turning in degrees, to the right when above 0. */
  angle: number;
  /** The part to keep, within the turned photo; null keeps all of it. */
  crop: Area | null;
  light: Light;
  /** Parts that are covered before anything else happens. */
  covers: readonly Cover[];
}

export const NO_EDIT: Edit = { flip: false, turns: 0, angle: 0, crop: null, light: NO_LIGHT, covers: [] };

export const MAX_ANGLE = 15;

/** Kept between the new picture and the slanted edge of the photo, where the pixels are half empty. */
const EDGE = 1;

/**
 * How much of its width and height a slanted photo keeps, so that no corner is empty. The rest is cut off all around;
 * nothing is enlarged to make up for it.
 */
export function keptScale([width, height]: Size, angle: number): number {
  if (angle === 0) return 1;
  const slant = (Math.abs(angle) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(slant), Math.sin(slant)];
  const inside = (side: number) => Math.max(side - 2 * EDGE, side / 2);
  return Math.min(inside(width) / (width * cos + height * sin), inside(height) / (width * sin + height * cos));
}

/** The kept part in whole pixels of the new picture, before it is made smaller for any limit. */
export function keptArea(size: Size, { turns, angle, crop }: Edit): Area {
  const [width, height] = turnedSize(size, turns);
  const scale = keptScale([width, height], angle);
  const { x, y, w, h } = crop ?? { x: 0, y: 0, w: width, h: height };
  const whole: Size = [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
  return pixelArea(whole, { x: x * scale, y: y * scale, w: w * scale, h: h * scale });
}

export function editedSize(size: Size, edit: Edit): [width: number, height: number] {
  const { w, h } = keptArea(size, edit);
  return [w, h];
}

/** Whether a part was cut away on purpose, apart from what straightening costs. */
export function cutsPart(size: Size, edit: Edit): boolean {
  const [w, h] = editedSize(size, edit);
  const [width, height] = editedSize(size, { ...edit, crop: null });
  return w < width || h < height;
}

/** Whether parts of the picture end up in another place or go. */
export function isReshaped(size: Size, edit: Edit): boolean {
  if (edit.flip || edit.turns !== 0 || edit.angle !== 0) return true;
  const { w, h } = keptArea(size, edit);
  return w !== size[0] || h !== size[1];
}

/** Whether the picture itself would be any different. */
export const isEdited = (size: Size, edit: Edit) => isLit(edit.light) || edit.covers.length > 0 || isReshaped(size, edit);

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

/** Exact, so that quarter turns move whole pixels. */
const QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Where each pixel of the photo goes in the new picture, in the form that a canvas takes. */
export function editMatrix(size: Size, edit: Edit): Matrix {
  const { turns, angle, flip } = edit;
  const { x, y } = keptArea(size, edit);
  const turned = turnedSize(size, turns);
  const scale = keptScale(turned, angle);
  const slant = (angle * Math.PI) / 180;
  const [quarterCos, quarterSin] = QUARTERS[turns]!;
  const cos = quarterCos * Math.cos(slant) - quarterSin * Math.sin(slant);
  const sin = quarterSin * Math.cos(slant) + quarterCos * Math.sin(slant);
  const [a, b, c, d] = [flip ? -cos : cos, flip ? -sin : sin, -sin, cos];
  // The middle of the photo stays the middle of what is kept of it.
  return [
    a, b, c, d,
    (turned[0] * scale) / 2 - x - (a * size[0] + c * size[1]) / 2,
    (turned[1] * scale) / 2 - y - (b * size[0] + d * size[1]) / 2,
  ];
}
