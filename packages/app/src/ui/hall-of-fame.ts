/**
 * The Hall of Fame and the credits as DS scenes (contracts `HallOfFameView`, `CreditsView`): one composed screen
 * at a whole number of device pixels per DS pixel, full screen over black (never the split DS layout).
 *
 * - Induction: black, the ROM background (`ui2d/hall_of_fame/background`, the group's `…/group`) inside the
 *   frame window, the Pokémon's front picture, the player's trainer front picture, its text rows in the game font;
 *   the inward wipe and the fades.
 * - PC: the ROM background (`ui2d/hall_of_fame/pc`), the team's pictures (the selected one opaque), the title
 *   and the member's text in DS windows.
 * - Credits: one DS screen: the scene's ROM art (the bicycle rides' sky, the gender's memories and Twinleaf
 *   pictures), the ROM staff rows rising over it, the final line, then the OpenSinnoh card.
 *
 * - HeartGold's credits: the whole screen (`leagueCredits`).
 *
 * Each scene is one root kept across ticks (redrawn in place); pictures draw once loaded.
 */
import { baseNs, scriptGame, type AssetRef, type CreditsView, type HallOfFamePcView, type HallOfFameRecordView, type HallOfFameSprite, type HallOfFameView, type LeagueCreditsView, type SceneLine } from '@opensinnoh/contracts';
import { CreditsScenery } from '@opensinnoh/render';
import type { Id } from '@opensinnoh/core';
import { wordmark } from '@opensinnoh/ui';
import { framed, type DrawContext } from './apps.ts';
import type { Art } from './art.ts';
import { el } from './core.ts';
import { sceneContext } from './evolution.ts';
import { drawConfetti } from './hof-confetti.ts';
import { drawSpotlights } from './hof-spotlights.ts';
import { bikePose } from './credits-bike.ts';
import { hgssPlayerFront } from '../player-picture.ts';
import { S } from '../strings/index.ts';

const W = 256;
const H = 192;

/** A canvas scene of `w`×`h` DS px with absolutely placed text, kept per Art and redrawn every tick. */
class Scene {
  readonly root = el('section', 'ds-scene');
  readonly stage = el('div', 'ds-scene-stage');
  readonly canvas = document.createElement('canvas');
  readonly boxes = el('div', 'ds-scene-boxes');
  readonly g: CanvasRenderingContext2D;
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly tints = new Map<string, HTMLCanvasElement>();
  redraw: (() => void) | null = null;
  textKey = '';
  ride: CreditsScenery | null = null;

