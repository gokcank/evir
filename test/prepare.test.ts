import { describe, expect, it } from 'vitest';
import type { InputType } from '../src/convert/types';
import { NO_EDIT } from '../src/edit';
import {
  addDetails, CATEGORIES, cleanFile, contents, detailsToCarry, isGone, readMetadata, REMOVE_ALL, REMOVE_NOTHING, type Remove,
} from '../src/metadata/metadata';
import { keepsPicture, NO_ORDER, prepare, prepareEach, savedAs, staysAsIs, type Order, type Outcome } from '../src/prepare';
import type { Result, Source } from '../src/report';
import photoAvif from './fixtures/photo.avif?inline';
import photoHeic from './fixtures/photo.heic?inline';
import photoJpg from './fixtures/photo.jpg?inline';
import photoPng from './fixtures/photo.png?inline';
import photoWebp from './fixtures/photo.webp?inline';

const load = (url: string) => Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
const files: Partial<Record<InputType, Uint8Array<ArrayBuffer>>> = {
  jpeg: load(photoJpg), png: load(photoPng), webp: load(photoWebp), heic: load(photoHeic), avif: load(photoAvif),
};
/** As it comes from the browser, without any details. */
const EMPTY = cleanFile(files.png!, 'png', null);
const SIZE: [number, number] = [30, 20];
const source = (type: InputType, rest: Partial<Source> = {}): Source =>
  ({ type, animated: false, size: SIZE, metadata: files[type] ? readMetadata(files[type], type) : null, ...rest });
const order = (parts: Partial<Order>): Order => ({ ...NO_ORDER, ...parts });
const only = (...parts: (keyof Remove)[]): Remove => ({ ...REMOVE_NOTHING, ...Object.fromEntries(parts.map((part) => [part, true])) });
/** Every choice the user can make, from nothing to everything. */
const CHOICES = Array.from({ length: 16 }, (_, bits) => only(...CATEGORIES.filter((_part, i) => bits & (1 << i))));
const signal = new AbortController().signal;

describe('a photo with other light', () => {
  const lit = order({ edit: { ...NO_EDIT, light: { brightness: 10, contrast: 0, vibrance: 0 } } });

  it('needs a new picture, in the type it can be written in', () => {
    expect([staysAsIs(source('jpeg'), lit), keepsPicture(source('jpeg'), lit)]).toEqual([false, false]);
    expect((['jpeg', 'heic', 'png', 'svg'] as const).map((type) => savedAs(source(type), lit))).toEqual(['jpg', 'jpg', 'png', 'png']);
  });
});

describe('details of a newly made file', () => {
  it.each(Object.keys(files) as InputType[])('leave out exactly what was chosen, from %s', (type) => {
    const found = readMetadata(files[type]!, type)!;
    for (const edited of [false, true]) {
      for (const remove of CHOICES) {
        for (const carried of detailsToCarry(files[type]!, type, found, SIZE, { remove, edited })) {
          const left = readMetadata(addDetails(EMPTY, 'png', carried), 'png')!;
          expect(isGone(left, remove), JSON.stringify(remove)).toBe(true);
        }
        const best = readMetadata(addDetails(EMPTY, 'png', detailsToCarry(files[type]!, type, found, SIZE, { remove, edited })[0]!), 'png')!;
        expect(contents(best)).toMatchObject({ location: !remove.location, date: !remove.date, camera: !remove.camera });
        // The only setting in these files is a serial number, which gives the camera away.
        expect(best.settings, JSON.stringify(remove)).toBe(!remove.other && !remove.camera);
        expect(best.orientation).toBe(1);
      }
    }
  });

  it('counts a file that cannot be read as not cleaned', () => {
    expect(isGone(null, only('date'))).toBe(false);
    expect(isGone(null, REMOVE_NOTHING)).toBe(true);
  });
});

describe('staysAsIs', () => {
  it('is true when nothing was asked for or nothing is there to remove', () => {
    for (const type of ['jpeg', 'heic', 'gif'] as const) expect(staysAsIs(source(type), NO_ORDER)).toBe(true);
    const empty = { orientation: 1, settings: false, other: false };
    expect(staysAsIs(source('heic', { metadata: empty }), order({ remove: REMOVE_ALL }))).toBe(true);
    expect(staysAsIs(source('gif'), order({ remove: REMOVE_ALL }))).toBe(false); // It could not be read.
  });

  it('is false for everything that needs a new file', () => {
    expect(staysAsIs(source('jpeg'), order({ remove: only('date') }))).toBe(false);
    expect(staysAsIs(source('jpeg', { metadata: null }), order({ remove: only('date') }))).toBe(false);
    expect(staysAsIs(source('jpeg'), order({ edit: { ...NO_EDIT, turns: 1 } }))).toBe(false);
    expect(staysAsIs(source('jpeg'), order({ format: 'jpg' }))).toBe(false);
    expect(staysAsIs(source('jpeg'), order({ limits: { maxSide: 10 } }))).toBe(false);
  });

  it('names the format before anything is made', () => {
    expect(savedAs(source('heic'), NO_ORDER)).toBe('jpg');
    expect(savedAs(source('webp'), NO_ORDER)).toBe('webp');
    expect(savedAs(source('webp'), order({ format: 'png' }))).toBe('png');
  });
});

