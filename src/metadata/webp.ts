import { ascii, FormatError, join, text, uint32, viewOf, type Bytes, type RawMetadata } from './bytes';

const NEEDED = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
const FLAG = { exif: 0x08, xmp: 0x04, alpha: 0x10 };

interface Chunk { type: string; body: Uint8Array }

function readChunks(bytes: Uint8Array): { chunks: Chunk[]; end: number } {
  if (bytes.length < 20) throw new FormatError('incomplete WebP');
  const view = viewOf(bytes);
  const end = 8 + view.getUint32(4, true);
  if (end > bytes.length) throw new FormatError('incomplete WebP');
  const chunks: Chunk[] = [];
  for (let at = 12; at + 8 <= end;) {
    const size = view.getUint32(at + 4, true);
    if (at + 8 + size > end) throw new FormatError('incomplete WebP');
    chunks.push({ type: ascii(bytes, at, 4), body: bytes.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  return { chunks, end };
}

/** Some programs put the JPG style prefix in front of the block. */
const withoutPrefix = (body: Uint8Array) => (ascii(body, 0, 6) === 'Exif\0\0' ? body.subarray(6) : body);

export function readWebp(bytes: Uint8Array): RawMetadata {
  const { chunks, end } = readChunks(bytes);
  const raw: RawMetadata = { xmp: [], extras: [] };
  for (const { type, body } of chunks) {
    if (type === 'EXIF') raw.exif ??= withoutPrefix(body);
    else if (type === 'XMP ') raw.xmp.push(body);
    else if (!NEEDED.has(type)) raw.extras.push({ kind: 'part', name: type, data: body });
  }
  if (end < bytes.length) raw.extras.push({ kind: 'behind', data: bytes.subarray(end) });
  return raw;
}

/** The short form of WebP has no room for metadata; this makes the header of the long form. */
function extendedHeader(picture: Chunk): Uint8Array {
  const { type, body } = picture;
  const view = viewOf(body);
  let width: number;
  let height: number;
  let alpha = false;
  if (type === 'VP8L') {
    const bits = view.getUint32(1, true);
    width = (bits & 0x3fff) + 1;
    height = ((bits >>> 14) & 0x3fff) + 1;
    alpha = ((bits >>> 28) & 1) === 1;
  } else {
    width = view.getUint16(6, true) & 0x3fff;
    height = view.getUint16(8, true) & 0x3fff;
  }
  const header = new Uint8Array(10);
  header[0] = alpha ? FLAG.alpha : 0;
  const out = viewOf(header);
  out.setUint16(4, (width - 1) & 0xffff, true);
  header[6] = (width - 1) >> 16;
  out.setUint16(7, (height - 1) & 0xffff, true);
  header[9] = (height - 1) >> 16;
  return header;
}

export function rewriteWebp(bytes: Uint8Array, exif: Uint8Array | null, xmp: Uint8Array | null = null): Bytes {
  const kept = readChunks(bytes).chunks.filter(({ type }) => NEEDED.has(type));
  const first = kept[0];
  if (!first) throw new FormatError('no picture');
  const flags = (exif ? FLAG.exif : 0) | (xmp ? FLAG.xmp : 0);
  if (first.type === 'VP8X') {
    const body = first.body.slice();
    body[0] = (body[0]! & ~(FLAG.exif | FLAG.xmp)) | flags;
    kept[0] = { type: 'VP8X', body };
  } else if (flags) {
    const body = extendedHeader(first);
    body[0]! |= flags;
    kept.unshift({ type: 'VP8X', body });
  }
  if (exif) kept.push({ type: 'EXIF', body: exif });
  if (xmp) kept.push({ type: 'XMP ', body: xmp });
  const content = join(kept.flatMap(({ type, body }) =>
    [text(type), uint32(body.length, true), body, new Uint8Array(body.length % 2)]));
  return join([text('RIFF'), uint32(content.length + 4, true), text('WEBP'), content]);
}
