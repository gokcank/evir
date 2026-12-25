const depth = () => (history.state as { windows?: number } | null)?.windows ?? 0;

/**
 * Opens a window over the page that the phone's back button closes. Firefox would leave the page instead and lose the
 * finished photos, so every window gets a step of its own to undo.
 */
export function openWindow(dialog: HTMLDialogElement): void {
  dialog.showModal();
  dialog.scrollTop = 0;
  const level = depth() + 1;
  history.pushState({ ...history.state, windows: level }, '');
  const back = () => { if (depth() < level) dialog.close(); };
  window.addEventListener('popstate', back);
  dialog.addEventListener('close', () => {
    window.removeEventListener('popstate', back);
    if (depth() >= level) history.back(); // Closed with its own button, so the step is still there.
  }, { once: true });
}
