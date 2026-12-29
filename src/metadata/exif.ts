import { join, text, uint32, viewOf, type Bytes } from './bytes';

export interface Metadata {
  location?: { latitude: number; longitude: number } | 'named';
  /** There was a place, but Android blanked it before handing the photo over. */
  locationHidden?: boolean;
  /** As cameras write it: `2026:03:12 14:05:00`. */
  date?: string;
  /** Time zone of the date, such as `+03:00`. */
  dateOffset?: string;
  make?: string;
  model?: string;
  /** 1 is upright; 2 to 8 tell viewers to turn or mirror the photo. */
  orientation: number;
  /** Finer details from the camera or app: settings, serial numbers, app names. */
  settings: boolean;
  /** Anything outside the camera's own block, such as captions, previews or a hidden video. */
  other: boolean;
}

export type Kept = Partial<Pick<Metadata, 'date' | 'dateOffset' | 'make' | 'model' | 'orientation'>> & {
  location?: { latitude: number; longitude: number };
};

const TAG = {
  make: 0x010f, model: 0x0110, orientation: 0x0112, dateTime: 0x0132, exif: 0x8769, gps: 0x8825,
  dateOriginal: 0x9003, dateDigitized: 0x9004, offset: 0x9010, offsetOriginal: 0x9011, offsetDigitized: 0x9012,
} as const;

/** Describe the pixels or the format itself, so they are not worth reporting. */
const TECHNICAL = new Set([
  0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0115, 0x011a, 0x011b, 0x0128, 0x0211, 0x0212, 0x0213, 0x0214,
  0x9000, 0x9101, 0xa000, 0xa001, 0xa002, 0xa003, 0xa005,
]);
const KNOWN = new Set<number>(Object.values(TAG));

/** Values that no longer fit once the picture was drawn again. */
const PIXELS = { width: [0x0100, 0xa002], height: [0x0101, 0xa003], colorSpace: 0xa001 } as const;
const INTEROP = 0xa005;
const PREVIEW = { at: 0x0201, length: 0x0202 } as const;

const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

interface Entry { type: number; at: number; count: number; bytes: number }
interface Directory { entries: Map<number, Entry>; end: number; next: number }

/** Finds the way around the TIFF block that every format uses for EXIF. Damaged parts are skipped. */
function openTiff(tiff: Uint8Array) {
  if (tiff.length < 8) return null;
  const view = viewOf(tiff);
  const little = view.getUint16(0) === 0x4949;
  if ((!little && view.getUint16(0) !== 0x4d4d) || view.getUint16(2, little) !== 42) return null;

  const directory = (offset: number): Directory => {
    const entries = new Map<number, Entry>();
    if (offset < 8 || offset + 2 > tiff.length) return { entries, end: 0, next: 0 };
    const count = view.getUint16(offset, little);
    const end = offset + 2 + count * 12;
    for (let start = offset + 2; start < end; start += 12) {
      if (start + 12 > tiff.length) return { entries, end: tiff.length, next: 0 };
      const type = view.getUint16(start + 2, little);
      const length = view.getUint32(start + 4, little);
      const bytes = (TYPE_SIZES[type] ?? 0) * length;
      const at = bytes > 4 ? view.getUint32(start + 8, little) : start + 8;
      if (bytes > 0 && at + bytes <= tiff.length) entries.set(view.getUint16(start, little), { type, count: length, at, bytes });
    }
    return { entries, end: Math.min(end + 4, tiff.length), next: end + 4 <= tiff.length ? view.getUint32(end, little) : 0 };
  };
  const number = (entry?: Entry) => {
    if (!entry) return undefined;
    return entry.type === 3 ? view.getUint16(entry.at, little) : entry.type === 4 ? view.getUint32(entry.at, little) : undefined;
  };
  const main = directory(view.getUint32(4, little));
  const exif = directory(number(main.entries.get(TAG.exif)) ?? 0);
  const gps = directory(number(main.entries.get(TAG.gps)) ?? 0);
  return { view, little, directory, number, main, exif, gps };
}

