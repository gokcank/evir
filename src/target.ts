import type { Limits } from './convert/fit';
import { TYPE_LABELS, type OutputFormat } from './convert/types';
import { formatSize } from './format';
import { feedCrop } from './frame';
import type { Keep } from './metadata/metadata';
import type { Order } from './prepare';
import { goalLimits, MAX_FORM_KB, MIN_FORM_KB, parseFormKb, type Goal } from './goals';
import type { Lang, MessageKey } from './i18n';
import { PAPER_LABELS, printSharpness, type Paper, type Sharpness } from './print';
import type { Space } from './report';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** What the metadata of the chosen photos holds. */
export interface Inside {
  /** Empty when nothing was found. */
  list: string;
  location: boolean;
}

type Size = [width: number, height: number];

const PRINT_COUNTS: Record<Sharpness, MessageKey> = { sharp: 'printSharpCount', soft: 'printSoftCount', blurry: 'printBlurryCount' };
const PRINT_ONE: Record<Sharpness, MessageKey> = { sharp: 'repPrintSharp', soft: 'repPrintSoft', blurry: 'repPrintBlurry' };

export interface Target {
  /** The place the photos are for, or null when none was chosen. */
  goal: () => Goal | null;
  mode: () => Order['mode'];
  format: () => OutputFormat;
  keep: () => Keep;
  limits: (photos: number) => Limits;
  feed: () => Order['feed'];
  paper: () => Paper | null;
  /** False while the KB box holds something that cannot be used. */
  valid: () => boolean;
  /** `pending` tells whether there is still something to convert, `sizes` holds those of the photos that opened. */
  render: (locked: boolean, photos: number, pending: boolean, inside: Inside, sizes: Size[]) => void;
}

