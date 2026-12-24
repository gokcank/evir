import { ascii, FormatError, join, text, uint32, viewOf, type Bytes, type RawMetadata } from './bytes';

const SIGNATURE_LENGTH = 8;
/** Chunks that decide how the picture looks, moving pictures included. */
const NEEDED = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'bKGD',
  'pHYs', 'acTL', 'fcTL', 'fdAT',
]);

/** Name of the text part that holds XMP, uncompressed and without a language. */
const XMP = 'XML:com.adobe.xmp\0\0\0\0\0';

interface Chunk { type: string; start: number; end: number }

function readChunks(bytes: Uint8Array): Chunk[] {
  const view = viewOf(bytes);
  const chunks: Chunk[] = [];
  let at = SIGNATURE_LENGTH;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) break;
    const type = ascii(bytes, at + 4, 4);
    chunks.push({ type, start: at, end });
    if (type === 'IEND') return chunks;
    at = end;
  }
  throw new FormatError('incomplete PNG');
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function readPng(bytes: Uint8Array): RawMetadata {
  const chunks = readChunks(bytes);
  const raw: RawMetadata = { xmp: [], other: chunks.at(-1)!.end < bytes.length };
  for (const { type, start, end } of chunks) {
    if (type === 'eXIf') raw.exif ??= bytes.subarray(start + 8, end - 4);
    else if (type === 'iTXt' && ascii(bytes, start + 8, 19) === XMP.slice(0, 19)) {
      const language = bytes.indexOf(0, start + 28); // Two texts that are normally empty come before the content.
      raw.xmp.push(bytes.subarray(bytes.indexOf(0, language + 1) + 1, end - 4));
    }
    else if (!NEEDED.has(type)) raw.other = true;
  }
  return raw;
}

export function rewritePng(bytes: Uint8Array, exif: Uint8Array | null, xmp: Uint8Array | null = null): Bytes {
  const kept = readChunks(bytes).filter(({ type }) => NEEDED.has(type)).map(({ start, end }) => bytes.subarray(start, end));
  const chunk = (type: string, content: Uint8Array) => {
    const body = join([text(type), content]);
    return join([uint32(content.length), body, uint32(crc32(body))]);
  };
  if (xmp) kept.splice(1, 0, chunk('iTXt', join([text(XMP), xmp])));
  if (exif) kept.splice(1, 0, chunk('eXIf', exif));
  return join([bytes.subarray(0, SIGNATURE_LENGTH), ...kept]);
}
