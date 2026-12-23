# Evir

**Pick it, fit it, send it.** Evir gets your photos ready for where they are going: WhatsApp, email or an online
form with a size limit. It is free, has no ads, and is designed to do all the work in your browser, so files never
leave your device.

> **Status: early development.** Converting, the three goals, the metadata section and the result report work; offline
> use and the first release come next.

## Planned for the first version

- Open JPG, PNG, WebP, AVIF, HEIC, GIF (first frame), BMP and SVG; save as JPG, PNG, WebP or AVIF
- Three goals: WhatsApp, email, and online forms with a KB limit
- A plain report of what changed, with a before/after comparison
- Shows the location, date and camera details hidden in a photo and removes them; the date and camera model can be kept
- Works offline once loaded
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

**Evir, çevir, gönder.** Evir, fotoğraflarını gideceği yere göre hazırlar: WhatsApp, e-posta veya boyut sınırı olan
bir başvuru formu. Ücretsiz ve reklamsızdır. Bütün işi tarayıcında yapacak şekilde tasarlandı, yani dosyaların
cihazından çıkmaz. Şu an geliştirme aşamasında: fotoğraf dönüştürme,
üç hedef, meta veriler bölümü ve sonuç raporu çalışıyor; sırada internetsiz kullanım ve ilk sürüm var.

## License

The code is licensed under the [GNU General Public License v3.0](LICENSE) only. The Evir name and logo are not
covered by that license; see [TRADEMARK.md](TRADEMARK.md). Bundled fonts, icons and image engines keep their own
licenses, listed in [third-party-licenses.txt](public/third-party-licenses.txt).