/** The part of the screen that asks where the photos are going, or which format they should have. */
export function initTarget(t: Translate, getLang: () => Lang, onChange: () => void): Target {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const goals = byId<HTMLFieldSetElement>('goals');
  const formats = byId<HTMLFieldSetElement>('formats');
  const toggle = byId<HTMLButtonElement>('toggle-target');
  const kbPanel = byId('kb-panel');
  const kbInput = byId<HTMLInputElement>('kb');
  const kbError = byId('kb-error');
  const plan = byId('plan');
  const section = byId('target');
  const feedPanel = byId('feed-panel');
  const addSpace = byId<HTMLInputElement>('add-space');
  const spaceColors = [...document.querySelectorAll<HTMLButtonElement>('[data-space]')];
  const webPanel = byId('web-panel');
  const webFormats = [...document.querySelectorAll<HTMLButtonElement>('[data-web]')];
  const printPanel = byId('print-panel');
  const papers = [...document.querySelectorAll<HTMLButtonElement>('[data-paper]')];
  const strip = byId<HTMLInputElement>('strip');
  const keepDate = byId<HTMLInputElement>('keep-date');
  const keepCamera = byId<HTMLInputElement>('keep-camera');
  const cleanOnly = byId<HTMLInputElement>('clean-only');
  const shortcuts = [...document.querySelectorAll<HTMLButtonElement>('[data-goal]')];
  const chips = [...kbPanel.querySelectorAll<HTMLButtonElement>('[data-kb]')];

  let byFormat = false;
  let goal: Goal = 'whatsapp';
  let format: OutputFormat = 'jpg';
  let webFormat: 'webp' | 'jpg' = 'webp';
  let paper: Paper = '10x15';
  let space: Space = 'white';
  /** Set once a goal was picked on the first screen, so the button shows it. */
  let preselected = false;

  const kb = () => parseFormKb(kbInput.value);
  const mode = () => (strip.checked && cleanOnly.checked ? 'clean' : byFormat ? 'format' : 'fit');
  const saveAs = (): OutputFormat => (byFormat ? format : goal === 'website' ? webFormat : 'jpg');
  const valid = () => mode() !== 'fit' || goal !== 'form' || kb() !== null;
  const limits = (photos: number): Limits => (mode() !== 'fit' ? {} : goalLimits(goal, photos, kb() ?? MAX_FORM_KB));

  function planText(photos: number): string {
    if (mode() === 'clean') return t('planClean');
    if (byFormat || !valid()) return '';
    if (goal === 'print') return t('planPrint');
    const { maxSide, maxWidth, maxBytes } = limits(photos);
    if (maxWidth) return t('planWidth', { n: maxWidth });
    if (maxSide) return t('planSide', { type: TYPE_LABELS[saveAs()], n: maxSide });
    const size = formatSize(maxBytes!, getLang());
    if (goal === 'email' && photos > 1) {
      return t('planEmail', { size, total: formatSize(maxBytes! * photos, getLang()) });
    }
    return t(photos > 1 ? 'planEach' : 'planOne', { size });
  }

  function printText(sizes: Size[]): string {
    const all = sizes.map((size) => printSharpness(size, paper));
    if (all.length === 1) return `${t(PRINT_ONE[all[0]!], { paper: PAPER_LABELS[paper] })}.`;
    return (['sharp', 'soft', 'blurry'] as const).map((level) => [level, all.filter((one) => one === level).length] as const)
      .filter(([, n]) => n > 0).map(([level, n]) => t(PRINT_COUNTS[level], { n })).join(' · ');
  }

  function metadataText({ list }: Inside): string {
    if (!strip.checked) return list ? t('metaStays', { list }) : t('metaFoundNone');
    if (keepDate.checked) return t(keepCamera.checked ? 'metaKeepBoth' : 'metaKeepDate');
    return t(keepCamera.checked ? 'metaKeepCamera' : 'metaKeepNone');
  }

  function render(locked: boolean, photos: number, pending: boolean, inside: Inside, sizes: Size[]): void {
    const misfits = sizes.filter(feedCrop).length;
    goals.hidden = byFormat;
    formats.hidden = !byFormat;
    const cleaning = mode() === 'clean';
    goals.disabled = formats.disabled = toggle.disabled = locked || cleaning;
    strip.disabled = keepDate.disabled = keepCamera.disabled = cleanOnly.disabled = locked;
    byId('strip-options').hidden = !strip.checked;
    section.classList.toggle('off', cleaning);
    const summary = byId('meta-summary');
    const stays = inside.location && !strip.checked;
    if (summary.textContent !== metadataText(inside)) summary.textContent = metadataText(inside);
    summary.classList.toggle('warn', stays);
    byId('place-stays').hidden = !stays || !pending;
    toggle.textContent = t(byFormat ? 'chooseGoal' : 'chooseFormat');
    for (const input of goals.querySelectorAll<HTMLInputElement>('[name="goal"]')) input.checked = input.value === goal;
    for (const button of shortcuts) {
      button.setAttribute('aria-pressed', String(preselected && button.dataset.goal === goal));
    }
    kbPanel.hidden = goal !== 'form' || cleaning;
    feedPanel.hidden = goal !== 'instagram' || cleaning || misfits === 0;
    webPanel.hidden = goal !== 'website' || cleaning;
    for (const button of webFormats) button.setAttribute('aria-pressed', String(button.dataset.web === webFormat));
    printPanel.hidden = goal !== 'print' || cleaning;
    for (const button of papers) button.setAttribute('aria-pressed', String(button.dataset.paper === paper));
    const print = byId('print-text');
    if (print.textContent !== printText(sizes)) print.textContent = printText(sizes);
    print.classList.toggle('warn', sizes.some((size) => printSharpness(size, paper) !== 'sharp'));
    byId('feed-title').textContent = t('feedMisfits', { n: misfits });
    const feedText = t(addSpace.checked ? 'feedSpaced' : 'feedCropped');
    if (byId('feed-text').textContent !== feedText) byId('feed-text').textContent = feedText;
    byId('space-colors').hidden = !addSpace.checked;
    for (const button of spaceColors) button.setAttribute('aria-pressed', String(button.dataset.space === space));
    for (const chip of chips) chip.setAttribute('aria-pressed', String(Number(chip.dataset.kb) === kb()));
    kbInput.setAttribute('aria-invalid', String(kb() === null));
    const error = kb() === null ? t('kbError', { min: MIN_FORM_KB, max: MAX_FORM_KB }) : '';
    if (kbError.textContent !== error) kbError.textContent = error;
    plan.textContent = pending ? planText(photos) : '';
    plan.hidden = plan.textContent === '';
  }

  for (const box of [addSpace, strip, keepDate, keepCamera, cleanOnly]) box.addEventListener('change', onChange);
  for (const button of shortcuts) {
    button.addEventListener('click', () => {
      goal = button.dataset.goal as Goal;
      preselected = true;
      byFormat = false;
      onChange();
    });
  }
  goals.addEventListener('change', (event) => {
    const { name, value } = event.target as HTMLInputElement;
    if (name !== 'goal') return;
    goal = value as Goal;
    onChange();
    // On a phone a panel would otherwise open behind the button at the bottom.
    for (const panel of [kbPanel, feedPanel, webPanel, printPanel]) if (!panel.hidden) panel.scrollIntoView({ block: 'center' });
  });
  for (const button of papers) {
    button.addEventListener('click', () => {
      paper = button.dataset.paper as Paper;
      onChange();
    });
  }
  for (const button of webFormats) {
    button.addEventListener('click', () => {
      webFormat = button.dataset.web as typeof webFormat;
      onChange();
    });
  }
  for (const button of spaceColors) {
    button.addEventListener('click', () => {
      space = button.dataset.space as Space;
      onChange();
    });
  }
  kbInput.addEventListener('input', onChange);
  // The new number should replace the old one, not be added to its end.
  kbInput.addEventListener('click', () => kbInput.select());
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      kbInput.value = chip.dataset.kb!;
      onChange();
    });
  }
  formats.addEventListener('change', (event) => {
    format = (event.target as HTMLInputElement).value as OutputFormat;
    onChange();
  });
  toggle.addEventListener('click', () => {
    byFormat = !byFormat;
    onChange();
  });

  return {
    goal: () => (mode() === 'fit' ? goal : null),
    mode,
    format: saveAs,
    keep: () => ({ all: !strip.checked, date: keepDate.checked, camera: keepCamera.checked }),
    limits,
    feed: () => (mode() === 'fit' && goal === 'instagram' ? { space: addSpace.checked ? space : null } : null),
    paper: () => (mode() === 'fit' && goal === 'print' ? paper : null),
    valid,
    render,
  };
}
