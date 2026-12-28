/** Heights are kept by cells of so many world units, so many to a chunk's side (512 units). */
export const CELL = 8;
export const CELLS = 64;

/** Raises `tops`, the highest point over each cell of a chunk, to what some of its triangles reach: their corners from its middle, which is `level` high. */
export function raiseTops(tops: Float32Array, p: ArrayLike<number>, level: number): void {
  const half = (CELL * CELLS) / 2;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i]!, ay = p[i + 1]!, az = p[i + 2]!;
    const ux = p[i + 3]! - ax, uy = p[i + 4]! - ay, uz = p[i + 5]! - az;
    const vx = p[i + 6]! - ax, vy = p[i + 7]! - ay, vz = p[i + 8]! - az;
    // Points over the face, less than a cell apart.
    const longest = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2);
    const steps = Math.max(1, Math.ceil(Math.sqrt(longest) / CELL));
    for (let m = 0; m <= steps; m++)
      for (let n = 0; n <= steps - m; n++) {
        const u = m / steps, v = n / steps;
        const x = Math.floor((ax + ux * u + vx * v + half) / CELL);
        const z = Math.floor((az + uz * u + vz * v + half) / CELL);
        if (x < 0 || z < 0 || x >= CELLS || z >= CELLS) continue;
        const y = ay + uy * u + vy * v + level;
        if (y > tops[z * CELLS + x]!) tops[z * CELLS + x] = y;
      }
  }
}
