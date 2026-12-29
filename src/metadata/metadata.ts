import type { FileFormat, InputType, OutputFormat } from '../convert/types';
import { FormatError, type Bytes } from './bytes';
import { adaptExif, buildExif, croppedExif, parseExif, selectExif, type Kept, type Metadata, type Remove } from './exif';
import { rewriteGif } from './gif';
import { addToAvif } from './heif';
import { rewriteJpeg } from './jpeg';
import { rewritePng } from './png';
import { readRaw } from './readers';
import { rewriteSvg } from './svg';
import { rewriteWebp } from './webp';

export type { Metadata, Remove } from './exif';

/** Null when the file cannot be read, so nothing can be said about it. */
export function readMetadata(bytes: Uint8Array, type: InputType): Metadata | null {
  try {
    const raw = readRaw(bytes, type);
    const found = parseExif(raw.exif ?? new Uint8Array());
    for (const xmp of raw.xmp) {
      if (/GPSLatitude|photoshop:City|Iptc4xmp(?:Core|Ext):(?:Location|City)/.test(new TextDecoder().decode(xmp))) {
        found.location ??= 'named';
      } else {
        found.other = true;
      }
    }
    found.other ||= raw.extras.length > 0;
    for (const photo of raw.photos ?? []) {
      const inside = readMetadata(photo.bytes, photo.type);
      if (!inside) {
        found.other = true; // Nobody knows, so it does not pass as clean.
        continue;
      }
      if (inside.location && typeof found.location !== 'object') found.location = inside.location;
      if (!found.date) [found.date, found.dateOffset] = [inside.date, inside.dateOffset];
      if (!found.make && !found.model) [found.make, found.model] = [inside.make, inside.model];
      found.settings ||= inside.settings;
      found.other ||= inside.other;
    }
    return found;
  } catch {
    return null;
  }
}

const mainDetails = ({ location, date, dateOffset, make, model }: Metadata, remove: Remove): Kept => ({
  ...(!remove.date && { date, dateOffset }), ...(!remove.camera && { make, model }),
  ...(!remove.location && location !== 'named' && { location }),
});

type Rewrite = (bytes: Uint8Array, exif: Uint8Array | null, xmp?: Uint8Array | null) => Bytes;
const REWRITERS: Partial<Record<InputType, Rewrite>> = {
  jpeg: rewriteJpeg, png: rewritePng, webp: rewriteWebp, gif: rewriteGif,
};

const CLEANED: Partial<Record<InputType, FileFormat>> = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', svg: 'svg' };

/** What a file stays when only its details go; null when that needs a new picture. */
export const cleanedFormat = (type: InputType): FileFormat | null => CLEANED[type] ?? null;

/** Removes all details; the picture data is copied byte for byte. */
export function cleanFile(bytes: Uint8Array, type: InputType, found: Metadata | null): Bytes {
  if (type === 'svg') return cleanDrawing(bytes, REMOVE_ALL);
  // Without its turning mark a photo taken upright would lie on its side.
  return REWRITERS[type]!(bytes, buildExif({ orientation: found?.orientation }));
}

