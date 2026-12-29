import type { MessageKey } from './i18n';
import { openWindow } from './windows';

const agent = () => navigator.userAgent;
const isAndroid = () => /Android/.test(agent());
/** It never lets a page share files, but its own menu on a picture does, and sends the file as it is. */
const isFirefoxAndroid = () => isAndroid() && /Firefox\//.test(agent());
/** Chrome and the browsers made from it. */
export const isChromeAndroid = () => isAndroid() && !isFirefoxAndroid();
/** Firefox on Android can take a phone with a pen or a mouse for a computer. */
const isPhone = () => isAndroid() || matchMedia('(pointer: coarse)').matches;

const canSend = (files: File[]) => navigator.canShare?.({ files }) ?? false;

/** Whether a share button makes sense for this one photo. */
export const canShareOne = (file: File) => canSend([file]) || isFirefoxAndroid();
/** The photos have to go one by one, through the browser's own menu. */
export const onlyByHolding = (file: File) => !canSend([file]) && isFirefoxAndroid();

/** Says why there is no share button; computers get none, because nobody expects one there. */
export function missingShare(files: File[]): MessageKey | null {
  if (files.length === 0 || canSend(files) || !isPhone()) return null;
  if (isFirefoxAndroid()) return files.length > 1 ? 'shareSinglyBelow' : null;
  return canSend(files.slice(0, 1)) ? null : 'shareMissing';
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function openHold(file: File): void {
  const url = URL.createObjectURL(file);
  const picture = byId<HTMLImageElement>('hold-picture');
  const dialog = byId<HTMLDialogElement>('hold');
  picture.src = url;
  picture.alt = file.name;
  openWindow(dialog);
  dialog.addEventListener('close', () => {
    picture.removeAttribute('src');
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // The browser may still be reading it.
  }, { once: true });
}

export function shareOne(file: File): void {
  // Closing the share menu without choosing counts as an error; there is nothing to do about it.
  if (canSend([file])) navigator.share({ files: [file] }).catch(() => undefined);
  else openHold(file);
}

export function initShare(): void {
  const dialog = byId<HTMLDialogElement>('hold');
  byId('close-hold').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