export function parseExif(tiff: Uint8Array): Metadata {
  const found: Metadata = { orientation: 1, settings: false, other: false };
  const opened = openTiff(tiff);
  if (!opened) return found;
  const { view, little, number, main } = opened;
  const [exif, gps] = [opened.exif.entries, opened.gps.entries];
  const readText = (entry?: Entry) =>
    (entry && entry.type === 2
      ? new TextDecoder().decode(tiff.subarray(entry.at, entry.at + entry.count)).split('\0')[0]!.trim()
      : '') || undefined;
  const degrees = (value: Entry | undefined, direction: string | undefined, limit: number) => {
    if (!value || value.type !== 5 || value.count < 3 || !direction) return NaN;
    const [d, m, s] = [0, 8, 16].map((step) => {
      const divisor = view.getUint32(value.at + step + 4, little);
      const top = view.getUint32(value.at + step, little);
      return divisor ? top / divisor : step === 0 ? NaN : 0;
    }) as [number, number, number];
    const total = d + m / 60 + s / 3600;
    return total <= limit ? (/^[SW]/i.test(direction) ? -total : total) : NaN;
  };

  found.make = readText(main.entries.get(TAG.make));
  found.model = readText(main.entries.get(TAG.model));
  const orientation = number(main.entries.get(TAG.orientation)) ?? 1;
  if (orientation >= 1 && orientation <= 8) found.orientation = orientation;

  for (const [date, offset] of [
    [exif.get(TAG.dateOriginal), exif.get(TAG.offsetOriginal)],
    [exif.get(TAG.dateDigitized), exif.get(TAG.offsetDigitized)],
    [main.entries.get(TAG.dateTime), exif.get(TAG.offset)],
  ]) {
    const value = readText(date);
    if (!value || !/^[12]\d{3}:[01]\d:[0-3]\d [0-2]\d:[0-5]\d:[0-6]\d$/.test(value)) continue; // Zeros mean "unknown".
    found.date = value;
    const zone = readText(offset);
    if (zone && /^[+-]\d\d:\d\d$/.test(zone)) found.dateOffset = zone;
    break;
  }

  const latitude = degrees(gps.get(2), readText(gps.get(1)), 90);
  const longitude = degrees(gps.get(4), readText(gps.get(3)), 180);
  if (!Number.isNaN(latitude) && !Number.isNaN(longitude)) found.location = { latitude, longitude };

  // Android overwrites the values with zeros and leaves the entries, direction letters included.
  const blank = (entry?: Entry) => !entry || tiff.subarray(entry.at, entry.at + entry.bytes).every((byte) => byte === 0);
  if (!found.location && gps.has(2) && gps.has(4) && [1, 2, 3, 4].every((tag) => blank(gps.get(tag)))) found.locationHidden = true;

  const unusual = (tag: number) => !KNOWN.has(tag) && !TECHNICAL.has(tag);
  found.settings = [...main.entries.keys(), ...exif.keys()].some(unusual)
    || (!found.location && [...gps].some(([tag, entry]) => tag > 0 && !(found.locationHidden && blank(entry))));
  found.other = main.next > 0;
  return found;
}

const RESOLUTION = { x: 0x011a, y: 0x011b, unit: 0x0128 } as const;

/** Corrects how large the picture is on paper, right in the block, where that is written. */
export function sizeExif(tiff: Uint8Array, dpi: number): boolean {
  const opened = openTiff(tiff);
  if (!opened) return false;
  const { view, little, main: { entries } } = opened;
  let found = false;
  for (const tag of [RESOLUTION.x, RESOLUTION.y]) {
    const entry = entries.get(tag);
    if (entry?.type !== 5) continue;
    view.setUint32(entry.at, dpi, little);
    view.setUint32(entry.at + 4, 1, little);
    found = true;
  }
  const unit = entries.get(RESOLUTION.unit);
  if (unit?.type === 3) view.setUint16(unit.at, 2, little); // Inches, which is also what a missing one means.
  return found;
}

/**
 * Copies the whole block for a picture that was drawn again: upright, with its new size and without the old preview.
 * Nothing is moved, because the camera maker's own part may point to fixed places.
 */
