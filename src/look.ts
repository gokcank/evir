import { turnedSize, withTurn, type Framing, type Size } from './crop';
import { cutsPart, editedSize, MAX_ANGLE, type Edit } from './edit';

/** What the user has chosen for how one photo looks: the cut with its shape, and the corrections. */
export interface Look extends Framing {
  flip: boolean;
  angle: number;
}

const whole = (size: Size, turns: number): Framing['area'] => {
  const [w, h] = turnedSize(size, turns);
  return { x: 0, y: 0, w, h };
};

export const startLook = (size: Size): Look => (
  { preset: 'free', turns: 0, upright: size[1] > size[0], area: whole(size, 0), flip: false, angle: 0 });

export const toEdit = ({ flip, turns, angle, area }: Look): Edit => ({ flip, turns, angle, crop: area });

export const sameLook = (a: Look, b: Look) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the crop leaves anything out, apart from what straightening costs. */
export const isCropped = (size: Size, look: Look) => cutsPart(size, toEdit(look));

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

export const withoutCrop = (size: Size, look: Look): Look => ({ ...look, preset: 'free', area: whole(size, look.turns) });

/** Takes the corrections back; the cut stays on the same part of the photo. */
export function withoutCorrections(size: Size, look: Look): Look {
  if (!isCropped(size, look)) return { ...startLook(size), preset: look.preset };
  let next = withAngle(look, 0);
  if (next.flip) next = withMirror(size, next);
  while (next.turns) next = withTurn(size, next, next.turns > 2);
  return next;
}

/** How much of the picture straightening cuts off, between 0 and 1. */
export function lostToAngle(size: Size, { turns, angle }: Look): number {
  const [w, h] = editedSize(size, { flip: false, turns, angle, crop: null });
  return 1 - (w * h) / (size[0] * size[1]);
}
