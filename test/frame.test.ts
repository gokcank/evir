import { describe, expect, it } from 'vitest';
import { feedCrop, placeInFeed } from '../src/frame';
import { goalLimits } from '../src/goals';
import { fit } from '../src/convert/fit';
import { REMOVE_NOTHING } from '../src/metadata/metadata';
import { NO_ORDER } from '../src/prepare';
import { listWork, type Result, type Source } from '../src/report';

describe('feedCrop', () => {
  it('accepts everything from 3:4 to 1.91:1', () => {
    for (const size of [[3024, 4032], [1080, 1350], [1000, 1000], [4032, 3024], [1920, 1080], [1080, 566], [1200, 1601]] as [number, number][]) {
      expect(feedCrop(size), size.join('x')).toBeNull();
    }
  });
  it('names the part that is cut off', () => {
    expect(feedCrop([1080, 1920])).toBe('ends');
    expect(feedCrop([2400, 1080])).toBe('sides');
  });
});

describe('placeInFeed', () => {
  it('shows the whole photo in a shape that fits, without enlarging it', () => {
    for (const [width, height] of [[1080, 1920], [2160, 3840], [300, 900], [2400, 1080], [8000, 1000], [500, 100], [1, 3000], [3000, 1]] as [number, number][]) {
      const { canvas, photo } = placeInFeed([width, height], 1080);
      expect(feedCrop(canvas), `${width}x${height}`).toBeNull();
      expect(canvas[0]).toBeLessThanOrEqual(1080);
      expect(photo.width).toBeLessThanOrEqual(width);
      expect(photo.height).toBeLessThanOrEqual(height);
      expect(photo.x).toBeGreaterThanOrEqual(0);
      expect(photo.y).toBeGreaterThanOrEqual(0);
      expect(photo.x + photo.width).toBeLessThanOrEqual(canvas[0]);
      expect(photo.y + photo.height).toBeLessThanOrEqual(canvas[1]);
    }
    expect(placeInFeed([4000, 1200], 1080).canvas).toEqual([1080, 566]);
    expect(placeInFeed([1080, 1920], 1080)).toEqual({ canvas: [1080, 1440], photo: { x: 135, y: 0, width: 810, height: 1440 } });
  });
});

describe('Instagram goal', () => {
  it('limits the width, not the longest side', async () => {
    const encode = async () => ({ size: 1 });
    const limits = goalLimits('instagram', 1, 200);
    expect(await fit(3024, 4032, limits, encode)).toMatchObject({ width: 1080, height: 1440 });
    expect(await fit(800, 1000, limits, encode)).toMatchObject({ width: 800, height: 1000 });
  });

  it('reports added space and what will be cropped', () => {
    const source: Source = { type: 'jpeg', animated: false, size: [2160, 3840], metadata: null };
    const result: Result = {
      blob: new Blob(), format: 'jpg', size: [1080, 1440], recompressed: true, flattened: false, remove: REMOVE_NOTHING, metadata: null,
      framed: { x: 135, y: 0, width: 810, height: 1440, space: 'black' }, cropped: null,
    };
    const changes = listWork(source, result, null, NO_ORDER, 'tr');
    expect(changes.map(({ key }) => key)).toEqual(['repResized', 'repSpaceBlack', 'repCompressed', 'repUnreadable']);
    expect(changes[0]!.values!.to).toContain('810');
    expect(listWork(source, { ...result, size: [1080, 1920], framed: undefined, cropped: 'ends' }, null, NO_ORDER, 'tr').map(({ key }) => key)).toContain('noteCropEnds');
  });
});
