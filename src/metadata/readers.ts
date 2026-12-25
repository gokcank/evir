import type { InputType } from '../convert/types';
import type { RawMetadata } from './bytes';
import { readHeif } from './heif';
import { readJpeg } from './jpeg';
import { readPng } from './png';
import { readWebp } from './webp';

const READERS: Partial<Record<InputType, (bytes: Uint8Array) => RawMetadata>> = {
  jpeg: readJpeg, png: readPng, webp: readWebp, heic: readHeif, avif: readHeif,
};

/** Null for types that cannot be read here; damaged files throw. */
export const readRaw = (bytes: Uint8Array, type: InputType): RawMetadata | null => READERS[type]?.(bytes) ?? null;
