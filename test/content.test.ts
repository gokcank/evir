import { describe, expect, it } from 'vitest';
import html from '../index.html?raw';
import css from '../src/palettes.css?raw';
import { GOALS } from '../src/goals';
import { messages, type MessageKey } from '../src/i18n';
import { PALETTES, STORAGE_KEY } from '../src/settings';

const luminance = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const PAIRS = [
  ['text', 'bg'], ['text', 'surface'], ['muted', 'bg'], ['muted', 'surface'],
  ['primary', 'bg'], ['primary', 'surface'], ['on-primary', 'primary'], ['on-accent', 'accent'],
  ['on-hero', 'hero'], ['warn', 'surface'], ['danger', 'surface'],
] as const;

describe('palettes', () => {
  for (const palette of PALETTES) {
    for (const theme of ['light', 'dark']) {
      it(`${palette} ${theme} is readable (WCAG AA, 4.5:1)`, () => {
        const block = css.split(`[data-palette="${palette}"][data-theme="${theme}"] {`)[1]?.split('}')[0] ?? '';
        const tokens = Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]!]));
        for (const [fg, bg] of PAIRS) {
          expect(contrast(tokens[fg]!, tokens[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});

describe('page', () => {
  it('has non-empty text in both languages for every key it uses', () => {
    const keys = [...html.matchAll(/data-i18n(?:-label)?="(\w+)"/g)].map((m) => m[1] as MessageKey);
    expect(keys.length).toBeGreaterThan(15);
    for (const key of keys) {
      expect(messages.tr[key], `tr ${key}`).toBeTruthy();
      expect(messages.en[key], `en ${key}`).toBeTruthy();
    }
  });

  it('has the same gaps to fill in both languages', () => {
    const gaps = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const key of Object.keys(messages.tr) as MessageKey[]) {
      expect(gaps(messages.en[key]), key).toEqual(gaps(messages.tr[key]));
    }
  });

  it('offers every goal', () => {
    for (const goal of GOALS) expect(html).toContain(`name="purpose" value="${goal}"`);
  });

  it('has no text that nothing uses', () => {
    const code = html + Object.values(import.meta.glob<string>(['../src/**/*.ts', '!../src/i18n.ts', '../tools/*.ts'], { query: '?raw', import: 'default', eager: true })).join();
    const unused = Object.keys(messages.tr).filter((key) => !new RegExp(`['".]${key}\\b`).test(code));
    expect(unused).toEqual([]);
  });

  it('offers every palette and reads the same storage key as the app', () => {
    for (const palette of PALETTES) expect(html).toContain(`name="palette" value="${palette}"`);
    expect(html).toContain(`'${STORAGE_KEY}'`);
  });
});
