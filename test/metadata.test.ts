import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { cameraName, formatDate, formatPlace } from '../src/metadata/describe';
import { adaptExif, buildExif, parseExif } from '../src/metadata/exif';
import { isPrintJpeg } from '../src/metadata/jpeg';
import { addDetails, carriedSize, cleanFile, detailsToCarry, readMetadata } from '../src/metadata/metadata';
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
const NOTHING = { all: false, date: false, camera: false };
const DATE_AND_CAMERA = { all: false, date: true, camera: true };
const EVERYTHING = { all: true, date: false, camera: false };

describe('reading', () => {
  it.each(Object.keys(files) as InputType[])('finds location, date and camera in %s', (type) => {
    expect(readMetadata(files[type]!, type)).toMatchObject({
      location: { latitude: 41 + 5 / 60, longitude: -29.5 }, date: '2026:03:12 14:05:09', dateOffset: '+03:00',
      make: 'Apple', model: 'iPhone 15', settings: true,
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
    expect(parseExif(buildExif({ date: '0000:00:00 00:00:00', make: 'A' })!)).toEqual({ make: 'A', orientation: 1, settings: false, other: false });
  });
});

describe('cleaning without touching the picture', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('leaves nothing behind in %s', (type) => {
    const found = readMetadata(files[type]!, type);
    const cleaned = cleanFile(files[type]!, type, found, NOTHING);
    expect(readMetadata(cleaned, type)).toEqual({ orientation: type === 'jpeg' ? 6 : 1, settings: false, other: false });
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
    expect(readMetadata(cleanFile(files[type]!, type, found, DATE_AND_CAMERA), type)).toEqual({ ...date, ...camera, orientation, settings: false, other: false });
    expect(readMetadata(cleanFile(files[type]!, type, found, { all: false, date: true, camera: false }), type)).toEqual({ ...date, orientation, settings: false, other: false });
    expect(readMetadata(cleanFile(files[type]!, type, found, { all: false, date: false, camera: true }), type)).toEqual({ ...camera, orientation, settings: false, other: false });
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
      expect(readMetadata(addDetails(clean, format, { exif: buildExif(kept), xmp: null }), type)).toEqual({ ...kept, orientation: 1, settings: false, other: false });
    }
    expect(readMetadata(addDetails(load(plainAvif), 'avif', { exif: buildExif(kept), xmp: null }), 'avif')).toEqual({ ...kept, orientation: 1, settings: false, other: false });
    expect(addDetails(load(plainAvif), 'avif', { exif: null, xmp: null })).toEqual(load(plainAvif));
  });
});

