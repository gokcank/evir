import { rememberSource, sortArrivals } from './carry';
import { decode, release } from './convert/convert';
import { detectType, HEAD_BYTES } from './convert/detect';
import { TYPE_LABELS, type InputType } from './convert/types';
import { drawThumbnail } from './files';
import { formatSize, outputName, wrongExtension } from './format';
import { LANGS, translate, type Lang, type MessageKey } from './i18n';
import { renderIcons } from './icons';
import { cameraName, formatDate, formatPlace } from './metadata/describe';
import { listDetails, type Detail } from './metadata/details';
import {
  CATEGORIES, cleanedFormat, contents, readMetadata, removeParts, type Category, type Metadata, type Remove,
} from './metadata/metadata';
import { formatPixels, type Result } from './report';
import { saveBlob } from './report-view';
import { initSaveAll } from './save-all';
import { onlyByHolding, shareOne } from './share';
import { stored } from './stored';

interface Item {
  file: File;
  row: HTMLElement;
  /** Came through Android's file list. */
  original: boolean;
  /** `blocked` files open, but nothing can be removed from them here. */
  state: 'reading' | 'ready' | 'blocked' | 'done' | 'failed';
  type?: InputType;
  size?: [width: number, height: number];
  metadata?: Metadata | null;
  /** All that is written inside, for those who want to see every line. */
  details?: Record<Lang, Detail[]>;
  /** The new file, and what is still inside according to the file itself. */
  result?: Pick<Result, 'blob' | 'format'> & { left: Metadata };
}

export const NAMES: Record<Category, MessageKey> = {
  location: 'metaLocation', date: 'metaDate', camera: 'metaCamera', other: 'metaOther',
};
const TITLES: Record<Category, MessageKey> = {
  location: 'partLocation', date: 'partDate', camera: 'partCamera', other: 'partOther',
};
const NOTHING: Remove = { location: false, date: false, camera: false, other: false };

const cleanedFiles = new WeakMap<Blob, File>();

/** Always the same file for one result, so opening it twice in another tool changes nothing there. */
function cleanedFile(file: File, { blob, format }: Pick<Result, 'blob' | 'format'>): File {
  const made = cleanedFiles.get(blob) ?? rememberSource(new File([blob], outputName(file.name, format), { type: blob.type }), file);
  cleanedFiles.set(blob, made);
  return made;
}