  constructor(
    private readonly art: Art,
    readonly w: number,
    readonly h: number,
    label: string,
  ) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.g.imageSmoothingEnabled = false;
    this.stage.append(this.canvas, this.boxes);
    this.root.append(this.stage);
    this.root.setAttribute('aria-label', label);
    let attached = false;
    const observer = new MutationObserver(() => {
      if (this.root.isConnected) attached = true;
      else if (attached) {
        this.ride?.dispose();
        this.ride = null;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  /** Whole-pixel scale: the largest that fits the room (full screen over black). */
  layout(d: DrawContext): DrawContext {
    const size = d.size ?? { width: innerWidth, height: innerHeight };
    const dpr = devicePixelRatio || 1;
    const k = Math.max(1, Math.floor(Math.min(size.width / this.w, size.height / this.h) * dpr)) / dpr;
    this.stage.style.setProperty('--k', `${k}px`);
    this.stage.style.setProperty('--dot', `${k}px`);
    this.stage.style.width = `${this.w * k}px`;
    this.stage.style.height = `${this.h * k}px`;
    return sceneContext(d, k);
  }

  image(ref: AssetRef | undefined): HTMLImageElement | null {
    if (!ref) return null;
    if (!this.images.has(ref)) {
      this.images.set(ref, null);
      void this.art.image(ref).then((img) => {
        this.images.set(ref, img);
        if (this.root.isConnected) this.redraw?.();
      });
    }
    return this.images.get(ref) ?? null;
  }

  sheet(path: string): HTMLImageElement | null {
    return this.image(this.art.sheet(path)?.atlas);
  }

  /** NANR advances two frames per application tick (Sprite.animSpeed); positions use the cell origin. `once`: it stays on its last frame. */
  sprite(path: string, sequence: number, tick: number, x: number, y: number, opacity = 1, tint?: readonly number[], once = false): void {
    const sheet = this.art.sheet(path);
    const anim = sheet?.animations?.[sequence];
    const loaded = sheet && this.image(sheet.atlas);
    if (!anim || !loaded) return;
    let image: CanvasImageSource = loaded;
    if (tint) {
      const key = `${path}:${tint.join(',')}`;
      let colored = this.tints.get(key);
      if (!colored) {
        colored = document.createElement('canvas');
        colored.width = loaded.width;
        colored.height = loaded.height;
        const g = colored.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(image, 0, 0);
        const pixels = g.getImageData(0, 0, colored.width, colored.height);
        // The rider's palette blend is 4/16 in RGB555, with integer channel truncation.
        for (let i = 0; i < pixels.data.length; i += 4) for (let c = 0; c < 3; c++) {
          const from = Math.round(pixels.data[i + c]! * 31 / 255);
          const value = from + ((tint[c]! - from) >> 2);
          pixels.data[i + c] = (value << 3) | (value >> 2);
        }
        g.putImageData(pixels, 0, 0);
        this.tints.set(key, colored);
      }
      image = colored;
    }
    const total = anim.frames.reduce((sum, f) => sum + f.ticks, 0);
    let t = once ? Math.min(tick * 2 + 1, total - 1) : (tick * 2 + 1) % total;
    const frame = anim.frames.find(f => (t -= f.ticks) < 0)!;
    const c = sheet!.cells[frame.cell]!;
    this.g.save();
    this.g.globalAlpha = opacity;
    this.g.translate(Math.round(x + (frame.dx ?? 0)), Math.round(y + (frame.dy ?? 0)));
    this.g.rotate((frame.rotation ?? 0) * Math.PI * 2);
    this.g.scale(frame.scaleX ?? 1, frame.scaleY ?? 1);
    this.g.drawImage(image, c.x, c.y, c.w, c.h, -c.ox, -c.oy, c.w, c.h);
    this.g.restore();
  }

  /** A Pokémon's front picture (80×80), the first or second of its two, centred at (x, y), set down by its height; the PC's team is not (`flat`). */
  mon(d: DrawContext, m: HallOfFameSprite, x: number, y: number, picture: 0 | 1 = 0, flat?: CanvasRenderingContext2D): void {
    const form = d.registries.pokemonSprites.get(m.species)?.forms[m.form] ?? d.registries.pokemonSprites.get(m.species)?.forms[0];
    const face = form && ((m.female && form.frontFemale) || form.front);
    const img = form ? this.image(m.shiny ? form.shinyAtlas : form.atlas) : null;
    if (!img || !face) return;
    (flat ?? this.g).drawImage(img, picture * 80, face.y, 80, 80, Math.round(x - 40), Math.round(y - 40 + (flat ? 0 : face.yOffset)), 80, 80);
  }

  /** Text rows in the game font (light on the dark scenes), replaced only when they change. */
  text(d: DrawContext, lines: SceneLine[], palette: 'light' | 'credits' = 'light'): void {
    const key = JSON.stringify(lines);
    if (key === this.textKey) return;
    this.textKey = key;
    this.boxes.replaceChildren(
      ...lines.map((l) => {
        const box = el('div', 'hof-line', d.text(l.text, palette));
        box.style.left = `calc(var(--k) * ${l.x})`;
        box.style.top = `calc(var(--k) * ${l.y})`;
        if (l.width !== undefined) {
          box.style.width = `calc(var(--k) * ${l.width})`;
          box.style.textAlign = 'center';
        }
        return box;
      }),
    );
  }

  /** Black over the whole canvas by `1 − brightness`. */
  dim(brightness: number): void {
    if (brightness >= 1) return;
    this.g.fillStyle = `rgb(0 0 0 / ${1 - brightness})`;
    this.g.fillRect(0, 0, this.w, this.h);
  }
}

const scenes = new WeakMap<Art, Map<string, Scene>>();
function scene(d: DrawContext, key: string, w: number, h: number, label: string): Scene {
  let byKey = scenes.get(d.art);
  if (!byKey) scenes.set(d.art, (byKey = new Map()));
  let s = byKey.get(key);
  if (!s || !s.root.isConnected) byKey.set(key, (s = new Scene(d.art, w, h, label)));
  return s;
}

export function hallOfFame(d: DrawContext, v: HallOfFameView): HTMLElement {
  return v.mode === 'record' ? record(d, v) : pc(d, v);
}

function record(d0: DrawContext, v: HallOfFameRecordView): HTMLElement {
  const s = scene(d0, 'record', W, H, S.aria.hallOfFame);
  const d = s.layout(d0);
  const draw = () => {
    const g = s.g;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const clip = (x0: number, y0: number, x1: number, y1: number, art: string) => {
      const img = s.sheet(art);
      const [l, t, r, b] = [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)];
      if (!img || r <= l || b <= t) return;
      g.drawImage(img, l, t, r - l, b - t, l, t, r - l, b - t);
    };
    if (v.member?.frame) clip(v.member.frame.x, v.member.frame.y, v.member.frame.x + 96, v.member.frame.y + 128, 'hall_of_fame/background');
    if (v.member) s.mon(d, v.member.mon, v.member.x, 96, v.member.picture);
    if (v.group) {
      const f = v.group.frame;
      clip(f.left, f.top, f.right + 1, f.top + 144, 'hall_of_fame/group');
      // The player in front, then the team from its first member (ov86_0223BAC8's sprite priorities).
      for (const p of [...v.group.party].reverse()) s.mon(d, p.mon, p.x, p.y);
      const ns = baseNs(d.registries);
      const { gender, hgssLook } = v.group.player;
      const trainer = d.registries.trainerSprites.get(`${ns}:TRAINER_CLASS_PLAYER_${gender === 'female' ? 'FEMALE' : 'MALE'}` as Id);
      const sheet = hgssLook ? hgssPlayerFront(d.registries, gender) : trainer && d.registries.ui2d.get(trainer.front);
      const img = sheet ? s.image(sheet.atlas) : null;
      const c = sheet?.cells[0];
      if (img && c) g.drawImage(img, c.x, c.y, c.w, c.h, 128 - c.ox, v.group.player.y - c.oy, c.w, c.h);
    }
    // BG0 is in front of the pictures (OBJ priority 3), but behind the black window mask and text.
    const window = v.member?.frame ? { x: v.member.frame.x, y: v.member.frame.y, w: 96, h: 128 }
      : v.group ? { x: v.group.frame.left, y: v.group.frame.top, w: v.group.frame.right + 1 - v.group.frame.left, h: 144 } : null;
    if (window) {
      g.save();
      g.beginPath();
      g.rect(window.x, window.y, window.w, window.h);
      g.clip();
      drawSpotlights(g, v.tick);
      if (v.group?.confetti != null) drawConfetti(g, v.group.confetti);
      g.restore();
    }
    if (v.wipe) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, v.wipe.top);
      g.fillRect(0, v.wipe.bottom, W, H - v.wipe.bottom);
    }
    s.dim(v.brightness);
  };
  s.redraw = draw;
  draw();
  s.text(d, [...(v.member?.lines ?? []), ...(v.group?.lines ?? [])]);
  s.boxes.style.opacity = String(v.brightness);
  return s.root;
}

