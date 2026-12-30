/**
 * What a canvas reads back, in a browser that hides it. Brave, and add-ons against fingerprinting, change some channels of
 * what a page reads by one, so two equal colours no longer are. Code that compares colours or reads alphas exactly passes
 * its pixels through `steady`. An honest browser's pixels stay as they are.
 */
let noisy: boolean | null = null;

/** Whether this browser changes what a canvas reads back: one flat colour comes back as more, or as another. Asked once. */
export function readsAreNoisy(): boolean {
  if (noisy === null) {
    const g = new OffscreenCanvas(32, 32).getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = 'rgb(123 66 189)';
    g.fillRect(0, 0, 32, 32);
    const { data } = g.getImageData(0, 0, 32, 32);
    noisy = false;
    for (let i = 0; i < data.length; i += 4) if (data[i] !== 123 || data[i + 1] !== 66 || data[i + 2] !== 189 || data[i + 3] !== 255) noisy = true;
  }
  return noisy;
}

/** Each colour back to the nearest of the DS's 32 steps a channel (its art has no others), and an alpha beside clear or opaque to it. */
export function snap(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i++) {
    const v = data[i]!;
    if (i % 4 !== 3) data[i] = Math.round((Math.round((v * 31) / 255) * 255) / 31);
    else if (v < 4) data[i] = 0;
    else if (v > 251) data[i] = 255;
  }
}

/** `image` as it was drawn, changed in place where the browser adds noise. */
export function steady<T extends { data: Uint8ClampedArray }>(image: T): T {
  if (readsAreNoisy()) snap(image.data);
  return image;
}
