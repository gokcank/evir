import type { Pull, Size } from './crop';
import { editedSize, editMatrix, type Edit } from './edit';

export const COVER_KINDS = ['black', 'white', 'blur'] as const;
export type CoverKind = (typeof COVER_KINDS)[number];

/** An upright or slightly slanted rectangle: its middle, its sides, and how far it leans to the right in degrees. */
export interface Box { x: number; y: number; w: number; h: number; angle: number }

/**
 * A part that must not be seen. It belongs to the photo as it was chosen, in whose pixels it is kept, so it stays on the
 * same spot however the photo is cut, turned or straightened later.
 */
export interface Cover extends Box { kind: CoverKind }

/** A quarter turn only swaps the sides, so a box never leans further than 45 degrees. */
function upright(box: Box): Box {
  const quarters = Math.round(box.angle / 90);
  const angle = Math.round((box.angle - quarters * 90) * 1000) / 1000 || 0;
  return quarters % 2 ? { ...box, w: box.h, h: box.w, angle } : { ...box, angle };
}

/** Where a cover is in the new picture. */
export function seenBox(size: Size, edit: Edit, { x, y, w, h, angle }: Box): Box {
  const [a, b, c, d, e, f] = editMatrix(size, edit);
  return upright({ x: a * x + c * y + e, y: b * x + d * y + f, w, h, angle: edit.turns * 90 + edit.angle + (edit.flip ? -angle : angle) });
}

/** The way back: the part of the photo under a box in the new picture. */
export function boxOnPhoto(size: Size, edit: Edit, { x, y, w, h, angle }: Box): Box {
  const [a, b, c, d, e, f] = editMatrix(size, edit);
  const turned = angle - edit.turns * 90 - edit.angle;
  return upright({ x: a * (x - e) + b * (y - f), y: c * (x - e) + d * (y - f), w, h, angle: edit.flip ? -turned : turned });
}

/** Whether any of it is in the part of the photo that is kept. */
export function isInPicture(size: Size, edit: Edit, cover: Box): boolean {
  const [width, height] = editedSize(size, edit);
  const { x, y, w, h, angle } = seenBox(size, edit, cover);
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.abs(Math.sin((angle * Math.PI) / 180))];
  const [across, down] = [(w * cos + h * sin) / 2, (w * sin + h * cos) / 2];
  return x + across > 0 && y + down > 0 && x - across < width && y - down < height;
}

const clamp = (value: number, most: number) => Math.max(0, Math.min(value, most));

/** Small enough for a number plate far away. */
const least = ([width, height]: Size) => Math.max(1, Math.max(width, height) / 100);
/** A finger that runs along a line of text hardly moves up or down, but means all of the line. */
const LEAST_DRAWN = 1 / 30;

/** The box between two points of the new picture. */
export function drawnBox([width, height]: Size, [x1, y1]: Size, [x2, y2]: Size): Box {
  const [left, right] = [clamp(Math.min(x1, x2), width), clamp(Math.max(x1, x2), width)];
  const [top, bottom] = [clamp(Math.min(y1, y2), height), clamp(Math.max(y1, y2), height)];
  const thin = Math.max(width, height) * LEAST_DRAWN;
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: Math.max(right - left, thin), h: Math.max(bottom - top, thin), angle: 0 };
}

/** It may reach over the edge, so that the edge can be covered, but its middle stays in the picture. */
export const moveBox = ([width, height]: Size, box: Box, right: number, down: number): Box =>
  ({ ...box, x: clamp(box.x + right, width), y: clamp(box.y + down, height) });

/** Pulls a corner or a side of a box; the opposite one stays put. */
export function resizeBox(size: Size, box: Box, [across, along]: readonly [Pull, Pull], right: number, down: number): Box {
  const slant = (box.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(slant), Math.sin(slant)];
  const w = across ? Math.max(least(size), box.w + across * (right * cos + down * sin)) : box.w;
  const h = along ? Math.max(least(size), box.h + along * (down * cos - right * sin)) : box.h;
  const [outX, outY] = [(across * (w - box.w)) / 2, (along * (h - box.h)) / 2];
  return { ...box, w, h, x: box.x + outX * cos - outY * sin, y: box.y + outX * sin + outY * cos };
}

/** How many patches of colour are left along the short side of a blurred part. */
const PATCHES = 4;
const MOST_PATCHES = 100;
/** Each of them is the average of this many points a side. */
const POINTS = 8;

/** The average colour of each patch. Empty parts do not count, and the result lets nothing through. */
export function averagePatches(data: Uint8ClampedArray, columns: number, rows: number): Uint8ClampedArray<ArrayBuffer> {
  const patches = new Uint8ClampedArray(columns * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const sum = [0, 0, 0];
      let weight = 0;
      for (let i = 0; i < POINTS * POINTS; i++) {
        const at = ((row * POINTS + Math.floor(i / POINTS)) * columns * POINTS + column * POINTS + (i % POINTS)) * 4;
        const alpha = data[at + 3]!;
        for (let part = 0; part < 3; part++) sum[part]! += data[at + part]! * alpha;
        weight += alpha;
      }
      patches.set([...sum.map((part) => (weight ? part / weight : 255)), 255], (row * columns + column) * 4);
    }
  }
  return patches;
}

/** Only the averages go on from here, so what was between them is gone. */
function blurred(picture: CanvasImageSource, size: Size, { x, y, w, h, angle }: Box): HTMLCanvasElement {
  const patch = Math.max(Math.min(w, h) / PATCHES, Math.max(w, h) / MOST_PATCHES);
  const [columns, rows] = [Math.max(1, Math.round(w / patch)), Math.max(1, Math.round(h / patch))];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [columns * POINTS, rows * POINTS];
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.scale(canvas.width / w, canvas.height / h);
  context.translate(w / 2, h / 2);
  context.rotate((-angle * Math.PI) / 180);
  context.translate(-x, -y);
  context.drawImage(picture, 0, 0, ...size);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  [canvas.width, canvas.height] = [columns, rows];
  context.putImageData(new ImageData(averagePatches(data, columns, rows), columns, rows), 0, 0);
  return canvas;
}

/**
 * Covers parts of a photo. `context` has to be set up for the photo's own pixels, `size` is how many it has, and `picture`
 * may be a smaller copy of it. The edges are moved outwards to whole pixels, so none of them is half covered.
 */
export function paintCovers(context: CanvasRenderingContext2D, picture: CanvasImageSource, size: Size, covers: readonly Cover[]): void {
  // Plain colour comes last: where two of them meet, nothing of it may be blurred away.
  for (const cover of [...covers.filter(({ kind }) => kind === 'blur'), ...covers.filter(({ kind }) => kind !== 'blur')]) {
    const { x, y, w, h, angle, kind } = cover;
    const middle = angle ? [x, y] as const : [0, 0] as const;
    const edges = [x - middle[0] - w / 2, y - middle[1] - h / 2, x - middle[0] + w / 2, y - middle[1] + h / 2] as const;
    const [left, top] = angle ? [edges[0] - 1, edges[1] - 1] : [Math.floor(edges[0]), Math.floor(edges[1])];
    const [right, bottom] = angle ? [edges[2] + 1, edges[3] + 1] : [Math.ceil(edges[2]), Math.ceil(edges[3])];
    context.save();
    context.translate(...middle);
    context.rotate((angle * Math.PI) / 180);
    if (kind === 'blur') {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(blurred(picture, size, cover), left, top, right - left, bottom - top);
    } else {
      context.fillStyle = kind === 'black' ? '#000' : '#fff';
      context.fillRect(left, top, right - left, bottom - top);
    }
    context.restore();
  }
}
