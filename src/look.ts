import type { Cover } from './cover';
import { fitShape, isPaper, shapeOf, turnedSize, withTurn, type Framing, type Size } from './crop';
import { cutsPart, editedSize, MAX_ANGLE, NO_EDIT, type Edit } from './edit';
import { NO_LIGHT, type Light, type LightPart } from './light';

/** What the user has chosen for how one photo looks: the cut with its shape, the corrections, and what is covered. */
export interface Look extends Framing {
  flip: boolean;
  angle: number;
  light: Light;
  covers: readonly Cover[];
}

const whole = (size: Size, turns: number): Framing['area'] => {
  const [w, h] = turnedSize(size, turns);
  return { x: 0, y: 0, w, h };
};

export const startLook = (size: Size): Look => (
  { preset: 'free', turns: 0, upright: size[1] > size[0], area: whole(size, 0), flip: false, angle: 0, light: NO_LIGHT, covers: [] });

export const toEdit = ({ flip, turns, angle, area, light, covers }: Look): Edit => ({ flip, turns, angle, crop: area, light, covers });

export const sameLook = (a: Look, b: Look) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the crop leaves anything out, apart from what straightening costs. */
export const isCropped = (size: Size, look: Look) => cutsPart(size, toEdit(look));

/** Whether it was straightened, turned or mirrored. */
export const isCorrected = ({ flip, turns, angle }: Look) => flip || turns !== 0 || angle !== 0;

/** Mirrors what is on the screen, so a photo that leans or lies on its side does so the other way. */
export function withMirror(size: Size, look: Look): Look {
  const { area, turns, angle, flip } = look;
  const [width] = turnedSize(size, turns);
  return { ...look, flip: !flip, turns: (4 - turns) % 4, angle: -angle || 0, area: { ...area, x: width - area.x - area.w } };
}

/** Sets the fine turning in tenths of a degree. */
export const withAngle = (look: Look, angle: number): Look =>
  ({ ...look, angle: Math.max(-MAX_ANGLE, Math.min(Math.round(angle * 10) / 10, MAX_ANGLE)) || 0 });

export const withLight = (look: Look, part: LightPart, value: number): Look =>
  ({ ...look, light: { ...look.light, [part]: Math.max(-100, Math.min(Math.round(value), 100)) || 0 } });

export const withoutCrop = (size: Size, look: Look): Look => ({ ...look, preset: 'free', area: whole(size, look.turns) });

/** Whether a shape was picked or a part cut off, so there is something that other photos could get as well. */
export const hasCrop = (size: Size, look: Look) => look.preset !== 'free' || isCropped(size, look);

const stands = ([width, height]: Size) => height > width;

/**
 * Cuts a photo the way another one is cut: the same shape, as large and as far to a side as the photo's own size allows.
 * How the photo itself is turned stays.
 */
export function withCropOf(size: Size, look: Look, modelSize: Size, model: Look): Look {
  const { preset, area } = model;
  const [turned, modelTurned] = [turnedSize(size, look.turns), turnedSize(modelSize, model.turns)];
  // Paper that lies the way its photo does lies that way on every photo.
  const upright = isPaper(preset) && stands(modelTurned) !== model.upright ? !stands(turned) : stands(turned);
  const largest = (within: Size, stood: boolean) => {
    const all = { x: 0, y: 0, w: within[0], h: within[1] };
    const shape = shapeOf(preset, within, stood);
    return shape ? fitShape(within, all, shape) : all;
  };
  const [mine, its] = [largest(turned, upright), largest(modelTurned, model.upright)];
  const [w, h] = [(mine.w * area.w) / its.w, (mine.h * area.h) / its.h];
  const place = (room: number, at: number, itsRoom: number) => (itsRoom > 0.5 ? (room * at) / itsRoom : room / 2);
  return {
    ...look, preset, upright,
    area: { x: place(turned[0] - w, area.x, modelTurned[0] - area.w), y: place(turned[1] - h, area.y, modelTurned[1] - area.h), w, h },
  };
}

/** Whether two looks cut out the same shape and size, wherever on the photo; with `place`, also at the same spot. */
export function sameCrop(a: Look, b: Look, place = false): boolean {
  const near = (side: keyof Look['area']) => Math.abs(a.area[side] - b.area[side]) <= 0.5;
  return a.preset === b.preset && (!isPaper(a.preset) || a.upright === b.upright) && near('w') && near('h') && (!place || (near('x') && near('y')));
}

/** Takes the corrections back; the cut stays on the same part of the photo. */
export function withoutCorrections(size: Size, look: Look): Look {
  if (!isCropped(size, look)) return { ...startLook(size), preset: look.preset, light: look.light, covers: look.covers };
  let next = withAngle(look, 0);
  if (next.flip) next = withMirror(size, next);
  while (next.turns) next = withTurn(size, next, next.turns > 2);
  return next;
}

/** How much of the picture straightening cuts off, between 0 and 1. */
export function lostToAngle(size: Size, { turns, angle }: Look): number {
  const [w, h] = editedSize(size, { ...NO_EDIT, turns, angle });
  return 1 - (w * h) / (size[0] * size[1]);
}
