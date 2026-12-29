import { describe, expect, it } from 'vitest';
import { applyLight, isLit, NO_LIGHT, toneCurve, type Light } from '../src/light';

const light = (parts: Partial<Light>): Light => ({ ...NO_LIGHT, ...parts });
const after = (pixel: readonly number[], parts: Partial<Light>) => {
  const data = Uint8ClampedArray.from(pixel);
  applyLight(data, light(parts));
  return [...data];
};
const spread = ([r, g, b]: readonly number[]) => Math.max(r!, g!, b!) - Math.min(r!, g!, b!);
const EXTREMES = [-100, -40, 0, 40, 100];

describe('light and colour', () => {
  it('changes nothing in the middle', () => {
    const all = Array.from({ length: 256 }, (_, i) => [i, 255 - i, (i * 7) % 256, 255]).flat();
    expect(after(all, {})).toEqual(all);
    expect([isLit(NO_LIGHT), isLit(light({ vibrance: -1 }))]).toEqual([false, true]);
  });

  it('keeps black, white and the order of all tones', () => {
    for (const brightness of EXTREMES) for (const contrast of EXTREMES) {
      const curve = toneCurve(light({ brightness, contrast }));
      expect(curve[0]).toBeCloseTo(0, 4);
      expect(curve[255]).toBeCloseTo(255, 3);
      expect([...curve].every((tone, i) => i === 0 || tone > curve[i - 1]!)).toBe(true);
    }
  });

  it('brightens and darkens the middle, and the way back is as long', () => {
    const [up, down] = [toneCurve(light({ brightness: 100 })), toneCurve(light({ brightness: -100 }))];
    expect(up[128]).toBeGreaterThan(170);
    expect(down[128]).toBeLessThan(85);
    expect(255 - up[100]!).toBeCloseTo(down[155]!, 3);
  });

  it('parts dark from light with more contrast and leaves the middle', () => {
    const [more, less] = [toneCurve(light({ contrast: 60 })), toneCurve(light({ contrast: -60 }))];
    expect([more[64]! < 60, more[192]! > 196, less[64]! > 68, less[192]! < 188]).toEqual([true, true, true, true]);
    expect((more[127]! + more[128]!) / 2).toBeCloseTo(127.5, 3);
  });

  it('turns the photo grey at the far end and never colours what is grey', () => {
    expect(spread(after([200, 80, 30, 255], { vibrance: -100 }))).toBe(0);
    for (const vibrance of EXTREMES) expect(spread(after([90, 90, 90, 255], { vibrance, brightness: 30 }))).toBe(0);
  });

  it('strengthens pale colours more than strong ones', () => {
    const [pale, strong] = [[140, 120, 110, 255], [230, 60, 40, 255]];
    const gain = (pixel: number[]) => spread(after(pixel, { vibrance: 50 })) / spread(pixel);
    expect(gain(pale)).toBeGreaterThan(1.4);
    expect(gain(strong)).toBeLessThan(1.25);
    expect(gain(strong)).toBeGreaterThanOrEqual(1);
  });

  it('leaves clear parts clear', () => {
    expect(after([10, 200, 90, 0, 10, 200, 90, 128], { brightness: 80, contrast: 20, vibrance: 40 }).filter((_, i) => i % 4 === 3)).toEqual([0, 128]);
  });
});
