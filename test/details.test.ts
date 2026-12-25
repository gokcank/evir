import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { addDetails, contents, readMetadata, removeParts } from '../src/metadata/metadata';
import { listDetails } from '../src/metadata/details';

const load = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const photo = load('photo.jpg');
const lines = (bytes: Uint8Array, type: InputType = 'jpeg', lang: 'tr' | 'en' = 'tr') =>
  listDetails(bytes, type, lang).map(({ part, name, value }) => `${part}: ${name} = ${value}`);
const withXmp = (xmp: string) => addDetails(load('photo.jpg').slice(), 'jpg', { exif: null, xmp: new TextEncoder().encode(xmp) });

/** Android writes zeros over the place and leaves the entries; these are the spots it changed in this very photo. */
function asAndroidGivesIt(): Uint8Array<ArrayBuffer> {
  const blanked = photo.slice();
  blanked.fill(0, 0xe4, 0xe6);
  blanked.fill(0, 0xfc, 0xfe);
  blanked.fill(0, 0x110, 0x140);
  return blanked;
}

describe('a place that Android hides', () => {
  it('is told apart from a photo without one', () => {
    const found = readMetadata(asAndroidGivesIt(), 'jpeg')!;
    expect(found.location).toBeUndefined();
    expect(found.locationHidden).toBe(true);
    expect(found.model).toBe('iPhone 15');
    expect(contents(found).location).toBe(false);
    expect(readMetadata(photo, 'jpeg')!.locationHidden).toBeUndefined();
    const none = removeParts(photo, 'jpeg', { location: true, date: false, camera: false, other: false });
    expect(readMetadata(none, 'jpeg')!.locationHidden).toBeUndefined();
  });

  it('leaves no empty entries in a cleaned file and is not listed as a value', () => {
    const cleaned = removeParts(asAndroidGivesIt(), 'jpeg', { location: false, date: true, camera: false, other: false });
    expect(readMetadata(cleaned, 'jpeg')).toMatchObject({ make: 'Apple', model: 'iPhone 15' });
    expect(readMetadata(cleaned, 'jpeg')!.locationHidden).toBeUndefined();
    expect(lines(asAndroidGivesIt()).filter((line) => line.startsWith('location'))).toEqual([]);
  });
});

describe('listDetails', () => {
  it('names what is inside a photo', () => {
    expect(lines(photo)).toEqual(expect.arrayContaining([
      'camera: Üretici = Apple', 'camera: Model = iPhone 15', 'location: Enlem = 41° 5′ 0″', 'other: Seri numarası = SERI12345',
      'other: Şehir = Istanbul', 'other: Fotoğrafçı = Gizli Kisi', 'other: Yorum = yorum',
      'other: Fotoğrafın arkasına eklenen veri, video olabilir = 1 KB, içi okunamıyor',
    ]));
    expect(lines(photo, 'jpeg', 'en')).toContain('other: Serial number = SERI12345');
    for (const type of ['png', 'webp', 'heic', 'avif'] as const) expect(lines(load(`photo.${type}`), type)).toContain('camera: Model = iPhone 15');
  });

  it('shows nothing once everything was removed', () => {
    const all = { location: true, date: true, camera: true, other: true };
    for (const type of ['jpeg', 'png', 'webp'] as const) {
      expect(lines(removeParts(load(`photo.${type === 'jpeg' ? 'jpg' : type}`), type, all), type)).toEqual([]);
    }
  });

  it('reads captions written as text, attributes and lists', () => {
    const found = lines(withXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="r"><rdf:Description rdf:about=""
      xmp:CreatorTool='Evir &amp; dostlar' exif:GPSLatitude="41,0.4N" acme:Kod="7">
      <dc:subject><rdf:Bag><rdf:li>deniz</rdf:li><rdf:li>yaz &lt;3</rdf:li></rdf:Bag></dc:subject><acme:Bos/>
      <acme:Not>uzun not</acme:Not></rdf:Description></rdf:RDF></x:xmpmeta>`));
    expect(found).toEqual(expect.arrayContaining([
      'other: Program = Evir & dostlar', 'location: Enlem = 41,0.4N', 'other: acme:Kod = 7', 'other: Etiketler = deniz, yaz <3', 'other: acme:Not = uzun not',
    ]));
    expect(found.join()).not.toMatch(/xmlns|rdf:/);
  });

  it('stays quick and calm with damaged or hostile files', () => {
    const start = performance.now();
    for (const piece of ['<a:b ', '<a:b c:d="', '<a:b c:d="x" ', '&#x', '<', '</a:b>', '<a:b>x']) {
      expect(() => lines(withXmp(piece.repeat(Math.floor(60_000 / piece.length))))).not.toThrow();
    }
    expect(performance.now() - start).toBeLessThan(2000);
    for (const type of ['jpeg', 'png', 'webp', 'heic', 'avif'] as const) {
      const bytes = load(`photo.${type === 'jpeg' ? 'jpg' : type}`);
      for (let at = 0; at < bytes.length; at += 3) {
        const broken = bytes.slice();
        broken[at] = broken[at]! ^ 0xff;
        expect(() => lines(broken, type)).not.toThrow();
      }
    }
    expect(lines(new Uint8Array(10))).toEqual([]);
    expect(lines(photo, 'gif')).toEqual([]);
  });

  it('cuts very long values', () => {
    const long = lines(withXmp(`<a:b c:d="${'x'.repeat(5000)}"/>`)).find((line) => line.includes('c:d'))!;
    expect(long.length).toBeLessThan(230);
  });
});
