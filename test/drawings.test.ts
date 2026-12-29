import { describe, expect, it } from 'vitest';
import { join, text } from '../src/metadata/bytes';
import { listDetails } from '../src/metadata/details';
import { cleanFile, readMetadata, REMOVE_ALL, REMOVE_NOTHING, removeParts } from '../src/metadata/metadata';
import { NO_ORDER, losesMotion, savedAs, staysAsIs } from '../src/prepare';
import type { Source } from '../src/report';
import photoJpg from './fixtures/photo.jpg?inline';
import photoPng from './fixtures/photo.png?inline';

const letters = (url: string) => url.split(',')[1]!;
const latin = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const only = (part: keyof typeof REMOVE_ALL) => ({ ...REMOVE_NOTHING, [part]: true });

const bytes = (...parts: (string | number[] | Uint8Array)[]) =>
  join(parts.map((part) => (typeof part === 'string' ? text(part) : part instanceof Uint8Array ? part : Uint8Array.from(part))));

describe('GIF', () => {
  const HEAD = bytes('GIF89a', [2, 0, 2, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]);
  const LOOP = bytes([0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0]);
  const frame = (color: number) => bytes([0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 2, 0x84, color, 0]);
  const comment = bytes([0x21, 0xfe, 5], 'Gizli', [4], ' not', [0]);
  const iptc = bytes([0x21, 0xff, 11], 'MGK8BIM0000', [3], 'abc', [0]);
  const tail = Uint8Array.from({ length: 258 }, (_, i) => (i === 0 ? 1 : i < 257 ? 256 - i : 0));
  const xmp = bytes([0x21, 0xff, 11], 'XMP DataXMP', '<x:xmpmeta><exif:GPSLatitude>41,5N</exif:GPSLatitude></x:xmpmeta>', tail);
  const full = bytes(HEAD, LOOP, comment, xmp, frame(0x51), iptc, frame(0x52), [0x3b], 'SAKLI');
  const plain = bytes(HEAD, LOOP, frame(0x51), frame(0x52), [0x3b]);

  it('finds what is inside', () => {
    expect(readMetadata(full, 'gif')).toMatchObject({ location: 'named', other: true, settings: false });
    expect(readMetadata(plain, 'gif')).toEqual({ orientation: 1, settings: false, other: false });
    const lines = listDetails(full, 'gif', 'tr').map(({ name, value }) => `${name}: ${value}`);
    expect(lines).toContain('Yorum: Gizli not');
    expect(lines).toContain('Enlem: 41,5N');
  });

  it('keeps every frame and the repeating, and nothing else', () => {
    expect(cleanFile(full, 'gif', readMetadata(full, 'gif'))).toEqual(plain);
    expect(removeParts(full, 'gif', only('location'))).toEqual(plain);
    expect(cleanFile(plain, 'gif', readMetadata(plain, 'gif'))).toEqual(plain);
  });

  it('treats what no browser knows as the end, and closes files that stop early', () => {
    expect(cleanFile(bytes(HEAD, frame(0x51), [7], 'SAKLI'), 'gif', null)).toEqual(bytes(HEAD, frame(0x51), [0x3b]));
    expect(cleanFile(bytes(HEAD, frame(0x51)), 'gif', null)).toEqual(bytes(HEAD, frame(0x51), [0x3b]));
  });

  it('drops text that is drawn over a frame together with its timing', () => {
    const drawn = bytes([0x21, 0xf9, 4, 0, 10, 0, 0, 0], [0x21, 1, 12], new Uint8Array(12), [5], 'Gizli', [0]);
    expect(cleanFile(bytes(HEAD, drawn, frame(0x51), [0x3b]), 'gif', null)).toEqual(bytes(HEAD, frame(0x51), [0x3b]));
  });

  it('stays calm with damaged files', () => {
    for (let length = 0; length < full.length; length++) {
      expect(() => readMetadata(full.slice(0, length), 'gif')).not.toThrow();
      const broken = full.slice();
      broken[length] = broken[length]! ^ 0xff;
      expect(() => readMetadata(broken, 'gif')).not.toThrow();
    }
  });
});

