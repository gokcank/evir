import { ascii, crc32, FormatError, join, text, uint32, viewOf, type Bytes, type RawMetadata } from './bytes';
import { sizeExif } from './exif';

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

export function readPng(bytes: Uint8Array): RawMetadata {
  const chunks = readChunks(bytes);
  const raw: RawMetadata = { xmp: [], extras: [] };
  for (const { type, start, end } of chunks) {
    if (type === 'eXIf') raw.exif ??= bytes.subarray(start + 8, end - 4);
    else if (type === 'iTXt' && ascii(bytes, start + 8, 19) === XMP.slice(0, 19)) {
      const language = bytes.indexOf(0, start + 28); // Two texts that are normally empty come before the content.
      raw.xmp.push(bytes.subarray(bytes.indexOf(0, language + 1) + 1, end - 4));
    }
    else if (!NEEDED.has(type)) {
      const data = bytes.subarray(start + 8, end - 4);
      const split = data.indexOf(0);
      // The other two text types can be compressed.
      raw.extras.push(type === 'tEXt' && split > 0
        ? { kind: 'text', name: ascii(data, 0, split), data: data.subarray(split + 1) }
        : { kind: 'part', name: type.endsWith('Xt') && split > 0 ? ascii(data, 0, split) : type, data });
    }
  }
  const behind = bytes.subarray(chunks.at(-1)!.end);
  if (behind.length) raw.extras.push({ kind: 'behind', data: behind });
  return raw;
}

function chunk(type: string, content: Uint8Array): Bytes {
  const body = join([text(type), content]);
  return join([uint32(content.length), body, uint32(crc32(body))]);
}

/** Writes how large the picture is on paper. PNG counts dots per metre. */
export function sizePng(bytes: Bytes, dpi: number): Bytes {
  const kept = readChunks(bytes).filter(({ type }) => type !== 'pHYs').map(({ type, start, end }) => {
    if (type !== 'eXIf') return bytes.subarray(start, end);
    const exif = bytes.slice(start + 8, end - 4);
    sizeExif(exif, dpi);
    return chunk(type, exif);
  });
  const perMetre = uint32(Math.round(dpi / 0.0254));
  kept.splice(1, 0, chunk('pHYs', join([perMetre, perMetre, Uint8Array.of(1)])));
  return join([bytes.subarray(0, SIGNATURE_LENGTH), ...kept]);
}

export function rewritePng(bytes: Uint8Array, exif: Uint8Array | null, xmp: Uint8Array | null = null): Bytes {
  const kept = readChunks(bytes).filter(({ type }) => NEEDED.has(type)).map(({ start, end }) => bytes.subarray(start, end));
  if (xmp) kept.splice(1, 0, chunk('iTXt', join([text(XMP), xmp])));
  if (exif) kept.splice(1, 0, chunk('eXIf', exif));
  return join([bytes.subarray(0, SIGNATURE_LENGTH), ...kept]);
}
