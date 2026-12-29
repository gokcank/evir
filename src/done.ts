import { isMade, type Ended, type Made } from './batch';
import { initCompare } from './compare';
import { decode } from './convert/convert';
import { READ_AS, TYPE_LABELS } from './convert/types';
import { errorCode, ERRORS } from './errors';
import { formatSize, outputName, uniqueNames } from './format';
import type { Lang, MessageKey } from './i18n';
import { renderIcons } from './icons';
import { formatPixels, listWork } from './report';
import { changeBadge, changeRow, saveBlob } from './report-view';
import { initSaveAll } from './save-all';
import { canShareOne, shareOne } from './share';
import { drawEdit } from './stage';
import { stored } from './stored';
import type { Purpose } from './wish';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const TITLES: Partial<Record<Purpose, MessageKey>> = {
  whatsapp: 'readyWhatsapp', email: 'readyEmail', form: 'readyForm', instagram: 'readyInstagram', website: 'readyWebsite', print: 'readyPrint',
};

interface Finished {
  all: readonly Ended[];
  purpose: Purpose;
  /** Small pictures for the strip, as they look now. */
  thumbs: ReadonlyMap<number, HTMLCanvasElement>;
  /** Files that could not even be opened. */
  unopened: number;
}

/** The screen with the finished photos. What it shows stays as it was made, whatever is changed afterwards. */
export function initDone(t: Translate, getLang: () => Lang) {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const strip = byId('done-strip');
  const picture = byId<HTMLImageElement>('done-picture');
  const one = byId('done-one');
  const compare = initCompare(byId('done-compare'), byId('done-compare-error'));
  const saveAll = initSaveAll(t, { zip: 'done-save', share: 'done-share', status: 'done-status', missing: 'done-missing' });

  let shown: Finished | null = null;
  let current: Ended | null = null;
  let names = new Map<number, string>();

  const fileOf = ({ id, outcome: { result } }: Made) => new File([result.blob], names.get(id)!, { type: result.blob.type });

  function closePicture(): void {
    compare.close();
    const url = picture.src;
    picture.hidden = true;
    picture.removeAttribute('src');
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000); // The browser's own menu may still be sharing it.
  }

  /** The part of the old photo that is in the new one, next to what became of it. */
  function openPicture(ended: Ended): void {
    closePicture();
    if (!isMade(ended)) return;
    const { file, source, order: { edit }, outcome: { result } } = ended;
    if (!result.recompressed) {
      // Two identical pictures would tell nothing.
      picture.src = URL.createObjectURL(result.blob);
      [picture.width, picture.height] = result.size;
      picture.hidden = false;
      return;
    }
    const { x, y, width, height } = result.framed ?? { x: 0, y: 0, width: result.size[0], height: result.size[1] };
    compare.open(result.size, {
      load: async () => decode(await stored(file), source.type),
      paint(context, old) {
        const part = document.createElement('canvas');
        drawEdit(part, old, source.size, edit, Math.max(...result.size));
        context.drawImage(part, x, y, width, height);
      },
    }, {
      load: () => decode(result.blob, READ_AS[result.format]),
      paint: (context, made) => context.drawImage(made, 0, 0, ...result.size),
    });
  }

  function choose(ended: Ended): void {
    current = ended;
    openPicture(ended);
    render();
  }

  function renderStrip({ all, thumbs }: Finished): void {
    strip.hidden = all.length < 2;
    strip.replaceChildren(...all.map((ended, i) => {
      const button = document.createElement('button');
      const { outcome: { state }, file, id } = ended;
      const note = state === 'failed' ? t('notPrepared') : state === 'same' ? t('notChanged') : '';
      button.type = 'button';
      button.setAttribute('aria-label', `${i + 1}. ${names.get(id) ?? file.name}${note && `, ${note}`}`);
      button.setAttribute('aria-pressed', String(ended === current));
      button.dataset.state = state;
      button.append(thumbs.get(id)!);
      button.addEventListener('click', () => {
        choose(ended);
        strip.querySelectorAll('button')[i]!.focus({ preventScroll: true });
      });
      const place = document.createElement('li');
      place.append(button);
      return place;
    }));
  }

  function render(): void {
    if (!shown || !current) return;
    const lang = getLang();
    const { all, purpose, unopened } = shown;
    const made = all.filter(isMade);
    byId('done-title').textContent = made.length > 1 ? t('doneMany', { n: made.length }) : t(TITLES[purpose] ?? 'readyAny');
    const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);
    const [before, after] = [sum(made.map(({ file }) => file.size)), sum(made.map(({ outcome }) => outcome.result.blob.size))];
    const total = byId('done-total');
    total.hidden = made.length < 2;
    total.replaceChildren(t('doneTotal', { from: formatSize(before, lang), to: formatSize(after, lang) }), changeBadge(before, after, t, lang));
    const failed = all.filter(({ outcome }) => outcome.state === 'failed').length;
    const same = all.filter(({ outcome }) => outcome.state === 'same').length;
    const notes = [same > 0 && t('doneSame', { n: same }), failed > 0 && t('doneFailed', { n: failed }), unopened > 0 && t('doneUnopened', { n: unopened })].filter(Boolean);
    byId('done-notes').hidden = notes.length === 0;
    byId('done-notes').textContent = notes.join(' ');
    renderStrip(shown);

    const { outcome, file, source, look, order } = current;
    byId('done-name').textContent = names.get(current.id) ?? file.name;
    const size = byId('done-size');
    const about = byId('done-about');
    const list = byId('done-changes');
    size.hidden = one.hidden = list.hidden = byId('done-what').hidden = outcome.state !== 'made';
    if (outcome.state === 'made') {
      const { result } = outcome;
      picture.alt = names.get(current.id)!;
      about.textContent = [TYPE_LABELS[result.format], formatPixels(result.size)].join(' · ');
      size.replaceChildren(
        `${formatSize(file.size, lang)} → ${formatSize(result.blob.size, lang)}`, changeBadge(file.size, result.blob.size, t, lang),
      );
      list.replaceChildren(...listWork(source, result, look, order, lang).map((change) => changeRow(change, t)));
      renderIcons(list);
      one.hidden = made.length < 2; // The buttons below are for this photo then.
      byId('done-share-one').hidden = !canShareOne(fileOf(current as Made));
    } else {
      about.textContent = outcome.state === 'same' ? t('sameLong') : t(ERRORS[errorCode(outcome.error)]);
    }
    about.classList.toggle('error', outcome.state === 'failed');
    byId('done-tip').hidden = purpose !== 'whatsapp' || outcome.state !== 'made';
    byId('done-stays').hidden = outcome.state !== 'made';
    // With a single new file the buttons are about that photo alone, so they wait until it is the one on the screen.
    const files = made.length > 1 || outcome.state === 'made' ? made : [];
    saveAll.render(files.map(({ file: from, outcome: { result } }) => ({ file: from, result })), 0);
  }

  const withCurrent = (act: (file: File) => void) => () => { if (current && isMade(current)) act(fileOf(current)); };
  byId('done-save-one').addEventListener('click', withCurrent((file) => saveBlob(file, file.name)));
  byId('done-share-one').addEventListener('click', withCurrent(shareOne));

  return {
    render,
    has: () => shown !== null,
    show(next: Finished): void {
      shown = next;
      const made = next.all.filter(isMade);
      const unique = uniqueNames(made.map(({ file, outcome }) => outputName(file.name, outcome.result.format)));
      names = new Map(made.map(({ id }, i) => [id, unique[i]!]));
      choose(made[0]!);
    },
    close(): void {
      shown = current = null;
      closePicture();
    },
  };
}
