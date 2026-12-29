type OpenFiles = (options: object) => Promise<{ getFile: () => Promise<File> }[]>;

/**
 * Android blanks the place in photos chosen from its gallery. Its file list keeps the place on some phones and blanks it on
 * others (seen on a Samsung). Browsers open that list for this function or for an input, but some only when it also takes
 * something other than pictures.
 */
async function chooseOriginals(): Promise<File[]> {
  const open = (window as { showOpenFilePicker?: OpenFiles }).showOpenFilePicker;
  const extensions = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.avif'];
  if (open) {
    try {
      const handles = await open.call(window, { multiple: true, types: [{ accept: { 'image/*': extensions, 'application/octet-stream': ['.bin'] } }] });
      return await Promise.all(handles.map((handle) => handle.getFile()));
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return []; // Closed without choosing.
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = [...extensions, '.bin'].join();
    input.addEventListener('change', () => resolve([...(input.files ?? [])]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

/** Without that function (Brave), the browser asks for the camera before it opens the list. */
export const asksForCamera = () => !('showOpenFilePicker' in window);

/** Opens the system's own picker, or the file list; what is chosen arrives the same way as from every other button. */
export const choosePhotos = (): void => openPicker();
let openPicker = (): void => {};

/** Every way to bring photos in: the pickers, and dropping them anywhere on the page. `original` ones came through Android's file list. */
export function initPick(add: (files: File[], original: boolean) => void, fromFiles: () => boolean): void {
  const input = document.getElementById('file-input') as HTMLInputElement;
  const dropHint = document.getElementById('drop-hint')!;

  input.addEventListener('change', () => {
    add([...(input.files ?? [])], false);
    input.value = ''; // Lets the same file be chosen again after it was removed.
  });

  const openList = () => void chooseOriginals().then((files) => { if (files.length) add(files, true); });
  openPicker = () => (fromFiles() ? openList() : input.click());
  for (const button of document.querySelectorAll('[data-pick-original]')) button.addEventListener('click', openList);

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
    add([...event.dataTransfer!.files], false);
  });
}
