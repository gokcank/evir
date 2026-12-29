import { addSpace, adjustLight, decode, drawEdited, encode, encodeWithin, hasTransparency, release, shrinkTo } from './convert/convert';
import type { Limits } from './convert/fit';
import { ConvertError, MIME, READ_AS, type FileFormat, type InputType, type OutputFormat } from './convert/types';
import { paintCovers } from './cover';
import { editedSize, isEdited, isReshaped, NO_EDIT, type Edit } from './edit';
import { feedCrop, placeInFeed } from './frame';
import { INSTAGRAM_WIDTH } from './goals';
import { isLit } from './light';
import type { Bytes } from './metadata/bytes';
import type { Remove } from './metadata/exif';
import { isPrintJpeg, sizeJpeg } from './metadata/jpeg';
import {
  addDetails, carriedSize, cleanedFormat, cleanFile, detailsToCarry, holdsAny, isGone, readMetadata, REMOVE_NOTHING, removeParts, removesAll,
  removesAny,
} from './metadata/metadata';
import { sizePng } from './metadata/png';
import { dpiAt, type Paper, type PrintSize } from './print';
import type { Result, Source, Space } from './report';
import { stored } from './stored';

/** Everything that is wanted for one photo. It is all done at once, so the picture is compressed only one time. */
export interface Order {
  edit: Edit;
  /** Null leaves the photo in its own format as far as browsers can write it. */
  format: OutputFormat | null;
  limits: Limits;
  /** Which details may not be in the new file. */
  remove: Remove;
  /** Set for the Instagram feed, which only shows certain shapes; `space` fills up the rest. */
  feed: { space: Space | null } | null;
  /** Set when the photo is going to be printed. */
  paper: Paper | null;
  /** The size on paper that the photo was cut to, to be written in the file. */
  print: PrintSize | null;
}

export const NO_ORDER: Order = { edit: NO_EDIT, format: null, limits: {}, remove: REMOVE_NOTHING, feed: null, paper: null, print: null };

/** Types that browsers cannot write become the closest one that opens everywhere. */
const SAVED_AS: Record<InputType, OutputFormat> = {
  jpeg: 'jpg', heic: 'jpg', png: 'png', gif: 'png', bmp: 'png', svg: 'png', webp: 'webp', avif: 'avif',
};

/** What the photo becomes when its picture has to be made again. */
const redrawnAs = ({ type }: Pick<Source, 'type'>, { format }: Pick<Order, 'format'>): OutputFormat => format ?? SAVED_AS[type];

/** Whether the order is about more than the details inside. */
const changesPicture = ({ size }: Pick<Source, 'size'>, { edit, format, limits, feed }: Order) =>
  format !== null || !!feed || Object.keys(limits).length > 0 || isEdited(size, edit);

/** The type of the new file. A picture that nobody touches keeps the type that browsers cannot write. */
export function savedAs(source: Source, order: Order): FileFormat {
  const kept = !changesPicture(source, order) && source.metadata && cleanedFormat(source.type);
  return kept || redrawnAs(source, order);
}

/** Whether the new file keeps the very picture of the old one, because only details inside it go. */
export const keepsPicture = (source: Source, order: Order) =>
  !changesPicture(source, order) && !!source.metadata && !!cleanedFormat(source.type);

/** Whether a moving picture will stand still afterwards, because only its first frame can be made again. */
export const losesMotion = (source: Source, order: Order) =>
  source.animated && !staysAsIs(source, order) && (changesPicture(source, order) || !cleanedFormat(source.type));

/** The space to put around the photo, if the feed would cut it otherwise. */
const spaceFor = (size: [number, number], { feed }: Order) => (feed && feedCrop(size) ? feed.space : null);

/** Only these two say how large they are on paper. */
const SIZERS: Partial<Record<FileFormat, (bytes: Bytes, dpi: number) => Bytes>> = { jpg: sizeJpeg, png: sizePng };

/** Nothing was asked for, or there is nothing to remove, so the photo can stay the very file it is. */
export function staysAsIs(source: Source, order: Order): boolean {
  if (changesPicture(source, order) || (order.print && SIZERS[savedAs(source, order)])) return false;
  return !removesAny(order.remove) || (!!source.metadata && !holdsAny(source.metadata));
}

/** A file that is already fine keeps its picture as it is; compressing it again would only cost quality. */
function reuse(bytes: Bytes, source: Source, { edit, format, limits, remove, feed, paper }: Order): Bytes | null {
  const { type, size, metadata, animated } = source;
  const { maxSide = Infinity, maxWidth = Infinity, maxBytes = Infinity } = limits;
  if (isEdited(size, edit) || Math.max(...size) > maxSide || size[0] > maxWidth) return null;
  // Meant for some other place than before. Many of those show only one frame, ignore the turning mark or refuse print files.
  if ((format || feed || paper) && (animated || metadata?.orientation !== 1 || (type === 'jpeg' && isPrintJpeg(bytes)))) return null;
  try {
    if (!removesAny(remove)) {
      if (bytes.length <= maxBytes) return bytes;
      // Without a hidden video or preview it may still fit.
      const smaller = addDetails(bytes, redrawnAs(source, { format }), detailsToCarry(bytes, type, metadata, size, { maxBytes })[0]!);
      return smaller.length <= maxBytes ? smaller : null;
    }
    if (!metadata) return null; // Nobody knows whether it has a turning mark that must stay.
    const cleaned = removesAll(remove) ? cleanFile(bytes, type, metadata) : removeParts(bytes, type, remove);
    return cleaned.length <= maxBytes && isGone(readMetadata(cleaned, type), remove) ? cleaned : null;
  } catch {
    return null; // It cannot be taken apart. A new picture without its details is always possible.
  }
}

