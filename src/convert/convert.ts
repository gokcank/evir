import type { Size } from '../crop';
import { editedSize, editMatrix, type Edit } from '../edit';
import type { Placement } from '../frame';
import { applyLight, type Light } from '../light';
import { decodeHeic, encodeWithEngine } from './engine';
import { fit, sizeWithin, type Fitted, type Limits } from './fit';
import { ConvertError, type InputType, type OutputFormat } from './types';

/** An SVG has no pixels of its own; small ones are drawn at least this large. */
const MIN_SVG_SIDE = 1024;
const MAX_SVG_SIDE = 4096;

const QUALITY = { jpg: 0.9, webp: 0.85, avif: 0.65 } as const;

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ConvertError('tooLarge');
  // Past its size limit a browser gives a canvas that silently stays empty, so check that the far corner can be drawn.
  let works = false;
  try {
    context.fillRect(width - 1, height - 1, 1, 1);
    works = context.getImageData(width - 1, height - 1, 1, 1).data[3] === 255;
    context.clearRect(width - 1, height - 1, 1, 1);
  } catch { /* Some browsers throw instead. */ }
  if (!works) {
    release(canvas);
    throw new ConvertError('tooLarge');
  }
  return [canvas, context];
}

/** Browsers hold on to canvas memory for a while; photos are large enough for that to matter on phones. */
export function release(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export function svgSize(width: number, height: number): [number, number] {
  const longest = Math.max(width, height);
  const scale = Math.min(MAX_SVG_SIDE / longest, Math.max(1, MIN_SVG_SIDE / longest));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

async function decodeSvg(file: Blob): Promise<HTMLCanvasElement> {
  const parsed = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  const svg = parsed.documentElement;
  if (svg.localName !== 'svg' || parsed.querySelector('parsererror')) throw new ConvertError('damaged');
  // Percentages and missing sizes say nothing about pixels; the view box gives the shape then.
  const length = (name: string) => {
    const value = svg.getAttribute(name) ?? '';
    return value.trim().endsWith('%') ? 0 : parseFloat(value) || 0;
  };
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const boxWidth = box[2] || 0;
  const boxHeight = box[3] || 0;
  const width = length('width') || boxWidth || 300;
  const height = length('height') || (boxWidth && boxHeight ? (width * boxHeight) / boxWidth : 150);
  if (!(boxWidth && boxHeight)) svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const [targetWidth, targetHeight] = svgSize(width, height);
  svg.setAttribute('width', String(targetWidth));
  svg.setAttribute('height', String(targetHeight));

  // Inside an <img> an SVG cannot run scripts or load anything from the network. A data URL is used because Chrome
  // refuses to read the pixels back when an SVG with embedded HTML comes from a blob URL.
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(parsed))}`;
  await image.decode();
  const [canvas, context] = createCanvas(targetWidth, targetHeight);
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  return canvas;
}

async function decodeInBrowser(file: Blob, type: InputType): Promise<HTMLCanvasElement> {
  // The type the system reports comes from the file name, so the detected one is given instead.
  const bitmap = await createImageBitmap(file.slice(0, file.size, `image/${type}`), { imageOrientation: 'from-image' });
  try {
    const [canvas, context] = createCanvas(bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

/** Opens a file as upright sRGB pixels. Camera details and location stay behind. */
export async function decode(file: Blob, type: InputType, signal?: AbortSignal): Promise<HTMLCanvasElement> {
  try {
    if (type === 'svg') return await decodeSvg(file);
    if (type !== 'heic') return await decodeInBrowser(file, type);
    try {
      return await decodeInBrowser(file, type); // Safari opens HEIC without help.
    } catch {
      const { data, width, height } = await decodeHeic(await file.arrayBuffer(), signal);
      const [canvas, context] = createCanvas(width, height);
      context.putImageData(new ImageData(data, width, height), 0, 0);
      return canvas;
    }
  } catch (error) {
    if (error instanceof ConvertError || (error instanceof DOMException && error.name === 'AbortError')) throw error;
    throw new ConvertError('damaged', { cause: error });
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, type, quality); });

/** Looks for any pixel that lets the background through, a strip at a time to keep memory low. */
export function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext('2d')!;
  const rows = 256;
  for (let top = 0; top < canvas.height; top += rows) {
    const { data } = context.getImageData(0, top, canvas.width, Math.min(rows, canvas.height - top));
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  }
  return false;
}

function readPixels(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  try {
    return { data: canvas.getContext('2d')!.getImageData(0, 0, width, height).data, width, height };
  } catch (cause) {
    throw new ConvertError('tooLarge', { cause });
  }
}

async function encodeJpg(source: HTMLCanvasElement, width: number, height: number, quality: number): Promise<Blob> {
  // JPG has no transparency; without this the clear parts would turn black.
  const [flat, context] = createCanvas(width, height);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  const blob = await toBlob(flat, 'image/jpeg', quality);
  release(flat);
  if (!blob) throw new ConvertError('tooLarge');
  return blob;
}

/** Halves the picture until it is close to the size it is needed at; one big jump would leave jagged edges. */
function shrinkTowards(source: HTMLCanvasElement, width: number): HTMLCanvasElement {
  let current = source;
  while (current.width >= width * 2 && current.height > 1) {
    const [half, context] = createCanvas(Math.ceil(current.width / 2), Math.ceil(current.height / 2));
    context.imageSmoothingQuality = 'high';
    context.drawImage(current, 0, 0, half.width, half.height);
    if (current !== source) release(current);
    current = half;
  }
  return current;
}

/** Makes the photo small enough for the pixel limits. Gives the same canvas back when it already is. */
export function shrinkTo(source: HTMLCanvasElement, limits: Limits): HTMLCanvasElement {
  const [width, height] = sizeWithin(source.width, source.height, limits);
  if (width === source.width && height === source.height) return source;
  const base = shrinkTowards(source, width);
  try {
    const [small, context] = createCanvas(width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(base, 0, 0, width, height);
    return small;
  } finally {
    if (base !== source) release(base);
  }
}

/** Draws the whole photo with empty space around it. */
export function addSpace(source: HTMLCanvasElement, { canvas: [width, height], photo }: Placement, color: string): HTMLCanvasElement {
  const [framed, context] = createCanvas(width, height);
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  // Clear parts of the photo turn white, as in every other JPG, whatever the colour around it.
  context.fillStyle = '#fff';
  context.fillRect(photo.x, photo.y, photo.width, photo.height);
  const base = shrinkTowards(source, photo.width);
  context.imageSmoothingQuality = 'high';
  context.drawImage(base, photo.x, photo.y, photo.width, photo.height);
  if (base !== source) release(base);
  return framed;
}

/** Draws the photo the way it was edited. Without a slant every pixel that stays is copied exactly as it was. */
export function drawEdited(source: HTMLCanvasElement, edit: Edit): HTMLCanvasElement {
  const size: Size = [source.width, source.height];
  const [picture, context] = createCanvas(...editedSize(size, edit));
  context.imageSmoothingEnabled = edit.angle !== 0;
  context.imageSmoothingQuality = 'high';
  context.setTransform(...editMatrix(size, edit));
  context.drawImage(source, 0, 0);
  return picture;
}

/** Changes light and colour, a strip at a time: that keeps memory low, and in between the page can answer. */
export async function adjustLight(canvas: HTMLCanvasElement, light: Light, signal?: AbortSignal): Promise<void> {
  const context = canvas.getContext('2d')!;
  const rows = 256;
  for (let top = 0; top < canvas.height; top += rows) {
    const strip = context.getImageData(0, top, canvas.width, Math.min(rows, canvas.height - top));
    applyLight(strip.data, light);
    context.putImageData(strip, 0, top);
    await new Promise((resolve) => { setTimeout(resolve); });
    signal?.throwIfAborted();
  }
}

/** Saves a JPG that stays within the limits. */
export async function encodeWithin(
  canvas: HTMLCanvasElement, limits: Limits, signal?: AbortSignal,
): Promise<Fitted<Blob>> {
  let base = canvas;
  try {
    return await fit(canvas.width, canvas.height, limits, (width, height, quality) => {
      signal?.throwIfAborted();
      // Sizes only go down, so each step can start from the previous one.
      const next = shrinkTowards(base, width);
      if (next !== base && base !== canvas) release(base);
      base = next;
      return encodeJpg(base, width, height, quality);
    });
  } finally {
    if (base !== canvas) release(base);
  }
}

export async function encode(
  canvas: HTMLCanvasElement, format: OutputFormat, signal?: AbortSignal,
): Promise<Blob> {
  if (format === 'jpg') return encodeJpg(canvas, canvas.width, canvas.height, QUALITY.jpg);
  if (format !== 'avif') {
    const type = `image/${format}`;
    const blob = await toBlob(canvas, type, format === 'webp' ? QUALITY.webp : undefined);
    if (blob?.type === type) return blob;
    // A browser that cannot save WebP (Safari) silently returns PNG instead.
    if (format === 'png' || !blob) throw new ConvertError('tooLarge');
  }
  const bytes = await encodeWithEngine(format, readPixels(canvas), QUALITY[format] * 100, signal);
  return new Blob([bytes], { type: `image/${format}` });
}
