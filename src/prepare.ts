import { decode, encode, encodeWithin, hasTransparency, release } from './convert/convert';
import type { Limits } from './convert/fit';
import { ConvertError, type InputType, type OutputFormat } from './convert/types';
import type { Bytes } from './metadata/bytes';
import { isPrintJpeg } from './metadata/jpeg';
import {
  addDetails, cleanedFormat, cleanFile, detailsSize, keptDetails, readMetadata, type Keep,
} from './metadata/metadata';
import type { Result, Source } from './report';

export interface Order {
  /** `clean` only removes metadata, `fit` makes a JPG within the limits, `format` saves in the chosen format. */
  mode: 'clean' | 'fit' | 'format';
  format: OutputFormat;
  limits: Limits;
  keep: Keep;
}

const MIME: Record<OutputFormat, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
const READ_AS: Record<OutputFormat, InputType> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif' };

/** A JPG that is already fine keeps its picture as it is; compressing it again would only cost quality. */
function reuseJpeg(bytes: Uint8Array, source: Source, { limits, keep }: Order): Bytes | null {
  const { maxSide = Infinity, maxBytes = Infinity } = limits;
  // Some places ignore the turning mark, so photos that need it are made upright instead.
  if (!source.metadata || source.metadata.orientation !== 1 || Math.max(...source.size) > maxSide) return null;
  if (isPrintJpeg(bytes)) return null;
  const cleaned = cleanFile(bytes, 'jpeg', source.metadata, keep);
  return cleaned.length <= maxBytes ? cleaned : null;
}

const finish = (bytes: Bytes, format: OutputFormat, rest: Pick<Result, 'size' | 'recompressed' | 'flattened'>): Result => ({
  ...rest, format, blob: new Blob([bytes], { type: MIME[format] }), metadata: readMetadata(bytes, READ_AS[format]),
});

export async function prepare(file: Blob, source: Source, order: Order, signal: AbortSignal): Promise<Result> {
  const { mode, format, limits, keep } = order;
  const untouched = { size: source.size, recompressed: false, flattened: false };

  if (mode === 'clean') {
    const own = cleanedFormat(source.type);
    if (!own || !source.metadata) throw new ConvertError('cannotClean');
    try {
      return finish(cleanFile(new Uint8Array(await file.arrayBuffer()), source.type, source.metadata, keep), own, untouched);
    } catch (cause) {
      throw new ConvertError('cannotClean', { cause });
    }
  }

  if (source.type === 'jpeg' && format === 'jpg') {
    const reused = reuseJpeg(new Uint8Array(await file.arrayBuffer()), source, order);
    if (reused) return finish(reused, 'jpg', untouched);
  }

  const kept = keptDetails(source.metadata, keep);
  const picture = await decode(file, source.type, signal);
  try {
    const flattened = format === 'jpg' && source.type !== 'jpeg' && hasTransparency(picture);
    let blob: Blob;
    let size = source.size;
    if (mode === 'fit') {
      const maxBytes = limits.maxBytes && limits.maxBytes - detailsSize(kept);
      const fitted = await encodeWithin(picture, { ...limits, maxBytes }, signal);
      blob = fitted.blob;
      size = [fitted.width, fitted.height];
    } else {
      blob = await encode(picture, format, signal);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return finish(addDetails(bytes, format, kept) ?? bytes, format, { size, recompressed: true, flattened });
  } finally {
    release(picture);
  }
}
