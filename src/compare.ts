import { release } from './convert/convert';
import type { Size } from './crop';

/** One of the two pictures. It is painted at the size it appears on the screen, the way it would be looked at. */
export interface Side {
  load: () => Promise<HTMLCanvasElement>;
  paint: (context: CanvasRenderingContext2D, picture: HTMLCanvasElement) => void;
}

const LONGEST = 1400;

/** Two pictures on top of each other with a line to drag between them. */
export function initCompare(root: HTMLElement, error: HTMLElement): { open: (size: Size, before: Side, after: Side) => void; close: () => void } {
  const slider = root.querySelector('input')!;
  const canvases = [root.querySelector<HTMLCanvasElement>('.before')!, root.querySelector<HTMLCanvasElement>('.after')!] as const;
  let turn = 0;

  function moveTo(value: number): void {
    slider.value = String(value);
    root.style.setProperty('--at', `${slider.value}%`);
  }
  slider.addEventListener('input', () => moveTo(Number(slider.value)));
  const follow = (event: PointerEvent) => {
    const { left, width } = root.getBoundingClientRect();
    moveTo(((event.clientX - left) / width) * 100);
  };
  root.addEventListener('pointerdown', (event) => {
    root.setPointerCapture(event.pointerId);
    follow(event);
  });
  root.addEventListener('pointermove', (event) => {
    if (root.hasPointerCapture(event.pointerId)) follow(event);
  });

  /** One after the other: two full-size photos can be too much for a phone. */
  async function draw([width, height]: Size, sides: readonly Side[]): Promise<void> {
    const mine = ++turn;
    try {
      for (const [i, { load, paint }] of sides.entries()) {
        const picture = await load();
        if (mine === turn) {
          const canvas = canvases[i]!;
          const scale = Math.min(1, LONGEST / width);
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const context = canvas.getContext('2d')!;
          context.imageSmoothingQuality = 'high';
          context.scale(canvas.width / width, canvas.height / height);
          paint(context, picture);
        }
        release(picture);
        if (mine !== turn) return;
      }
      root.classList.add('ready');
    } catch {
      if (mine !== turn) return;
      root.hidden = true;
      error.hidden = false;
    }
  }

  return {
    open(size, before, after) {
      root.style.setProperty('--ratio', String(size[0] / size[1]));
      root.classList.remove('ready');
      root.hidden = false;
      error.hidden = true;
      moveTo(50);
      void draw(size, [before, after]);
    },
    close() {
      turn++;
      root.hidden = error.hidden = true;
      canvases.forEach(release);
    },
  };
}
