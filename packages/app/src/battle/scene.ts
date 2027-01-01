/**
 * The battle scene (single screen): the DS top screen drawn from a `BattleView` on a 2D canvas at a whole
 * number of device pixels per DS pixel, composed as one screen:
 * - Wide screens: the scene and the command card's band under the player's healthboxes (LANDSCAPE_CARD) fill
 *   the height clear of the notch and the home indicator at the largest whole-pixel scale that fits, resting on its bottom;
 *   the backdrop goes on to the glass's edges, the sky extending upward and the ground under the DS's textbox; sideways the backdrop's 512 px map wraps, as the DS BG
 *   layer does. Moves, openings and send-outs fill the same view (wide.ts); in the window, only the DS's screen.
 * - Portrait: a stage over a command deck (stage.ts), the foe higher than on the DS and both sides drawn bigger;
 *   the deck holds the textbox.
 * Positions are the decomp's (docs/decisions.md: 2D art import): in landscape platforms, battlers, healthboxes and the
 * textbox keep their DS relations at any size; in portrait each side keeps them. While the card shows a prompt it
 * replaces the textbox.
 *
 * Packs without battle art (the fixture) get a plain backdrop, plain platforms and a placeholder battler:
 * the scene still shows the battle's state. A pack that has the art never gets them: `preload` loads the
 * battle's art during the encounter cut-in (the app holds the game on the black screen until it is in,
 * as the DS loads during the encounter flash), and until it is in the scene stays black.
 */