// There is no canvas here, so whatever succeeds has not touched the picture.
describe('removing details only', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('leaves the picture of a %s as it is', async (type) => {
    const clean = await prepare(new Blob([files[type]!]), source(type), order({ remove: REMOVE_ALL }), signal);
    for (const remove of CHOICES.slice(1)) {
      const result = await prepare(new Blob([files[type]!]), source(type), order({ remove }), signal);
      expect(result.recompressed).toBe(false);
      expect(contents(result.metadata!)).toMatchObject({ location: !remove.location, date: !remove.date, camera: !remove.camera });
      // The same file once everything is gone from both.
      const again = await prepare(result.blob, { ...source(type), metadata: result.metadata }, order({ remove: REMOVE_ALL }), signal);
      expect(new Uint8Array(await again.blob.arrayBuffer())).toEqual(new Uint8Array(await clean.blob.arrayBuffer()));
    }
  });

  it('keeps a moving picture and the turning mark', async () => {
    const result = await prepare(new Blob([files.jpeg!]), source('jpeg', { animated: true }), order({ remove: only('location') }), signal);
    expect(result).toMatchObject({ recompressed: false, metadata: { orientation: 6 } });
  });

  it('makes a new picture from formats that cannot be taken apart', async () => {
    for (const type of ['heic', 'avif'] as const) {
      await expect(prepare(new Blob([files[type]!]), source(type), order({ remove: only('location') }), signal)).rejects.toThrow();
    }
  });
});

describe('a photo that already has the shape of its print', () => {
  const print = [15, 10] as const;

  it('only gets its size written in, where the type can hold it', async () => {
    for (const type of ['jpeg', 'png'] as const) {
      expect(staysAsIs(source(type), order({ print }))).toBe(false);
      const result = await prepare(new Blob([files[type]!]), source(type), order({ print }), signal);
      expect(result).toMatchObject({ sized: true, recompressed: false, metadata: source(type).metadata });
    }
    expect(staysAsIs(source('webp'), order({ print }))).toBe(true);
  });

  it('says nothing about a size that does not fit', async () => {
    const result = await prepare(new Blob([files.jpeg!]), source('jpeg'), order({ print: [10, 10] }), signal);
    expect(result.sized).toBeUndefined();
  });
});

describe('prepareEach', () => {
  const result = { recompressed: true } as Result;
  const photos = ['a', 'b', 'c', 'd'].map((name) => ({ name, file: new Blob([name]), source: source('jpeg') }));
  type Photo = (typeof photos)[number];
  const asks = order({ format: 'jpg' });

  function run(make: typeof prepare, orderFor: (photo: Photo) => Order = () => asks, stop = new AbortController()) {
    const log: string[] = [];
    const outcomes: Record<string, Outcome> = {};
    const done = prepareEach(photos, orderFor, stop.signal, {
      onStart: ({ name }) => { log.push(`+${name}`); },
      onEnd: ({ name }, outcome) => { log.push(`-${name}`); outcomes[name] = outcome; },
    }, make);
    return done.then(() => ({ log: log.join(''), outcomes }));
  }

  it('never has two at a time and always starts from the original', async () => {
    let busy = 0;
    const seen: Blob[] = [];
    const { log } = await run(async (file) => {
      expect(++busy).toBe(1);
      seen.push(file);
      await new Promise((resolve) => { setTimeout(resolve, 2); });
      busy--;
      return result;
    });
    expect(log).toBe('+a-a+b-b+c-c+d-d');
    expect(seen).toEqual(photos.map(({ file }) => file));
  });

  it('goes on after one that fails and leaves out those without a wish', async () => {
    const wrong = new Error('no');
    const { outcomes } = await run(async (file) => {
      if (file === photos[1]!.file) throw wrong;
      return result;
    }, ({ name }) => (name === 'c' ? NO_ORDER : asks));
    expect(outcomes).toEqual({ a: { state: 'made', result }, b: { state: 'failed', error: wrong }, c: { state: 'same' }, d: { state: 'made', result } });
  });

  it('keeps what was finished before a stop', async () => {
    const stop = new AbortController();
    const { log, outcomes } = await run(async (file) => {
      if (file === photos[2]!.file) { stop.abort(); throw stop.signal.reason; }
      return result;
    }, undefined, stop);
    expect(log).toBe('+a-a+b-b+c');
    expect(Object.keys(outcomes)).toEqual(['a', 'b']);
  });
});
