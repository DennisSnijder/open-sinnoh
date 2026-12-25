/**
 * The dance's composition, in device px (pure, so it is unit-tested): the stage fills the view, the dancers on it at the
 * largest whole scale that leaves the beat line and the four step buttons room, the beat line across the view under
 * them. The buttons take the DS's diamond on the stage beside the dancers (wide views) or on the cloth under the line
 * (tall ones), or a row under the line (small views on their side, where the touch controls stand at both ends).
 */

/** A button's cell in DS px. Directions are in the round's tables' order: up, front, left, right. */
export const DANCE_BUTTON = { w: 80, h: 84 } as const;
/** The buttons' cells on the DS touch screen (the round's button rects; the art ends 3 px under them), and the diamond's size. */
const DIAMOND = [[80, 0], [80, 96], [0, 40], [160, 40]] as const;
const DIAMOND_SIZE = { w: 240, h: 180 };
/** The row, left to right: left, front, up, right. */
const ROW = [2, 1, 0, 3];
/** The stage's rows, the beat line's under them; how many of the stage's top rows a tight view may cut (a grade's edge). */
export const LINE_Y = 152;
export const LINE_H = 40;
const CUT = 2;
/** The columns the dancers and their grades take while they dance (the back row stands at 48 and 208). */
const SPAN = { x: 11, w: 234 };
/** The beat line's and the message box's width. */
const LINE_W = 256;

export interface DanceLayout {
  /** The dancers' scale, and where the DS screen's (0, 0) lands for them. */
  stage: { k: number; x: number; y: number };
  /** The same for the beat line: its first row (`LINE_Y`) is at `top`. */
  line: { k: number; x: number; y: number; top: number; bottom: number };
  /** The buttons' scale and cells (`DANCE_BUTTON`), by direction. */
  pad: { k: number; at: { x: number; y: number }[] };
  /** The message box's and the banner's scale. */
  text: number;
}

/** The beat line is at least three quarters of the dancers' size, as far as the width lets it. */
const leastLine = (W: number, k: number) => Math.max(1, Math.min(Math.ceil(k * 0.75), Math.floor(W / LINE_W)));

/** The composition in a room of `W` × `H` device px. */
export function danceLayout(W: number, H: number): DanceLayout {
  for (let k = Math.max(1, Math.floor(H / LINE_Y)); ; k--) {
    const line = leastLine(W, k);
    const under = H - (LINE_Y - CUT) * k - line * LINE_H;
    const forms = [
      { form: 'beside', height: 0, p: H >= LINE_Y * k + line * LINE_H ? Math.min(k, Math.floor((W - SPAN.w * k) / DIAMOND_SIZE.w), Math.floor((H - line * LINE_H) / DIAMOND_SIZE.h)) : 0 },
      { form: 'deck', height: DIAMOND_SIZE.h, p: SPAN.w * k <= W ? Math.min(k, Math.floor(W / DIAMOND_SIZE.w), Math.floor(under / DIAMOND_SIZE.h)) : 0 },
      { form: 'row', height: DANCE_BUTTON.h, p: SPAN.w * k <= W ? Math.min(k, Math.floor(W / (4 * DANCE_BUTTON.w)), Math.floor(under / DANCE_BUTTON.h)) : 0 },
    ] as const;
    const best = forms.reduce((a, b) => (b.p > a.p ? b : a));
    // Buttons at least half the dancers' size; the smallest view takes what there is.
    if (best.p * 2 >= k || k === 1) return compose(W, H, k, best.form, best.height, Math.max(1, best.p));
  }
}

function compose(W: number, H: number, k: number, form: 'beside' | 'deck' | 'row', height: number, p: number): DanceLayout {
  const fit = Math.max(1, Math.floor(W / LINE_W));
  // The line takes the height the stage and the buttons leave, as far as the width lets it.
  const t = Math.max(leastLine(W, k), Math.min(fit, Math.floor((H - LINE_Y * k - height * p) / LINE_H)));
  const spare = Math.max(0, H - LINE_Y * k - t * LINE_H - height * p);
  const cloth = form === 'beside' ? 0 : height * p + Math.floor(spare / 2);
  const bottom = H - cloth;
  const top = bottom - t * LINE_H;
  const beside = form === 'beside';
  const gap = beside ? Math.floor((W - SPAN.w * k - DIAMOND_SIZE.w * p) / 3) : 0;
  const stage = { k, x: beside ? gap - SPAN.x * k : Math.floor(W / 2) - 128 * k, y: top - LINE_Y * k };
  const lineX = Math.floor((W - LINE_W * t) / 2);
  const at = (() => {
    if (form === 'row') {
      const step = Math.floor(Math.max(4 * DANCE_BUTTON.w * p, Math.min(W, LINE_W * t)) / 4);
      const x0 = Math.floor((W - 4 * step) / 2) + Math.floor((step - DANCE_BUTTON.w * p) / 2);
      const y = bottom + Math.floor((cloth - DANCE_BUTTON.h * p) / 2);
      return [0, 1, 2, 3].map((dir) => ({ x: x0 + ROW.indexOf(dir) * step, y }));
    }
    const x = beside ? W - gap - DIAMOND_SIZE.w * p : Math.floor((W - DIAMOND_SIZE.w * p) / 2);
    const y = beside ? Math.floor((top - DIAMOND_SIZE.h * p) / 2) : bottom + Math.floor((cloth - DIAMOND_SIZE.h * p) / 2);
    return DIAMOND.map(([dx, dy]) => ({ x: x + dx * p, y: y + dy * p }));
  })();
  return { stage, line: { k: t, x: lineX, y: top - LINE_Y * t, top, bottom }, pad: { k: p, at }, text: Math.min(k, fit) };
}
