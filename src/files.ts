import { sortArrivals } from './carry';
import { decode, release } from './convert/convert';
import { detectType, HEAD_BYTES } from './convert/detect';
import { ConvertError, TYPE_LABELS, type ErrorCode, type InputType } from './convert/types';
import { formatSize, outputName, wrongExtension } from './format';
import { feedCrop } from './frame';
import { translate, type Lang, type MessageKey } from './i18n';
import { renderIcons } from './icons';
import { cameraName, formatDate, formatPlace } from './metadata/describe';
import { readMetadata, type Metadata } from './metadata/metadata';
import { PAPER_LABELS, paperCrop, printSharpness } from './print';
import { prepare } from './prepare';
import { formatPixels, type Result } from './report';
import { changeBadge, initReport, save, type Finished } from './report-view';
import { initSaveAll } from './save-all';
import { stored } from './stored';
import { initTarget, type Inside } from './target';

type State = 'reading' | 'ready' | 'waiting' | 'converting' | 'done' | 'failed';

interface Item {
  file: File;
  row: HTMLElement;
  state: State;
  type?: InputType;
  animated?: boolean;
  size?: [width: number, height: number];
  error?: ErrorCode;
  metadata?: Metadata | null;
  result?: Result;
}

export const ERRORS: Record<ErrorCode, MessageKey> = {
  unknown: 'errUnknown', damaged: 'errDamaged', tooLarge: 'errTooLarge', cannotFit: 'errCannotFit',
  engine: 'errEngine',
};

/** These depend on what was asked for, so another choice may work. */
const dependsOnTarget = (error?: ErrorCode) => error === 'cannotFit';

/** Text in a photographed document is hard to read below this. */
const SMALL_SIDE = 800;

export const errorCode = (error: unknown): ErrorCode => (error instanceof ConvertError ? error.code : 'damaged');

export function drawThumbnail(target: HTMLCanvasElement, picture: HTMLCanvasElement): void {
  const side = Math.min(picture.width, picture.height);
  const context = target.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(
    picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, target.width, target.height,
  );
}