/**
 * Makes the new file. It always starts from the original, so preparing again after a change never adds up the losses.
 * The order is fixed: cover, cut and turn, light and colour, make room for the feed, shrink, compress, add the details that stay.
 */
export async function prepare(file: Blob, source: Source, order: Order, signal: AbortSignal): Promise<Result> {
  const { edit, limits, remove, paper, print } = order;
  const kept = savedAs(source, order);
  const format = redrawnAs(source, order);
  const reshaped = isReshaped(source.size, edit);
  const whole = editedSize(source.size, edit);
  const space = spaceFor(whole, order);
  const shape: Pick<Result, 'cropped' | 'framed' | 'paper'> = { cropped: order.feed && !space ? feedCrop(whole) : null, paper };
  const finish = (bytes: Bytes, rest: Pick<Result, 'size' | 'recompressed' | 'flattened' | 'trimmed'>, type: FileFormat = format): Result => {
    const dpi = print && dpiAt(rest.size, print); // None when space around the photo gave it another shape.
    const sized = dpi ? SIZERS[type]?.(bytes, dpi) : undefined;
    const written = sized ?? bytes;
    return {
      ...rest, ...shape, remove, format: type, blob: new Blob([written], { type: MIME[type] }), metadata: readMetadata(written, READ_AS[type]),
      ...(sized && { sized: true }),
    };
  };

  const original = await stored(file);
  if (source.type === READ_AS[kept] && !space) {
    const reused = reuse(new Uint8Array(await original.arrayBuffer()), source, order);
    if (reused) return finish(reused, { size: source.size, recompressed: false, flattened: false }, kept);
  }

  let picture = await decode(original, source.type, signal);
  /** Lets go of the earlier picture at once; two full-size photos can be too much for a phone. */
  const replace = (next: HTMLCanvasElement) => {
    if (next !== picture) release(picture);
    picture = next;
  };
  try {
    signal.throwIfAborted();
    // Before anything else, so that nothing made from here on has ever seen what is under it.
    if (edit.covers.length) paintCovers(picture.getContext('2d')!, picture, source.size, edit.covers);
    if (reshaped) replace(drawEdited(picture, edit));
    if (isLit(edit.light)) await adjustLight(picture, edit.light, signal);
    const flattened = format === 'jpg' && source.type !== 'jpeg' && hasTransparency(picture);
    if (space) {
      const placement = placeInFeed(whole, INSTAGRAM_WIDTH);
      replace(addSpace(picture, placement, space));
      shape.framed = { ...placement.photo, space };
    }
    signal.throwIfAborted();

    const bytes = new Uint8Array(await original.arrayBuffer());
    const choices = (size: [number, number]) =>
      detailsToCarry(bytes, source.type, source.metadata, size, { remove, edited: reshaped || edit.covers.length > 0, maxBytes: limits.maxBytes });
    const pack = async (blob: Blob, size: [number, number], choice: number): Promise<Result> => {
      const made = new Uint8Array(await blob.arrayBuffer());
      const { trimmed, ...details } = choices(size)[choice]!;
      const rest = { size, recompressed: true, flattened };
      const result = finish(addDetails(made, format, details), { ...rest, trimmed });
      return isGone(result.metadata, remove) ? result : finish(made, rest);
    };
    if (format !== 'jpg') {
      replace(shrinkTo(picture, limits));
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

export type Outcome = { state: 'same' } | { state: 'made'; result: Result } | { state: 'failed'; error: unknown };

/**
 * Prepares several photos strictly one after another: a phone has no memory for two at a time. One that fails does not
 * hold up the others, and those that were finished before a stop stay.
 */
export async function prepareEach<T extends { file: Blob; source: Source }>(
  photos: readonly T[], orderFor: (photo: T) => Order, signal: AbortSignal,
  { onStart, onEnd }: { onStart: (photo: T) => void; onEnd: (photo: T, outcome: Outcome) => void },
  make: typeof prepare = prepare,
): Promise<void> {
  for (const photo of photos) {
    if (signal.aborted) return;
    onStart(photo);
    const order = orderFor(photo);
    let outcome: Outcome;
    try {
      outcome = staysAsIs(photo.source, order)
        ? { state: 'same' } : { state: 'made', result: await make(photo.file, photo.source, order, signal) };
    } catch (error) {
      outcome = { state: 'failed', error };
    }
    if (signal.aborted) return;
    onEnd(photo, outcome);
  }
}
