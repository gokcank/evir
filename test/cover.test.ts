import { describe, expect, it } from 'vitest';
import { averagePatches, boxOnPhoto, drawnBox, isInPicture, moveBox, resizeBox, seenBox, type Box, type Cover } from '../src/cover';
import { withTurn, type Size } from '../src/crop';
import { isEdited, isReshaped } from '../src/edit';
import { startLook, toEdit, withAngle, withCropOf, withMirror, withoutCorrections, withoutCrop, type Look } from '../src/look';

const WIDE: Size = [4000, 3000];
const box = (parts: Partial<Box> = {}): Box => ({ x: 1000, y: 800, w: 400, h: 100, angle: 0, ...parts });
const cover: Cover = { ...box(), kind: 'black' };
const start: Look = { ...startLook(WIDE), covers: [cover] };
const LOOKS: Record<string, Look> = {
  plain: start,
  cropped: { ...start, area: { x: 300, y: 200, w: 2000, h: 1500 } },
  right: withTurn(WIDE, start, true),
  over: withTurn(WIDE, withTurn(WIDE, start, true), true),
  mirrored: withMirror(WIDE, start),
  leaning: withAngle(start, 7.3),
  all: withAngle(withMirror(WIDE, withTurn(WIDE, { ...start, area: { x: 300, y: 200, w: 2000, h: 1500 } }, false)), -4.2),
};
const close = (a: Box, b: Box) => {
  for (const side of ['x', 'y', 'w', 'h', 'angle'] as const) expect(a[side], side).toBeCloseTo(b[side], 1);
};

describe('a covered part', () => {
  it.each(Object.keys(LOOKS))('is found again on the photo: %s', (name) => {
    const edit = toEdit(LOOKS[name]!);
    close(boxOnPhoto(WIDE, edit, seenBox(WIDE, edit, cover)), cover);
    close(seenBox(WIDE, edit, boxOnPhoto(WIDE, edit, box())), box());
  });

  it('goes along when the photo is turned, mirrored, straightened or cut', () => {
    close(seenBox(WIDE, toEdit(LOOKS.right!), cover), box({ x: 2200, y: 1000, w: 100, h: 400 }));
    close(seenBox(WIDE, toEdit(LOOKS.mirrored!), cover), box({ x: 3000 }));
    close(seenBox(WIDE, toEdit(LOOKS.cropped!), cover), box({ x: 700, y: 600 }));
    expect(seenBox(WIDE, toEdit(LOOKS.leaning!), cover).angle).toBe(7.3);
    expect(seenBox(WIDE, toEdit(LOOKS.all!), cover).angle).toBe(-4.2);
  });

  it('drawn on a straightened photo leans once that is taken back', () => {
    const drawn = boxOnPhoto(WIDE, toEdit(LOOKS.leaning!), box());
    expect(drawn.angle).toBe(-7.3);
    expect(seenBox(WIDE, toEdit(start), drawn).angle).toBe(-7.3);
  });

  it('is a change that leaves the rest of the picture where it is', () => {
    expect([isEdited(WIDE, toEdit(start)), isReshaped(WIDE, toEdit(start))]).toEqual([true, false]);
  });

  it('is never lost with another choice', () => {
    for (const look of Object.values(LOOKS)) {
      for (const next of [withoutCorrections(WIDE, look), withoutCrop(WIDE, look), withCropOf(WIDE, look, WIDE, LOOKS.cropped!)]) expect(next.covers).toEqual([cover]);
    }
  });

  it('counts only where it can be seen', () => {
    const small = { ...start, area: { x: 0, y: 0, w: 700, h: 700 } };
    expect([isInPicture(WIDE, toEdit(start), cover), isInPicture(WIDE, toEdit(small), cover)]).toEqual([true, false]);
    expect(isInPicture(WIDE, toEdit({ ...small, area: { ...small.area, w: 810, h: 760 } }), cover)).toBe(true);
  });
});

describe('drawing', () => {
  it('takes any two corners and stays inside the photo', () => {
    expect(drawnBox(WIDE, [500, 900], [100, 300])).toEqual(box({ x: 300, y: 600, w: 400, h: 600 }));
    expect(drawnBox(WIDE, [3000, 2000], [9000, 9000])).toEqual(box({ x: 3500, y: 2500, w: 1000, h: 1000 }));
  });

  it('makes a line thick enough for the text under it', () => {
    expect(drawnBox(WIDE, [100, 500], [900, 500]).h).toBeCloseTo(133, 0);
  });

  it('moves and pulls a part', () => {
    expect(moveBox(WIDE, box(), 100, -9000)).toMatchObject({ x: 1100, y: 0 });
    expect(resizeBox(WIDE, box(), [1, 1], 100, 60)).toEqual(box({ x: 1050, y: 830, w: 500, h: 160 }));
    expect(resizeBox(WIDE, box(), [-1, -1], 1000, 0)).toMatchObject({ x: 1180, w: 40, h: 100 });
    expect(resizeBox(WIDE, box(), [0, 1], 500, 20)).toEqual(box({ y: 810, h: 120 }));
  });

  it('keeps the opposite corner in place on a slant', () => {
    const corner = ({ x, y, w, h, angle }: Box, across: number, along: number) => {
      const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
      return [x + (across * w * cos - along * h * sin) / 2, y + (across * w * sin + along * h * cos) / 2];
    };
    const before = box({ angle: 12 });
    const after = resizeBox(WIDE, before, [1, -1], 80, -30);
    corner(after, -1, 1).forEach((value, i) => expect(value).toBeCloseTo(corner(before, -1, 1)[i]!, 6));
    corner(after, 1, -1).forEach((value, i) => expect(value).toBeCloseTo(corner(before, 1, -1)[i]! + [80, -30][i]!, 6));
  });
});

describe('blurring', () => {
  const patch = (paint: (i: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: 64 }, (_, i) => paint(i)).flat());

  it('leaves nothing but the average', () => {
    const stripes = averagePatches(patch((i) => (i % 2 ? [255, 0, 0, 255] : [1, 0, 0, 255])), 1, 1);
    const halves = averagePatches(patch((i) => (i < 32 ? [255, 0, 0, 255] : [1, 0, 0, 255])), 1, 1);
    expect([...stripes]).toEqual([128, 0, 0, 255]);
    expect(halves).toEqual(stripes);
  });

  it('does not let the background through and leaves empty points out', () => {
    expect([...averagePatches(patch((i) => (i < 8 ? [90, 60, 30, 255] : [0, 0, 0, 0])), 1, 1)]).toEqual([90, 60, 30, 255]);
    expect([...averagePatches(patch(() => [0, 0, 0, 0]), 1, 1)]).toEqual([255, 255, 255, 255]);
  });
});
