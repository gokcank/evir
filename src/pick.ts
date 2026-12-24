/** Every way to bring photos in: the buttons, and dropping them anywhere on the page. */
export function initPick(add: (files: Iterable<File>, dropped: boolean) => void): void {
  const input = document.getElementById('file-input') as HTMLInputElement;
  const dropHint = document.getElementById('drop-hint')!;

  for (const button of document.querySelectorAll('[data-pick], [data-goal]')) {
    button.addEventListener('click', () => input.click());
  }
  input.addEventListener('change', () => {
    add([...(input.files ?? [])], false);
    input.value = ''; // Lets the same file be chosen again after it was removed.
  });

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault(); // Without this the browser opens the file and leaves the page.
    dropHint.hidden = false;
  });
  window.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) dropHint.hidden = true;
  });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dropHint.hidden = true;
    add([...event.dataTransfer!.files], true);
  });
}
