# Evir

**Pick it, fit it, send it.** Evir gets your photos ready for where they are going: WhatsApp, email or an online
form with a size limit. It is free, has no ads, and is designed to do all the work in your browser, so files never
leave your device.

> **Status: early development.** Converting photos and the three goals work; a detailed report of what changed comes
> next.

## Planned for the first version

- Open JPG, PNG, WebP, AVIF, HEIC, GIF (first frame), BMP and SVG; save as JPG, PNG, WebP or AVIF
- Three goals: WhatsApp, email, and online forms with a KB limit
- A plain report of what changed, with a before/after comparison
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
cihazından çıkmaz. Şu an geliştirme aşamasında: fotoğraf dönüştürme
ve üç hedef çalışıyor, sırada neyin değiştiğini gösteren ayrıntılı rapor var.

## License

The code is licensed under the [GNU General Public License v3.0](LICENSE) only. The Evir name and logo are not
covered by that license; see [TRADEMARK.md](TRADEMARK.md). Bundled fonts, icons and image engines keep their own
licenses, listed in [third-party-licenses.txt](public/third-party-licenses.txt).
