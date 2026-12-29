import type { Lang, MessageKey } from './i18n';
import { cameraName, formatDate, formatPlace } from './metadata/describe';
import type { Detail } from './metadata/details';
import { CATEGORIES, type Category, type Metadata } from './metadata/metadata';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** The four parts inside a sentence, and as names of their own. */
export const PART_NAMES: Record<Category, MessageKey> = {
  location: 'metaLocation', date: 'metaDate', camera: 'metaCamera', other: 'metaOther',
};
const PART_TITLES: Record<Category, MessageKey> = {
  location: 'partLocation', date: 'partDate', camera: 'partCamera', other: 'partOther',
};

/** What a photo holds of one part, in words. */
export function partValue(t: Translate, lang: Lang, part: Category, found: Metadata): string {
  if (part === 'location') return found.location ? formatPlace(found.location, lang) || t('placeNamed') : '';
  if (part === 'date') return found.date ? formatDate(found.date, lang) : '';
  return part === 'camera' ? cameraName(found) : t('partOtherHint');
}

/** Every line that was found, by part. The name of the file is only needed when there are several. */
export function detailNodes(t: Translate, name: string | null, lines: readonly Detail[]): HTMLElement[] {
  const parts = CATEGORIES.flatMap((part) => {
    const own = lines.filter((line) => line.part === part);
    if (own.length === 0) return [];
    const heading = document.createElement(name === null ? 'h3' : 'h4');
    heading.textContent = t(PART_TITLES[part]);
    const table = document.createElement('dl');
    for (const { name: title, value } of own) {
      const line = document.createElement('div');
      const [term, content] = [document.createElement('dt'), document.createElement('dd')];
      term.textContent = title;
      content.textContent = value;
      line.append(term, content);
      table.append(line);
    }
    return [heading, table];
  });
  if (name === null) return parts;
  const title = document.createElement('h3');
  title.textContent = name;
  return [title, ...parts];
}
