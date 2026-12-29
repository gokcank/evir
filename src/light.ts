/** Light and colour of one photo, each from -100 to 100; 0 leaves it as it is. */
export interface Light { brightness: number; contrast: number; vibrance: number }

export type LightPart = keyof Light;
export const LIGHT_PARTS = ['brightness', 'contrast', 'vibrance'] as const satisfies readonly LightPart[];

export const NO_LIGHT: Light = { brightness: 0, contrast: 0, vibrance: 0 };

export const isLit = (light: Light) => LIGHT_PARTS.some((part) => light[part] !== 0);

export const sameLight = (a: Light, b: Light) => LIGHT_PARTS.every((part) => a[part] === b[part]);

/** How much steeper the darkest and the middle tones get at the far end. */
const MOST_BRIGHTER = 2.5;
const MOST_CONTRAST = 2;
const MOST_VIBRANT = 1.2;

/** Bends the tones between black and white, which both stay: `steep` times as steep at black, as much flatter at white. */
const bend = (tone: number, steep: number) => (tone * steep) / (1 + (steep - 1) * tone);

/** What becomes of each of the 256 tones. Nothing that differed before is pressed against black or white. */
export function toneCurve({ brightness, contrast }: Light): Float32Array {
  const lift = MOST_BRIGHTER ** (brightness / 100);
  const press = MOST_CONTRAST ** (-contrast / 100);
  return Float32Array.from({ length: 256 }, (_, i) => {
    const tone = bend(i / 255, lift);
    return 255 * (tone < 0.5 ? bend(tone * 2, press) / 2 : 1 - bend(2 - tone * 2, press) / 2);
  });
}

/**
 * Changes the pixels in place. The screen and the new file both go through here, so what is seen is what is saved;
 * the browsers' own filters differ from each other, and Safari has none for this.
 */
export function applyLight(data: Uint8ClampedArray, light: Light): void {
  const curve = toneCurve(light);
  const { vibrance } = light;
  if (vibrance === 0) {
    const whole = Uint8ClampedArray.from(curve);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = whole[data[i]!]!;
      data[i + 1] = whole[data[i + 1]!]!;
      data[i + 2] = whole[data[i + 2]!]!;
    }
    return;
  }
  const more = (vibrance / 100) * MOST_VIBRANT;
  const less = 1 + vibrance / 100;
  for (let i = 0; i < data.length; i += 4) {
    const r = curve[data[i]!]!;
    const g = curve[data[i + 1]!]!;
    const b = curve[data[i + 2]!]!;
    const grey = 0.299 * r + 0.587 * g + 0.114 * b;
    // Pale colours gain the most; strong ones, and faces, would soon look painted.
    const strength = vibrance < 0 ? less : 1 + more * (1 - (Math.max(r, g, b) - Math.min(r, g, b)) / 255);
    data[i] = grey + (r - grey) * strength;
    data[i + 1] = grey + (g - grey) * strength;
    data[i + 2] = grey + (b - grey) * strength;
  }
}
