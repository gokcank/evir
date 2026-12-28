import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import './palettes.css';
import './style.css';
import { initClean } from './clean';
import { initCrop } from './crop-view';
import { initFiles } from './files';
import { messages, type MessageKey } from './i18n';
import { renderIcons } from './icons';
import { currentPage, initPages } from './pages';
import { initPick } from './pick';
import { initOffline } from './offline';
import { initShare } from './share';
import { store } from './stored';
import {
  langFromBrowser, parseSettings, pickPalette, resolveTheme, STORAGE_KEY,
  type Mode, type Palette, type Settings,
} from './settings';
import { openWindow } from './windows';

const root = document.documentElement;
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sheet = byId<HTMLDialogElement>('appearance');

function load(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // Storage can be blocked; the page still works without memory.
  }
}

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Same as above.
  }
}

let settings: Settings = parseSettings(load(), langFromBrowser(navigator.languages));

const pages = initPages(() => render());
const files = initFiles(() => settings.lang);
const clean = initClean(() => settings.lang, (photos) => {
  pages.open('convert');
  files.carry(photos);
});
byId('to-clean').addEventListener('click', () => clean.carry(files.photos()));
const crop = initCrop(() => settings.lang, {
  convert(file) {
    pages.open('convert');
    files.carry([file]);
  },
  clean(file) {
    pages.open('meta');
    clean.carry([file]);
  },
});
initPick((picked, origin) => {
  const chosen = [...picked];
  store(chosen);
  if (currentPage() === 'meta') return clean.add(chosen, origin === 'original');
  if (currentPage() === 'crop') return crop.open(chosen);
  if (origin === 'dropped') pages.open('convert');
  files.add(chosen);
});

function render(): void {
  const text = messages[settings.lang];
  const theme = resolveTheme(settings.mode, systemDark.matches);
  root.lang = settings.lang;
  root.dataset.palette = settings.palette;
  root.dataset.theme = theme;
  document.title = { home: text.title, tools: text.titleTools, convert: text.titleConvert, meta: text.titleMeta, crop: text.titleCrop }[currentPage()];
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(root).getPropertyValue('--bg').trim();
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.textContent = text[el.dataset.i18n as MessageKey];
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    el.setAttribute('aria-label', text[el.dataset.i18nLabel as MessageKey]);
  }
  for (const el of document.querySelectorAll<HTMLElement>('.swatch')) el.dataset.theme = theme;
  for (const el of document.querySelectorAll<HTMLElement>('#lang [data-lang]')) {
    el.classList.toggle('current', el.dataset.lang === settings.lang);
  }
  for (const input of sheet.querySelectorAll('input')) {
    input.checked = input.value === (input.name === 'mode' ? settings.mode : settings.palette);
  }
  files.render();
  clean.render();
  crop.render();
}

function update(next: Settings): void {
  settings = next;
  save();
  render();
}

renderIcons(document);
initShare();
render();
systemDark.addEventListener('change', render);

initOffline(() => {
  for (const el of document.querySelectorAll<HTMLElement>('.promise')) el.dataset.i18n = 'offline' satisfies MessageKey;
  for (const el of document.querySelectorAll<HTMLElement>('.promise-hint')) el.dataset.i18n = 'privacy' satisfies MessageKey;
  render();
});

byId('lang').addEventListener('click', () => {
  update({ ...settings, lang: settings.lang === 'tr' ? 'en' : 'tr' });
});
byId('open-appearance').addEventListener('click', () => openWindow(sheet));
byId('close-appearance').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (event) => {
  if (event.target === sheet) sheet.close(); // A click on the backdrop lands on the dialog itself.
});
sheet.addEventListener('change', (event) => {
  const { name, value } = event.target as HTMLInputElement;
  update(name === 'mode'
    ? { ...settings, mode: value as Mode }
    : pickPalette(settings, value as Palette));
});
