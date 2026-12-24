import type { InputType, OutputFormat } from '../convert/types';
import { FormatError, type Bytes, type RawMetadata } from './bytes';
import { adaptExif, buildExif, parseExif, selectExif, type Kept, type Metadata, type Remove } from './exif';
import { addToAvif, readHeif } from './heif';
import { readJpeg, rewriteJpeg } from './jpeg';
import { readPng, rewritePng } from './png';
import { readWebp, rewriteWebp } from './webp';

export type { Metadata, Remove } from './exif';

const READERS: Partial<Record<InputType, (bytes: Uint8Array) => RawMetadata>> = {
  jpeg: readJpeg, png: readPng, webp: readWebp, heic: readHeif, avif: readHeif,
};

/** Null when this kind of file cannot be read, so nothing can be said about it. */
export function readMetadata(bytes: Uint8Array, type: InputType): Metadata | null {
  try {
    const raw = READERS[type]?.(bytes);
    if (!raw) return null;
    const found = parseExif(raw.exif ?? new Uint8Array());
    for (const xmp of raw.xmp) {
      if (/GPSLatitude|photoshop:City|Iptc4xmp(?:Core|Ext):(?:Location|City)/.test(new TextDecoder().decode(xmp))) {
        found.location ??= 'named';
      } else {
        found.other = true;
      }
    }
    found.other ||= raw.other;
    return found;
  } catch {
    return null;
  }
}

export interface Keep {
  /** Everything stays, as far as the new file can hold it; the other two only matter when this is off. */
  all: boolean;
  date: boolean;
  camera: boolean;
}

function keptDetails(found: Metadata | null, keep: Keep): Kept {
  const { location } = found ?? {};
  return {
    ...(keep.all && location !== 'named' && { location }),
    ...((keep.all || keep.date) && { date: found?.date, dateOffset: found?.dateOffset }),
    ...((keep.all || keep.camera) && { make: found?.make, model: found?.model }),
  };
}

const REWRITERS: Partial<Record<InputType, [
  OutputFormat, (bytes: Uint8Array, exif: Uint8Array | null, xmp?: Uint8Array | null) => Bytes,
]>> = {
  jpeg: ['jpg', rewriteJpeg], png: ['png', rewritePng], webp: ['webp', rewriteWebp],
};

export const cleanedFormat = (type: InputType): OutputFormat | null => REWRITERS[type]?.[0] ?? null;

/** Removes everything but the kept details; the picture data is copied byte for byte. */
export function cleanFile(bytes: Uint8Array, type: InputType, found: Metadata | null, keep: Keep): Bytes {
  // Without its turning mark a photo taken upright would lie on its side.
  return REWRITERS[type]![1](bytes, buildExif({ ...keptDetails(found, keep), orientation: found?.orientation }));
}

export const CATEGORIES = ['location', 'date', 'camera', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Which of the four parts a file holds, in the way they are shown to the user. */
export const contents = (found: Metadata): Record<Category, boolean> => ({
  location: !!found.location, date: !!found.date, camera: !!(found.make || found.model), other: found.settings || found.other,
});

/**
 * Removes the chosen parts; the picture data is copied byte for byte. Captions, previews, hidden videos and the camera
 * maker's own block always go too, because they may hold another copy of a place or date and cannot be checked.
 */
export function removeParts(bytes: Bytes, type: InputType, remove: Remove): Bytes {
  const found = readMetadata(bytes, type);
  const rewrite = REWRITERS[type]?.[1];
  if (!found || !rewrite) throw new FormatError('cannot be read');
  if (!Object.values(contents(found)).some(Boolean)) return bytes;
  const { exif } = READERS[type]!(bytes);
  const cleaned = rewrite(bytes, exif ? selectExif(exif, remove) : null);
  // The promise is checked on the new file itself.
  const left = readMetadata(cleaned, type);
  if (!left || CATEGORIES.some((part) => remove[part] && contents(left)[part])) throw new FormatError('something was left');
  return cleaned;
}

/** What goes from the old file into the new one. */
export interface Carried {
  exif: Uint8Array | null;
  xmp: Uint8Array | null;
}

/** These describe a video or second picture that a new file does not have, and galleries would look for it. */
const POINTS_ELSEWHERE = /MotionPhoto|MicroVideo|Container:Directory|hdrgm:|GainMap|HasExtendedXMP/;

function adaptXmp(xmp: readonly Uint8Array[]): Uint8Array | null {
  if (xmp.length !== 1) return null;
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(xmp[0]);
    if (POINTS_ELSEWHERE.test(content)) return null;
    return new TextEncoder().encode(content.replace(/(tiff:Orientation(?:\s*=\s*["']|>))\d/g, '$11'));
  } catch {
    return null; // Not in the usual encoding, so it could not be corrected.
  }
}

/** A JPG part cannot be longer than this, its name included. */
const MAX_PART = 65_000;
/** The photo itself needs the room more than its details do. */
const MAX_SHARE = 0.1;

/**
 * What could go along, best first: everything, the camera's own block, only place, date and model, and finally nothing,
 * because a photo that misses its limit is of no use.
 */
export function detailsToCarry(
  bytes: Uint8Array, type: InputType, found: Metadata | null, keep: Keep, size: [number, number], maxBytes = Infinity,
): Carried[] {
  const basic: Carried = { exif: buildExif(keptDetails(found, keep)), xmp: null };
  if (!keep.all || !found) return [basic];
  const last = [basic, { exif: null, xmp: null }];
  try {
    const raw = READERS[type]!(bytes);
    const exif = raw.exif ? adaptExif(raw.exif, size) : null;
    const xmp = adaptXmp(raw.xmp);
    const fits = (carried: Carried) => carriedSize(carried) <= maxBytes * MAX_SHARE
      && [carried.exif, carried.xmp].every((part) => !part || part.length <= MAX_PART);
    return [...[{ exif: exif ?? basic.exif, xmp }, { exif: exif ?? basic.exif, xmp: null }].filter(fits), ...last];
  } catch {
    return last;
  }
}

/** Puts the details into a newly made file. */
export function addDetails(bytes: Bytes, format: OutputFormat, { exif, xmp }: Carried): Bytes {
  if (!exif && !xmp) return bytes;
  if (format === 'avif') return addToAvif(bytes, exif, xmp);
  return REWRITERS[format === 'jpg' ? 'jpeg' : format]![1](bytes, exif, xmp);
}

/** Room to leave for the details when a file has to stay below a limit. */
export const carriedSize = ({ exif, xmp }: Carried) => (exif ? exif.length + 16 : 0) + (xmp ? xmp.length + 48 : 0);
