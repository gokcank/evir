import type { Lang } from '../i18n';
import type { Metadata } from './exif';

/** The time as it was on the camera, without moving it to the viewer's time zone. */
export function formatDate(date: string, lang: Lang): string {
  const [year, month, day, hour, minute] = date.split(/[: ]/).map(Number) as [number, number, number, number, number];
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'tr', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
    .format(Date.UTC(year, month - 1, day, hour, minute)).replaceAll(' ', '\u00a0');
}

export function cameraName({ make, model }: Pick<Metadata, 'make' | 'model'>): string {
  if (!make || !model) return model ?? make ?? '';
  return model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
}

export function formatPlace(location: NonNullable<Metadata['location']>, lang: Lang): string {
  if (location === 'named') return '';
  const format = new Intl.NumberFormat(lang, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return `${format.format(location.latitude)} / ${format.format(location.longitude)}`;
}
