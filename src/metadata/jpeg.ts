import { ascii, FormatError, join, text, viewOf, type Bytes, type Extra, type RawMetadata } from './bytes';
import { sizeExif } from './exif';

const EXIF = 'Exif\0\0';
const XMP = 'http://ns.adobe.com/xap/1.0/\0';

interface Segment {
  marker: number;
  start: number;
  /** First byte after the length field. */
  body: number;
  end: number;
}

/** Splits a JPG into its parts, up to the end of the picture itself. */
function readSegments(bytes: Uint8Array): { segments: Segment[]; end: number } {
  const view = viewOf(bytes);
  const segments: Segment[] = [];
  let at = 2;
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) throw new FormatError('not a JPG');
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new FormatError('marker expected');
    while (bytes[at + 1] === 0xff) at++; // Filler bytes are allowed before a marker.
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xd9) return { segments, end: at + 2 };
    if (at + 4 > bytes.length) break;
    const start = at;
    let end = at + 2 + view.getUint16(at + 2);
    if (end < at + 4 || end > bytes.length) break;
    if (marker === 0xda) {
      // Compressed picture data runs until the next real marker.
      while (end < bytes.length && !(bytes[end] === 0xff && bytes[end + 1] !== 0 && !isRestart(bytes[end + 1] ?? 0))) end++;
    }
    segments.push({ marker, start, body: at + 4, end });
    at = end;
  }
  // Some programs leave out the end mark, and viewers accept that.
  if (segments.some(({ marker }) => marker === 0xda)) return { segments, end: bytes.length };
  throw new FormatError('incomplete JPG');
}

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
const isApp = (marker: number) => marker >= 0xe0 && marker <= 0xef;

/** The colour profile and the parts that tell how to decode the colours have to stay. */
function isNeeded(bytes: Uint8Array, { marker, body, end }: Segment): boolean {
  if (marker === 0xfe) return false;
  if (!isApp(marker)) return true;
  if (marker === 0xe0) return ascii(bytes, body, 5) === 'JFIF\0' && end - body <= 14; // Longer ones hold a preview.
  if (marker === 0xe2) return ascii(bytes, body, 12) === 'ICC_PROFILE\0';
  return marker === 0xee && ascii(bytes, body, 5) === 'Adobe';
}

function describe(bytes: Uint8Array, { marker, body, end }: Segment): Extra {
  const data = bytes.subarray(body, end);
  if (marker === 0xfe) return { kind: 'text', data };
  if (marker === 0xe0) return { kind: 'preview', data };
  if (marker === 0xed) return { kind: 'iptc', name: 'APP13', data };
  // These parts start with their name.
  return { kind: 'part', name: /^[\w .:/-]{2,}/.exec(ascii(data, 0, 28))?.[0] ?? `APP${marker - 0xe0}`, data };
}

export function readJpeg(bytes: Uint8Array): RawMetadata {
  const { segments, end } = readSegments(bytes);
  const raw: RawMetadata = { xmp: [], extras: [] };
  for (const segment of segments) {
    const { marker, body } = segment;
    if (marker === 0xe1 && ascii(bytes, body, 6) === EXIF) raw.exif ??= bytes.subarray(body + 6, segment.end);
    else if (marker === 0xe1 && ascii(bytes, body, XMP.length) === XMP) raw.xmp.push(bytes.subarray(body + XMP.length, segment.end));
    else if (!isNeeded(bytes, segment)) raw.extras.push(describe(bytes, segment));
  }
  const behind = bytes.subarray(end);
  if (behind.some((byte) => byte !== 0)) raw.extras.push({ kind: 'behind', data: behind });
  return raw;
}

/** Colour photos for screens have one or three channels; four means a print file that many places refuse. */
export function isPrintJpeg(bytes: Uint8Array): boolean {
  const frame = readSegments(bytes).segments.find(({ marker }) => isFrame(marker));
  return !frame || bytes[frame.body + 5] === 4;
}

/** Writes how large the picture is on paper: in the JFIF part, and in the camera's block where that has it too. */
export function sizeJpeg(bytes: Bytes, dpi: number): Bytes {
  const { segments } = readSegments(bytes);
  const sized = bytes.slice();
  let found = false;
  for (const { marker, body, end } of segments) {
    if (marker === 0xe1 && ascii(bytes, body, 6) === EXIF) found = sizeExif(sized.subarray(body + 6, end), dpi) || found;
    if (marker !== 0xe0 || ascii(bytes, body, 5) !== 'JFIF\0' || end - body < 14) continue;
    sized[body + 7] = 1; // Dots per inch.
    viewOf(sized).setUint16(body + 8, dpi);
    viewOf(sized).setUint16(body + 10, dpi);
    found = true;
  }
  if (found) return sized;
  const jfif = join([text('JFIF\0'), Uint8Array.of(1, 1, 1, dpi >> 8, dpi & 0xff, dpi >> 8, dpi & 0xff, 0, 0)]);
  return join([Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, jfif.length + 2), jfif, sized.subarray(2)]);
}

/** Replaces all metadata without touching the picture. */
export function rewriteJpeg(bytes: Uint8Array, exif: Uint8Array | null, xmp: Uint8Array | null = null): Bytes {
  const { segments } = readSegments(bytes);
  const parts: Uint8Array[] = [Uint8Array.of(0xff, 0xd8)];
  const kept = segments.filter((segment) => isNeeded(bytes, segment)).map(({ start, end }) => bytes.subarray(start, end));
  const blocks = ([[EXIF, exif], [XMP, xmp]] as const).flatMap(([name, content]) => {
    if (!content) return [];
    const length = 2 + name.length + content.length;
    if (length > 0xffff) throw new FormatError('too long for a JPG part');
    return [join([Uint8Array.of(0xff, 0xe1, length >> 8, length & 0xff), text(name), content])];
  });
  // Behind the JFIF part when there is one, since that has to come first.
  kept.splice(kept[0]?.[1] === 0xe0 ? 1 : 0, 0, ...blocks);
  return join([...parts, ...kept, Uint8Array.of(0xff, 0xd9)]);
}
