/** Which file a tool made another one from, so both count as the same photo when they move between the tools. */
const madeFrom = new WeakMap<File, File>();

export function rememberSource(made: File, from: File): File {
  madeFrom.set(made, from);
  return made;
}

function source(file: File): File {
  let first = file;
  for (let from = madeFrom.get(first); from; from = madeFrom.get(first)) first = from;
  return first;
}

function samePhoto(a: File, b: File): boolean {
  const [one, other] = [source(a), source(b)];
  // The same file chosen in both tools comes as two objects.
  return one === other || (one.name === other.name && one.size === other.size && one.lastModified === other.lastModified);
}

/** Sorts arriving photos: `fresh` ones are new here, `newer` ones take the place of an earlier version. Known ones stay as they are. */
export function sortArrivals(here: readonly File[], arriving: readonly File[]): { fresh: File[]; newer: Map<File, File> } {
  const fresh: File[] = [];
  const newer = new Map<File, File>();
  for (const file of arriving) {
    const known = here.find((other) => samePhoto(other, file));
    if (!known) fresh.push(file);
    else if (known !== file && (madeFrom.has(known) || madeFrom.has(file))) newer.set(known, file);
  }
  return { fresh, newer };
}
