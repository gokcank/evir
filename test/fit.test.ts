import { describe, expect, it } from 'vitest';
import { fit, sizeWithin, type Limits } from '../src/convert/fit';
import { goalLimits, parseFormKb } from '../src/goals';

/** Behaves like a JPG encoder: bytes grow with pixels and quality, on top of a fixed header. */
function encoder(detail: number) {
  const calls: number[] = [];
  const encode = async (width: number, height: number, quality: number) => {
    const size = Math.round(600 + detail * (width * height) ** 0.95 * quality ** 2);
    calls.push(size);
    return { size, quality };
  };
  return { calls, encode };
}
const run = (width: number, height: number, limits: Limits, detail = 0.5) => {
  const { calls, encode } = encoder(detail);
  return fit(width, height, limits, encode).then((result) => ({ ...result, calls }));
};

describe('fit', () => {
  it('leaves small photos at full size and never enlarges', async () => {
    const result = await run(800, 600, { maxSide: 2048, maxBytes: 1e6 });
    expect([result.width, result.height, result.blob.quality, result.calls.length]).toEqual([800, 600, 0.9, 1]);
  });

  it('limits the longest side in both directions', async () => {
    expect(await run(4032, 3024, { maxSide: 2048 })).toMatchObject({ width: 2048, height: 1536 });
    expect(await run(3024, 4032, { maxSide: 2048 })).toMatchObject({ width: 1536, height: 2048 });
  });

  it.each([10, 20, 50, 100, 200, 500, 1000])('stays below %i KB and uses most of it', async (kb) => {
    for (const detail of [0.1, 0.5, 1.5]) {
      const { blob, width, height, calls } = await run(4032, 3024, { maxBytes: kb * 1000 }, detail);
      expect(blob.size).toBeLessThanOrEqual(kb * 1000);
      if (blob.quality < 0.9) expect(blob.size).toBeGreaterThan(kb * 1000 * 0.75);
      expect(Math.abs(width / height - 4 / 3)).toBeLessThan(0.01);
      expect(calls.length).toBeLessThan(20);
    }
  });

  it('keeps full size when lower quality is enough', async () => {
    const { width, blob } = await run(1000, 1000, { maxBytes: 180_000 });
    expect(width).toBe(1000);
    expect(blob.quality).toBeGreaterThan(0.6);
  });

  it('says so when the limit cannot be met', async () => {
    await expect(run(4000, 3000, { maxBytes: 1000 }, 3)).rejects.toMatchObject({ code: 'cannotFit' });
    await expect(run(1, 1, { maxBytes: 100 })).rejects.toMatchObject({ code: 'cannotFit' });
  });

  it('copes with very long pictures', async () => {
    const { width, height } = await run(20000, 3, { maxBytes: 2000 });
    expect(width).toBeGreaterThanOrEqual(320);
    expect(height).toBeGreaterThanOrEqual(1);
  });
});

describe('sizeWithin', () => {
  it('shrinks to the limit and never enlarges', () => {
    const limits = goalLimits('website', 1, 200);
    expect(sizeWithin(4032, 3024, limits)).toEqual([1920, 1440]);
    expect(sizeWithin(3024, 4032, limits)).toEqual([1440, 1920]);
    expect(sizeWithin(800, 600, limits)).toEqual([800, 600]);
    expect(sizeWithin(30000, 3, limits)).toEqual([1920, 1]);
    expect(sizeWithin(4032, 3024, {})).toEqual([4032, 3024]);
  });
});

describe('goals', () => {
  it('shares the email total between the photos', () => {
    expect(goalLimits('email', 1, 200).maxBytes).toBe(1_000_000);
    expect(goalLimits('email', 10, 200).maxBytes).toBe(1_000_000);
    expect(goalLimits('email', 40, 200).maxBytes).toBe(250_000);
    expect(goalLimits('email', 0, 200).maxBytes).toBe(1_000_000);
  });

  it('uses the typed limit only for forms', () => {
    expect(goalLimits('form', 3, 200)).toEqual({ maxBytes: 200_000 });
    expect(goalLimits('whatsapp', 3, 200)).toEqual({ maxSide: 2048 });
  });

  it('accepts whole numbers in range only', () => {
    expect(parseFormKb(' 200 ')).toBe(200);
    expect(parseFormKb('10')).toBe(10);
    for (const text of ['', '9', '0', '-5', '1,5', '1.5', '200 KB', '1e3', '999999']) {
      expect(parseFormKb(text), text).toBeNull();
    }
  });
});
