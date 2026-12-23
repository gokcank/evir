import type { InputType, OutputFormat } from '../convert/types';
import type { Bytes, RawMetadata } from './bytes';
import { buildExif, parseExif, type Kept, type Metadata } from './exif';
import { addExifToAvif, readHeif } from './heif';
import { readJpeg, rewriteJpeg } from './jpeg';
import { readPng, rewritePng } from './png';
import { readWebp, rewriteWebp } from './webp';

export type { Metadata } from './exif';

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
  date: boolean;
  camera: boolean;
}

export function keptDetails(found: Metadata | null, keep: Keep): Kept {
  return {
    ...(keep.date && { date: found?.date, dateOffset: found?.dateOffset }),
    ...(keep.camera && { make: found?.make, model: found?.model }),
  };
}

const REWRITERS: Partial<Record<InputType, [OutputFormat, (bytes: Uint8Array, exif: Uint8Array | null) => Bytes]>> = {
  jpeg: ['jpg', rewriteJpeg], png: ['png', rewritePng], webp: ['webp', rewriteWebp],
};

export const cleanedFormat = (type: InputType): OutputFormat | null => REWRITERS[type]?.[0] ?? null;

/** Removes everything but the kept details; the picture data is copied byte for byte. */
export function cleanFile(bytes: Uint8Array, type: InputType, found: Metadata | null, keep: Keep): Bytes {
  // Without its turning mark a photo taken upright would lie on its side.
  return REWRITERS[type]![1](bytes, buildExif({ ...keptDetails(found, keep), orientation: found?.orientation }));
}

/** Puts the kept details into a newly made file. */
export function addDetails(bytes: Uint8Array, format: OutputFormat, kept: Kept): Bytes | null {
  const exif = buildExif(kept);
  if (!exif) return null;
  if (format === 'avif') return addExifToAvif(bytes, exif);
  return REWRITERS[format === 'jpg' ? 'jpeg' : format]![1](bytes, exif);
}

/** Room to leave for the details when a file has to stay below a limit. */
export const detailsSize = (kept: Kept) => {
  const exif = buildExif(kept);
  return exif ? exif.length + 16 : 0;
};
