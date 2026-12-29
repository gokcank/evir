import { isDocument, isOwnSize, PAPERS, printSize, type OwnSize, type Paper, type Print } from './print';

export type Size = readonly [width: number, height: number];

/** The part of a photo that is kept, in the photo's own pixels. */
export interface Area { x: number; y: number; w: number; h: number }

/** Which way a handle pulls: -1 is left or up, 1 is right or down, 0 leaves that direction alone. */
export type Pull = -1 | 0 | 1;

/** Widths divided by heights. */
const SHAPES = { profile: 1, post: 4 / 5, tallPost: 3 / 4, story: 9 / 16, youtube: 16 / 9 } as const;

export const PRESETS = {
  free: ['free', 'own'],
  social: ['profile', 'post', 'tallPost', 'story', 'youtube'],
  document: ['id', 'schengen', 'us'],
  print: ['10x15', '13x18', 'a4'],
} as const;
export type Kind = keyof typeof PRESETS;
export type Preset = (typeof PRESETS)[Kind][number] | OwnSize;

/** What the user has set up for one photo. */
export interface Framing {
  preset: Preset;
  /** Quarter turns to the right, 0 to 3. */
  turns: number;
  /** Whether the paper stands on its short side. */
  upright: boolean;
  /** Within the turned photo. */
  area: Area;
}

/** Smaller than this part of the short side and the handles would be on top of each other. */
const LEAST = 0.08;

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(value, most));

export const isPaper = (preset: Preset): preset is Paper => preset in PAPERS;

/** Whether it has a size on paper. Only paper can be turned; the others stand the way they are named. */
export const isPrint = (preset: Preset): preset is Print => isPaper(preset) || isDocument(preset) || isOwnSize(preset);

export const kindOf = (preset: Preset): Kind =>
  (isOwnSize(preset) ? 'print' : (Object.keys(PRESETS) as Kind[]).find((kind) => (PRESETS[kind] as readonly Preset[]).includes(preset))!);

export const turnedSize = ([width, height]: Size, turns: number): Size => (turns % 2 ? [height, width] : [width, height]);

/** Width divided by height that has to stay; null when any shape will do. */
export function shapeOf(preset: Preset, [width, height]: Size, upright: boolean): number | null {
  if (preset === 'free') return null;
  if (preset === 'own') return width / height;
  if (!isPrint(preset)) return SHAPES[preset];
  if (!isPaper(preset)) return printSize(preset)[0] / printSize(preset)[1];
  const [short, long] = PAPERS[preset];
  return upright ? short / long : long / short;
}

/** The largest area of a shape, with its middle as close to that of the earlier one as the photo allows. */
export function fitShape([width, height]: Size, { x, y, w, h }: Area, shape: number): Area {
  const wide = Math.min(width, height * shape);
  const high = wide / shape;
  return {
    x: clamp(x + w / 2 - wide / 2, 0, width - wide), y: clamp(y + h / 2 - high / 2, 0, height - high), w: wide, h: high,
  };
}

export function moveArea([width, height]: Size, area: Area, right: number, down: number): Area {
  return { ...area, x: clamp(area.x + right, 0, width - area.w), y: clamp(area.y + down, 0, height - area.h) };
}

/** Pulls one handle by a distance. The opposite side stays put, the shape is kept, and the area never leaves the photo. */
export function resizeArea(
  [width, height]: Size, { x, y, w, h }: Area, [across, along]: readonly [Pull, Pull], right: number, down: number, shape: number | null,
): Area {
  const least = Math.min(width, height) * LEAST;
  const [middleX, middleY] = [x + w / 2, y + h / 2];
  const mostW = across > 0 ? width - x : across < 0 ? x + w : shape ? 2 * Math.min(middleX, width - middleX) : w;
  const mostH = along > 0 ? height - y : along < 0 ? y + h : shape ? 2 * Math.min(middleY, height - middleY) : h;
  let wide = w + across * right;
  let high = h + along * down;
  if (shape) {
    if (!across) wide = high * shape;
    else if (along) wide = Math.max(wide, high * shape);
    wide = Math.min(Math.max(wide, least * Math.max(1, shape)), mostW, mostH * shape);
    high = wide / shape;
  } else {
    wide = across ? clamp(wide, least, mostW) : w;
    high = along ? clamp(high, least, mostH) : h;
  }
  return {
    x: across > 0 ? x : across < 0 ? x + w - wide : middleX - wide / 2,
    y: along > 0 ? y : along < 0 ? y + h - high : middleY - high / 2,
    w: wide, h: high,
  };
}

export function startFraming([width, height]: Size): Framing {
  return {
    preset: 'free', turns: 0, upright: height > width,
    area: { x: width * 0.1, y: height * 0.1, w: width * 0.8, h: height * 0.8 },
  };
}

export function withPreset<F extends Framing>(size: Size, framing: F, preset: Preset): F {
  const turned = turnedSize(size, framing.turns);
  // Paper starts out the way the photo lies, and stays as the user turned it while they compare papers.
  const upright = isPaper(framing.preset) ? framing.upright : turned[1] > turned[0];
  const shape = shapeOf(preset, turned, upright);
  return { ...framing, preset, upright, area: shape ? fitShape(turned, framing.area, shape) : framing.area };
}

export function withPaperTurned<F extends Framing>(size: Size, framing: F): F {
  const turned = turnedSize(size, framing.turns);
  const upright = !framing.upright;
  return { ...framing, upright, area: fitShape(turned, framing.area, shapeOf(framing.preset, turned, upright)!) };
}

/** Turns the photo a quarter with the chosen part on it. A shape that has to stay upright is fitted again. */
export function withTurn<F extends Framing>(size: Size, framing: F, right: boolean): F {
  const [width, height] = turnedSize(size, framing.turns);
  const { x, y, w, h } = framing.area;
  const area = right ? { x: height - y - h, y: x, w: h, h: w } : { x: y, y: width - x - w, w: h, h: w };
  const next = { ...framing, turns: (framing.turns + (right ? 1 : 3)) % 4, upright: !framing.upright, area };
  const shape = shapeOf(next.preset, [height, width], next.upright);
  if (shape && Math.abs(area.w / area.h / shape - 1) > 0.001) next.area = fitShape([height, width], area, shape);
  return next;
}

/** Whole pixels inside the photo; this is what ends up in the file. */
export function pixelArea([width, height]: Size, { x, y, w, h }: Area): Area {
  const wide = clamp(Math.round(w), 1, width);
  const high = clamp(Math.round(h), 1, height);
  return { x: clamp(Math.round(x), 0, width - wide), y: clamp(Math.round(y), 0, height - high), w: wide, h: high };
}
