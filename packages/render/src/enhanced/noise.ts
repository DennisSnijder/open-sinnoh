import * as THREE from 'three';

/** Texels across the noise texture. */
const SIZE = 256;
/** Cells across it per channel: broad, middle, fine. */
const CELLS = [16, 40, 96] as const;

/** A fixed generator: the look never touches the game's random numbers, and every run draws the same patches. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth noise that repeats, for cloud shadows, light through leaves and puddles: red, green and blue are value noise of
 * 16, 40 and 96 cells, alpha is white noise.
 */
export function noiseTexture(): THREE.DataTexture {
  const random = seeded(4);
  const data = new Uint8Array(SIZE * SIZE * 4);
  CELLS.forEach((cells, channel) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]!;
    const ease = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const [a, b] = [ease(u - i), ease(v - j)];
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * a;
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * a;
        data[(y * SIZE + x) * 4 + channel] = Math.round((top + (bottom - top) * b) * 255);
      }
  });
  for (let i = 3; i < data.length; i += 4) data[i] = Math.floor(random() * 256);
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The sheets that sun and moon glint in on water, from one noise texel. Broad noise alone is a square grid whose lines run
 * along the map and the screen: a sheet ended in a straight upright edge. So the grid is `turn`ed (cosine, sine), and `fine`
 * of the middle noise breaks the edges. `across`: world units the texture spans; `edge`: the values a sheet fades in over.
 */
export const GLINT_SHEET = { turn: [0.8, 0.6], across: 960, fine: 0.38, edge: [0.42, 0.7] } as const;
