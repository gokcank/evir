/** Contents of the chosen photos, by the file they came from. */
const contents = new WeakMap<Blob, Promise<Blob>>();
let copying: Promise<unknown> = Promise.resolve();

/**
 * Copies chosen photos at once. Android can touch a file after it is chosen, for example while hiding its location,
 * and Chrome refuses to read a file that changed since then.
 */
export function store(files: readonly Blob[]): void {
  for (const file of files) {
    if (contents.has(file)) continue;
    const copy = copying.then(async () => new Blob([await file.arrayBuffer()], { type: file.type }));
    // A file that can't be copied is read from where it is, so the tools report the problem as usual.
    const content = copy.catch(() => file);
    contents.set(file, content);
    copying = content;
  }
}

/** What to read instead of `file`: its copy if it was stored, itself if not. */
export const stored = async (file: Blob): Promise<Blob> => (await contents.get(file)) ?? file;
