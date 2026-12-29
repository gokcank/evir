import { formatPercent, sizeChange } from './format';
import type { Lang, MessageKey } from './i18n';
import type { Change } from './report';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export function changeBadge(before: number, after: number, t: Translate, lang: Lang): HTMLElement {
  const change = sizeChange(before, after);
  const badge = document.createElement('span');
  badge.className = change <= -0.005 ? 'badge' : 'badge plain';
  badge.textContent = Math.abs(change) < 0.005
    ? t('sameSize')
    : t(change < 0 ? 'smaller' : 'larger', { p: formatPercent(change, lang) });
  return badge;
}

export function saveBlob(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // Some phones start reading late.
}

export function changeRow({ icon, key, values, detail, warn }: Change, t: Translate): HTMLElement {
  const row = document.createElement('li');
  row.classList.toggle('warn', !!warn);
  const mark = document.createElement('i');
  mark.dataset.icon = icon;
  const text = document.createElement('div');
  text.append(t(key, values));
  if (detail) {
    const small = document.createElement('span');
    small.textContent = typeof detail === 'string' ? t(detail, values) : detail.text;
    text.append(small);
  }
  row.append(mark, text);
  return row;
}
