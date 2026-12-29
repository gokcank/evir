import { sameLook, type Look } from './look';
import { sameWish, START_WISH, type Wish } from './wish';

/** A photo that is being worked on. Without a look it is still the way it was chosen. */
export interface Photo { id: number; look: Look | null }

/** Everything that "undo" brings back. It is never changed in place, so earlier ones can simply be kept. */
export interface State { photos: readonly Photo[]; current: number; /** What is wanted for all of them. */ wish: Wish }

const MOST_STEPS = 100;

/** Remembers what was chosen for every photo, and every step on the way. */
export function createSession() {
  let now: State = { photos: [], current: 0, wish: START_WISH };
  let past: State[] = [];
  /** How it was before a finger or the slider started to move; the whole movement is one step. */
  let held: State | null = null;

  const add = (state: State, ids: readonly number[]): State => ({ ...state, photos: [...state.photos, ...ids.map((id) => ({ id, look: null }))] });
  const lookOf = (state: State, id: number) => state.photos.find((photo) => photo.id === id)?.look ?? null;

  function step(before: State): void {
    past = [...past, before].slice(-MOST_STEPS);
  }

  return {
    state: () => now,
    look: () => lookOf(now, now.current),
    wish: () => now.wish,
    canUndo: () => past.length > 0,
    holding: () => held !== null,

    /** Starts over with other photos. */
    open(ids: readonly number[]): void {
      now = { ...add({ photos: [], current: 0, wish: START_WISH }, ids), current: ids[0] ?? 0 };
      past = [];
      held = null;
    },
    /** Adding is not a step: photos are taken out again with their own button, and earlier steps can still be undone. */
    add(ids: readonly number[]): void {
      now = { ...add(now, ids), current: ids[0] ?? now.current };
      past = past.map((state) => add(state, ids));
      held = null;
    },
    remove(id: number): void {
      const at = now.photos.findIndex((photo) => photo.id === id);
      if (at < 0) return;
      step(now);
      const photos = now.photos.filter((photo) => photo.id !== id);
      now = { ...now, photos, current: id === now.current ? (photos[at] ?? photos[at - 1])?.id ?? 0 : now.current };
    },
    select(id: number): void {
      now = { ...now, current: id };
    },
    /** Sets the look of the current photo. `before` is what it looks like without one. */
    change(before: Look, look: Look): void {
      if (sameLook(before, look)) return;
      if (!held) step(now);
      now = { ...now, photos: now.photos.map((photo) => (photo.id === now.current ? { ...photo, look } : photo)) };
    },
    /** Sets the looks of several photos in one step. */
    changeAll(looks: ReadonlyMap<number, Look>): void {
      if (looks.size === 0) return;
      step(now);
      now = { ...now, photos: now.photos.map((photo) => (looks.has(photo.id) ? { ...photo, look: looks.get(photo.id)! } : photo)) };
    },
    /** Sets what is wanted for all photos. */
    want(wish: Wish): void {
      if (sameWish(now.wish, wish)) return;
      if (!held) step(now);
      now = { ...now, wish };
    },
    hold(): void {
      held ??= now;
    },
    /** The movement was not meant: everything is as it was before `hold`. */
    drop(): void {
      if (held) now = held;
      held = null;
    },
    /** Ends a movement. One that led back to its start is no step. */
    settle(): void {
      const [before, after] = [held && lookOf(held, now.current), lookOf(now, now.current)];
      if (held && ((after && !(before && sameLook(before, after))) || !sameWish(held.wish, now.wish))) step(held);
      held = null;
    },
    undo(): void {
      if (held) return;
      const before = past.at(-1) ?? now;
      // What goes for all photos can be undone while looking at any of them.
      const seen = before.photos === now.photos || lookOf(before, now.current) !== lookOf(now, now.current);
      now = seen ? { ...before, current: now.current } : before;
      past = past.slice(0, -1);
    },
  };
}

export type Session = ReturnType<typeof createSession>;
