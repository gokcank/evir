declare module 'libheif-js/libheif-wasm/libheif.js' {
  interface HeifImage {
    is_primary(): boolean;
    get_width(): number;
    get_height(): number;
    display(
      target: { data: Uint8ClampedArray; width: number; height: number },
      done: (shown: object | null) => void,
    ): void;
    free(): void;
  }
  interface Engine {
    ready?: Promise<unknown>;
    HeifDecoder: new () => { decode(file: ArrayBuffer): HeifImage[] };
  }
  export default function start(options: { wasmBinary: ArrayBuffer }): Engine;
}

/** The part of Emscripten's typings that the @jsquash packages expect to be global. */
declare namespace EmscriptenWasm {
  interface Module {}
  type ModuleFactory<T extends Module> = (options: { noInitialRun: boolean; wasmBinary: ArrayBuffer }) => Promise<T>;
}
