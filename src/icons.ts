import arrowRight from 'lucide-static/icons/arrow-right.svg?raw';
import calendar from 'lucide-static/icons/calendar.svg?raw';
import camera from 'lucide-static/icons/camera.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';
import chevronLeft from 'lucide-static/icons/chevron-left.svg?raw';
import chevronsLeftRight from 'lucide-static/icons/chevrons-left-right.svg?raw';
import clipboardList from 'lucide-static/icons/clipboard-list.svg?raw';
import contrast from 'lucide-static/icons/contrast.svg?raw';
import download from 'lucide-static/icons/download.svg?raw';
import crop from 'lucide-static/icons/crop.svg?raw';
import eyeOff from 'lucide-static/icons/eye-off.svg?raw';
import fileCog from 'lucide-static/icons/file-cog.svg?raw';
import flipHorizontal2 from 'lucide-static/icons/flip-horizontal-2.svg?raw';
import frame from 'lucide-static/icons/frame.svg?raw';
import globe from 'lucide-static/icons/globe.svg?raw';
import grid from 'lucide-static/icons/grid-3x3.svg?raw';
import heart from 'lucide-static/icons/heart.svg?raw';
import image from 'lucide-static/icons/image.svg?raw';
import imageDown from 'lucide-static/icons/image-down.svg?raw';
import images from 'lucide-static/icons/images.svg?raw';
import imagePlus from 'lucide-static/icons/image-plus.svg?raw';
import info from 'lucide-static/icons/info.svg?raw';
import mail from 'lucide-static/icons/mail.svg?raw';
import mapPin from 'lucide-static/icons/map-pin.svg?raw';
import mapPinOff from 'lucide-static/icons/map-pin-off.svg?raw';
import messageCircle from 'lucide-static/icons/message-circle.svg?raw';
import minus from 'lucide-static/icons/minus.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';
import palette from 'lucide-static/icons/palette.svg?raw';
import plus from 'lucide-static/icons/plus.svg?raw';
import printer from 'lucide-static/icons/printer.svg?raw';
import rotateCcw from 'lucide-static/icons/rotate-ccw.svg?raw';
import rotateCw from 'lucide-static/icons/rotate-cw.svg?raw';
import scaling from 'lucide-static/icons/scaling.svg?raw';
import share2 from 'lucide-static/icons/share-2.svg?raw';
import shieldCheck from 'lucide-static/icons/shield-check.svg?raw';
import slidersHorizontal from 'lucide-static/icons/sliders-horizontal.svg?raw';
import sun from 'lucide-static/icons/sun.svg?raw';
import triangleAlert from 'lucide-static/icons/triangle-alert.svg?raw';
import undo2 from 'lucide-static/icons/undo-2.svg?raw';
import wifiOff from 'lucide-static/icons/wifi-off.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';

const icons: Record<string, string> = {
  'arrow-right': arrowRight, calendar, camera, check, 'chevron-left': chevronLeft, 'chevrons-left-right': chevronsLeftRight,
  'clipboard-list': clipboardList, contrast, crop, download, 'eye-off': eyeOff, 'file-cog': fileCog, 'flip-horizontal-2': flipHorizontal2, frame, globe, grid, heart, image, 'image-down': imageDown, 'image-plus': imagePlus, images, info, mail,
  'map-pin': mapPin, 'map-pin-off': mapPinOff, 'message-circle': messageCircle, minus, moon, palette, plus, printer, 'rotate-ccw': rotateCcw, 'rotate-cw': rotateCw, scaling, 'share-2': share2,
  'shield-check': shieldCheck, 'sliders-horizontal': slidersHorizontal, sun, 'triangle-alert': triangleAlert, 'undo-2': undo2, 'wifi-off': wifiOff, x,
};

/** Fills every `<i data-icon="name">` with its inline SVG. */
export function renderIcons(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    el.innerHTML = icons[el.dataset.icon ?? ''] ?? '';
    el.setAttribute('aria-hidden', 'true');
  }
}