/** The team's places on the PC's screen, the pictures' centres (decomp ov87_021D18A0 spriteCoordinates). */
const PC_SPOTS = [{ x: 120, y: 56 }, { x: 40, y: 56 }, { x: 200, y: 56 }, { x: 136, y: 112 }, { x: 216, y: 112 }, { x: 56, y: 112 }];

function pc(d0: DrawContext, v: HallOfFamePcView): HTMLElement {
  const s = scene(d0, 'pc', W, H, S.aria.hallOfFame);
  const d = s.layout(d0);
  const draw = () => {
    const g = s.g;
    const bg = s.sheet('hall_of_fame/pc');
    if (bg) g.drawImage(bg, 0, 0);
    else {
      g.fillStyle = '#f0a020';
      g.fillRect(0, 0, W, H);
    }
    // The selected picture in front; the others blend half with the background, never with each other, the first in front.
    const others = document.createElement('canvas');
    others.width = W;
    others.height = H;
    const o = others.getContext('2d')!;
    for (let i = v.party.length - 1; i >= 0; i--) if (i !== v.selected) s.mon(d, v.party[i]!, PC_SPOTS[i]!.x, PC_SPOTS[i]!.y, 0, o);
    g.globalAlpha = 0.5;
    g.drawImage(others, 0, 0);
    g.globalAlpha = 1;
    s.mon(d, v.party[v.selected]!, PC_SPOTS[v.selected]!.x, PC_SPOTS[v.selected]!.y, 0, g);
    s.dim(v.brightness);
  };
  s.redraw = draw;
  draw();
  // The title window (tiles 1–30 × 1–2) and the member's window (1–30 × 19–22), their standard frames a tile around them.
  const key = JSON.stringify([v.title, v.lines]);
  if (s.boxes.dataset.key !== key) {
    s.boxes.dataset.key = key;
    const title = framed(d, 'hof-pc-title');
    place(title, { x: 0, y: 0, w: 256, h: 32 });
    const body = framed(d, 'hof-pc-body');
    place(body, { x: 0, y: 144, w: 256, h: 48 });
    const rows = [{ text: v.title, x: 8, y: 8 }, ...v.lines].map((l) => {
      const row = el('div', 'hof-line', d.text(l.text, 'ink'));
      row.style.left = `calc(var(--k) * ${l.x})`;
      row.style.top = `calc(var(--k) * ${l.y})`;
      return row;
    });
    s.boxes.replaceChildren(title, body, ...rows);
  }
  // Dimmed, not see-through: the team stands behind the windows.
  s.boxes.style.filter = v.brightness < 1 ? `brightness(${v.brightness})` : '';
  return s.root;
}

