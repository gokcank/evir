import { outputName, uniqueNames } from './format';
import type { MessageKey } from './i18n';
import type { Result } from './report';
import { saveBlob } from './report-view';
import { canShareOne, missingShare, onlyByHolding, shareOne } from './share';
import { makeZip, MAX_ZIP_BYTES } from './zip';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const zipName = (now: Date) =>
  `evir-${[now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')}.zip`;

/** Chrome refuses to share more files than this at once, but only says so after it was asked. */
const SHARE_LIMIT = 10;

interface Saved { file: File; result: Pick<Result, 'blob' | 'format'> }

/** The buttons that handle all finished photos together; with `evenOne` they also serve a photo that is alone. */
export function initSaveAll(
  t: Translate, ids: Record<'zip' | 'share' | 'status' | 'missing', string>, holdKey: MessageKey, evenOne = false,
): { render: (items: Saved[], failed: number) => void } {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const zip = byId<HTMLButtonElement>(ids.zip);
  const share = byId<HTMLButtonElement>(ids.share);
  const status = byId(ids.status);
  const missing = byId(ids.missing);

  let shown: File[] = [];
  let failed = 0;
  let error: MessageKey | null = null;

  function write(): void {
    const some = shown.length > 0 && failed > 0 ? t('someFailed', { n: shown.length, failed }) : '';
    const message = error ? t(error, { n: SHARE_LIMIT }) : some;
    if (status.textContent !== message) status.textContent = message;
  }

  zip.addEventListener('click', () => {
    if (shown.length === 1) {
      saveBlob(shown[0]!, shown[0]!.name);
      return;
    }
    zip.disabled = true;
    error = null;
    makeZip(shown.map((file) => ({ name: file.name, blob: file })))
      .then((blob) => saveBlob(blob, zipName(new Date())), () => { error = 'errZip'; })
      .finally(() => { zip.disabled = false; write(); });
  });
  share.addEventListener('click', () => {
    error = null;
    write();
    if (shown.length === 1 && onlyByHolding(shown[0]!)) return shareOne(shown[0]!);
    navigator.share({ files: shown }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === 'AbortError') return; // Closed without choosing an app.
      error = shown.length > SHARE_LIMIT ? 'errShareMany' : 'errShareAll';
      write();
    });
  });

  return {
    render(items, failedCount) {
      const same = items.length === shown.length && items.every(({ result }, i) => shown[i]!.size === result.blob.size);
      if (!same) error = null;
      const names = uniqueNames(items.map(({ file, result }) => outputName(file.name, result.format)));
      shown = items.length > (evenOne ? 0 : 1) ? items.map(({ result }, i) => new File([result.blob], names[i]!, { type: result.blob.type })) : [];
      failed = failedCount;
      zip.hidden = shown.length === 0 || shown.reduce((sum, { size }) => sum + size, 0) > MAX_ZIP_BYTES;
      share.hidden = shown.length === 0 || !(shown.length === 1 ? canShareOne(shown[0]!) : navigator.canShare?.({ files: shown }));
      const reason = missingShare(shown, holdKey);
      missing.hidden = !reason;
      missing.textContent = reason ? t(reason) : '';
      if (evenOne) {
        zip.querySelector('span')!.textContent = t(shown.length > 1 ? 'saveAll' : 'download');
        share.querySelector('span')!.textContent = t(shown.length > 1 ? 'shareAll' : 'share');
      }
      write();
    },
  };
}
