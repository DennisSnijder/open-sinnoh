/**
 * A browser that hides what a canvas holds: Brave (and add-ons against fingerprinting) flips the lowest bit of some colour
 * channels in what a page reads back, 256 tries over the picture, other ones for other pictures. Runs in the page.
 */
export function noisyCanvas(): void {
  const noise = (data: Uint8ClampedArray) => {
    let v = 0x2545f491 ^ data.length;
    for (let i = 0; i < 256; i++) {
      v ^= v << 13;
      v ^= v >>> 17;
      v ^= v << 5;
      const n = v >>> 0;
      const at = 4 * (n % (data.length / 4)) + (n % 3);
      data[at] = data[at]! ^ ((n >>> 9) & 1);
    }
  };
  for (const c of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const read = c.prototype.getImageData;
    c.prototype.getImageData = function (this: CanvasRenderingContext2D, ...args: Parameters<typeof read>) {
      const image = read.apply(this, args);
      noise(image.data);
      return image;
    } as typeof read;
  }
}
