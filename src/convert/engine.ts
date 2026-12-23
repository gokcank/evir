import type { EngineRequest, EngineResponse } from './engine.worker';
import { ConvertError, type Pixels } from './types';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;
type Job = WithoutId<EngineRequest>;

let worker: Worker | undefined;
let nextId = 0;
let queue: Promise<unknown> = Promise.resolve();

function stopWorker(): void {
  worker?.terminate();
  worker = undefined;
}

function perform(job: Job, transfer: Transferable[], signal?: AbortSignal): Promise<Pixels | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const id = nextId++;
    const current = (worker ??= new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }));
    const finish = (settle: () => void) => {
      signal?.removeEventListener('abort', abort);
      current.onmessage = current.onerror = null;
      settle();
    };
    // An engine cannot be interrupted, so stopping means ending the worker; the next job starts a new one.
    const abort = () => { stopWorker(); finish(() => reject(signal!.reason)); };
    signal?.addEventListener('abort', abort);
    current.onerror = () => { stopWorker(); finish(() => reject(new ConvertError('engine'))); };
    current.onmessage = ({ data }: MessageEvent<EngineResponse>) => {
      if (data.id !== id) return;
      if (data.ok) return finish(() => resolve(data.result));
      // An engine that failed halfway may be left in a bad state.
      if (data.code !== 'engine') stopWorker();
      finish(() => reject(new ConvertError(data.code)));
    };
    current.postMessage({ ...job, id }, transfer);
  });
}

/** One job at a time: it keeps memory low, and a failing file cannot take another one down with it. */
function run(job: Job, transfer: Transferable[], signal?: AbortSignal): Promise<Pixels | ArrayBuffer> {
  const result = queue.then(() => perform(job, transfer, signal));
  queue = result.catch(() => undefined);
  return result;
}

export const decodeHeic = (file: ArrayBuffer, signal?: AbortSignal) =>
  run({ job: 'decode-heic', file }, [file], signal) as Promise<Pixels>;

export const encodeWithEngine = (format: 'avif' | 'webp', pixels: Pixels, quality: number, signal?: AbortSignal) =>
  run({ job: `encode-${format}`, pixels, quality }, [pixels.data.buffer], signal) as Promise<ArrayBuffer>;
