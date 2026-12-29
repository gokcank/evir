import type { InputType } from '../convert/types';
import type { Lang } from '../i18n';
import { ascii, viewOf } from './bytes';
import { formatDate } from './describe';
import { readFields, type ExifField } from './exif';
import type { Category } from './metadata';
import { readRaw } from './readers';

/** One line of the full list, in the language of the page. */
export interface Detail { part: Category; name: string; value: string }

type Pair = readonly [tr: string, en: string];
interface Found { part: Category; name: Pair | string; value: Pair | string }

const MAX_VALUE = 200;
const MAX_LINES = 200;
/** Longer ones hold pictures or editing history, which nobody reads line by line. */
const MAX_XMP = 100_000;

const YES_NO: Pair[] = [['Hayır', 'No'], ['Evet', 'Yes']];
const AUTO_MANUAL: Pair[] = [['Otomatik', 'Automatic'], ['Elle', 'Manual']];

/** Names for the entries people may recognise; the rest is listed with its number. */
const NAMES: Record<number, Pair> = {
  0x010e: ['Açıklama', 'Description'], 0x0131: ['Yazılım', 'Software'], 0x0132: ['Değiştirilme tarihi', 'Date changed'],
  0x010f: ['Üretici', 'Maker'], 0x0110: ['Model', 'Model'], 0x013b: ['Fotoğrafçı', 'Photographer'],
  0x013c: ['Cihazın adı', 'Device name'], 0x8298: ['Telif hakkı', 'Copyright'], 0x829a: ['Pozlama süresi', 'Exposure time'],
  0x829d: ['Diyafram', 'Aperture'], 0x8822: ['Çekim programı', 'Exposure program'], 0x8827: ['ISO', 'ISO'],
  0x9003: ['Çekim tarihi', 'Date taken'], 0x9004: ['Kaydedilme tarihi', 'Date digitised'],
  0x9010: ['Değiştirilme saat dilimi', 'Time zone of change'], 0x9011: ['Çekim saat dilimi', 'Time zone'],
  0x9012: ['Kaydedilme saat dilimi', 'Time zone when digitised'], 0x9201: ['Örtücü hızı', 'Shutter speed'],
  0x9202: ['Diyafram değeri', 'Aperture value'], 0x9203: ['Parlaklık', 'Brightness'], 0x9204: ['Pozlama telafisi', 'Exposure compensation'],
  0x9205: ['En geniş diyafram', 'Widest aperture'], 0x9206: ['Konuya uzaklık', 'Distance to subject'], 0x9207: ['Işık ölçümü', 'Metering mode'],
  0x9208: ['Işık kaynağı', 'Light source'], 0x9209: ['Flaş', 'Flash'], 0x920a: ['Odak uzaklığı', 'Focal length'],
  0x9214: ['Konunun yeri', 'Subject area'], 0x927c: ['Üreticinin kendi notu', 'Maker’s own notes'], 0x9286: ['Yorum', 'Comment'],
  0x9290: ['Değiştirilme anı, saniye kesri', 'Fraction of second, change'], 0x9291: ['Çekim anı, saniye kesri', 'Fraction of second, taken'],
  0x9292: ['Kaydedilme anı, saniye kesri', 'Fraction of second, digitised'], 0x9c9b: ['Başlık', 'Title'], 0x9c9c: ['Yorum', 'Comment'],
  0x9c9d: ['Yazar', 'Author'], 0x9c9e: ['Etiketler', 'Keywords'], 0x9c9f: ['Konu', 'Subject'], 0xa217: ['Algılayıcı türü', 'Sensor type'],
  0xa301: ['Sahne türü', 'Scene type'], 0xa401: ['Özel işleme', 'Custom processing'], 0xa402: ['Pozlama ayarı', 'Exposure mode'],
  0xa403: ['Beyaz dengesi', 'White balance'], 0xa404: ['Dijital yakınlaştırma', 'Digital zoom'],
  0xa405: ['Odak uzaklığı (35 mm karşılığı)', 'Focal length (35 mm equivalent)'], 0xa406: ['Çekim sahnesi', 'Scene mode'],
  0xa408: ['Karşıtlık', 'Contrast'], 0xa409: ['Renk doygunluğu', 'Saturation'], 0xa40a: ['Keskinlik', 'Sharpness'],
  0xa420: ['Fotoğrafın kimlik numarası', 'Photo ID'], 0xa430: ['Kameranın sahibi', 'Camera owner'], 0xa431: ['Seri numarası', 'Serial number'],
  0xa432: ['Lens özellikleri', 'Lens specification'], 0xa433: ['Lens üreticisi', 'Lens maker'], 0xa434: ['Lens modeli', 'Lens model'],
  0xa435: ['Lens seri numarası', 'Lens serial number'],
};
const GPS_NAMES: Record<number, Pair> = {
  1: ['Enlem yönü', 'Latitude direction'], 2: ['Enlem', 'Latitude'], 3: ['Boylam yönü', 'Longitude direction'], 4: ['Boylam', 'Longitude'],
  5: ['Deniz seviyesinin altında', 'Below sea level'], 6: ['Yükseklik', 'Altitude'], 7: ['Uydu saati', 'Satellite time'],
  0x0b: ['Konum hassasiyeti', 'Location accuracy'], 0x0c: ['Hız birimi', 'Speed unit'], 0x0d: ['Hız', 'Speed'],
  0x10: ['Yön türü', 'Direction type'], 0x11: ['Kameranın baktığı yön', 'Camera direction'], 0x12: ['Harita ölçütü', 'Map datum'],
  0x1b: ['Konum yöntemi', 'Location method'], 0x1d: ['Uydu tarihi', 'Satellite date'], 0x1f: ['Konum sapması', 'Location error'],
};
const DATE_TAGS = new Set([0x0132, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292]);
const WINDOWS_TEXT = new Set([0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f]);

