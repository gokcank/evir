export const INPUT_TYPES = ['jpeg', 'png', 'webp', 'avif', 'heic', 'gif', 'bmp', 'svg'] as const;
export type InputType = (typeof INPUT_TYPES)[number];

export const OUTPUT_FORMATS = ['jpg', 'png', 'webp', 'avif'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** Two more types can be saved, but only when the picture stays as it is: browsers cannot write them. */
export type FileFormat = OutputFormat | 'gif' | 'svg';

export const MIME: Record<FileFormat, string> = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', svg: 'image/svg+xml',
};

/** The type that a saved file is read as. */
export const READ_AS: Record<FileFormat, InputType> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif', gif: 'gif', svg: 'svg' };

export const TYPE_LABELS: Record<InputType | OutputFormat, string> = {
  jpeg: 'JPG', jpg: 'JPG', png: 'PNG', webp: 'WebP', avif: 'AVIF', heic: 'HEIC', gif: 'GIF', bmp: 'BMP', svg: 'SVG',
};

export type ErrorCode =
  | 'unknown' // Not one of the supported types.
  | 'damaged' // Recognised, but it cannot be opened.
  | 'tooLarge' // More pixels than the browser can handle.
  | 'cannotFit' // Does not go below the size limit while it is still worth looking at.
  | 'engine' | 'unreadable'; // The extra part for this format could not be downloaded.

export class ConvertError extends Error {
  constructor(readonly code: ErrorCode, options?: ErrorOptions) {
    super(code, options);
  }
}

export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}
