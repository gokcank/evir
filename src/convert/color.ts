/**
 * iPhones save HEIC photos in the Display P3 colour space, but the HEIC engine returns the raw numbers. Read as
 * ordinary sRGB they look washed out, so they are converted here.
 */
export function usesDisplayP3(file: Uint8Array): boolean {
  // Colour boxes sit in the metadata at the start of the file, ahead of the image data.
  const head = file.subarray(0, 1024 * 1024);
  const text = new TextDecoder('latin1').decode(head);
  for (const { index: start } of text.matchAll(/colrprof/g)) {
    const size = new DataView(head.buffer, head.byteOffset + start - 4).getUint32(0);
    // Names inside a profile are UTF-16, so drop the zero bytes before comparing.
    if (text.slice(start, start + size).replaceAll('\0', '').includes('Display P3')) return true;
  }
  if (text.includes('colrprof')) return false; // A profile wins over the short colour code.
  const code = text.indexOf('colrnclx');
  return code >= 0 && ((head[code + 8]! << 8) | head[code + 9]!) === 12;
}

const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const STEPS = 4095;
const fromLinear = Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => {
  const c = i / STEPS;
  return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
});
const encode = (value: number) => fromLinear[Math.min(STEPS, Math.max(0, Math.round(value * STEPS)))]!;

/** Display P3 and sRGB share the same curve and white point, so one matrix is enough. */
export function displayP3ToSrgb(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = toLinear[data[i]!]!;
    const g = toLinear[data[i + 1]!]!;
    const b = toLinear[data[i + 2]!]!;
    data[i] = encode(1.2249401 * r - 0.2249402 * g);
    data[i + 1] = encode(-0.0420569 * r + 1.0420571 * g);
    data[i + 2] = encode(-0.0196376 * r - 0.0786361 * g + 1.0982735 * b);
  }
}
