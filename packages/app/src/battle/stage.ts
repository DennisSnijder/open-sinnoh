/**
 * The battle's composition on a portrait phone, in device px (pure, so it is unit-tested): the stage fills the view
 * down to the command deck, the foe with its healthbox stands higher than on the DS and the player's Pokémon stays on
 * the deck, both kept inside a view narrower than the DS's 256 px so they draw bigger. Landscape and desktop keep the
 * DS's one frame (scene.ts).
 *
 * Move animations are placed in DS coordinates, so nothing in them moves by itself: `shift` says how far a DS point
 * is drawn from its place, one amount around the foe, another around the player's Pokémon, and a smooth blend on the
 * way between them. A thing is moved whole, by the shift at its centre, a burst of particles by the shift at its middle:
 * an impact stays on its battler undistorted and a projectile leaves one and arrives at the other. `spread` is for the
 * particles of a shower, each moved by its own place, so it fills the taller stage.
 */

/** A whole scale (device px per DS px) and where DS (0, 0) lands. */
export interface Frame {
  x: number;
  y: number;
  k: number;
}

export interface Stage {
  /** The battlers' scale, and where DS (0, 0) lands for things that are not shifted. */
  frame: Frame;
  /** The backgrounds: the frame's x and k; their rows `ky` (whole) device px high from `y`, so they pass behind both battlers where the DS has them. */
  back: { x: number; y: number; kx: number; ky: number };
  /** The healthboxes, one frame per side: the foe's at the view's left edge, the player's at its right. */
  boxes: { enemy: Frame; player: Frame };
  /** The message box's frame: along the deck's top. */
  text: Frame;
  /** The level-up box's frame: the message box's, moved in so the DS's right edge is in the view. */
  levelUp: Frame;
  /** The deck under the stage: the message box, and the command card over it. Device px. */
  deck: { y: number; height: number };
  /** How far (device px) what the DS has at (x, y) is drawn from `frame`'s place for it. */
  shift(x: number, y: number): { x: number; y: number };
  /** The same for a shower's particle at (x, y). */
  spread(x: number, y: number): { x: number; y: number };
  /**
   * The same for what is aimed at no battler, a picture whose lowest row is `bottom` on the DS: the higher it ends, the
   * further up it goes, so a shower fills the stage, and what reaches the textbox there reaches the deck here.
   */
  rise(bottom: number): number;
  /**
   * How far (whole DS px) to the left of its place an enemy trainer that came back to speak is drawn, its picture's middle
   * at column `x` on the DS: where it stands to speak the picture ends at the view's edge, and it still leaves the view whole.
   */
  speaker(x: number): number;
}

