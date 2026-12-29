import { cropAdvice } from './advice';
import { createBatch, isMade, type Job } from './batch';
import { initConvertPanel } from './convert-panel';
import { sizeWithin } from './convert/fit';
import { TYPE_LABELS } from './convert/types';
import {
  isPaper, isPrint, kindOf, shapeOf, turnedSize, withPaperTurned, withPreset, withTurn, type Kind, type Preset, type Size,
} from './crop';
import { boxOnPhoto, type Cover, type CoverKind } from './cover';
import { initCovers } from './covers-view';
import { editedSize, isEdited } from './edit';
import { initDone } from './done';
import { errorCode, ERRORS } from './errors';
import { formatAngle, formatPercent, formatSigned, formatSize, wrongExtension } from './format';
import { translate, type Lang, type MessageKey } from './i18n';
import { isLit, NO_LIGHT, sameLight, type LightPart } from './light';
import {
  hasCrop, isCorrected, isCropped, lostToAngle, sameCrop, startLook, toEdit, withAngle, withCropOf, withLight, withMirror, withoutCorrections,
  withoutCrop,
  type Look,
} from './look';
import { initMetaPanel, partsInside } from './meta-panel';
import { currentPage, JOBS, type Job as Tab, type Page } from './pages';
import { createPhotos, type Opened } from './photos';
import { asksForCamera, choosePhotos } from './pick';
import { keepsPicture, losesMotion, savedAs } from './prepare';
import { formatCm, isDocument, isOwnSize, MAX_CM, MIN_CM, mostPixels, ownSize, parseCm, printSize, type OwnSize } from './print';
import { formatPixels } from './report';
import { followScreen } from './scroll';
import { createSession } from './session';
import { isChromeAndroid } from './share';
import { initSlider } from './slider';
import { drawLook, drawThumbnail, initStage } from './stage';
import { isConverting, isUsable, orderFor, type Purpose, type Wish } from './wish';
import { openWindow } from './windows';

/** Close to straight counts as straight, so the slider can be let go there. */
const SNAP = 0.35;
/** The same for light and colour. */
const LIGHT_SNAP = 4;

/** The two halves of the tab for corrections. */
type Fix = 'shape' | 'light';

type Ready = Opened & { size: Size };

const PURPOSES: Partial<Record<Purpose, MessageKey>> = {
  whatsapp: 'goalWhatsapp', email: 'goalEmail', form: 'goalForm', instagram: 'goalInstagram', website: 'goalWebsite', print: 'goalPrint',
};

const NAMES: Record<Tab, MessageKey> = { crop: 'cropTool', fix: 'fixTool', hide: 'hideTool', convert: 'convertTool', meta: 'metaTab' };

/** Android's gallery can give a photo that Chrome then refuses to read (crbug.com/586133901); its file list does not. */
const byGallery = ({ error, original }: Opened) => error === 'unreadable' && !original && isChromeAndroid();

