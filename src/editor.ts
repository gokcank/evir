import { cropAdvice } from './advice';
import { createBatch, isMade, type Job } from './batch';
import { initConvertPanel } from './convert-panel';
import { TYPE_LABELS } from './convert/types';
import {
  isPaper, kindOf, shapeOf, turnedSize, withPaperTurned, withPreset, withTurn, type Kind, type Preset, type Size,
} from './crop';
import { editedSize, isEdited } from './edit';
import { initDone } from './done';
import { errorCode, ERRORS } from './errors';
import { formatAngle, formatPercent, formatSize, wrongExtension } from './format';
import { translate, type Lang, type MessageKey } from './i18n';
import {
  isCorrected, isCropped, lostToAngle, startLook, toEdit, withAngle, withMirror, withoutCorrections, withoutCrop, type Look,
} from './look';
import { initMetaPanel, partsInside } from './meta-panel';
import { currentPage, JOBS, type Job as Tab, type Page } from './pages';
import { createPhotos, type Opened } from './photos';
import { choosePhotos } from './pick';
import { keepsPicture, losesMotion, savedAs } from './prepare';
import { formatPixels } from './report';
import { createSession } from './session';
import { drawLook, drawThumbnail, initStage } from './stage';
import { isConverting, isUsable, orderFor, type Purpose, type Wish } from './wish';
import { openWindow } from './windows';

/** Close to straight counts as straight, so the slider can be let go there. */
const SNAP = 0.35;
/** How far a finger moves along the slider before it counts, in CSS pixels. */
const SLACK = 4;
/** About as wide as browsers draw the slider's knob. */
const THUMB = 16;

type Ready = Opened & { size: Size };

const PURPOSES: Partial<Record<Purpose, MessageKey>> = {
  whatsapp: 'goalWhatsapp', email: 'goalEmail', form: 'goalForm', instagram: 'goalInstagram', website: 'goalWebsite', print: 'goalPrint',
};

const NAMES: Record<Tab, MessageKey> = { crop: 'cropTool', fix: 'fixTool', convert: 'convertTool', meta: 'metaTab' };

