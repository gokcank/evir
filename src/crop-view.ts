import { rememberSource } from './carry';
import { NAMES } from './clean';
import { decode, release } from './convert/convert';
import { detectType, HEAD_BYTES } from './convert/detect';
import { ConvertError, TYPE_LABELS, type InputType } from './convert/types';
import {
  isPaper, kindOf, moveArea, pixelArea, PRESETS, resizeArea, shapeOf, startFraming, turnedSize, withPaperTurned, withPreset, withTurn,
  type Framing, type Kind, type Preset, type Pull, type Size,
} from './crop';
import { initCropResult, type Cropped, type NextTools } from './crop-result';
import { drawThumbnail, errorCode, ERRORS } from './files';
import { outputName } from './format';
import { translate, type Lang, type MessageKey } from './i18n';
import { CATEGORIES, contents, readMetadata, type Metadata } from './metadata/metadata';
import { currentPage } from './pages';
import { prepareCrop } from './prepare';
import { PAPER_LABELS, printSharpness } from './print';
import { formatPixels, tooSmallForFeed } from './report';
import { stored } from './stored';

interface Item {
  file: File;
  /** Its button in the strip. */
  button: HTMLButtonElement;
  state: 'reading' | 'ready' | 'failed';
  error?: keyof typeof ERRORS;
  type?: InputType;
  animated?: boolean;
  size?: Size;
  metadata?: Metadata | null;
  framing?: Framing;
  /** The finished photo, as long as nothing was changed since. */
  made?: Cropped & { keep: boolean };
}

/** Sharp enough for every screen; the photo itself can be far larger than a phone can keep open. */
const VIEW_SIDE = 1600;
/** Below this the handles, a finger wide, would cover the whole area. */
const SMALL_AREA = 96;
const KEYS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function drawView(picture: HTMLCanvasElement): HTMLCanvasElement {
  const scale = Math.min(1, VIEW_SIDE / Math.max(picture.width, picture.height));
  const view = document.createElement('canvas');
  view.width = Math.max(1, Math.round(picture.width * scale));
  view.height = Math.max(1, Math.round(picture.height * scale));
  const context = view.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, view.width, view.height);
  return view;
}