/** The one screen where chosen photos are worked on. The choices stay until other photos take their place. */
export function initEditor(
  getLang: () => Lang, openPage: (page: Page, instead?: boolean) => void, onGalleryFailed: () => void, asked: Tab | null = null,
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
  const cropAll = byId<HTMLButtonElement>('crop-all');
  const replace = byId<HTMLDialogElement>('replace');
  const tabs = [...editor.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const kinds = [...editor.querySelectorAll<HTMLButtonElement>('[data-kind]')];
  const presets = [...editor.querySelectorAll<HTMLButtonElement>('[data-preset]')];

  const ownGo = byId<HTMLButtonElement>('own-size-go');
  const ownSides = [byId<HTMLInputElement>('own-width'), byId<HTMLInputElement>('own-height')] as const;

  const fixes = [...editor.querySelectorAll<HTMLButtonElement>('[data-fix]')];
  const lightAll = byId<HTMLButtonElement>('light-all');
  const lights = [...editor.querySelectorAll<HTMLElement>('[data-light]')].map((rail) => (
    { rail, part: rail.dataset.light as LightPart, slider: rail.querySelector('input')!, output: rail.nextElementSibling! }));

  const coverKinds = [...editor.querySelectorAll<HTMLButtonElement>('[data-cover-kind]')];
  const coverRemove = byId<HTMLButtonElement>('cover-remove');

  const session = createSession();
  const batch = createBatch();
  const photos = createPhotos(() => {
    // Until the user picks one, a file that does not open gives way to the next.
    const { photos: here, current } = session.state();
    if (!picked && photos.get(current)?.state === 'failed') {
      const next = here.find(({ id }) => photos.get(id)?.state !== 'failed');
      if (next) show(next.id);
    }
    const lost = here.filter(({ id }) => byGallery(photos.get(id)!) && !told.has(id));
    for (const { id } of lost) told.add(id);
    if (lost.length) onGalleryFailed();
    render();
  });
  /** Photos the gallery failed to give, once each. */
  const told = new Set<number>();
  const thumbs = new Map<number, { button: HTMLButtonElement; canvas: HTMLCanvasElement; drawn: string }>();

  let tab: Tab = asked ?? 'crop';
  /** The group of shapes on the screen, when it is not the one in use. */
  let kind: Kind | null = null;
  /** The size that was typed last, a common one for small portraits at first. */
  let ownPrint: OwnSize = 'cm:4.5x6';
  let typing = false;
  let fix: Fix = 'shape';
  /** The covered part that was touched last. */
  let chosen: number | null = null;
  let coverKind: CoverKind = 'black';
  let picked = false;
  let page: Page | null = null;
  /** Dropped files that wait for the user's answer. */
  let waiting: readonly File[] = [];
  let waitingOriginal = false;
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
    return !!photo && !!look && (isPrint(look.preset) || isEdited(photo.size, toEdit(look)));
  };
  /** A size on paper is written in the file even when the photo has that shape already. */
  const isCut = (size: Size, look: Look) => isPrint(look.preset) || isCropped(size, look);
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

  const setCovers = (covers: readonly Cover[], next: number | null) => {
    chosen = next;
    change((_size, look) => ({ ...look, covers }));
  };
  const covers = initCovers(byId('edit-stage').querySelector('.covers')!, {
    onStart: () => session.hold(),
    onChange: setCovers,
    onEnd: () => {
      session.settle();
      render();
    },
    onDrop() {
      session.drop();
      chosen = null;
      render();
    },
    onChoose(next) {
      chosen = next;
      render();
    },
    onRemove: removeCover,
    label: (n) => t('coverArea', { n }),
  });
  function removeCover(): void {
    const look = session.look();
    if (!look || chosen === null) return;
    setCovers(look.covers.filter((_cover, i) => i !== chosen), null);
    byId('cover-add').focus({ preventScroll: true }); // What had the focus is gone.
  }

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
    kind = chosen = null;
    photos.want(id);
  }

  function open(files: readonly File[], original: boolean): void {
    run?.stop.abort();
    photos.clear();
    batch.clear();
    done.close();
    session.open(photos.add(files, original));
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
   * Chosen again to see its place or because it could not be read, so the first copy goes and what was done to it stays.
   * The names differ, but Android only writes zeros over the place, which leaves the file as long as it was.
   */
  function takesPlace(file: File): boolean {
    const match = session.state().photos.find(({ id }) => {
      const photo = photos.get(id)!;
      return (photo.metadata?.locationHidden || photo.error === 'unreadable') && photo.file.size === file.size;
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
    if (agreed || !unprepared()) return open(files, original);
    [waiting, waitingOriginal] = [files, original];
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
    const pixels = sizeWithin(...editedSize(size, toEdit(look)), { maxSide: mostPixels(preset) });
    byId('edit-size').textContent = t('cropPixels', { size: formatPixels(pixels) });
    const { text, warn } = cropAdvice(t, getLang(), preset, pixels);
    byId('edit-advice').textContent = text;
    byId('edit-advice').classList.toggle('warn', warn);
    const group = kind ?? kindOf(preset);
    for (const button of kinds) button.setAttribute('aria-pressed', String(button.dataset.kind === group));
    for (const each of editor.querySelectorAll<HTMLElement>('[data-presets]')) each.hidden = each.dataset.presets !== group;
    const turned = turnedSize(size, look.turns);
    if (isOwnSize(preset)) ownPrint = preset;
    for (const button of [...presets, ownGo]) {
      const own = button === ownGo ? ownPrint : button.dataset.preset as Preset;
      button.setAttribute('aria-pressed', String(own === preset));
      // A paper that is not in use lies the way the photo does.
      const shape = shapeOf(own, turned, isPaper(preset) ? look.upright : turned[1] > turned[0]) ?? 1.2;
      const drawing = button.querySelector('em')!;
      // Very long photos would leave nothing but a line.
      drawing.style.width = `${Math.max(20, Math.min(100, shape * 100))}%`;
      drawing.style.height = `${Math.max(20, Math.min(100, 100 / shape))}%`;
    }
    const sized = group === 'print' || group === 'document';
    const list = editor.querySelector(`[data-presets="${group}"]`)!;
    if (sized && ownGo.parentElement !== list) list.append(ownGo); // The last one in both groups.
    byId('own-size-box').hidden = !sized || !isOwnSize(preset);
    showOwnSize();
    byId('face-hint').hidden = !isDocument(preset) || group !== 'document';
    byId('face-hint').textContent = t('faceHint');
    byId('edit-paper').hidden = !isPaper(preset) || group !== 'print';
    byId('edit-paper').textContent = t(look.upright ? 'paperSideways' : 'paperUpright');
    byId('reset-crop').hidden = !hasCrop(size, look);

    const rest = cropForOthers(size, look);
    const [some, reading] = [hasCrop(size, look) && rest.length > 0, isReading()];
    say('crop-scope', some && !reading && rest.every(({ now, next }) => sameCrop(now, next)) ? 'sameForAll' : 'onlyThis');
    cropAll.hidden = !some || (!reading && rest.every(({ now, next }) => sameCrop(now, next, true)));
    cropAll.disabled = reading; // How large the photo is decides what is cut off.
  }

  const typedSides = () => ownSides.map(({ value }) => parseCm(value));

  /** What is being typed stays as it is; otherwise the boxes show the size that is in use. */
  function showOwnSize(): void {
    const sides = printSize(ownPrint);
    if (!typing) ownSides.forEach((side, i) => { if (parseCm(side.value) !== sides[i]) side.value = formatCm(sides[i]!, getLang()); });
    const wrong = typedSides().map((side) => side === null);
    ownSides.forEach((side, i) => side.setAttribute('aria-invalid', String(wrong[i])));
    const error = wrong.some(Boolean) ? t('kbError', { min: MIN_CM, max: MAX_CM }) : '';
    if (byId('own-size-error').textContent !== error) byId('own-size-error').textContent = error;
    byId('own-size-error').hidden = !error;
  }

  /** The photos that are not on the screen, as far as they are open. */
  const others = () => session.state().photos.flatMap(({ id, look }) => {
    const photo = id === session.state().current ? null : ready(id);
    return photo ? [{ id, size: photo.size, now: look ?? startLook(photo.size) }] : [];
  });
  /** With how they would be when cut like this one. */
  const cropForOthers = (size: Size, look: Look) => others().map((other) => ({ ...other, next: withCropOf(other.size, other.now, size, look) }));
  const isReading = () => session.state().photos.some(({ id }) => photos.get(id)!.state === 'reading');
  const say = (id: string, key: MessageKey) => {
    if (byId(id).textContent !== t(key)) byId(id).textContent = t(key); // Said again otherwise.
  };

  function renderFix(size: Size, look: Look): void {
    const text = formatAngle(look.angle, getLang());
    if (Number(angle.value) !== look.angle) angle.value = String(look.angle);
    angle.setAttribute('aria-valuetext', text);
    byId('degrees').textContent = text;
    byId('mirror').setAttribute('aria-pressed', String(look.flip));
    byId('tilt-note').textContent = look.angle
      ? t('tiltCost', { part: formatPercent(-Math.max(0.01, lostToAngle(size, look)), getLang()) }) : t('tiltHint');
    for (const { part, slider, output } of lights) {
      const value = look.light[part];
      if (Number(slider.value) !== value) slider.value = String(value);
      output.textContent = formatSigned(value, getLang());
      slider.setAttribute('aria-valuetext', output.textContent);
    }

    const lit = isLit(look.light);
    for (const button of fixes) {
      const own = button.dataset.fix as Fix;
      button.setAttribute('aria-pressed', String(own === fix));
      button.toggleAttribute('data-used', own === 'light' ? lit : isCorrected(look));
      byId(`fix-${own}`).hidden = own !== fix;
    }
    byId('light-hint').hidden = fix !== 'light';
    byId('reset-fix').hidden = fix === 'light' ? !lit : !isCorrected(look);
    const [rest, reading] = [others(), isReading()];
    const [some, same] = [lit && fix === 'light' && rest.length > 0, !reading && rest.every(({ now }) => sameLight(now.light, look.light))];
    say('fix-scope', some && same ? 'sameLightForAll' : 'onlyThis');
    lightAll.hidden = !some || same;
    lightAll.disabled = reading;
  }

  function renderHide(size: Size, look: Look): void {
    if (chosen !== null && chosen >= look.covers.length) chosen = null; // It was undone.
    covers.show(tab === 'hide' ? { size, edit: toEdit(look), chosen, kind: coverKind } : null);
    const own = chosen === null ? coverKind : look.covers[chosen]!.kind;
    for (const button of coverKinds) button.setAttribute('aria-pressed', String(button.dataset.coverKind === own));
    coverRemove.disabled = chosen === null;
    byId('reset-hide').hidden = look.covers.length === 0;
    say('cover-note', own === 'blur' ? 'coverBlurry' : 'coverGone');
    byId('cover-note').classList.toggle('warn', own === 'blur');
  }

  /** The bar at the bottom: what is going to happen, or how far it is. */
  function renderFinish(): void {
    const here = session.state().photos;
    const list = jobs();
    const wish = session.wish();
    const left = batch.left(list).length;
    const reading = isReading();
    const amount = (n: number) => (here.length > 1 ? ` (${n})` : '');
    const purpose = PURPOSES[wish.purpose];
    const cropped = list.filter(({ source, look }) => look && isCut(source.size, look)).length;
    const corrected = list.filter(({ look }) => look && (isCorrected(look) || isLit(look.light))).length;
    const hidden = list.filter(({ look }) => look?.covers.length).length;
    const parts = [
      cropped > 0 && t('planCrop') + amount(cropped), corrected > 0 && t('planFix') + amount(corrected), hidden > 0 && t('planHide') + amount(hidden),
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
    stage.show(photo && picture && look && { picture, size: photo.size, look, cropping: tab === 'crop', hiding: tab === 'hide', grid: tab === 'fix' && fix === 'shape' });
    wait.hidden = !!photo;
    wait.classList.toggle('failed', state === 'failed');
    const again = byGallery(photos.get(current)!);
    wait.textContent = again ? t('errGallery') : state === 'failed' ? t(ERRORS[error!]) + (error === 'unknown' ? ` ${t('supported')}` : '') : t('reading');
    byId('edit-files').hidden = !again;
    byId('edit-camera').hidden = !again || !asksForCamera();
    byId('edit-retry').hidden = error !== 'engine';
    byId('edit-jobs').hidden = byId('edit-tabs').inert = state === 'failed';
    for (const button of tabs) {
      const own = button.dataset.tab as Tab;
      button.setAttribute('aria-selected', String(own === tab));
      button.tabIndex = own === tab ? 0 : -1;
      const used = own === 'convert' ? isConverting(session.wish()) : own === 'meta' ? removesSomething()
        : !!photo && !!look && (own === 'crop' ? isCut(photo.size, look) : own === 'hide' ? look.covers.length > 0 : isCorrected(look) || isLit(look.light));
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
    renderHide(photo.size, look);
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
    kind = chosen = null;
    render();
    if (tab === 'hide' || (tab === 'fix' && fix === 'light')) bringUp();
  }

  /** Scrolls the choices up as far as they need to be in sight, but never the photo out of it. */
  function bringUp(): void {
    const hidden = byId('edit-jobs').getBoundingClientRect().bottom - byId('finish').getBoundingClientRect().top;
    const room = byId('edit-stage').getBoundingClientRect().top - byId('edit-bar').offsetHeight; // The bar stays at the top.
    if (hidden <= 0 || room <= 0) return;
    scrollBy(0, Math.min(hidden, room));
    followScreen();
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
    typing = false;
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
  ownGo.addEventListener('click', () => {
    kind ??= kindOf(session.look()?.preset ?? 'free'); // The button is in two groups, and the user stays in the one they are in.
    change((size, look) => (look.preset === ownPrint ? look : withPreset(size, look, ownPrint)));
    byId('own-size-box').scrollIntoView({ block: 'nearest' });
    followScreen();
  });
  for (const side of ownSides) {
    side.addEventListener('input', () => {
      session.hold();
      typing = true;
      const [width, height] = typedSides();
      const next = width && height ? ownSize(width, height) : null;
      if (!next || next === session.look()?.preset) return render();
      change((size, look) => withPreset(size, look, next));
    });
    // What cannot be used gives way to the size that is in use.
    side.addEventListener('blur', () => {
      typing = false;
      session.settle();
      render();
    });
    side.addEventListener('click', () => side.select()); // The new number should replace the old one.
    side.addEventListener('keydown', ({ key }) => {
      if (key === 'Enter') side.blur(); // Puts the keyboard away.
    });
  }
  byId('edit-paper').addEventListener('click', () => change(withPaperTurned));
  byId('reset-crop').addEventListener('click', () => {
    kind = null;
    change(withoutCrop);
  });

  cropAll.addEventListener('click', () => {
    const photo = ready(session.state().current);
    const look = session.look();
    if (!photo || !look) return;
    session.changeAll(new Map(cropForOthers(photo.size, look).map(({ id, next }) => [id, next])));
    render();
    title.focus({ preventScroll: true }); // The button is gone.
  });

  byId('edit-left').addEventListener('click', () => change((size, look) => withTurn(size, look, false)));
  byId('edit-right').addEventListener('click', () => change((size, look) => withTurn(size, look, true)));
  byId('mirror').addEventListener('click', () => change(withMirror));
  byId('reset-fix').addEventListener('click', () => change((size, look) => (fix === 'light' ? { ...look, light: NO_LIGHT } : withoutCorrections(size, look))));
  for (const button of editor.querySelectorAll<HTMLElement>('[data-step]')) {
    button.addEventListener('click', () => change((_size, look) => withAngle(look, look.angle + Number(button.dataset.step))));
  }
  const moves = {
    hold: session.hold, settle,
    drop() {
      session.drop();
      render();
    },
  };
  initSlider(byId('rail'), SNAP, { ...moves, change: (value) => change((_size, look) => withAngle(look, value)) });
  for (const { rail, part } of lights) initSlider(rail, LIGHT_SNAP, { ...moves, change: (value) => change((_size, look) => withLight(look, part, value)) });
  for (const button of fixes) {
    button.addEventListener('click', () => {
      fix = button.dataset.fix as Fix;
      render();
      if (fix === 'light') bringUp();
    });
  }
  lightAll.addEventListener('click', () => {
    const look = session.look();
    if (!look) return;
    session.changeAll(new Map(others().map(({ id, now }) => [id, { ...now, light: look.light }])));
    render();
    title.focus({ preventScroll: true }); // The button is gone.
  });

  for (const button of coverKinds) {
    button.addEventListener('click', () => {
      coverKind = button.dataset.coverKind as CoverKind;
      const look = session.look();
      if (look && chosen !== null) return setCovers(look.covers.map((cover, i) => (i === chosen ? { ...cover, kind: coverKind } : cover)), chosen);
      render();
    });
  }
  byId('cover-add').addEventListener('click', () => {
    change((size, look) => {
      const [w, h] = editedSize(size, toEdit(look));
      const box = boxOnPhoto(size, toEdit(look), { x: w / 2, y: h / 2, w: w * 0.3, h: h * 0.15, angle: 0 });
      chosen = look.covers.length;
      return { ...look, covers: [...look.covers, { ...box, kind: coverKind }] };
    });
    editor.querySelector<HTMLElement>('.cover.chosen')?.focus({ preventScroll: true });
  });
  coverRemove.addEventListener('click', removeCover);
  byId('hide-zoom').hidden = navigator.maxTouchPoints < 2;
  byId('reset-hide').addEventListener('click', () => setCovers([], null));

  byId('replace-go').addEventListener('click', () => {
    if (waiting.length) return closeReplace(() => open(waiting, waitingOriginal));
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
