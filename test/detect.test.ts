import { describe, expect, it } from 'vitest';
import { detectType } from '../src/convert/detect';

const text = (value: string) => new TextEncoder().encode(value);
const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part)));
const ftyp = (major: string, ...compatible: string[]) =>
  bytes([0, 0, 0, 16 + compatible.length * 4], 'ftyp', major, [0, 0, 0, 0], ...compatible, 'restofthefile');
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const FRAME = '\x21\xf9\x04';

describe('detectType', () => {
  it.each([
    ['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0])],
    ['png', bytes(PNG, 'IHDR....IDAT')],
    ['gif', bytes('GIF89a', FRAME)],
    ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', new Array(8).fill(0))],
    ['bmp', bytes('BM', new Array(12).fill(0), [40, 0, 0, 0])],
    ['heic', ftyp('heic', 'mif1', 'heic')],
    ['heic', ftyp('mif1', 'mif1', 'heic')],
    ['avif', ftyp('avif', 'mif1', 'miaf')],
    ['avif', ftyp('mif1', 'mif1', 'avif')],
    ['svg', text('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['svg', text('\ufeff<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "a" "b">\n<svg>')],
  ])('recognises %s', (type, data) => {
    expect(detectType(data)).toEqual({ type, animated: false });
  });

  it.each([
    ['gif', bytes('GIF89a', FRAME, 'x', FRAME)],
    ['gif', bytes('GIF89a', 'NETSCAPE2.0')],
    ['png', bytes(PNG, 'IHDR....acTL....IDAT')],
    ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0x02])],
    ['avif', ftyp('avis', 'avif')],
  ])('marks an animated %s', (type, data) => {
    expect(detectType(data)).toEqual({ type, animated: true });
  });

  it.each([
    ['nothing', bytes()],
    ['one byte', bytes([0xff])],
    ['plain text', text('hello')],
    ['a web page that contains an SVG', text('<html><svg></svg></html>')],
    ['a PDF', text('%PDF-1.7')],
    ['a video', ftyp('isom', 'isom', 'mp42')],
    ['text that starts with BM', text('BMW is a car maker from Munich')],
    ['a RIFF sound file', bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt ')],
  ])('rejects %s', (_name, data) => {
    expect(detectType(data)).toBeNull();
  });
});
