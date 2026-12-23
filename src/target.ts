import type { Limits } from './convert/fit';
import type { OutputFormat } from './convert/types';
import { formatSize } from './format';
import type { Keep } from './metadata/metadata';
import type { Order } from './prepare';
import { goalLimits, MAX_FORM_KB, MIN_FORM_KB, parseFormKb, type Goal } from './goals';
import type { Lang, MessageKey } from './i18n';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export interface Target {
  /** The place the photos are for, or null when none was chosen. */
  goal: () => Goal | null;
  mode: () => Order['mode'];
  format: () => OutputFormat;
  keep: () => Keep;
  limits: (photos: number) => Limits;
  /** False while the KB box holds something that cannot be used. */
  valid: () => boolean;
  /** `pending` tells whether there is still something to convert. */
  render: (locked: boolean, photos: number, pending: boolean) => void;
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
  const [keepDate, keepCamera, cleanOnly] = ['keep-date', 'keep-camera', 'clean-only']
    .map((id) => byId<HTMLInputElement>(id)) as [HTMLInputElement, HTMLInputElement, HTMLInputElement];
  const shortcuts = [...document.querySelectorAll<HTMLButtonElement>('[data-goal]')];
  const chips = [...kbPanel.querySelectorAll<HTMLButtonElement>('[data-kb]')];

  let byFormat = false;
  let goal: Goal = 'whatsapp';
  let format: OutputFormat = 'jpg';
  /** Set once a goal was picked on the first screen, so the button shows it. */
  let preselected = false;

  const kb = () => parseFormKb(kbInput.value);
  const mode = () => (cleanOnly.checked ? 'clean' : byFormat ? 'format' : 'fit');
  const valid = () => mode() !== 'fit' || goal !== 'form' || kb() !== null;
  const limits = (photos: number): Limits => (mode() !== 'fit' ? {} : goalLimits(goal, photos, kb() ?? MAX_FORM_KB));

  function planText(photos: number): string {
    if (mode() === 'clean') return t('planClean');
    if (byFormat || !valid()) return '';
    const { maxSide, maxBytes } = limits(photos);
    if (maxSide) return t('planSide', { n: maxSide });
    const size = formatSize(maxBytes!, getLang());
    if (goal === 'email' && photos > 1) {
      return t('planEmail', { size, total: formatSize(maxBytes! * photos, getLang()) });
    }
    return t(photos > 1 ? 'planEach' : 'planOne', { size });
  }

  function render(locked: boolean, photos: number, pending: boolean): void {
    goals.hidden = byFormat;
    formats.hidden = !byFormat;
    const cleaning = mode() === 'clean';
    goals.disabled = formats.disabled = toggle.disabled = locked || cleaning;
    keepDate.disabled = keepCamera.disabled = cleanOnly.disabled = locked;
    section.classList.toggle('off', cleaning);
    byId('meta-summary').textContent = t(keepDate.checked
      ? (keepCamera.checked ? 'metaKeepBoth' : 'metaKeepDate')
      : (keepCamera.checked ? 'metaKeepCamera' : 'metaKeepNone'));
    toggle.textContent = t(byFormat ? 'chooseGoal' : 'chooseFormat');
    for (const input of goals.querySelectorAll<HTMLInputElement>('[name="goal"]')) input.checked = input.value === goal;
    for (const button of shortcuts) {
      button.setAttribute('aria-pressed', String(preselected && button.dataset.goal === goal));
    }
    kbPanel.hidden = goal !== 'form' || cleaning;
    for (const chip of chips) chip.setAttribute('aria-pressed', String(Number(chip.dataset.kb) === kb()));
    kbInput.setAttribute('aria-invalid', String(kb() === null));
    const error = kb() === null ? t('kbError', { min: MIN_FORM_KB, max: MAX_FORM_KB }) : '';
    if (kbError.textContent !== error) kbError.textContent = error;
    plan.textContent = pending ? planText(photos) : '';
    plan.hidden = plan.textContent === '';
  }

  for (const box of [keepDate, keepCamera, cleanOnly]) box.addEventListener('change', onChange);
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
    // On a phone the KB box would otherwise open behind the button at the bottom.
    if (goal === 'form') kbPanel.scrollIntoView({ block: 'center' });
  });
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
    format: () => (byFormat ? format : 'jpg'),
    keep: () => ({ date: keepDate.checked, camera: keepCamera.checked }),
    limits,
    valid,
    render,
  };
}
