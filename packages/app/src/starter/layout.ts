/**
 * Starter scene composition (pure, unit-tested). One full-bleed scene, the same on every screen: the 3D floor fills the
 * view and the briefcase stands in the middle of it, in a DS-sized view (`ds`, the DS's 256×192 picture at `u` CSS px per
 * DS px) with room above for the open lid, which the DS screen cuts off. The Pokémon pops up on its disc in front of the
 * lid, larger than on the DS and clear of the balls; the message window and the YES/NO window lie at the bottom of the DS
 * view, as on the DS. Scales are snapped so scale × devicePixelRatio is whole (crisp pixels).
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StarterLayout {
  /** CSS px per DS pixel (3D, cursor, windows, text). */
  u: number;
  /** The DS view in scene CSS px. */
  ds: Rect;
  /** The disc's resting centre (CSS px) and the preview's CSS px per DS pixel. */
  preview: { x: number; y: number; k: number };
  /** Message window interior (CSS px): 2 lines of 16 DS px. */
  message: Rect;
  /** YES/NO window interior (CSS px): 2 lines. */
  yesNo: Rect;
}

const snap = (v: number, dpr: number) => Math.max(1, Math.floor(v * dpr)) / dpr;

/** The open lid's rim reaches this far above the DS view (DS px; the DS screen cuts it): room is kept for it. */
const LID = 54;
/** The windows' frame around their interior (DS px, at most). */
const FRAME = 8;
/**
 * The message window: the DS's interior 184×32 at (32, 152) (decomp TEXT_POS 4, 19, 23×4 tiles), raised 6 px so the lid
 * and the window's bottom frame both fit in 240 DS px (720 px at 3×).
 */
const MESSAGE = { x: 32, y: 146, width: 184, height: 32 };
const BOTTOM = MESSAGE.y + MESSAGE.height + FRAME;
/** The YES/NO window (MakeConfirmationWindow: tiles 23, 12, 5×4). */
const YES_NO = { x: 184, y: 96, width: 40, height: 32 };
/** The disc's centre in front of the lid, and its scale over the DS's (whose disc covers the balls). */
const DISC = { x: 128, y: 24, scale: 1.5 };

export function starterLayout(width: number, height: number, dpr: number): StarterLayout {
  const u = snap(Math.min(width / 256, height / (LID + BOTTOM)), dpr);
  const ds = { x: Math.round((width - 256 * u) / 2), y: Math.round((height - (LID + BOTTOM) * u) / 2 + LID * u), width: 256 * u, height: 192 * u };
  const at = (r: Rect): Rect => ({ x: ds.x + r.x * u, y: ds.y + r.y * u, width: r.width * u, height: r.height * u });
  return { u, ds, preview: { x: ds.x + DISC.x * u, y: ds.y + DISC.y * u, k: snap(DISC.scale * u, dpr) }, message: at(MESSAGE), yesNo: at(YES_NO) };
}

/** A finger's target (CSS px). */
const TOUCH = 44;

/** The answer a tap at `p` (CSS px) means: the row under it, each reaching out from the window's middle to a finger's size. */
export function answerAt(l: StarterLayout, p: { x: number; y: number }): 'yes' | 'no' | null {
  const { yesNo, u } = l;
  const middle = yesNo.y + yesNo.height / 2;
  const reach = Math.max(TOUCH, yesNo.height / 2 + FRAME * u);
  if (p.x < yesNo.x - FRAME * u || p.x > yesNo.x + yesNo.width + FRAME * u || Math.abs(p.y - middle) > reach) return null;
  return p.y < middle ? 'yes' : 'no';
}