import { reducedMotion } from '@opensinnoh/render/motion';
import { touch, type Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { deskScale, type Insets, NO_INSETS, type Rect } from '../layout.ts';
import { type Frame, portraitStage, type Stage } from './stage.ts';
import { type AnimBattlerView, type AnimBgMonView, type AnimParticle, type AnimPicture, type AnimSpriteView, type AssetRef, type AssetSource, type BattlerView, type BattleView, type LoadedFont, type PartyGaugeView, type Registries, type Ui2dSheet } from '@opensinnoh/contracts';
import { barColor, gaugeCells } from '@opensinnoh/battle/formulas';
import { drawText, menuFont, textWidth } from '@opensinnoh/text';
import { plainText } from '@opensinnoh/menus';
import { tint, type Inks } from '../tint.ts';
import { PALETTES } from '../ui/pixel-font.ts';
import { levelMark } from '../ui/strings.ts';
import { capFade, capFlash, FadeLimiter } from '@opensinnoh/render/flash';
import { frameAt, trainerFlash, trainerFrame, windowBelow } from './frames.ts';
import { litGround, litPicture, shadeImage, type BattleLight } from './light.ts';
import { cutInDrawsArt, cutInEnded, CutIns, cutInSheets } from './cut-ins.ts';
import { type ArtRows, carry, limitFlash, veil, waveRows, type WideArt, wideArt, wrap } from './wide.ts';
import { applyBattlerTransform, applyEntrance, battlerTransform, css555, drawBgMon, fadeImage, mosaicImage, ParticleTextures } from './anim/draw.ts';

export const SCENE = { width: 256, height: 192 } as const;

/**
 * Landscape (a window or a scene filling the view): the command card's band in DS px, under the player's
 * healthboxes so they stay in view (the DS keeps them on the main screen while the touch screen shows the
 * commands): singles under the player's box (its art ends at y 136), doubles under both boxes, and their 1 px bob. The
 * scene and the band are one composition, `top + height` DS px tall.
 */
export const LANDSCAPE_CARD = { single: { top: 140, height: 84 }, double: { top: 150, height: 84 } } as const;
/** Window mode: at least this many CSS px of field around the framed scene. */
const WINDOW_MARGIN = 32;
/** Window mode: the smallest scale (CSS px per DS px) worth a window; below it the scene fills the view. */
const WINDOW_MIN_SCALE = 3;
/** The field around the window: darkened by this much. */
const WINDOW_DIM = 0.55;

/**
 * Window mode's scale (CSS px per DS px), or 0 when the scene should fill the view (portrait, phones in
 * landscape, small laptops): landscape views where a ×3 scene fits with the margin get a window, at the DS
 * screens' desktop scale (layout.ts `deskScale`) or what fits.
 */
export function panelScale(width: number, height: number, portrait: boolean): number {
  if (portrait) return 0;
  const fit = Math.min(Math.floor((width - 2 * WINDOW_MARGIN) / SCENE.width), Math.floor((height - 2 * WINDOW_MARGIN) / SCENE.height));
  if (fit < WINDOW_MIN_SCALE) return 0;
  return Math.min(fit, deskScale(height));
}

/** The caught Pokémon alone (decomp SEQ_CATCH_MON_SKIP_POKEDEX): its picture's centre. */
const CAUGHT_AT = { x: 128, y: 72 };
/** Battler centres and healthbox anchors in DS px (decomp battle_display.c, healthbox.c). */
const POS = {
  enemy: { x: 192, y: 50, healthbox: { x: 58, y: 36 } },
  player: { x: 64, y: 112, healthbox: { x: 192, y: 116 } },
} as const;
/**
 * Doubles: the four battlers' centres and healthbox anchors by DS battler id, from docs/research/double-battles.md
 * §4 (decomp gBattlerEncounterX/gEncounterCoords, healthbox.c HEALTHBOX_*_OFFSET_*_SLOT_*). Trainers that stand at
 * their battlers' spots (two enemy trainers, every trainer of a 2vs2) use the same centres.
 */
const DOUBLES_POS = [
  { x: 40, y: 112, healthbox: { x: 192, y: 103 } },
  { x: 216, y: 50, healthbox: { x: 64, y: 16 } },
  { x: 80, y: 120, healthbox: { x: 198, y: 132 } },
  { x: 176, y: 42, healthbox: { x: 58, y: 45 } },
] as const;
/**
 * Where the trainers stand (decomp BattleDisplay_InitTaskSetTrainerEncounter: 2vs2, or TAG for the enemy trainers,
 * use the battler's slot; otherwise the side's solo spot): two enemy trainers at enemies 1 and 2, the player and an
 * AI partner at players 1 and 2; a lone trainer (singles, a double trainer, the player against a pair) solo.
 */
function trainerSpots(topology: BattleView['topology']): Record<'enemy' | 'enemy2' | 'player' | 'partner', { x: number; y: number }> {
  const pair = topology === 'trainer-pair' || topology === 'ai-partner';
  return { enemy: pair ? DOUBLES_POS[1] : POS.enemy, enemy2: DOUBLES_POS[3], player: topology === 'ai-partner' ? DOUBLES_POS[0] : POS.player, partner: DOUBLES_POS[2] };
}
/**
 * While the player picks a command, move or target, the acting battler's healthbox bobs by this much and its Pokémon by
 * as much the other way (decomp Healthbox_Task_Bob, 20° a frame, y = sin × 1.5 truncated; the sprite's starts half a
 * turn on).
 */
function actorBob(view: BattleView, battler: number): number {
  const p = view.prompt;
  if (!p || (p.kind !== 'command' && p.kind !== 'fight' && p.kind !== 'target') || p.actor !== battler) return 0;
  return Math.trunc(Math.sin((((view.tick * 20) % 360) * Math.PI) / 180) * 1.5);
}
/** A foe's shadow lies this far under its place (decomp MON_SPRITE_SHADOW_Y), however high it hovers or moves. */
const SHADOW_DY = 36;
/** The substitute's doll has the small shadow, right under it (decomp ov12_02238390). */
const DOLL_SHADOW = { size: 1, x: 0 };
/** Draw order on a side: the back slot first (the enemy's second, the player's first). */
const drawOrder = (side: BattlerView['side'], battlers: readonly BattlerView[]) => battlers.filter((b) => b.side === side).sort((a, b) => (side === 'enemy' ? b.position - a.position : a.position - b.position));
/**
 * Healthbox parts in the sheet's own pixels (decomp healthbox.c VRAM transfers, mapped to the 128×64 cell). The
 * player's doubles boxes (healthbox_player_doubles, HEALTHBOX_TYPE_PLAYER_SLOT_*) toggle the gauge and HP numbers
 * and have no EXP bar; the enemy's doubles boxes are the solo enemy box.
 */
const HEALTHBOX = {
  player: { name: [24, 16], level: [88, 16], gauge: [72, 32], status: [32, 32], hp: [64, 40], maxHp: [96, 40], exp: [24, 48] },
  playerDoubles: { name: [16, 16], level: [80, 16], gauge: [64, 32], status: [24, 32] },
  enemy: { name: [8, 16], level: [72, 16], gauge: [56, 32], status: [16, 32], caught: [8, 32] },
} as const;
/**
 * The numbers (decomp HealthBox_DrawLevelNumber / DrawCurrentHP / DrawMaxHP): 8 px per digit from the
 * `healthbox/digits` glyphs. The level starts right after the "Lv" glyph, 4 rows down (the decomp writes
 * the glyph's rows into the lower half of one tile row and the upper half of the next); current HP is
 * right-aligned in 3 digits before the box's "/", max HP left-aligned after it.
 */
const NUMBERS = {
  player: { level: [104, 20], hp: [64, 40], maxHp: [96, 40] },
  playerDoubles: { level: [96, 20] },
  enemy: { level: [88, 20] },
} as const;
/** The textbox: window (2, 19), 27×4 tiles, in the message frame the FRAME option picks (decomp BattleSystem_GetOptionsFrame). */
const TEXTBOX = { x: 16, y: 152, width: 216, height: 32 };
/** The level-up window's interior. */
const LEVEL_UP = { x: 136, y: 56, width: 112, height: 96 };
const messageFrame = (frame: number) => `ui2d/windows/message_box_${String(frame).padStart(2, '0')}`;

/** The battle backgrounds' art: 160 rows, the ground's last ones going on under it (on the DS, black behind the textbox), the sky's above it. */
const BACKDROP_ROWS: ArtRows = { top: 0, bottom: 160, up: 40, down: 80 };
/** Portrait: the deck under the stage, the command card's slate (battle.css). */
const DECK_FILL = '#283040';

type Img = ImageBitmap;
type Drawn = { sheet: Ui2dSheet; img: Img | HTMLCanvasElement };

export class BattleScene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly images = new Map<AssetRef, Img | null>();
  private pending = 0;
  /** Reduce flashing, over a move's fades of the backdrop, of the picture in its place and of each battler. */
  private readonly backdropFade = new FadeLimiter();
  private readonly switchedFade = new FadeLimiter();
  private readonly battlerFades = new Map<number, FadeLimiter>();
  private scale = 1;
  private origin = { x: 0, y: 0 };
  /** The scene's rect in CSS px within the canvas (for the command card's placement). */
  rect = { x: 0, y: 0, width: 0, height: 0 };
  private readonly scratch = document.createElement('canvas');
  /** The same for a picture under the mosaic, which is read back. */
  private readonly blocks = document.createElement('canvas');
  /** Portrait: the stage and the deck under it (stage.ts); null in landscape, which keeps the DS's one frame. */
  private stage: Stage | null = null;
  /** Window mode: the scene's CSS px per DS px (0: the scene fills the view). */
  private panel = 0;
  /** The scene has been fully shown (its intro fade ended): a later fade is the exit. */
  private opened = false;
  /** The battle on screen has two battlers a side (`setDoubles`, before each frame's layout). */
  private doubles = false;
  /** The art the battle on screen opens with (`preload`); the scene stays black until all of it is in. */
  private need: AssetRef[] = [];
  /** Cinematic: the light on the battle on screen (light.ts), and its art in that light, by image; null draws the DS's. */
  private light: BattleLight | null = null;
  private readonly lit = new Map<AssetRef, HTMLCanvasElement>();
  private shade: { key: string; x: number; y: number; img: HTMLCanvasElement } | null = null;
  /** An image that failed to load: the next draw throws (no silent fallback). */
  private failed: Error | null = null;
  /** Placeholder draws (packs without art), for tests: a pack with the art must never draw one. */
  placeholders = 0;
  /** Last drawn healthbox bounds in CSS px within the canvas, for structural browser checks. */
  healthboxes: { battler: number; x: number; y: number; width: number; height: number; hpDisplay: 'bar' | 'numbers' | 'both' }[] = [];
  /** Move animations' particle textures, tinted and tiled as drawn. */
  private readonly particles = new ParticleTextures((id) => this.sheet(id));
  /** The encounter cut-ins over the field. */
  private readonly cutIns = new CutIns({ registries: () => this.deps.registries(), sheet: (id) => this.sheet(id), ns: (path) => this.ns(path), font: () => this.deps.font(), player: () => this.deps.playerCutIn() });
  /** The battlers of the view being drawn (a swapped picture takes its gender and shininess from its battler). */
  private battlers: BattlerView[] = [];
  /** The system asks for less motion: nothing bobs while the player picks a command. */
  private readonly calm = reducedMotion();
  /** The moves' backgrounds made to cover the view on screen (wide.ts), by sheet and cell. */
  private readonly moveBgs = new Map<string, WideArt>();
  /** A second scratch canvas: BG2's picture. */
  private readonly bgMonCanvas = document.createElement('canvas');

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly deps: { registries: () => Registries; assets: AssetSource; font: () => LoadedFont; frame: () => number; /** The player's picture in the League's cut-in. */ playerCutIn: () => Id },
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Images still loading for the battle on screen. */
  loading(): boolean {
    return this.pending > 0;
  }

  /** Sizes the canvas (CSS px of the main view) and places the scene (see the header) inside `insets`. */
  resize(width: number, height: number, dpr: number, portrait: boolean, insets: Insets): void {
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.size = { width, height, dpr, portrait, insets };
    this.layoutScene();
  }

  /** The battle on screen has two battlers a side (or not): places the scene again when that changes. */
  setDoubles(doubles: boolean): void {
    if (doubles === this.doubles) return;
    this.doubles = doubles;
    this.layoutScene();
  }

  /** Landscape: the command card's band (LANDSCAPE_CARD) for the battle on screen. */
  get cardBand(): { top: number; height: number } {
    return LANDSCAPE_CARD[this.doubles ? 'double' : 'single'];
  }

  /** The view `resize` gave, kept to place the scene again when the battle's topology changes the allowed crop. */
  private size: { width: number; height: number; dpr: number; portrait: boolean; insets: Insets } = { width: 1, height: 1, dpr: 1, portrait: false, insets: NO_INSETS };

  private clearMoveBgs(): void {
    for (const bg of this.moveBgs.values()) {
      if (bg.img instanceof HTMLCanvasElement) bg.img.width = bg.img.height = 0;
    }
    this.moveBgs.clear();
  }

  private clearLit(): void {
    for (const c of this.lit.values()) c.width = c.height = 0;
    this.lit.clear();
    if (this.shade) {
      this.shade.img.width = this.shade.img.height = 0;
      this.shade = null;
    }
  }

  private layoutScene(): void {
    this.clearMoveBgs();
    const { dpr, portrait, insets } = this.size;
    this.stage = portrait ? portraitStage(this.canvas.width, this.canvas.height, dpr, this.doubles, insets) : null;
    if (this.stage) {
      const { frame, deck } = this.stage;
      this.panel = 0;
      this.scale = frame.k;
      this.origin = { x: frame.x, y: frame.y };
      this.rect = { x: 0, y: 0, width: this.canvas.width / dpr, height: deck.y / dpr };
      return;
    }
    // The part clear of the notch and the home indicator, in device px: the scene is placed in it.
    const width = this.size.width - insets.left - insets.right;
    const height = this.size.height - insets.top - insets.bottom;
    const [left, top] = [Math.round(insets.left * dpr), Math.round(insets.top * dpr)];
    const W = Math.round(width * dpr);
    const H = Math.round(height * dpr);
    const fitW = Math.max(1, Math.floor(W / SCENE.width));
    const band = this.cardBand;
    this.panel = panelScale(width, height, false);
    const composedHeight = band.top + band.height;
    // The window's scale or, filling the view, the width's, at most the one at which the scene and the card's band
    // fit the height.
    this.scale = Math.max(1, Math.min(this.panel ? Math.floor(this.panel * dpr) : fitW, Math.floor(H / composedHeight)));
    const w = SCENE.width * this.scale;
    const h = SCENE.height * this.scale;
    this.origin = { x: left + Math.floor((W - w) / 2), y: top + (this.panel ? Math.floor((H - composedHeight * this.scale) / 2) : H - composedHeight * this.scale) };
    this.rect = { x: this.origin.x / dpr, y: this.origin.y / dpr, width: w / dpr, height: h / dpr };
  }

  /** The command card's place: CSS px within the canvas, and CSS px per DS px. Landscape: the band; portrait: the deck. */
  get cardPlace(): { top: number; height: number; k: number } {
    const { dpr } = this.size;
    const k = this.scale / dpr;
    if (this.stage) return { top: this.stage.deck.y / dpr, height: this.stage.deck.height / dpr, k };
    return { top: this.rect.y + this.cardBand.top * k, height: this.cardBand.height * k, k };
  }

  /** Where what the DS has at (x, y) is drawn: CSS px within the canvas (for tests). */
  drawnAt(x: number, y: number): { x: number; y: number } {
    const { dpr } = this.size;
    const s = this.shift(x, y);
    return { x: (this.origin.x + s.x + x * this.scale) / dpr, y: (this.origin.y + s.y + y * this.scale) / dpr };
  }

  /** The frame that puts the caught Pokémon alone (its centre at DS CAUGHT_AT) on the scene: portrait, in the middle of the stage. */
  private get caughtFrame(): Frame {
    const k = this.scale;
    if (!this.stage) return { ...this.origin, k };
    const top = Math.round(this.size.insets.top * this.size.dpr);
    return { x: Math.round(this.canvas.width / 2 - CAUGHT_AT.x * k), y: Math.round((top + this.stage.deck.y) / 2 - CAUGHT_AT.y * k), k };
  }

  /** The caught Pokémon's picture on that frame, in CSS px within the canvas. */
  get caughtRect(): Rect {
    const { dpr } = this.size;
    const { x, y, k } = this.caughtFrame;
    return { x: (x + (CAUGHT_AT.x - 40) * k) / dpr, y: (y + (CAUGHT_AT.y - 40) * k) / dpr, width: (80 * k) / dpr, height: (80 * k) / dpr };
  }

  /** After a catch: the Pokémon alone on the backdrop and the scene's black, over it or, once it has come from its entry, behind it. */
  private drawCaught({ mon, black, lit }: NonNullable<BattleView['caught']>): void {
    if (lit) this.layer('source-over', '#000', black);
    const sprites = mon && this.deps.registries().pokemonSprites.get(mon.species);
    if (mon && sprites) {
      const form = sprites.forms[mon.form] ?? sprites.forms[0]!;
      const face = (mon.gender === 'female' && form.frontFemale) || form.front;
      const img = this.image(mon.shiny ? form.shinyAtlas : form.atlas);
      if (img) this.within(this.caughtFrame, () => this.blit(img, 0, face.y, 80, 80, CAUGHT_AT.x - 40, CAUGHT_AT.y - 40));
    }
    if (!lit) this.layer('source-over', '#000', black);
  }

  /** How far from the scene's frame what the DS has at (x, y) is drawn (device px; stage.ts): nowhere in landscape. */
  private shift(x: number, y: number): { x: number; y: number } {
    return this.stage ? this.stage.shift(x, y) : { x: 0, y: 0 };
  }

  /** Draws in another frame: its scale, and where DS (0, 0) lands. */
  private within(f: Frame, draw: () => void): void {
    const { origin, scale } = this;
    this.origin = { x: f.x, y: f.y };
    this.scale = f.k;
    draw();
    this.origin = origin;
    this.scale = scale;
  }

  /** Draws a thing at DS (x, y) where the stage has that point. */
  private shifted(x: number, y: number, draw: () => void): void {
    const s = this.shift(x, y);
    this.within({ x: this.origin.x + s.x, y: this.origin.y + s.y, k: this.scale }, draw);
  }

  /** The backgrounds' frame: the scene's, or the portrait stage's taller rows. */
  private get back(): { x: number; y: number; kx: number; ky: number } {
    return this.stage?.back ?? { x: this.origin.x, y: this.origin.y, kx: this.scale, ky: this.scale };
  }

  /** The battle is a framed window over the (dimmed) field: the field shows around it. */
  get windowed(): boolean {
    return this.panel > 0;
  }

  /** Lights the battle (null: the DS's look). */
  setLight(light: BattleLight | null): void {
    this.light = light;
    this.clearLit();
  }

  /** Releases transient battle canvases and prunes least-recently-used decoded battle images once a battle closes. */
  release(maxImages = 128): void {
    this.particles.clear();
    this.cutIns.clear();
    this.clearMoveBgs();
    this.clearLit();
    this.battlerFades.clear();
    this.need = [];
    this.battlers = [];
    this.scratch.width = this.scratch.height = 0;
    this.blocks.width = this.blocks.height = 0;
    this.bgMonCanvas.width = this.bgMonCanvas.height = 0;
    if (this.images.size <= maxImages) return;
    for (const [ref, img] of this.images) {
      if (this.images.size <= maxImages) break;
      if (!img) continue;
      this.images.delete(ref);
      img.close();
    }
  }

  /** An image in the battle's light: a part of the scene, or someone in it. */
  private inLight(ref: AssetRef, how: (art: Img, light: BattleLight) => HTMLCanvasElement): Img | HTMLCanvasElement | null {
    const img = this.image(ref);
    if (!img || !this.light) return img;
    let lit = this.lit.get(ref);
    if (!lit) this.lit.set(ref, (lit = how(img, this.light)));
    return lit;
  }

  private image(ref: AssetRef): Img | null {
    if (this.images.has(ref)) {
      const img = this.images.get(ref)!;
      if (img) touch(this.images, ref);
      return img;
    }
    this.images.set(ref, null);
    this.pending++;
    void this.deps.assets
      .get(ref)
      .then((blob) => createImageBitmap(blob))
      .then((img) => this.images.set(ref, img))
      .catch((e: unknown) => {
        this.failed = new Error(`battle scene: cannot load ${ref}: ${(e as Error).message}`, { cause: e });
      })
      .finally(() => this.pending--);
    return null;
  }

  /**
   * Starts loading the art a battle opens with: the backdrop and platforms, the healthboxes, digits and
   * textbox, both trainers, and every Pokémon that can come out (`mons`: the player's party and the foe's).
   * The art of later moments (move animations, balls) still loads when first drawn.
   */
  preload(view: BattleView, mons: { species: Id; form: number; shiny: boolean }[], trainers: Id[]): void {
    const reg = this.deps.registries();
    const sheet = (id: Id | undefined) => (id && reg.ui2d.get(id)?.atlas) || null;
    const bg = view.background ? reg.battleBackgrounds.get(view.background) : undefined;
    const terrain = view.terrain ? reg.battleTerrains.get(view.terrain) : undefined;
    this.opened = false;
    const refs: (AssetRef | null)[] = [
      bg?.[view.time] ?? null,
      sheet(terrain?.enemy[view.time]),
      sheet(terrain?.player[view.time]),
      ...(view.opening?.textures ?? []).map(sheet),
      ...['enemy', view.kind === 'safari' ? 'safari' : view.topology === 'single' ? 'player_singles' : 'player_doubles', 'parts', 'digits'].map((n) => sheet(this.ns(`ui2d/battle/healthbox/${n}`))),
      sheet(this.ns(messageFrame(this.deps.frame()))),
      ...(view.transition ? [...cutInSheets(view.transition.cutIn).map((n) => this.ns(n)), this.deps.playerCutIn()] : []).map(sheet),
      ...['shadows', 'party_gauge', 'substitute'].map((n) => sheet(this.ns(`ui2d/battle/${n}`))),
      ...trainers.flatMap((c) => [sheet(reg.trainerSprites.get(c)?.front), sheet(reg.trainerSprites.get(c)?.back)]),
      ...mons.map((m) => {
        const sprites = reg.pokemonSprites.get(m.species);
        const form = sprites?.forms[m.form] ?? sprites?.forms[0];
        return form ? (m.shiny ? form.shinyAtlas : form.atlas) : null;
      }),
    ];
    this.need = [...new Set(refs.filter((r): r is AssetRef => r !== null))];
    for (const r of this.need) this.image(r);
  }

  /** The preloaded art is in (throws if an image failed to load). */
  ready(): boolean {
    if (this.failed) throw this.failed;
    return this.need.every((r) => this.images.get(r));
  }

  /** The game waits: the cut-in has come to pictures that are not in yet (its own, or at its end the battle's). */
  waits(t: NonNullable<BattleView['transition']>): boolean {
    if (this.failed) throw this.failed;
    return cutInEnded(t) ? !this.ready() : cutInDrawsArt(t) && !this.cutIns.ready(t);
  }

  /** The preloaded art not in yet (for the hold watchdog's error). */
  missing(): AssetRef[] {
    return this.need.filter((r) => !this.images.get(r));
  }

  /** A sheet whose cells stand in the battle's light. */
  private litSheet(id: Id | null | undefined, how: typeof litGround): Drawn | null {
    const s = this.sheet(id);
    return s && { sheet: s.sheet, img: this.inLight(s.sheet.atlas, how)! };
  }

  private sheet(id: Id | null | undefined): { sheet: Ui2dSheet; img: Img } | null {
    if (!id) return null;
    const sheet = this.deps.registries().ui2d.get(id);
    if (!sheet) throw new Error(`battle scene: no ui2d sheet ${id}`);
    const img = this.image(sheet.atlas);
    return img ? { sheet, img } : null;
  }

  /** A sheet cell with its origin at DS (x, y). */
  private cell(s: Drawn | null, n: number, x: number, y: number): void {
    const c = s?.sheet.cells[n];
    if (!s || !c) return;
    this.blit(s.img, c.x, c.y, c.w, c.h, x - c.ox, y - c.oy);
  }

  private part(name: string, x: number, y: number): void {
    const s = this.sheet(this.ns('ui2d/battle/healthbox/parts'));
    if (!s) return;
    const i = s.sheet.names?.indexOf(name) ?? -1;
    if (i < 0) throw new Error(`battle scene: no healthbox part ${name}`);
    this.cell(s, i, x, y);
  }

  private ns(path: string): Id {
    const id = [...this.deps.registries().newGame.keys()][0]!;
    return `${id.slice(0, id.indexOf(':'))}:${path}` as Id;
  }

  /** Draws an image region at DS px (x, y) at the scene scale. */
  private blit(img: CanvasImageSource, sx: number, sy: number, w: number, h: number, x: number, y: number, scale = 1): void {
    const k = this.scale;
    this.ctx.drawImage(img, sx, sy, w, h, this.origin.x + Math.round(x * k), this.origin.y + Math.round(y * k), Math.round(w * k * scale), Math.round(h * k * scale));
  }

  /** `blit`, left and right swapped. */
  private mirrored(img: CanvasImageSource, sx: number, sy: number, w: number, h: number, x: number, y: number): void {
    const { ctx } = this;
    const k = this.scale;
    ctx.save();
    ctx.translate(this.origin.x + (x + w) * k, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, w, h, 0, this.origin.y + y * k, w * k, h * k);
    ctx.restore();
  }

  private fill(color: string, x: number, y: number, w: number, h: number): void {
    const k = this.scale;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(this.origin.x + x * k, this.origin.y + y * k, w * k, h * k);
  }

  /** Draws the battle; `field` is the field view's canvas, just rendered this frame (the transition cuts it up); `next`: what the exit fades to (`Game.afterBattle`). */
  draw(view: BattleView, field: HTMLCanvasElement, next: ReturnType<Game['afterBattle']>): void {
    const { ctx, canvas } = this;
    this.healthboxes = [];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (view.transition) {
      this.cutIns.draw(ctx, field, view.transition);
      return;
    }
    if (!this.ready()) {
      // The art is still loading (the app holds the game here): black, as the cut-in left the screen.
      this.layer('source-over', '#000', 1);
      return;
    }
    if (view.fade === 0) this.opened = true;
    if (this.panel) {
      this.drawFrame();
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.origin.x, this.origin.y, SCENE.width * this.scale, SCENE.height * this.scale);
      ctx.clip();
    }
    this.battlers = view.battlers;
    this.drawBackdrop(view);
    // Until the flash lifts both sides wait outside the DS's screen: a wider or taller view does not show them there.
    const waiting = view.opening?.amount === 16;
    if (!waiting && !view.caught?.mon) this.drawPlatforms(view);
    // BG2's picture under the 3D layer (its priority equal: the 3D layer wins), over the backdrop.
    if (view.anim?.bgMon && !view.anim.bgMon.front) this.drawBgMon(view.anim.bgMon);
    // Trainers: a lone one at its side's solo spot; two enemy trainers and every trainer of a 2vs2 at their battlers'
    // spots (decomp BattleDisplay_InitTaskSetTrainerEncounter), the back slot drawn first.
    const spots = trainerSpots(view.topology);
    // With its Pokémon out (a leader's words at its last one) a trainer keeps its place beside it, not behind it.
    const alone = !view.battlers.some((b) => b.side === 'enemy' && b.visible);
    if (view.enemyTrainer2 && !waiting) this.shifted(spots.enemy2.x, spots.enemy2.y, () => this.drawEnemyTrainer(view.enemyTrainer2!, spots.enemy2, view.tick, alone));
    if (view.enemyTrainer && !waiting) this.shifted(spots.enemy.x, spots.enemy.y, () => this.drawEnemyTrainer(view.enemyTrainer!, spots.enemy, view.tick, alone));
    // The terrain's flash, under the Pokémon.
    if (view.opening) this.layer('source-over', css555(view.opening.color), view.opening.white ? capFlash(view.opening.amount / 16) : view.opening.amount / 16);
    const battlers = waiting ? [] : view.battlers;
    const bob = (b: BattlerView) => (this.calm.matches ? 0 : actorBob(view, b.battler));
    // Giratina in the Distortion World has no shadow (decomp BATTLE_STATUS_GIRATINA).
    if (!view.anim?.hideShadows && !view.terrain?.endsWith(':TERRAIN_GIRATINA')) for (const b of battlers) if (b.side === 'enemy') this.drawShadow(b, battlerTransform(view.anim, b.battler));
    for (const b of drawOrder('enemy', battlers)) this.drawBattler(b, battlerTransform(view.anim, b.battler));
    if (view.trainer && !waiting) this.shifted(spots.player.x, spots.player.y, () => this.drawTrainer(view.trainer!, spots.player));
    if (view.partnerTrainer && !waiting) this.shifted(spots.partner.x, spots.partner.y, () => this.drawTrainer(view.partnerTrainer!, spots.partner));
    for (const b of drawOrder('player', battlers)) this.drawBattler(b, battlerTransform(view.anim, b.battler), undefined, -bob(b));
    if (view.anim?.bgMon?.front) this.drawBgMon(view.anim.bgMon);
    // The terrain's particles as the scene opens; the send-out effect's (a capsule's seals or the ball's burst), like an animation's.
    // Filling the view they spread over all of the picture, down to where it ends; in the window, over the DS's screen.
    const opening = view.opening?.particles ?? [];
    const burst = (x: number, y: number, { at }: AnimParticle) => (at ? this.shift(...at) : (this.stage?.spread(x, y) ?? { x: 0, y: 0 }));
    const sendOut = view.sendOut ?? [];
    if (opening.length || sendOut.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, this.stage ? this.stage.deck.y : canvas.height);
      ctx.clip();
      this.particles.draw(ctx, opening, this.origin, this.scale, (_x, _y, { m: [, b, , d, , f] }) => ({ x: 0, y: this.stage?.rise(f + Math.max(0, b, d, b + d)) ?? 0 }));
      this.particles.draw(ctx, sendOut, this.origin, this.scale, burst);
      ctx.restore();
    }
    if (view.anim) {
      // The move animation's sprite copies, then its particles, over the battlers and under the healthboxes.
      if (view.anim.curtain) {
        const { top, bottom } = view.anim.curtain;
        const { y, ky } = this.back;
        ctx.fillStyle = '#000';
        if (top > 0) ctx.fillRect(0, 0, canvas.width, y + top * ky);
        // From the screen's bottom or the stage's floor, as far as it shows over the DS's textbox, and what is under it.
        const floor = this.origin.y + (SCENE.height - bottom) * this.scale;
        if (bottom > 0) ctx.fillRect(0, floor, canvas.width, canvas.height - floor);
      }
      for (const c of view.anim.sprites) {
        const b = view.battlers.find((v) => v.battler === c.battler);
        if (c.kind === 'pokemon' && b) this.drawBattler(b, null, c);
        else if (c.kind === 'cell') this.shifted(c.x, c.y, () => this.drawAnimCell(c));
      }
      if (view.anim.overlay) this.drawOverlay(view, view.anim.overlay);
      const particles = limitFlash(view.anim.particles);
      this.particles.draw(ctx, this.panel ? particles : particles.map(veil), this.origin, this.scale, burst);
    }
    const box = (side: BattlerView['side'], draw: () => void) => (this.stage ? this.within(this.stage.boxes[side], draw) : draw());
    for (const b of view.battlers) if (b.healthbox.visible && !view.anim?.hideHealthboxes) box(b.side, () => this.drawHealthbox(b, bob(b)));
    if (view.safari?.healthbox.visible && !view.anim?.hideHealthboxes) box('player', () => this.drawSafariHealthbox(view.safari!));
    for (const g of view.partyGauges ?? []) box(g.side, () => this.drawPartyGauge(g));
    // The ball is an OBJ above the healthboxes (its arc passes the enemy's box).
    if (view.ball) this.shifted(view.ball.x, view.ball.y, () => this.drawBall(view.ball!));
    // A trainer's intro flashes everything but the textbox (BG1).
    this.layer('source-over', '#fff', capFlash(this.introFlash(view) / 16));
    if (this.stage) {
      ctx.fillStyle = DECK_FILL;
      ctx.fillRect(0, this.stage.deck.y, canvas.width, canvas.height - this.stage.deck.y);
    }
    // The card covers the textbox while it shows a choice.
    if (!view.prompt) {
      if (this.stage) this.within(this.stage.text, () => this.drawTextbox(view));
      else this.drawTextbox(view);
    }
    if (view.levelUp) {
      if (this.stage) this.within(this.stage.levelUp, () => this.drawLevelUp(view.levelUp!));
      else this.drawLevelUp(view.levelUp);
    }
    if (view.caught) this.drawCaught(view.caught);
    if (this.panel) {
      // The exit fades the window out over the field, then the dim lifts; the intro comes out of black. An evolution has
      // the window next, and the blackout the whole view: that much fades to black.
      const exit = this.opened ? view.fade : 0;
      if (next === 'evolution') this.layer('source-over', '#000', exit);
      ctx.restore();
      if (!next) this.layer('destination-out', '#000', exit);
      this.layer('destination-over', '#080c14', WINDOW_DIM * (next ? 1 : 1 - exit));
      if (!this.opened || next === 'blackout') this.layer('source-over', '#000', view.fade);
    } else this.layer('source-over', '#000', view.fade);
  }

  /** Only black at `alpha` over the field: the view, or the battle's window, whose dim lifts with it (`dim`: an evolution scene has its own). */
  black(alpha: number, window: boolean, dim = true): void {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!window) return this.layer('source-over', '#000', alpha);
    this.drawFrame();
    this.fill('#000', 0, 0, SCENE.width, SCENE.height);
    this.layer('destination-out', '#000', 1 - alpha);
    if (dim) this.layer('destination-over', '#080c14', WINDOW_DIM * alpha);
  }

  /** Fills the whole canvas with `color` at `alpha` in a composite mode. */
  private layer(mode: GlobalCompositeOperation, color: string, alpha: number): void {
    if (alpha <= 0) return;
    const { ctx, canvas } = this;
    ctx.globalCompositeOperation = mode;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Window mode: the scene's frame (the command card's two slate rings) and its hard drop shadow, 1 DS px each. */
  private drawFrame(): void {
    const { ctx } = this;
    const d = this.scale;
    const { x, y } = this.origin;
    const w = SCENE.width * d;
    const h = SCENE.height * d;
    ctx.fillStyle = 'rgb(8 12 20 / 0.45)';
    ctx.fillRect(x - 2 * d, y + 2 * d, w + 4 * d, h + 2 * d);
    ctx.fillStyle = '#10141c';
    ctx.fillRect(x - 2 * d, y - 2 * d, w + 4 * d, h + 4 * d);
    ctx.fillStyle = '#4a5670';
    ctx.fillRect(x - d, y - d, w + 2 * d, h + 2 * d);
  }

  private drawBackdrop(view: BattleView): void {
    const { ctx } = this;
    // A move animation's BG shake scrolls the backdrop layer; its palette fade blends it toward a colour.
    const bgFx = view.anim?.bg;
    ctx.save();
    if (bgFx?.grayscale) ctx.filter = 'grayscale(1)';
    this.drawBackdropLayer(view, bgFx?.dx ?? 0, bgFx?.dy ?? 0);
    if (this.light) this.drawShade(this.light);
    ctx.restore();
    // A move animation's flashes of the backdrop are limited by Reduce flashing.
    const fade = this.backdropFade.apply(bgFx?.fade ?? null);
    if (fade) this.layer('source-over', css555(fade.color), fade.amount / 16);
    if (bgFx?.effect) this.drawSwitchedBg(bgFx.effect);
    if (bgFx?.custom) this.drawCustomBg(bgFx.custom);
  }

  /** A background loaded into BG2 (Surf's and Muddy Water's waves): the cell at the 512×512 layer's top-left, at its weight. */
  private drawCustomBg(c: NonNullable<NonNullable<BattleView['anim']>['bg']['custom']>): void {
    const s = this.sheet(c.sheet);
    const cell = s?.sheet.cells[c.cell];
    if (!s || !cell || c.alpha <= 0) return;
    this.ctx.save();
    this.ctx.globalAlpha = c.alpha;
    // The layer's one copy that the screen can show.
    const dy = ((((c.dy + 255) % 512) + 512) % 512) - 255;
    const wave = this.wideBg(c.sheet, c.cell, () => ({ img: this.cut(s.img, cell), x: 0, y: 0, width: cell.w, repeats: true, rows: this.panel ? { ...waveRows(c.cell), up: 0, down: 0 } : waveRows(c.cell) }));
    this.drawLayer(wave, c.dx, dy);
    this.ctx.restore();
  }

  /** BG2 holding a battler's picture (LoadPokemonSpriteIntoBg). */
  private drawBgMon(m: AnimBgMonView): void {
    const pic = this.picture(m.picture);
    if (!pic?.img) return;
    const c = this.bgMonCanvas;
    const g = resetCanvas(c, 80, 80);
    g.drawImage(pic.img, pic.x, pic.y, 80, 80, 0, 0, 80, 80);
    fadeImage(g, 80, 80, m.fade);
    // Where its middle shows on the screen (the layer wraps at 512; a line of its own scroll sways around it).
    const [mx, my] = m.lines ? m.lines[Math.floor(SCENE.height / 2)]! : [m.x, m.y];
    const on = (v: number) => ((((-v + 256) % 512) + 512) % 512) - 256 + 40;
    this.shifted(on(mx), on(my), () => drawBgMon(this.ctx, c, m, this.origin, this.scale));
  }

  /**
   * A picture's first 80×80 frame, its place in its image and its height: a battler's form and face (of its gender and
   * shininess when it is on the field: those it shows, its `look` after Transform), or the substitute's doll. Null: no art.
   */
  private picture(p: AnimPicture): { img: Img | HTMLCanvasElement | null; x: number; y: number; yOffset: number } | null {
    const name = p.back ? 'back' : 'front';
    if (p.substitute) {
      const sheet = this.deps.registries().ui2d.get(this.ns('ui2d/battle/substitute'));
      if (!sheet) return null;
      const cell = sheet.cells[sheet.names!.indexOf(name)]!;
      return { img: this.inLight(sheet.atlas, litPicture), x: cell.x, y: cell.y, yOffset: 40 - cell.oy };
    }
    const v = this.battlers.find((x) => x.battler === p.battler);
    const b = v?.look ?? v;
    const sprites = this.deps.registries().pokemonSprites.get(p.species);
    const form = sprites?.forms[p.form] ?? sprites?.forms[0];
    const face = (b?.gender === 'female' && form?.[`${name}Female`]) || form?.[name];
    return form && face ? { img: this.inLight(b?.shiny ? form.shinyAtlas : form.atlas, litPicture), x: 0, y: face.y, yOffset: face.yOffset } : null;
  }

  /** The picture a battler shows by itself: its own, its target's after Transform, or its substitute's doll. */
  private own(b: BattlerView): AnimPicture {
    const { species, form } = b.look ?? b;
    return { battler: b.battler, species, form, back: b.side !== 'enemy', ...(b.substitute ? { substitute: true as const } : {}) };
  }

  /** The stat change pattern seen through a battler's silhouette (decomp: BG2 inside the OBJ window of its sprite copy). */
  private drawOverlay(view: BattleView, o: NonNullable<NonNullable<BattleView['anim']>['overlay']>): void {
    const b = view.battlers.find((v) => v.battler === o.mask);
    const s = this.sheet(o.sheet);
    const pic = b && this.picture(this.own(b));
    const cell = s?.sheet.cells[0];
    if (!b?.visible || !s || !cell || !pic?.img) return;
    const g = this.scratchCtx(80, 80);
    g.drawImage(pic.img, pic.x, pic.y, 80, 80, 0, 0, 80, 80);
    g.globalCompositeOperation = 'source-in';
    const pos = this.place(b);
    const { x: sx, y: sy } = this.shift(pos.x, pos.y);
    const left = pos.x + b.dx - 40;
    const top = pos.y + pic.yOffset - this.float(b) - 40;
    // The pattern is a BG layer: screen position (x, y) shows its pixel (x + dx, y + dy), wrapping.
    for (let y = -((((top + o.dy) % cell.h) + cell.h) % cell.h); y < 80; y += cell.h)
      for (let x = -((((left + o.dx) % cell.w) + cell.w) % cell.w); x < 80; x += cell.w) g.drawImage(s.img, cell.x, cell.y, cell.w, cell.h, x, y, cell.w, cell.h);
    this.ctx.save();
    this.ctx.globalAlpha = o.alpha;
    this.ctx.translate(sx, sy);
    this.blit(this.scratch, 0, 0, 80, 80, left, top + b.dy);
    this.ctx.restore();
  }

  /**
   * A background a move switched in (decomp BattleBgSwitch): its image over the backdrop at its weight, scrolled, row by
   * row when an HBlank wave moves it, with its palette fade.
   */
  private drawSwitchedBg(e: NonNullable<NonNullable<BattleView['anim']>['bg']['effect']>): void {
    const fade = this.switchedFade.apply(e.fade);
    const s = this.sheet(e.sheet);
    const cell = s?.sheet.cells[e.cell];
    if (!s || !cell || e.alpha <= 0) return;
    const art = this.moveBg(e.sheet, e.cell, s.img, cell);
    let { img } = art;
    if (fade) {
      const { width, height } = img as HTMLCanvasElement;
      const g = this.scratchCtx(width, height);
      g.drawImage(img, 0, 0);
      fadeImage(g, width, height, fade);
      img = this.scratch;
    }
    this.ctx.save();
    this.ctx.globalAlpha = e.alpha;
    this.drawLayer({ ...art, img }, e.dx, e.dy, e.rows);
    this.ctx.restore();
  }

  /** A move's background made ready for the view on screen, once. In the window, the map as it is. */
  private moveBg(sheet: Id, cell: number, img: Img, c: Ui2dSheet['cells'][number]): WideArt {
    return this.wideBg(sheet, cell, () => {
      const map = this.cut(img, c);
      if (this.panel) return { img: map, x: 0, y: 0, width: c.w, repeats: true, rows: c.h };
      const { x, y, kx, ky } = this.back;
      const reach = { left: Math.ceil(x / kx), right: Math.ceil((this.canvas.width - x) / kx), top: Math.ceil(y / ky), bottom: Math.ceil((this.canvas.height - y) / ky) };
      // HeartGold's table has one more than Platinum's, after the first.
      const n = Number(sheet.slice(sheet.lastIndexOf('/') + 1));
      return wideArt(sheet.startsWith('heartgold:') && n ? n - 1 : n, cell, map, reach);
    });
  }

  private wideBg(sheet: Id, cell: number, make: () => WideArt): WideArt {
    const key = `${sheet}/${cell}`;
    const art = this.moveBgs.get(key) ?? make();
    this.moveBgs.set(key, art);
    return art;
  }

  /** A sheet's cell as a picture of its own. */
  private cut(img: Img, { x, y, w, h }: Ui2dSheet['cells'][number]): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, w, h);
    return c;
  }

  /**
   * A background layer scrolled by (`dx`, `dy`) over the whole view, not only the DS's screen; `lines`: what each of the
   * DS's lines is scrolled by besides. In the window there is only the DS's screen.
   */
  private drawLayer(art: WideArt, dx: number, dy: number, lines: number[] | null = null): void {
    const { ctx, canvas } = this;
    const { x: ox, y: oy, kx, ky } = this.back;
    const from = dy + (this.panel ? 0 : Math.floor(-oy / ky));
    const to = dy + (this.panel ? SCENE.height : Math.ceil((canvas.height - oy) / ky));
    const w = art.width * kx;
    const row = (at: number, h: number, y: number, flip: boolean, scroll: number) => {
      let x = ox + (art.x - scroll) * kx;
      if (art.repeats) x -= Math.ceil(x / w) * w;
      for (; x < canvas.width; x += w) {
        const top = oy + (y - dy) * ky;
        if (flip) {
          ctx.save();
          ctx.scale(1, -1);
          ctx.drawImage(art.img, 0, at - art.y, art.width, h, x, -top - h * ky, w, h * ky);
          ctx.restore();
        } else ctx.drawImage(art.img, 0, at - art.y, art.width, h, x, top, w, h * ky);
        if (!art.repeats) break;
      }
    };
    const runs = typeof art.rows === 'number' ? wrap(from, to, art.rows) : carry(from, to, art.rows);
    for (const r of runs) {
      if (!lines) row(r.from, r.h, r.y, r.flip, dx);
      else
        for (let i = 0; i < r.h; i++) {
          const at = r.from + (r.flip ? r.h - 1 - i : i);
          // A line beyond the screen's is scrolled with the line that shows the same row of the art.
          row(at, 1, r.y + i, r.flip, dx + lines[Math.max(0, Math.min(lines.length - 1, at - dy))]!);
        }
    }
  }

  private drawBackdropLayer(view: BattleView, dx: number, dy: number): void {
    const { ctx, canvas } = this;
    const bg = view.background ? this.deps.registries().battleBackgrounds.get(view.background) : undefined;
    if (view.background && !bg) throw new Error(`battle scene: no battle background ${view.background}`);
    if (!bg) {
      // No art: a plain sky over a plain field.
      this.placeholders++;
      ctx.fillStyle = '#9cc8e8';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#88c070';
      ctx.fillRect(0, this.origin.y + 96 * this.scale, canvas.width, canvas.height);
      return;
    }
    const img = this.inLight(bg[view.time], litGround);
    if (img) this.drawLayer({ img, x: 0, y: 0, width: img.width, repeats: true, rows: this.panel ? { ...BACKDROP_ROWS, bottom: img.height } : BACKDROP_ROWS }, dx, dy);
  }

  /** The light's fall over the backdrop, in the backdrop's own pixels. */
  private drawShade(light: BattleLight): void {
    const { ctx, canvas } = this;
    const { x: ox, y: oy, kx, ky } = this.back;
    const key = [canvas.width, canvas.height, ox, oy, kx, ky].join();
    if (this.shade?.key !== key) {
      // A window shows the scene alone; elsewhere the backdrop goes on past it.
      const x = this.panel ? 0 : Math.floor(-ox / kx);
      const y = this.panel ? 0 : Math.floor(-oy / ky);
      const w = this.panel ? SCENE.width : Math.ceil((canvas.width - ox) / kx) - x;
      const h = this.panel ? SCENE.height : Math.ceil((canvas.height - oy) / ky) - y;
      this.shade = { key, x, y, img: shadeImage(w, h, x, y, light) };
    }
    const { x, y, img } = this.shade;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(img, ox + x * kx, oy + y * ky, img.width * kx, img.height * ky);
  }

  private drawPlatforms(view: BattleView): void {
    const terrain = view.terrain ? this.deps.registries().battleTerrains.get(view.terrain) : undefined;
    if (view.terrain && !terrain) throw new Error(`battle scene: no battle terrain ${view.terrain}`);
    const sides = [
      { p: terrain?.enemy, dx: view.platforms.enemyDx, x: 192, y: 88, at: POS.enemy },
      { p: terrain?.player, dx: view.platforms.playerDx, x: 64, y: 136, at: POS.player },
    ];
    for (const { p, dx, x, y, at } of sides)
      this.shifted(at.x, at.y, () => {
        if (p) return this.cell(this.litSheet(p[view.time], litGround), 0, p.x + dx, p.y);
        this.placeholders++;
        this.ctx.fillStyle = '#6aa056';
        const k = this.scale;
        this.ctx.beginPath();
        this.ctx.ellipse(this.origin.x + (x + dx) * k, this.origin.y + y * k, 56 * k, 12 * k, 0, 0, Math.PI * 2);
        this.ctx.fill();
      });
  }

  /** The white of the opposing trainers' intros (0 to 16); none while reduce motion holds them at rest. */
  private introFlash(view: BattleView): number {
    if (this.calm.matches) return 0;
    const of = (t: BattleView['enemyTrainer'] | undefined) => (t ? trainerFlash(this.sheet(this.deps.registries().trainerSprites.get(t.class)?.front)?.sheet.animations, t.introAt, view.tick) : 0);
    return Math.max(of(view.enemyTrainer), of(view.enemyTrainer2));
  }

  /** An opposing trainer's front sprite on its spot, slid by `dx`, in its animation's frame. */
  private drawEnemyTrainer(t: NonNullable<BattleView['enemyTrainer']>, at: { x: number; y: number }, tick: number, alone: boolean): void {
    const s = this.litSheet(this.deps.registries().trainerSprites.get(t.class)?.front, litPicture);
    if (!s) return;
    const f = trainerFrame(s.sheet.animations, t.introAt, tick, this.calm.matches);
    const x = at.x + t.dx;
    // One that comes back to speak has no intro (`introAt`).
    const inward = alone && t.introAt === undefined ? (this.stage?.speaker(x) ?? 0) : 0;
    this.cell(s, f.cell, x - inward + (f.dx ?? 0), at.y + (f.dy ?? 0));
  }

  /** A trainer's back sprite (the player's, an AI partner's) on its spot: its throw frame while it throws. */
  private drawTrainer(t: NonNullable<BattleView['trainer']>, at: { x: number; y: number }): void {
    const record = this.deps.registries().trainerSprites.get(t.class);
    const s = this.litSheet(record?.back, litPicture);
    if (!s) return;
    let cell = 0;
    const anim = s.sheet.animations?.[1];
    if (t.throwTick !== null && anim) {
      let left = t.throwTick;
      cell = anim.frames[anim.frames.length - 1]!.cell;
      for (const f of anim.frames) {
        if (left < f.ticks) {
          cell = f.cell;
          break;
        }
        left -= f.ticks;
      }
    }
    this.cell(s, cell, at.x + t.dx, at.y);
  }

  /**
   * The thrown ball: the ROM's `battle/ball_throws/<ball>` cells (decomp ov12_02235E94: spinning, then the
   * opening), tilted for the shakes; a plain ball for balls without art (the fixture, mods).
   */
  private drawBall(ball: NonNullable<BattleView['ball']>): void {
    const name = ball.throw ?? ball.item.slice(ball.item.indexOf(':') + 1).replace(/^ITEM_/, '').toLowerCase();
    const id = this.ns(`ui2d/battle/ball_throws/${name}`);
    const s = this.deps.registries().ui2d.has(id) ? this.sheet(id) : null;
    const k = this.scale;
    const { ctx } = this;
    ctx.save();
    // The DS rotates the ball's affine OAM about its centre, the cell origin.
    ctx.translate(this.origin.x + ball.x * k, this.origin.y + ball.y * k);
    ctx.rotate(ball.tilt * Math.PI * 2);
    ctx.globalAlpha = ball.alpha;
    const anim = s?.sheet.animations?.[ball.anim];
    if (s && anim) {
      const c = s.sheet.cells[frameAt(anim, ball.tick).cell]!;
      // Darkened (the DS fades the ball's palette toward black) on a copy of the cell.
      const g = this.scratchCtx(c.w, c.h);
      g.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
      if (ball.shade > 0) {
        g.globalCompositeOperation = 'source-atop';
        g.globalAlpha = ball.shade;
        g.fillStyle = '#000';
        g.fillRect(0, 0, c.w, c.h);
      }
      ctx.drawImage(this.scratch, 0, 0, c.w, c.h, -c.ox * k, -c.oy * k, c.w * k, c.h * k);
    } else if (!s) {
      ctx.fillStyle = '#e04838';
      ctx.beginPath();
      ctx.arc(0, 0, 6 * k, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#f8f8f0';
      ctx.beginPath();
      ctx.arc(0, 0, 6 * k, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = '#383838';
      ctx.fillRect(-6 * k, -k / 2, 12 * k, k);
    }
    ctx.restore();
    if (ball.stars !== null) this.drawStars(name, ball.x, ball.y, ball.stars);
  }

  /** The scratch canvas cleared at w×h, its context reset without reallocating backing storage when unchanged. */
  private scratchCtx(w: number, h: number): CanvasRenderingContext2D {
    return resetCanvas(this.scratch, w, h);
  }

  /**
   * The caught ball's stars, `tick` ticks after they came out at DS (x, y): the ROM emitter (see STARS)
   * run once per tick with its texture from `battle/ball_stars/<ball>`, tinted by its colour curve; a plain
   * star where the pack has no texture. A faithful simple version of the SPL particle (move animations run SPA files).
   */
  private drawStars(ball: string, x: number, y: number, tick: number): void {
    const id = this.ns(`ui2d/battle/ball_stars/${ball}`);
    const s = this.deps.registries().ui2d.has(id) ? this.sheet(id) : null;
    const k = this.scale;
    const { ctx } = this;
    // The particles step once a game frame (30 Hz, like the rest of the battle): a tick is a frame.
    for (const p of starParticles(tick)) {
      ctx.save();
      ctx.translate(this.origin.x + (x + p.x) * k, this.origin.y + (y + p.y) * k);
      ctx.rotate(p.angle);
      ctx.globalAlpha = p.alpha;
      const size = STARS.size * k;
      if (s) {
        const c = s.sheet.cells[0]!;
        const g = this.scratchCtx(c.w, c.h);
        g.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = p.color;
        g.fillRect(0, 0, c.w, c.h);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
        ctx.drawImage(this.scratch, 0, 0, c.w, c.h, -size / 2, -size / 2, size, size);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = (i % 2 ? 0.2 : 0.5) * size;
          ctx.lineTo(Math.sin((i * Math.PI) / 4) * r, -Math.cos((i * Math.PI) / 4) * r);
        }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * A battler's sprite: its place, the battle's offsets (slides, faint drop, hit shake) and the move
   * animation's changes (`anim`: offset, scale and rotation about the sprite's centre, palette fade,
   * translucency, hiding). `copy` draws one of the animation's copies of the sprite instead, offset by it. `bob`: see actorBob.
   */
  private drawBattler(b: BattlerView, anim: AnimBattlerView | null, copy?: AnimSpriteView, bob = 0): void {
    if (!b.visible) return;
    const { x, y } = this.place(b);
    // The portrait stage is narrower than the DS's screen: a copy beside its battler that would be cut stands on its other side.
    if (copy?.beside && this.stage) {
      const left = this.origin.x + this.shift(x + copy.x, y + copy.y).x + (x + copy.x - 40) * this.scale;
      if (left < 0 || left + 80 * this.scale > this.canvas.width) copy = { ...copy, x: -copy.x };
    }
    // An animation that takes it across the field (a tackle) moves it over the stage; the battle's own slides stay on its side.
    this.shifted(x + (copy?.x ?? anim?.dx ?? 0), y + (copy?.y ?? anim?.dy ?? 0), () => this.drawBattlerAt(b, anim, copy, bob));
  }

  /** How high a foe hovers over its shadow (decomp MON_SPRITE_SHADOW_HEIGHT, of the species it shows; a doll stands on the ground). */
  private float(b: BattlerView, doll = b.substitute === true): number {
    return b.side === 'enemy' && !doll ? (this.deps.registries().pokemonSprites.get((b.look ?? b).species)?.yOffset ?? 0) : 0;
  }

  /** The shadow under a foe (decomp pokemon_sprite.c: battler sprites only have one on the enemy's side). */
  private drawShadow(b: BattlerView, t: AnimBattlerView | null): void {
    const shadow = (t?.picture ?? b).substitute ? DOLL_SHADOW : this.deps.registries().pokemonSprites.get((b.look ?? b).species)?.shadow;
    const id = this.ns('ui2d/battle/shadows');
    if (!shadow?.size || !b.visible || b.clip || t?.hidden || t?.partial || t?.cropBottom || !this.deps.registries().ui2d.has(id)) return;
    const s = this.sheet(id);
    if (!s) return;
    const c = s.sheet.cells[shadow.size - 1]!;
    const { x, y } = this.place(b);
    const dx = b.dx + (t?.dx ?? 0) + (b.entrance?.dx ?? 0);
    const w = c.w * b.scale;
    const h = c.h * b.scale;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = t?.alpha ?? 1;
    this.shifted(x + dx, y, () => {
      const fade = t?.fade ?? b.tint;
      if (fade) {
        const g = this.scratchCtx(c.w, c.h);
        g.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
        fadeImage(g, c.w, c.h, fade);
        this.blit(this.scratch, 0, 0, c.w, c.h, x + dx + shadow.x - w / 2, y + SHADOW_DY - h / 2, b.scale);
      } else this.blit(s.img, c.x, c.y, c.w, c.h, x + dx + shadow.x - w / 2, y + SHADOW_DY - h / 2, b.scale);
    });
    ctx.restore();
  }

  /** A side's row of Poké Balls (decomp party_gauge.c): the arrow under its six balls. */
  private drawPartyGauge(gauge: PartyGaugeView): void {
    const id = this.ns('ui2d/battle/party_gauge');
    if (!this.deps.registries().ui2d.has(id)) return;
    const s = this.sheet(id);
    if (!s) return;
    this.ctx.save();
    this.ctx.globalAlpha = gauge.alpha;
    for (const p of gauge.sprites) this.cell(s, frameAt(s.sheet.animations![p.anim]!, p.tick).cell, p.x, p.y);
    this.ctx.restore();
  }

  private drawBattlerAt(b: BattlerView, anim: AnimBattlerView | null, copy: AnimSpriteView | undefined, bob: number): void {
    const t: AnimBattlerView | null = copy ? { battler: b.battler, dx: copy.x, dy: copy.y, scaleX: copy.scaleX, scaleY: copy.scaleY, rotation: copy.rotation, pivotX: 0, pivotY: 0, hidden: false, fade: copy.fade, alpha: copy.alpha } : anim;
    const pos = this.place(b);
    // Another picture in its place (Transform, Role Play, Substitute), at that picture's height.
    const shown = (copy ? copy.picture : anim?.picture) ?? this.own(b);
    const pic = this.picture(shown);
    const mosaic = copy?.mosaic ?? b.mosaic ?? 0;
    const k = this.scale;
    // Its entrance: which of its two pictures, and how that one moves.
    const entrance = copy ? undefined : b.entrance;
    const frameX = (entrance?.frame ?? 0) * 80;
    const cx = pos.x + b.dx + (t?.dx ?? 0) + (entrance?.dx ?? 0);
    const top = pos.y + (pic?.yOffset ?? 0) - this.float(b, shown.substitute === true) - 40 + (t?.dy ?? 0) + (entrance?.dy ?? 0) + bob;
    const { ctx } = this;
    ctx.save();
    if (!applyBattlerTransform(ctx, t, { x: this.origin.x + cx * k, y: this.origin.y + (top + 40) * k, k })) {
      ctx.restore();
      return;
    }
    if (entrance) applyEntrance(ctx, entrance, { x: this.origin.x + cx * k, y: this.origin.y + (top + 40) * k, k });
    if (t?.cropBottom) {
      ctx.beginPath();
      ctx.rect(this.origin.x + (cx - 40) * k, this.origin.y + top * k, 80 * k, (80 - t.cropBottom) * k);
      ctx.clip();
    }
    if (t?.partial) {
      ctx.beginPath();
      ctx.rect(this.origin.x + (cx - 40 + t.partial.x) * k, this.origin.y + (top + t.partial.y) * k, t.partial.w * k, t.partial.h * k);
      ctx.clip();
    }
    // Fainting: the sprite sinks into the ground (a hovering foe came down to it first). The DS cuts it at its square's
    // foot, behind the player's healthbox; in portrait nothing covers a foe there, so it sinks at its feet.
    if (b.clip) {
      const rows = this.stage && b.side === 'enemy' ? 80 - (pic?.yOffset ?? 0) : 80;
      ctx.beginPath();
      ctx.rect(this.origin.x + (cx - 40) * k, this.origin.y + (top + Math.max(0, this.float(b))) * k, 80 * k, rows * k);
      ctx.clip();
    }
    if (!pic) {
      // No art: a placeholder disc.
      this.placeholders++;
      ctx.fillStyle = b.tint?.amount === 16 ? css555(b.tint.color) : b.side === 'enemy' ? '#c06040' : '#4060c0';
      ctx.beginPath();
      ctx.arc(this.origin.x + cx * k, this.origin.y + (top + 52 + b.dy) * k, 24 * k * b.scale, 0, Math.PI * 2);
      ctx.fill();
    } else if (pic.img) {
      const s = b.scale;
      const x = cx - 40 * s;
      const y = top + 80 - 80 * s + b.dy;
      // Reduce flashing: a bright ball's colour never covers it whole, and a move's flashes on it are limited.
      const wanted = t?.fade ?? entrance?.fade ?? b.tint ?? null;
      const fade = copy ? capFade(wanted) : this.battlerFade(b.battler).apply(wanted);
      if (fade || mosaic > 1) {
        const c = mosaic > 1 ? this.blocks : this.scratch;
        const g = resetCanvas(c, 80, 80, mosaic > 1);
        g.drawImage(pic.img, pic.x + frameX, pic.y, 80, 80, 0, 0, 80, 80);
        fadeImage(g, 80, 80, fade);
        mosaicImage(g, 80, 80, mosaic);
        this.blit(c, 0, 0, 80, 80, x, y, s);
      } else this.blit(pic.img, pic.x + frameX, pic.y, 80, 80, x, y, s);
    }
    ctx.restore();
  }

  private battlerFade(battler: number): FadeLimiter {
    let f = this.battlerFades.get(battler);
    if (!f) this.battlerFades.set(battler, (f = new FadeLimiter()));
    return f;
  }

  /** Generic OAM cell with the NCER origin and NANR/callback transform resolved by the VM. */
  private drawAnimCell(sprite: AnimSpriteView): void {
    const s = this.sheet(sprite.sheet);
    if (!s) return;
    const cell = s.sheet.cells[sprite.cell!];
    if (!cell) throw new Error(`battle animation: missing cell ${sprite.cell} in ${sprite.sheet}`);
    const { ctx } = this;
    const k = this.scale;
    ctx.save();
    ctx.translate(this.origin.x + sprite.x * k, this.origin.y + sprite.y * k);
    ctx.rotate(sprite.rotation * 2 * Math.PI);
    ctx.scale(sprite.scaleX * k, sprite.scaleY * k);
    ctx.globalAlpha = sprite.alpha;
    if (sprite.fade) {
      const g = this.scratchCtx(cell.w, cell.h);
      g.drawImage(s.img, cell.x, cell.y, cell.w, cell.h, 0, 0, cell.w, cell.h);
      fadeImage(g, cell.w, cell.h, sprite.fade);
      ctx.drawImage(this.scratch, -cell.ox, -cell.oy);
    } else ctx.drawImage(s.img, cell.x, cell.y, cell.w, cell.h, -cell.ox, -cell.oy, cell.w, cell.h);
    ctx.restore();
  }

  /** A battler's place: its side's singles spot, or in doubles its battler's spot. */
  private place(b: BattlerView): { x: number; y: number; healthbox: { x: number; y: number } } {
    return this.doubles ? DOUBLES_POS[b.battler]! : POS[b.side];
  }

  private drawHealthbox(b: BattlerView, bob: number): void {
    const at0 = this.place(b).healthbox;
    const anchor = { x: at0.x, y: at0.y + bob };
    const doublesBox = this.doubles && b.side === 'player';
    const ax = anchor.x + b.healthbox.dx;
    // Packs without the healthbox art (the fixture, the demo) draw the plain box.
    if (!this.deps.registries().ui2d.has(this.ns('ui2d/battle/healthbox/parts'))) {
      this.placeholders++;
      this.drawPlainHealthbox(b, ax, anchor.y);
      return;
    }
    const s = this.sheet(this.ns(`ui2d/battle/healthbox/${b.side === 'enemy' ? 'enemy' : doublesBox ? 'player_doubles' : 'player_singles'}`));
    if (!s) return;
    const c = s.sheet.cells[0]!;
    this.healthboxes.push({
      battler: b.battler,
      x: (this.origin.x + (ax - c.ox) * this.scale) / this.size.dpr,
      y: (this.origin.y + (anchor.y - 16) * this.scale) / this.size.dpr,
      width: (c.w * this.scale) / this.size.dpr,
      // The art's own rows: the singles box's last four are empty.
      height: ((doublesBox || b.side === 'enemy' ? 32 : 36) * this.scale) / this.size.dpr,
      hpDisplay: doublesBox ? b.healthbox.numbers ? 'numbers' : 'bar' : b.side === 'player' ? 'both' : 'bar',
    });
    // The sheet's own pixel (px, py) lands at DS (ax − ox + px, ay − oy + py).
    const at = (p: readonly [number, number]): [number, number] => [ax - c.ox + p[0], anchor.y - c.oy + p[1]];
    const box = (img: CanvasImageSource, x: number, y: number): void => {
      this.blit(img, x, y, c.w, c.h, ax - c.ox, anchor.y - c.oy);
      if (b.side !== 'player' || doublesBox) return;
      // The DS box runs off the right screen edge; beyond it (wide screens) its left frame, mirrored, closes it.
      this.mirrored(img, x + 18, y, 8, c.h, ...at([c.w, 0]));
    };
    box(s.img, c.x, c.y);
    const L = HEALTHBOX[doublesBox ? 'playerDoubles' : b.side];
    const [nx, ny] = at(L.name);
    this.text(b.name, nx, ny, ['#f8f8f8', '#383838']);
    const [lx, ly] = at(L.level);
    const g = b.gender === 'male' ? 'male' : b.gender === 'female' ? 'female' : 'genderless';
    this.part(`level_${g}_top_0`, lx, ly);
    this.part(`level_${g}_top_1`, lx + 8, ly);
    this.part(`level_${g}_bottom_0`, lx, ly + 8);
    this.part(`level_${g}_bottom_1`, lx + 8, ly + 8);
    const N = NUMBERS[doublesBox ? 'playerDoubles' : b.side];
    this.numbers(String(b.level), ...at(N.level));
    const hp = gaugeCells(b.maxHp, b.hp, 6);
    const color = barColor(hp.pixels);
    const [gx, gy] = at(L.gauge);
    if (doublesBox && b.healthbox.numbers) {
      // healthbox.c's C00/C60/C80 and 4E0/CE0 transfers in this 128×64 cell.
      // Clear the gauge with its own fill tile before the transparent digit glyphs.
      for (let i = 0; i < 7; i++) this.part('status_healthy_0', gx + i * 8, gy);
      this.part('numbers_left', gx - 8, gy);
      this.part('numbers_right', gx + 56, gy);
      this.numbers(String(b.hp).padStart(3, ' '), gx, gy);
      this.part('slash', gx + 24, gy);
      this.numbers(String(b.maxHp), gx + 32, gy);
    } else hp.fill.forEach((n, i) => this.part(`hp_${color}_fill_${n}`, gx + i * 8, gy));
    if (b.status !== 'none') {
      const [sx, sy] = at(L.status);
      const st = b.status === 'toxic' ? 'poison' : b.status;
      for (let i = 0; i < 3; i++) this.part(`status_${st}_${i}`, sx + i * 8, sy);
    }
    if (b.side === 'enemy' && b.caught) {
      const [cx, cy] = at(HEALTHBOX.enemy.caught);
      this.part('caught_indicator', cx, cy);
    }
    if (b.side === 'player' && !doublesBox) {
      const P = HEALTHBOX.player;
      const [hx, hy] = at(NUMBERS.player.hp);
      this.numbers(String(b.hp).padStart(3, ' '), hx, hy);
      this.numbers(String(b.maxHp), ...at(NUMBERS.player.maxHp));
      if (b.exp) {
        const e = gaugeCells(b.exp.span, b.exp.into, 12);
        const [ex, ey] = at(P.exp);
        e.fill.forEach((n, i) => this.part(`exp_fill_${b.exp!.span ? n : 0}`, ex + i * 8, ey));
      }
    }
    if (b.healthbox.flash) {
      // The DS blends the box's whole palette: its shape in the colour, over all that is in it.
      const flash = this.scratchCtx(c.w, c.h);
      flash.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
      fadeImage(flash, c.w, c.h, { color: 0x73a5, amount: 16 });
      this.ctx.globalAlpha = b.healthbox.flash / 16;
      box(this.scratch, 0, 0);
      this.ctx.globalAlpha = 1;
    }
  }

  /**
   * The Safari healthbox (decomp HEALTHBOX_TYPE_SAFARI_ZONE, healthbox_safari): at the player's box's place, "SAFARI
   * BALLS" (HealthBox_DrawBallCount, VRAM 0x240: the sheet's 16, 16) over "Left: N" (HealthBox_DrawBallsLeftMessage,
   * 0x440: 16, 32; the count space-padded to 2 digits), both in the name's colours. It never bobs (Healthbox_Activate).
   */
  private drawSafariHealthbox(safari: NonNullable<BattleView['safari']>): void {
    const s = this.sheet(this.ns('ui2d/battle/healthbox/safari'));
    if (!s) return;
    const c = s.sheet.cells[0]!;
    const ax = POS.player.healthbox.x + safari.healthbox.dx;
    const ay = POS.player.healthbox.y;
    this.cell(s, 0, ax, ay);
    // Closed as the player's box is: by its round left end.
    this.mirrored(s.img, c.x, c.y, 18, c.h, ax - c.ox + c.w, ay - c.oy);
    const text = (name: string, slots: string[] = []) => {
      const t = this.deps.registries().texts.get(this.ns(`BattleStrings_Text_${name}`));
      if (!t) throw new Error(`battle scene: the packs have no text BattleStrings_Text_${name}`);
      return plainText(t.text, slots);
    };
    const ink: [string, string] = ['#f8f8f8', '#383838'];
    this.text(text('SafariBalls'), ax - c.ox + 16, ay - c.oy + 16, ink);
    this.text(text('SafariBallsLeft', [String(safari.balls).padStart(2, ' ')]), ax - c.ox + 16, ay - c.oy + 32, ink);
  }

  /** Packs without the healthbox art: a plain box with the same contents. */
  private drawPlainHealthbox(b: BattlerView, ax: number, ay: number): void {
    const x = b.side === 'enemy' ? ax - 56 : ax - 40;
    const y = ay - 20;
    const w = b.side === 'enemy' ? 112 : 104;
    this.fill('#384050', x, y, w, b.side === 'player' ? 40 : 30);
    this.fill('#e8e8d8', x + 2, y + 2, w - 4, (b.side === 'player' ? 40 : 30) - 4);
    this.text(b.name, x + 6, y + 2, ['#383838', '#c8c8c0']);
    this.text(`${levelMark(this.deps.registries())}${b.level}`, x + w - 34, y + 2, ['#383838', '#c8c8c0']);
    const hp = gaugeCells(b.maxHp, b.hp, 6);
    const doublesBox = this.doubles && b.side === 'player';
    if (!doublesBox || !b.healthbox.numbers) {
      this.fill('#383838', x + w - 56, y + 20, 50, 4);
      this.fill({ green: '#40c040', yellow: '#e0c020', red: '#e04030' }[barColor(hp.pixels)], x + w - 55, y + 21, hp.pixels, 2);
    }
    if (b.side === 'player' && (!doublesBox || b.healthbox.numbers)) this.text(`${b.hp}/${b.maxHp}`, x + w - 48, y + (doublesBox ? 20 : 24), ['#383838', '#c8c8c0']);
  }

  /** Healthbox numbers at DS (x, y), 8 px per character; spaces are left blank. */
  private numbers(s: string, x: number, y: number): void {
    const sheet = this.sheet(this.ns('ui2d/battle/healthbox/digits'));
    if (!sheet) return;
    [...s].forEach((ch, i) => {
      if (ch === ' ') return;
      const n = sheet.sheet.names!.indexOf(ch);
      if (n < 0) throw new Error(`battle scene: no healthbox digit ${ch}`);
      this.cell(sheet, n, x + i * 8, y);
    });
  }

  /** One line at DS (x, y), in a window's inks: in the menus' font, or another. */
  private text(s: string, x: number, y: number, colors: Inks, font = menuFont(this.deps.font())): void {
    drawText(this.ctx, tint(font, colors), s, this.origin.x + x * this.scale, this.origin.y + y * this.scale, this.scale);
  }

  /** The level-up window (decomp Window_Add 17, 7, 14 × 12 tiles): names, and the values to their right edge; above it, a benched Pokémon. */
  private drawLevelUp({ stats, mon }: NonNullable<BattleView['levelUp']>): void {
    const { ink } = PALETTES;
    const { x, y, width, height } = LEVEL_UP;
    this.window(x, y, width, height);
    stats.forEach((s, i) => {
      this.text(s.name, x, y + 16 * i, ink);
      this.text(s.value, x + width - 4 - textWidth(menuFont(this.deps.font()), s.value), y + 16 * i, ink);
    });
    if (!mon) return;
    this.window(x, 8, width, 32);
    const sprites = this.deps.registries().pokemonSprites.get(mon.species);
    const icon = sprites && this.image((sprites.forms[mon.form] ?? sprites.forms[0]!).icon);
    if (icon) this.blit(icon, 0, 0, 32, 32, x - 4, 6);
    mon.text.split('\n').forEach((line, i) => this.text(line, x + 32, 8 + 16 * i, PALETTES.gender));
  }

  /** A window in the field's standard frame around an interior rect. */
  private window(x: number, y: number, width: number, height: number): void {
    const frame = this.deps.registries().ui2d.get(this.ns('ui2d/windows/standard_field'));
    const img = frame?.nineSlice && this.image(frame.atlas);
    if (img) this.nineSlice(img, frame, x, y, width, height);
    else this.fill('#f8f8f8', x - 4, y - 4, width + 8, height + 8);
  }

  private drawTextbox(view: BattleView): void {
    const frame = this.deps.registries().ui2d.get(this.ns(messageFrame(this.deps.frame())));
    // Portrait: the box fills the deck, its two lines in the middle.
    const more = this.stage ? Math.max(0, Math.floor(this.stage.deck.height / this.scale) - (SCENE.height - TEXTBOX.y + 8)) : 0;
    const below = view.opening && !this.calm.matches ? windowBelow(SCENE.height - TEXTBOX.y + 8 + more, view.fade) : 0;
    const r = { ...TEXTBOX, y: TEXTBOX.y + below, height: TEXTBOX.height + more };
    if (frame?.nineSlice) {
      const img = this.image(frame.atlas);
      const cell = frame.cells[0]!;
      const shade = view.opening?.window ?? 0;
      // A view narrower than the DS's cuts the frame's sides off: there it runs past both edges.
      const past = this.origin.x < 0 ? frame.nineSlice[2] : 0;
      const draw = (from: CanvasImageSource, s: Ui2dSheet) => this.nineSlice(from, s, r.x - past, r.y, r.width + 2 * past, r.height);
      if (img && shade) {
        const g = this.scratchCtx(cell.w, cell.h);
        g.drawImage(img, cell.x, cell.y, cell.w, cell.h, 0, 0, cell.w, cell.h);
        fadeImage(g, cell.w, cell.h, { color: 0, amount: shade });
        draw(this.scratch, { ...frame, cells: [{ ...cell, x: 0, y: 0 }] });
      } else if (img) draw(img, frame);
    } else {
      this.fill('#484850', r.x - 6, r.y - 6, r.width + 12, r.height + 12);
      this.fill('#f8f8f8', r.x - 3, r.y - 3, r.width + 6, r.height + 6);
    }
    const m = view.message;
    if (!m) return;
    m.text.split('\n').slice(0, 2).forEach((line, i) => this.text(line, r.x, r.y + Math.floor(more / 2) + i * 16, ['#484848', '#d0d0c8'], this.deps.font()));
  }

  /** The window frame around an interior rect: corners, repeated edges, and the centre as the fill. */
  private nineSlice(img: CanvasImageSource, s: Ui2dSheet, x: number, y: number, w: number, h: number): void {
    const [l, t, r, b] = s.nineSlice!;
    const c = s.cells[0]!;
    const cw = c.w - l - r;
    const ch = c.h - t - b;
    const X = x - l;
    const Y = y - t;
    const W = w + l + r;
    const H = h + t + b;
    // Rows: top band, middle (repeated), bottom band; each band's columns the same way.
    const rows: [number, number, number, number][] = [[c.y, t, Y, t]];
    for (let yy = 0; yy < h; yy += ch) rows.push([c.y + t, Math.min(ch, h - yy), Y + t + yy, Math.min(ch, h - yy)]);
    rows.push([c.y + c.h - b, b, Y + H - b, b]);
    for (const [sy, sh, dy] of rows) {
      this.blit(img, c.x, sy, l, sh, X, dy);
      for (let xx = 0; xx < w; xx += cw) this.blit(img, c.x + l, sy, Math.min(cw, w - xx), sh, X + l + xx, dy);
      this.blit(img, c.x + c.w - r, sy, r, sh, X + W - r, dy);
    }
  }
}

/** Resizes a scratch canvas only when its dimensions change, resetting context state and clearing pixels. */
function resetCanvas(c: HTMLCanvasElement, w: number, h: number, willReadFrequently = false): CanvasRenderingContext2D {
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined)!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, w, h);
  return g;
}

