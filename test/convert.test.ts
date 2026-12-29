import { describe, expect, it } from 'vitest';
import { displayP3ToSrgb, usesDisplayP3 } from '../src/convert/color';
import { svgSize } from '../src/convert/convert';
import { formatPercent, formatSize, outputName, sizeChange, wrongExtension } from '../src/format';
import { translate } from '../src/i18n';

const ascii = (value: string) => [...value].map((c) => c.charCodeAt(0));
const file = (...parts: number[][]) => Uint8Array.from(parts.flat());
const wide = (value: string) => ascii(value).flatMap((code) => [0, code]);

describe('Display P3', () => {
  it('is found through the profile name or the colour code', () => {
    expect(usesDisplayP3(file([0, 0, 0, 60], ascii('colrprof'), wide('Display P3')))).toBe(true);
    expect(usesDisplayP3(file([0, 0, 0, 19], ascii('colrnclx'), [0, 12, 0, 13]))).toBe(true);
  });

  it('is not assumed for other files', () => {
    expect(usesDisplayP3(file(ascii('no colour box')))).toBe(false);
    expect(usesDisplayP3(file([0, 0, 0, 19], ascii('colrnclx'), [0, 1, 0, 13]))).toBe(false);
    expect(usesDisplayP3(file([0, 0, 0, 20], ascii('colrprof'), wide('sRGB'), ascii('colrnclx'), [0, 12]))).toBe(false);
  });

  it('keeps greys and moves colours to their sRGB values', () => {
    const pixels = new Uint8ClampedArray([0, 0, 0, 255, 128, 128, 128, 90, 255, 255, 255, 255, 200, 100, 50, 255]);
    displayP3ToSrgb(pixels);
    expect([...pixels.slice(0, 12)]).toEqual([0, 0, 0, 255, 128, 128, 128, 90, 255, 255, 255, 255]);
    // Reference: worked out separately through XYZ with the CSS Color 4 matrices, for color(display-p3 200/255 100/255 50/255).
    [215, 93, 31].forEach((value, i) => expect(Math.abs(pixels[12 + i]! - value)).toBeLessThanOrEqual(1));
  });
});

describe('svgSize', () => {
  it('enlarges small drawings, limits huge ones and keeps the shape', () => {
    expect(svgSize(24, 24)).toEqual([1024, 1024]);
    expect(svgSize(100, 50)).toEqual([1024, 512]);
    expect(svgSize(2000, 1000)).toEqual([2000, 1000]);
    expect(svgSize(10000, 10)).toEqual([4096, 4]);
    expect(svgSize(1e6, 1)).toEqual([4096, 1]);
  });
});

describe('formatting', () => {
  it('writes sizes in the chosen language', () => {
    expect(formatSize(6_800_000, 'tr')).toBe('6,8 MB');
    expect(formatSize(6_800_000, 'en')).toBe('6.8 MB');
    expect(formatSize(0, 'tr')).toBe('0 KB');
    expect(formatSize(12, 'tr')).toBe('1 KB');
    expect(formatSize(999_400, 'tr')).toBe('999 KB');
    expect(formatSize(999_600, 'tr')).toBe('1 MB');
    expect(formatSize(123_456_789, 'tr')).toBe('123 MB');
  });

  it('writes the change in size', () => {
    expect(formatPercent(sizeChange(100, 18), 'tr')).toBe('%82');
    expect(formatPercent(sizeChange(100, 150), 'en')).toBe('50%');
    expect(formatPercent(sizeChange(1000, 1), 'tr')).toBe('%99');
    expect(sizeChange(0, 5)).toBe(0);
  });

  it('names the new file and spots wrong extensions', () => {
    expect(outputName('tatil.fotoğrafı.HEIC', 'jpg')).toBe('tatil.fotoğrafı.jpg');
    expect(outputName('adsız', 'png')).toBe('adsız.png');
    expect(outputName('.gizli', 'png')).toBe('.gizli.png');
    expect(wrongExtension('a.JPEG', 'jpeg')).toBeNull();
    expect(wrongExtension('a.jpg', 'png')).toBe('jpg');
    expect(wrongExtension('a', 'png')).toBeNull();
  });

  it('fills gaps without touching unknown ones', () => {
    expect(translate('tr', 'preparingMany', { done: 2, n: 5 })).toBe('Hazır olan: 2 / 5');
    expect(translate('en', 'finishCount')).toBe('Photos to prepare: {n}');
  });
});
