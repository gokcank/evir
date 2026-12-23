export const LANGS = ['tr', 'en'] as const;
export type Lang = (typeof LANGS)[number];

const tr = {
  title: 'Evir: fotoğrafını gideceği yere göre hazırla',
  tagline: 'Evir, çevir, gönder.',
  pick: 'Fotoğraf seç',
  pickHint: 'Bir veya birden fazla',
  goalsTitle: 'Ya da önce yerini seç',
  goalWhatsapp: 'WhatsApp',
  goalEmail: 'E-posta',
  goalForm: 'Başvuru formu',
  privacy: 'Dosyan cihazından çıkmaz.',
  privacyHint: 'Dönüştürme bu cihazda yapılır.',
  switchLang: 'Switch to English',
  appearance: 'Görünüm',
  close: 'Kapat',
  theme: 'Tema',
  light: 'Açık',
  dark: 'Koyu',
  auto: 'Otomatik',
  color: 'Renk',
  murekkep: 'Mürekkep + limon',
  cini: 'Çini',
  kiremit: 'Kiremit',
  erik: 'Erik',
  altin: 'Siyah + altın',
  notReady: 'Bu bölüm henüz hazır değil. Evir geliştirme aşamasında.',
};

export type MessageKey = keyof typeof tr;

const en: Record<MessageKey, string> = {
  title: 'Evir: get your photo ready for where it is going',
  tagline: 'Pick\u00a0it, fit\u00a0it, send\u00a0it.',
  pick: 'Choose photos',
  pickHint: 'One or several',
  goalsTitle: 'Or choose where it is going first',
  goalWhatsapp: 'WhatsApp',
  goalEmail: 'Email',
  goalForm: 'Online form',
  privacy: 'Your files never leave your device.',
  privacyHint: 'Conversion happens right here.',
  switchLang: 'Türkçeye geç',
  appearance: 'Appearance',
  close: 'Close',
  theme: 'Theme',
  light: 'Light',
  dark: 'Dark',
  auto: 'Auto',
  color: 'Color',
  murekkep: 'Ink + lime',
  cini: 'Iznik tile',
  kiremit: 'Brick',
  erik: 'Plum',
  altin: 'Black + gold',
  notReady: 'This part is not ready yet. Evir is still being built.',
};

export const messages: Record<Lang, Record<MessageKey, string>> = { tr, en };
