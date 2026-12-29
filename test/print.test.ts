import { describe, expect, it } from 'vitest';
import { goalLimits } from '../src/goals';
import { sizeWithin } from '../src/convert/fit';
import { DOCUMENTS, dpiAt, ownSize, paperCrop, parseCm, printDpi, printLabel, printSharpness, printSize } from '../src/print';
import { REMOVE_NOTHING } from '../src/metadata/metadata';
import { NO_ORDER } from '../src/prepare';
import { listWork, type Result, type Source } from '../src/report';

describe('printDpi', () => {
  it('is about 300 for the sizes labs ask for, however the photo is turned', () => {
    expect(printDpi([1181, 1772], '10x15')).toBe(300);
    expect(printDpi([1772, 1181], '10x15')).toBe(300);
    expect(printDpi([1535, 2126], '13x18')).toBe(300);
    expect(printDpi([2480, 3508], 'a4')).toBe(300);
  });

  it('counts the side that has to stretch most to fill the paper', () => {
    expect(printDpi([4000, 1181], '10x15')).toBe(300);
    expect(printDpi([1000, 1000], '10x15')).toBe(169);
  });
});

describe('sizes in centimetres', () => {
  it('reads them the way people write them', () => {
    expect(['4,5', '4.5', ' 6 ', '100', '1'].map(parseCm)).toEqual([4.5, 4.5, 6, 100, 1]);
    expect(['', '0,5', '101', '4,555', '4,', '-3', '1e1', '5 cm'].map(parseCm)).toEqual(Array(8).fill(null));
  });

  it('keeps and names what was typed', () => {
    expect(printSize(ownSize(4.5, 6))).toEqual([4.5, 6]);
    expect(printLabel(ownSize(4.5, 6), 'tr')).toBe('4,5\u00a0×\u00a06\u00a0cm');
    expect(printLabel('schengen', 'en')).toBe('3.5\u00a0×\u00a04.5\u00a0cm');
    expect(printLabel('10x15', 'tr')).toBe('10\u00a0×\u00a015\u00a0cm');
  });

  it('leaves room in every document photo for the largest face that is allowed', () => {
    for (const { size: [, high], face: [least, most], chin } of Object.values(DOCUMENTS)) {
      expect(least).toBeLessThan(most);
      expect(chin - most).toBeGreaterThan(0);
      expect(chin).toBeLessThan(high);
    }
  });

  it('tells how many dots make a picture that large', () => {
    expect(dpiAt([591, 709], [5, 6])).toBe(300);
    expect(dpiAt([1200, 1200], [5.1, 5.1])).toBe(598);
    expect(dpiAt([50, 61], [5, 6])).toBe(26);
    expect(dpiAt([1000, 1000], [5, 6])).toBeNull();
  });
});

describe('printSharpness', () => {
  it('depends on the paper', () => {
    const photo: [number, number] = [1600, 1200];
    expect(printSharpness(photo, '10x15')).toBe('sharp');
    expect(printSharpness(photo, '13x18')).toBe('soft');
    expect(printSharpness(photo, 'a4')).toBe('blurry');
    expect(printSharpness([4032, 3024], 'a4')).toBe('sharp');
  });
});

describe('paperCrop', () => {
  it('names the part that is cut off, however the photo is turned', () => {
    expect(paperCrop([4032, 3024], '10x15')).toBe('ends');
    expect(paperCrop([3024, 4032], '10x15')).toBe('sides');
    expect(paperCrop([4000, 2250], 'a4')).toBe('sides');
    expect(paperCrop([2250, 4000], 'a4')).toBe('ends');
  });
  it('accepts matching shapes', () => {
    expect(paperCrop([6000, 4000], '10x15')).toBeNull();
    expect(paperCrop([4000, 6000], '10x15')).toBeNull();
    expect(paperCrop([1535, 2126], '13x18')).toBeNull();
    expect(paperCrop([2480, 3508], 'a4')).toBeNull();
  });
});

describe('print goal', () => {
  it('never changes the number of pixels', () => {
    const limits = goalLimits('print', 5, 200);
    for (const size of [[12000, 9000], [100, 80]] as [number, number][]) expect(sizeWithin(...size, limits)).toEqual(size);
  });

  it('tells in the report how it will print', () => {
    const source: Source = { type: 'png', animated: false, size: [1600, 1200], metadata: null };
    const result: Result = {
      blob: new Blob(), format: 'jpg', size: [1600, 1200], recompressed: true, flattened: false, remove: REMOVE_NOTHING, metadata: null, paper: 'a4',
    };
    expect(listWork(source, result, null, NO_ORDER, 'tr')[0]).toMatchObject({ key: 'repPrintBlurry', warn: true, values: { paper: 'A4', dpi: '137' } });
    expect(listWork(source, { ...result, paper: '10x15' }, null, NO_ORDER, 'tr').slice(0, 2)).toMatchObject([
      { key: 'repPrintSharp', warn: false }, { key: 'notePaperEnds', warn: true },
    ]);
  });
});
