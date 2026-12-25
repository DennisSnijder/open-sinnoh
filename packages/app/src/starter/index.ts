/**
 * The starter-choice scene (decomp choose_starter_app.c), drawn from the VM's `ScriptView.starterScene`. The VM runs the
 * scene (packages/vm/src/starter-scene.ts): its steps, lines, sounds and answers, tick by tick. This view draws the tick's
 * picture and turns taps into the VM's input: a tap on a ball picks it up, one on YES or NO answers (panel touches), and
 * while a line prints or waits one anywhere is A.
 *
 * One full-bleed composition (docs/decisions.md: single screen): the grass floor fills the view, the briefcase opens in
 * its middle, the pointing hand bobs over a ball, and the Pokémon taken out pops up on its white disc in front of the lid.
 * See docs/research/starter-choice.md.
 */
import type { Id } from '@opensinnoh/core';
import { baseNs, choiceRects, type AssetSource, type LoadedFont, type NineSliceArt, type OverlayFrames, type Registries, type ScriptView, type StarterSceneView, type Ui2dSheet } from '@opensinnoh/contracts';
import { drawNineSlice, drawText, textWidth } from '@opensinnoh/text';
import type { InputState } from '../input.ts';
import { answerAt, starterLayout, type Rect, type StarterLayout } from './layout.ts';
import { BALL_POSITIONS, StarterScene3d } from './scene3d.ts';
import { colourLines, type Run } from './text.ts';
import './starter.css';

/** Test handle (`window.openSinnohStarter`). */
export interface StarterHandle {
  /** The scene's step, once its art is in (null before). */
  readonly step: StarterSceneView['step'] | null;
  readonly cursor: number;
  /** The species on the disc at rest in the last frame drawn, else null. */
  readonly preview: string | null;
  /** Client coordinates of ball `i`'s centre. */
  ballPoint(i: number): { x: number; y: number };
  /** Client coordinates of the YES or NO row's middle. */
  answerPoint(answer: 'yes' | 'no'): { x: number; y: number };
  /** The disc at rest, in device pixels of the 2D canvas (`.starter-2d`). */
  previewBox(): { x: number; y: number; width: number; height: number };
}

declare global {
  interface Window {
    openSinnohStarter?: StarterHandle;
  }
}

/** DS timings in ticks (AdvanceCameraMovement, StartPreviewWindowMovement, StartFadeIn, StartCursorMovement: a sine over 32 frames, 8 px). */
const T = { fade: 6, camera: 6, pop: 6, bobPeriod: 32, bob: 8 } as const;
/** Where the hand points over each ball, DS px (MakeSelectionMatrices otherSelectionMatrix). */
const CURSOR_AT: readonly [number, number][] = [
  [78, 55],
  [130, 82],
  [172, 50],
];
const POP_FROM_Y = 48;
const POP_SCALE = 0.4;
/** Tap radius around a ball's centre, DS px. */
const BALL_HIT = 20;
/** Message window frame (the field's message box look, packages/text overlay). */
const FRAME = { border: '#484850', inner: '#a8b0b8' };
const LINE = 16;
/** The menus' cursor in the message font (CHAR_ARROW_MENU), and the choices' distance from it. */
const MENU_CURSOR = '‣';
const YES_NO_TEXT = 8;
/** The waiting arrow from the message window's interior: on the frame's right, two characters down (TextPrinter_DrawScrollArrow). */
const WAITING_ARROW = { x: 8, y: 16 };

/** The base has the briefcase's art: this view draws the scene, else the VM's lines, choice panel and YES/NO box show over the field. */
export const hasBriefcase = (registries: Registries): boolean => registries.ui2d.has(`${baseNs(registries)}:ui2d/choose_starter/cursor` as Id);

export interface StarterDeps {
  parent: HTMLElement;
  registries: Registries;
  /** The base pack's namespace (scene models and sheets). */
  ns: string;
  assets: AssetSource;
  font: LoadedFont;
  /** The windows' frames as the FRAME option has them now (undefined: a base without them). */
  frames(): OverlayFrames | undefined;
  input: InputState;
}

interface Option {
  species: Id;
  types: string[];
  /** Front frames 0/1 as canvases (80×80). */
  frames: HTMLCanvasElement[];
  anim: { frame: number; ticks: number }[];
  /** Shift (px) that centres frame 0's opaque pixels on the disc. */
  centre: { x: number; y: number };
}

