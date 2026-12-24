import { describe, expect, it } from 'vitest';
import { uniqueNames } from '../src/format';
import { crc32, text } from '../src/metadata/bytes';
import { makeZip } from '../src/zip';

describe('uniqueNames', () => {
  it('numbers repeated names and never creates a new clash', () => {
    expect(uniqueNames(['a.jpg', 'b.jpg'])).toEqual(['a.jpg', 'b.jpg']);
    expect(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg'])).toEqual(['a.jpg', 'A (2).jpg', 'a (3).jpg']);
    expect(uniqueNames(['a.jpg', 'a.jpg', 'a (2).jpg'])).toEqual(['a.jpg', 'a (3).jpg', 'a (2).jpg']);
  });
});

describe('makeZip', () => {
  it('knows the standard checksum', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
  });

  it('stores names, contents and positions that agree with each other', async () => {
    const files = [{ name: 'çiğ şöför.jpg', content: 'bir' }, { name: 'b.png', content: '' }, { name: 'c.webp', content: 'üç üç' }];
    const zip = await makeZip(files.map(({ name, content }) => ({ name, blob: new Blob([content]) })), new Date(2026, 11, 24, 15, 30, 10));
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const read = (at: number, length: number) => new TextDecoder().decode(bytes.subarray(at, at + length));
    const end = bytes.length - 22;
    expect([view.getUint32(end, true), view.getUint16(end + 10, true)]).toEqual([0x06054b50, 3]);
    let at = view.getUint32(end + 16, true);
    for (const { name, content } of files) {
      const size = text(content).length;
      expect(view.getUint32(at, true)).toBe(0x02014b50);
      expect([view.getUint16(at + 12, true), view.getUint16(at + 14, true)]).toEqual([(15 << 11) | (30 << 5) | 5, (46 << 9) | (12 << 5) | 24]);
      const nameLength = view.getUint16(at + 28, true);
      expect(read(at + 46, nameLength)).toBe(name);
      const local = view.getUint32(at + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      expect(bytes.slice(local + 6, local + 30)).toEqual(bytes.slice(at + 8, at + 32));
      expect(read(local + 30, nameLength)).toBe(name);
      expect(read(local + 30 + nameLength, size)).toBe(content);
      expect(view.getUint32(local + 14, true)).toBe(crc32(text(content)));
      at += 46 + nameLength;
    }
    expect(at).toBe(end);
  });
});
