import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { cameraName, formatDate, formatPlace } from '../src/metadata/describe';
import { adaptExif, buildExif, parseExif, sizeExif } from '../src/metadata/exif';
import { isPrintJpeg, sizeJpeg } from '../src/metadata/jpeg';
import { sizePng } from '../src/metadata/png';
import { addDetails, CATEGORIES, carriedSize, cleanFile, contents, detailsToCarry, readMetadata, REMOVE_ALL, REMOVE_NOTHING, removeParts, type Remove } from '../src/metadata/metadata';
import { NO_ORDER } from '../src/prepare';
import { listWork, type Result, type Source } from '../src/report';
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
    const cleaned = cleanFile(files[type]!, type, found);
    expect(readMetadata(cleaned, type)).toEqual({ orientation: type === 'jpeg' ? 6 : 1, settings: false, other: false });
    for (const secret of ['Apple', 'iPhone', 'SERI12345', '2026:03', 'Gizli', 'Istanbul', 'yorum', 'GIZLIVIDEO']) {
      expect(contains(cleaned, secret), secret).toBe(false);
    }
    // Cleaning again changes nothing.
    expect(cleanFile(cleaned, type, readMetadata(cleaned, type))).toEqual(cleaned);
  });
});

describe('removing only the chosen parts', () => {
  type Entry = [tag: number, type: number, value: string | number[]];
  const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8];

  /** A camera block with values in every corner where cameras are known to put them. */
  function cameraBlock(little: boolean): Uint8Array {
    const parts: number[] = [];
    const number = (value: number, size: number) => {
      const bytes = Array.from({ length: size }, (_, i) => (value / 256 ** i) & 0xff);
      return little ? bytes : bytes.reverse();
    };
    const encode = ([, type, value]: Entry) => (typeof value === 'string'
      ? [...[...value].map((c) => c.charCodeAt(0)), ...(type === 2 ? [0] : [])]
      : value.flatMap((n) => number(n, type === 5 ? 4 : SIZES[type]!)));
    const directory = (entries: Entry[], at: number, next = 0): number[] => {
      let extra = at + 2 + entries.length * 12 + 4;
      const behind: number[] = [];
      const head = entries.flatMap((entry) => {
        const bytes = encode(entry);
        const start = [...number(entry[0], 2), ...number(entry[1], 2), ...number(bytes.length / SIZES[entry[1]]!, 4)];
        if (bytes.length <= 4) return [...start, ...bytes, ...Array(4 - bytes.length).fill(0)];
        behind.push(...bytes);
        extra += bytes.length;
        return [...start, ...number(extra - bytes.length, 4)];
      });
      return [...number(entries.length, 2), ...head, ...number(next, 4), ...behind];
    };
    const main = (exif: number, gps: number): Entry[] => [
      [0x010e, 2, 'ACIKLAMA Kadikoy'], [0x010f, 2, 'samsung'], [0x0110, 2, 'SM-S921B'], [0x0112, 3, [6]], [0x011a, 5, [72, 1]],
      [0x0131, 2, 'S921BXXU1'], [0x0132, 2, '2025:07:04 11:22:33'], [0x013b, 2, 'Ada'], [0x013c, 2, 'BENIMTELEFON'],
      [0x8769, 4, [exif]], [0x8825, 4, [gps]], [0x9c9c, 1, [...'GIZLINOT'].map((c) => c.charCodeAt(0))], [0xc614, 2, 'OZELMODEL'],
    ];
    const exif: Entry[] = [
      [0x829a, 5, [1, 250]], [0x8827, 3, [320]], [0x9003, 2, '2025:07:04 11:22:33'], [0x9004, 2, '2025:07:04 11:22:33'],
      [0x9010, 2, '+03:00'], [0x9011, 2, '+03:00'], [0x9012, 2, '+03:00'], [0x9291, 2, '98765'],
      [0x927c, 7, 'URETICINOTU 41.0082 2025:07:04 SM-S921B'], [0x9286, 7, 'ASCII\0\0\0YORUM 41.0082'], [0xa001, 3, [1]],
      [0xa430, 2, 'Ada'], [0xa431, 2, 'SERINO777'], [0xa434, 2, 'S24 arka kamera'],
    ];
    const gps: Entry[] = [
      [1, 2, 'N'], [2, 5, [41, 1, 0, 1, 2952, 100]], [3, 2, 'E'], [4, 5, [28, 1, 58, 1, 4224, 100]], [6, 5, [37, 1]],
      [7, 5, [8, 1, 22, 1, 33, 1]], [0x1b, 7, 'UYDUYONTEMI'], [0x1d, 2, '2025:07:04'],
    ];
    const mainSize = directory(main(0, 0), 8).length;
    const exifAt = 8 + mainSize;
    const gpsAt = exifAt + directory(exif, exifAt).length;
    const previewAt = gpsAt + directory(gps, gpsAt).length;
    parts.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...number(42, 2), ...number(8, 4));
    parts.push(...directory(main(exifAt, gpsAt), 8, previewAt), ...directory(exif, exifAt), ...directory(gps, gpsAt));
    parts.push(...directory([[0x010f, 2, 'ONIZLEME samsung']], previewAt));
    return Uint8Array.from(parts);
  }

  const xmp = new TextEncoder().encode('<x exif:GPSLatitude="41,0.4N" xmp:CreateDate="2025-07-04T11:22:33" tiff:Model="SM-S921B"/>');
  /** What must not be found anywhere in the file once a part was removed. */
  const SECRETS = {
    location: ['41.0082', '41,0.4N', 'UYDUYONTEMI', 'Kadikoy'], date: ['2025:07:04', '2025-07-04', '98765', '+03:00'],
    camera: ['samsung', 'S921B', 'BENIMTELEFON', 'SERINO777', 'S24 arka', 'OZELMODEL'],
    other: ['SERINO777', 'S24 arka', 'ACIKLAMA', 'URETICINOTU', 'YORUM', 'GIZLINOT', 'Ada', 'BENIMTELEFON'],
  };
  const choices = Array.from({ length: 15 }, (_, i): Remove => {
    const bit = (n: number) => ((i + 1) & n) > 0;
    return { location: bit(1), date: bit(2), camera: bit(4), other: bit(8) };
  });
  const name = (remove: Remove) => CATEGORIES.filter((part) => remove[part]).join('+');
  const pictures = { jpeg: 'jpg', png: 'png', webp: 'webp' } as const;

  for (const little of [true, false]) {
    it.each(Object.keys(pictures) as (keyof typeof pictures)[])(`leaves no copy behind in %s (${little ? 'little' : 'big'} endian)`, (type) => {
      const plain = cleanFile(files[type]!, type, null);
      const file = addDetails(plain, pictures[type], { exif: cameraBlock(little), xmp });
      const before = readMetadata(file, type)!;
      expect(contents(before)).toEqual({ location: true, date: true, camera: true, other: true });
      for (const remove of choices) {
        const cleaned = removeParts(file, type, remove);
        const after = readMetadata(cleaned, type)!;
        for (const part of CATEGORIES) {
          expect(contents(after)[part], `${name(remove)}: ${part}`).toBe(!remove[part]);
          if (remove[part]) for (const secret of SECRETS[part]) expect(contains(cleaned, secret), `${name(remove)}: ${secret}`).toBe(false);
        }
        expect(after.orientation).toBe(6);
        // What was not chosen keeps its exact value.
        if (!remove.location) expect(after.location).toEqual(before.location);
        if (!remove.date) expect([after.date, after.dateOffset]).toEqual([before.date, before.dateOffset]);
        if (!remove.camera) expect([after.make, after.model]).toEqual(['samsung', 'SM-S921B']);
        // The picture itself is the same, byte for byte.
        expect(cleanFile(cleaned, type, null)).toEqual(plain);
        expect(removeParts(cleaned, type, remove)).toEqual(cleaned);
      }
    });
  }

  it.each(['jpeg', 'png', 'webp'] as const)('works on a real %s with a caption and a hidden video', (type) => {
    const cleaned = removeParts(files[type]!, type, { location: true, date: false, camera: false, other: false });
    expect(readMetadata(cleaned, type)).toEqual({
      date: '2026:03:12 14:05:09', dateOffset: '+03:00', make: 'Apple', model: 'iPhone 15', orientation: type === 'jpeg' ? 6 : 1,
      settings: true, other: false,
    });
    for (const secret of ['Istanbul', 'Gizli', 'GIZLIVIDEO', 'yorum']) expect(contains(cleaned, secret), secret).toBe(false);
  });

  it('gives a file without details back as it is and refuses what it cannot write', () => {
    const all = { location: true, date: true, camera: true, other: true };
    const plain = cleanFile(files.png!, 'png', null);
    expect(removeParts(plain, 'png', all)).toBe(plain);
    expect(() => removeParts(files.heic!, 'heic', all)).toThrow();
    expect(() => removeParts(files.jpeg!.slice(0, 40), 'jpeg', all)).toThrow();
  });

  it('never leaves a chosen part in a damaged file', () => {
    const all: Remove = { location: true, date: true, camera: false, other: false };
    for (const type of ['jpeg', 'png', 'webp'] as const) {
      for (let at = 0; at < files[type]!.length; at += 3) {
        const broken = files[type]!.slice();
        broken[at] = broken[at]! ^ 0xff;
        let cleaned: Uint8Array;
        try { cleaned = removeParts(broken, type, all); } catch { continue; }
        expect(contents(readMetadata(cleaned, type)!)).toMatchObject({ location: false, date: false });
      }
    }
  });
});