async function image(assets: AssetSource, ref: string): Promise<ImageBitmap> {
  return createImageBitmap(await assets.get(ref as never));
}

function crop(src: CanvasImageSource, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, x, y, w, h, 0, 0, w, h);
  return c;
}

/** Offset of the opaque pixels' centre from the frame's centre (the disc shows the Pokémon centred). */
function opaqueCentre(c: HTMLCanvasElement): { x: number; y: number } {
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (px[(y * c.width + x) * 4 + 3]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  if (x1 < 0) throw new Error('starter scene: an empty front picture');
  return { x: Math.round((x0 + x1 + 1) / 2 - c.width / 2), y: Math.round((y0 + y1 + 1) / 2 - c.height / 2) };
}

/** The message font recoloured: the atlas has two inks (dark letters, light shadow). */
function tint(font: LoadedFont, fg: number[], shadow: number[]): LoadedFont {
  const src = font.image as ImageBitmap | HTMLCanvasElement;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    const col = img.data[i]! < 140 ? fg : shadow;
    img.data.set(col.slice(0, 3), i);
  }
  ctx.putImageData(img, 0, 0);
  return { ...font, image: c };
}

export class StarterScene {
  private readonly el: HTMLDivElement;
  private readonly overlay: HTMLCanvasElement;
  private readonly live: HTMLParagraphElement;
  private readonly ballButtons: HTMLButtonElement[];
  private readonly answerButtons: HTMLButtonElement[];
  private scene3d: StarterScene3d | null = null;
  private art: { cursor: { img: ImageBitmap; sheet: Ui2dSheet }; disc: ImageBitmap; paper: string; fonts: LoadedFont[]; light: LoadedFont; options: Option[] } | null = null;
  private layout: StarterLayout = starterLayout(1, 1, 1);
  private box: Rect = { x: 0, y: 0, width: 1, height: 1 };
  private view: StarterSceneView;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** A load failure, thrown from the next frame (the loop shows it). */
  private failed: Error | null = null;
  private disposed = false;
  /** The layout or the art changed since the last drawing. */
  private stale = true;
  private readonly handle: StarterHandle;
  /** The ball whose Pokémon the last frame drew at rest. */
  private poppedFor: number | null = null;