export const CATEGORIES = ['location', 'date', 'camera', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

const every = (value: boolean): Remove => ({ location: value, date: value, camera: value, other: value });
export const REMOVE_NOTHING = every(false);
export const REMOVE_ALL = every(true);
export const removesAny = (remove: Remove) => CATEGORIES.some((part) => remove[part]);
export const removesAll = (remove: Remove) => CATEGORIES.every((part) => remove[part]);

/** Which of the four parts a file holds, in the way they are shown to the user. */
export const contents = (found: Metadata): Record<Category, boolean> => ({
  location: !!found.location, date: !!found.date, camera: !!(found.make || found.model), other: found.settings || found.other,
});

export const holdsAny = (found: Metadata) => Object.values(contents(found)).some(Boolean);

/** The promise is always checked on the new file itself; a file that cannot be read proves nothing. */
export const isGone = (left: Metadata | null, remove: Remove) =>
  !removesAny(remove) || (!!left && !CATEGORIES.some((part) => remove[part] && contents(left)[part]));

/**
 * Removes the chosen parts; the picture data is copied byte for byte. Captions, previews, hidden videos and the camera
 * maker's own block always go too, because they may hold another copy of a place or date and cannot be checked.
 */
export function removeParts(bytes: Bytes, type: InputType, remove: Remove): Bytes {
  const found = readMetadata(bytes, type);
  if (!found) throw new FormatError('cannot be read');
  if (!holdsAny(found)) return bytes;
  const rewrite = REWRITERS[type];
  if (!rewrite && type !== 'svg') throw new FormatError('cannot be written');
  const { exif } = readRaw(bytes, type);
  const cleaned = rewrite ? rewrite(bytes, exif ? selectExif(exif, remove) : null) : cleanDrawing(bytes, remove);
  if (!isGone(readMetadata(cleaned, type), remove)) throw new FormatError('something was left');
  return cleaned;
}

/** The photos inside a drawing are treated like any other. */
const cleanDrawing = (bytes: Uint8Array, remove: Remove) => rewriteSvg(bytes, (photo) => removeParts(photo.bytes, photo.type, remove));

/** What goes from the old file into the new one. */
export interface Carried {
  exif: Uint8Array | null;
  xmp: Uint8Array | null;
  /** Some of it had to be left out, because it may show what was cut off. */
  trimmed?: boolean;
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

/** Would show or describe parts that were cut off: hidden previews, depth pictures, marked faces and the shape of a panorama. */
const SHOWS_WHOLE = /x[am]pGImg|Thumbnails|\/9j\/|GImage:|GDepth:|mwg-rs:|MPReg:|GPano:/;

export interface Carrying {
  remove?: Remove;
  /** Set when the picture was cut, turned or covered, so nothing may show or describe the earlier one. */
  edited?: boolean;
  maxBytes?: number;
}

/**
 * What could go along into a newly made file, best first: everything, the camera's own block, only place, date and
 * model, and finally nothing, because a photo that misses its limit is of no use. As in `removeParts`, captions and
 * the camera maker's block stay behind as soon as any part has to go.
 */
export function detailsToCarry(
  bytes: Uint8Array, type: InputType, found: Metadata | null, size: [number, number],
  { remove = REMOVE_NOTHING, edited = false, maxBytes = Infinity }: Carrying = {},
): Carried[] {
  const nothing: Carried = { exif: null, xmp: null };
  // What is written in a photo inside a drawing is not about the drawing.
  if (!found || type === 'svg' || removesAll(remove)) return [nothing];
  const basic: Carried = { exif: buildExif(mainDetails(found, remove)), xmp: null };
  const last = [basic, nothing];
  try {
    const raw = readRaw(bytes, type);
    const some = removesAny(remove);
    const block = raw.exif && some ? selectExif(raw.exif, remove) : raw.exif;
    const { exif, trimmed } = !block ? { exif: null, trimmed: false }
      : edited ? croppedExif(block, size) : { exif: adaptExif(block, size), trimmed: false };
    const captions = some ? null : adaptXmp(raw.xmp);
    const xmp = captions && edited && SHOWS_WHOLE.test(new TextDecoder().decode(captions)) ? null : captions;
    const fits = (carried: Carried) => carriedSize(carried) <= maxBytes * MAX_SHARE
      && [carried.exif, carried.xmp].every((part) => !part || part.length <= MAX_PART);
    const main = { exif: exif ?? basic.exif, ...(trimmed && { trimmed }) };
    return [...[{ ...main, xmp }, { ...main, xmp: null }].filter(fits), ...last];
  } catch {
    return last;
  }
}

/** Puts the details into a newly made file. */
export function addDetails(bytes: Bytes, format: OutputFormat, { exif, xmp }: Carried): Bytes {
  if (!exif && !xmp) return bytes;
  if (format === 'avif') return addToAvif(bytes, exif, xmp);
  return REWRITERS[format === 'jpg' ? 'jpeg' : format]!(bytes, exif, xmp);
}

/** Room to leave for the details when a file has to stay below a limit. */
export const carriedSize = ({ exif, xmp }: Carried) => (exif ? exif.length + 16 : 0) + (xmp ? xmp.length + 48 : 0);
