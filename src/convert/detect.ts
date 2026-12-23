import type { InputType } from './types';

export interface Detected {
  type: InputType;
  /** More than one frame; only the first one is converted. */
  animated: boolean;
}

/** Enough for every signature and for the markers of animation. */
export const HEAD_BYTES = 256 * 1024;

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

const startsWith = (bytes: Uint8Array, signature: readonly number[]) =>
  signature.every((value, i) => bytes[i] === value);

function indexOfText(bytes: Uint8Array, text: string, from = 0): number {
  const codes = [...text].map((c) => c.charCodeAt(0));
  const last = bytes.length - codes.length;
  for (let i = from; i <= last; i++) {
    if (codes.every((code, j) => bytes[i + j] === code)) return i;
  }
  return -1;
}

/** AVIF and HEIC share one container; the brands in its first box tell them apart. */
function detectContainer(bytes: Uint8Array): InputType | null {
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  const brands = [ascii(bytes, 8, 12)];
  for (let i = 16; i + 4 <= Math.min(size, bytes.length, 256); i += 4) brands.push(ascii(bytes, i, i + 4));
  if (brands.some((brand) => brand === 'avif' || brand === 'avis')) return 'avif';
  if (brands.some((brand) => /^(he[iv][cxms]|mif1|msf1)$/.test(brand))) return 'heic';
  return null;
}

function isSvg(bytes: Uint8Array): boolean {
  const text = new TextDecoder().decode(bytes.subarray(0, 64 * 1024));
  const body = text.replace(/^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>\s*)*/i, '');
  return /^<(?:\w+:)?svg[\s>/]/i.test(body);
}

/** Looks at the content only: names and extensions are often wrong. */
export function detectType(bytes: Uint8Array): Detected | null {
  const found = (type: InputType, animated = false): Detected => ({ type, animated });

  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return found('jpeg');
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    const animation = indexOfText(bytes, 'acTL');
    const pixels = indexOfText(bytes, 'IDAT');
    return found('png', animation > 0 && (pixels < 0 || animation < pixels));
  }
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) {
    const secondFrame = indexOfText(bytes, '\x21\xf9\x04', indexOfText(bytes, '\x21\xf9\x04') + 1);
    return found('gif', indexOfText(bytes, 'NETSCAPE2.0') > 0 || secondFrame > 0);
  }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    return found('webp', ascii(bytes, 12, 16) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0);
  }
  if (bytes.length >= 16 && ascii(bytes, 4, 8) === 'ftyp') {
    const type = detectContainer(bytes);
    return type && found(type, ascii(bytes, 8, 12) === 'avis');
  }
  if (ascii(bytes, 0, 2) === 'BM' && [12, 40, 52, 56, 64, 108, 124].includes(bytes[14] ?? 0)) return found('bmp');
  if (isSvg(bytes)) return found('svg');
  return null;
}
