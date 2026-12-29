import { describe, expect, it } from 'vitest';
import {
  fitShape, kindOf, moveArea, pixelArea, PRESETS, resizeArea, shapeOf, startFraming, turnedSize, withPaperTurned, withPreset, withTurn,
  type Area, type Framing, type Preset, type Pull, type Size,
} from '../src/crop';

const WIDE: Size = [4000, 3000];
const PULLS: [Pull, Pull][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const ALL = Object.values(PRESETS).flat() as Preset[];

function expectInside([width, height]: Size, { x, y, w, h }: Area, what: string): void {
  expect(Math.min(x, y), what).toBeGreaterThan(-1e-6);
  expect(Math.min(w, h), what).toBeGreaterThan(0);
  expect(x + w, what).toBeLessThan(width + 1e-6);
  expect(y + h, what).toBeLessThan(height + 1e-6);
}

describe('fitShape', () => {
  it('takes the largest area and keeps its middle where it was', () => {
    expect(fitShape(WIDE, { x: 1500, y: 1000, w: 1000, h: 1000 }, 1)).toEqual({ x: 500, y: 0, w: 3000, h: 3000 });
  });

  it('stays inside the photo when the middle was near an edge', () => {
    expect(fitShape(WIDE, { x: 3500, y: 0, w: 500, h: 500 }, 1)).toEqual({ x: 1000, y: 0, w: 3000, h: 3000 });
  });
});

describe('moveArea', () => {
  it('stops at the edges without changing size', () => {
    const area = { x: 100, y: 100, w: 1000, h: 500 };
    expect(moveArea(WIDE, area, 50, -50)).toEqual({ x: 150, y: 50, w: 1000, h: 500 });
    expect(moveArea(WIDE, area, 9999, 9999)).toEqual({ x: 3000, y: 2500, w: 1000, h: 500 });
    expect(moveArea(WIDE, area, -9999, -9999)).toEqual({ x: 0, y: 0, w: 1000, h: 500 });
  });
});

describe('resizeArea', () => {
  const area = { x: 1000, y: 1000, w: 1000, h: 1000 };

  it('moves only the side that is pulled', () => {
    expect(resizeArea(WIDE, area, [1, 0], 200, 999, null)).toEqual({ x: 1000, y: 1000, w: 1200, h: 1000 });
    expect(resizeArea(WIDE, area, [-1, -1], -100, 200, null)).toEqual({ x: 900, y: 1200, w: 1100, h: 800 });
  });

  it('keeps a shape, growing evenly to both sides from an edge', () => {
    expect(resizeArea(WIDE, area, [1, 1], 200, 0, 1)).toEqual({ x: 1000, y: 1000, w: 1200, h: 1200 });
    expect(resizeArea(WIDE, area, [1, 0], 200, 0, 1)).toEqual({ x: 1000, y: 900, w: 1200, h: 1200 });
  });

  it('never leaves the photo, turns inside out or loses the shape, however far a handle is pulled', () => {
    for (const size of [WIDE, [3000, 4000], [48, 32], [5000, 200]] as Size[]) {
      for (const preset of ALL) {
        const shape = shapeOf(preset, size, false);
        const start = withPreset(size, startFraming(size), preset).area;
        // From the largest area and from a small one at the side.
        const small = resizeArea(size, start, [1, 1], -1e5, -1e5, shape);
        for (const from of [start, small, moveArea(size, small, 1e5, 1e5)]) {
          for (const pull of PULLS) {
            for (const [right, down] of [[1e5, 1e5], [-1e5, -1e5], [1e5, -1e5], [-1e5, 1e5], [3, 2]] as const) {
              const next = resizeArea(size, from, pull, right, down, shape);
              const what = `${size} ${preset} ${pull} ${right} ${down}`;
              expectInside(size, next, what);
              if (shape) expect(next.w / next.h / shape, what).toBeCloseTo(1, 6);
            }
          }
        }
      }
    }
  });
});

describe('presets', () => {
  it('fit inside photos of any shape', () => {
    for (const size of [WIDE, [3000, 4000], [48, 32], [1, 1], [5000, 200]] as Size[]) {
      for (const preset of ALL) expectInside(size, withPreset(size, startFraming(size), preset).area, `${size} ${preset}`);
    }
  });

  it('belong to a kind', () => {
    expect(kindOf('own')).toBe('free');
    expect(kindOf('story')).toBe('social');
    expect(kindOf('a4')).toBe('print');
  });

  it('lay the paper the way the photo lies until the user turns it', () => {
    const upright = withPreset([3000, 4000], startFraming([3000, 4000]), '10x15');
    expect(upright.area.w / upright.area.h).toBeCloseTo(10 / 15);
    const turned = withPaperTurned([3000, 4000], upright);
    expect(turned.area.w / turned.area.h).toBeCloseTo(15 / 10);
    expect(withPreset([3000, 4000], turned, 'a4').upright).toBe(false);
  });

  it('leave the area alone when any shape will do', () => {
    const square = withPreset(WIDE, startFraming(WIDE), 'profile');
    expect(withPreset(WIDE, square, 'free').area).toEqual(square.area);
  });
});

describe('sizes for documents and typed ones', () => {
  const size: Size = [4000, 3000];
  const start = startFraming(size);

  it('stand the way they are named, whichever way the photo lies', () => {
    for (const [preset, shape] of [['id', 5 / 6], ['schengen', 35 / 45], ['us', 1], ['cm:4.5x6', 0.75], ['cm:6x4.5', 4 / 3]] as const) {
      for (const turns of [0, 1]) {
        const { area } = withPreset(size, { ...start, turns }, preset);
        expect(area.w / area.h).toBeCloseTo(shape, 6);
      }
    }
  });

  it('are fitted again after a turn', () => {
    const { area } = withTurn(size, withPreset(size, start, 'id'), true);
    expect(area.w / area.h).toBeCloseTo(5 / 6, 6);
  });

  it('are in a group', () => {
    expect(['id', 'us', 'cm:2x3', 'a4'].map((preset) => kindOf(preset as Preset))).toEqual(['document', 'document', 'print', 'print']);
  });
});

describe('withTurn', () => {
  const placed = (preset: Preset): Framing =>
    ({ ...withPreset(WIDE, startFraming(WIDE), preset), ...(preset === 'free' && { area: { x: 100, y: 200, w: 1000, h: 500 } }) });

  it('keeps the same part of the photo', () => {
    expect(withTurn(WIDE, placed('free'), true).area).toEqual({ x: 2300, y: 100, w: 500, h: 1000 });
    expect(withTurn(WIDE, placed('free'), false).area).toEqual({ x: 200, y: 2900, w: 500, h: 1000 });
  });

  it('is undone by turning back, and by four turns', () => {
    // Fractions can differ in the last digit.
    const whole = (framing: Framing) => ({ ...framing, area: pixelArea(turnedSize(WIDE, framing.turns), framing.area) });
    for (const preset of ['free', 'own', 'profile', '10x15'] as Preset[]) {
      const start = placed(preset);
      expect(whole(withTurn(WIDE, withTurn(WIDE, start, true), false)), preset).toEqual(whole(start));
      expect(whole([1, 2, 3, 4].reduce((framing) => withTurn(WIDE, framing, true), start)), preset).toEqual(whole(start));
    }
  });

  it('keeps upright shapes upright', () => {
    const story = withTurn(WIDE, placed('story'), true);
    expect(story.area.w / story.area.h).toBeCloseTo(9 / 16);
    expectInside(turnedSize(WIDE, 1), story.area, 'story');
  });
});

describe('pixelArea', () => {
  it('gives whole pixels inside the photo', () => {
    expect(pixelArea(WIDE, { x: 0.4, y: 10.6, w: 99.5, h: 2989.5 })).toEqual({ x: 0, y: 10, w: 100, h: 2990 });
    expect(pixelArea([5, 5], { x: 4.8, y: 4.8, w: 0.2, h: 0.2 })).toEqual({ x: 4, y: 4, w: 1, h: 1 });
  });
});
