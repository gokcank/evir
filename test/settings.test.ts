import { describe, expect, it } from 'vitest';
import { langFromBrowser, parseSettings, pickPalette, resolveTheme } from '../src/settings';

const defaults = { lang: 'tr', palette: 'murekkep', mode: 'auto', goldOpened: false, fromFiles: false };

describe('settings', () => {
  it('falls back to the defaults for missing or damaged storage', () => {
    for (const raw of [null, '', '{', 'null', '7', '[]', '{"palette":"pink","mode":1,"lang":"de"}']) {
      expect(parseSettings(raw, 'tr')).toEqual(defaults);
    }
  });

  it('keeps valid stored values and lets them win over the browser language', () => {
    const stored = { lang: 'en', palette: 'cini', mode: 'dark', goldOpened: true, fromFiles: true };
    expect(parseSettings(JSON.stringify(stored), 'tr')).toEqual(stored);
  });

  it('uses Turkish only when it is the first browser language', () => {
    expect(langFromBrowser(['tr-TR', 'en'])).toBe('tr');
    expect(langFromBrowser(['en-US', 'tr'])).toBe('en');
    expect(langFromBrowser([])).toBe('en');
  });

  it('opens black + gold in dark once, then respects the chosen theme', () => {
    const first = pickPalette(parseSettings('{"mode":"light"}', 'tr'), 'altin');
    expect(first.mode).toBe('dark');
    const again = pickPalette(pickPalette({ ...first, mode: 'light' }, 'erik'), 'altin');
    expect(again).toMatchObject({ palette: 'altin', mode: 'light' });
  });

  it('follows the system only in auto mode', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });
});
