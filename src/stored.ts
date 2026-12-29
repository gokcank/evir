/** Contents of the chosen photos, by the file they came from. */
const contents = new WeakMap<Blob, Promise<Blob>>();

/**
 * Copies chosen photos at once. To hide a location, Android hands out temporary copies and may make them anew at any
 * moment, most of all when memory is short, and Chrome refuses to read a file that changed since it was chosen. So all of
 * them are opened right away instead of one after another; as streams, they never lie in the page's memory as a whole.
 */
export function store(files: readonly Blob[]): void {
  for (const file of files) {
    if (contents.has(file)) continue;
    const copy = new Response(file.stream()).blob().then((blob) => {
      if (blob.size !== file.size) throw new Error('Incomplete copy');
      return new Blob([blob], { type: file.type });
    });
    // A file that can't be copied is read from where it is, so the tools report the problem as usual.
    contents.set(file, copy.catch(() => file));
  }
}

/** What to read instead of `file`: its copy if it was stored, itself if not. */
export const stored = async (file: Blob): Promise<Blob> => (await contents.get(file)) ?? file;
