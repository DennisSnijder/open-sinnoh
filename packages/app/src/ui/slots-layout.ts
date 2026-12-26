/** The slot machine's composition (slots.ts) and how much of it a view shows, in DS px. */
export const W = 256;
/** The machine's top in the composition (the field above it is 192 tall: the cabinet covers its bottom 16 px). */
export const MACHINE_Y = 176;
export const H = MACHINE_Y + 192;
/** The rows of the field over the machine that a short view keeps: Clefairy and the ball, with the counters over them. */
const FIELD_LEAST = 64;
/** Under this scale (CSS px per DS px) the whole composition is too small to play. */
const LEAST = 1.5;

/**
 * The composition's scale: whole device pixels per DS pixel when that fills at least three quarters of the room, else the
 * room's exact fit. Where the whole of it is too small (a phone held sideways), the machine and as much of the field over
 * it as there is room for: `top` is the first row shown.
 */
export function layoutSlots(size: { width: number; height: number }, dpr: number): { k: number; top: number } {
  const scale = (rows: number) => {
    const fit = Math.min(size.width / W, size.height / rows);
    const whole = Math.floor(fit * dpr + 1e-6) / dpr;
    return whole >= fit * 0.75 ? whole : fit;
  };
  const all = scale(H);
  if (Math.min(size.width / W, size.height / H) >= LEAST) return { k: all, top: 0 };
  const k = scale(H - MACHINE_Y + FIELD_LEAST);
  return { k, top: Math.max(0, H - Math.floor(size.height / k + 1e-6)) };
}
