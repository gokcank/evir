import { describe, expect, it } from 'vitest';
import { startLook, withAngle } from '../src/look';
import { createSession } from '../src/session';
import { START_WISH } from '../src/wish';

const start = startLook([400, 300]);
const tilt = (angle: number) => withAngle(start, angle);

function begin(...ids: number[]) {
  const session = createSession();
  session.open(ids);
  const set = (angle: number) => session.change(session.look() ?? start, tilt(angle));
  const angles = () => session.state().photos.map(({ look }) => look?.angle ?? null);
  return { session, set, angles };
}

describe('undo', () => {
  it('goes back one step at a time to the beginning', () => {
    const { session, set, angles } = begin(1);
    set(1); set(2); set(2);
    expect(session.canUndo()).toBe(true);
    session.undo();
    expect(angles()).toEqual([1]);
    session.undo();
    expect(angles()).toEqual([null]);
    expect(session.canUndo()).toBe(false);
    session.undo();
    expect(angles()).toEqual([null]);
  });

  it('takes a whole movement back at once, and forgets one that led nowhere', () => {
    const { session, set, angles } = begin(1);
    session.hold(); set(1); set(2); set(3);
    session.undo();
    expect(angles()).toEqual([3]); // Not in the middle of a movement.
    session.settle();
    session.undo();
    expect(angles()).toEqual([null]);
    set(5);
    session.hold(); set(6); set(5); session.settle();
    session.hold(); session.settle();
    session.undo();
    expect(session.canUndo()).toBe(false);
  });

  it('forgets a movement that was not meant', () => {
    const { session, set, angles } = begin(1);
    set(5);
    session.hold(); set(1); set(2); session.drop();
    expect(angles()).toEqual([5]);
    session.undo();
    expect([angles(), session.canUndo()]).toEqual([[null], false]);
  });

  it('shows the photo whose change it takes back', () => {
    const { session, set, angles } = begin(1, 2);
    set(1); session.select(2); set(2); session.select(1);
    session.undo();
    expect([session.state().current, angles()]).toEqual([2, [1, null]]);
    session.undo();
    expect([session.state().current, angles()]).toEqual([1, [null, null]]);
  });

  it('takes a change to all photos back at once, without leaving the one on the screen', () => {
    const { session, set, angles } = begin(1, 2, 3);
    set(5); session.changeAll(new Map([[2, tilt(5)], [3, tilt(5)]]));
    expect(angles()).toEqual([5, 5, 5]);
    session.select(3); set(7);
    session.undo();
    session.undo();
    expect([session.state().current, angles()]).toEqual([3, [5, null, null]]);
    session.undo();
    expect([session.state().current, angles(), session.canUndo()]).toEqual([1, [null, null, null], false]);
    session.changeAll(new Map());
    expect(session.canUndo()).toBe(false);
  });

  it('brings a removed photo back to its place', () => {
    const { session, set, angles } = begin(1, 2, 3);
    session.select(2); set(4); session.remove(2);
    expect(session.state()).toMatchObject({ current: 3, photos: [{ id: 1 }, { id: 3 }] });
    session.undo();
    expect([session.state().current, angles()]).toEqual([2, [null, 4, null]]);
    session.remove(3);
    expect(session.state().current).toBe(2);
    session.select(2); session.remove(2); session.remove(1);
    expect(session.state()).toEqual({ photos: [], current: 0, wish: START_WISH });
  });

  it('never drops photos that were added later', () => {
    const { session, set, angles } = begin(1);
    set(1); session.add([2, 3]);
    expect(session.state().current).toBe(2);
    session.undo();
    expect(angles()).toEqual([null, null, null]);
  });

  it('starts over with new photos and does not grow without end', () => {
    const { session, set } = begin(1);
    for (let i = 0; i < 300; i++) set((i % 100) / 10);
    let steps = 0;
    while (session.canUndo()) { session.undo(); steps++; }
    expect(steps).toBe(100);
    set(1); session.open([7]);
    expect([session.canUndo(), session.state()]).toEqual([false, { photos: [{ id: 7, look: null }], current: 7, wish: START_WISH }]);
  });
});

describe('what goes for all photos', () => {
  const kb = (value: string) => ({ ...START_WISH, purpose: 'form' as const, kb: value });

  it('is undone without leaving the photo on the screen', () => {
    const { session, set, angles } = begin(1, 2);
    set(5);
    session.want(kb('300'));
    session.select(2);
    session.undo();
    expect([session.wish().purpose, session.state().current, angles()]).toEqual(['same', 2, [5, null]]);
    session.undo();
    expect([session.state().current, angles(), session.canUndo()]).toEqual([1, [null, null], false]);
  });

  it('counts typing as one step and the same choice as none', () => {
    const { session } = begin(1);
    session.want({ ...START_WISH });
    expect(session.canUndo()).toBe(false);
    session.want(kb('200'));
    session.hold(); session.want(kb('2')); session.want(kb('25')); session.want(kb('250')); session.settle();
    session.undo();
    expect(session.wish()).toMatchObject({ purpose: 'form', kb: '200' });
  });

  it('stays when photos come and go, and starts over with new ones', () => {
    const { session } = begin(1);
    session.want(kb('300'));
    session.add([2]);
    session.remove(1);
    expect(session.wish().kb).toBe('300');
    session.undo();
    session.undo();
    expect([session.wish().purpose, session.state().photos.length]).toEqual(['same', 2]);
    session.want(kb('300'));
    session.open([3]);
    expect(session.wish()).toEqual(START_WISH);
  });
});
