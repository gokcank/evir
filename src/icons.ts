import check from 'lucide-static/icons/check.svg?raw';
import clipboardList from 'lucide-static/icons/clipboard-list.svg?raw';
import contrast from 'lucide-static/icons/contrast.svg?raw';
import imagePlus from 'lucide-static/icons/image-plus.svg?raw';
import mail from 'lucide-static/icons/mail.svg?raw';
import messageCircle from 'lucide-static/icons/message-circle.svg?raw';
import moon from 'lucide-static/icons/moon.svg?raw';
import palette from 'lucide-static/icons/palette.svg?raw';
import shieldCheck from 'lucide-static/icons/shield-check.svg?raw';
import sun from 'lucide-static/icons/sun.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';

const icons: Record<string, string> = {
  check, 'clipboard-list': clipboardList, contrast, 'image-plus': imagePlus, mail, 'message-circle': messageCircle, moon,
  palette, 'shield-check': shieldCheck, sun, x,
};

/** Fills every `<i data-icon="name">` with its inline SVG. */
export function renderIcons(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    el.innerHTML = icons[el.dataset.icon ?? ''] ?? '';
    el.setAttribute('aria-hidden', 'true');
  }
}
