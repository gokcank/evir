/** Paper sizes in centimetres, short side first. */
export const PAPERS = { '10x15': [10, 15], '13x18': [13, 18], a4: [21, 29.7] } as const;
export type Paper = keyof typeof PAPERS;
export type Sharpness = 'sharp' | 'soft' | 'blurry';

export const PAPER_LABELS: Record<Paper, string> = { '10x15': '10\u00a0×\u00a015\u00a0cm', '13x18': '13\u00a0×\u00a018\u00a0cm', a4: 'A4' };

/** Photo labs aim for 300 dots per inch, find 240 to 250 still good, and call 150 the least they accept. */
const SHARP_DPI = 250;
const LEAST_DPI = 150;
const CM_PER_INCH = 2.54;

/** Dots per inch when the photo fills the whole paper, which is turned to suit the photo. */
export function printDpi(size: [width: number, height: number], paper: Paper): number {
  const [short, long] = PAPERS[paper];
  return Math.round(Math.min(Math.min(...size) / short, Math.max(...size) / long) * CM_PER_INCH);
}

export function printSharpness(size: [width: number, height: number], paper: Paper): Sharpness {
  const dpi = printDpi(size, paper);
  if (dpi >= SHARP_DPI) return 'sharp';
  return dpi >= LEAST_DPI ? 'soft' : 'blurry';
}
