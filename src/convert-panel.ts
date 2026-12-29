import type { OutputFormat } from './convert/types';
import type { Preset, Size } from './crop';
import { editedSize } from './edit';
import { feedCrop } from './frame';
import { MAX_FORM_KB, MIN_FORM_KB, parseFormKb } from './goals';
import type { Lang, MessageKey } from './i18n';
import { toEdit, type Look } from './look';
import { printSharpness, type Paper } from './print';
import { followScreen } from './scroll';
import { adviseCrop, isConverting, planText, printText, START_WISH, type Purpose, type Wish } from './wish';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const FORMAT_HINTS: Record<OutputFormat, MessageKey> = { jpg: 'jpgHint', png: 'pngHint', webp: 'webpHint', avif: 'avifHint' };

interface Actions {
  wish: () => Wish;
  change: (wish: Wish) => void;
  /** While someone types, all of it is one step. */
  hold: () => void;
  settle: () => void;
  /** Cuts the photo on the screen. */
  crop: (preset: Preset) => void;
}

/** The tab for size and type. What is chosen here goes for all photos. */
export function initConvertPanel(t: Translate, getLang: () => Lang, { wish, change, hold, settle, crop }: Actions) {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const purposes = byId<HTMLFieldSetElement>('purposes');
  const kb = byId<HTMLInputElement>('form-kb');
  const space = byId<HTMLInputElement>('form-space');
  const tip = byId<HTMLButtonElement>('tip-go');
  const options = [...document.querySelectorAll<HTMLElement>('#panel-convert [data-for]')];
  const buttons = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(`#panel-convert [data-${name}]`)];
  const say = (id: string, text: string) => {
    const element = byId(id);
    if (element.textContent !== text) element.textContent = text; // Said again otherwise.
    element.hidden = !text;
  };
  let advised: Preset | null = null;

  function render(photos: readonly { size: Size; look: Look }[], current: { size: Size; look: Look } | null, count: number, placeStays: boolean): void {
    const now = wish();
    const sizes = photos.map(({ size, look }) => editedSize(size, toEdit(look)));
    const misfits = sizes.filter(feedCrop).length;
    for (const input of purposes.querySelectorAll('input')) input.checked = input.value === now.purpose;
    for (const option of options) option.hidden = option.dataset.for !== now.purpose || (now.purpose === 'instagram' && misfits === 0);
    for (const [name, value] of [['size', String(parseFormKb(now.kb))], ['type', now.format], ['site', now.web], ['sheet', now.paper], ['fill', now.space]] as const) {
      for (const button of buttons(name)) button.setAttribute('aria-pressed', String(button.dataset[name] === value));
    }
    if (kb.value !== now.kb) kb.value = now.kb;
    const wrong = parseFormKb(now.kb) === null;
    kb.setAttribute('aria-invalid', String(wrong));
    say('form-error', wrong ? t('kbError', { min: MIN_FORM_KB, max: MAX_FORM_KB }) : '');
    say('type-text', t(FORMAT_HINTS[now.format]));
    say('sheet-text', sizes.length ? printText(t, getLang(), now.paper, sizes) : '');
    byId('sheet-text').classList.toggle('warn', sizes.some((size) => printSharpness(size, now.paper) !== 'sharp'));
    say('fill-title', t('feedMisfits', { n: misfits }));
    say('fill-text', t(now.addSpace ? 'feedSpaced' : 'feedCropped'));
    space.checked = now.addSpace;
    byId('fill-colors').hidden = !now.addSpace;
    say('convert-plan', planText(t, getLang(), now, count));
    byId('convert-place').hidden = !placeStays || now.purpose !== 'whatsapp';
    byId('reset-convert').hidden = !isConverting(now);
    const advice = current && adviseCrop(getLang(), now, current.size, current.look);
    advised = advice?.preset ?? null;
    byId('tip').hidden = !advice;
    if (advice) {
      say('tip-text', t(advice.reason));
      tip.textContent = t('tipCrop', { shape: advice.label });
    }
  }

  purposes.addEventListener('change', (event) => {
    change({ ...wish(), purpose: (event.target as HTMLInputElement).value as Purpose });
    // On a phone it would otherwise open below the screen.
    const opened = options.find((option) => !option.hidden) ?? (advised ? byId('tip') : null);
    opened?.scrollIntoView({ block: 'center' });
    followScreen();
  });
  const onEach = (name: string, next: (value: string) => Partial<Wish>) => {
    for (const button of buttons(name)) button.addEventListener('click', () => change({ ...wish(), ...next(button.dataset[name]!) }));
  };
  onEach('size', (value) => ({ kb: value }));
  onEach('type', (value) => ({ format: value as OutputFormat }));
  onEach('site', (value) => ({ web: value as Wish['web'] }));
  onEach('sheet', (value) => ({ paper: value as Paper }));
  onEach('fill', (value) => ({ space: value as Wish['space'] }));
  space.addEventListener('change', () => change({ ...wish(), addSpace: space.checked }));
  kb.addEventListener('input', () => {
    hold();
    change({ ...wish(), kb: kb.value });
  });
  for (const name of ['change', 'blur'] as const) kb.addEventListener(name, settle);
  // The new number should replace the old one, not be added to its end.
  kb.addEventListener('click', () => kb.select());
  kb.addEventListener('keydown', ({ key }) => {
    if (key === 'Enter') kb.blur(); // Puts the keyboard away.
  });
  tip.addEventListener('click', () => { if (advised) crop(advised); });
  byId('reset-convert').addEventListener('click', () => change({ ...START_WISH, remove: wish().remove }));

  return { render };
}
