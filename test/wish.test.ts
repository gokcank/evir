import { describe, expect, it } from 'vitest';
import { withPreset, type Preset, type Size } from '../src/crop';
import { editedSize } from '../src/edit';
import { feedCrop } from '../src/frame';
import { startLook, toEdit, withAngle } from '../src/look';
import { paperCrop } from '../src/print';
import { NO_ORDER, staysAsIs } from '../src/prepare';
import { adviseCrop, isUsable, orderFor, START_WISH, type Wish } from '../src/wish';

const wish = (parts: Partial<Wish>): Wish => ({ ...START_WISH, ...parts });
const WIDE: Size = [4000, 3000];

describe('orderFor', () => {
  it('asks for nothing when nothing was chosen', () => {
    expect(orderFor(START_WISH, WIDE, null, 1)).toEqual({ ...NO_ORDER, edit: toEdit(startLook(WIDE)) });
    expect(staysAsIs({ type: 'jpeg', animated: false, size: [...WIDE], metadata: null }, orderFor(START_WISH, WIDE, null, 1))).toBe(true);
  });

  it('turns every purpose into a format and limits', () => {
    const order = (parts: Partial<Wish>, photos = 1) => orderFor(wish(parts), WIDE, null, photos);
    expect(order({ purpose: 'whatsapp' })).toMatchObject({ format: 'jpg', limits: { maxSide: 2048 }, feed: null, paper: null });
    expect(order({ purpose: 'email' }, 20)).toMatchObject({ format: 'jpg', limits: { maxBytes: 500_000 } });
    expect(order({ purpose: 'form', kb: '150' })).toMatchObject({ format: 'jpg', limits: { maxBytes: 150_000 } });
    expect(order({ purpose: 'website', format: 'png' })).toMatchObject({ format: 'webp', limits: { maxSide: 1920 } });
    expect(order({ purpose: 'website', web: 'jpg' })).toMatchObject({ format: 'jpg' });
    expect(order({ purpose: 'print', paper: 'a4' })).toMatchObject({ format: 'jpg', limits: {}, paper: 'a4' });
    expect(order({ purpose: 'instagram', space: 'black' })).toMatchObject({ limits: { maxWidth: 1080 }, feed: { space: null } });
    expect(order({ purpose: 'instagram', addSpace: true, space: 'black' })).toMatchObject({ feed: { space: 'black' } });
    expect(order({ purpose: 'format', format: 'avif', addSpace: true })).toMatchObject({ format: 'avif', limits: {}, feed: null, paper: null });
  });

  it('passes on the size on paper that a photo was cut to', () => {
    const cut = (preset: Preset, parts: Partial<Wish> = {}) => orderFor(wish(parts), WIDE, withPreset(WIDE, startLook(WIDE), preset), 1);
    expect(cut('10x15').print).toEqual([15, 10]);
    expect(cut('id').print).toEqual([5, 6]);
    expect(cut('cm:4.5x6').print).toEqual([4.5, 6]);
    expect(cut('post').print).toBeNull();
    expect(cut('us').limits).toEqual({ maxSide: 1200 });
    expect(cut('us', { purpose: 'form', kb: '240' }).limits).toEqual({ maxBytes: 240_000, maxSide: 1200 });
    expect(cut('id', { purpose: 'print' }).paper).toBeNull();
    expect(cut('13x18', { purpose: 'print' }).paper).toBe('10x15');
  });

  it('knows when the KB cannot be used', () => {
    expect(['', '5', '12a', '99999999'].map((kb) => isUsable(wish({ purpose: 'form', kb })))).toEqual([false, false, false, false]);
    expect(isUsable(wish({ purpose: 'form', kb: ' 200 ' }))).toBe(true);
    expect(isUsable(wish({ purpose: 'email', kb: '' }))).toBe(true);
  });
});

describe('adviseCrop', () => {
  it('leaves a photo for a document alone', () => {
    expect(adviseCrop('en', wish({ purpose: 'print' }), WIDE, withPreset(WIDE, startLook(WIDE), 'id'))).toBeNull();
  });

  const advise = (parts: Partial<Wish>, size: Size, look = startLook(size)) => adviseCrop('en', wish(parts), size, look)?.preset ?? null;

  it('speaks up only where a cut helps', () => {
    const feed = { purpose: 'instagram' } as const;
    expect(advise(feed, WIDE)).toBe('post');
    expect(advise(feed, [3000, 1000])).toBe('post');
    expect(advise(feed, [3000, 4000])).toBeNull();
    expect(advise(feed, [2400, 3000])).toBeNull();
    expect(advise(feed, [1080, 2400])).toBe('tallPost');
    expect(advise({ ...feed, addSpace: true }, [1080, 2400])).toBeNull();
    expect(advise({ ...feed, addSpace: true }, WIDE)).toBe('post');
    for (const purpose of ['same', 'whatsapp', 'email', 'form', 'website', 'format'] as const) expect(advise({ purpose }, WIDE)).toBeNull();
    expect(advise({ purpose: 'print', paper: '10x15' }, WIDE)).toBe('10x15');
    expect(advise({ purpose: 'print', paper: '10x15' }, [3000, 2000])).toBeNull();
  });

  it('is content once its advice was taken, straightened or not', () => {
    for (const size of [WIDE, [1080, 2400], [3000, 1000], [517, 1033]] as Size[]) {
      for (const parts of [{ purpose: 'instagram' }, { purpose: 'print', paper: 'a4' }, { purpose: 'print', paper: '13x18' }] as Partial<Wish>[]) {
        for (const angle of [0, 7]) {
          const look = withAngle(startLook(size), angle);
          const preset = advise(parts, size, look);
          if (!preset) continue;
          const cut = withPreset(size, look, preset);
          expect(advise(parts, size, cut), JSON.stringify({ size, parts, angle })).toBeNull();
          const pixels = editedSize(size, toEdit(cut));
          expect(parts.paper ? paperCrop(pixels, parts.paper) : feedCrop(pixels)).toBeNull();
        }
      }
    }
    const square = withPreset(WIDE, startLook(WIDE), 'profile');
    expect(advise({ purpose: 'instagram' }, WIDE, square)).toBeNull();
  });
});
