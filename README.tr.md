<h1 align="center">
  <img src="public/favicon.svg" width="40" height="40" valign="middle" alt="Evir logosu" /> Evir
</h1>

<p align="center">
  <a href="README.md">English</a> · <b>Türkçe</b>
</p>

<p align="center">
  <a href="https://gokcank.github.io/evir/"><img src="https://img.shields.io/badge/A%C3%A7-gokcank.github.io%2Fevir-17191c?style=for-the-badge" alt="Siteyi aç" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Lisans-GPL--3.0-17191c?style=for-the-badge" alt="Lisans: GPL-3.0" /></a>
  <img src="https://img.shields.io/badge/%C4%B0nternetsiz-%C3%87al%C4%B1%C5%9F%C4%B1r-17191c?style=for-the-badge" alt="İnternetsiz çalışır" />
  <img src="https://img.shields.io/badge/Reklam-Yok-17191c?style=for-the-badge" alt="Reklam yok" />
</p>

<p align="center">
  <a href="https://gokcank.github.io/evir/"><img src="docs/banner-tr.webp" width="100%" alt="Evir, çevir, gönder." /></a>
</p>

**Evir**, fotoğraflarınla ilgili günlük işleri hiçbir yere yüklemeden, kendi cihazında halletmeni sağlar. Fotoğraflarını
bir kez seçersin; kırpma, düzeltme, dönüştürme ve içindeki gizli bilgileri silme aynı ekrandadır. Telefonda ve
bilgisayarda, tarayıcının içinde çalışır. Türkçe ve İngilizcedir.

### [Evir'i aç →](https://gokcank.github.io/evir/)

---

## Ekran görüntüleri

<p align="center">
  <img src="docs/screenshots/tr-2-crop.webp" width="240" alt="Kırp" />
  <img src="docs/screenshots/tr-3-adjust.webp" width="240" alt="Düzelt" />
  <img src="docs/screenshots/tr-4-convert.webp" width="240" alt="Dönüştür" />
</p>
<p align="center">
  <img src="docs/screenshots/tr-5-metadata.webp" width="240" alt="Meta" />
  <img src="docs/screenshots/tr-6-result.webp" width="240" alt="Sonuç" />
  <img src="docs/screenshots/tr-1-home.webp" width="240" alt="Ana sayfa" />
</p>

---

## Neler yapar?

**Kırp**
- İstediğin bölümü seçersin ya da hazır bir ölçü kullanırsın: profil fotoğrafı, Instagram gönderisi, hikâye, YouTube
  kapağı veya 10×15 cm, 13×18 cm ve A4 baskı.
- Sürüklerken ölçüyü piksel olarak görürsün. Seçtiğin bölüm Instagram veya kâğıt için küçük kalıyorsa Evir söyler.

**Düzelt**
- Eğik fotoğrafı düzeltir, çeyrek tur döndürür veya aynalarsın.

**Dönüştür**
- Fotoğrafı gideceği yere göre hazırlarsın: WhatsApp, e-posta, Instagram, web sitesi, baskı veya KB sınırı olan bir
  başvuru formu.
- Yalnızca dosya türünü de değiştirebilirsin: JPG, PNG, WebP veya AVIF.

**Meta**
- Fotoğrafın içinde gizli duran konumu, çekim tarihini, telefon modelini ve diğer ayrıntıları görür, seçtiklerini
  silersin.
- Yalnızca bilgi silersen JPG, PNG, WebP, GIF ve SVG dosyalarında görüntüye dokunulmaz. HEIC dosyası JPG olur, AVIF
  yeniden kaydedilir.
- Android bazen konumu Evir'e vermeden gizler. Böyle olduğunda Evir bunu söyler.

**İş bitince**
- Önceki ve sonraki hâlini karşılaştırır, neyin değiştiğini açıkça okursun.
- Birden çok fotoğrafı birlikte hazırlayabilirsin. Tek tek veya ZIP olarak indirir ya da başka bir uygulamayla
  paylaşırsın. Android'deki Firefox sayfadan paylaşamadığı için Evir orada Firefox'un kendi menüsünü gösterir.
- Asıl dosyana hiç dokunulmaz, her zaman yeni bir dosya yapılır.

Açılabilen türler: JPG, PNG, WebP, AVIF, HEIC, GIF, BMP ve SVG.

---

## Ana ekrana ekle

1. Telefonunda [Evir](https://gokcank.github.io/evir/)'i aç.
2. Tarayıcı menüsünden *Ana ekrana ekle*'yi seç. iPhone'da bu seçenek *Paylaş* düğmesinin altındadır.
3. Evir artık bir uygulama gibi açılır.

İlk açılıştan sonra internetsiz de çalışır. HEIC ve AVIF, ilk kullanımda internet ister.

---

## Gizlilik

- Fotoğrafların tarayıcında işlenir ve cihazından çıkmaz. Onları alabilecek bir sunucu yoktur.
- Hesap, reklam, ziyaretçi takibi ve çerez yoktur. Yalnızca dil ve renk seçimin, kendi cihazında hatırlanır.
- Site GitHub Pages üzerinde durur. Her barındırma hizmeti gibi GitHub da sayfaya girildiğini görür, fotoğraflarını
  görmez.

---

## Geliştiriciler için

Node.js 24 gerekir.

```sh
git clone git@github.com:gokcank/evir.git
cd evir
npm ci
npm run dev        # yerel sunucu
npm test           # testler
npm run build      # tür denetimi ve yayın derlemesi
```

Evir, arayüz kütüphanesi kullanılmadan TypeScript ile yazılmıştır ve Vite ile derlenir. `main` dalına gönderilen her
değişiklik test edilir, bütün kontroller geçerse GitHub Pages'te yayınlanır.

---

## Lisans

Telif hakkı (C) 2026 gokcank

Kod yalnızca [GNU Genel Kamu Lisansı v3.0](LICENSE) ile lisanslanmıştır. Evir adı ve logosu bu lisansın kapsamında
değildir, bkz. [TRADEMARK.md](TRADEMARK.md). Birlikte gelen yazı tipleri, simgeler ve görüntü motorları kendi
lisanslarını korur; listesi [third-party-licenses.txt](public/third-party-licenses.txt) dosyasındadır.
