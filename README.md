<h1 align="center">
  <img src="public/favicon.svg" width="40" height="40" valign="middle" alt="Evir logo" /> Evir
</h1>

<p align="center">
  <b>English</b> · <a href="README.tr.md">Türkçe</a>
</p>

<p align="center">
  <a href="https://gokcank.github.io/evir/"><img src="https://img.shields.io/badge/Open-gokcank.github.io%2Fevir-17191c?style=for-the-badge" alt="Open the site" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-17191c?style=for-the-badge" alt="License: GPL-3.0" /></a>
  <img src="https://img.shields.io/badge/Works-Offline-17191c?style=for-the-badge" alt="Works offline" />
  <img src="https://img.shields.io/badge/Ads-None-17191c?style=for-the-badge" alt="No ads" />
</p>

<p align="center">
  <a href="https://gokcank.github.io/evir/"><img src="docs/banner-en.webp" width="100%" alt="Evir: Pick it, fit it, send it." /></a>
</p>

**Evir** takes care of everyday jobs for your photos, on your own device and without uploading them anywhere. Choose
your photos once, then crop, adjust, cover a part, convert or remove the details hidden inside them, all in one place.
It runs in the browser on phones and computers, in Turkish and English.

### [Open Evir →](https://gokcank.github.io/evir/)

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/en-2-crop.webp" width="200" alt="Crop" />
  <img src="docs/screenshots/en-3-adjust.webp" width="200" alt="Adjust" />
  <img src="docs/screenshots/en-4-light.webp" width="200" alt="Light and colour" />
  <img src="docs/screenshots/en-5-hide.webp" width="200" alt="Hide" />
</p>
<p align="center">
  <img src="docs/screenshots/en-6-document.webp" width="200" alt="Document photo" />
  <img src="docs/screenshots/en-7-convert.webp" width="200" alt="Convert" />
  <img src="docs/screenshots/en-8-metadata.webp" width="200" alt="Meta" />
  <img src="docs/screenshots/en-9-result.webp" width="200" alt="Result" />
</p>

---

## What it does

**Crop**
- Crop freely, or pick a ready-made shape: profile photo, Instagram post, story, YouTube thumbnail, or a print at
  10×15 cm, 13×18 cm or A4. You can also type your own size in centimetres.
- For document photos there are sizes for the Turkish ID, passport and driving licence (50×60 mm), the Schengen visa
  (35×45 mm) and the US visa (51×51 mm), with guides for the head and chin. Evir only sets the size; it does not promise
  that the photo will be accepted.
- Apply the same size to all your photos, then move the crop on each one.
- See the size in pixels as you drag, with a warning when the part is too small for Instagram or for the paper.

**Adjust**
- Straighten a tilted photo, turn it by quarters or mirror it.
- Change the brightness, contrast and vibrance. Press and hold the photo to see it as it was.

**Hide**
- Cover a number plate, a face, an address or an ID number in black or white. What you cover is completely gone from the
  new file.
- You can also blur a part, but blurred text and numbers can be recovered. Evir says so on the screen too.

**Convert**
- Get photos ready for where they are going: WhatsApp, email, Instagram, a website, a printer or an online form with a
  KB limit.
- Or change only the file type: JPG, PNG, WebP or AVIF.

**Meta**
- See the location, date, phone model and other details hidden in a photo, and remove the ones you pick.
- When you only remove details, the picture in JPG, PNG, WebP, GIF and SVG files is not touched. HEIC becomes JPG, and
  AVIF is saved again.
- Android may hide the location before a photo reaches Evir; Evir tells you when that happens.

**When you are done**
- Compare before and after, and read a plain list of what changed.
- Prepare several photos at once, then download them one by one or as a ZIP, or share them with another app. Firefox for
  Android cannot share from a page, so Evir shows how to use Firefox's own menu.
- Your original files are never changed; Evir always makes a new file.

Opens JPG, PNG, WebP, AVIF, HEIC, GIF, BMP and SVG.

---

## Add it to your home screen

1. Open [Evir](https://gokcank.github.io/evir/) on your phone.
2. Choose *Add to Home screen* in the browser menu. On an iPhone it is under the *Share* button.
3. Evir now opens like an app.

After the first visit it also works without a connection. HEIC and AVIF need one the first time you use them.

---

## Privacy

- Photos are processed in your browser and never leave your device. There is no server that could receive them.
- No account, no ads, no analytics and no cookies. Only your language and colour choices, and
  whether photos are chosen from the gallery or from files, are remembered, on your device.
- The site is hosted on GitHub Pages, so GitHub sees visits to the page as any web host does, but not your photos.

---

## Development

Needs Node.js 24.

```sh
git clone git@github.com:gokcank/evir.git
cd evir
npm ci
npm run dev        # local server
npm test           # tests
npm run build      # type check and production build
```

Evir is written in TypeScript without a UI framework, and built with Vite. Every push to `main` is tested and, if all
checks pass, published to GitHub Pages.

---

## License

Copyright (C) 2026 gokcank

The code is licensed under the [GNU General Public License v3.0](LICENSE) only. The Evir name and logo are not
covered by that license; see [TRADEMARK.md](TRADEMARK.md). Bundled fonts, icons and image engines keep their own
licenses, listed in [third-party-licenses.txt](public/third-party-licenses.txt).