function place(e: HTMLElement, r: { x: number; y: number; w: number; h: number }): void {
  e.style.left = `calc(var(--k) * ${r.x})`;
  e.style.top = `calc(var(--k) * ${r.y})`;
  e.style.width = `calc(var(--k) * ${r.w})`;
  e.style.height = `calc(var(--k) * ${r.h})`;
}

/**
 * The OpenSinnoh card (engine text, not the ROM's): the brand's wordmark (×3 per DS pixel, dark tokens) and its lines in
 * the page's font. Static: the card's own fade is its timing.
 */
function openSinnohCard(s: Scene, { title, lines }: { title: string; lines: string[] }): void {
  if (s.boxes.querySelector('.credits-card')) return;
  const mark = wordmark(3, { label: title });
  mark.classList.add('credits-card-mark');
  const card = el('div', 'credits-card', mark, ...lines.map((l) => el('p', '', l)));
  card.dataset.theme = 'dark';
  s.boxes.replaceChildren(card);
  s.textKey = 'card';
}

/** HeartGold's credits: a border's width, the part between the two of a DS screen, and the step its picture and its dancers repeat at. */
const BORDER = 32;
const INNER = W - 2 * BORDER;
const REPEAT = 80;
const DANCER = { x: BORDER / 2, y: 16 };
/** The staff window's left edge on the DS screen. */
const PAGE_X = 24;

