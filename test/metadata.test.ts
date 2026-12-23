import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { cameraName, formatDate, formatPlace } from '../src/metadata/describe';
import { buildExif, parseExif } from '../src/metadata/exif';
import { isPrintJpeg } from '../src/metadata/jpeg';
import { addDetails, cleanFile, readMetadata } from '../src/metadata/metadata';
import { listChanges, type Result, type Source } from '../src/report';
import photoAvif from './fixtures/photo.avif?inline';
import photoHeic from './fixtures/photo.heic?inline';
import photoJpg from './fixtures/photo.jpg?inline';
import photoPng from './fixtures/photo.png?inline';
import photoWebp from './fixtures/photo.webp?inline';
import plainAvif from './fixtures/plain.avif?inline';

const load = (url: string) => Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
const files: Partial<Record<InputType, Uint8Array<ArrayBuffer>>> = {
  jpeg: load(photoJpg), png: load(photoPng), webp: load(photoWebp), heic: load(photoHeic), avif: load(photoAvif),
};
const contains = (bytes: Uint8Array, text: string) => new TextDecoder('latin1').decode(bytes).includes(text);
const NOTHING = { date: false, camera: false };
const EVERYTHING = { date: true, camera: true };

describe('reading', () => {
  it.each(Object.keys(files) as InputType[])('finds location, date and camera in %s', (type) => {
    expect(readMetadata(files[type]!, type)).toMatchObject({
      location: { latitude: 41 + 5 / 60, longitude: -29.5 }, date: '2026:03:12 14:05:09', dateOffset: '+03:00',
      make: 'Apple', model: 'iPhone 15', other: true,
    });
  });

  it('stays calm with damaged files', () => {
    for (const [type, bytes] of Object.entries(files) as [InputType, Uint8Array][]) {
      for (let length = 0; length < bytes.length; length += 7) {
        expect(() => readMetadata(bytes.slice(0, length), type)).not.toThrow();
        const broken = bytes.slice();
        broken[length] = broken[length]! ^ 0xff;
        expect(() => readMetadata(broken, type)).not.toThrow();
      }
    }
    expect(readMetadata(new Uint8Array(10), 'gif')).toBeNull();
  });

  it('ignores places and dates that were left empty', () => {
    expect(parseExif(buildExif({ date: '0000:00:00 00:00:00', make: 'A' })!)).toEqual({ make: 'A', orientation: 1, other: false });
  });
});

describe('cleaning without touching the picture', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('leaves nothing behind in %s', (type) => {
    const found = readMetadata(files[type]!, type);
    const cleaned = cleanFile(files[type]!, type, found, NOTHING);
    expect(readMetadata(cleaned, type)).toEqual({ orientation: type === 'jpeg' ? 6 : 1, other: false });
    for (const secret of ['Apple', 'iPhone', 'SERI12345', '2026:03', 'Gizli', 'Istanbul', 'yorum', 'GIZLIVIDEO']) {
      expect(contains(cleaned, secret), secret).toBe(false);
    }
    // Cleaning again changes nothing.
    expect(cleanFile(cleaned, type, readMetadata(cleaned, type), NOTHING)).toEqual(cleaned);
  });

  it.each(['jpeg', 'png', 'webp'] as const)('keeps only what was asked for in %s', (type) => {
    const found = readMetadata(files[type]!, type);
    const orientation = type === 'jpeg' ? 6 : 1;
    const date = { date: '2026:03:12 14:05:09', dateOffset: '+03:00' };
    const camera = { make: 'Apple', model: 'iPhone 15' };
    expect(readMetadata(cleanFile(files[type]!, type, found, EVERYTHING), type)).toEqual({ ...date, ...camera, orientation, other: false });
    expect(readMetadata(cleanFile(files[type]!, type, found, { date: true, camera: false }), type)).toEqual({ ...date, orientation, other: false });
    expect(readMetadata(cleanFile(files[type]!, type, found, { date: false, camera: true }), type)).toEqual({ ...camera, orientation, other: false });
  });
});

