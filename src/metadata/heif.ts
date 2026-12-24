import { ascii, FormatError, join, text, uint32, viewOf, type Bytes, type RawMetadata } from './bytes';

/** HEIC and AVIF share this container: boxes inside boxes, with a list of items and where each one is stored. */
interface Box { type: string; start: number; body: number; end: number }

function readBoxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const view = viewOf(bytes);
  const boxes: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at);
    let body = at + 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      body = at + 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < body - at || at + size > to) throw new FormatError('incomplete box');
    boxes.push({ type: ascii(bytes, at + 4, 4), start: at, body, end: at + size });
    at += size;
  }
  return boxes;
}

const find = (boxes: Box[], type: string) => boxes.find((box) => box.type === type);

function readMeta(bytes: Uint8Array): { meta: Box; inside: Box[] } {
  const meta = find(readBoxes(bytes, 0, bytes.length), 'meta');
  if (!meta) throw new FormatError('no item list');
  return { meta, inside: readBoxes(bytes, meta.body + 4, meta.end) };
}

/** Item number and type for everything stored in the file. */
function readItems(bytes: Uint8Array, box: Box): { id: number; type: string }[] {
  const view = viewOf(bytes);
  const first = box.body + 4 + (bytes[box.body] === 0 ? 2 : 4);
  return readBoxes(bytes, first, box.end).filter(({ type }) => type === 'infe').map(({ body }) => {
    const wide = bytes[body] === 3;
    return { id: wide ? view.getUint32(body + 4) : view.getUint16(body + 4), type: ascii(bytes, body + (wide ? 10 : 8), 4) };
  });
}

interface Location { id: number; method: number; extents: { offset: number; length: number }[] }

function readLocations(bytes: Uint8Array, box: Box): Location[] {
  const view = viewOf(bytes);
  const version = bytes[box.body]!;
  let at = box.body + 4;
  const sizes = view.getUint16(at);
  at += 2;
  const [offsetSize, lengthSize, baseSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15];
  const indexSize = version > 0 ? sizes & 15 : 0;
  const read = (size: number) => {
    const value = size === 0 ? 0 : size === 2 ? view.getUint16(at) : size === 4 ? view.getUint32(at) : Number(view.getBigUint64(at));
    at += size;
    return value;
  };
  const count = read(version < 2 ? 2 : 4);
  return Array.from({ length: count }, () => {
    const id = read(version < 2 ? 2 : 4);
    const method = version > 0 ? read(2) & 15 : 0;
    at += 2;
    const base = read(baseSize);
    const extents = Array.from({ length: read(2) }, () => {
      read(indexSize);
      return { offset: base + read(offsetSize), length: read(lengthSize) };
    });
    return { id, method, extents };
  });
}

export function readHeif(bytes: Uint8Array): RawMetadata {
  const { inside } = readMeta(bytes);
  const raw: RawMetadata = { xmp: [], other: false };
  const [info, places] = [find(inside, 'iinf'), find(inside, 'iloc')];
  if (!info || !places) throw new FormatError('no item list');
  const locations = readLocations(bytes, places);
  const store = find(inside, 'idat');
  const content = (id: number): Uint8Array => {
    const place = locations.find((location) => location.id === id);
    if (!place || place.method > 1 || (place.method === 1 && !store)) throw new FormatError('item not found');
    const start = place.method === 1 ? store!.body : 0;
    return join(place.extents.map(({ offset, length }) => bytes.subarray(start + offset, start + offset + length)));
  };
  for (const { id, type } of readItems(bytes, info)) {
    if (type === 'Exif') {
      const data = content(id);
      if (data.length > 4) raw.exif ??= data.subarray(4 + viewOf(data).getUint32(0));
    } else if (type === 'mime') {
      raw.xmp.push(content(id));
    }
  }
  return raw;
}

const box = (type: string, ...parts: Uint8Array[]) => {
  const body = join(parts);
  return join([uint32(body.length + 8), text(type), body]);
};
const uint16 = (value: number) => Uint8Array.of(value >> 8, value & 0xff);

/** Adds metadata to a picture fresh from the AVIF encoder. Other files may use forms that are not handled here. */
export function addToAvif(bytes: Uint8Array, exif: Uint8Array | null, xmp: Uint8Array | null = null): Bytes {
  const { meta, inside } = readMeta(bytes);
  const [main, info, places, links] = ['pitm', 'iinf', 'iloc', 'iref'].map((type) => find(inside, type));
  if (!main || !info || !places || bytes[main.body] !== 0 || bytes[info.body] !== 0) throw new FormatError('unknown form');
  if (links && bytes[links.body] !== 0) throw new FormatError('unknown form');
  const view = viewOf(bytes);
  const locations = readLocations(bytes, places);
  if (locations.some(({ method }) => method !== 0)) throw new FormatError('unknown form');
  const firstId = Math.max(...readItems(bytes, info).map((item) => item.id)) + 1;
  const added = [
    ...(exif ? [{ type: 'Exif\0', content: join([uint32(0), exif]) }] : []),
    ...(xmp ? [{ type: 'mime\0application/rdf+xml\0', content: xmp }] : []),
  ].map((item, i) => ({ ...item, id: firstId + i }));
  const payload = join(added.map(({ content }) => content));

  const infoBox = box('iinf', new Uint8Array(4), uint16(view.getUint16(info.body + 4) + added.length),
    bytes.subarray(info.body + 6, info.end),
    ...added.map(({ id, type }) => box('infe', Uint8Array.of(2, 0, 0, 1), uint16(id), uint16(0), text(type))));
  const linkBox = box('iref', links ? bytes.subarray(links.body, links.end) : new Uint8Array(4),
    ...added.map(({ id }) => box('cdsc', uint16(id), uint16(1), uint16(view.getUint16(main.body + 4)))));
  const placeBox = (shift: number, payloadAt: number) => box('iloc', new Uint8Array(4), Uint8Array.of(0x44, 0),
    uint16(locations.length + added.length),
    ...[...locations.map((l) => ({ ...l, extents: l.extents.map((e) => ({ ...e, offset: e.offset + shift })) })),
      ...added.map(({ id, content }, i) => ({
        id, extents: [{ offset: added.slice(0, i).reduce((at, item) => at + item.content.length, payloadAt), length: content.length }],
      }))].flatMap((l) => [
      uint16(l.id), uint16(0), uint16(l.extents.length),
      ...l.extents.flatMap(({ offset, length }) => [uint32(offset), uint32(length)]),
    ]));
  const metaBox = (shift: number, payloadAt: number) => box('meta', bytes.subarray(meta.body, meta.body + 4),
    ...inside.filter((child) => child !== links).flatMap((child) => {
      if (child === info) return [infoBox, linkBox];
      return [child === places ? placeBox(shift, payloadAt) : bytes.subarray(child.start, child.end)];
    }));

  // The list grows, so everything behind it moves; its own size does not depend on the numbers in it.
  const shift = metaBox(0, 0).length - (meta.end - meta.start);
  if (locations.some(({ extents }) => extents.some(({ offset }) => offset < meta.end))) throw new FormatError('unknown form');
  return join([
    bytes.subarray(0, meta.start), metaBox(shift, bytes.length + shift + 8), bytes.subarray(meta.end), box('mdat', payload),
  ]);
}