/**
 * HeartGold's credits on the whole screen: the borders with their dancers down both of its edges, and between them the
 * staff page and the small scene, beside each other or on an upright screen above each other.
 */
export function leagueCredits(d0: DrawContext, v: LeagueCreditsView): HTMLElement {
  const data = d0.registries.gameTables.get(scriptGame(v.league).tables)!.staffCredits!;
  const size = d0.size ?? { width: innerWidth, height: innerHeight };
  const upright = size.height > size.width;
  const least = { w: 2 * BORDER + INNER * (upright ? 1 : 2), h: upright ? 2 * H : H };
  const dpr = devicePixelRatio || 1;
  const k = Math.max(1, Math.floor(Math.min(size.width / least.w, size.height / least.h) * dpr)) / dpr;
  const w = Math.max(least.w, Math.floor(size.width / k));
  const h = Math.max(least.h, Math.floor(size.height / k));
  const s = scene(d0, `league-credits:${w}x${h}`, w, h, S.aria.credits);
  const d = s.layout(d0);
  // The two DS screens' places, their inner parts centred together.
  const [left, top] = [Math.floor((w - least.w) / 2), Math.floor((h - least.h) / 2)];
  const page = { x: left, y: top };
  const stage = upright ? { x: left, y: top + H } : { x: left + INNER, y: top };
  const draw = () => {
    const g = s.g;
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    if (v.end !== null) {
      const end = s.sheet(data.end);
      if (end) g.drawImage(end, Math.floor((w - W) / 2), Math.floor((h - H) / 2));
      return s.dim(v.end);
    }
    if (v.level === 0) return;
    g.save();
    g.beginPath();
    g.rect(upright ? 0 : stage.x + BORDER, stage.y, upright ? w : w, H);
    g.clip();
    // The first of a scene's sprites is in front.
    for (const p of [...v.sprites].reverse()) s.sprite(p.sheet, p.sequence, p.tick, stage.x + p.x, stage.y + p.y, 1, undefined, true);
    g.restore();
    const { border, dancer } = data.scenes[v.scene]!;
    const img = s.sheet(border);
    // The pattern goes on past the DS screen at both ends, in step with the first screen's.
    for (let y = (top % REPEAT) - REPEAT; y < h; y += REPEAT) {
      if (img) {
        g.drawImage(img, 0, 0, BORDER, REPEAT, 0, y, BORDER, REPEAT);
        g.drawImage(img, W - BORDER, 0, BORDER, REPEAT, w - BORDER, y, BORDER, REPEAT);
      }
    }
    for (let y = (top % REPEAT) - REPEAT; y < h + REPEAT; y += REPEAT)
      for (const x of [DANCER.x, w - DANCER.x]) {
        s.sprite(data.dancers, dancer, v.frame, x, y + DANCER.y);
        if (v.cloud !== null) s.sprite(data.dancers, data.cloud, v.cloud, x, y + DANCER.y, 1, undefined, true);
      }
    s.dim(v.level);
  };
  s.redraw = draw;
  draw();
  if (v.card) openSinnohCard(s, v.card);
  else s.text(d, v.lines.map((l) => ({ ...l, x: page.x + PAGE_X + l.x, y: page.y + l.y })), 'credits');
  s.boxes.style.opacity = String(v.card?.level ?? v.level);
  return s.root;
}

/** Decomp EndCredits final screen: the last row centred at y 80. */
const FINAL_Y = 80;
/** The bicycle scenes' sky pictures by time. */
const RIDES = new Set(['morning', 'day', 'night']);

