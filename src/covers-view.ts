import { boxOnPhoto, drawnBox, isInPicture, moveBox, resizeBox, seenBox, type Box, type Cover, type CoverKind } from './cover';
import type { Pull, Size } from './crop';
import { editedSize, type Edit } from './edit';

/** How far a finger moves before it draws, in CSS pixels. */
const SLACK = 6;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const KEYS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export interface Hiding {
  size: Size;
  edit: Edit;
  /** The one that the buttons are about. */
  chosen: number | null;
  /** What a new one looks like. */
  kind: CoverKind;
}

interface Moves {
  onStart: () => void;
  onChange: (covers: readonly Cover[], chosen: number | null) => void;
  onEnd: () => void;
  /** The movement was not meant. */
  onDrop: () => void;
  onChoose: (chosen: number | null) => void;
  onRemove: () => void;
  label: (number: number) => string;
}

type Drag = { id: number; x: number; y: number; from: Hiding; moved: boolean } & (
  { what: 'new' } | { what: 'old'; at: number; box: Box; pull: readonly [Pull, Pull] });

/** The layer over the photo where parts to cover are drawn, moved and resized. */
export function initCovers(layer: HTMLElement, { onStart, onChange, onEnd, onDrop, onChoose, onRemove, label }: Moves): { show: (next: Hiding | null) => void } {
  let shown: Hiding | null = null;
  let drag: Drag | null = null;
  const boxes: HTMLElement[] = [];

  const pictureSize = ({ size, edit }: Hiding) => editedSize(size, edit);
  const put = ({ size, edit }: Hiding, at: number, box: Box, kind: CoverKind) => {
    const covers = [...edit.covers];
    covers[at] = { ...boxOnPhoto(size, edit, box), kind };
    onChange(covers, at);
  };

  function boxAt(i: number): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cover';
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.dataset.cover = String(i);
    for (const [x, y] of CORNERS) {
      const handle = document.createElement('span');
      handle.dataset.x = String(x);
      handle.dataset.y = String(y);
      box.append(handle);
    }
    box.addEventListener('focus', () => {
      if (shown && shown.chosen !== i) onChoose(i);
    });
    return box;
  }

  function place(): void {
    layer.hidden = !shown;
    if (!shown) return;
    const { size, edit, chosen } = shown;
    const [width, height] = pictureSize(shown);
    while (boxes.length < edit.covers.length) {
      boxes.push(boxAt(boxes.length));
      layer.append(boxes.at(-1)!);
    }
    for (const box of boxes.splice(edit.covers.length)) box.remove();
    edit.covers.forEach((cover, i) => {
      const [element, { x, y, w, h, angle }] = [boxes[i]!, seenBox(size, edit, cover)];
      element.hidden = !isInPicture(size, edit, cover);
      element.classList.toggle('chosen', i === chosen);
      element.setAttribute('aria-label', label(i + 1));
      const { style } = element;
      style.left = `${(x / width) * 100}%`;
      style.top = `${(y / height) * 100}%`;
      style.width = `${(w / width) * 100}%`;
      style.height = `${(h / height) * 100}%`;
      style.rotate = `${angle}deg`;
    });
  }

  layer.addEventListener('pointerdown', (event) => {
    if (drag || !event.isPrimary || event.button !== 0 || !shown) return;
    const target = event.target as HTMLElement;
    const box = target.closest<HTMLElement>('.cover');
    const start = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    if (box) {
      const at = Number(box.dataset.cover);
      const { x = 0, y = 0 } = target.dataset;
      box.focus({ preventScroll: true }); // Chooses it as well.
      drag = { ...start, what: 'old', at, from: shown, box: seenBox(shown.size, shown.edit, shown.edit.covers[at]!), pull: [Number(x) as Pull, Number(y) as Pull] };
    } else {
      drag = { ...start, what: 'new', from: shown };
    }
    layer.setPointerCapture(event.pointerId);
    event.preventDefault(); // Keeps the focus where it is.
  });
  layer.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < SLACK) return;
      drag.moved = true;
      onStart();
    }
    const { from } = drag;
    const picture = pictureSize(from);
    const { left, top, width } = layer.getBoundingClientRect();
    const scale = picture[0] / width;
    const [right, down] = [(event.clientX - drag.x) * scale, (event.clientY - drag.y) * scale];
    if (drag.what === 'new') {
      const [x, y] = [(drag.x - left) * scale, (drag.y - top) * scale];
      return put(from, from.edit.covers.length, drawnBox(picture, [x, y], [x + right, y + down]), from.kind);
    }
    const { at, box, pull } = drag;
    put(from, at, pull[0] ? resizeBox(picture, box, pull, right, down) : moveBox(picture, box, right, down), from.edit.covers[at]!.kind);
  });
  layer.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    const { moved, what } = drag;
    drag = null;
    if (moved) {
      onEnd();
      if (what === 'new') boxes.at(-1)?.focus({ preventScroll: true });
    } else if (what === 'new') {
      onChoose(null);
    }
  });
  // Firefox scrolls the page with one finger although only zooming is allowed here.
  layer.addEventListener('touchmove', (event) => {
    if (event.touches.length === 1 && event.cancelable) event.preventDefault();
  }, { passive: false });

  function drop(): void {
    const moved = drag?.moved;
    drag = null;
    if (moved) onDrop();
  }
  layer.addEventListener('pointercancel', (event) => {
    if (event.pointerId === drag?.id) drop();
  });
  // A second finger came down, here or beside the photo: the two of them zoom.
  window.addEventListener('pointerdown', (event) => {
    if (drag && event.pointerId !== drag.id) drop();
  }, true);

  layer.addEventListener('keydown', (event) => {
    const at = boxes.indexOf(event.target as HTMLElement);
    if (at < 0 || !shown || drag || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      return onRemove();
    }
    const key = KEYS[event.key];
    if (!key) return;
    event.preventDefault(); // The page would scroll.
    const picture = pictureSize(shown);
    const cover = shown.edit.covers[at]!;
    const box = seenBox(shown.size, shown.edit, cover);
    const step = Math.max(1, Math.max(...picture) / 100);
    const [right, down] = [key[0] * step, key[1] * step];
    const pull = [Math.abs(key[0]), Math.abs(key[1])] as [Pull, Pull];
    put(shown, at, event.shiftKey ? resizeBox(picture, box, pull, right, down) : moveBox(picture, box, right, down), cover.kind);
  });

  // Zoomed in, the handles would grow with the photo and hide what they are for.
  const screen = window.visualViewport;
  screen?.addEventListener('resize', () => layer.style.setProperty('--fine', String(1 / Math.max(1, screen.scale))));

  return {
    show(next) {
      shown = next;
      place();
    },
  };
}
