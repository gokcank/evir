import calendar from 'lucide-static/icons/calendar.svg?raw';
import camera from 'lucide-static/icons/camera.svg?raw';
import check from 'lucide-static/icons/check.svg?raw';
import chevronDown from 'lucide-static/icons/chevron-down.svg?raw';
import chevronsLeftRight from 'lucide-static/icons/chevrons-left-right.svg?raw';
import clipboardList from 'lucide-static/icons/clipboard-list.svg?raw';
import contrast from 'lucide-static/icons/contrast.svg?raw';
import download from 'lucide-static/icons/download.svg?raw';
import crop from 'lucide-static/icons/crop.svg?raw';
import frame from 'lucide-static/icons/frame.svg?raw';
import globe from 'lucide-static/icons/globe.svg?raw';
import grid from 'lucide-static/icons/grid-3x3.svg?raw';
import image from 'lucide-static/icons/image.svg?raw';
import imagePlus from 'lucide-static/icons/image-plus.svg?raw';
import info from 'lucide-static/icons/info.svg?raw';
import mail from 'lucide-static/icons/mail.svg?raw';
import mapPinOff from 'lucide-static/icons/map-pin-off.svg?raw';
import messageCircle from 'lucide-static/icons/message-circle.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';
import palette from 'lucide-static/icons/palette.svg?raw';
import printer from 'lucide-static/icons/printer.svg?raw';
import scaling from 'lucide-static/icons/scaling.svg?raw';
import share2 from 'lucide-static/icons/share-2.svg?raw';
import shieldCheck from 'lucide-static/icons/shield-check.svg?raw';
import sun from 'lucide-static/icons/sun.svg?raw';
import triangleAlert from 'lucide-static/icons/triangle-alert.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';

const icons: Record<string, string> = {
  calendar, camera, check, 'chevron-down': chevronDown, 'chevrons-left-right': chevronsLeftRight,
  'clipboard-list': clipboardList, contrast, crop, download, frame, globe, grid, image, 'image-plus': imagePlus, info, mail,
  'map-pin-off': mapPinOff, 'message-circle': messageCircle, moon, palette, printer, scaling, 'share-2': share2,
  'shield-check': shieldCheck, sun, 'triangle-alert': triangleAlert, x,
};

/** Fills every `<i data-icon="name">` with its inline SVG. */
export function renderIcons(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    el.innerHTML = icons[el.dataset.icon ?? ''] ?? '';
    el.setAttribute('aria-hidden', 'true');
  }
}