/** The tool that keeps one part of a photo. Several photos can wait here; they are cropped one by one. */
export function initCrop(getLang: () => Lang, next: NextTools): { render: () => void; open: (files: Iterable<File>) => void } {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const start = byId('crop-start');
  const work = byId('crop-work');
  const title = byId('crop-title');
  const strip = byId('crop-strip');
  const stage = byId('crop-stage');
  const frame = byId('crop-frame');
  const canvas = byId<HTMLCanvasElement>('crop-view');
  const box = byId('crop-box');
  const hole = byId('crop-hole');
  const wait = byId('crop-wait');
  const retry = byId('crop-retry');
  const info = byId('crop-info');
  const advice = byId('crop-advice');
  const choices = byId('crop-choices');
  const strips = byId<HTMLInputElement>('crop-strip-meta');
  const inside = byId('crop-inside');
  const go = byId<HTMLButtonElement>('crop-go');
  const problem = byId('crop-problem');
  const paperTurn = byId('crop-paper');
  const controls = [...work.querySelectorAll<HTMLButtonElement>('.crop-bar button, #crop-choices button, #crop-go')];

  let items: Item[] = [];
  let current: Item | null = null;
  /** The current photo as it is shown, before turning. */
  let view: { item: Item; picture: HTMLCanvasElement } | null = null;
  /** Until the user picks one, a file that does not open gives way to the next. */
  let chosen = false;
  let working = false;
  let drag: { id: number; x: number; y: number; from: Framing; pull: readonly [Pull, Pull] } | null = null;

  let busy: AbortController | null = null;
  let error: keyof typeof ERRORS | null = null;

  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(getLang(), key, values);
  const showResult = initCropResult(t, getLang, next);
  const isOpen = () => current !== null && view?.item === current;
  const canChange = () => isOpen() && !busy;
  const isMade = ({ made, framing }: Item) => made !== undefined && made.framing === framing && made.keep === !strips.checked;

  function change(next: (size: Size, framing: Framing) => Framing): void {
    if (!canChange()) return;
    const { size, framing } = current!;
    error = null;
    current!.framing = next(size!, framing!);
    if (current!.framing.turns !== framing!.turns) paint();
    render();
  }

  /** Draws the photo the way it is turned. */
  function paint(): void {
    if (!view) return;
    const { picture, item } = view;
    [canvas.width, canvas.height] = turnedSize([picture.width, picture.height], item.framing!.turns);
    const context = canvas.getContext('2d')!;
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((item.framing!.turns * Math.PI) / 2);
    context.drawImage(picture, -picture.width / 2, -picture.height / 2);
  }

  /** Gives the photo as much room as the screen has while the choices below stay in reach. */
  function layout(): void {
    const style = getComputedStyle(stage);
    const room = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (!isOpen() || room <= 0) return;
    const [width, height] = turnedSize(current!.size!, current!.framing!.turns);
    const tall = Math.max(260, Math.min(innerHeight * 0.5, 540));
    const wide = Math.min(room, (tall * width) / height);
    frame.style.width = `${wide}px`;
    frame.style.height = `${(wide * height) / width}px`;
    place();
  }

  function adviceFor(preset: Preset, size: [number, number]): [text: string, warn?: boolean] {
    if (isPaper(preset)) {
      const print = printSharpness(size, preset);
      const key = ({ sharp: 'repPrintSharp', soft: 'repPrintSoft', blurry: 'repPrintBlurry' } as const)[print];
      return [`${t(key, { paper: PAPER_LABELS[preset] })}.`, print !== 'sharp'];
    }
    if (tooSmallForFeed(preset, size)) return [t('cropFeedSmall'), true];
    if (preset === 'post' || preset === 'tallPost' || preset === 'story') return [t('cropFeedSharp')];
    return [preset === 'profile' ? t('cropRound') : ''];
  }

  function place(): void {
    const { size, framing } = current!;
    const { area, preset, turns } = framing!;
    const [width, height] = turnedSize(size!, turns);
    for (const { style } of [box, hole]) {
      style.left = `${(area.x / width) * 100}%`;
      style.top = `${(area.y / height) * 100}%`;
      style.width = `${(area.w / width) * 100}%`;
      style.height = `${(area.h / height) * 100}%`;
    }
    const scale = parseFloat(frame.style.width) / width;
    box.classList.toggle('small', Math.min(area.w, area.h) * scale < SMALL_AREA);
    box.classList.toggle('profile', preset === 'profile');
    const { w, h } = pixelArea([width, height], area);
    byId('crop-size').textContent = t('cropPixels', { size: formatPixels([w, h]) });
    const [text, warn = false] = adviceFor(preset, [w, h]);
    advice.textContent = text;
    advice.classList.toggle('warn', warn);
  }

  function renderChoices(): void {
    const { size = [4, 3], framing } = current!;
    const preset = framing?.preset ?? 'free';
    const kind = kindOf(preset);
    const turned = turnedSize(size, framing?.turns ?? 0);
    for (const button of choices.querySelectorAll<HTMLElement>('[data-kind]')) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
    }
    for (const group of choices.querySelectorAll<HTMLElement>('[data-presets]')) group.hidden = group.dataset.presets !== kind;
    for (const button of choices.querySelectorAll<HTMLElement>('[data-preset]')) {
      const own = button.dataset.preset as Preset;
      button.setAttribute('aria-pressed', String(own === preset));
      // A paper that is not in use lies the way the photo does.
      const upright = isPaper(preset) ? framing!.upright : turned[1] > turned[0];
      const shape = shapeOf(own, turned, upright) ?? 1.2;
      const drawing = button.querySelector('em')!;
      // Very long photos would leave nothing but a line.
      drawing.style.width = `${Math.max(20, Math.min(100, shape * 100))}%`;
      drawing.style.height = `${Math.max(20, Math.min(100, 100 / shape))}%`;
    }
    paperTurn.hidden = !isPaper(preset);
    paperTurn.textContent = t(framing?.upright ? 'paperSideways' : 'paperUpright');
  }

  /** Says what is inside the photo and whether it will go along. */
  function renderMetadata(): void {
    const { metadata, state } = current!;
    const found = metadata ? CATEGORIES.filter((part) => contents(metadata)[part]).map((part) => t(NAMES[part])) : [];
    const hidden = !!metadata?.locationHidden;
    const text = strips.checked ? t('metaAllGoes')
      : found.length ? t('metaStays', { list: found.join(', ') })
        : metadata && !hidden ? t('metaFoundNone') : state === 'ready' && !metadata ? t('cleanUnreadable') : '';
    if (inside.textContent !== text) inside.textContent = text;
    inside.classList.toggle('warn', !strips.checked && !!metadata?.location);
    byId('crop-place-hidden').hidden = !hidden;
  }

  function render(): void {
    start.hidden = items.length > 0;
    work.hidden = items.length === 0;
    if (!current) return;
    const { file, state, type, size, animated } = current;
    strip.hidden = byId('crop-which').hidden = items.length < 2;
    for (const item of items) {
      item.button.setAttribute('aria-pressed', String(item === current));
      const note = item.state === 'failed' ? 'cropNotOpened' : isMade(item) ? 'cropIsDone' : null;
      item.button.setAttribute('aria-label', item.file.name + (note ? `, ${t(note)}` : ''));
      item.button.toggleAttribute('data-done', isMade(item));
      item.button.disabled = busy !== null;
      item.button.dataset.state = item.state;
    }
    byId('crop-name').textContent = file.name;
    byId('crop-details').textContent = [type && TYPE_LABELS[type], size && formatPixels([size[0], size[1]])].filter(Boolean).join(' · ');
    byId('crop-note').hidden = !animated;
    const open = isOpen();
    frame.hidden = !open;
    wait.hidden = open;
    wait.classList.toggle('failed', state === 'failed');
    wait.textContent = state === 'failed' ? t(ERRORS[current.error!]) + (current.error === 'unknown' ? ` ${t('supported')}` : '') : t('reading');
    retry.hidden = current.error !== 'engine';
    info.hidden = !size;
    byId('crop-bar').hidden = byId('crop-finish').hidden = choices.hidden = state === 'failed';
    for (const button of controls) button.disabled = !canChange();
    strips.disabled = busy !== null;
    go.querySelector('span')!.textContent = t(busy ? 'cropBusy' : 'cropTool');
    problem.textContent = error ? t(ERRORS[error]) : '';
    renderMetadata();
    renderChoices();
    if (open) layout();
  }

  function select(item: Item): void {
    if (item === current) return;
    current = item;
    drag = error = null;
    render();
    void openPhotos();
  }

  async function read(item: Item): Promise<void> {
    try {
      const bytes = new Uint8Array(await (await stored(item.file)).arrayBuffer());
      const found = detectType(bytes.subarray(0, HEAD_BYTES));
      if (!found) throw new ConvertError(item.file.size === 0 ? 'damaged' : 'unknown');
      item.type = found.type;
      item.animated = found.animated;
      item.metadata = readMetadata(bytes, found.type);
      const picture = await decode(await stored(item.file), found.type);
      if (items.includes(item)) {
        if (!item.framing) {
          item.size = [picture.width, picture.height];
          item.framing = startFraming(item.size);
          drawThumbnail(item.button.querySelector('canvas')!, picture);
        }
        if (item === current) {
          if (view) release(view.picture);
          view = { item, picture: drawView(picture) };
          paint();
        }
      }
      release(picture);
      item.state = 'ready';
    } catch (error) {
      item.state = 'failed';
      item.error = errorCode(error);
      if (item === current && !chosen) current = items.find(({ state }) => state !== 'failed') ?? current;
    }
  }

  /** Opens photos one at a time, the one on screen first: several full-size photos at once can exhaust a phone's memory. */
  async function openPhotos(): Promise<void> {
    if (working) return;
    working = true;
    for (;;) {
      const next = current && current.state !== 'failed' && !isOpen() ? current : items.find(({ state }) => state === 'reading');
      if (!next) break;
      await read(next);
      render();
    }
    working = false;
  }

  function open(files: Iterable<File>): void {
    const list = [...files];
    if (list.length === 0) return;
    busy?.abort();
    if (view) release(view.picture);
    view = drag = busy = error = null;
    chosen = false;
    items = list.map((file) => {
      const button = document.createElement('button');
      const thumb = document.createElement('canvas');
      button.type = 'button';
      thumb.className = 'thumb';
      thumb.width = thumb.height = 112;
      button.append(thumb);
      const item: Item = { file, button, state: 'reading' };
      button.addEventListener('click', () => {
        chosen = true;
        select(item);
      });
      return item;
    });
    current = items[0]!;
    strip.replaceChildren(...items.map(({ button }) => {
      const place = document.createElement('li');
      place.append(button);
      return place;
    }));
    strip.scrollLeft = 0;
    render();
    scrollTo(0, 0);
    title.focus({ preventScroll: true });
    void openPhotos();
  }

  /** Makes the new photo from the full-size original, or shows it again when nothing was changed. */
  async function crop(): Promise<void> {
    if (!canChange()) return;
    const item = current!;
    if (!isMade(item)) {
      const { file, framing, metadata = null } = item;
      const source = { type: item.type!, animated: !!item.animated, size: [...item.size!] as [number, number], metadata };
      const keep = !strips.checked;
      const mine = busy = new AbortController();
      drag = error = null;
      render();
      try {
        const result = await prepareCrop(file, source, framing!, keep, mine.signal);
        const made = new File([result.blob], outputName(file.name, result.format), { type: result.blob.type });
        item.made = { file: rememberSource(made, file), source, framing: framing!, result, keep };
      } catch (cause) {
        if (busy === mine) error = errorCode(cause);
      }
      if (busy !== mine) return; // Other photos were chosen in the meantime.
      busy = null;
      render();
    }
    // It stays ready for the next press when the user has gone to another page.
    if (isMade(item) && currentPage() === 'crop') showResult(item.made!);
  }

  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const handle = document.createElement('span');
    handle.dataset.x = String(x);
    handle.dataset.y = String(y);
    handle.style.left = `${50 + x! * 50}%`;
    handle.style.top = `${50 + y! * 50}%`;
    box.append(handle);
  }

  box.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0 || !canChange()) return;
    const { x = 0, y = 0 } = (event.target as HTMLElement).dataset;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: current!.framing!, pull: [Number(x) as Pull, Number(y) as Pull] };
    box.setPointerCapture(event.pointerId);
  });
  box.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id || !canChange()) return;
    const { from, pull } = drag;
    const size = turnedSize(current!.size!, from.turns);
    const scale = size[0] / frame.clientWidth;
    const right = (event.clientX - drag.x) * scale;
    const down = (event.clientY - drag.y) * scale;
    const area = pull[0] || pull[1]
      ? resizeArea(size, from.area, pull, right, down, shapeOf(from.preset, size, from.upright))
      : moveArea(size, from.area, right, down);
    const before = current!.framing;
    current!.framing = { ...from, area };
    if (current!.made?.framing === before || error) {
      error = null;
      render(); // The finished photo no longer matches.
    } else {
      place();
    }
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    box.addEventListener(end, (event) => { if (event.pointerId === drag?.id) drag = null; });
  }
  box.addEventListener('keydown', (event) => {
    const key = KEYS[event.key];
    if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault(); // The page would scroll.
    change((whole, framing) => {
      const size = turnedSize(whole, framing.turns);
      const step = Math.max(1, Math.max(...size) / 100);
      const [right, down] = [key[0] * step, key[1] * step];
      const pull = [Math.abs(key[0]), Math.abs(key[1])] as [Pull, Pull];
      const area = event.shiftKey
        ? resizeArea(size, framing.area, pull, right, down, shapeOf(framing.preset, size, framing.upright))
        : moveArea(size, framing.area, right, down);
      return { ...framing, area };
    });
  });

  byId('crop-left').addEventListener('click', () => change((size, framing) => withTurn(size, framing, false)));
  byId('crop-right').addEventListener('click', () => change((size, framing) => withTurn(size, framing, true)));
  byId('crop-reset').addEventListener('click', () => change(startFraming));
  paperTurn.addEventListener('click', () => change(withPaperTurned));
  for (const button of choices.querySelectorAll<HTMLElement>('[data-kind]')) {
    button.addEventListener('click', () => {
      const kind = button.dataset.kind as Kind;
      change((size, framing) => (kindOf(framing.preset) === kind ? framing : withPreset(size, framing, PRESETS[kind][0])));
    });
  }
  for (const button of choices.querySelectorAll<HTMLElement>('[data-preset]')) {
    button.addEventListener('click', () => change((size, framing) => withPreset(size, framing, button.dataset.preset as Preset)));
  }
  go.addEventListener('click', () => void crop());
  strips.addEventListener('change', () => {
    error = null;
    render();
  });
  retry.addEventListener('click', () => {
    current!.state = 'reading';
    current!.error = undefined;
    render();
    void openPhotos();
  });
  new ResizeObserver(layout).observe(stage);

  return { render, open };
}
