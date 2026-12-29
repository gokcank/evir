import { describe, expect, it, test } from 'vitest';
import { errorCode, ERRORS } from '../src/errors';
import { store, stored } from '../src/stored';

test('a stored photo stays readable after the original stops being so', async () => {
  const file = new File(['photo'], 'a.jpg', { type: 'image/jpeg' });
  store([file]);
  await stored(file);
  file.arrayBuffer = () => Promise.reject(new DOMException('changed', 'NotReadableError'));
  file.stream = () => { throw new DOMException('changed', 'NotReadableError'); };
  const copy = await stored(file);
  expect(await copy.text()).toBe('photo');
  expect(copy.type).toBe('image/jpeg');
});

test('a photo that cannot be copied does not hold back the next one', async () => {
  const [broken, fine] = [new File(['x'], 'x.jpg'), new File(['y'], 'y.jpg')];
  broken.stream = () => new ReadableStream({ start: (control) => control.error(new DOMException('gone', 'NotFoundError')) });
  store([broken, fine]);
  expect(await stored(broken)).toBe(broken);
  expect(await (await stored(fine)).text()).toBe('y');
});

test('a photo that was not stored is read directly', async () => {
  const file = new File(['z'], 'z.jpg');
  expect(await stored(file)).toBe(file);
});

describe('store', () => {
  it('opens all files at once, whatever the others are doing', () => {
    let opened = 0;
    const files = Array.from({ length: 5 }, () => {
      const file = new File(['photo'], 'a.jpg');
      file.stream = () => { opened++; return new ReadableStream(); }; // Never ends.
      return file;
    });
    store(files);
    expect(opened).toBe(5);
  });

  it('gives the same bytes and type back, and the file itself when it cannot be copied', async () => {
    const good = new File([new Uint8Array(200_000).map((_, i) => i % 251)], 'a.jpg', { type: 'image/jpeg' });
    const bad = new File(['photo'], 'b.jpg');
    bad.stream = () => new ReadableStream({ start: (control) => control.error(new Error('gone')) });
    const short = new File(['photo'], 'c.jpg');
    short.stream = () => new Blob(['ph']).stream();
    store([good, bad, short]);
    const copy = await stored(good);
    expect(copy).not.toBe(good);
    expect(copy.type).toBe('image/jpeg');
    expect(new Uint8Array(await copy.arrayBuffer())).toEqual(new Uint8Array(await good.arrayBuffer()));
    expect([await stored(bad), await stored(short)]).toEqual([bad, short]);
  });

  it('has its own words for a file that the phone took back', () => {
    expect(ERRORS[errorCode(new DOMException('no', 'NotReadableError'))]).toBe('errUnreadable');
    expect(ERRORS[errorCode(new Error('no'))]).toBe('errDamaged');
  });
});
