/** How far a finger moves along the slider before it counts, in CSS pixels. */
const SLACK = 4;
/** About as wide as browsers draw the slider's knob. */
const THUMB = 16;

interface Moves {
  /** A movement starts; all of it is one step. */
  hold: () => void;
  change: (value: number) => void;
  settle: () => void;
  /** The movement was not meant. */
  drop: () => void;
}

/**
 * Left to themselves, sliders jump to a finger that only scrolls the page, and Firefox does not even let it scroll.
 * `rail` lies around the slider and takes the touches. Close to `snap`, a finger or the mouse lands on 0.
 */
export function initSlider(rail: HTMLElement, snap: number, { hold, change, settle, drop }: Moves): void {
  const slider = rail.querySelector('input')!;
  let touch: { id: number; x: number; y: number; moved: boolean } | null = null;

  slider.addEventListener('input', () => { // From the keyboard, so every single step counts.
    hold();
    change(Number(slider.value));
  });
  for (const name of ['change', 'blur'] as const) slider.addEventListener(name, settle);

  const follow = (x: number) => {
    const { left, width } = rail.getBoundingClientRect();
    const [least, most] = [Number(slider.min), Number(slider.max)];
    const value = least + (most - least) * Math.max(0, Math.min(1, (x - left - THUMB / 2) / (width - THUMB)));
    change(Math.abs(value) < snap ? 0 : value);
  };
  rail.addEventListener('pointerdown', (event) => {
    if (touch || event.button !== 0) return;
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    rail.setPointerCapture(event.pointerId);
    slider.focus({ preventScroll: true });
    event.preventDefault(); // Keeps the focus there.
  });
  rail.addEventListener('pointermove', (event) => {
    if (event.pointerId !== touch?.id) return;
    if (!touch.moved) {
      const [across, down] = [Math.abs(event.clientX - touch.x), Math.abs(event.clientY - touch.y)];
      if (Math.max(across, down) < SLACK) return;
      // Up or down is meant for the page, even when all of it is in sight and nothing scrolls.
      if (down > across) {
        touch = null;
        return;
      }
    }
    touch.moved = true;
    hold();
    follow(event.clientX);
  });
  rail.addEventListener('pointerup', (event) => {
    if (event.pointerId !== touch?.id) return;
    if (!touch.moved) follow(event.clientX);
    touch = null;
    settle();
  });
  rail.addEventListener('pointercancel', (event) => {
    if (event.pointerId !== touch?.id) return;
    touch = null;
    drop(); // The finger scrolls the page.
  });
}
