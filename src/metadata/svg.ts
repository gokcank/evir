import { detectType, HEAD_BYTES } from '../convert/detect';
import type { InputType } from '../convert/types';
import { FormatError, join, text, type Bytes, type Extra, type RawMetadata } from './bytes';

const SVG = 'http://www.w3.org/2000/svg';
/** What browsers draw. Everything else was put there by drawing programs for themselves. */
const DRAWN = new Set(['', SVG, 'http://www.w3.org/1999/xhtml', 'http://www.w3.org/1998/Math/MathML']);
const XLINK = 'http://www.w3.org/1999/xlink';
const XML = 'http://www.w3.org/XML/1998/namespace';
const CAPTIONS = new Set(['title', 'desc', 'metadata']);

/** A photo inside the drawing. `start` and `end` are the place of its letters in the file. */
export interface Embedded { type: InputType; bytes: Bytes; start: number; end: number }

interface Cut { start: number; end: number }
interface Found extends RawMetadata { photos: Embedded[]; cuts: Cut[]; /** Pictures inside that cannot be looked into. */ closed: boolean }

interface Open {
  name: string;
  spaces: Record<string, string>;
  /** Where the content starts that has to go. */
  emptied?: { from: number; caption: string | null };
}

const isBlank = (value: string) => value.trim() === '';

/**
 * Reads the drawing as text, one letter per byte, so everything that stays can be copied exactly. Browsers refuse an SVG
 * with a single mistake in it, so this may as well.
 */