describe('JPG parts', () => {
  const jpeg = files.jpeg!;
  const part = (marker: number, text: string) =>
    [0xff, marker, (text.length + 2) >> 8, (text.length + 2) & 0xff, ...[...text].map((c) => c.charCodeAt(0))];
  const withParts = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat(), ...jpeg.slice(2)]);

  it('keeps the colour profile and drops hidden second pictures', () => {
    const file = withParts(part(0xe2, 'ICC_PROFILE\0\x01\x01renkler'), part(0xe2, 'MPF\0ikinci'), part(0xe1, 'baska'));
    const cleaned = cleanFile(file, 'jpeg', readMetadata(file, 'jpeg'), NOTHING);
    expect(contains(cleaned, 'renkler')).toBe(true);
    expect(contains(cleaned, 'ikinci') || contains(cleaned, 'baska')).toBe(false);
  });

  it('accepts a file without an end mark', () => {
    const cleaned = cleanFile(jpeg, 'jpeg', null, NOTHING);
    expect(cleanFile(cleaned.slice(0, -2), 'jpeg', null, NOTHING)).toEqual(cleaned);
  });

  it('spots print files with four colour channels', () => {
    expect(isPrintJpeg(jpeg)).toBe(false);
    const print = jpeg.slice();
    const frame = print.findIndex((byte, i) => byte === 0xff && print[i + 1] === 0xc0 && print[i + 4] === 8);
    print[frame + 9] = 4;
    expect(isPrintJpeg(print)).toBe(true);
  });
});

describe('adding details to a new file', () => {
  it('works for every format, AVIF included', () => {
    const kept = { date: '2026:03:12 14:05:09', make: 'Apple', model: 'iPhone 15' };
    const plain = { jpg: 'jpeg', png: 'png', webp: 'webp' } as const;
    for (const [format, type] of Object.entries(plain) as [keyof typeof plain, 'jpeg' | 'png' | 'webp'][]) {
      const clean = cleanFile(files[type]!, type, null, NOTHING);
      expect(readMetadata(addDetails(clean, format, kept)!, type)).toEqual({ ...kept, orientation: 1, other: false });
    }
    expect(readMetadata(addDetails(load(plainAvif), 'avif', kept)!, 'avif')).toEqual({ ...kept, orientation: 1, other: false });
    expect(addDetails(load(plainAvif), 'avif', {})).toBeNull();
  });
});

describe('describing', () => {
  it('writes date, place and camera for people', () => {
    expect(formatDate('2026:03:12 14:05:09', 'tr')).toBe('12 Mar 2026 14:05'.replaceAll(' ', '\u00a0'));
    expect(formatPlace({ latitude: 41.08333, longitude: -29.5 }, 'tr')).toBe('41,0833 / -29,5000');
    expect(cameraName({ make: 'Apple', model: 'iPhone 15' })).toBe('Apple iPhone 15');
    expect(cameraName({ make: 'samsung', model: 'Samsung SM-G990E' })).toBe('Samsung SM-G990E');
    expect(cameraName({})).toBe('');
  });
});

describe('listChanges', () => {
  const found = readMetadata(files.jpeg!, 'jpeg');
  const clean = { orientation: 1, other: false };
  const source: Source = { type: 'heic', animated: false, size: [4000, 3000], metadata: found };
  const result: Result = {
    blob: new Blob(), format: 'jpg', size: [2000, 1500], recompressed: true, flattened: false, metadata: clean,
  };
  const keys = (s: Partial<Source>, r: Partial<Result>) =>
    listChanges({ ...source, ...s }, { ...result, ...r }, 'tr').map(({ key }) => key);

  it('names every change', () => {
    expect(keys({}, {})).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repOtherGone',
    ]);
    expect(keys({ type: 'png', animated: true, metadata: clean }, { flattened: true, size: [4000, 3000] })).toEqual([
      'repFormat', 'repSameSize', 'repCompressed', 'repWhite', 'repFrame', 'repNoMetadata',
    ]);
    expect(keys({ type: 'jpeg' }, { recompressed: false })).toEqual([
      'repUntouched', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repOtherGone',
    ]);
  });

  it('never claims that something was removed when it is still there or unknown', () => {
    expect(keys({}, { metadata: found })).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationKept', 'repDateKept', 'repCameraKept',
    ]);
    expect(keys({}, { metadata: null })).toContain('repUnchecked');
    expect(keys({ metadata: null }, {})).toContain('repUnreadable');
    expect(keys({ type: 'gif', metadata: null }, {})).toEqual(['repFormat', 'repResized', 'repCompressed']);
  });
});
