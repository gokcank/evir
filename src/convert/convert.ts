import { decodeHeic, encodeWithEngine } from './engine';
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

function readPixels(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  try {
    return { data: canvas.getContext('2d')!.getImageData(0, 0, width, height).data, width, height };
  } catch (cause) {
    throw new ConvertError('tooLarge', { cause });
  }
}

export async function encode(
  canvas: HTMLCanvasElement, format: OutputFormat, signal?: AbortSignal,
): Promise<Blob> {
  if (format === 'jpg') {
    // JPG has no transparency; without this the clear parts would turn black.
    const [flat, context] = createCanvas(canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, flat.width, flat.height);
    context.drawImage(canvas, 0, 0);
    const blob = await toBlob(flat, 'image/jpeg', QUALITY.jpg);
    release(flat);
    if (!blob) throw new ConvertError('tooLarge');
    return blob;
  }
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
