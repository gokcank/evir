import { addSpace, decode, encode, encodeWithin, hasTransparency, release, shrinkTo } from './convert/convert';
import type { Limits } from './convert/fit';
import { ConvertError, type InputType, type OutputFormat } from './convert/types';
import { feedCrop, placeInFeed } from './frame';
import { INSTAGRAM_WIDTH } from './goals';
import type { Bytes } from './metadata/bytes';
import { isPrintJpeg } from './metadata/jpeg';
import {
  addDetails, carriedSize, cleanedFormat, cleanFile, detailsToCarry, readMetadata, type Keep,
} from './metadata/metadata';
import type { Paper } from './print';
import type { Result, Source, Space } from './report';

export interface Order {
  /** `clean` only removes metadata, `fit` keeps within the limits, `format` only changes the format. */
  mode: 'clean' | 'fit' | 'format';
  format: OutputFormat;
  limits: Limits;
  keep: Keep;
  /** Set for the Instagram feed, which only shows certain shapes; `space` fills up the rest. */
  feed: { space: Space | null } | null;
  /** Set when the photo is going to be printed. */
  paper: Paper | null;
}

const MIME: Record<OutputFormat, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
const READ_AS: Record<OutputFormat, InputType> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif' };

/** A file that is already fine keeps its picture as it is; compressing it again would only cost quality. */
function reuse(bytes: Bytes, source: Source, { format, limits, keep }: Order): Bytes | null {
  const { maxSide = Infinity, maxWidth = Infinity, maxBytes = Infinity } = limits;
  // Some places ignore the turning mark, so photos that need it are made upright instead.
  if (!source.metadata || source.metadata.orientation !== 1 || Math.max(...source.size) > maxSide) return null;
  if (source.size[0] > maxWidth) return null;
  if (source.type === 'jpeg' && isPrintJpeg(bytes)) return null;
  if (keep.all && bytes.length <= maxBytes) return bytes;
  // Without a hidden video or preview it may still fit.
  const smaller = keep.all
    ? addDetails(bytes, format, detailsToCarry(bytes, source.type, source.metadata, keep, source.size, maxBytes)[0]!)
    : cleanFile(bytes, source.type, source.metadata, keep);
  return smaller.length <= maxBytes ? smaller : null;
}

const finish = (bytes: Bytes, format: OutputFormat, rest: Pick<Result, 'size' | 'recompressed' | 'flattened' | 'keptAll' | 'cropped' | 'framed' | 'paper'>): Result => ({
  ...rest, format, blob: new Blob([bytes], { type: MIME[format] }), metadata: readMetadata(bytes, READ_AS[format]),
});

export async function prepare(file: Blob, source: Source, order: Order, signal: AbortSignal): Promise<Result> {
  const { mode, format, limits, keep, feed, paper } = order;
  const crop = feed && feedCrop(source.size);
  const space = crop && feed.space;
  const shape: Pick<Result, 'cropped' | 'framed' | 'paper'> = { cropped: space ? null : crop, paper };
  const untouched = { size: source.size, recompressed: false, flattened: false, keptAll: keep.all, ...shape };

  if (mode === 'clean') {
    const own = cleanedFormat(source.type);
    if (!own || !source.metadata) throw new ConvertError('cannotClean');
    try {
      return finish(cleanFile(new Uint8Array(await file.arrayBuffer()), source.type, source.metadata, keep), own, untouched);
    } catch (cause) {
      throw new ConvertError('cannotClean', { cause });
    }
  }

  const fine = format === 'jpg' ? source.type === 'jpeg' && !space
    : mode === 'fit' && source.type === READ_AS[format] && !source.animated;
  if (fine) {
    const reused = reuse(new Uint8Array(await file.arrayBuffer()), source, order);
    if (reused) return finish(reused, format, untouched);
  }

  let picture = await decode(file, source.type, signal);
  try {
    const flattened = format === 'jpg' && source.type !== 'jpeg' && hasTransparency(picture);
    if (space) {
      const placement = placeInFeed(source.size, INSTAGRAM_WIDTH);
      const framed = addSpace(picture, placement, space);
      release(picture);
      picture = framed;
      shape.framed = { ...placement.photo, space };
    }
    const original = new Uint8Array(await file.arrayBuffer());
    const choices = (size: [number, number]) =>
      detailsToCarry(original, source.type, source.metadata, keep, size, limits.maxBytes);
    const pack = async (blob: Blob, size: [number, number], choice: number) => finish(
      addDetails(new Uint8Array(await blob.arrayBuffer()), format, choices(size)[choice]!), format,
      { size, recompressed: true, flattened, keptAll: keep.all, ...shape },
    );
    if (mode === 'format' || format !== 'jpg') {
      const small = shrinkTo(picture, limits);
      if (small !== picture) release(picture);
      picture = small;
      return await pack(await encode(picture, format, signal), [picture.width, picture.height], 0);
    }

    const sizes = choices([picture.width, picture.height]).map(carriedSize);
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
