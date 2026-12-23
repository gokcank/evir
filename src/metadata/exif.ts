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
  /** Anything else about the photo or its owner: settings, serial numbers, app names, captions, previews. */
  other: boolean;
}

export type Kept = Partial<Pick<Metadata, 'date' | 'dateOffset' | 'make' | 'model' | 'orientation'>>;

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

const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** Reads the TIFF block that every format uses for EXIF. Damaged parts are skipped. */
export function parseExif(tiff: Uint8Array): Metadata {
  const found: Metadata = { orientation: 1, other: false };
  if (tiff.length < 8) return found;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.length);
  const little = view.getUint16(0) === 0x4949;
  if ((!little && view.getUint16(0) !== 0x4d4d) || view.getUint16(2, little) !== 42) return found;

  interface Entry { type: number; count: number; at: number }
  const readDirectory = (offset: number): { entries: Map<number, Entry>; next: number } => {
    const entries = new Map<number, Entry>();
    if (offset < 8 || offset + 2 > tiff.length) return { entries, next: 0 };
    const count = view.getUint16(offset, little);
    for (let i = 0; i < count; i++) {
      const start = offset + 2 + i * 12;
      if (start + 12 > tiff.length) return { entries, next: 0 };
      const type = view.getUint16(start + 2, little);
      const length = view.getUint32(start + 4, little);
      const bytes = (TYPE_SIZES[type] ?? 0) * length;
      const at = bytes > 4 ? view.getUint32(start + 8, little) : start + 8;
      if (bytes > 0 && at + bytes <= tiff.length) entries.set(view.getUint16(start, little), { type, count: length, at });
    }
    const end = offset + 2 + count * 12;
    return { entries, next: end + 4 <= tiff.length ? view.getUint32(end, little) : 0 };
  };
  const text = (entry?: Entry) =>
    (entry && entry.type === 2
      ? new TextDecoder().decode(tiff.subarray(entry.at, entry.at + entry.count)).split('\0')[0]!.trim()
      : '') || undefined;
  const number = (entry?: Entry) => {
    if (!entry) return undefined;
    return entry.type === 3 ? view.getUint16(entry.at, little) : entry.type === 4 ? view.getUint32(entry.at, little) : undefined;
  };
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

  const main = readDirectory(view.getUint32(4, little));
  const exif = readDirectory(number(main.entries.get(TAG.exif)) ?? 0).entries;
  const gps = readDirectory(number(main.entries.get(TAG.gps)) ?? 0).entries;

  found.make = text(main.entries.get(TAG.make));
  found.model = text(main.entries.get(TAG.model));
  const orientation = number(main.entries.get(TAG.orientation)) ?? 1;
  if (orientation >= 1 && orientation <= 8) found.orientation = orientation;

  for (const [date, offset] of [
    [exif.get(TAG.dateOriginal), exif.get(TAG.offsetOriginal)],
    [exif.get(TAG.dateDigitized), exif.get(TAG.offsetDigitized)],
    [main.entries.get(TAG.dateTime), exif.get(TAG.offset)],
  ]) {
    const value = text(date);
    if (!value || !/^[12]\d{3}:[01]\d:[0-3]\d [0-2]\d:[0-5]\d:[0-6]\d$/.test(value)) continue; // Zeros mean "unknown".
    found.date = value;
    const zone = text(offset);
    if (zone && /^[+-]\d\d:\d\d$/.test(zone)) found.dateOffset = zone;
    break;
  }

  const latitude = degrees(gps.get(2), text(gps.get(1)), 90);
  const longitude = degrees(gps.get(4), text(gps.get(3)), 180);
  if (!Number.isNaN(latitude) && !Number.isNaN(longitude)) found.location = { latitude, longitude };

  const unusual = (tag: number) => !KNOWN.has(tag) && !TECHNICAL.has(tag);
  found.other = main.next > 0 || [...main.entries.keys(), ...exif.keys()].some(unusual)
    || (!found.location && [...gps.keys()].some((tag) => tag > 0));
  return found;
}

/** Writes a new block that holds only the given details; null when there is nothing to keep. */
export function buildExif({ date, dateOffset, make, model, orientation = 1 }: Kept): Uint8Array<ArrayBuffer> | null {
  const encoder = new TextEncoder();
  type Field = [tag: number, type: number, value: Uint8Array | number];
  const string = (tag: number, value?: string): Field[] => (value ? [[tag, 2, encoder.encode(`${value}\0`)]] : []);

  const main: Field[] = [...string(TAG.make, make), ...string(TAG.model, model)];
  if (orientation !== 1) main.push([TAG.orientation, 3, orientation]);
  const details: Field[] = [...string(TAG.dateOriginal, date), ...(date ? string(TAG.offsetOriginal, dateOffset) : [])];
  if (main.length + details.length === 0) return null;
  if (details.length) {
    main.push([TAG.exif, 4, 0]); // The position is filled in below.
    details.unshift([0x9000, 7, encoder.encode('0232')]);
  }

  const directorySize = (fields: Field[]) => {
    let size = 2 + fields.length * 12 + 4;
    for (const [, , value] of fields) if (typeof value !== 'number' && value.length > 4) size += value.length + (value.length % 2);
    return size;
  };
  const detailsAt = 8 + directorySize(main);
  const out = new Uint8Array(details.length ? detailsAt + directorySize(details) : detailsAt);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x4d4d002a);
  view.setUint32(4, 8);
  const write = (fields: Field[], at: number) => {
    view.setUint16(at, fields.length);
    let extra = at + 2 + fields.length * 12 + 4;
    fields.forEach(([tag, type, value], i) => {
      const start = at + 2 + i * 12;
      view.setUint16(start, tag);
      view.setUint16(start + 2, type);
      view.setUint32(start + 4, typeof value === 'number' ? 1 : value.length);
      if (tag === TAG.exif) view.setUint32(start + 8, detailsAt);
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
  if (details.length) write(details, detailsAt);
  return out;
}
