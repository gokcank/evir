import { decode, encode, encodeWithin, hasTransparency, release } from './convert/convert';
import type { Limits } from './convert/fit';
import { ConvertError, type InputType, type OutputFormat } from './convert/types';
import type { Bytes } from './metadata/bytes';
import { isPrintJpeg } from './metadata/jpeg';
import {
  addDetails, carriedSize, cleanedFormat, cleanFile, detailsToCarry, readMetadata, type Keep,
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
function reuseJpeg(bytes: Bytes, source: Source, { limits, keep }: Order): Bytes | null {
  const { maxSide = Infinity, maxBytes = Infinity } = limits;
  // Some places ignore the turning mark, so photos that need it are made upright instead.
  if (!source.metadata || source.metadata.orientation !== 1 || Math.max(...source.size) > maxSide) return null;
  if (isPrintJpeg(bytes)) return null;
  if (keep.all && bytes.length <= maxBytes) return bytes;
  // Without a hidden video or preview it may still fit.
  const smaller = keep.all
    ? addDetails(bytes, 'jpg', detailsToCarry(bytes, 'jpeg', source.metadata, keep, source.size, maxBytes)[0]!)
    : cleanFile(bytes, 'jpeg', source.metadata, keep);
  return smaller.length <= maxBytes ? smaller : null;
}

const finish = (bytes: Bytes, format: OutputFormat, rest: Pick<Result, 'size' | 'recompressed' | 'flattened' | 'keptAll'>): Result => ({
  ...rest, format, blob: new Blob([bytes], { type: MIME[format] }), metadata: readMetadata(bytes, READ_AS[format]),
});

export async function prepare(file: Blob, source: Source, order: Order, signal: AbortSignal): Promise<Result> {
  const { mode, format, limits, keep } = order;
  const untouched = { size: source.size, recompressed: false, flattened: false, keptAll: keep.all };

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

  const picture = await decode(file, source.type, signal);
  try {
    const flattened = format === 'jpg' && source.type !== 'jpeg' && hasTransparency(picture);
    const original = new Uint8Array(await file.arrayBuffer());
    const choices = (size: [number, number]) =>
      detailsToCarry(original, source.type, source.metadata, keep, size, limits.maxBytes);
    const pack = async (blob: Blob, size: [number, number], choice: number) => finish(
      addDetails(new Uint8Array(await blob.arrayBuffer()), format, choices(size)[choice]!), format,
      { size, recompressed: true, flattened, keptAll: keep.all },
    );
    if (mode === 'format') return await pack(await encode(picture, format, signal), source.size, 0);

    const sizes = choices(source.size).map(carriedSize);
    for (let choice = 0; ; choice++) {
      try {
        const maxBytes = limits.maxBytes && limits.maxBytes - sizes[choice]!;
        const { blob, width, height } = await encodeWithin(picture, { ...limits, maxBytes }, signal);
        return await pack(blob, [width, height], choice);
      } catch (error) {
        const tooBig = error instanceof ConvertError && error.code === 'cannotFit';
        if (!tooBig || choice === sizes.length - 1) throw error;
      }
    }
  } finally {
    release(picture);
  }
}