const XMP_NAMES: Record<string, Pair> = {
  'dc:creator': ['Fotoğrafçı', 'Photographer'], 'dc:description': ['Açıklama', 'Description'], 'dc:title': ['Başlık', 'Title'],
  'dc:subject': ['Etiketler', 'Keywords'], 'dc:rights': ['Telif hakkı', 'Copyright'], 'xmp:CreatorTool': ['Program', 'Program'],
  'xmp:CreateDate': ['Oluşturulma tarihi', 'Date created'], 'xmp:ModifyDate': ['Değiştirilme tarihi', 'Date changed'],
  'photoshop:City': ['Şehir', 'City'], 'photoshop:State': ['Bölge', 'State'], 'photoshop:Country': ['Ülke', 'Country'],
  'photoshop:DateCreated': ['Oluşturulma tarihi', 'Date created'], 'exif:GPSLatitude': ['Enlem', 'Latitude'],
  'exif:GPSLongitude': ['Boylam', 'Longitude'], 'xmp:Rating': ['Puan', 'Rating'],
};
const XMP_PLACE = /GPS|^photoshop:(City|State|Country)$|:(Location|City|CountryCode|CountryName|ProvinceState|Sublocation)/;

const IPTC_NAMES: Record<number, Pair> = {
  5: ['Başlık', 'Title'], 25: ['Etiketler', 'Keywords'], 55: ['Oluşturulma tarihi', 'Date created'], 80: ['Fotoğrafçı', 'Photographer'],
  90: ['Şehir', 'City'], 92: ['Yer', 'Place'], 95: ['Bölge', 'State'], 101: ['Ülke', 'Country'], 105: ['Manşet', 'Headline'],
  116: ['Telif hakkı', 'Copyright'], 120: ['Açıklama', 'Description'],
};