describe('JPG parts', () => {
  const jpeg = files.jpeg!;
  const part = (marker: number, text: string) =>
    [0xff, marker, (text.length + 2) >> 8, (text.length + 2) & 0xff, ...[...text].map((c) => c.charCodeAt(0))];
  const withParts = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat(), ...jpeg.slice(2)]);

  it('keeps the colour profile and drops hidden second pictures', () => {
    const file = withParts(part(0xe2, 'ICC_PROFILE\0\x01\x01renkler'), part(0xe2, 'MPF\0ikinci'), part(0xe1, 'baska'));
    const cleaned = cleanFile(file, 'jpeg', readMetadata(file, 'jpeg'));
    expect(contains(cleaned, 'renkler')).toBe(true);
    expect(contains(cleaned, 'ikinci') || contains(cleaned, 'baska')).toBe(false);
  });

  it('accepts a file without an end mark', () => {
    const cleaned = cleanFile(jpeg, 'jpeg', null);
    expect(cleanFile(cleaned.slice(0, -2), 'jpeg', null)).toEqual(cleaned);
  });

  it('spots print files with four colour channels', () => {
    expect(isPrintJpeg(jpeg)).toBe(false);
    const print = jpeg.slice();
    const frame = print.findIndex((byte, i) => byte === 0xff && print[i + 1] === 0xc0 && print[i + 4] === 8);
    print[frame + 9] = 4;
    expect(isPrintJpeg(print)).toBe(true);
  });
});

