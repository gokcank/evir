/// <reference lib="webworker" />
import { displayP3ToSrgb, usesDisplayP3 } from './color';
import { ConvertError, type ErrorCode, type Pixels } from './types';

export type EngineRequest =
  | { id: number; job: 'decode-heic'; file: ArrayBuffer }
  | { id: number; job: 'encode-avif' | 'encode-webp'; pixels: Pixels; quality: number };

export type EngineResponse =
  | { id: number; ok: true; result: Pixels | ArrayBuffer }
  | { id: number; ok: false; code: ErrorCode };

/** Each engine is downloaded the first time it is needed, then kept. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => (pending ??= load().catch((cause: unknown) => {
    pending = undefined; // Lets the user try again after a dropped connection.
    throw new ConvertError('engine', { cause });
  }));
}

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}

const heicEngine = once(async () => {
  const [{ default: start }, { default: url }] = await Promise.all([
    import('libheif-js/libheif-wasm/libheif.js'),
    import('libheif-js/libheif-wasm/libheif.wasm?url'),
  ]);
  const engine = start({ wasmBinary: await download(url) });
  await engine.ready;
  return engine;
});

// The threaded builds need headers that GitHub Pages cannot send, so the plain ones are loaded directly.
const avifEngine = once(async () => {
  const [{ default: start }, { default: url }, { defaultOptions }] = await Promise.all([
    import('@jsquash/avif/codec/enc/avif_enc.js'),
    import('@jsquash/avif/codec/enc/avif_enc.wasm?url'),
    import('@jsquash/avif/meta.js'),
  ]);
  return { engine: await start({ noInitialRun: true, wasmBinary: await download(url) }), defaultOptions };
});

const webpEngine = once(async () => {
  const [{ default: start }, { default: url }, { defaultOptions }] = await Promise.all([
    import('@jsquash/webp/codec/enc/webp_enc.js'),
    import('@jsquash/webp/codec/enc/webp_enc.wasm?url'),
    import('@jsquash/webp/meta.js'),
  ]);
  return { engine: await start({ noInitialRun: true, wasmBinary: await download(url) }), defaultOptions };
});

async function decodeHeic(file: ArrayBuffer): Promise<Pixels> {
  const engine = await heicEngine();
  const images = new engine.HeifDecoder().decode(file);
  try {
    const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
    if (!image) throw new ConvertError('damaged');
    const width = image.get_width();
    const height = image.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((resolve, reject) => {
      image.display({ data, width, height }, (shown) => (shown ? resolve() : reject(new ConvertError('damaged'))));
    });
    if (usesDisplayP3(new Uint8Array(file))) displayP3ToSrgb(data);
    return { data, width, height };
  } finally {
    for (const image of images) image.free();
  }
}

async function encode(job: 'encode-avif' | 'encode-webp', pixels: Pixels, quality: number): Promise<ArrayBuffer> {
  const { data, width, height } = pixels;
  let bytes: Uint8Array | null;
  if (job === 'encode-avif') {
    const { engine, defaultOptions } = await avifEngine();
    bytes = engine.encode(new Uint8Array(data.buffer), width, height, { ...defaultOptions, quality, speed: 8 });
  } else {
    const { engine, defaultOptions } = await webpEngine();
    bytes = engine.encode(data, width, height, { ...defaultOptions, quality });
  }
  if (!bytes) throw new ConvertError('tooLarge');
  return bytes.slice().buffer; // The engine's own memory cannot be handed over.
}

self.onmessage = async ({ data: request }: MessageEvent<EngineRequest>) => {
  const { id } = request;
  try {
    const result = request.job === 'decode-heic'
      ? await decodeHeic(request.file)
      : await encode(request.job, request.pixels, request.quality);
    const response: EngineResponse = { id, ok: true, result };
    self.postMessage(response, [result instanceof ArrayBuffer ? result : result.data.buffer]);
  } catch (error) {
    const fallback: ErrorCode = request.job === 'decode-heic' ? 'damaged' : 'tooLarge';
    const response: EngineResponse = { id, ok: false, code: error instanceof ConvertError ? error.code : fallback };
    self.postMessage(response);
  }
};