export function credits(d0: DrawContext, v: CreditsView): HTMLElement {
  const s = scene(d0, 'credits', W, H, S.aria.credits);
  const d = s.layout(d0);
  const draw = () => {
    const g = s.g;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const ride = RIDES.has(v.scene);
    const skyAge = Math.max(0, v.frame - 7621);
    const skyFrame = Math.min(7, Math.floor(skyAge / 5));
    const pic = ride ? s.sheet(v.scene === 'night' ? `credits/night_bottom_${skyFrame}` : `credits/${v.scene}_bottom`) : v.memory !== null ? s.sheet(`credits/${v.gender}/${v.scene === 'memories' ? 'memory' : 'twinleaf'}_${v.memory}`) : null;
    if (pic) {
      const ox = v.scene === 'morning' ? Math.trunc(-v.sceneFrame / 64) : 0;
      const oy = v.scene === 'day' ? Math.trunc(v.sceneFrame * 96 / 4096) : 0;
      const x = -((ox % pic.width + pic.width) % pic.width);
      const y = -((oy % pic.height + pic.height) % pic.height);
      for (let dy = y; dy < H; dy += pic.height) for (let dx = x; dx < W; dx += pic.width) g.drawImage(pic, dx, dy);
    }
    const before = v.crossfade && s.sheet(`credits/${v.gender}/twinleaf_${v.crossfade.from}`);
    if (before) { g.globalAlpha = 1 - v.crossfade!.level; g.drawImage(before, 0, 0); g.globalAlpha = 1; }
    if (ride) {
      if (v.scene === 'night' && skyFrame < 7) {
        const next = s.sheet(`credits/night_bottom_${skyFrame + 1}`);
        if (next) { g.globalAlpha = (skyAge % 5) / 4; g.drawImage(next, 0, 0); g.globalAlpha = 1; }
      }
      const data = [...d.registries.newGame.values()][0]?.creditsRide;
      if (data && !s.ride) s.ride = new CreditsScenery(data, d.registries, { get: async ref => new Blob([await d.art.bytes(ref) as Uint8Array<ArrayBuffer>]) }, () => { if (s.root.isConnected) s.redraw?.(); });
      s.canvas.dataset.rideReady = String(s.ride?.ready ?? false);
      if (s.ride?.ready) {
        s.ride.draw(v.scene as 'morning' | 'day' | 'night', v.sceneFrame);
        g.drawImage(s.ride.canvas, 0, 0);
      }
      // Main-engine OBJ sprites: scarf behind the player, both anchored at (192,160).
      const tint = v.scene === 'morning' ? [28, 12, 6] : v.scene === 'night' ? [11, 11, 16] : undefined;
      s.sprite(`credits/${v.gender}/bike`, 2, v.sceneFrame, 192, 160, 1, tint);
      const animations = d.art.sheet(`credits/${v.gender}/bike`)?.animations;
      if (animations) {
        const pose = bikePose(animations, v.sceneFrame);
        s.sprite(`credits/${v.gender}/bike${pose.eyes === null ? '' : `_eyes_${pose.eyes}`}`, pose.sequence, pose.tick, 192, 160, 1, tint);
      }
      if (v.scene === 'night') {
        // The meteor enters this view only after traversing the other DS screen (18 frames).
        for (const [start, x] of [[7200, 200], [7380, 144], [7440, 180]]) {
          const age = v.frame - start! - 18;
          if (age >= 0 && age < 20) s.sprite('credits/objects', 3, v.sceneFrame, x! - 6 * (age + 18), -32 + 13 * age, Math.max(0, (31 - age * 3) / 31));
        }
      }
    }
    // The DS brightness controller darkens the scene, not the text layer.
    s.dim(v.brightness);
  };
  s.redraw = draw;
  draw();
  if (v.card) openSinnohCard(s, v.card);
  else s.text(d, v.final !== null ? [{ text: v.final, x: 0, y: FINAL_Y, width: W }] : v.lines, 'credits');
  s.boxes.style.opacity = String(v.screen);
  s.canvas.style.opacity = String(v.screen);
  return s.root;
}

