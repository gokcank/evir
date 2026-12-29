import type { InputType } from './convert/types';
import { detailNodes, PART_NAMES, partValue } from './details-view';
import type { Lang, MessageKey } from './i18n';
import { CATEGORIES, contents, holdsAny, type Category, type Metadata } from './metadata/metadata';
import type { Opened } from './photos';
import { isConverting, type Wish } from './wish';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
type Known = Opened & { type: InputType; metadata: Metadata };

/** Which parts are in at least one of the photos. */
export const partsInside = (photos: readonly Opened[]): Category[] =>
  CATEGORIES.filter((part) => photos.some(({ metadata }) => metadata && contents(metadata)[part]));

/** The tab for what is written inside. What is chosen here goes for all photos. */
export function initMetaPanel(t: Translate, getLang: () => Lang, { wish, change }: { wish: () => Wish; change: (wish: Wish) => void }) {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-inside]')];
  const all = byId<HTMLButtonElement>('inside-all');
  const everything = byId('inside-everything');
  const say = (id: string, text: string) => {
    const element = byId(id);
    if (element.textContent !== text) element.textContent = text;
    element.hidden = !text;
  };
  let present: Category[] = [];
  let written: unknown;

  /** Which of the notes apply; every one is about what will happen or what cannot be known. */
  function notes(known: readonly Known[], photos: readonly Opened[], picked: readonly Category[]): MessageKey[] {
    const { remove } = wish();
    const has = (type: InputType, needed = true) => known.some((photo) => photo.type === type && (!needed || holdsAny(photo.metadata)));
    const other = known.some(({ metadata }) => metadata.other);
    const found: (MessageKey | false)[] = [
      other && !remove.other && (picked.length ? 'extrasGo' : 'otherMayHold'),
      !isConverting(wish()) && has('heic') && 'heicBecomes',
      !isConverting(wish()) && has('avif') && 'avifAgain',
      picked.length > 0 && has('svg') && 'svgLayers',
      has('bmp', false) && 'bmpNothing',
      photos.some(({ type, metadata }) => type && !metadata) && 'insideUnread',
    ];
    return found.filter((key) => key !== false);
  }

  function render(photos: readonly Opened[], current: Opened): void {
    const known = photos.filter((photo): photo is Known => !!photo.type && !!photo.metadata);
    const { remove } = wish();
    present = partsInside(photos);
    for (const box of boxes) {
      const part = box.dataset.inside as Category;
      const label = box.closest('label')!;
      label.hidden = !present.includes(part);
      box.checked = remove[part];
      if (label.hidden) continue;
      const holding = known.filter(({ metadata }) => contents(metadata)[part]).length;
      label.querySelector('small')!.textContent = photos.length > 1
        ? t('inPhotos', { n: holding }) : partValue(t, getLang(), part, known[0]!.metadata);
    }
    const picked = present.filter((part) => remove[part]);
    byId('inside-parts').classList.toggle('single', photos.length === 1);
    byId('inside-parts').hidden = all.hidden = byId('inside-plan').hidden = present.length === 0;
    all.textContent = t(picked.length === present.length ? 'selectNone' : 'selectAll');
    if (present.length) {
      say('inside-plan', picked.length ? t('willRemove', { list: picked.map((part) => t(PART_NAMES[part])).join(', ') }) : t('nothingPicked'));
    }
    const told = notes(known, photos, picked);
    const settled = photos.every(({ state }) => state !== 'reading');
    const blanked = known.filter(({ metadata }) => metadata.locationHidden);
    // The other notes already say so, or say why nobody knows.
    say('inside-none', present.length || !settled || blanked.length || known.length === 0 || told.includes('bmpNothing') ? '' : t('metaFoundNone'));
    say('inside-notes', told.map((key) => t(key)).join('\n'));
    byId('inside-hidden').hidden = blanked.length === 0;
    say('inside-hidden-text', photos.length > 1 ? t('placeHiddenSome', { n: blanked.length }) : t('placeHiddenPhoto'));
    // Some phones blank the place in their file list too, so it is not offered a second time.
    const filesToo = blanked.some(({ original }) => original);
    byId('inside-try-files').hidden = filesToo;
    byId('inside-files-too').hidden = !filesToo;

    const lines = current.details?.[getLang()] ?? [];
    byId('inside-details').hidden = lines.length === 0;
    // Written once per photo and language, so an open list stays where the reader left it.
    if (written === lines) return;
    written = lines;
    everything.replaceChildren(...detailNodes(t, photos.length > 1 ? current.file.name : null, lines));
  }

  for (const box of boxes) {
    box.addEventListener('change', () => change({ ...wish(), remove: { ...wish().remove, [box.dataset.inside as Category]: box.checked } }));
  }
  all.addEventListener('click', () => {
    const remove = { ...wish().remove };
    const check = !present.every((part) => remove[part]);
    for (const part of present) remove[part] = check;
    change({ ...wish(), remove });
  });

  return { render };
}
