/**
 * What a view wider or taller than the DS's screen shows beyond it. The art of a battle's backgrounds ends where the DS's
 * screen (or its textbox) does. `WideArt` is a background made to go on: sideways it repeats, or was widened once;
 * up and down its rows go on the other way up (`carry`), so it meets itself without an edge. What the DS shows is never
 * touched: the art's own pixels stay where they are.
 */
/**
 * The rows a background has, `top` to `bottom` (of its layer; it may reach a little above 0), and how many of its first
 * and last ones go on above and below it, to and fro (0: nothing is there).
 */
export interface ArtRows {
  top: number;
  bottom: number;
  up: number;
  down: number;
}

/** `h` rows of a layer from its row `y`: the art's from row `from`, or those the other way up. */
export interface RowRun {
  y: number;
  h: number;
  from: number;
  flip: boolean;
}

/** The layer's rows `from` to `to`, by the art's rows. */
export function carry(from: number, to: number, r: ArtRows): RowRun[] {
  const runs: RowRun[] = [];
  let y = from;
  while (y < to) {
    if (y >= r.top && y < r.bottom) {
      const end = Math.min(to, r.bottom);
      runs.push({ y, h: end - y, from: y, flip: false });
      y = end;
      continue;
    }
    const above = y < r.top;
    const size = above ? r.up : r.down;
    if (!size) {
      if (!above) break;
      y = r.top;
      continue;
    }
    // The stretch of `size` rows it is in, and which of the art's they are.
    const n = above ? -Math.floor((y - r.top) / size) - 1 : Math.floor((y - r.bottom) / size);
    const start = above ? r.top - (n + 1) * size : r.bottom + n * size;
    const art = above ? r.top : r.bottom - size;
    const flip = n % 2 === 0;
    const end = Math.min(to, start + size);
    runs.push({ y, h: end - y, from: flip ? art + start + size - end : art + y - start, flip });
    y = end;
  }
  return runs;
}

/** The layer's rows `from` to `to` of art that wraps at `height`. */
export function wrap(from: number, to: number, height: number): RowRun[] {
  const runs: RowRun[] = [];
  for (let y = from; y < to; ) {
    const at = ((y % height) + height) % height;
    const h = Math.min(to - y, height - at);
    runs.push({ y, h, from: at, flip: false });
    y += h;
  }
  return runs;
}

/** A background ready for any view: its picture, whose left column and first row are the layer's `x` and `y`. */
export interface WideArt {
  img: CanvasImageSource;
  x: number;
  y: number;
  width: number;
  /** It repeats sideways (else it is as wide as the view). */
  repeats: boolean;
  /** Its rows; a number: they wrap at that height. */
  rows: ArtRows | number;
}
