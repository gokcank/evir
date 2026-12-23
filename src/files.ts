import { decode, encode, encodeWithin, release } from './convert/convert';
import { detectType, HEAD_BYTES } from './convert/detect';
import { ConvertError, TYPE_LABELS, type ErrorCode, type InputType } from './convert/types';
import { formatPercent, formatSize, outputName, sizeChange, wrongExtension } from './format';
import { translate, type Lang, type MessageKey } from './i18n';
import { renderIcons } from './icons';
import { initTarget } from './target';

type State = 'reading' | 'ready' | 'waiting' | 'converting' | 'done' | 'failed';

interface Item {
  file: File;
  row: HTMLElement;
  state: State;
  type?: InputType;
  animated?: boolean;
  size?: [width: number, height: number];
  error?: ErrorCode;
  result?: Blob;
  resultSize?: [width: number, height: number];
}

const ERRORS: Record<ErrorCode, MessageKey> = {
  unknown: 'errUnknown', damaged: 'errDamaged', tooLarge: 'errTooLarge', cannotFit: 'errCannotFit',
  engine: 'errEngine',
};

/** Text in a photographed document is hard to read below this. */
const SMALL_SIDE = 800;

const errorCode = (error: unknown): ErrorCode => (error instanceof ConvertError ? error.code : 'damaged');

function drawThumbnail(target: HTMLCanvasElement, picture: HTMLCanvasElement): void {
  const side = Math.min(picture.width, picture.height);
  const context = target.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(
    picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, target.width, target.height,
  );
}

function save(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // Some phones start reading late.
}

