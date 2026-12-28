# Evir

**Pick it, fit it, send it.** Evir is a set of tools for your photos. One gets them ready for where they are going:
WhatsApp, email, Instagram, a website, a printer or an online form with a size limit. Another crops them, and the third
shows what is written inside them and removes what you pick. It is free, has no ads, and does all the work in your browser, so files never
leave your device.

**Open it: <https://gokcank.github.io/evir/>**

## What it does

### Convert

- Open JPG, PNG, WebP, AVIF, HEIC, GIF (first frame), BMP and SVG; save as JPG, PNG, WebP or AVIF
- Six goals: WhatsApp, email, online forms with a KB limit, websites (WebP or JPG, at most 1920 pixels), Instagram, where
  photos of the wrong shape can get space around them instead of being cropped, and printing, which keeps every pixel and
  says whether the photo will be sharp at 10×15 cm, 13×18 cm or A4
- Several photos at once: download them one by one or together as a ZIP, or share them all with another app
- A plain report of what changed, with a before/after comparison
- Shows the location, date and camera details hidden in a photo. They stay unless you choose to remove them all

### Clean Metadata

- Shows the location, date, phone or camera model and other details inside a photo; nothing is selected for you
- Lists every readable detail one by one, such as exposure, lens, serial number and captions
- Android can hide the location of the photos you choose; Evir says so and offers the file list, which keeps it on some phones
- Removes only what you pick from JPG, PNG and WebP files, without touching the picture or its quality
- Captions, previews, embedded videos and the camera maker's own notes are always removed as well, because they can hold
  another copy of the location or date
- Checks the new file before offering it, and lists what was removed and what is still inside
- HEIC and AVIF details are shown too; removing them happens in Convert, while making a new file

### Crop

- Free cropping, or ready-made shapes for profile photos, Instagram posts, stories, YouTube thumbnails and prints at
  10×15 cm, 13×18 cm or A4; turns photos by quarters as well
- Shows the size in pixels while you drag, and says when the part is too small for Instagram or for the paper
- Keeps the location, date and camera details unless you choose to remove them, but leaves out hidden previews that would
  still show what was cut off
- JPG, PNG, WebP and AVIF keep their format; HEIC becomes JPG, and GIF, BMP and SVG become PNG
- Several photos can be chosen together and are cropped one by one

### Everywhere

- Photos can move on from one tool to another without being chosen again
- Shares finished photos with other apps where the browser allows it. Firefox for Android does not, so Evir shows how to
  share them with Firefox’s own menu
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
cihazından çıkmaz. İlk açılıştan sonra internetsiz de çalışır ve ana ekrana eklenebilir. Sonunda neyin değiştiğini açıkça yazar. Birden çok fotoğrafı ZIP olarak birlikte indirebilir
veya hepsini paylaşabilirsin.

**Meta Temizle** aracı fotoğrafın içinde yazan konumu, çekim tarihini, telefon veya kamera modelini ve diğer ayrıntıları
gösterir, yalnızca seçtiklerini siler. Görüntüye dokunmaz, kalitesi değişmez. Kopyası kalmasın diye açıklama, önizleme ve
gömülü video gibi ekleri de siler. JPG, PNG ve WebP dosyalarında çalışır.

**Kırp** aracıyla istediğin bölümü seçer, fotoğrafı döndürür veya hazır ölçülerden birini kullanırsın: profil fotoğrafı,
Instagram gönderisi, hikâye, YouTube kapağı ve baskı kâğıtları. Kesilen yeri gösteren gizli önizlemeler yeni dosyaya geçmez.

## License

Copyright (C) 2026 gokcank

The code is licensed under the [GNU General Public License v3.0](LICENSE) only. The Evir name and logo are not
covered by that license; see [TRADEMARK.md](TRADEMARK.md). Bundled fonts, icons and image engines keep their own
licenses, listed in [third-party-licenses.txt](public/third-party-licenses.txt).
