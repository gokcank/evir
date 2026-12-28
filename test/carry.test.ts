import { describe, expect, it } from 'vitest';
import { rememberSource, sortArrivals } from '../src/carry';

const file = (name: string, content = name) => new File([content], name, { lastModified: 1 });

describe('sortArrivals', () => {
  it('adds photos that are not here yet', () => {
    const [a, b] = [file('a.jpg'), file('b.jpg')];
    expect(sortArrivals([a], [a, b])).toEqual({ fresh: [b], newer: new Map() });
  });

  it('knows the same file chosen a second time, but not another one with its name', () => {
    expect(sortArrivals([file('a.jpg')], [file('a.jpg')]).fresh).toEqual([]);
    expect(sortArrivals([file('a.jpg')], [file('a.jpg', 'something else')]).fresh).toHaveLength(1);
  });

  it('puts a cleaned photo in the place of the one it was made from', () => {
    const photo = file('a.jpg');
    const first = rememberSource(file('a.jpg', 'x'), photo);
    const second = rememberSource(file('a.jpg', 'y'), photo);
    expect(sortArrivals([photo], [first]).newer.get(photo)).toBe(first);
    expect(sortArrivals([first], [second]).newer.get(first)).toBe(second);
    expect(sortArrivals([first], [first])).toEqual({ fresh: [], newer: new Map() });
    expect(sortArrivals([photo], [rememberSource(file('a.jpg', 'z'), second)]).newer.size).toBe(1);
  });
});
