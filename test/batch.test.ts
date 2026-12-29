import { describe, expect, it } from 'vitest';
import { createBatch, isMade, type Job } from '../src/batch';
import { withPreset, withTurn, type Size } from '../src/crop';
import { startLook, withAngle, withMirror, type Look } from '../src/look';
import { REMOVE_ALL } from '../src/metadata/metadata';
import type { prepare } from '../src/prepare';
import { listWork, type Result, type Source } from '../src/report';
import { orderFor, START_WISH, type Wish } from '../src/wish';

const SIZE: Size = [4000, 3000];
const source: Source = { type: 'jpeg', animated: false, size: [...SIZE], metadata: null };
const files = [1, 2, 3].map((n) => new File([`photo ${n}`], `${n}.jpg`));
const job = (id: number, wish: Partial<Wish>, look: Look | null = null, file = files[id - 1]!): Job =>
  ({ id, file, source, look, order: orderFor({ ...START_WISH, ...wish }, SIZE, look, 3) });
const result = (parts: Partial<Result> = {}): Result => ({
  blob: new Blob(['new']), format: 'jpg', size: [...SIZE], recompressed: true, flattened: false, remove: REMOVE_ALL, metadata: null, ...parts,
});
const go = new AbortController().signal;

describe('createBatch', () => {
  const start = (fails: () => boolean = () => false) => {
    const made: string[] = [];
    const make: typeof prepare = async (file) => {
      const name = await file.text();
      if (fails()) throw new Error('no');
      made.push(name.slice(-1));
      return result();
    };
    return { made, batch: createBatch(make) };
  };
  const turned = withTurn(SIZE, startLook(SIZE), true) as Look;

  it('makes only what changed since the last time', async () => {
    const { made, batch } = start();
    const first = [job(1, { purpose: 'whatsapp' }), job(2, { purpose: 'whatsapp' }), job(3, { purpose: 'whatsapp' })];
    await batch.run(first, go, () => undefined);
    expect([made.join(''), batch.left(first).length]).toEqual(['123', 0]);
    const second = [first[0]!, job(2, { purpose: 'whatsapp' }, turned), first[2]!];
    expect(batch.left(second).map(({ id }) => id)).toEqual([2]);
    await batch.run(second, go, () => undefined);
    expect(made.join('')).toBe('1232');
    expect(batch.results(second).every(isMade)).toBe(true);
    expect(batch.left([job(1, { purpose: 'email' })])).toHaveLength(1);
    expect(batch.left([job(1, { purpose: 'whatsapp' }, null, files[2]!)])).toHaveLength(1);
    batch.clear();
    expect(batch.left(second)).toHaveLength(3);
  });

  it('makes no new file for a photo without a change', async () => {
    const { made, batch } = start();
    const jobs = [job(1, {}), job(2, {}, turned), job(3, {}, startLook(SIZE) as Look)];
    await batch.run(jobs, go, () => undefined);
    expect(made.join('')).toBe('2');
    expect(batch.results(jobs).map(({ outcome }) => outcome.state)).toEqual(['same', 'made', 'same']);
  });

  it('keeps what was ready before a stop and goes on from there', async () => {
    const { made, batch } = start();
    const jobs = [1, 2, 3].map((id) => job(id, { purpose: 'whatsapp' }));
    const stop = new AbortController();
    let ended = 0;
    await batch.run(jobs, stop.signal, () => { if (++ended === 2) stop.abort(); });
    expect([made.join(''), batch.left(jobs).map(({ id }) => id)]).toEqual(['12', [3]]);
    await batch.run(jobs, go, () => undefined);
    expect(made.join('')).toBe('123');
  });

  it('tries one that failed again', async () => {
    let broken = true;
    const { batch } = start(() => broken);
    const jobs = [job(1, { purpose: 'whatsapp' })];
    await batch.run(jobs, go, () => undefined);
    expect([batch.results(jobs)[0]!.outcome.state, batch.left(jobs).length]).toEqual(['failed', 1]);
    broken = false;
    await batch.run(jobs, go, () => undefined);
    expect(batch.results(jobs)[0]!.outcome.state).toBe('made');
  });
});

describe('listWork', () => {
  const keys = (look: Look | null, wish: Partial<Wish>, parts: Partial<Result> = {}, from: Source = source) =>
    listWork(from, result(parts), look, orderFor({ ...START_WISH, ...wish }, SIZE, look, 1), 'tr');
  const names = (...args: Parameters<typeof keys>) => keys(...args).map(({ key }) => key);

  it('names every single thing that was done, once', () => {
    const plain = startLook(SIZE) as Look;
    const square = { ...plain, ...withPreset(SIZE, plain, 'profile') } as Look;
    expect(names(square, {}, { size: [3000, 3000] })).toEqual(['repCropped', 'presetProfile', 'repSavedAgain', 'repUnreadable']);
    const slanted = withMirror(SIZE, withAngle(plain, 5));
    expect(names(slanted, {}, { size: [3300, 2400] })).toEqual(expect.arrayContaining(['repStraightened', 'repMirrored']));
    expect(names(slanted, {})).not.toContain('repCropped');
    expect(names({ ...plain, ...withTurn(SIZE, plain, true) } as Look, {}, { size: [3000, 4000] })).toEqual(['repTurnedRight', 'repSameSize', 'repSavedAgain', 'repUnreadable']);
  });

  it('tells a smaller picture from a cut one', () => {
    const plain = startLook(SIZE) as Look;
    const square = { ...plain, ...withPreset(SIZE, plain, 'profile') } as Look;
    const found = keys(square, { purpose: 'whatsapp' }, { size: [2048, 2048] });
    expect(found.find(({ key }) => key === 'repCropped')!.values).toMatchObject({ from: '4000\u00a0×\u00a03000', to: '3000\u00a0×\u00a03000' });
    expect(found.find(({ key }) => key === 'repResized')!.values).toMatchObject({ from: '3000\u00a0×\u00a03000', to: '2048\u00a0×\u00a02048' });
    expect(found.map(({ key }) => key)).toContain('repCompressed');
    expect(names(null, { purpose: 'form', kb: '20' }, { size: [400, 300] })).toContain('noteSmall');
  });

  it('says so when the picture is the same, and puts a place that stayed first', () => {
    const place = { location: { latitude: 41, longitude: 29 } } as unknown as Source['metadata'];
    const found = names(null, { remove: { ...REMOVE_ALL, location: false } }, { recompressed: false, metadata: place }, { ...source, metadata: place });
    expect(found.slice(0, 2)).toEqual(['repLocationKept', 'repUntouched']);
    expect(found).not.toContain('repSavedAgain');
  });
});
