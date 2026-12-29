import type { InputType } from '../convert/types';

export type Bytes = Uint8Array<ArrayBuffer>;

/** What a file says about itself, before it is interpreted. */
export interface RawMetadata {
  /** Whole photos inside, each with details of its own. */
  photos?: readonly { type: InputType; bytes: Uint8Array }[];
  exif?: Uint8Array;
  xmp: Uint8Array[];
  /** Captions, comments, previews or other data that is not needed to show the picture. */
  extras: Extra[];
}

/** `behind` is data after the end of the picture; `part` is anything without a better name. */
export interface Extra { kind: 'text' | 'iptc' | 'preview' | 'behind' | 'part'; name?: string; data: Uint8Array }

export class FormatError extends Error {}

export const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

export const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

export function join(parts: readonly Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const text = (value: string) => new TextEncoder().encode(value);

export function uint32(value: number, little = false): Bytes {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, little);
  return out;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
/** The checksum that PNG and ZIP share. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