/** The tool that makes photos ready for where they are going. */
export function initFiles(getLang: () => Lang): {
  render: () => void;
  add: (files: Iterable<File>) => void;
  /** Takes photos over from another tool. */
  carry: (files: readonly File[]) => void;
  photos: () => File[];
} {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const start = byId('start');
  const work = byId('work');
  const title = byId('files-title');
  const list = byId('file-list');
  const convertButton = byId<HTMLButtonElement>('convert');
  const status = byId('work-status');
  const zipHint = byId('zip-hint');
  const rowTemplate = byId<HTMLTemplateElement>('file-row');

  let items: Item[] = [];
  let run: { stop: AbortController; done: number; total: number } | null = null;
  let reading = Promise.resolve();

  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(getLang(), key, values);
  const convertible = () => items.filter((item) => item.state === 'ready');
  const usable = () => items.filter((item) => item.state !== 'failed' || dependsOnTarget(item.error)).length;
  const target = initTarget(t, getLang, () => {
    // Earlier results were made for something else.
    for (const item of items) {
      if (item.state !== 'done' && !dependsOnTarget(item.error)) continue; // A file that did not open stays that way.
      item.state = 'ready';
      item.result = item.error = undefined;
    }
    render();
  });

  const report = initReport(t, getLang);

  const saveAll = initSaveAll(t, { zip: 'save-all', share: 'share-all', status: 'all-status', missing: 'all-missing' }, 'shareSingly');

  const finished = ({ file, type, animated = false, size, metadata = null, result }: Item): Finished =>
    ({ file, source: { type: type!, animated, size: size!, metadata }, result: result! });

  function openReport(item: Item): void {
    const titles = { whatsapp: 'readyWhatsapp', email: 'readyEmail', form: 'readyForm', instagram: 'readyInstagram', website: 'readyWebsite', print: 'readyPrint' } as const;
    const goal = target.goal();
    report.open(finished(item), t(goal ? titles[goal] : 'readyAny'));
  }

  function foundText({ metadata }: Item): string {
    if (!metadata) return '';
    const lang = getLang();
    const { location, date } = metadata;
    const parts = [
      location && `${t('metaLocation')} ${formatPlace(location, lang)}`.trim(), date && formatDate(date, lang), cameraName(metadata),
    ].filter(Boolean);
    return parts.length ? t('metaInside', { list: parts.join(' · ') }) : '';
  }

  function insidePhotos(): Inside {
    const count = (has: (found: Metadata) => unknown) => items.filter(({ metadata }) => metadata && has(metadata)).length;
    const parts = ([
      ['metaLocation', count((found) => found.location)], ['metaDate', count((found) => found.date)],
      ['metaCamera', count(cameraName)], ['metaOther', count((found) => found.settings || found.other)],
    ] as const).filter(([, n]) => n > 0).map(([key, n]) => (items.length === 1 ? t(key) : `${t(key)} (${n})`));
    return { list: parts.join(', '), location: count((found) => found.location) > 0, hidden: count((found) => found.locationHidden) > 0 };
  }

  function renderRow(item: Item): void {
    const lang = getLang();
    const { file, row, state, type, result } = item;
    const part = <T extends HTMLElement = HTMLElement>(name: string) => row.querySelector<T>(`.${name}`)!;
    row.dataset.state = state;
    part('name').textContent = file.name;
    part('details').textContent = [
      type && TYPE_LABELS[type], formatSize(file.size, lang), item.size && formatPixels(item.size),
    ].filter(Boolean).join(' · ');

    const inside = foundText(item);
    part('inside').hidden = !inside;
    part('inside').textContent = inside;

    const extension = type && wrongExtension(file.name, type);
    const feed = target.feed();
    const crop = feed && !feed.space && item.size && feedCrop(item.size);
    const paper = target.paper();
    const print = paper && item.size && printSharpness(item.size, paper);
    const cut = paper && item.size && paperCrop(item.size, paper);
    const notes = [
      extension && t('noteRenamed', { ext: extension, type: TYPE_LABELS[type!] }),
      item.animated && t('noteAnimated'),
      print && print !== 'sharp' && `${t(print === 'soft' ? 'repPrintSoft' : 'repPrintBlurry', { paper: PAPER_LABELS[paper] })}.`,
      cut && t(cut === 'ends' ? 'notePaperEnds' : 'notePaperSides'),
      crop && t(crop === 'ends' ? 'noteCropEnds' : 'noteCropSides'),
      state === 'done' && result!.size[0] < item.size![0] && Math.max(...result!.size) < SMALL_SIDE && t('noteSmall'),
    ].filter(Boolean);
    part('note').hidden = notes.length === 0;
    part('note').textContent = notes.join(' ');

    const outcome = part('outcome');
    outcome.hidden = state === 'ready';
    outcome.replaceChildren();
    if (state === 'done' && result) {
      outcome.append([
        TYPE_LABELS[result.format], formatSize(result.blob.size, lang),
        formatPixels(result.size) !== formatPixels(item.size!) && formatPixels(result.size),
      ].filter(Boolean).join(' · '), changeBadge(file.size, result.blob.size, t, lang));
    } else if (state === 'failed') {
      outcome.textContent = t(ERRORS[item.error!]) + (item.error === 'unknown' ? ` ${t('supported')}` : '');
    } else if (state === 'reading' || state === 'waiting' || state === 'converting') {
      outcome.textContent = t(state);
    }

    const remove = part<HTMLButtonElement>('remove');
    remove.setAttribute('aria-label', t('removeFile', { name: file.name }));
    remove.disabled = run !== null;
    const button = part<HTMLButtonElement>('save');
    const canRetry = state === 'failed' && item.error === 'engine' && !run;
    part('explain').hidden = state !== 'done';
    part('explain').textContent = t('whatChanged');
    button.hidden = state !== 'done' && !canRetry;
    button.textContent = t(canRetry ? 'retry' : 'download');
    if (state === 'done') button.setAttribute('aria-label', t('downloadFile', { name: outputName(file.name, result!.format) }));
    else button.removeAttribute('aria-label');
  }

  function convertLabel(ready: number): string {
    switch (target.goal()) {
      case 'whatsapp': return t('prepareWhatsapp');
      case 'email': return t('prepareEmail');
      case 'form': return t('prepareForm');
      case 'instagram': return t('prepareInstagram');
      case 'website': return t('prepareWebsite');
      case 'print': return t('preparePrint');
      default: return ready === 1 ? t('convertOne') : t('convertMany', { n: ready });
    }
  }

  function render(): void {
    // The share of each photo in an email shrinks when more are added.
    const { maxBytes = Infinity } = target.limits(usable());
    if (!run) {
      for (const item of items) if (item.state === 'done' && item.result!.blob.size > maxBytes) item.state = 'ready';
    }
    const ready = convertible().length;
    start.hidden = items.length > 0;
    work.hidden = items.length === 0;
    title.textContent = items.length === 1 ? t('filesOne') : t('filesMany', { n: items.length });
    items.forEach(renderRow);
    target.render(run !== null, usable(), run !== null || ready > 0, insidePhotos(),
      items.flatMap(({ size }) => (size ? [size] : [])));
    zipHint.hidden = usable() < 2 || (!run && ready === 0);
    convertButton.classList.toggle('stop', run !== null);
    convertButton.hidden = !run && ready === 0;
    convertButton.disabled = !run && !target.valid();
    if (run) convertButton.textContent = t('stop', { done: run.done, n: run.total });
    else convertButton.textContent = convertLabel(ready);
    const allDone = !run && ready === 0 && items.some((item) => item.state === 'done')
      && !items.some((item) => item.state === 'reading');
    const message = allDone ? t(target.goal() === 'whatsapp' ? 'allDoneWhatsapp' : 'allDone') : '';
    if (status.textContent !== message) status.textContent = message;
    saveAll.render(
      allDone ? items.filter(({ state }) => state === 'done').map(finished) : [],
      items.filter(({ state }) => state === 'failed').length,
    );
    report.render();
  }

  async function read(item: Item): Promise<void> {
    if (!items.includes(item)) return;
    try {
      const bytes = new Uint8Array(await (await stored(item.file)).arrayBuffer());
      const found = detectType(bytes.subarray(0, HEAD_BYTES));
      if (!found) throw new ConvertError(item.file.size === 0 ? 'damaged' : 'unknown');
      item.type = found.type;
      item.animated = found.animated;
      item.metadata = readMetadata(bytes, found.type);
      const picture = await decode(await stored(item.file), found.type);
      item.size = [picture.width, picture.height];
      drawThumbnail(item.row.querySelector('canvas')!, picture);
      release(picture);
      item.state = 'ready';
    } catch (error) {
      item.state = 'failed';
      item.error = errorCode(error);
    }
    render();
  }

  function queueReading(item: Item): void {
    item.state = 'reading';
    // One at a time: several full-size photos at once can exhaust a phone's memory.
    reading = reading.then(() => read(item));
  }

  function newItem(file: File): Item {
    const row = (rowTemplate.content.cloneNode(true) as DocumentFragment).querySelector<HTMLElement>('.file')!;
    const item: Item = { file, row, state: 'reading' };
    renderIcons(row);
    row.querySelector('.remove')!.addEventListener('click', () => remove(item));
    row.querySelector('.save')!.addEventListener('click', () => {
      if (item.result) save(finished(item));
      else { queueReading(item); render(); }
    });
    row.querySelector('.explain')!.addEventListener('click', () => openReport(item));
    return item;
  }

  function add(files: Iterable<File>): void {
    const wasEmpty = items.length === 0;
    for (const file of files) {
      const item = newItem(file);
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
    const { fresh, newer } = sortArrivals(items.map(({ file }) => file), files);
    // What is being prepared from the earlier version is no longer wanted.
    if (newer.size > 0) run?.stop.abort();
    items = items.map((item) => {
      const file = newer.get(item.file);
      if (!file) return item;
      const next = newItem(file);
      item.row.replaceWith(next.row);
      queueReading(next);
      return next;
    });
    add(fresh);
  }

  function remove(item: Item): void {
    const next = items[items.indexOf(item) + 1] ?? items[items.indexOf(item) - 1];
    items = items.filter((other) => other !== item);
    item.row.remove();
    render();
    // Keep keyboard users near where they were.
    (next?.row.querySelector<HTMLElement>('.remove') ?? start.querySelector<HTMLElement>('[data-pick]'))?.focus();
  }

  async function convertAll(): Promise<void> {
    const queue = convertible();
    const current = { stop: new AbortController(), done: 0, total: queue.length };
    const { signal } = current.stop;
    const order = {
      mode: target.mode(), format: target.format(), limits: target.limits(usable()), keep: target.keep(),
      feed: target.feed(), paper: target.paper(),
    };
    run = current;
    for (const item of queue) item.state = 'waiting';
    for (const item of queue) {
      if (signal.aborted) break;
      item.state = 'converting';
      render();
      try {
        const result = await prepare(item.file, finished(item).source, order, signal);
        if (signal.aborted) break;
        item.result = result;
        item.state = 'done';
      } catch (error) {
        if (signal.aborted) break;
        item.state = 'failed';
        item.error = errorCode(error);
      }
      current.done++;
    }
    for (const item of queue) if (item.state === 'waiting' || item.state === 'converting') item.state = 'ready';
    run = null;
    render();
    // On a phone the results may be above the visible part of the page.
    const first = queue.find((item) => item.state === 'done' || item.state === 'failed');
    if (first && first.row.getBoundingClientRect().top < 0) title.scrollIntoView();
    if (items.length === 1 && first?.state === 'done') openReport(first);
  }

  convertButton.addEventListener('click', () => {
    if (run) run.stop.abort();
    else void convertAll();
  });

  // Files that are no photos at all are of no use anywhere.
  const photos = () => items.filter(({ state, type }) => state !== 'failed' || type).map(({ file }) => file);

  return { render, add, carry, photos };
}