export function adaptExif(tiff: Uint8Array, [width, height]: [number, number]): Bytes | null {
  const opened = openTiff(tiff);
  if (!opened || opened.main.entries.size === 0) return null;
  const { little, directory, number, main, exif, gps } = opened;
  const interop = directory(number(exif.entries.get(INTEROP)) ?? 0);
  const inUse = [main, exif, gps, interop].flatMap(({ entries, end }) =>
    [{ from: 0, to: end }, ...[...entries.values()].map(({ at, bytes }) => ({ from: at, to: at + bytes }))]);

  const copy = tiff.slice();
  const view = viewOf(copy);
  if (main.next > 0) {
    const preview = directory(main.next).entries;
    const from = number(preview.get(PREVIEW.at)) ?? 0;
    const to = from + (number(preview.get(PREVIEW.length)) ?? 0);
    if (from > 0 && !inUse.some((part) => part.from > 0 && part.from < to && from < part.to)) copy.fill(0, from, to);
    view.setUint32(main.end - 4, 0, little);
  }
  const set = (entry: Entry | undefined, value: number) => {
    if (entry?.type === 3) view.setUint16(entry.at, value, little);
    else if (entry?.type === 4) view.setUint32(entry.at, value, little);
  };
  set(main.entries.get(TAG.orientation), 1);
  set(exif.entries.get(PIXELS.colorSpace), 1);
  for (const { entries } of [main, exif]) {
    for (const tag of PIXELS.width) set(entries.get(tag), width);
    for (const tag of PIXELS.height) set(entries.get(tag), height);
  }
  return copy.slice(0, Math.max(...inUse.map(({ to }) => to)));
}

/** Where a preview that is not a JPG would be. */
const STRIPS = 0x0111;
/** How a JPG goes on after its first byte, which some cameras change in the previews they hide. */
const JPEG_GOES_ON = [0xdb, 0xe0, 0xe1, 0xc0, 0xc4];

/**
 * The block for a photo that lost a part of its picture. Camera makers hide more previews in blocks of their own, and those
 * would still show what was cut off. When there may be one, only the entries known to be harmless are copied.
 */
export function croppedExif(tiff: Uint8Array, size: [number, number]): { exif: Bytes | null; trimmed: boolean } {
  const showsPicture = (bytes: Uint8Array) =>
    bytes.some((byte, i) => byte === 0xd8 && bytes[i + 1] === 0xff && JPEG_GOES_ON.includes(bytes[i + 2]!));
  const exif = adaptExif(tiff, size);
  if (!exif) return { exif, trimmed: false };
  const opened = openTiff(tiff)!;
  const strips = opened.main.next > 0 && opened.directory(opened.main.next).entries.has(STRIPS);
  if (!strips && !showsPicture(exif)) return { exif, trimmed: false };
  const plain = selectExif(tiff, { location: false, date: false, camera: false, other: false });
  const adapted = plain && adaptExif(plain, size);
  return { exif: adapted && !showsPicture(adapted) ? adapted : null, trimmed: true };
}

type Field = [tag: number, type: number, value: Uint8Array | number];

/** Puts the three lists into one block; null when all of them are empty. */
function writeBlock(main: Field[], details: Field[], place: Field[]): Bytes | null {
  // The positions are filled in below.
  if (details.length) main.push([TAG.exif, 4, 0]);
  if (place.length) main.push([TAG.gps, 4, 0]);
  if (main.length === 0) return null;
  for (const fields of [main, details, place]) fields.sort(([a], [b]) => a - b); // The format asks for this order.

  const directorySize = (fields: Field[]) => {
    if (fields.length === 0) return 0;
    let size = 2 + fields.length * 12 + 4;
    for (const [, , value] of fields) if (typeof value !== 'number' && value.length > 4) size += value.length + (value.length % 2);
    return size;
  };
  const detailsAt = 8 + directorySize(main);
  const placeAt = detailsAt + directorySize(details);
  const out = new Uint8Array(placeAt + directorySize(place));
  const view = viewOf(out);
  view.setUint32(0, 0x4d4d002a);
  view.setUint32(4, 8);
  const write = (fields: Field[], at: number) => {
    if (fields.length === 0) return;
    view.setUint16(at, fields.length);
    let extra = at + 2 + fields.length * 12 + 4;
    fields.forEach(([tag, type, value], i) => {
      const start = at + 2 + i * 12;
      view.setUint16(start, tag);
      view.setUint16(start + 2, type);
      view.setUint32(start + 4, typeof value === 'number' ? 1 : value.length / TYPE_SIZES[type]!);
      if (tag === TAG.exif) view.setUint32(start + 8, detailsAt);
      else if (tag === TAG.gps) view.setUint32(start + 8, placeAt);
      else if (typeof value === 'number') view.setUint16(start + 8, value);
      else if (value.length <= 4) out.set(value, start + 8);
      else {
        view.setUint32(start + 8, extra);
        out.set(value, extra);
        extra += value.length + (value.length % 2);
      }
    });
  };
  write(main, 8);
  write(details, detailsAt);
  write(place, placeAt);
  return out;
}

