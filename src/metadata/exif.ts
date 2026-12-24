import { join, text, uint32, viewOf, type Bytes } from './bytes';

export interface Metadata {
  location?: { latitude: number; longitude: number } | 'named';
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

  const unusual = (tag: number) => !KNOWN.has(tag) && !TECHNICAL.has(tag);
  found.settings = [...main.entries.keys(), ...exif.keys()].some(unusual)
    || (!found.location && [...gps.keys()].some((tag) => tag > 0));
  found.other = main.next > 0;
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

/** Writes a new block that holds only the given details; null when there is nothing to keep. */
export function buildExif({ location, date, dateOffset, make, model, orientation = 1 }: Kept): Bytes | null {
  type Field = [tag: number, type: number, value: Uint8Array | number];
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
  // The positions are filled in below.
  if (details.length) main.push([TAG.exif, 4, 0]);
  if (place.length) main.push([TAG.gps, 4, 0]);
  if (main.length === 0) return null;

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