export function initFiles(getLang: () => Lang): { render: () => void } {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const start = byId('start');
  const work = byId('work');
  const title = byId('files-title');
  const list = byId('file-list');
  const input = byId<HTMLInputElement>('file-input');
  const convertButton = byId<HTMLButtonElement>('convert');
  const status = byId('work-status');
  const dropHint = byId('drop-hint');
  const rowTemplate = byId<HTMLTemplateElement>('file-row');

  let items: Item[] = [];
  let run: { stop: AbortController; done: number; total: number } | null = null;
  let reading = Promise.resolve();

  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(getLang(), key, values);
  const convertible = () => items.filter((item) => item.state === 'ready');
  const usable = () => items.filter((item) => item.state !== 'failed' || item.error === 'cannotFit').length;
  const target = initTarget(t, getLang, () => {
    // Earlier results were made for something else.
    for (const item of items) {
      if (item.state !== 'done' && item.error !== 'cannotFit') continue; // A file that did not open stays that way.
      item.state = 'ready';
      item.result = item.error = undefined;
    }
    render();
  });

  function renderRow(item: Item): void {
    const lang = getLang();
    const { file, row, state, type, result } = item;
    const part = <T extends HTMLElement = HTMLElement>(name: string) => row.querySelector<T>(`.${name}`)!;
    row.dataset.state = state;
    part('name').textContent = file.name;
    part('details').textContent = [
      type && TYPE_LABELS[type], formatSize(file.size, lang), item.size?.join('\u00a0×\u00a0'),
    ].filter(Boolean).join(' · ');

    const extension = type && wrongExtension(file.name, type);
    const notes = [
      extension && t('noteRenamed', { ext: extension, type: TYPE_LABELS[type!] }),
      item.animated && t('noteAnimated'),
      state === 'done' && item.resultSize && Math.max(...item.resultSize) < SMALL_SIDE && t('noteSmall'),
    ].filter(Boolean);
    part('note').hidden = notes.length === 0;
    part('note').textContent = notes.join(' ');

    const outcome = part('outcome');
    outcome.hidden = state === 'ready';
    outcome.replaceChildren();
    if (state === 'done' && result) {
      const change = sizeChange(file.size, result.size);
      const badge = document.createElement('span');
      badge.className = change <= -0.005 ? 'badge' : 'badge plain';
      badge.textContent = Math.abs(change) < 0.005
        ? t('sameSize')
        : t(change < 0 ? 'smaller' : 'larger', { p: formatPercent(change, lang) });
      outcome.append([
        TYPE_LABELS[target.format()], formatSize(result.size, lang), item.resultSize?.join('\u00a0×\u00a0'),
      ].filter(Boolean).join(' · '), badge);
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
    button.hidden = state !== 'done' && !canRetry;
    button.textContent = t(canRetry ? 'retry' : 'download');
    if (state === 'done') button.setAttribute('aria-label', t('downloadFile', { name: outputName(file.name, target.format()) }));
    else button.removeAttribute('aria-label');
  }

  function convertLabel(ready: number): string {
    switch (target.goal()) {
      case 'whatsapp': return t('prepareWhatsapp');
      case 'email': return t('prepareEmail');
      case 'form': return t('prepareForm');
      default: return ready === 1 ? t('convertOne') : t('convertMany', { n: ready });
    }
  }

  function render(): void {
    // The share of each photo in an email shrinks when more are added.
    const { maxBytes = Infinity } = target.limits(usable());
    if (!run) {
      for (const item of items) if (item.state === 'done' && item.result!.size > maxBytes) item.state = 'ready';
    }
    const ready = convertible().length;
    start.hidden = items.length > 0;
    work.hidden = items.length === 0;
    title.textContent = items.length === 1 ? t('filesOne') : t('filesMany', { n: items.length });
    items.forEach(renderRow);
    target.render(run !== null, usable(), run !== null || ready > 0);
    convertButton.classList.toggle('stop', run !== null);
    convertButton.hidden = !run && ready === 0;
    convertButton.disabled = !run && !target.valid();
    if (run) convertButton.textContent = t('stop', { done: run.done, n: run.total });
    else convertButton.textContent = convertLabel(ready);
    const finished = !run && ready === 0 && items.some((item) => item.state === 'done')
      && !items.some((item) => item.state === 'reading');
    const message = finished ? t(target.goal() === 'whatsapp' ? 'allDoneWhatsapp' : 'allDone') : '';
    if (status.textContent !== message) status.textContent = message;
  }

  async function read(item: Item): Promise<void> {
    if (!items.includes(item)) return;
    try {
      const found = detectType(new Uint8Array(await item.file.slice(0, HEAD_BYTES).arrayBuffer()));
      if (!found) throw new ConvertError(item.file.size === 0 ? 'damaged' : 'unknown');
      item.type = found.type;
      item.animated = found.animated;
      const picture = await decode(item.file, found.type);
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

  function add(files: Iterable<File>): void {
    const wasEmpty = items.length === 0;
    for (const file of files) {
      const row = (rowTemplate.content.cloneNode(true) as DocumentFragment).querySelector<HTMLElement>('.file')!;
      const item: Item = { file, row, state: 'reading' };
      renderIcons(row);
      row.querySelector('.remove')!.addEventListener('click', () => remove(item));
      row.querySelector('.save')!.addEventListener('click', () => {
        if (item.result) save(item.result, outputName(file.name, target.format()));
        else { queueReading(item); render(); }
      });
      items.push(item);
      list.append(row);
      queueReading(item);
    }
    render();
    if (wasEmpty && items.length > 0) {
      scrollTo(0, 0);
      title.focus({ preventScroll: true });
    }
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
    const goal = target.goal();
    const limits = target.limits(usable());
    run = current;
    for (const item of queue) item.state = 'waiting';
    for (const item of queue) {
      if (signal.aborted) break;
      item.state = 'converting';
      render();
      let picture: HTMLCanvasElement | undefined;
      try {
        picture = await decode(item.file, item.type!, signal);
        const fitted = goal ? await encodeWithin(picture, limits, signal) : null;
        const result = fitted?.blob ?? await encode(picture, target.format(), signal);
        if (signal.aborted) break;
        item.result = result;
        const resized = fitted && fitted.width !== picture.width;
        item.resultSize = resized ? [fitted.width, fitted.height] : undefined;
        item.state = 'done';
      } catch (error) {
        if (signal.aborted) break;
        item.state = 'failed';
        item.error = errorCode(error);
      } finally {
        if (picture) release(picture);
      }
      current.done++;
    }
    for (const item of queue) if (item.state === 'waiting' || item.state === 'converting') item.state = 'ready';
    run = null;
    render();
    // On a phone the results may be above the visible part of the page.
    const first = queue.find((item) => item.state === 'done' || item.state === 'failed');
    if (first && first.row.getBoundingClientRect().top < 0) title.scrollIntoView();
  }

  for (const button of document.querySelectorAll('[data-pick], [data-goal]')) {
    button.addEventListener('click', () => input.click());
  }
  input.addEventListener('change', () => {
    add([...(input.files ?? [])]);
    input.value = ''; // Lets the same file be chosen again after it was removed.
  });

  convertButton.addEventListener('click', () => {
    if (run) run.stop.abort();
    else void convertAll();
  });

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault(); // Without this the browser opens the file and leaves the page.
    dropHint.hidden = false;
  });
  window.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) dropHint.hidden = true;
  });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropHint.hidden = true;
    add([...event.dataTransfer!.files]);
  });

  return { render };
}
