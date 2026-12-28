import type { OutputFormat } from './convert/types';
import type { Framing } from './crop';
import { formatSize } from './format';
import type { Lang, MessageKey } from './i18n';
import { renderIcons } from './icons';
import { cleanedFormat } from './metadata/metadata';
import { formatPixels, listCropChanges, type Result, type Source } from './report';
import { changeRow, saveBlob } from './report-view';
import { canShareOne, missingShare, shareOne } from './share';
import { openWindow } from './windows';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export interface Cropped {
  /** The new photo under its own name; always the same object, so other tools know it when it comes again. */
  file: File;
  source: Source;
  framing: Framing;
  result: Result;
}

/** Where a cropped photo can go on. */
export interface NextTools { convert: (file: File) => void; clean: (file: File) => void }

const CLEANABLE = (format: OutputFormat) => cleanedFormat(format === 'jpg' ? 'jpeg' : format) !== null;

/** The window with the finished photo. */
export function initCropResult(t: Translate, getLang: () => Lang, next: NextTools): (made: Cropped) => void {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const dialog = byId<HTMLDialogElement>('crop-done');
  const picture = byId<HTMLImageElement>('crop-result');
  const share = byId<HTMLButtonElement>('crop-share');
  const clean = byId<HTMLButtonElement>('crop-to-clean');
  let shown: Cropped | null = null;

  function goTo(open: (file: File) => void): void {
    const { file } = shown!;
    // The window's own step in the history goes first; otherwise the back button would stop there for nothing.
    window.addEventListener('popstate', () => open(file), { once: true });
    dialog.close();
  }

  for (const id of ['close-crop-done', 'crop-again']) byId(id).addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const url = picture.src;
    picture.removeAttribute('src');
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // The browser may still be sharing it.
    shown = null;
  });
  byId('crop-save').addEventListener('click', () => { if (shown) saveBlob(shown.file, shown.file.name); });
  share.addEventListener('click', () => { if (shown) shareOne(shown.file); });
  byId('crop-to-convert').addEventListener('click', () => goTo(next.convert));
  clean.addEventListener('click', () => goTo(next.clean));

  return (made) => {
    shown = made;
    const { file, source, framing, result } = made;
    const lang = getLang();
    picture.src = URL.createObjectURL(file);
    picture.alt = file.name;
    [picture.width, picture.height] = result.size;
    byId('crop-done-name').textContent = file.name;
    byId('crop-done-size').textContent = `${t('cropPixels', { size: formatPixels(result.size) })} · ${formatSize(file.size, lang)}`;
    const list = byId('crop-changes');
    list.replaceChildren(...listCropChanges(source, result, framing, lang).map((change) => changeRow(change, t)));
    renderIcons(list);
    share.hidden = !canShareOne(file);
    byId('crop-missing').hidden = !missingShare([file], 'shareSingly');
    clean.hidden = !CLEANABLE(result.format);
    openWindow(dialog);
  };
}
