import { moveArea, resizeArea, shapeOf, turnedSize, type Area, type Pull, type Size } from './crop';
import { editMatrix, keptArea, type Edit } from './edit';
import { toEdit, type Look } from './look';

/** Below this the handles, a finger wide, would cover the whole area. */
const SMALL_AREA = 96;
const HANDLES = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const KEYS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Draws a small copy the way the finished photo will look. `area` leaves the crop out, so all of the photo is seen. */
export function drawLook(
  canvas: HTMLCanvasElement, picture: HTMLCanvasElement, size: Size, look: Look, { whole, longest }: { whole: boolean; longest: number },
): void {
  drawEdit(canvas, picture, size, { ...toEdit(look), ...(whole && { crop: null }) }, longest);
}

/** `picture` may be a smaller copy of the photo, whose own size is `size`. */
export function drawEdit(canvas: HTMLCanvasElement, picture: HTMLCanvasElement, size: Size, edit: Edit, longest: number): void {
  const { w, h } = keptArea(size, edit);
  const scale = Math.min(1, longest / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.scale(canvas.width / w, canvas.height / h);
  context.transform(...editMatrix(size, edit));
  context.drawImage(picture, 0, 0, ...size);
}

export interface Shown {
  picture: HTMLCanvasElement;
  size: Size;
  look: Look;
  /** With the frame for choosing a part, or as the finished photo. */
  cropping: boolean;
  /** Lines to straighten by. */
  grid: boolean;
}

interface Moves {
  onStart: () => void;
  onMove: (area: Area) => void;
  onEnd: () => void;
}

/** The place where the photo is seen and where its part is chosen. */
export function initStage(stage: HTMLElement, { onStart, onMove, onEnd }: Moves): { show: (next: Shown | null) => void } {
  const frame = stage.querySelector<HTMLElement>('.frame')!;
  const canvas = stage.querySelector('canvas')!;
  const lines = stage.querySelector<HTMLElement>('.lines')!;
  const shade = stage.querySelector<HTMLElement>('.shade')!;
  const hole = shade.firstElementChild as HTMLElement;
  const box = stage.querySelector<HTMLElement>('.area')!;
  let shown: Shown | null = null;
  let drawn = '';
  let drawnFrom: HTMLCanvasElement | null = null;
  let drag: { id: number; x: number; y: number; from: Look; pull: readonly [Pull, Pull] } | null = null;

  for (const [x, y] of HANDLES) {
    const handle = document.createElement('span');
    handle.dataset.x = String(x);
    handle.dataset.y = String(y);
    handle.style.left = `${50 + x * 50}%`;
    handle.style.top = `${50 + y * 50}%`;
    box.append(handle);
  }

  function place({ size, look: { area, preset, turns } }: Shown): void {
    const [width, height] = turnedSize(size, turns);
    for (const { style } of [box, hole]) {
      style.left = `${(area.x / width) * 100}%`;
      style.top = `${(area.y / height) * 100}%`;
      style.width = `${(area.w / width) * 100}%`;
      style.height = `${(area.h / height) * 100}%`;
    }
    const scale = parseFloat(frame.style.width) / width;
    box.classList.toggle('small', Math.min(area.w, area.h) * scale < SMALL_AREA);
    box.classList.toggle('profile', preset === 'profile');
  }

  function layout(): void {
    frame.hidden = !shown;
    if (!shown) return;
    const { picture, size, look, cropping, grid } = shown;
    stage.classList.toggle('cropping', cropping);
    const style = getComputedStyle(stage);
    const wide = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const high = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (wide <= 0 || high <= 0) return; // Not on the screen.
    const [width, height] = cropping ? turnedSize(size, look.turns) : [look.area.w, look.area.h];
    const scale = Math.min(wide / width, high / height);
    frame.style.width = `${width * scale}px`;
    frame.style.height = `${height * scale}px`;
    box.hidden = shade.hidden = !cropping;
    lines.hidden = !grid;
    const longest = Math.max(width, height) * scale * Math.min(2, devicePixelRatio);
    const { flip, turns, angle, area } = look;
    const next = JSON.stringify([size, flip, turns, angle, cropping || area, Math.round(longest)]);
    // Moving the frame leaves the picture under it alone.
    if (next !== drawn || picture !== drawnFrom) {
      drawLook(canvas, picture, size, look, { whole: cropping, longest });
      [drawn, drawnFrom] = [next, picture];
    }
    if (cropping) place(shown);
  }

  const shape = ({ size, look }: Shown) => shapeOf(look.preset, turnedSize(size, look.turns), look.upright);

  box.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0 || !shown) return;
    const { x = 0, y = 0 } = (event.target as HTMLElement).dataset;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: shown.look, pull: [Number(x) as Pull, Number(y) as Pull] };
    box.setPointerCapture(event.pointerId);
    onStart();
  });
  box.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id || !shown) return;
    const { from, pull } = drag;
    const size = turnedSize(shown.size, from.turns);
    const scale = size[0] / frame.clientWidth;
    const [right, down] = [(event.clientX - drag.x) * scale, (event.clientY - drag.y) * scale];
    onMove(pull[0] || pull[1] ? resizeArea(size, from.area, pull, right, down, shape(shown)) : moveArea(size, from.area, right, down));
  });
  const end = (event: PointerEvent) => {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    onEnd();
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) box.addEventListener(name, end);

  box.addEventListener('keydown', (event) => {
    const key = KEYS[event.key];
    if (!key || !shown || drag || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault(); // The page would scroll.
    const { area, turns } = shown.look;
    const size = turnedSize(shown.size, turns);
    const step = Math.max(1, Math.max(...size) / 100);
    const [right, down] = [key[0] * step, key[1] * step];
    const pull = [Math.abs(key[0]), Math.abs(key[1])] as [Pull, Pull];
    onMove(event.shiftKey ? resizeArea(size, area, pull, right, down, shape(shown)) : moveArea(size, area, right, down));
  });

  new ResizeObserver(layout).observe(stage);

  return {
    show(next) {
      shown = next;
      layout();
    },
  };
}

/** The middle of a picture, as a square. */
export function drawThumbnail(target: HTMLCanvasElement, picture: HTMLCanvasElement): void {
  const side = Math.min(picture.width, picture.height);
  const context = target.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(
    picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, target.width, target.height,
  );
}
