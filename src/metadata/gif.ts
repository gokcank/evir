import { ascii, FormatError, join, type Bytes, type Extra, type RawMetadata } from './bytes';

/** Application parts that decide how the picture looks: how often it repeats, and its colours. */
const NEEDED = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012']);
const XMP = 'XMP DataXMP';
/** XMP is written as plain text; these bytes behind it lead readers that expect short pieces to its end. */
const XMP_TAIL = 258;

const TRAILER = 0x3b;

interface Part { start: number; end: number; extra?: Extra; xmp?: Uint8Array }

/** Goes through the file the way browsers do: anything they do not know is the end of the picture. */
function readParts(bytes: Uint8Array): { parts: Part[]; behind: number } {
  if (!/^GIF8[79]a$/.test(ascii(bytes, 0, 6)) || bytes.length < 13) throw new FormatError('not a GIF');
  const colors = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Behind the pieces that start here, each with its length in front. */
  const skip = (at: number) => {
    while (bytes[at]) at += bytes[at]! + 1;
    return Math.min(at + 1, bytes.length);
  };
  const pieces = (at: number) => {
    const found: Uint8Array[] = [];
    for (; bytes[at]; at += bytes[at]! + 1) found.push(bytes.subarray(at + 1, at + 1 + bytes[at]!));
    return join(found);
  };
  let at = 13 + colors(bytes[10]!);
  const parts: Part[] = [{ start: 0, end: at }];
  /** Tells how the next picture is shown, so it has to go when that turns out to be text. */
  let control: Part | null = null;
  while (at < bytes.length) {
    const start = at;
    if (bytes[at] === 0x2c) {
      at = skip(at + 11 + colors(bytes[at + 9] ?? 0));
      parts.push({ start, end: at });
      control = null;
    } else if (bytes[at] === 0x21) {
      const label = bytes[at + 1];
      at = skip(at + 2);
      const part: Part = { start, end: at };
      parts.push(part);
      if (label === 0xf9) {
        control = part;
      } else if (label === 0xff) {
        const name = ascii(bytes, start + 3, 11);
        const from = start + 14;
        if (NEEDED.has(name)) continue;
        if (name === XMP) {
          const plain = bytes[at - XMP_TAIL] === 1 && bytes[at - XMP_TAIL + 1] === 0xff;
          part.xmp = plain ? bytes.subarray(from, at - XMP_TAIL) : pieces(from);
        } else {
          part.extra = { kind: 'part', name: name.replace(/[^\x20-\x7e]+/g, '').trim(), data: pieces(from) };
        }
      } else if (label === 0x01) {
        // Text drawn over the picture, which no browser has ever shown.
        part.extra = { kind: 'text', data: pieces(start + 15) };
        if (control) control.extra = { kind: 'part', data: new Uint8Array() };
        control = null;
      } else {
        part.extra = { kind: label === 0xfe ? 'text' : 'part', data: pieces(start + 2) };
      }
    } else {
      break;
    }
  }
  return { parts, behind: bytes[at] === TRAILER ? at + 1 : at };
}

export function readGif(bytes: Uint8Array): RawMetadata {
  const { parts, behind } = readParts(bytes);
  const raw: RawMetadata = { xmp: [], extras: [] };
  for (const { extra, xmp } of parts) {
    if (xmp) raw.xmp.push(xmp);
    if (extra) raw.extras.push(extra);
  }
  if (behind < bytes.length) raw.extras.push({ kind: 'behind', data: bytes.subarray(behind) });
  return raw;
}

/** Every frame stays, byte for byte. */
export function rewriteGif(bytes: Uint8Array): Bytes {
  const { parts } = readParts(bytes);
  return join([
    ...parts.filter(({ extra, xmp }) => !extra && !xmp).map(({ start, end }) => bytes.subarray(start, end)), Uint8Array.of(TRAILER),
  ]);
}
