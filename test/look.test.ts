import { describe, expect, it } from 'vitest';
import { withPaperTurned, withPreset, withTurn, type Size } from '../src/crop';
import { editMatrix, isEdited, isReshaped } from '../src/edit';
import {
  hasCrop, isCorrected, isCropped, lostToAngle, sameCrop, startLook, toEdit, withAngle, withCropOf, withLight, withMirror, withoutCorrections, withoutCrop,
  type Look,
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

describe('light and colour of a look', () => {
  const bright = withLight(withLight(startLook(WIDE), 'brightness', 140), 'vibrance', -12.4);

  it('stays within its range, in whole steps', () => {
    expect(bright.light).toEqual({ brightness: 100, contrast: 0, vibrance: -12 });
    expect(Object.is(withLight(bright, 'vibrance', -0.2).light.vibrance, 0)).toBe(true);
  });

  it('counts as an edit but neither as a crop nor as a correction', () => {
    expect([isEdited(WIDE, toEdit(bright)), isReshaped(WIDE, toEdit(bright)), isCropped(WIDE, bright), isCorrected(bright)]).toEqual([true, false, false, false]);
  });

  it('stays when the rest is taken back or given to the photo', () => {
    const turned = withTurn(WIDE, withAngle(bright, 3), true);
    expect(withoutCorrections(WIDE, turned)).toEqual(bright);
    expect(withoutCrop(WIDE, { ...bright, area: part.area }).light).toEqual(bright.light);
    expect(withCropOf(WIDE, bright, WIDE, part)).toEqual({ ...part, light: bright.light });
  });
});

describe('the crop of another photo', () => {
  const TALL: Size = [3000, 4000];
  const SMALL: Size = [2000, 1500];
  const post = withPreset(WIDE, startLook(WIDE), 'post');
  const on = (size: Size, model: Look, look = startLook(size)) => withCropOf(size, look, WIDE, model);

  it('is the very same on a photo of the same size', () => {
    for (const model of [part, post, { ...post, area: { x: 100, y: 200, w: 800, h: 1000 } }]) expect(on(WIDE, model)).toEqual(model);
  });

  it('grows and shrinks with the photo', () => {
    expect(on(SMALL, part).area).toEqual({ x: 200, y: 150, w: 500, h: 300 });
    expect(on(TALL, part).area).toEqual({ x: 300, y: 400, w: 750, h: 800 });
  });

  it('keeps a fixed shape on photos that lie differently, as large as it can be there', () => {
    const { area } = on(TALL, post);
    expect(area).toEqual({ x: 0, y: 125, w: 3000, h: 3750 });
    const half = on(TALL, { ...post, area: { x: 0, y: 0, w: 1200, h: 1500 } }).area;
    expect(half).toEqual({ x: 0, y: 0, w: 1500, h: 1875 });
  });

  it('lays paper the way each photo lies, or across it when that was chosen', () => {
    const paper = withPreset(WIDE, startLook(WIDE), '10x15');
    expect([paper.upright, on(TALL, paper).upright, on(SMALL, paper).upright]).toEqual([false, true, false]);
    const across = withPaperTurned(WIDE, paper);
    expect([across.upright, on(TALL, across).upright, on(SMALL, across).upright]).toEqual([true, false, true]);
    const { w, h } = on(TALL, across).area;
    expect(w / h).toBeCloseTo(1.5, 9);
  });

  it('leaves the corrections of each photo alone', () => {
    const own = withAngle(withMirror(SMALL, withTurn(SMALL, startLook(SMALL), true)), 4);
    const next = on(SMALL, post, own);
    expect(next).toMatchObject({ turns: own.turns, flip: own.flip, angle: own.angle, preset: 'post' });
    expect(next.area.w).toBeLessThanOrEqual(1500);
    expect(next.area.h).toBeLessThanOrEqual(2000);
    expect(next.area.w / next.area.h).toBeCloseTo(0.8, 9);
    expect(withCropOf(WIDE, startLook(WIDE), WIDE, withAngle(part, 9)).angle).toBe(0);
  });

  it('never leaves the photo, whatever the sizes', () => {
    for (const size of [[4000, 1400], [500, 4000], [1, 1], [3000, 3000]] as Size[]) {
      for (const preset of ['own', 'profile', 'tallPost', 'story', 'youtube', '13x18', 'a4'] as const) {
        const model = withPreset(WIDE, { ...part, area: { x: 3000, y: 2000, w: 1000, h: 1000 } }, preset);
        const { x, y, w, h } = on(size, model).area;
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(size[0] + 1e-6);
        expect(y + h).toBeLessThanOrEqual(size[1] + 1e-6);
      }
    }
  });

  it('counts as the same wherever it was moved to', () => {
    const moved = { ...post, area: { ...post.area, x: 0 } };
    expect([sameCrop(post, moved), sameCrop(post, moved, true), sameCrop(post, post, true)]).toEqual([true, false, true]);
    // Seen from the other photo it is the same as well.
    expect(sameCrop(withCropOf(WIDE, startLook(WIDE), TALL, on(TALL, moved)), moved)).toBe(true);
    expect(sameCrop(post, part)).toBe(false);
    expect([hasCrop(WIDE, startLook(WIDE)), hasCrop(WIDE, part), hasCrop(TALL, { ...startLook(TALL), preset: 'tallPost' })]).toEqual([false, true, true]);
  });
});
