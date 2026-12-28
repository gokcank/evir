import { decode, release } from './convert/convert';
import { formatPercent, formatSize, outputName, sizeChange } from './format';
import type { Lang, MessageKey } from './i18n';
import { renderIcons } from './icons';
import { canShareOne, missingShare, shareOne } from './share';
import { stored } from './stored';
import { openWindow } from './windows';
import { listChanges, type Change, type Result, type Source } from './report';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export interface Finished {
  file: File;
  source: Source;
  result: Result;
}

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

export const save = ({ file, result }: Finished) => saveBlob(result.blob, outputName(file.name, result.format));

const asFile = ({ file, result }: Finished) =>
  new File([result.blob], outputName(file.name, result.format), { type: result.blob.type });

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

const RESULT_TYPES = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif' } as const;

export function initReport(t: Translate, getLang: () => Lang): { open: (item: Finished, title: string) => void; render: () => void } {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const dialog = byId<HTMLDialogElement>('report');
  const compare = byId('compare');
  const compareError = byId('compare-error');
  const slider = byId<HTMLInputElement>('compare-slider');
  const [before, after] = [byId<HTMLCanvasElement>('before'), byId<HTMLCanvasElement>('after')];
  const list = byId('changes');
  const share = byId<HTMLButtonElement>('share');

  let shown: Finished | null = null;
  let title = '';

  function render(): void {
    if (!shown) return;
    const lang = getLang();
    const { file, source, result } = shown;
    byId('report-title').textContent = title;
    byId('report-name').textContent = file.name;
    byId('report-size').replaceChildren(
      `${formatSize(file.size, lang)} → ${formatSize(result.blob.size, lang)}`, changeBadge(file.size, result.blob.size, t, lang),
    );
    list.replaceChildren(...listChanges(source, result, lang).map((change) => changeRow(change, t)));
    renderIcons(list);
    const ready = asFile(shown);
    share.hidden = !canShareOne(ready);
    byId('report-missing').hidden = !missingShare([ready], 'shareSingly');
  }

  const stage = ({ source, result }: Finished) => (result.framed ? result.size : source.size);

  /** Draws both at the size they appear on the screen, the way they would be looked at. */
  async function draw(item: Finished): Promise<void> {
    const pictures = [[before, item.file, item.source.type], [after, item.result.blob, RESULT_TYPES[item.result.format]]] as const;
    try {
      for (const [target, blob, type] of pictures) {
        const picture = await decode(await stored(blob), type);
        if (shown === item) {
          const { framed } = item.result;
          const [stageWidth, stageHeight] = stage(item);
          target.width = Math.min(1400, stageWidth);
          target.height = Math.max(1, Math.round((target.width * stageHeight) / stageWidth));
          const context = target.getContext('2d')!;
          context.imageSmoothingQuality = 'high';
          if (framed && target === before) {
            // The old photo goes where it is in the new one, so the two can be compared.
            const scale = target.width / stageWidth;
            context.drawImage(picture, framed.x * scale, framed.y * scale, framed.width * scale, framed.height * scale);
          } else {
            context.drawImage(picture, 0, 0, target.width, target.height);
          }
        }
        release(picture);
        if (shown !== item) return;
      }
      compare.classList.add('ready');
    } catch {
      if (shown !== item) return;
      compare.hidden = true;
      compareError.hidden = false;
    }
  }

  function moveTo(value: number): void {
    slider.value = String(value);
    compare.style.setProperty('--at', `${slider.value}%`);
  }
  slider.addEventListener('input', () => moveTo(Number(slider.value)));
  const follow = (event: PointerEvent) => {
    const { left, width } = compare.getBoundingClientRect();
    moveTo(((event.clientX - left) / width) * 100);
  };
  compare.addEventListener('pointerdown', (event) => {
    compare.setPointerCapture(event.pointerId);
    follow(event);
  });
  compare.addEventListener('pointermove', (event) => {
    if (compare.hasPointerCapture(event.pointerId)) follow(event);
  });

  byId('close-report').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    shown = null;
    release(before);
    release(after);
  });
  byId('report-save').addEventListener('click', () => { if (shown) save(shown); });
  share.addEventListener('click', () => {
    if (shown) shareOne(asFile(shown));
  });

  return {
    render,
    open(item, heading) {
      shown = item;
      title = heading;
      const [width, height] = stage(item);
      compare.style.setProperty('--ratio', String(width / height));
      compare.classList.remove('ready');
      compare.hidden = !item.result.recompressed; // Two identical pictures would tell nothing.
      compareError.hidden = true;
      moveTo(50);
      render();
      openWindow(dialog);
      if (!compare.hidden) void draw(item);
    },
  };
}