describe('SVG', () => {
  const drawing = `<?xml version="1.0" encoding="UTF-8"?>
<?xpacket begin="x" id="SAKLI1"?><!-- Generator: SAKLI2 -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
  <!ENTITY ns_svg "http://www.w3.org/2000/svg"> <!-- SAKLI3 -->
  <!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">
]>
<svg xmlns="&ns_svg;" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:i="&ns_ai;" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
  width="20" height='10' inkscape:export-filename="/home/SAKLI4/a.png" viewBox="0 0 20 10">
  <title>SAKLI5 ş</title><desc>a &lt; <b>SAKLI6</b></desc>
  <metadata><rdf:RDF xmlns:rdf="r" xmlns:dc="d"><dc:creator>SAKLI7</dc:creator><!-- SAKLI8 --></rdf:RDF></metadata>
  <style><![CDATA[ g:nth-child(4) > rect { fill: url("#a"); } ]]></style>
  <inkscape:view gizli="SAKLI9"><i:x>SAKLI10</i:x></inkscape:view>
  <g inkscape:label="SAKLI11" id="ş"><rect width="5" height="5" fill="red"/><text>Kalan yazı &amp; işaret</text></g>
  <image width="4" height="3" xlink:href="data:image/jpeg;base64,PHOTO"/>
</svg>
`;
  const withPhoto = (photo: string) => text(drawing.replace('PHOTO', () => photo)) as Uint8Array<ArrayBuffer>;
  /** Drawing programs break the letters into lines. */
  const jpg = letters(photoJpg).replace(/.{76}/g, '$&&#10;');
  const file = withPhoto(jpg);

  it('finds the details of the drawing and of the photo inside', () => {
    expect(readMetadata(file, 'svg')).toMatchObject({
      location: { longitude: -29.5 }, date: '2026:03:12 14:05:09', make: 'Apple', model: 'iPhone 15', settings: true, other: true,
    });
    const lines = listDetails(file, 'svg', 'tr').map(({ name, value }) => `${name}: ${value}`);
    for (const line of ['Başlık: SAKLI5 ş', 'inkscape:export-filename: /home/SAKLI4/a.png', 'Model: iPhone 15', 'Fotoğrafçı: SAKLI7']) expect(lines).toContain(line);
  });

  it('takes all of it out and leaves the rest as it was', () => {
    const cleaned = cleanFile(file, 'svg', readMetadata(file, 'svg'));
    const result = new TextDecoder().decode(cleaned);
    expect(result).not.toContain('SAKLI');
    expect(readMetadata(cleaned, 'svg')).toEqual({ orientation: 1, settings: false, other: false });
    const inside = Uint8Array.from(atob(/base64,([^"]*)/.exec(result)![1]!), (c) => c.charCodeAt(0));
    expect(readMetadata(inside, 'jpeg')).toMatchObject({ orientation: 6, settings: false, other: false });
    expect(latin(inside)).not.toContain('Apple');
    // Elements stay where they are, because the style sheet counts them.
    expect(result.replace(/\s+/g, ' ').replace(/base64,[^"]*/, '')).toBe('<?xml version="1.0" encoding="UTF-8"?> '
      + '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [ '
      + '<!ENTITY ns_svg "http://www.w3.org/2000/svg"> <!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/"> ]> '
      + '<svg xmlns="&ns_svg;" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:i="&ns_ai;" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" '
      + 'width="20" height=\'10\' viewBox="0 0 20 10"> <title></title><desc></desc> <metadata></metadata> '
      + '<style><![CDATA[ g:nth-child(4) > rect { fill: url("#a"); } ]]></style> <inkscape:view></inkscape:view> '
      + '<g id="ş"><rect width="5" height="5" fill="red"/><text>Kalan yazı &amp; işaret</text></g> '
      + '<image width="4" height="3" xlink:href="data:image/jpeg;"/> </svg> ');
    expect(cleanFile(cleaned, 'svg', readMetadata(cleaned, 'svg'))).toEqual(cleaned);
  });

  it('removes only the chosen parts of the photo inside', () => {
    const left = readMetadata(removeParts(file, 'svg', only('location')), 'svg')!;
    expect(left).toMatchObject({ date: '2026:03:12 14:05:09', model: 'iPhone 15', other: false });
    expect(left.location).toBeUndefined();
  });

  it('does not touch photos and drawings without details', () => {
    const clean = text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect fill="url(data:font/woff2;base64,AAAA)"/></svg>') as Uint8Array<ArrayBuffer>;
    expect(readMetadata(clean, 'svg')).toEqual({ orientation: 1, settings: false, other: false });
    expect(removeParts(clean, 'svg', REMOVE_ALL)).toBe(clean);
  });

  it('looks into style sheets and drawings inside drawings', () => {
    const inner = btoa(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:;base64,${letters(photoPng)}"/></svg>`);
    const outer = text(`<svg xmlns="http://www.w3.org/2000/svg"><style>rect{mask:url('data:image/svg+xml;base64,${inner}')}</style></svg>`) as Uint8Array<ArrayBuffer>;
    expect(readMetadata(outer, 'svg')).toMatchObject({ model: 'iPhone 15' });
    expect(readMetadata(cleanFile(outer, 'svg', null), 'svg')).toEqual({ orientation: 1, settings: false, other: false });
  });

  it('never calls a file clean when something inside cannot be read', () => {
    const closed = text(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/tiff;base64,${btoa('II*\0rest')}"/></svg>`) as Uint8Array<ArrayBuffer>;
    expect(readMetadata(closed, 'svg')).toMatchObject({ other: true });
    expect(() => removeParts(closed, 'svg', REMOVE_ALL)).toThrow();
    const heic = withPhoto(btoa('....ftypheic\0\0\0\0........'));
    expect(() => removeParts(heic, 'svg', REMOVE_ALL)).toThrow();
  });

  it('refuses what browsers refuse, without hanging or crashing', () => {
    for (const wrong of ['<svg', '<svg a>', '<svg a=1/>', '<svg><g></svg>', '<svg>', '<svg><!-- x</svg>', '<svg a="1', '<!DOCTYPE svg [', '\0<\0s\0v\0g']) {
      expect(readMetadata(text(wrong), 'svg'), wrong).toBeNull();
    }
    const small = withPhoto('');
    for (let at = 0; at < small.length; at += 3) {
      const broken = small.slice();
      broken[at] = broken[at]! ^ 0x15;
      expect(() => readMetadata(broken, 'svg')).not.toThrow();
    }
  });

  it('is quick with large photos inside', () => {
    const start = performance.now();
    expect(readMetadata(withPhoto(btoa('x'.repeat(9_000_000))), 'svg')).toMatchObject({ other: true });
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('what becomes of them', () => {
  const inside = { orientation: 1, settings: false, other: true };
  const source = (type: Source['type'], metadata: Source['metadata'] = inside): Source => ({ type, animated: type === 'gif', size: [10, 10], metadata });
  const remove = { ...NO_ORDER, remove: REMOVE_ALL };

  it('keeps the type as long as nobody touches the picture', () => {
    expect([savedAs(source('gif'), remove), savedAs(source('svg'), remove)]).toEqual(['gif', 'svg']);
    expect(savedAs(source('gif'), { ...remove, limits: { maxSide: 5 } })).toBe('png');
    expect(savedAs(source('gif'), { ...remove, edit: { ...remove.edit, turns: 1 } })).toBe('png');
    expect(savedAs(source('gif', null), remove)).toBe('png'); // It could not be read, so it has to be made again.
    expect(savedAs(source('svg'), { ...NO_ORDER, format: 'jpg' })).toBe('jpg');
  });

  it('tells when a moving picture will stop', () => {
    expect(losesMotion(source('gif'), remove)).toBe(false);
    expect(losesMotion(source('gif'), { ...remove, format: 'jpg' })).toBe(true);
    expect(losesMotion({ ...source('avif'), animated: true }, remove)).toBe(true);
    expect(losesMotion(source('gif'), NO_ORDER)).toBe(false);
  });

  it('has nothing to remove from a BMP', () => {
    const bmp = readMetadata(new Uint8Array(60), 'bmp');
    expect(staysAsIs(source('bmp', bmp), remove)).toBe(true);
  });
});