/** Writes a new block that holds only the given details; null when there is nothing to keep. */
export function buildExif({ location, date, dateOffset, make, model, orientation = 1 }: Kept): Bytes | null {
  const string = (tag: number, value?: string): Field[] => (value ? [[tag, 2, text(`${value}\0`)]] : []);
  const angle = (tag: number, value: number): Field => {
    const parts = Math.round(Math.abs(value) * 3600 * 10_000); // Ten thousandths of a second are a few millimetres.
    const seconds = parts % 600_000;
    const minutes = (parts - seconds) / 600_000;
    return [tag, 5, join([Math.floor(minutes / 60), 1, minutes % 60, 1, seconds, 10_000].map((n) => uint32(n)))];
  };

  const main: Field[] = [...string(TAG.make, make), ...string(TAG.model, model)];
  if (orientation !== 1) main.push([TAG.orientation, 3, orientation]);
  const details: Field[] = [...string(TAG.dateOriginal, date), ...(date ? string(TAG.offsetOriginal, dateOffset) : [])];
  if (details.length) details.unshift([0x9000, 7, text('0232')]);
  const place: Field[] = location ? [
    [0, 1, Uint8Array.of(2, 3, 0, 0)],
    ...string(1, location.latitude < 0 ? 'S' : 'N'), angle(2, location.latitude),
    ...string(3, location.longitude < 0 ? 'W' : 'E'), angle(4, location.longitude),
  ] : [];
  return writeBlock(main, details, place);
}

/** What the user wants gone. */
export interface Remove { location: boolean; date: boolean; camera: boolean; other: boolean }

const DATE_TAGS = [TAG.dateTime, TAG.dateOriginal, TAG.dateDigitized, TAG.offset, TAG.offsetOriginal, TAG.offsetDigitized];
const SECOND_FRACTIONS = [0x9290, 0x9291, 0x9292];
const GPS_DATE_TAGS = [0x07, 0x1d];
/** Lens, software and serial numbers give the model away: "iPhone 15 back camera" or a Samsung firmware name. */
const CAMERA_TAGS = [TAG.make, TAG.model, 0x0131, 0x013c, 0xa420, 0xa431, 0xa432, 0xa433, 0xa434, 0xa435];
/** Describe the picture itself, plus the photographer's name and copyright notice. */
const PLAIN_MAIN = [0x011a, 0x011b, 0x0128, 0x013b, 0x0213, 0x8298];
/**
 * Numbers the camera chose for the shot, and its owner's name. Comments and the maker's own block are missing on purpose:
 * nobody can tell what is inside.
 */
const PLAIN_SETTINGS = [
  0x829a, 0x829d, 0x8822, 0x8827, 0x8830, 0x8831, 0x8832, 0x8833, 0x8834, 0x8835, 0x9000, 0x9101, 0x9102, 0x9201, 0x9202, 0x9203,
  0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0x9214, 0xa000, 0xa001, 0xa002, 0xa003, 0xa20e, 0xa20f, 0xa210, 0xa214,
  0xa215, 0xa217, 0xa300, 0xa301, 0xa401, 0xa402, 0xa403, 0xa404, 0xa405, 0xa406, 0xa407, 0xa408, 0xa409, 0xa40a, 0xa40c, 0xa430,
];
const MAX_VALUE = 4096;
/** Size of the numbers inside each type, which have to be turned around when the byte order changes. */
const NUMBER_SIZES = [0, 1, 1, 2, 4, 4, 1, 1, 2, 4, 4, 4, 8];

