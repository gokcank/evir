const installed = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Browsers may clear stored sites to free up space. Only asked for once Evir is on the home screen: some show a prompt. */
async function keepStored(): Promise<void> {
  if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
}

/** Stores the site for use without a connection; `onReady` runs once that has really happened. */
export function initOffline(onReady: () => void): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const { serviceWorker } = navigator;
  serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' }).catch(() => undefined);
  void serviceWorker.ready.then(onReady);
  if (installed()) keepStored().catch(() => undefined);
  window.addEventListener('appinstalled', () => { keepStored().catch(() => undefined); });
}
