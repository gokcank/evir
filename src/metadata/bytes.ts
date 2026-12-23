export type Bytes = Uint8Array<ArrayBuffer>;

/** What a file says about itself, before it is interpreted. */
export interface RawMetadata {
  exif?: Uint8Array;
  xmp: Uint8Array[];
  /** Captions, comments, previews or other data that is not needed to show the picture. */
  other: boolean;
}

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