function scan(bytes: Uint8Array): Found {
  const s = new TextDecoder('latin1').decode(bytes);
  const xmp: Uint8Array[] = [];
  const extras: Extra[] = [];
  const cuts: Cut[] = [];
  const entities: Record<string, string> = {};
  const stack: Open[] = [];
  let hidden = 0; // Depth inside an element whose content goes as a whole.
  let at = 0;

  const until = (mark: string, from: number) => {
    const found = s.indexOf(mark, from);
    if (found < 0) throw new FormatError('incomplete SVG');
    return found;
  };
  const resolve = (value: string) => value.replace(/&([\w.-]+);/g, (whole, name: string) => entities[name] ?? whole);
  const comment = (start: number, end: number) => {
    if (hidden) return;
    if (!isBlank(s.slice(start + 4, end - 3))) extras.push({ kind: 'text', data: bytes.subarray(start + 4, end - 3) });
    cuts.push({ start, end });
  };

  function doctype(start: number): number {
    let depth = 0;
    for (let i = start + 9; ; i++) {
      const letter = s[i];
      if (letter === undefined) throw new FormatError('incomplete SVG');
      if (s.startsWith('<!--', i)) {
        const end = until('-->', i) + 3;
        comment(i, end);
        i = end - 1;
      } else if (letter === '"' || letter === "'") {
        i = until(letter, i + 1);
      } else if (letter === '[') {
        depth++;
      } else if (letter === ']') {
        depth--;
      } else if (letter === '>' && depth === 0) {
        for (const [, name, double, single] of s.slice(start, i).matchAll(/<!ENTITY\s+([\w.-]+)\s+(?:"([^"]*)"|'([^']*)')/g)) {
          entities[name!] = double ?? single ?? '';
        }
        return i + 1;
      }
    }
  }

  function startTag(start: number): number {
    const name = /^[^\s/>=<"']+/.exec(s.slice(start + 1, start + 200))?.[0];
    if (!name) throw new FormatError('damaged SVG');
    const attributes: { name: string; start: number; end: number; from: number }[] = [];
    let i = start + 1 + name.length;
    let alone = false;
    for (;;) {
      const before = i;
      while (/\s/.test(s[i] ?? '')) i++;
      if (s[i] === '>') { i++; break; }
      if (s[i] === '/' && s[i + 1] === '>') { i += 2; alone = true; break; }
      const equals = s.indexOf('=', i);
      const key = equals < 0 ? '' : s.slice(i, Math.min(equals, i + 200)).trim();
      if (!key || /[\s<>"'/]/.test(key) || i === before) throw new FormatError('damaged SVG');
      let from = equals + 1;
      while (/\s/.test(s[from] ?? '')) from++;
      const quote = s[from];
      if (quote !== '"' && quote !== "'") throw new FormatError('damaged SVG');
      i = until(quote, from + 1) + 1;
      attributes.push({ name: key, start: before, end: i, from: from + 1 });
    }
    const spaces = { ...(stack.at(-1)?.spaces ?? { xml: XML }) };
    for (const { name: key, from, end } of attributes) {
      if (key === 'xmlns') spaces[''] = resolve(s.slice(from, end - 1));
      else if (key.startsWith('xmlns:')) spaces[key.slice(6)] = resolve(s.slice(from, end - 1));
    }
    const [prefix, local] = name.includes(':') ? name.split(':') as [string, string] : ['', name];
    const space = spaces[prefix] ?? (prefix ? '?' : '');
    const foreign = !DRAWN.has(space);
    const caption = !foreign && space !== 'http://www.w3.org/1999/xhtml' && CAPTIONS.has(local) ? local : null;
    if (!hidden) {
      for (const { name: key, start: first, from, end } of attributes) {
        if (/^xmlns(:|$)/.test(key)) continue; // Something else may need it, and it says nothing about anyone.
        const owner = key.includes(':') ? spaces[key.split(':')[0]!] ?? '?' : '';
        if (!foreign && (owner === '' || owner === XLINK || owner === XML || owner === SVG)) continue;
        cuts.push({ start: first, end });
        extras.push({ kind: 'text', name: foreign && !key.includes(':') ? `${name} ${key}` : key, data: bytes.subarray(from, end - 1) });
      }
    }
    if (!alone) {
      const emptied = !hidden && (foreign || caption) ? { from: i, caption } : undefined;
      stack.push({ name, spaces, emptied });
      if (emptied || hidden) hidden++;
    }
    return i;
  }

  function endTag(start: number): number {
    const end = until('>', start);
    const open = stack.pop();
    if (!open || open.name !== s.slice(start + 2, end).trim()) throw new FormatError('damaged SVG');
    if (hidden) hidden--;
    if (open.emptied) {
      const { from, caption } = open.emptied;
      // The element itself stays, because a style sheet may count its neighbours.
      if (start > from) cuts.push({ start: from, end: start });
      const content = bytes.subarray(from, start);
      if (isBlank(s.slice(from, start))) return end + 1;
      if (caption === 'title' || caption === 'desc') extras.push({ kind: 'text', name: caption, data: text(new TextDecoder().decode(content).replace(/<[^>]*>/g, ' ')) });
      else if (caption) xmp.push(content);
      else extras.push({ kind: 'part', name: open.name, data: content });
    }
    return end + 1;
  }

  while (at < s.length) {
    const next = s.indexOf('<', at);
    if (next < 0) break;
    if (s.startsWith('<!--', next)) {
      at = until('-->', next + 4) + 3;
      comment(next, at);
    } else if (s.startsWith('<![CDATA[', next)) {
      at = until(']]>', next) + 3;
    } else if (s.startsWith('<?', next)) {
      at = until('?>', next) + 2;
      if (!hidden && !/^<\?xml(-stylesheet)?\s/.test(s.slice(next, next + 20))) {
        cuts.push({ start: next, end: at });
        extras.push({ kind: 'part', data: bytes.subarray(next + 2, at - 2) });
      }
    } else if (/^<!doctype/i.test(s.slice(next, next + 9))) {
      at = doctype(next);
    } else {
      at = s[next + 1] === '/' ? endTag(next) : startTag(next);
    }
  }
  if (stack.length) throw new FormatError('incomplete SVG');

  cuts.sort((a, b) => a.start - b.start);
  const found: Found = { xmp, extras, photos: [], cuts, closed: false };
  findPhotos(s, found);
  if (found.closed) extras.push({ kind: 'part', name: 'image', data: new Uint8Array() });
  return found;
}

/** Looks for pictures that are written into the drawing as letters, in links as well as in style sheets. */
function findPhotos(s: string, found: Found): void {
  let cut = 0;
  for (const { index } of s.matchAll(/data:/gi)) {
    while (cut < found.cuts.length && found.cuts[cut]!.end <= index) cut++;
    if (cut < found.cuts.length && found.cuts[cut]!.start <= index) continue; // It goes anyway.
    const head = /^data:([\w.+/-]*)((?:;[^,;"'()<>\s]*)*),/i.exec(s.slice(index, index + 300));
    if (!head) continue;
    const start = index + head[0].length;
    const stop = /["'()<>]/g;
    stop.lastIndex = start;
    const end = stop.exec(s)?.index ?? s.length;
    const isPicture = /^image\//i.test(head[1]!);
    if (!/;base64$/i.test(head[2]!)) {
      // Small drawings inside style sheets. They are left alone unless they look as if they held more.
      if (isPicture && /base64|metadata|(<|%3c|&lt;)!--/i.test(s.slice(start, end))) found.closed = true;
      continue;
    }
    let letters = s.slice(start, end).replace(/&#(?:x0*[9ad]|0*(?:9|10|13));|\s+/gi, '');
    let bytes: Bytes;
    try {
      if (letters.includes('%')) letters = decodeURIComponent(letters);
      bytes = Uint8Array.from(atob(letters), (letter) => letter.charCodeAt(0));
    } catch {
      continue; // No browser can show it either.
    }
    const type = detectType(bytes.subarray(0, HEAD_BYTES))?.type;
    if (type) found.photos.push({ type, bytes, start, end });
    else if (isPicture && bytes.length) found.closed = true;
  }
}

export const readSvg = (bytes: Uint8Array): RawMetadata => scan(bytes);

function toLetters(bytes: Uint8Array): Bytes {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return text(btoa(binary)) as Bytes;
}

/** Takes out what is not drawn and lets `clean` do the same for the photos inside. The rest stays, byte for byte. */
export function rewriteSvg(bytes: Uint8Array, clean: (photo: Embedded) => Uint8Array): Bytes {
  const { cuts, photos, closed } = scan(bytes);
  if (closed) throw new FormatError('cannot be looked into');
  const changes: (Cut & { put?: Bytes })[] = [...cuts];
  for (const photo of photos) {
    const cleaned = clean(photo);
    if (cleaned !== photo.bytes) changes.push({ start: photo.start, end: photo.end, put: toLetters(cleaned) });
  }
  changes.sort((a, b) => a.start - b.start);
  const kept: Uint8Array[] = [];
  let at = 0;
  for (const { start, end, put } of changes) {
    kept.push(bytes.subarray(at, start), ...(put ? [put] : []));
    at = end;
  }
  return join([...kept, bytes.subarray(at)]);
}