/**
 * Makes a new block without the parts to remove. Only tags known to be harmless are copied, so a second copy of a place
 * or date in some unusual corner cannot slip through.
 */
export function selectExif(tiff: Uint8Array, remove: Remove): Bytes | null {
  const opened = openTiff(tiff);
  if (!opened) return null;
  const { little, main, exif, gps } = opened;
  const found = parseExif(tiff);
  const copy = ({ entries }: Directory, allowed: (tag: number) => boolean): Field[] =>
    [...entries].filter(([tag, { bytes }]) => allowed(tag) && bytes <= MAX_VALUE).map(([tag, { type, at, bytes }]) => {
      const value = tiff.slice(at, at + bytes);
      const size = NUMBER_SIZES[type]!;
      if (little) for (let i = 0; i + size <= value.length; i += size) value.subarray(i, i + size).reverse();
      return [tag, type, value];
    });

  // Without the other details only the dates and places that were shown to the user stay.
  const dates = remove.date ? [] : !remove.other ? [...DATE_TAGS, ...SECOND_FRACTIONS] : found.date ? DATE_TAGS : [];
  const camera = remove.camera ? [] : remove.other ? [TAG.make, TAG.model] : CAMERA_TAGS;
  const plain = remove.other ? [] : [...PLAIN_MAIN, ...PLAIN_SETTINGS];
  const allowed = new Set<number>([...dates, ...camera, ...plain]);
  const keepsPlace = !remove.location && !found.locationHidden && (!remove.other || found.location);
  const fields = copy(main, (tag) => allowed.has(tag));
  if (found.orientation !== 1) fields.push([TAG.orientation, 3, found.orientation]);
  return writeBlock(
    fields,
    copy(exif, (tag) => allowed.has(tag)),
    keepsPlace ? copy(gps, (tag) => !(remove.date && GPS_DATE_TAGS.includes(tag))) : [],
  );
}

/** One entry as it is stored; `numbers` is empty for text and for data without a meaning of its own. */
export interface ExifField { place: 'main' | 'exif' | 'gps'; tag: number; type: number; bytes: Uint8Array; numbers: number[] }

/** Every entry that says something about the photo, for people who want to see all of it. */
export function readFields(tiff: Uint8Array): { fields: ExifField[]; preview: boolean } {
  const opened = openTiff(tiff);
  if (!opened) return { fields: [], preview: false };
  const { view, little, main, exif, gps } = opened;
  const readers: Record<number, (at: number) => number> = {
    3: (at) => view.getUint16(at, little), 4: (at) => view.getUint32(at, little),
    5: (at) => view.getUint32(at, little) / view.getUint32(at + 4, little),
    8: (at) => view.getInt16(at, little), 9: (at) => view.getInt32(at, little),
    10: (at) => view.getInt32(at, little) / view.getInt32(at + 4, little),
    11: (at) => view.getFloat32(at, little), 12: (at) => view.getFloat64(at, little),
  };
  const list = (place: ExifField['place'], { entries }: Directory) => [...entries].map(([tag, { type, at, count, bytes }]): ExifField => {
    const read = type === 1 && count <= 4 ? (from: number) => tiff[from]! : readers[type];
    const step = TYPE_SIZES[type]!;
    const numbers = read ? Array.from({ length: Math.min(count, 16) }, (_, i) => read(at + i * step)).filter(Number.isFinite) : [];
    return { place, tag, type, bytes: tiff.subarray(at, at + bytes), numbers };
  });
  const pointers: number[] = [TAG.exif, TAG.gps, TAG.orientation];
  const fields = [
    ...[...list('main', main), ...list('exif', exif)].filter(({ tag }) => !TECHNICAL.has(tag) && !pointers.includes(tag)),
    ...list('gps', gps).filter(({ tag, bytes }) => tag > 0 && bytes.some((byte) => byte !== 0)),
  ];
  return { fields, preview: main.next > 0 };
}