describe('the size on paper', () => {
  /** A block with nothing but 72 dots per centimetre. */
  const block = (little: boolean) => {
    const bytes = new Uint8Array(8 + 2 + 3 * 12 + 4 + 16);
    const view = new DataView(bytes.buffer);
    view.setUint16(0, little ? 0x4949 : 0x4d4d);
    view.setUint16(2, 42, little);
    view.setUint32(4, 8, little);
    view.setUint16(8, 3, little);
    [[0x011a, 5, 50], [0x011b, 5, 58], [0x0128, 3, 0]].forEach(([tag, type, at], i) => {
      view.setUint16(10 + i * 12, tag!, little);
      view.setUint16(12 + i * 12, type!, little);
      view.setUint32(14 + i * 12, 1, little);
      if (type === 5) view.setUint32(18 + i * 12, at!, little);
      else view.setUint16(18 + i * 12, 3, little);
    });
    for (const at of [50, 58]) {
      view.setUint32(at, 720, little);
      view.setUint32(at + 4, 10, little);
    }
    return bytes;
  };

  it.each([true, false])('is corrected in the block of the camera', (little) => {
    const bytes = block(little);
    expect(sizeExif(bytes, 300)).toBe(true);
    const view = new DataView(bytes.buffer);
    expect([50, 54, 58, 62].map((at) => view.getUint32(at, little))).toEqual([300, 1, 300, 1]);
    expect(view.getUint16(42, little)).toBe(2);
    expect(sizeExif(buildExif({ make: 'x', orientation: 1 })!, 300)).toBe(false);
  });

  it('stands in both places of a JPG, and the rest stays', () => {
    const before = addDetails(files.jpeg!, 'jpg', { exif: block(true), xmp: null });
    const after = sizeJpeg(before, 300);
    expect(after.length).toBe(before.length);
    expect(contains(after, 'JFIF\0\x01\x01\x01\x01\x2c\x01\x2c')).toBe(true);
    const at = new TextDecoder('latin1').decode(after).indexOf('Exif\0\0') + 6;
    expect(new DataView(after.buffer).getUint32(at + 50, true)).toBe(300);
  });

  it('gets a part of its own in a JPG without one', () => {
    const bare = files.jpeg!.slice(20); // Without the start and the JFIF part.
    const jpeg = Uint8Array.from([0xff, 0xd8, ...bare.subarray(bare.findIndex((byte, i) => byte === 0xff && bare[i + 1] === 0xdb))]);
    const sized = sizeJpeg(jpeg, 600);
    expect([...sized.subarray(0, 20)]).toEqual([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 2, 88, 2, 88, 0, 0]);
    expect(sized.subarray(20)).toEqual(jpeg.subarray(2));
  });

  it('is counted per metre in a PNG', () => {
    const sized = sizePng(files.png!, 300);
    const at = new TextDecoder('latin1').decode(sized).indexOf('pHYs');
    expect([...sized.subarray(at + 4, at + 13)]).toEqual([0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1]);
    expect(new TextDecoder('latin1').decode(sized).split('pHYs').length).toBe(2);
    expect(readMetadata(sized, 'png')).toEqual(readMetadata(files.png!, 'png'));
  });
});