/** The tool that shows what is written inside photos and removes what the user picks. */
export function initClean(
  getLang: () => Lang, openInConvert: (files: File[]) => void,
): {
  render: () => void;
  add: (files: Iterable<File>, original?: boolean) => void;
  /** Takes photos over from another tool. */
  carry: (files: readonly File[]) => void;
} {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const start = byId('meta-start');
  const work = byId('meta-work');
  const title = byId('meta-title');
  const list = byId('meta-list');
  const addMore = byId('meta-add');
  const choosing = byId('meta-choose');
  const finished = byId('meta-done');
  const none = byId('meta-none');
  const all = byId<HTMLButtonElement>('meta-all');
  const purge = byId<HTMLButtonElement>('meta-remove');
  const plan = byId('meta-plan');
  const hint = byId('meta-hint');
  const changes = byId('meta-changes');
  const everything = byId('meta-everything');
  const rowTemplate = byId<HTMLTemplateElement>('file-row');
  const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-part]')];

  let items: Item[] = [];
  /** What was removed; null while the user is still choosing. */
  let removed: Remove | null = null;
  let busy = false;
  let reading = Promise.resolve();

  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(getLang(), key, values);
  const saveAll = initSaveAll(t, { zip: 'meta-save', share: 'meta-share', status: 'meta-status', missing: 'meta-missing' }, 'shareSinglyRow', true);

  const usable = () => items.filter(({ state }) => state === 'ready' || state === 'done');
  const holds = (part: Category) => usable().filter(({ metadata }) => contents(metadata!)[part]).length;
  const chosen = (): Remove => {
    const remove = { ...NOTHING };
    for (const { checked, dataset } of boxes) remove[dataset.part as Category] = checked;
    return remove;
  };
  const names = (parts: readonly Category[]) => parts.map((part) => t(NAMES[part])).join(', ');

  function valueText(part: Category): string {
    const files = usable();
    if (files.length > 1) return t('inPhotos', { n: holds(part) });
    const found = files[0]!.metadata!;
    if (part === 'location') return found.location ? formatPlace(found.location, getLang()) || t('placeNamed') : '';
    if (part === 'date') return found.date ? formatDate(found.date, getLang()) : '';
    return part === 'camera' ? cameraName(found) : t('partOtherHint');
  }

  function renderChoice(): void {
    const present = CATEGORIES.filter((part) => holds(part) > 0);
    for (const box of boxes) {
      const part = box.dataset.part as Category;
      const label = box.closest('label')!;
      label.hidden = !present.includes(part);
      if (label.hidden) box.checked = false;
      else label.querySelector('small')!.textContent = valueText(part);
      box.disabled = busy;
    }
    byId('meta-parts').classList.toggle('single', usable().length === 1);
    const remove = chosen();
    const picked = present.filter((part) => remove[part]);
    all.textContent = t(picked.length === present.length ? 'selectNone' : 'selectAll');
    all.hidden = present.length === 0;
    byId('meta-parts').hidden = byId('meta-parts-title').hidden = purge.hidden = present.length === 0;
    purge.disabled = busy || picked.length === 0;
    const settled = items.every(({ state }) => state !== 'reading');
    none.hidden = present.length > 0 || !settled;
    if (usable().length && items.some(({ metadata }) => metadata?.locationHidden)) none.hidden = true;
    none.textContent = t(usable().length ? 'metaFoundNone' : 'cleanNone');
    const planned = present.length === 0 ? '' : picked.length ? t('willRemove', { list: names(picked) }) : t('nothingPicked');
    if (plan.textContent !== planned) plan.textContent = planned;
    // Both notes are about parts that nobody can look into.
    const hidden = usable().some(({ metadata }) => metadata!.other);
    const note = remove.other || !hidden ? '' : t(picked.length ? 'extrasGo' : 'otherMayHold');
    if (hint.textContent !== note) hint.textContent = note;
    hint.hidden = !note;
    const blanked = items.filter(({ metadata }) => metadata?.locationHidden);
    byId('meta-hidden').hidden = blanked.length === 0;
    // Some phones blank the place in their file list too, so it is not offered a second time.
    const filesToo = blanked.some(({ original }) => original);
    byId('meta-try-files').hidden = filesToo;
    byId('meta-files-too').hidden = !filesToo;
    renderEverything();
  }

  /** Written once per photo and language, so an open list stays where the reader left it. */
  function renderEverything(): void {
    const lang = getLang();
    const listed = items.filter(({ details }) => details?.[lang].length);
    byId('meta-details').hidden = listed.length === 0;
    const key = [lang, items.length, ...listed.map(({ file }) => `${file.name}/${file.size}/${file.lastModified}`)].join();
    if (everything.dataset.key === key) return;
    everything.dataset.key = key;
    everything.replaceChildren(...listed.flatMap(({ file, details }) => {
      const parts = CATEGORIES.flatMap((part) => {
        const lines = details![lang].filter((line) => line.part === part);
        if (lines.length === 0) return [];
        const heading = document.createElement(items.length > 1 ? 'h4' : 'h3');
        heading.textContent = t(TITLES[part]);
        const table = document.createElement('dl');
        for (const { name, value } of lines) {
          const line = document.createElement('div');
          const [term, content] = [document.createElement('dt'), document.createElement('dd')];
          term.textContent = name;
          content.textContent = value;
          line.append(term, content);
          table.append(line);
        }
        return [heading, table];
      });
      if (items.length === 1) return parts;
      const title = document.createElement('h3');
      title.textContent = file.name;
      return [title, ...parts];
    }));
  }

  function changeRow(icon: string, content: string, warn = false): HTMLElement {
    const row = document.createElement('li');
    row.classList.toggle('warn', warn);
    const mark = document.createElement('i');
    mark.dataset.icon = icon;
    const body = document.createElement('div');
    body.textContent = content;
    row.append(mark, body);
    return row;
  }

  function renderDone(remove: Remove): void {
    const done = items.filter(({ state }) => state === 'done');
    const before = (part: Category) => done.filter(({ metadata }) => contents(metadata!)[part]).length;
    const after = (part: Category) => done.filter(({ result }) => contents(result!.left)[part]).length;
    const count = (part: Category, n: number) => (done.length > 1 ? `${t(NAMES[part])} (${n})` : t(NAMES[part]));
    const gone = CATEGORIES.filter((part) => before(part) > after(part)).map((part) => count(part, before(part) - after(part)));
    const left = CATEGORIES.filter((part) => after(part) > 0);
    const rows = [
      gone.length && changeRow('trash-2', t('removedList', { list: gone.join(', ') })),
      !remove.other && before('other') > 0 && done.some(({ metadata }) => metadata!.other) && changeRow('info', t('extrasGone')),
      !remove.location && before('location') > after('location') && changeRow('map-pin-off', t('placeWentAlong')),
      left.length && changeRow('check', t('leftList', { list: left.map((part) => count(part, after(part))).join(', ') }), left.includes('location')),
      done.length > 0 && changeRow('image', t('repUntouched')),
      done.length < items.length && changeRow('triangle-alert', t('notCleaned', { n: items.length - done.length }), true),
    ].filter((row) => !!row);
    changes.replaceChildren(...rows);
    renderIcons(changes);
    byId('meta-done-title').textContent = t(done.length ? 'cleaned' : 'cleanFailedAll');
    byId('meta-original').hidden = byId('meta-convert').hidden = done.length === 0;
  }

  function renderRow({ file, row, state, type, size, metadata, result }: Item): void {
    const lang = getLang();
    const part = <T extends HTMLElement = HTMLElement>(name: string) => row.querySelector<T>(`.${name}`)!;
    row.dataset.state = state;
    part('name').textContent = file.name;
    part('details').textContent = [
      type && TYPE_LABELS[type], formatSize(file.size, lang), size && formatPixels(size),
    ].filter(Boolean).join(' · ');
    const inside = metadata && state !== 'done' ? CATEGORIES.filter((name) => contents(metadata)[name]) : [];
    part('inside').hidden = inside.length === 0;
    part('inside').textContent = t('metaInside', { list: names(inside) });
    const extension = type && wrongExtension(file.name, type);
    const notes = [
      state === 'blocked' && t(metadata && type ? (inside.length ? 'cleanElsewhere' : 'metaFoundNone') : 'cleanUnreadable'),
      state !== 'blocked' && extension && t('noteRenamed', { ext: extension, type: TYPE_LABELS[type!] }),
    ].filter(Boolean);
    part('note').hidden = notes.length === 0;
    part('note').textContent = notes.join(' ');
    const outcome = part('outcome');
    outcome.hidden = state === 'ready' || state === 'blocked';
    if (state === 'done') {
      const gone = CATEGORIES.filter((name) => contents(metadata!)[name] && !contents(result!.left)[name]);
      outcome.textContent = gone.length ? t('removedList', { list: names(gone) }) : t('nothingToRemove');
    } else if (state === 'failed') {
      outcome.textContent = t(type ? 'errClean' : 'errUnknown');
    } else {
      outcome.textContent = t('reading');
    }
    const elsewhere = part<HTMLButtonElement>('explain');
    const byHand = state === 'done' && items.length > 1 && onlyByHolding(cleanedFile(file, result!));
    elsewhere.hidden = !byHand && (state !== 'blocked' || inside.length === 0);
    elsewhere.textContent = t(byHand ? 'share' : 'openInConvert');
    const remove = part<HTMLButtonElement>('remove');
    remove.setAttribute('aria-label', t('removeFile', { name: file.name }));
    remove.disabled = busy || removed !== null;
    const save = part<HTMLButtonElement>('save');
    save.hidden = state !== 'done' || items.length === 1;
    save.textContent = t('download');
    if (result) save.setAttribute('aria-label', t('downloadFile', { name: outputName(file.name, result.format) }));
  }

  function render(): void {
    start.hidden = items.length > 0;
    work.hidden = items.length === 0;
    title.textContent = removed ? t('cleanReady') : items.length === 1 ? t('filesOne') : t('filesMany', { n: items.length });
    items.forEach(renderRow);
    addMore.hidden = removed !== null;
    choosing.hidden = removed !== null;
    finished.hidden = removed === null;
    if (removed) renderDone(removed);
    else renderChoice();
    saveAll.render(
      removed ? items.flatMap(({ state, file, result }) => (state === 'done' ? [{ file, result: result! }] : [])) : [], 0,
    );
  }

  async function read(item: Item): Promise<void> {
    if (!items.includes(item)) return;
    try {
      const bytes = new Uint8Array(await (await stored(item.file)).arrayBuffer());
      const type = detectType(bytes.subarray(0, HEAD_BYTES))?.type;
      if (type) {
        item.type = type;
        item.metadata = readMetadata(bytes, type);
        item.details = Object.fromEntries(LANGS.map((lang) => [lang, listDetails(bytes, type, lang)])) as Record<Lang, Detail[]>;
        item.state = item.metadata && cleanedFormat(type) ? 'ready' : 'blocked';
      } else {
        item.state = 'failed';
      }
    } catch {
      item.state = 'failed';
    }
    render();
    if (!item.type) return;
    try {
      // Only for the small picture in the list; the details can be removed without it.
      const picture = await decode(await stored(item.file), item.type);
      item.size = [picture.width, picture.height];
      drawThumbnail(item.row.querySelector('canvas')!, picture);
      release(picture);
      render();
    } catch { /* The list shows an empty square instead. */ }
  }

  function remove(item: Item): void {
    const next = items[items.indexOf(item) + 1] ?? items[items.indexOf(item) - 1];
    items = items.filter((other) => other !== item);
    item.row.remove();
    render();
    // Keep keyboard users near where they were.
    (next?.row.querySelector<HTMLElement>('.remove') ?? start.querySelector<HTMLElement>('[data-pick]'))?.focus();
  }

  function backToChoice(): void {
    removed = null;
    for (const item of items) {
      if (!item.result && item.state !== 'failed') continue;
      if (item.type && item.metadata) item.state = 'ready';
      item.result = undefined;
    }
  }

  function queueReading(item: Item): void {
    // One at a time: several full-size photos at once can exhaust a phone's memory.
    reading = reading.then(() => read(item));
  }

  function newItem(file: File, original: boolean): Item {
    const row = (rowTemplate.content.cloneNode(true) as DocumentFragment).querySelector<HTMLElement>('.file')!;
    const item: Item = { file, row, original, state: 'reading' };
    renderIcons(row);
    row.querySelector('.remove')!.addEventListener('click', () => remove(item));
    row.querySelector('.save')!.addEventListener('click', () => {
      if (item.result) saveBlob(item.result.blob, outputName(file.name, item.result.format));
    });
    row.querySelector('.explain')!.addEventListener('click', () => {
      if (item.result) shareOne(cleanedFile(file, item.result));
      else openInConvert([file]);
    });
    return item;
  }

  function add(files: Iterable<File>, original = false): void {
    if (busy) return;
    const wasEmpty = items.length === 0;
    if (removed) backToChoice();
    if (original) {
      // They are chosen again to see their place, so the copies without it would only be in the way.
      const blanked = items.filter(({ metadata }) => metadata?.locationHidden);
      for (const { row } of blanked) row.remove();
      items = items.filter((item) => !blanked.includes(item));
    }
    for (const file of files) {
      const item = newItem(file, original);
      items.push(item);
      list.append(item.row);
      queueReading(item);
    }
    render();
    if (wasEmpty && items.length > 0) {
      scrollTo(0, 0);
      title.focus({ preventScroll: true });
    }
  }

  function carry(files: readonly File[]): void {
    if (busy) return;
    const { fresh, newer } = sortArrivals(items.map(({ file }) => file), files);
    if (removed) backToChoice();
    items = items.map((item) => {
      const file = newer.get(item.file);
      if (!file) return item;
      const next = newItem(file, item.original);
      item.row.replaceWith(next.row);
      queueReading(next);
      return next;
    });
    add(fresh);
  }

  async function removeChosen(): Promise<void> {
    const wanted = chosen();
    busy = true;
    render();
    for (const item of items) {
      if (item.state !== 'ready') continue;
      try {
        const cleaned = removeParts(new Uint8Array(await (await stored(item.file)).arrayBuffer()), item.type!, wanted);
        const format = cleanedFormat(item.type!)!;
        const blob = new Blob([cleaned], { type: `image/${item.type}` });
        item.result = { blob, format, left: readMetadata(cleaned, item.type!)! };
        item.state = 'done';
      } catch {
        item.state = 'failed';
      }
    }
    busy = false;
    removed = wanted;
    render();
    scrollTo(0, 0);
    title.focus({ preventScroll: true });
  }

  for (const box of boxes) box.addEventListener('change', render);
  all.addEventListener('click', () => {
    const visible = boxes.filter((box) => !box.closest('label')!.hidden);
    const check = !visible.every((box) => box.checked);
    for (const box of visible) box.checked = check;
    render();
  });
  purge.addEventListener('click', () => void removeChosen());
  byId('meta-again').addEventListener('click', () => {
    backToChoice();
    render();
    title.focus({ preventScroll: true });
  });

  byId('meta-convert').addEventListener('click', () => {
    openInConvert(items.flatMap(({ state, file, result }) => (state === 'done' ? [cleanedFile(file, result!)] : [])));
  });

  return { render, add, carry };
}
