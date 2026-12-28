import { expect, test } from 'vitest';
import { store, stored } from '../src/stored';

test('a stored photo stays readable after the original stops being so', async () => {
  const file = new File(['photo'], 'a.jpg', { type: 'image/jpeg' });
  store([file]);
  await stored(file);
  file.arrayBuffer = () => Promise.reject(new DOMException('changed', 'NotReadableError'));
  const copy = await stored(file);
  expect(await copy.text()).toBe('photo');
  expect(copy.type).toBe('image/jpeg');
});

test('a photo that cannot be copied does not hold back the next one', async () => {
  const [broken, fine] = [new File(['x'], 'x.jpg'), new File(['y'], 'y.jpg')];
  broken.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
  store([broken, fine]);
  expect(await stored(broken)).toBe(broken);
  expect(await (await stored(fine)).text()).toBe('y');
});

test('a photo that was not stored is read directly', async () => {
  const file = new File(['z'], 'z.jpg');
  expect(await stored(file)).toBe(file);
});