  constructor(
    private readonly deps: StarterDeps,
    view: StarterSceneView,
  ) {
    this.view = view;
    this.el = document.createElement('div');
    this.el.className = 'starter';
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'Choose your partner');
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'starter-2d';
    this.overlay.setAttribute('aria-hidden', 'true');
    this.live = document.createElement('p');
    this.live.className = 'sr-only';
    this.live.setAttribute('aria-live', 'polite');
    // Visually hidden buttons: the balls and the answers for assistive technology (they act like taps).
    const button = (label: string, tap: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sr-only';
      b.hidden = true;
      b.textContent = label;
      b.addEventListener('click', tap);
      return b;
    };
    this.ballButtons = view.options.map((o, i) => button(o.label, () => this.touch(i, view.options.length)));
    this.answerButtons = [button('YES', () => this.touch(0, 2)), button('NO', () => this.touch(1, 2))];
    this.el.append(this.overlay, this.live, ...this.ballButtons, ...this.answerButtons);
    this.el.addEventListener('pointerdown', (e) => this.pointerDown(e));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    deps.parent.append(this.el);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    const client = (p: { x: number; y: number }) => {
      const r = self.el.getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y };
    };
    this.handle = window.openSinnohStarter = {
      get step() {
        return self.ready ? self.view.step : null;
      },
      get cursor() {
        return self.view.cursor;
      },
      get preview() {
        return self.poppedFor === null ? null : self.view.options[self.poppedFor]!.id;
      },
      ballPoint(i) {
        const p = StarterScene3d.toDs(BALL_POSITIONS[i]!);
        const { ds, u } = self.layout;
        return client({ x: ds.x + p.x * u, y: ds.y + p.y * u });
      },
      answerPoint(answer) {
        const { yesNo } = self.layout;
        return client({ x: yesNo.x + yesNo.width / 2, y: yesNo.y + yesNo.height * (answer === 'yes' ? 0.25 : 0.75) });
      },
      previewBox() {
        const { preview } = self.layout;
        const dpr = devicePixelRatio || 1;
        const half = 48 * preview.k * dpr;
        return { x: Math.round(preview.x * dpr - half), y: Math.round(preview.y * dpr - half), width: Math.round(2 * half), height: Math.round(2 * half) };
      },
    };
    this.load().catch((e: Error) => {
      this.failed = e;
    });
  }

  /** The art is in: the game holds until then (as before a battle), so the case opens in view. */
  get ready(): boolean {
    return this.art !== null;
  }

  private async load(): Promise<void> {
    const { registries, ns, assets, font } = this.deps;
    const sheet = (name: string) => {
      const s = registries.ui2d.get(`${ns}:ui2d/choose_starter/${name}` as Id);
      if (!s) throw new Error(`starter scene: no ui2d sheet ${ns}:ui2d/choose_starter/${name}`);
      return s;
    };
    const cursorSheet = sheet('cursor');
    const [cursorImg, disc, colorsImg, scene3d, options] = await Promise.all([
      image(assets, cursorSheet.atlas),
      image(assets, sheet('preview_window').atlas),
      image(assets, sheet('text_colors').atlas),
      StarterScene3d.load(assets, registries, ns),
      Promise.all(
        this.view.options.map(async (o): Promise<Option> => {
          const species = registries.species.get(o.id)!;
          const sprites = registries.pokemonSprites.get(o.id);
          if (!sprites) throw new Error(`starter scene: no pokemonSprites for ${o.id}`);
          const form = sprites.forms[0]!;
          const atlas = await image(assets, form.atlas);
          return {
            species: o.id,
            types: [...new Set(species.types)].map((t) => registries.types.get(t)?.name ?? t),
            frames: [0, 80].map((x) => crop(atlas, x, form.front.y, 80, 80)),
            anim: sprites.front.frames.map((f) => ({ frame: f.frame, ticks: f.ticks })),
            centre: opaqueCentre(crop(atlas, 0, form.front.y, 80, 80)),
          };
        }),
      ),
    ]);
    if (this.disposed) {
      scene3d.dispose();
      return;
    }
    const px = crop(colorsImg, 0, 0, 16, 1).getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, 16, 1).data;
    const colour = (i: number) => [px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!];
    this.art = {
      cursor: { img: cursorImg, sheet: cursorSheet },
      disc,
      paper: `rgb(${colour(15).join(' ')})`,
      fonts: [0, 1, 2, 3].map((n) => tint(font, colour(1 + 2 * n), colour(2 + 2 * n))),
      light: tint(font, [248, 248, 248], [90, 96, 112]),
      options,
    };
    this.scene3d = scene3d;
    this.el.prepend(scene3d.canvas);
    this.el.style.background = scene3d.floorEdge;
    this.resize(this.box);
  }

  /** Places the scene over the field view (CSS px). */
  resize(box: Rect): void {
    this.box = box;
    this.stale = true;
    Object.assign(this.el.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
    const dpr = devicePixelRatio || 1;
    this.layout = starterLayout(box.width, box.height, dpr);
    this.overlay.width = Math.round(box.width * dpr);
    this.overlay.height = Math.round(box.height * dpr);
    this.overlay.style.width = `${box.width}px`;
    this.overlay.style.height = `${box.height}px`;
    this.scene3d?.resize(box.width, box.height, this.layout.u, this.layout.ds);
  }

  /** Per render frame: the scene, its line and its question as the VM has them now. `fresh`: a tick ran since the last frame. */
  frame(view: StarterSceneView, { message, yesNo }: Pick<ScriptView, 'message' | 'yesNo'>, fresh: boolean): void {
    const moved = view.step === 'choose' && (this.view.step !== 'choose' || view.cursor !== this.view.cursor);
    this.view = view;
    if (this.failed) throw this.failed;
    if (!this.scene3d) return;
    if (moved) this.live.textContent = view.options[view.cursor]!.label;
    this.ballButtons.forEach((b, i) => {
      b.hidden = view.step !== 'choose';
      b.setAttribute('aria-pressed', String(i === view.cursor));
    });
    for (const b of this.answerButtons) b.hidden = !yesNo;
    if (!fresh && !this.stale) return;
    this.stale = false;
    const shut = view.step === 'fade-in' || view.step === 'closed';
    this.scene3d.render({
      bagFrame: shut ? 0 : view.step === 'opening' && !this.reduced ? view.frame : null,
      camera: this.reduced ? 1 : shut || view.step === 'opening' ? 0 : view.step === 'camera' ? Math.min(1, view.frame / T.camera) : 1,
      selected: this.reduced ? null : view.cursor,
      ballFrame: view.rocked,
    });
    this.draw(message, yesNo);
  }

  dispose(): void {
    this.disposed = true;
    this.scene3d?.dispose();
    this.el.remove();
    if (window.openSinnohStarter === this.handle) delete window.openSinnohStarter;
  }

  // --- input -----------------------------------------------------------------------------------

  private pointerDown(e: PointerEvent): void {
    if (!this.ready || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const r = this.el.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    const { step, options } = this.view;
    if (step === 'talk') {
      this.deps.input.set('starter', 'a', true);
      this.deps.input.set('starter', 'a', false);
    } else if (step === 'choose') {
      const { ds, u } = this.layout;
      const hit = BALL_POSITIONS.slice(0, options.length).findIndex((b) => {
        const at = StarterScene3d.toDs(b);
        return Math.hypot(ds.x + at.x * u - p.x, ds.y + at.y * u - p.y) <= BALL_HIT * u;
      });
      if (hit >= 0) this.touch(hit, options.length);
    } else if (step === 'ask') {
      const answer = answerAt(this.layout, p);
      if (answer) this.touch(answer === 'yes' ? 0 : 1, 2);
    }
  }

  /**
   * Part `i` of `count` as the VM reads a panel touch: one inside its choice rect. A touch that starts and ends between
   * two ticks still reaches the next one (InputState keeps it).
   */
  private touch(i: number, count: number): void {
    const r = choiceRects(count)[i]!;
    this.deps.input.setTouch('starter', { x: Math.floor(r.x + r.width / 2), y: Math.floor(r.y + r.height / 2) });
    this.deps.input.setTouch('starter', null);
  }

  // --- drawing ---------------------------------------------------------------------------------

  /** How far the Pokémon is out of its ball (0..1), or null while it is in it. */
  private out(): number | null {
    const { step, frame } = this.view;
    if (step === 'ask' || step === 'fade-out') return 1;
    if (step === 'preview') return this.reduced ? 1 : Math.min(1, frame / T.pop);
    // Back twice as fast, from the frame before the last (StartOtherPreviewMovement).
    if (step === 'return') return this.reduced ? null : Math.max(0, (T.pop - 2 - 2 * frame) / T.pop);
    return null;
  }

  private draw(message: ScriptView['message'], yesNo: ScriptView['yesNo']): void {
    const art = this.art!;
    const { step, frame, tick, cursor, ask } = this.view;
    const ctx = this.overlay.getContext('2d')!;
    const dpr = devicePixelRatio || 1;
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.imageSmoothingEnabled = false;
    const { ds, u, preview, message: messageAt, yesNo: yesNoAt } = this.layout;
    const s = Math.round(u * dpr);
    const dev = (v: number) => Math.round(v * dpr);
    const [cx, cy] = CURSOR_AT[cursor]!;

    if (step === 'choose') {
      // The pointing hand bobs over the ball (cell origin at the DS position).
      const bob = this.reduced ? 0 : Math.round(Math.sin(((tick % T.bobPeriod) / T.bobPeriod) * Math.PI * 2) * T.bob);
      const cell = art.cursor.sheet.cells[0]!;
      ctx.drawImage(art.cursor.img, cell.x, cell.y, cell.w, cell.h, dev(ds.x) + (cx - cell.ox) * s, dev(ds.y) + (cy + bob - cell.oy) * s, cell.w * s, cell.h * s);
    }
    const out = this.out();
    this.poppedFor = out === 1 ? cursor : null;
    if (out !== null) {
      // The disc and the Pokémon grow from the ball to their place (6 frames, scale 0.4 → 1).
      const option = art.options[cursor]!;
      const from = { x: ds.x + cx * u, y: ds.y + (cy + POP_FROM_Y) * u };
      const at = { x: dev(from.x + (preview.x - from.x) * out), y: dev(from.y + (preview.y - from.y) * out) };
      const k = Math.max(1, Math.round(preview.k * dpr * (POP_SCALE + (1 - POP_SCALE) * out)));
      ctx.drawImage(art.disc, at.x - 64 * k, at.y - 64 * k, 128 * k, 128 * k);
      const picture = option.frames[step === 'ask' ? this.spriteFrame(option, frame) : 0]!;
      ctx.drawImage(picture, at.x - (40 + option.centre.x) * k, at.y - (40 + option.centre.y) * k, 80 * k, 80 * k);
    }
    const frames = this.deps.frames();
    if (message) {
      const lines: Run[][] = step === 'ask' || step === 'return' || step === 'fade-out' ? colourLines(ask!) : message.text.split('\n').map((text) => [{ text, color: 0 }]);
      const [x, y] = [dev(messageAt.x), dev(messageAt.y)];
      this.window(ctx, x, y, 184, 32, s, frames?.message);
      lines.forEach((line, i) => {
        let left = x;
        for (const run of line) {
          drawText(ctx, art.fonts[run.color]!, run.text, left, y + i * LINE * s, s);
          left += textWidth(this.deps.font, run.text) * s;
        }
      });
      if (message.arrow !== undefined) {
        const c = frames?.arrow?.cells[message.arrow];
        if (c) ctx.drawImage(frames!.arrow!.image, c.x, c.y, c.w, c.h, x + (184 + WAITING_ARROW.x - c.ox) * s, y + (WAITING_ARROW.y - c.oy) * s, c.w * s, c.h * s);
        else for (let i = 0; i < 4; i++) this.fill(ctx, FRAME.border, x + (176 + i) * s, y + (27 + i) * s, (7 - i * 2) * s, s);
      }
    }
    if (yesNo) {
      this.types(ctx, art.options[cursor]!, dev(messageAt.x), dev(messageAt.y), s);
      const [x, y] = [dev(yesNoAt.x), dev(yesNoAt.y)];
      this.window(ctx, x, y, 40, 32, s, frames?.window);
      [yesNo.yes, yesNo.no].forEach((label, i) => drawText(ctx, art.fonts[0]!, label, x + YES_NO_TEXT * s, y + i * LINE * s, s));
      const row = y + yesNo.cursor * LINE * s;
      if (this.deps.font.glyph.has(MENU_CURSOR)) drawText(ctx, art.fonts[0]!, MENU_CURSOR, x, row, s);
      else for (let i = 0; i < 4; i++) this.fill(ctx, FRAME.border, x + (1 + i) * s, row + (4 + i) * s, s, (7 - i * 2) * s);
    }
    const black = step === 'fade-in' ? 1 - frame / T.fade : step === 'fade-out' ? frame / T.fade : 0;
    if (black > 0) this.fill(ctx, `rgb(0 0 0 / ${Math.min(1, black)})`, 0, 0, this.overlay.width, this.overlay.height);
  }

  /** The front picture's frame: the record's animation plays once with the cry, then frame 0. */
  private spriteFrame(o: Option, t: number): number {
    if (this.reduced) return 0;
    for (const f of o.anim) {
      if (t < f.ticks) return f.frame;
      t -= f.ticks;
    }
    return 0;
  }

  /** The Pokémon's types (not on the DS) as slate tags over the message window's left end. */
  private types(ctx: CanvasRenderingContext2D, o: Option, x: number, y: number, s: number): void {
    let left = x - 8 * s;
    for (const type of o.types.map((t) => t.toUpperCase())) {
      const w = (textWidth(this.deps.font, type) + 10) * s;
      this.fill(ctx, '#3a4256', left, y - 26 * s, w, 16 * s);
      drawText(ctx, this.art!.light, type, left + 5 * s, y - 26 * s, s);
      left += w + 3 * s;
    }
  }

  private fill(ctx: CanvasRenderingContext2D, colour: string, x: number, y: number, w: number, h: number): void {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  }

  /** A window around an interior at canvas pixel (x, y) of `w`×`h` DS px: the ROM's frame, or a drawn one. */
  private window(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, s: number, art: NineSliceArt | undefined): void {
    if (art) return drawNineSlice(ctx, art, { x, y, width: w, height: h }, s);
    for (const [edge, colour] of [[6, FRAME.border], [4, FRAME.inner], [3, this.art!.paper]] as const) this.fill(ctx, colour, x - edge * s, y - edge * s, (w + 2 * edge) * s, (h + 2 * edge) * s);
  }
}