describe('carrying everything over', () => {
  const size: [number, number] = [640, 480];
  const outputs = {
    jpg: ['jpeg', cleanFile(files.jpeg!, 'jpeg', null, NOTHING)], png: ['png', cleanFile(files.png!, 'png', null, NOTHING)],
    webp: ['webp', cleanFile(files.webp!, 'webp', null, NOTHING)], avif: ['avif', load(plainAvif)],
  } as const;

  it.each(Object.keys(files) as InputType[])('works from %s to every format', (from) => {
    const found = readMetadata(files[from]!, from)!;
    const carried = detailsToCarry(files[from]!, from, found, EVERYTHING, size)[0]!;
    for (const [format, [type, bytes]] of Object.entries(outputs) as [keyof typeof outputs, (typeof outputs)[keyof typeof outputs]][]) {
      const made = addDetails(bytes, format, carried);
      expect(readMetadata(made, type), format).toEqual({ ...found, orientation: 1, other: expect.any(Boolean) });
      expect(made.length - bytes.length).toBeLessThanOrEqual(carriedSize(carried) + 200);
    }
  });

  it('keeps place, date and model when there is no room for the rest', () => {
    const found = readMetadata(files.jpeg!, 'jpeg')!;
    const carried = detailsToCarry(files.jpeg!, 'jpeg', found, EVERYTHING, size, 1000)[0]!;
    expect(detailsToCarry(files.jpeg!, 'jpeg', found, EVERYTHING, size, 1000).at(-1)).toEqual({ exif: null, xmp: null });
    expect(carried.xmp).toBeNull();
    const { location, ...rest } = parseExif(carried.exif!);
    expect(location).toEqual({ latitude: expect.closeTo(41 + 5 / 60, 6), longitude: expect.closeTo(-29.5, 6) });
    expect(rest).toEqual({ date: found.date, dateOffset: found.dateOffset, make: 'Apple', model: 'iPhone 15', orientation: 1, settings: false, other: false });
  });

  it('writes places everywhere on earth', () => {
    for (const place of [[0, 0], [-90, 180], [89.9999999, -179.9999999], [-33.856784, 151.215297]] as const) {
      const { latitude, longitude } = parseExif(buildExif({ location: { latitude: place[0], longitude: place[1] } })!).location as { latitude: number; longitude: number };
      expect(latitude).toBeCloseTo(place[0], 6);
      expect(longitude).toBeCloseTo(place[1], 6);
    }
  });

  it('corrects the size and leaves out the preview', () => {
    // Little endian: orientation 6, then a preview directory with four bytes of picture.
    const tiff = new Uint8Array(8 + 2 + 3 * 12 + 4 + 2 + 2 * 12 + 4 + 4);
    const view = new DataView(tiff.buffer);
    const entry = (at: number, tag: number, type: number, value: number) => {
      view.setUint16(at, tag, true); view.setUint16(at + 2, type, true); view.setUint32(at + 4, 1, true); view.setUint32(at + 8, value, true);
    };
    view.setUint32(0, 0x49492a00); view.setUint32(4, 8, true);
    view.setUint16(8, 3, true); entry(10, 0x0100, 4, 4000); entry(22, 0x0101, 4, 3000); entry(34, 0x0112, 3, 6);
    view.setUint32(46, 50, true);
    view.setUint16(50, 2, true); entry(52, 0x0201, 4, 80); entry(64, 0x0202, 4, 4);
    tiff.set([1, 2, 3, 4], 80);
    expect(parseExif(tiff)).toEqual({ orientation: 6, settings: false, other: true });
    const adapted = adaptExif(tiff, size)!;
    expect(adapted.length).toBe(50);
    expect(parseExif(adapted)).toEqual({ orientation: 1, settings: false, other: false });
    expect([new DataView(adapted.buffer).getUint32(18, true), new DataView(adapted.buffer).getUint32(30, true)]).toEqual(size);
  });

  it('stays calm with damaged files', () => {
    for (const [type, bytes] of Object.entries(files) as [InputType, Uint8Array][]) {
      for (let at = 0; at < bytes.length; at += 5) {
        const broken = bytes.slice();
        broken[at] = broken[at]! ^ 0xff;
        const found = readMetadata(broken, type);
        expect(() => addDetails(load(plainAvif), 'avif', detailsToCarry(broken, type, found, EVERYTHING, size)[0]!)).not.toThrow();
      }
    }
  });

  it('corrects captions and leaves out those that point to a hidden video', () => {
    const withXmp = (xmp: string) => {
      const bytes = addDetails(outputs.jpg[1], 'jpg', { exif: null, xmp: new TextEncoder().encode(xmp) });
      return detailsToCarry(bytes, 'jpeg', readMetadata(bytes, 'jpeg'), EVERYTHING, size)[0]!.xmp;
    };
    expect(new TextDecoder().decode(withXmp('<a tiff:Orientation="6" b="ğ"/>')!)).toBe('<a tiff:Orientation="1" b="ğ"/>');
    expect(withXmp('<a GCamera:MotionPhoto="1"/>')).toBeNull();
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
  const clean = { orientation: 1, settings: false, other: false };
  const source: Source = { type: 'heic', animated: false, size: [4000, 3000], metadata: found };
  const result: Result = {
    blob: new Blob(), format: 'jpg', size: [2000, 1500], recompressed: true, flattened: false, keptAll: false, metadata: clean,
  };
  const keys = (s: Partial<Source>, r: Partial<Result>) =>
    listChanges({ ...source, ...s }, { ...result, ...r }, 'tr').map(({ key }) => key);

  it('names every change', () => {
    expect(keys({}, {})).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repSettingsGone', 'repOtherGone',
    ]);
    expect(keys({ type: 'png', animated: true, metadata: clean }, { flattened: true, size: [4000, 3000] })).toEqual([
      'repFormat', 'repSameSize', 'repCompressed', 'repWhite', 'repFrame', 'repNoMetadata',
    ]);
    expect(keys({ type: 'jpeg' }, { recompressed: false })).toEqual([
      'repUntouched', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repSettingsGone', 'repOtherGone',
    ]);
  });

  it('never claims that something was removed when it is still there or unknown', () => {
    expect(keys({}, { metadata: found })).toEqual([
      'repLocationKept', 'repFormat', 'repResized', 'repCompressed', 'repDateKept', 'repCameraKept', 'repSettingsKept', 'repOtherPartly',
    ]);
    expect(keys({}, { keptAll: true })).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationLost', 'repDateLost', 'repCameraLost', 'repSettingsLost', 'repOtherLost',
    ]);
    expect(keys({}, { metadata: null })).toContain('repUnchecked');
    expect(keys({ metadata: null }, {})).toContain('repUnreadable');
    expect(keys({ type: 'gif', metadata: null }, {})).toEqual(['repFormat', 'repResized', 'repCompressed']);
  });
});
