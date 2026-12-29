import type { InputType } from '../convert/types';
import type { RawMetadata } from './bytes';
import { readGif } from './gif';
import { readHeif } from './heif';
import { readJpeg } from './jpeg';
import { readPng } from './png';
import { readSvg } from './svg';
import { readWebp } from './webp';

/** There is no place for any details in this type. */
const readBmp = (): RawMetadata => ({ xmp: [], extras: [] });

const READERS: Record<InputType, (bytes: Uint8Array) => RawMetadata> = {
  jpeg: readJpeg, png: readPng, webp: readWebp, heic: readHeif, avif: readHeif, gif: readGif, svg: readSvg,
  bmp: readBmp,
};

/** Damaged files throw. */
export const readRaw = (bytes: Uint8Array, type: InputType): RawMetadata => READERS[type](bytes);