/** The DS screen's width and the row its textbox starts at: the player's Pokémon stands on it. */
const WIDTH = 256;
const FLOOR = 144;
/** The battlers' rows in singles (scene.ts POS); in doubles they stand within 8 px of them. */
const FOE_Y = 50;
const OWN_Y = 112;
/** The columns the battlers' 80 px pictures take, by side. */
const SPAN = { single: { foe: 232, own: 24 }, double: { foe: 256, own: 0 } };
/** The narrowest view of the stage, in DS px (doubles have two battlers and the boxes side by side), and of the UI over it (a line of text is 216). */
const MIN_WIDTH = { single: 187, double: 232 };
const MIN_UI_WIDTH = 232;
/** The column an enemy trainer stands at to speak, and the one past which it is gone (battle/controller.ts TRAINER_BACK); half its picture. */
const SPEAKER = { at: 224, gone: 296, half: 40 };
/** The lowest stage, in DS px: from just above the foe's picture to the deck. */
const MIN_HEIGHT = 140;
/** The deck: a share of the view, in CSS px between a card with three rows of 48 px buttons and a comfortable one. */
const DECK = { share: 0.27, min: 168, max: 320 };
/** The HUD's buttons at the top right (CSS px): the foe's picture keeps clear of them where there is room. */
const HUD = 52;
const FOE_ABOVE = 30;
/** The healthboxes run off the DS screen by some px; here that much inward, so both show their whole frame. */
const BOX_INSET = 8;
/** Doubles: the lower box of the player's side reaches 4 px into the DS's textbox, and it bobs; here both clear the deck. */
const BOX_LIFT = { single: 0, double: 6 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const smooth = (t: number): number => {
  const s = clamp((t - 0.2) / 0.6, 0, 1);
  return s * s * (3 - 2 * s);
};

/** By the row more than the column (0 at (64, 112), 1 at (192, 50)): the screen's top moves up and its bottom does not. */
const height = (x: number, y: number): number => (x - 64) * 0.0039 + (OWN_Y - y) * 0.00808;
/** By the way from the player's Pokémon to the foe's, the middles the moves' particles take (68, 134) and (188, 78): what lies at the foe's feet is the foe's. */
const way = (x: number, y: number): number => ((x - 68) * 120 + (134 - y) * 56) / (120 ** 2 + 56 ** 2);

/** 0 around the player's Pokémon, 1 around the foe's and above both, smooth between. */
export function side(x: number, y: number): number {
  return smooth(Math.max(height(x, y), way(x, y)));
}

/** What the notch and the home indicator take of the canvas (CSS px): the backdrop runs under them, nothing else does. */
export interface StageInsets {
  top: number;
  bottom: number;
}

/** The portrait stage for a canvas of `W` × `H` device px at `dpr`. */
export function portraitStage(W: number, H: number, dpr: number, doubles: boolean, inset: StageInsets): Stage {
  const kind = doubles ? 'double' : 'single';
  const deckH = Math.round(clamp((H / dpr - inset.top - inset.bottom) * DECK.share, DECK.min, DECK.max) * dpr);
  const floor = H - Math.round(inset.bottom * dpr) - deckH;
  const top = Math.round(inset.top * dpr);
  const k = Math.max(1, Math.min(Math.floor(W / MIN_WIDTH[kind]), Math.floor((floor - top) / MIN_HEIGHT)));
  const ui = Math.max(1, Math.min(k, Math.floor(W / MIN_UI_WIDTH)));
  const frame = { x: Math.floor(W / 2) - (WIDTH / 2) * k, y: floor - FLOOR * k, k };
  // The backgrounds' rows: high enough to reach the view's top, but with the foe clear of the HUD's buttons.
  const own = frame.y + OWN_Y * k;
  const ky = Math.max(k, Math.min(Math.ceil(own / OWN_Y), Math.floor((own - top - HUD * dpr - FOE_ABOVE * k) / (OWN_Y - FOE_Y))));
  const rise = (OWN_Y - FOE_Y) * (ky - k);
  const text = { x: Math.floor(W / 2) - (WIDTH / 2) * ui, y: floor - FLOOR * ui, k: ui };
  // Sideways: the pictures inside the view.
  const foeX = Math.min(0, W - (frame.x + SPAN[kind].foe * k));
  const ownX = Math.max(0, -(frame.x + SPAN[kind].own * k));
  const speakerIn = Math.max(0, Math.ceil((frame.x + foeX + (SPEAKER.at + SPEAKER.half) * k - W) / k));
  const by = (s: number) => ({ x: Math.round(ownX + (foeX - ownX) * s), y: Math.round(-rise * s) });
  return {
    frame,
    back: { x: frame.x, y: own - OWN_Y * ky, kx: k, ky },
    boxes: { enemy: { x: BOX_INSET * ui, y: own - rise - (OWN_Y - FOE_Y) * k - FOE_Y * ui, k: ui }, player: { x: W - (WIDTH + BOX_INSET) * ui, y: floor - (FLOOR + BOX_LIFT[kind]) * ui, k: ui } },
    text,
    levelUp: { ...text, x: Math.min(text.x, W - WIDTH * ui) },
    deck: { y: floor, height: deckH },
    shift: (x, y) => by(side(x, y)),
    spread: (x, y) => by(smooth(height(x, y))),
    speaker: (x) => Math.round(speakerIn * clamp((SPEAKER.gone - x) / (SPEAKER.gone - SPEAKER.at), 0, 1)),
    rise: (bottom) => -Math.round((rise * Math.max(0, FLOOR - bottom)) / (FLOOR - FOE_Y)),
  };
}
