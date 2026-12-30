import { steady } from '../canvas-reads.ts';

/** Which texel alphas a texture holds: 31 (opaque), 1..30 (translucent) and 0, as 8-bit 255, 1..254 and 0. */
export interface TexelAlphas {
  opaque: boolean;
  partial: boolean;
  clear: boolean;
}

/** An image's pixels, RGBA. */
export function pixelsOf(image: ImageBitmap): { data: ArrayLike<number>; width: number; height: number } {
  // A canvas in memory, not on the GPU: a GPU one read each texture back, 780 ms of a first visit at 4x CPU throttling.
  const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  return steady(ctx.getImageData(0, 0, image.width, image.height));
}

export function alphasOf(data: ArrayLike<number>): TexelAlphas {
  const out = { opaque: false, partial: false, clear: false };
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]!;
    if (a === 255) out.opaque = true;
    else if (a > 0) out.partial = true;
    else out.clear = true;
  }
  return out;
}

/** The texture V (glTF: 0 at the top of the image) just below an image's lowest opaque row (cards.ts); null when all of it is clear. */
export function footV({ data, width, height }: { data: ArrayLike<number>; width: number; height: number }): number | null {
  for (let y = height - 1; y >= 0; y--) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]! >= 128) return (y + 1) / height;
  return null;
}