/**
 * The caught stars' emitter (ball_particle.narc catch_<ball>.spa, the same in every ball; the importer checks
 * it): 3 particles evenly on a 0.0745-unit circle around the axis (0, 0.989, 0.147), shot 0.093 units/frame
 * outward and 0.242 along the axis, gravity 0.0178 units/frame² down, air resistance 123/128, 19 frames each,
 * billboards 2 × 0.356 units wide with a random spin of up to ±1340/65536 turn per frame; alpha 1 → 31 by 30 %
 * of the life, back to 1 from 70 %; colour white → BGR555 0x4fff (pale yellow) at 50 % → white, between 20 %
 * and 80 %. The battle camera shows 172/4096 units per DS px (ov12_02236648); depth is dropped.
 */
const STARS = (() => {
  const px = 4096 / 172;
  return { count: 3, radius: (305 / 4096) * px, out: (381 / 4096) * px, up: (990 / 4096) * px, gravity: (73 / 4096) * px, air: 123 / 128, life: 19, size: 2 * (1457 / 4096) * px, tilt: [0.989, 0.147] as const, spin: [0.013, -0.019, 0.007] };
})();

/** The stars `f` DS frames after they came out, relative to the ball (DS px, y down). */
function starParticles(f: number): { x: number; y: number; angle: number; alpha: number; color: string }[] {
  if (f >= STARS.life) return [];
  const t = f / STARS.life;
  const alpha = (t < 0.3 ? 1 + (30 * t) / 0.3 : t > 0.7 ? 31 - (30 * (t - 0.7)) / 0.3 : 31) / 31;
  const mix = t < 0.2 || t > 0.8 ? 0 : t < 0.5 ? (t - 0.2) / 0.3 : (0.8 - t) / 0.3;
  const color = `rgb(255 255 ${Math.round(255 - (255 - 156) * mix)})`;
  const [ay, az] = STARS.tilt;
  return Array.from({ length: STARS.count }, (_, i) => {
    // On the circle around the axis: its x and the in-plane direction perpendicular to x and the axis.
    const phi = (i * 2 * Math.PI) / STARS.count;
    const dir = { x: Math.cos(phi), y: -az * Math.sin(phi) };
    let x = dir.x * STARS.radius;
    let y = dir.y * STARS.radius;
    let vx = dir.x * STARS.out;
    let vy = dir.y * STARS.out + ay * STARS.up;
    for (let n = 0; n < f; n++) {
      vy -= STARS.gravity;
      vx *= STARS.air;
      vy *= STARS.air;
      x += vx;
      y += vy;
    }
    return { x, y: -y, angle: (i / STARS.count + f * STARS.spin[i]!) * 2 * Math.PI, alpha, color };
  });
}
