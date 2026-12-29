import { decode, release } from './convert/convert';
import { detectType, HEAD_BYTES } from './convert/detect';
import { ConvertError, type ErrorCode, type InputType } from './convert/types';
import type { Size } from './crop';
import { errorCode } from './errors';
import { LANGS, type Lang } from './i18n';
import { listDetails, type Detail } from './metadata/details';
import { readMetadata, type Metadata } from './metadata/metadata';
import { stored } from './stored';

/** What a chosen photo turned out to be. None of this changes while it is worked on. */
export interface Opened {
  file: File;
  /** Came through Android's file list. */
  original?: boolean;
  state: 'reading' | 'ready' | 'failed';
  error?: ErrorCode;
  type?: InputType;
  animated?: boolean;
  size?: Size;
  metadata?: Metadata | null;
  /** All that is written inside, for those who want to see every line. */
  details?: Record<Lang, Detail[]>;
}

/** Sharp enough for every screen; the photo itself can be far larger than a phone can keep open. */
const VIEW_SIDE = 1600;
/** Enough for the strip, and to stand in until the larger copy is there. */
const THUMB_SIDE = 320;
/** Going back to one of the last photos should not make anyone wait. */
const MOST_VIEWS = 4;

function copyOf(picture: HTMLCanvasElement, side: number): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const copy = document.createElement('canvas');
  copy.width = Math.max(1, Math.round(picture.width * scale));
  copy.height = Math.max(1, Math.round(picture.height * scale));
  const context = copy.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, copy.width, copy.height);
  return copy;
}

/** Opens photos and keeps small copies of them; the originals are only read again to make the new files. */
export function createPhotos(onChange: () => void) {
  const all = new Map<number, Opened & { thumb?: HTMLCanvasElement }>();
  /** The latest ones, the one used last at the end. */
  const views = new Map<number, HTMLCanvasElement>();
  let nextId = 1;
  let wanted = 0;
  let working: Promise<void> | null = null;

  function keepView(id: number, view: HTMLCanvasElement): void {
    views.set(id, view);
    for (const [old, picture] of views) {
      if (views.size <= MOST_VIEWS) break;
      release(picture);
      views.delete(old);
    }
  }

  async function read(id: number): Promise<void> {
    const photo = all.get(id)!;
    try {
      const content = await stored(photo.file);
      if (!photo.size) {
        const bytes = new Uint8Array(await content.arrayBuffer());
        const found = detectType(bytes.subarray(0, HEAD_BYTES));
        if (!found) throw new ConvertError(photo.file.size === 0 ? 'damaged' : 'unknown');
        photo.type = found.type;
        photo.animated = found.animated;
        photo.metadata = readMetadata(bytes, found.type);
        photo.details = Object.fromEntries(LANGS.map((lang) => [lang, listDetails(bytes, found.type, lang)])) as Record<Lang, Detail[]>;
      }
      const picture = await decode(content, photo.type!);
      if (all.get(id) === photo) {
        if (!photo.size) {
          photo.size = [picture.width, picture.height];
          photo.thumb ??= copyOf(picture, THUMB_SIDE);
        }
        if (id === wanted) keepView(id, copyOf(picture, VIEW_SIDE));
      }
      release(picture);
      photo.state = 'ready';
    } catch (error) {
      photo.state = 'failed';
      photo.error = errorCode(error);
    }
  }

  /** One at a time, the one on the screen first: several full-size photos at once can exhaust a phone's memory. */
  async function readAll(): Promise<void> {
    for (;;) {
      const current = all.get(wanted);
      const next = current && current.state !== 'failed' && !views.has(wanted)
        ? wanted : [...all].find(([, { state }]) => state === 'reading')?.[0];
      if (next === undefined) break;
      await read(next);
      onChange();
    }
  }

  function work(): void {
    working ??= readAll().finally(() => { working = null; });
  }

  return {
    add(files: readonly File[], original = false): number[] {
      return files.map((file) => {
        all.set(nextId, { file, original, state: 'reading' });
        return nextId++;
      });
    },
    /** Takes another copy of the same photo, one that still has its place. */
    replace(id: number, file: File): void {
      const { thumb } = all.get(id)!;
      const view = views.get(id);
      if (view) release(view);
      views.delete(id);
      all.set(id, { file, original: true, state: 'reading', thumb });
    },
    get: (id: number): Opened | undefined => all.get(id),
    thumb: (id: number) => all.get(id)?.thumb ?? null,
    /** The best copy there is at the moment. */
    view: (id: number) => views.get(id) ?? all.get(id)?.thumb ?? null,
    /** Asks for the copy that is large enough for the screen. */
    want(id: number): void {
      wanted = id;
      const view = views.get(id);
      if (view) {
        views.delete(id);
        views.set(id, view);
      }
      work();
    },
    /** Resolves when no photo is being opened. */
    idle: async (): Promise<void> => { await working; },
    retry(id: number): void {
      const photo = all.get(id);
      if (photo?.state !== 'failed') return;
      photo.state = 'reading';
      photo.error = undefined;
      work();
    },
    /** Lets go of everything. */
    clear(): void {
      for (const picture of views.values()) release(picture);
      for (const { thumb } of all.values()) if (thumb) release(thumb);
      views.clear();
      all.clear();
    },
  };
}

export type Photos = ReturnType<typeof createPhotos>;
