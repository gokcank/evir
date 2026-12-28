import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { croppedExif, parseExif } from '../src/metadata/exif';
import { addDetails, detailsForCrop, readMetadata } from '../src/metadata/metadata';
import { listCropChanges, type Result, type Source } from '../src/report';
import photoAvif from './fixtures/photo.avif?inline';
import photoHeic from './fixtures/photo.heic?inline';
import photoJpg from './fixtures/photo.jpg?inline';
import photoPng from './fixtures/photo.png?inline';
import photoWebp from './fixtures/photo.webp?inline';

const load = (url: string) => Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
const files: Partial<Record<InputType, Uint8Array<ArrayBuffer>>> = {
  jpeg: load(photoJpg), png: load(photoPng), webp: load(photoWebp), heic: load(photoHeic), avif: load(photoAvif),
};
const SIZE: [number, number] = [30, 20];

/** A camera's block with its name and a block of its own that holds the given bytes. */
function withMakerBlock(secret: number[]): Uint8Array {
  const tiff = new Uint8Array(100 + secret.length);
  const view = new DataView(tiff.buffer);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    view.setUint16(at, tag); view.setUint16(at + 2, type); view.setUint32(at + 4, count); view.setUint32(at + 8, value);
  };
  view.setUint32(0, 0x4d4d002a); view.setUint32(4, 8);
  view.setUint16(8, 2); entry(10, 0x010f, 2, 6, 40); entry(22, 0x8769, 4, 1, 50);
  tiff.set(new TextEncoder().encode('Canon'), 40);
  view.setUint16(50, 2); entry(52, 0x8827, 3, 1, 100 << 16); entry(64, 0x927c, 7, secret.length, 100);
  tiff.set(secret, 100);
  return tiff;
}

describe('details of a cropped photo', () => {
  it.each(Object.keys(files) as InputType[])('go along from %s', (type) => {
    const found = readMetadata(files[type]!, type);
    const details = detailsForCrop(files[type]!, type, found, SIZE);
    const made = addDetails(files.jpeg!, 'jpg', details);
    expect(readMetadata(made, 'jpeg')).toMatchObject({ location: found!.location, date: found!.date, model: 'iPhone 15', orientation: 1 });
  });

  it('keep a block of the camera maker that holds no picture', () => {
    const { exif, trimmed } = croppedExif(withMakerBlock([1, 2, 3, 4, 5, 6]), SIZE);
    expect(trimmed).toBe(false);
    expect([...exif!].join()).toContain('1,2,3,4,5,6');
  });

  it('leave out every hidden preview, also with a changed first byte', () => {
    for (const first of [0xff, 0x00, 0x02]) {
      const { exif, trimmed } = croppedExif(withMakerBlock([7, 7, first, 0xd8, 0xff, 0xdb, 9, 9, 9]), SIZE);
      expect(trimmed).toBe(true);
      expect([...exif!].join()).not.toContain('216,255,219');
      expect(parseExif(exif!)).toMatchObject({ make: 'Canon', settings: true });
    }
  });

  it('leave out captions that show or describe the whole picture', () => {
    const xmpOf = (xmp: string) => {
      const bytes = addDetails(files.jpeg!, 'jpg', { exif: null, xmp: new TextEncoder().encode(xmp) });
      return detailsForCrop(bytes, 'jpeg', readMetadata(bytes, 'jpeg'), SIZE).xmp;
    };
    expect(xmpOf('<a dc:title="deniz"/>')).not.toBeNull();
    for (const part of ['<xmpGImg:image>/9j/4AAQ', '<xmp:Thumbnails>', 'mwg-rs:Regions', 'GPano:FullPanoWidthPixels', 'GDepth:Data']) {
      expect(xmpOf(part), part).toBeNull();
    }
  });

  it('never throw for damaged files', () => {
    for (const [type, bytes] of Object.entries(files) as [InputType, Uint8Array][]) {
      for (let at = 0; at < bytes.length; at += 5) {
        const broken = bytes.slice();
        broken[at] = broken[at]! ^ 0xff;
        expect(() => detailsForCrop(broken, type, readMetadata(broken, type), SIZE)).not.toThrow();
      }
    }
  });
});

describe('listCropChanges', () => {
  const metadata = readMetadata(files.jpeg!, 'jpeg');
  const none = { orientation: 1, settings: false, other: false };
  const source: Source = { type: 'jpeg', animated: false, size: [4000, 3000], metadata };
  const result = (rest: Partial<Result>): Result =>
    ({ blob: new Blob(), format: 'jpg', size: [2000, 3000], recompressed: true, flattened: false, keptAll: true, metadata, ...rest });
  const keys = (...args: Parameters<typeof listCropChanges>) => listCropChanges(...args).map(({ key }) => key);

  it('starts with a place that is still inside', () => {
    expect(keys(source, result({}), { preset: 'free', turns: 1 }, 'tr').slice(0, 4))
      .toEqual(['repLocationKept', 'repCropped', 'repTurnedRight', 'repSavedAgain']);
  });

  it('says how much was cut and never rounds a narrow edge to nothing', () => {
    const [change] = listCropChanges(source, result({ metadata: none, keptAll: false }), { preset: 'free', turns: 0 }, 'tr');
    expect(change!.values!.part).toBe('%50');
    expect(listCropChanges(source, result({ size: [3999, 3000], metadata: none }), { preset: 'free', turns: 0 }, 'tr')[0]!.values!.part).toBe('%1');
    expect(keys(source, result({ size: [4000, 3000], recompressed: false }), { preset: 'free', turns: 0 }, 'tr')).toEqual(expect.arrayContaining(['repNothingCut', 'repUntouched']));
  });

  it('names the place it is for and warns when it is too small', () => {
    expect(keys(source, result({ size: [800, 1000] }), { preset: 'post', turns: 0 }, 'tr')).toEqual(expect.arrayContaining(['presetPost', 'cropFeedSmall']));
    expect(keys(source, result({}), { preset: '10x15', turns: 0 }, 'tr')).toContain('repPrintSharp');
  });

  it('tells removed, lost and partly kept details apart', () => {
    expect(keys(source, result({ metadata: none, keptAll: false }), { preset: 'free', turns: 0 }, 'tr')).toEqual(expect.arrayContaining(['repLocationGone', 'repDateGone']));
    expect(keys(source, result({ metadata: none }), { preset: 'free', turns: 0 }, 'tr')).toContain('repLocationLost');
    expect(keys(source, result({ trimmed: true }), { preset: 'free', turns: 0 }, 'tr')).toContain('repSettingsPartly');
  });
});