/** The one screen where chosen photos are worked on. The choices stay until other photos take their place. */
export function initEditor(
  getLang: () => Lang, openPage: (page: Page, instead?: boolean) => void, asked: Tab | null = null,
): { render: () => void; take: (files: readonly File[], original?: boolean) => void } {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const editor = byId('editor');
  const title = byId('edit-title');
  const strip = byId('edit-strip');
  const wait = byId('edit-wait');
  const undo = byId<HTMLButtonElement>('undo');
  const angle = byId<HTMLInputElement>('angle');
  const prepareButton = byId<HTMLButtonElement>('prepare');
  const finishNote = byId('finish-note');
  const replace = byId<HTMLDialogElement>('replace');
  const tabs = [...editor.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const kinds = [...editor.querySelectorAll<HTMLButtonElement>('[data-kind]')];
  const presets = [...editor.querySelectorAll<HTMLButtonElement>('[data-preset]')];

  const session = createSession();
  const batch = createBatch();
  const photos = createPhotos(() => {
    // Until the user picks one, a file that does not open gives way to the next.
    const { photos: here, current } = session.state();
    if (!picked && photos.get(current)?.state === 'failed') {
      const next = here.find(({ id }) => photos.get(id)?.state !== 'failed');
      if (next) show(next.id);
    }
    render();
  });
  const thumbs = new Map<number, { button: HTMLButtonElement; canvas: HTMLCanvasElement; drawn: string }>();

  let tab: Tab = asked ?? 'crop';
  /** The group of shapes on the screen, when it is not the one in use. */
  let kind: Kind | null = null;
  let picked = false;
  let page: Page | null = null;
  /** Dropped files that wait for the user's answer. */
  let waiting: readonly File[] = [];
  /** The user has already agreed to lose the changes. */
  let agreed = false;

  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(getLang(), key, values);
  const count = () => session.state().photos.length;
  const ready = (id: number): Ready | null => {
    const photo = photos.get(id);
    return photo?.size && photo.state !== 'failed' ? photo as Ready : null;
  };
  const isChanged = (id: number, look: Look | null) => {
    const photo = ready(id);
    return !!photo && !!look && isEdited(photo.size, toEdit(look));
  };
  const removesSomething = () => {
    const { remove } = session.wish();
    return partsInside(session.state().photos.map(({ id }) => photos.get(id)!)).some((part) => remove[part]);
  };
  const orderOf = (photo: Ready, look: Look | null) => orderFor(session.wish(), photo.size, look, count());
  const jobs = (): Job[] => session.state().photos.flatMap(({ id, look }) => {
    const photo = ready(id);
    if (!photo) return [];
    const { file, type, animated = false, size, metadata = null } = photo;
    return [{ id, file, source: { type: type!, animated, size: [...size], metadata }, look, order: orderOf(photo, look) }];
  });
  /** Changes that no new file has been made for. */
  const unprepared = () => batch.left(jobs()).length > 0;

  const stage = initStage(byId('edit-stage'), {
    onStart: () => session.hold(),
    onMove: (area) => change((_size, look) => ({ ...look, area })),
    onEnd: () => {
      session.settle();
      render();
    },
  });

  const done = initDone(t, getLang);
  let run: { stop: AbortController; made: number; total: number } | null = null;
  /** How the last attempt ended; it says nothing any more once something else is wanted. */
  let ending: { key: MessageKey; values?: Record<string, number>; failed: boolean; about: string } | null = null;
  const wanted = (list: readonly Job[]) => JSON.stringify(list.map(({ id, order }) => [id, order]));

  function change(next: (size: Size, look: Look) => Look): void {
    const photo = ready(session.state().current);
    if (!photo) return;
    const look = session.look() ?? startLook(photo.size);
    session.change(look, next(photo.size, look));
    render();
  }

  function want(wish: Wish): void {
    session.want(wish);
    render();
  }
  const settle = () => {
    if (!session.holding()) return;
    session.settle();
    render();
  };

  const convertPanel = initConvertPanel(t, getLang, {
    wish: session.wish, change: want, hold: session.hold, settle,
    crop(preset) {
      change((size, look) => withPreset(size, look, preset));
      openTab('crop');
      tabs[0]!.focus({ preventScroll: true });
    },
  });
  const metaPanel = initMetaPanel(t, getLang, { wish: session.wish, change: want });

  function show(id: number): void {
    session.select(id);
    kind = null;
    photos.want(id);
  }

  function open(files: readonly File[]): void {
    run?.stop.abort();
    photos.clear();
    batch.clear();
    done.close();
    session.open(photos.add(files));
    picked = agreed = false;
    begin();
  }

  function add(files: readonly File[], original: boolean): void {
    run?.stop.abort();
    session.add(photos.add(files, original));
    picked = false;
    begin();
  }

  function begin(): void {
    show(session.state().current);
    openPage('edit');
    render();
    scrollTo(0, 0);
    title.focus({ preventScroll: true });
  }

  /**
   * Chosen again to see its place, so the copy without it goes and what was done to it stays. The names differ, but
   * Android only writes zeros over the place, which leaves the file as long as it was.
   */
  function takesPlace(file: File): boolean {
    const match = session.state().photos.find(({ id }) => {
      const photo = photos.get(id)!;
      return photo.metadata?.locationHidden && photo.file.size === file.size;
    });
    if (match) photos.replace(match.id, file);
    return !!match;
  }

  /** Photos arrive from the system's picker or are dropped onto the page. */
  function take(files: readonly File[], original = false): void {
    if (files.length === 0) return;
    if (currentPage() === 'edit' && count() > 0) {
      const fresh = original ? files.filter((file) => !takesPlace(file)) : files;
      if (fresh.length) return add(fresh, original);
      photos.want(session.state().current);
      return render();
    }
    if (agreed || !unprepared()) return open(files);
    waiting = files;
    openWindow(replace);
  }

  /** From the first screen; asks before the changes to the open photos are lost, not after a new one was chosen. */
  function start(first: Tab | null): void {
    tab = first ?? asked ?? 'crop';
    agreed = false;
    if (!unprepared()) return choosePhotos();
    waiting = [];
    openWindow(replace);
  }

  /** The window's own step in the history has to be gone before another page is opened. */
  function closeReplace(then: () => void): void {
    window.addEventListener('popstate', then, { once: true });
    replace.close();
  }

  function renderStrip(): void {
    const { photos: here, current } = session.state();
    strip.hidden = here.length < 2;
    editor.classList.toggle('many', here.length > 1);
    const buttons = here.map(({ id, look }, i) => {
      let thumb = thumbs.get(id);
      if (!thumb) {
        const button = document.createElement('button');
        const canvas = document.createElement('canvas');
        button.type = 'button';
        canvas.className = 'thumb';
        canvas.width = canvas.height = 112;
        button.append(canvas);
        button.addEventListener('click', () => {
          picked = true;
          show(id);
          render();
        });
        thumb = { button, canvas, drawn: '' };
        thumbs.set(id, thumb);
      }
      const { button, canvas } = thumb;
      const photo = photos.get(id)!;
      const [small, size] = [photos.thumb(id), photo.size];
      const wanted = small ? JSON.stringify(look) : '';
      // While a finger moves, only the large picture follows.
      if (small && size && thumb.drawn !== wanted && !session.holding()) {
        const picture = document.createElement('canvas');
        drawLook(picture, small, size, look ?? startLook(size), { whole: false, longest: 224 });
        drawThumbnail(canvas, picture);
        thumb.drawn = wanted;
      }
      const changed = isChanged(id, look);
      const note = photo.state === 'failed' ? t('cropNotOpened') : changed ? t('edited') : '';
      button.setAttribute('aria-label', `${i + 1}. ${photo.file.name}${note && `, ${note}`}`);
      button.setAttribute('aria-pressed', String(id === current));
      button.dataset.state = photo.state;
      button.toggleAttribute('data-done', changed);
      return button;
    });
    const same = strip.children.length === buttons.length && buttons.every((button, i) => strip.children[i]!.firstChild === button);
    if (!same) {
      strip.replaceChildren(...buttons.map((button) => {
        const place = document.createElement('li');
        place.append(button);
        return place;
      }));
    }
    for (const id of [...thumbs.keys()]) if (!photos.get(id)) thumbs.delete(id);
    const chosen = thumbs.get(current)?.button;
    if (chosen && strip.dataset.current !== String(current)) {
      strip.dataset.current = String(current);
      strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.clientWidth) / 2;
    }
  }

  function renderCrop(size: Size, look: Look): void {
    const { preset } = look;
    const pixels = editedSize(size, toEdit(look));
    byId('edit-size').textContent = t('cropPixels', { size: formatPixels(pixels) });
    const { text, warn } = cropAdvice(t, preset, pixels);
    byId('edit-advice').textContent = text;
    byId('edit-advice').classList.toggle('warn', warn);
    const group = kind ?? kindOf(preset);
    for (const button of kinds) button.setAttribute('aria-pressed', String(button.dataset.kind === group));
    for (const list of editor.querySelectorAll<HTMLElement>('[data-presets]')) list.hidden = list.dataset.presets !== group;
    const turned = turnedSize(size, look.turns);
    for (const button of presets) {
      const own = button.dataset.preset as Preset;
      button.setAttribute('aria-pressed', String(own === preset));
      // A paper that is not in use lies the way the photo does.
      const shape = shapeOf(own, turned, isPaper(preset) ? look.upright : turned[1] > turned[0]) ?? 1.2;
      const drawing = button.querySelector('em')!;
      // Very long photos would leave nothing but a line.
      drawing.style.width = `${Math.max(20, Math.min(100, shape * 100))}%`;
      drawing.style.height = `${Math.max(20, Math.min(100, 100 / shape))}%`;
    }
    byId('edit-paper').hidden = !isPaper(preset) || group !== 'print';
    byId('edit-paper').textContent = t(look.upright ? 'paperSideways' : 'paperUpright');
    byId('reset-crop').hidden = preset === 'free' && !isCropped(size, look);
  }

  function renderFix(size: Size, look: Look): void {
    const text = formatAngle(look.angle, getLang());
    if (Number(angle.value) !== look.angle) angle.value = String(look.angle);
    angle.setAttribute('aria-valuetext', text);
    byId('degrees').textContent = text;
    byId('mirror').setAttribute('aria-pressed', String(look.flip));
    byId('tilt-note').textContent = look.angle
      ? t('tiltCost', { part: formatPercent(-Math.max(0.01, lostToAngle(size, look)), getLang()) }) : t('tiltHint');
    byId('reset-fix').hidden = !isCorrected(look);
  }

  /** The bar at the bottom: what is going to happen, or how far it is. */
  function renderFinish(): void {
    const here = session.state().photos;
    const list = jobs();
    const wish = session.wish();
    const left = batch.left(list).length;
    const reading = here.some(({ id }) => photos.get(id)!.state === 'reading');
    const amount = (n: number) => (here.length > 1 ? ` (${n})` : '');
    const purpose = PURPOSES[wish.purpose];
    const cropped = list.filter(({ source, look }) => look && isCropped(source.size, look)).length;
    const corrected = list.filter(({ look }) => look && isCorrected(look)).length;
    const parts = [
      cropped > 0 && t('planCrop') + amount(cropped), corrected > 0 && t('planFix') + amount(corrected),
      purpose ? t(purpose) : wish.purpose === 'format' && TYPE_LABELS[wish.format], removesSomething() && t('planRemove'),
    ].filter(Boolean);
    const ended = ending?.about === wanted(list) ? ending : null;
    const nothing = batch.results(list).every(({ outcome }) => outcome.state === 'same') && left === 0;

    const note = (): string => {
      if (run) return run.stop.signal.aborted ? t('stopping') : run.total > 1 ? t('preparingMany', { done: run.made, n: run.total }) : t('preparing');
      if (reading) return t('finishReading');
      if (!isUsable(wish)) return t('finishKb');
      if (ended) return t(ended.key, ended.values);
      if (nothing) return t('finishStart');
      if (left === 0) return t('finishReady');
      if (here.length > 1) return t('finishCount', { n: left });
      const { source, order } = list[0]!;
      return keepsPicture(source, order) ? t('finishSame') : t('finishType', { type: TYPE_LABELS[savedAs(source, order)] });
    };
    byId('finish').hidden = list.length === 0;
    byId('finish-plan').textContent = parts.join(' · ') || t('finishNone');
    const said = note();
    if (finishNote.textContent !== said) finishNote.textContent = said;
    finishNote.classList.toggle('error', !run && !!ended?.failed);
    const bar = byId<HTMLProgressElement>('finish-progress');
    bar.hidden = !run;
    if (run && run.total > 1) [bar.max, bar.value] = [run.total, run.made];
    else bar.removeAttribute('value');
    prepareButton.textContent = run ? t('stopNow') : left === 0 && !nothing ? t('showDone') : ended && !ended.failed ? t('goOn') : t('prepare');
    prepareButton.classList.toggle('stop', !!run);
    prepareButton.disabled = run ? run.stop.signal.aborted : reading || nothing || !isUsable(wish);
    for (const id of ['edit-bar', 'edit-photo', 'edit-jobs']) byId(id).inert = !!run;
  }

  /** Nothing can be changed meanwhile, so all photos are made from the same choices. */
  async function makeAll(): Promise<void> {
    settle();
    const list = jobs();
    const mine = { stop: new AbortController(), made: 0, total: batch.left(list).length };
    run = mine;
    ending = null;
    render();
    await photos.idle();
    await batch.run(list, mine.stop.signal, () => {
      mine.made++;
      render();
    });
    run = null;
    const about = wanted(list);
    if (mine.stop.signal.aborted) {
      ending = mine.total > 1 ? { key: 'stoppedMany', values: { done: mine.made, n: mine.total }, failed: false, about } : { key: 'stopped', failed: false, about };
      return render();
    }
    const all = batch.results(list);
    if (!all.some(isMade)) {
      const failure = all.map(({ outcome }) => outcome).find((outcome) => outcome.state === 'failed')!;
      ending = { key: ERRORS[errorCode(failure.error)], failed: true, about };
      return render();
    }
    const copies = new Map(all.map(({ id }) => {
      const copy = document.createElement('canvas');
      const { canvas } = thumbs.get(id)!;
      [copy.width, copy.height] = [canvas.width, canvas.height];
      copy.getContext('2d')!.drawImage(canvas, 0, 0);
      copy.className = 'thumb';
      return [id, copy];
    }));
    render();
    done.show({ all, purpose: session.wish().purpose, thumbs: copies, unopened: count() - all.length });
    openPage('done');
  }

  function render(): void {
    const some = count() > 0;
    const arrived = page !== currentPage();
    page = currentPage();
    byId('photo-start').hidden = page === 'edit' && some;
    editor.hidden = !some;
    if (page === 'home') asked = null;
    byId('photo-lead').textContent = asked ? t('photoLeadTo', { job: t(NAMES[asked]) }) : t('photoLead');
    const resume = byId('resume');
    resume.hidden = !some;
    resume.textContent = t(count() > 1 ? 'resumeMany' : 'resumeOne');
    undo.disabled = !session.canUndo();
    if (arrived) agreed = false;
    // The finished photos are gone after the page was loaded again.
    if (page === 'done' && !done.has()) return openPage(some ? 'edit' : 'photo', true);
    if (page === 'done') done.render();
    if (page !== 'edit') run?.stop.abort();
    if (!some || page !== 'edit') return;
    if (arrived) title.focus({ preventScroll: true });

    const { current } = session.state();
    const { file, state, type, size, error, animated } = photos.get(current)!;
    const photo = ready(current);
    const picture = photos.view(current);
    const look = photo && (session.look() ?? startLook(photo.size));
    title.textContent = file.name;
    byId('edit-about').textContent = [type && TYPE_LABELS[type], size && formatPixels([size[0], size[1]]), formatSize(file.size, getLang())].filter(Boolean).join(' · ');
    const extension = photo && type && wrongExtension(file.name, type);
    const notes = [
      extension && t('noteRenamed', { ext: extension, type: TYPE_LABELS[type] }),
      photo && animated && losesMotion({ type: type!, animated, size: [...photo.size], metadata: photo.metadata! }, orderOf(photo, look)) && t('noteAnimated'),
    ].filter(Boolean);
    byId('edit-note').hidden = notes.length === 0;
    byId('edit-note').textContent = notes.join(' ');
    byId('take-out').hidden = count() < 2 && state !== 'failed';
    renderStrip();
    stage.show(photo && picture && look && { picture, size: photo.size, look, cropping: tab === 'crop', grid: tab === 'fix' });
    wait.hidden = !!photo;
    wait.classList.toggle('failed', state === 'failed');
    wait.textContent = state === 'failed' ? t(ERRORS[error!]) + (error === 'unknown' ? ` ${t('supported')}` : '') : t('reading');
    byId('edit-retry').hidden = error !== 'engine';
    byId('edit-jobs').hidden = byId('edit-tabs').inert = state === 'failed';
    for (const button of tabs) {
      const own = button.dataset.tab as Tab;
      button.setAttribute('aria-selected', String(own === tab));
      button.tabIndex = own === tab ? 0 : -1;
      const used = own === 'convert' ? isConverting(session.wish()) : own === 'meta' ? removesSomething()
        : !!photo && !!look && (own === 'crop' ? isCropped(photo.size, look) : isCorrected(look));
      button.toggleAttribute('data-used', used);
      byId(`panel-${own}`).hidden = own !== tab;
    }
    for (const note of editor.querySelectorAll<HTMLElement>('.scope')) note.hidden = count() < 2;
    for (const note of editor.querySelectorAll('.for-all span')) note.textContent = t('allPhotos', { n: count() });
    for (const panel of editor.querySelectorAll<HTMLElement>('.panel')) panel.inert = !photo;
    renderFinish();
    if (!photo || !look) return;
    renderCrop(photo.size, look);
    renderFix(photo.size, look);
    const all = session.state().photos;
    const opened = all.map(({ id }) => photos.get(id)!);
    convertPanel.render(
      all.flatMap(({ id, look: own }) => {
        const one = ready(id);
        return one ? [{ size: one.size, look: own ?? startLook(one.size) }] : [];
      }),
      { size: photo.size, look }, count(), !session.wish().remove.location && opened.some(({ metadata }) => metadata?.location),
    );
    metaPanel.render(opened, photo);
  }

  function openTab(next: Tab): void {
    if (next !== tab) scrollTo(0, 0); // The photo is at the top, and so is the beginning of the choices.
    tab = next;
    kind = null;
    render();
  }

  for (const button of document.querySelectorAll<HTMLElement>('[data-first]')) {
    button.addEventListener('click', () => start((button.dataset.first || null) as Tab | null));
  }
  prepareButton.addEventListener('click', () => {
    if (!run) return void makeAll();
    run.stop.abort();
    render();
  });
  byId('edit-add').addEventListener('click', choosePhotos);
  byId('take-out').addEventListener('click', () => {
    session.remove(session.state().current);
    if (count() === 0) return render();
    show(session.state().current);
    render();
    title.focus({ preventScroll: true });
  });
  byId('edit-retry').addEventListener('click', () => {
    photos.retry(session.state().current);
    render();
  });

  function takeBack(): void {
    session.settle();
    session.undo();
    show(session.state().current);
    render();
  }
  undo.addEventListener('click', takeBack);
  document.addEventListener('keydown', (event) => {
    if (currentPage() !== 'edit' || !session.canUndo() || document.querySelector('dialog[open]')) return;
    if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    event.preventDefault();
    takeBack();
  });

  for (const button of tabs) button.addEventListener('click', () => openTab(button.dataset.tab as Tab));
  byId('edit-tabs').addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    openTab(JOBS[(JOBS.indexOf(tab) + step + JOBS.length) % JOBS.length]!);
    tabs.find((button) => button.dataset.tab === tab)!.focus();
  });

  for (const button of kinds) {
    button.addEventListener('click', () => {
      kind = button.dataset.kind as Kind;
      render();
    });
  }
  for (const button of presets) {
    button.addEventListener('click', () => {
      kind = null;
      change((size, look) => withPreset(size, look, button.dataset.preset as Preset));
    });
  }
  byId('edit-paper').addEventListener('click', () => change(withPaperTurned));
  byId('reset-crop').addEventListener('click', () => {
    kind = null;
    change(withoutCrop);
  });

  byId('edit-left').addEventListener('click', () => change((size, look) => withTurn(size, look, false)));
  byId('edit-right').addEventListener('click', () => change((size, look) => withTurn(size, look, true)));
  byId('mirror').addEventListener('click', () => change(withMirror));
  byId('reset-fix').addEventListener('click', () => change(withoutCorrections));
  for (const button of editor.querySelectorAll<HTMLElement>('[data-step]')) {
    button.addEventListener('click', () => change((_size, look) => withAngle(look, look.angle + Number(button.dataset.step))));
  }
  const lean = (value: number) => change((_size, look) => withAngle(look, Math.abs(value) < SNAP ? 0 : value));
  angle.addEventListener('input', () => {
    session.hold();
    lean(Number(angle.value));
  });
  for (const name of ['change', 'blur'] as const) angle.addEventListener(name, settle);

  // Left to themselves, sliders jump to a finger that only scrolls the page, and Firefox does not even let it scroll.
  const rail = byId('rail');
  let touch: { id: number; x: number; y: number; moved: boolean } | null = null;
  const follow = (x: number) => {
    const { left, width } = rail.getBoundingClientRect();
    const [least, most] = [Number(angle.min), Number(angle.max)];
    lean(least + (most - least) * Math.max(0, Math.min(1, (x - left - THUMB / 2) / (width - THUMB))));
  };
  rail.addEventListener('pointerdown', (event) => {
    if (touch || event.button !== 0) return;
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    rail.setPointerCapture(event.pointerId);
    angle.focus({ preventScroll: true });
    event.preventDefault(); // Keeps the focus there.
  });
  rail.addEventListener('pointermove', (event) => {
    if (event.pointerId !== touch?.id) return;
    if (!touch.moved) {
      const [across, down] = [Math.abs(event.clientX - touch.x), Math.abs(event.clientY - touch.y)];
      if (Math.max(across, down) < SLACK) return;
      // Up or down is meant for the page, even when all of it is in sight and nothing scrolls.
      if (down > across) {
        touch = null;
        return;
      }
    }
    touch.moved = true;
    session.hold();
    follow(event.clientX);
  });
  rail.addEventListener('pointerup', (event) => {
    if (event.pointerId !== touch?.id) return;
    if (!touch.moved) follow(event.clientX);
    touch = null;
    settle();
  });
  rail.addEventListener('pointercancel', (event) => {
    if (event.pointerId !== touch?.id) return;
    touch = null;
    session.drop(); // The finger scrolls the page.
    render();
  });

  byId('replace-go').addEventListener('click', () => {
    if (waiting.length) return closeReplace(() => open(waiting));
    agreed = true;
    replace.close();
    choosePhotos(); // At once, because browsers only open the picker right after a tap.
  });
  byId('replace-stay').addEventListener('click', () => closeReplace(() => openPage('edit')));
  byId('close-replace').addEventListener('click', () => replace.close());
  replace.addEventListener('click', (event) => {
    if (event.target === replace) replace.close();
  });

  return { render, take };
}
