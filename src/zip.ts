import { crc32, join, text } from './metadata/bytes';

/** The plain form of ZIP cannot hold more than this. */
export const MAX_ZIP_BYTES = 0xffff_ffff - 10_000_000;

const VERSION = 20;
/** Tells that names are written in UTF-8, so letters like ğ and ş survive. */
const UTF8_NAMES = 0x0800;

const fields = (...values: [size: 2 | 4, value: number][]) => {
  const out = new Uint8Array(values.reduce((sum, [size]) => sum + size, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return out;
};

/** Puts files together as they are; photos are compressed already, so squeezing them again would gain nothing. */
export async function makeZip(files: readonly { name: string; blob: Blob }[], now = new Date()): Promise<Blob> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const { name, blob } of files) {
    const encoded = text(name);
    // One file in memory at a time.
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const common = fields(
      [2, VERSION], [2, UTF8_NAMES], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size],
      [2, encoded.length], [2, 0],
    );
    const header = join([fields([4, 0x04034b50]), common, encoded]);
    parts.push(header, blob);
    directory.push(
      fields([4, 0x02014b50], [2, VERSION]), common, fields([2, 0], [2, 0], [2, 0], [4, 0], [4, at]), encoded,
    );
    at += header.length + blob.size;
  }
  const list = join(directory);
  const end = fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, list.length], [4, at], [2, 0]);
  return new Blob([...parts, list, end], { type: 'application/zip' });
}