/** The two that drawings use. */
const CAPTION_NAMES: Record<string, Pair> = { title: ['Başlık', 'Title'], desc: ['Açıklama', 'Description'] };

const size = (bytes: number): Pair => {
  const kb = Math.max(1, Math.round(bytes / 1000));
  return [`${kb} KB, içi okunamıyor`, `${kb} KB, cannot be read`];
};
const plainText = (bytes: Uint8Array, encoding = 'utf-8') =>
  new TextDecoder(encoding).decode(bytes).replace(/[\0-\x1f\x7f]+/g, ' ').trim();

function fieldValue({ tag, type, numbers, bytes }: ExifField, lang: Lang, isGps: boolean): Pair | string {
  const format = (value: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(value);
  if (!isGps) {
    if (tag === 0x927c) return size(bytes.length);
    if (WINDOWS_TEXT.has(tag)) return plainText(bytes, 'utf-16le');
    if (tag === 0x9286) return plainText(bytes.subarray(8), ascii(bytes, 0, 7) === 'UNICODE' ? 'utf-16le' : 'utf-8');
  }
  if (type === 2) {
    const text = plainText(bytes);
    return !isGps && /^[12]\d{3}:[01]\d:[0-3]\d [0-2]\d:[0-5]\d/.test(text) ? formatDate(text, lang) : text;
  }
  const [first] = numbers;
  if (first === undefined) {
    const text = plainText(bytes);
    return /^[\x20-\x7e]+$/.test(text) ? text : size(bytes.length);
  }
  if (isGps) {
    if ((tag === 2 || tag === 4) && numbers.length === 3) return `${format(numbers[0]!)}° ${format(numbers[1]!)}′ ${format(numbers[2]!)}″`;
    if (tag === 5) return YES_NO[first & 1]!;
    if (tag === 6 || tag === 0x1f) return `${format(first)} m`;
    if (tag === 7) return `${numbers.map((n) => String(Math.floor(n)).padStart(2, '0')).join(':')} UTC`;
    if (tag === 0x11) return `${format(first)}°`;
  } else {
    if (tag === 0x829a) {
      const seconds = first > 0 && first < 0.5 ? `1/${Math.round(1 / first)}` : format(first);
      return [`${seconds} sn`, `${seconds} s`];
    }
    if (tag === 0x829d) return `f/${format(first)}`;
    if (tag === 0x920a || tag === 0xa405) return `${format(first)} mm`;
    if (tag === 0x9206) return `${format(first)} m`;
    if (tag === 0x9209) return first & 1 ? ['Patladı', 'Fired'] : ['Patlamadı', 'Did not fire'];
    if (tag === 0xa402 || tag === 0xa403) return AUTO_MANUAL[first] ?? format(first);
  }
  return numbers.map(format).join(', ');
}

function fromExif(tiff: Uint8Array, lang: Lang): Found[] {
  const { fields, preview } = readFields(tiff);
  const found: Found[] = fields.map((field) => {
    const { tag, place } = field;
    const known = (place === 'gps' ? GPS_NAMES : NAMES)[tag];
    const code = `0x${tag.toString(16).padStart(4, '0')}`;
    return {
      part: place === 'gps' ? 'location' : DATE_TAGS.has(tag) ? 'date' : tag === 0x010f || tag === 0x0110 ? 'camera' : 'other',
      name: known ?? [`Adsız alan ${code}`, `Unnamed field ${code}`],
      value: fieldValue(field, lang, place === 'gps'),
    };
  });
  if (preview) found.push({ part: 'other', name: ['Küçük önizleme', 'Small preview'], value: ['Var', 'Yes'] });
  return found;
}

const unescape = (value: string) => value
  .replace(/&#(x?)([\da-f]+);/gi, (whole, hex: string, digits: string) => {
    const code = parseInt(digits, hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  })
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');

/** Collects the values without a full XML parser, which would refuse a caption with a single mistake in it. */
function fromXmp(xmp: Uint8Array): Found[] {
  const values = new Map<string, string[]>();
  const put = (name: string, value: string) => {
    const text = unescape(value).trim();
    if (text) values.set(name, [...(values.get(name) ?? []), text]);
  };
  const structural = (name: string) => /^(xmlns|rdf|x|xml)(:|$)/.test(name);
  const open: string[] = [];
  for (const [, close, name, attributes, alone, content] of new TextDecoder().decode(xmp.subarray(0, MAX_XMP))
    .matchAll(/<(\/?)([\w.-]+:[\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<[^<>]*>|([^<]+)/g)) {
    if (name && close) {
      open.pop();
    } else if (name) {
      for (const [, key, double, single] of attributes!.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        if (!structural(key!)) put(key!, double ?? single ?? '');
      }
      if (!alone) open.push(name);
    } else if (content?.trim()) {
      let owner: string | undefined;
      for (let i = open.length - 1; i >= 0 && !owner; i--) if (!structural(open[i]!)) owner = open[i];
      if (owner) put(owner, content);
    }
  }
  return [...values].map(([name, all]) => ({
    part: XMP_PLACE.test(name) ? 'location' : 'other', name: XMP_NAMES[name] ?? name, value: all.join(', '),
  }));
}

/** Captions as news agencies write them: a list of short records inside a Photoshop part. */
function fromIptc(data: Uint8Array): Found[] {
  const found: Found[] = [];
  const view = viewOf(data);
  for (let at = 0; at + 5 <= data.length;) {
    if (data[at] !== 0x1c || data[at + 1] !== 2) { at++; continue; }
    const length = view.getUint16(at + 3);
    const name = IPTC_NAMES[data[at + 2]!];
    if (at + 5 + length > data.length) break;
    if (name) found.push({ part: 'other', name, value: plainText(data.subarray(at + 5, at + 5 + length)) });
    at += 5 + length;
  }
  return found;
}

function collect(bytes: Uint8Array, type: InputType, lang: Lang): Found[] {
  const found: Found[] = [];
  try {
    const raw = readRaw(bytes, type);
    for (const photo of raw.photos ?? []) found.push(...collect(photo.bytes, photo.type, lang));
    if (raw.exif) found.push(...fromExif(raw.exif, lang));
    for (const xmp of raw.xmp) found.push(...fromXmp(xmp));
    for (const { kind, name = '', data } of raw.extras) {
      const captions = kind === 'iptc' ? fromIptc(data) : [];
      if (captions.length) found.push(...captions);
      else if (kind === 'text') found.push({ part: 'other', name: CAPTION_NAMES[name] ?? (name || ['Yorum', 'Comment']), value: plainText(data) || size(data.length) });
      else if (kind === 'behind') found.push({ part: 'other', name: ['Fotoğrafın arkasına eklenen veri, video olabilir', 'Data added behind the photo, maybe a video'], value: size(data.length) });
      else if (kind === 'preview') found.push({ part: 'other', name: ['Küçük önizleme', 'Small preview'], value: ['Var', 'Yes'] });
      else found.push({ part: 'other', name: [`Ek bölüm ${name}`.trim(), `Extra section ${name}`.trim()], value: size(data.length) });
    }
  } catch { /* What was read so far is still worth showing. */ }
  return found;
}

/** Everything that is written inside the file, as far as it can be read. Empty for files that cannot be opened. */
export function listDetails(bytes: Uint8Array, type: InputType, lang: Lang): Detail[] {
  const pick = (text: Pair | string) => (typeof text === 'string' ? text : text[lang === 'tr' ? 0 : 1]);
  const shorten = (text: string) => (text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text);
  return collect(bytes, type, lang).slice(0, MAX_LINES).map(({ part, name, value }) => ({ part, name: shorten(pick(name)), value: shorten(pick(value)) }))
    .filter(({ value }) => value !== '');
}