describe('adding details to a new file', () => {
  it('works for every format, AVIF included', () => {
    const kept = { date: '2026:03:12 14:05:09', make: 'Apple', model: 'iPhone 15' };
    const plain = { jpg: 'jpeg', png: 'png', webp: 'webp' } as const;
    for (const [format, type] of Object.entries(plain) as [keyof typeof plain, 'jpeg' | 'png' | 'webp'][]) {
      const clean = cleanFile(files[type]!, type, null);
      expect(readMetadata(addDetails(clean, format, { exif: buildExif(kept), xmp: null }), type)).toEqual({ ...kept, orientation: 1, settings: false, other: false });
    }
    expect(readMetadata(addDetails(load(plainAvif), 'avif', { exif: buildExif(kept), xmp: null }), 'avif')).toEqual({ ...kept, orientation: 1, settings: false, other: false });
    expect(addDetails(load(plainAvif), 'avif', { exif: null, xmp: null })).toEqual(load(plainAvif));
  });
});

describe('carrying everything over', () => {
  const size: [number, number] = [640, 480];
  const outputs = {
    jpg: ['jpeg', cleanFile(files.jpeg!, 'jpeg', null)], png: ['png', cleanFile(files.png!, 'png', null)],
    webp: ['webp', cleanFile(files.webp!, 'webp', null)], avif: ['avif', load(plainAvif)],
  } as const;

  it.each(Object.keys(files) as InputType[])('works from %s to every format', (from) => {
    const found = readMetadata(files[from]!, from)!;
    const carried = detailsToCarry(files[from]!, from, found, size)[0]!;
    for (const [format, [type, bytes]] of Object.entries(outputs) as [keyof typeof outputs, (typeof outputs)[keyof typeof outputs]][]) {
      const made = addDetails(bytes, format, carried);
      expect(readMetadata(made, type), format).toEqual({ ...found, orientation: 1, other: expect.any(Boolean) });
      expect(made.length - bytes.length).toBeLessThanOrEqual(carriedSize(carried) + 200);
    }
  });

  it('keeps place, date and model when there is no room for the rest', () => {
    const found = readMetadata(files.jpeg!, 'jpeg')!;
    const carried = detailsToCarry(files.jpeg!, 'jpeg', found, size, { maxBytes: 1000 })[0]!;
    expect(detailsToCarry(files.jpeg!, 'jpeg', found, size, { maxBytes: 1000 }).at(-1)).toEqual({ exif: null, xmp: null });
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
        expect(() => addDetails(load(plainAvif), 'avif', detailsToCarry(broken, type, found, size)[0]!)).not.toThrow();
      }
    }
  });

  it('corrects captions and leaves out those that point to a hidden video', () => {
    const withXmp = (xmp: string) => {
      const bytes = addDetails(outputs.jpg[1], 'jpg', { exif: null, xmp: new TextEncoder().encode(xmp) });
      return detailsToCarry(bytes, 'jpeg', readMetadata(bytes, 'jpeg'), size)[0]!.xmp;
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

describe('listWork', () => {
  const found = readMetadata(files.jpeg!, 'jpeg');
  const clean = { orientation: 1, settings: false, other: false };
  const source: Source = { type: 'heic', animated: false, size: [4000, 3000], metadata: found };
  const result: Result = {
    blob: new Blob(), format: 'jpg', size: [2000, 1500], recompressed: true, flattened: false, remove: REMOVE_ALL, metadata: clean,
  };
  const keys = (s: Partial<Source>, r: Partial<Result>) =>
    listWork({ ...source, ...s }, { ...result, ...r }, null, NO_ORDER, 'tr').map(({ key }) => key);

  it('names every change', () => {
    expect(keys({}, {})).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repSettingsGone', 'repOtherGone',
    ]);
    expect(keys({ type: 'png', animated: true, metadata: clean }, { flattened: true, size: [4000, 3000] })).toEqual([
      'repFormat', 'repSameSize', 'repSavedAgain', 'repWhite', 'repFrame', 'repNoMetadata',
    ]);
    expect(keys({ type: 'jpeg' }, { recompressed: false })).toEqual([
      'repUntouched', 'repLocationGone', 'repDateGone', 'repCameraGone', 'repSettingsGone', 'repOtherGone',
    ]);
  });

  it('never claims that something was removed when it is still there or unknown', () => {
    expect(keys({}, { metadata: found })).toEqual([
      'repLocationKept', 'repFormat', 'repResized', 'repCompressed', 'repDateKept', 'repCameraKept', 'repSettingsKept', 'repOtherPartly',
    ]);
    expect(keys({}, { remove: REMOVE_NOTHING })).toEqual([
      'repFormat', 'repResized', 'repCompressed', 'repLocationLost', 'repDateLost', 'repCameraLost', 'repSettingsLost', 'repOtherLost',
    ]);
    expect(keys({}, { metadata: null })).toContain('repUnchecked');
    expect(keys({ metadata: null }, {})).toContain('repUnreadable');
    expect(keys({ type: 'gif', metadata: null }, {})).toContain('repUnreadable');
  });
});
