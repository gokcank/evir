import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { croppedExif, parseExif } from '../src/metadata/exif';
import { addDetails, detailsToCarry, readMetadata, REMOVE_ALL, REMOVE_NOTHING } from '../src/metadata/metadata';
import type { Preset } from '../src/crop';
import { NO_EDIT } from '../src/edit';
import { startLook } from '../src/look';
import { NO_ORDER } from '../src/prepare';
import { listWork, type Result, type Source } from '../src/report';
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
    const details = detailsToCarry(files[type]!, type, found, SIZE, { edited: true })[0]!;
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
      return detailsToCarry(bytes, 'jpeg', readMetadata(bytes, 'jpeg'), SIZE, { edited: true })[0]!.xmp;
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
        expect(() => detailsToCarry(broken, type, readMetadata(broken, type), SIZE, { edited: true })).not.toThrow();
      }
    }
  });
});

describe('what is said about a cropped photo', () => {
  const metadata = readMetadata(files.jpeg!, 'jpeg');
  const none = { orientation: 1, settings: false, other: false };
  const source: Source = { type: 'jpeg', animated: false, size: [4000, 3000], metadata };
  /** Keeps `width` of the 4000 pixels. */
  const list = (width: number, rest: Partial<Result>, preset: Preset = 'free', turns = 0) => {
    const result: Result = {
      blob: new Blob(), format: 'jpg', size: [width, 3000], recompressed: true, flattened: false, remove: REMOVE_NOTHING, metadata, ...rest,
    };
    const look = { ...startLook(source.size), preset };
    return listWork(source, result, look, { ...NO_ORDER, edit: { ...NO_EDIT, turns, crop: { x: 0, y: 0, w: width, h: 3000 } } }, 'tr');
  };
  const keys = (...args: Parameters<typeof list>) => list(...args).map(({ key }) => key);

  it('starts with a place that is still inside', () => {
    expect(keys(2000, {}).slice(0, 3)).toEqual(['repLocationKept', 'repCropped', 'repSavedAgain']);
  });

  it('says how much was cut and never rounds a narrow edge to nothing', () => {
    expect(list(2000, { metadata: none, remove: REMOVE_ALL })[0]!.values!.part).toBe('%50');
    expect(list(3999, { metadata: none })[0]!.values!.part).toBe('%1');
    expect(keys(4000, { recompressed: false })).not.toContain('repCropped');
  });

  it('names the place it is for and warns when it is too small', () => {
    expect(keys(2000, { size: [800, 1000] }, 'post')).toEqual(expect.arrayContaining(['presetPost', 'cropFeedSmall']));
    expect(keys(2000, {}, '10x15')).toContain('repPrintSharp');
  });

  it('tells removed, lost and partly kept details apart', () => {
    expect(keys(2000, { metadata: none, remove: REMOVE_ALL })).toEqual(expect.arrayContaining(['repLocationGone', 'repDateGone']));
    expect(keys(2000, { metadata: none })).toContain('repLocationLost');
    expect(keys(2000, { trimmed: true })).toContain('repSettingsPartly');
  });
});
