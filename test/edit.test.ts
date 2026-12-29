import { describe, expect, it } from 'vitest';
import type { Size } from '../src/crop';
import { editedSize, editMatrix, isEdited, keptArea, keptScale, MAX_ANGLE, NO_EDIT, type Edit } from '../src/edit';

const WIDE: Size = [40, 30];
const edit = (parts: Partial<Edit>): Edit => ({ ...NO_EDIT, ...parts });
/** Where the middle of one pixel of the photo ends up. */
const lands = (size: Size, change: Edit, x: number, y: number) => {
  const [a, b, c, d, e, f] = editMatrix(size, change);
  return [a * (x + 0.5) + c * (y + 0.5) + e - 0.5, b * (x + 0.5) + d * (y + 0.5) + f - 0.5];
};
/** The spot of the photo that is seen at a place of the new picture. */
const seen = (size: Size, change: Edit, x: number, y: number) => {
  const [a, b, c, d, e, f] = editMatrix(size, change);
  const whole = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / whole, (a * (y - f) - b * (x - e)) / whole];
};

describe('turning and mirroring', () => {
  it('moves whole pixels, in odd sizes too', () => {
    expect(lands([5, 3], edit({ turns: 0 }), 0, 0)).toEqual([0, 0]);
    expect(lands([5, 3], edit({ turns: 1 }), 0, 0)).toEqual([2, 0]);
    expect(lands([5, 3], edit({ turns: 2 }), 0, 0)).toEqual([4, 2]);
    expect(lands([5, 3], edit({ turns: 3 }), 0, 0)).toEqual([0, 4]);
    expect(lands([5, 3], edit({ flip: true }), 0, 0)).toEqual([4, 0]);
  });

  it('mirrors before it turns', () => {
    // The upper left corner goes to the upper right, and from there with a turn to the lower right.
    expect(lands([5, 3], edit({ flip: true, turns: 1 }), 0, 0)).toEqual([2, 4]);
  });

  it('counts the kept part from the turned photo', () => {
    const change = edit({ turns: 1, crop: { x: 10, y: 5, w: 12, h: 20 } });
    expect(editedSize(WIDE, change)).toEqual([12, 20]);
    // Pixel (5, 19) of the photo is at (10, 5) after the turn.
    expect(lands(WIDE, change, 5, 19)).toEqual([0, 0]);
  });
});

describe('straightening', () => {
  const sizes: Size[] = [[4000, 3000], [3000, 4000], [4000, 500], [997, 991], [30, 20]];

  it('never leaves an empty corner and wastes little', () => {
    for (const size of sizes) {
      for (const turns of [0, 1, 2, 3]) {
        for (const angle of [-MAX_ANGLE, -3.7, -0.1, 0.1, 1, 8.3, MAX_ANGLE]) {
          for (const flip of [false, true]) {
            const change = edit({ turns, angle, flip });
            const [w, h] = editedSize(size, change);
            const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => seen(size, change, x!, y!));
            for (const [x, y] of corners) {
              expect(Math.min(x!, y!, size[0] - x!, size[1] - y!), JSON.stringify({ size, change })).toBeGreaterThan(0.4);
            }
            expect(Math.min(...corners.flatMap(([x, y]) => [x!, y!, size[0] - x!, size[1] - y!]))).toBeLessThan(3);
          }
        }
      }
    }
  });

  it('keeps the scale and the middle', () => {
    const change = edit({ angle: 5 });
    const [a, b] = editMatrix([4000, 3000], change);
    expect(Math.hypot(a, b)).toBeCloseTo(1, 10);
    const [w, h] = editedSize([4000, 3000], change);
    const [x, y] = seen([4000, 3000], change, w / 2, h / 2);
    expect(Math.hypot(x! - 2000, y! - 1500)).toBeLessThan(1);
    expect(w / h).toBeCloseTo(4 / 3, 2);
    expect(keptScale([4000, 3000], 0)).toBe(1);
    expect(keptScale([4000, 3000], -5)).toBe(keptScale([4000, 3000], 5));
  });

  it('turns to the right for angles above 0', () => {
    expect(editMatrix(WIDE, edit({ angle: 10 }))[1]).toBeGreaterThan(0);
  });

  it('takes the kept part from what is left of the photo', () => {
    const size: Size = [4000, 3000];
    const half = keptArea(size, edit({ angle: 6, crop: { x: 2000, y: 0, w: 2000, h: 3000 } }));
    const whole = keptArea(size, edit({ angle: 6 }));
    expect(half.w * 2).toBeCloseTo(whole.w, -1);
    expect(half.x + half.w).toBeLessThanOrEqual(whole.w);
    expect(half.h).toBe(whole.h);
  });

  it('copes with the smallest photos', () => {
    for (const size of [[1, 1], [1, 5000], [2, 3]] as Size[]) {
      const [w, h] = editedSize(size, edit({ angle: MAX_ANGLE }));
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(1);
      expect(editMatrix(size, edit({ angle: MAX_ANGLE })).every(Number.isFinite)).toBe(true);
    }
  });
});

describe('isEdited', () => {
  it('sees through choices that change nothing', () => {
    expect(isEdited(WIDE, NO_EDIT)).toBe(false);
    expect(isEdited(WIDE, edit({ crop: { x: 0, y: 0, w: 40, h: 30 } }))).toBe(false);
    expect(isEdited(WIDE, edit({ crop: { x: 0.2, y: 0, w: 39.8, h: 30 } }))).toBe(false);
    for (const change of [{ flip: true }, { turns: 2 }, { angle: 0.1 }, { crop: { x: 1, y: 0, w: 39, h: 30 } }]) {
      expect(isEdited(WIDE, edit(change)), JSON.stringify(change)).toBe(true);
    }
  });
});
