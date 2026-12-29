import { describe, expect, it } from 'vitest';
import { withPreset, withTurn, type Size } from '../src/crop';
import { editMatrix, isEdited } from '../src/edit';
import {
  isCorrected, isCropped, lostToAngle, startLook, toEdit, withAngle, withMirror, withoutCorrections, withoutCrop, type Look,
} from '../src/look';

const WIDE: Size = [4000, 3000];
const part: Look = { ...startLook(WIDE), area: { x: 400, y: 300, w: 1000, h: 600 } };
/** The part of the photo that is seen, by its corners, whatever way it is turned. */
const seen = (look: Look) => {
  const [a, b, c, d, e, f] = editMatrix(WIDE, toEdit(look));
  const { w, h } = look.area;
  const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [
    Math.round((d * (x! - e) - c * (y! - f)) / (a * d - b * c)), Math.round((a * (y! - f) - b * (x! - e)) / (a * d - b * c))]);
  return corners.map(String).sort();
};

describe('a look', () => {
  it('starts with the whole photo and changes nothing', () => {
    const start = startLook(WIDE);
    expect(isEdited(WIDE, toEdit(start))).toBe(false);
    expect([isCropped(WIDE, start), isCorrected(start)]).toEqual([false, false]);
    expect(isCropped(WIDE, part)).toBe(true);
  });

  it('counts what straightening costs apart from the crop', () => {
    const leaning = withAngle(startLook(WIDE), 5);
    expect([isCropped(WIDE, leaning), isCorrected(leaning)]).toEqual([false, true]);
    expect(lostToAngle(WIDE, leaning)).toBeCloseTo(0.193, 3);
    expect(lostToAngle(WIDE, startLook(WIDE))).toBe(0);
  });

  it('keeps the same part when it is mirrored or turned', () => {
    for (const look of [withMirror(WIDE, part), withTurn(WIDE, part, true), withMirror(WIDE, withTurn(WIDE, part, false))]) {
      expect(seen(look)).toEqual(seen(part));
    }
  });

  it('is the same again after mirroring twice', () => {
    const look = withAngle(withTurn(WIDE, part, true), 3.3);
    expect(withMirror(WIDE, withMirror(WIDE, look))).toEqual(look);
    expect(withMirror(WIDE, look)).toMatchObject({ flip: true, turns: 3, angle: -3.3 });
  });

  it('limits the angle and has no minus zero', () => {
    expect(withAngle(part, 99).angle).toBe(15);
    expect(withAngle(part, -99).angle).toBe(-15);
    expect(withAngle(part, 1.26).angle).toBe(1.3);
    expect(Object.is(withAngle(part, -0.01).angle, 0)).toBe(true);
    expect(Object.is(withMirror(WIDE, part).angle, 0)).toBe(true);
  });

  it('takes corrections back without losing the crop', () => {
    for (const turns of [0, 1, 2, 3]) {
      let look = part;
      for (let i = 0; i < turns; i++) look = withTurn(WIDE, look, true);
      for (const messy of [look, withMirror(WIDE, look), withAngle(withMirror(WIDE, look), 7)]) {
        expect(withoutCorrections(WIDE, messy)).toEqual(part);
      }
    }
    expect(withoutCorrections(WIDE, withAngle(withTurn(WIDE, startLook(WIDE), true), 4))).toEqual(startLook(WIDE));
  });

  it('takes the crop back without losing the corrections', () => {
    const look = withAngle(withMirror(WIDE, withTurn(WIDE, withPreset(WIDE, part, 'post'), true)), 2);
    const next = withoutCrop(WIDE, look);
    expect(next).toMatchObject({ preset: 'free', turns: 3, flip: true, angle: 2, area: { x: 0, y: 0, w: 3000, h: 4000 } });
    expect(isCropped(WIDE, next)).toBe(false);
  });
});
