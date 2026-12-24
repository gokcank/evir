# Evir

**Pick it, fit it, send it.** Evir gets your photos ready for where they are going: WhatsApp, email, Instagram,
a website, a printer or an online form with a size limit. It is free, has no ads, and does all the work in your browser, so files never
leave your device.

**Open it: <https://gokcank.github.io/evir/>**

## What it does

- Open JPG, PNG, WebP, AVIF, HEIC, GIF (first frame), BMP and SVG; save as JPG, PNG, WebP or AVIF
- Six goals: WhatsApp, email, online forms with a KB limit, websites (WebP or JPG, at most 1920 pixels), Instagram, where
  photos of the wrong shape can get space around them instead of being cropped, and printing, which keeps every pixel and
  says whether the photo will be sharp at 10×15 cm, 13×18 cm or A4
- Several photos at once: download them one by one or together as a ZIP, or share them all with another app
- A plain report of what changed, with a before/after comparison
- Shows the location, date and camera details hidden in a photo. They stay unless you choose to remove them, and the
  date and camera model can be kept on their own
- Works offline after the first visit and can be added to the home screen; opening HEIC and saving AVIF need a
  connection the first time they are used
- Turkish and English, five colour palettes, light and dark themes

Other file types will follow step by step.

## Development

Needs Node.js 24.

```sh
npm ci
npm run dev        # local server
npm test           # tests
npm run build      # type check and production build
```

## Türkçe

**Evir, çevir, gönder.** Evir, fotoğraflarını gideceği yere göre hazırlar: WhatsApp, e-posta, Instagram, web sitesi, baskı veya boyut sınırı
olan bir başvuru formu. Ücretsiz ve reklamsızdır. Bütün işi tarayıcında yapar, yani dosyaların
cihazından çıkmaz. İlk açılıştan sonra internetsiz de çalışır ve ana ekrana eklenebilir. Fotoğraftaki konum, tarih ve
kamera bilgisini gösterir, istersen siler; sonunda neyin değiştiğini açıkça yazar. Birden çok fotoğrafı ZIP olarak birlikte indirebilir
veya hepsini paylaşabilirsin.

## License

Copyright (C) 2026 gokcank

The code is licensed under the [GNU General Public License v3.0](LICENSE) only. The Evir name and logo are not
covered by that license; see [TRADEMARK.md](TRADEMARK.md). Bundled fonts, icons and image engines keep their own
licenses, listed in [third-party-licenses.txt](public/third-party-licenses.txt).
