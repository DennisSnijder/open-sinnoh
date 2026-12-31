/**
 * ROM 2D art in the DOM UI (the importer's ui2d records): Pokémon icons, item icons, window frames and the
 * healthbox parts, drawn whole-pixel on the dot grid (`image-rendering: pixelated`). A pack without a
 * picture (the fixture has no Pokémon icons or healthbox parts) gets our own placeholder, drawn the same size.
 */
import { steady } from '@opensinnoh/render/canvas-reads';
import { baseNs, type AssetRef, type AssetSource, type Registries, type Ui2dSheet } from '@opensinnoh/contracts';
import { loadOnce, nsOf, touch, type Id } from '@opensinnoh/core';
import { S } from '../strings/index.ts';
import { speciesPlaceholder } from './icons.ts';
import { recolour } from '../tint.ts';
import { inksOf, type Palette } from './pixel-font.ts';

type PxRect = [x: number, y: number, width: number, height: number];
/** `Art.pieces`: a rect of the cell and where it goes (DS px). */
export interface Piece {
  from: PxRect;
  to: PxRect;
}

/** The six box marks, in bit order (circle, triangle, square, heart, star, diamond: `S.modern.marks`): cell i of `box/markings` and `box/preview_marks` on, 6 + i off. */
export const MARK_COUNT = 6;
export const markCell = (markings: number, i: number) => ((markings >> i) & 1 ? i : MARK_COUNT + i);
/** The marks set, named for a screen reader. */
export const marksLabel = (markings: number) => S.modern.marks.filter((_, i) => (markings >> i) & 1).join(', ') || S.aria.noMarks;

/** An item icon's side in DS px. */
const ITEM_PX = 32;

/** Device pixels for a DS px at `scale` CSS px: whole ones. */
export const wholePixels = (scale: number): number => Math.max(1, Math.round(scale * (devicePixelRatio || 1)));

/** Draws pieces of `cell` with their DS px `k` device pixels wide, from (left, top). */
export function drawParts(g: CanvasRenderingContext2D, img: HTMLImageElement, cell: { x: number; y: number }, parts: readonly Piece[], k: number, left = 0, top = 0): void {
  for (const { from: [sx, sy, sw, sh], to: [x, y, w, h] } of parts) g.drawImage(img, cell.x + sx, cell.y + sy, sw, sh, left + x * k, top + y * k, w * k, h * k);
}

/** A DS screen's edge colours (`edgeColors`). */
export interface EdgeColors {
  top: string;
  bottom: string;
  left: (string | null)[];
  right: (string | null)[];
}
/**
 * A CSS background that runs a screen `height` px tall at `y` on to the edges: its top row's colour above, each row's edge
 * colour beside it, its bottom row's below. `rows`: the screen's DS rows, where it goes on under the picture's (the
 * Ball Capsule's message strip, which stretches its last row).
 */
export function runOn({ top, bottom, left, right }: EdgeColors, y: number, height: number, rows = left.length): string {
  const k = height / Math.max(rows, left.length);
  const bands = (side: (string | null)[]) => {
    const stops = [`${top} 0 ${y}px`];
    for (let row = 0, start = 0; row < side.length; row++) {
      if (row + 1 < side.length && side[row + 1] === side[row]) continue;
      stops.push(`${side[row] ?? (row < side.length / 2 ? top : bottom)} ${y + start * k}px ${row + 1 < side.length ? y + (row + 1) * k : y + height}px`);
      start = row + 1;
    }
    stops.push(`${bottom} ${y + height}px 100%`);
    return `linear-gradient(${stops.join(', ')})`;
  };
  // The right half runs a pixel under the left one: at an odd width two halves of 50 % leave a gap.
  return `${bands(left)} left / 50% 100% no-repeat, ${bands(right)} right / calc(50% + 1px) 100% no-repeat`;
}

/** POKEICON_ANIM_* (pokemon_icon.h): the icon animation by HP (decomp CalcMemberIconAnim). */
export const ICON_ANIM = { fainted: 0, hpMax: 1, hpGreen: 2, hpYellow: 3, hpRed: 4, statused: 5 } as const;
/** HP bar width in px (decomp HealthBar_PixelCount with 48) and its colour thresholds (HealthBar_Color). */
export const HP_BAR_PIXELS = 48;

export function hpPixels(hp: number, max: number): number {
  if (hp <= 0) return 0;
  return Math.max(1, Math.floor((hp * HP_BAR_PIXELS) / max));
}

/** Decomp HealthBar_Color over 48 px: full, green (> 24), yellow (> 9), red. */
export function hpColor(hp: number, max: number): 'max' | 'green' | 'yellow' | 'red' {
  if (hp === max) return 'max';
  const px = hpPixels(hp, max);
  return px > 24 ? 'green' : px > 9 ? 'yellow' : 'red';
}

export class Art {
  private readonly urls = new Map<string, Promise<string>>();
  private readonly resolvedUrls = new Map<string, string>();
  private readonly images = new Map<string, Promise<HTMLImageElement>>();
  private readonly ready = new Map<string, HTMLImageElement>();
  /** What was asked of a canvas last (`paint`). */
  private readonly asked = new WeakMap<HTMLCanvasElement, symbol>();
  private readonly edges = new Map<string, Promise<EdgeColors>>();
  private readonly failed = new Set<string>();

  /** `tell`: told of each picture that did not load, once; the next screen that shows it asks for it again. */
  constructor(
    private readonly assets: () => AssetSource,
    private readonly registries: () => Registries,
    private readonly tell: (error: Error) => void = () => {},
  ) {}

  private readonly report = (ref: AssetRef) => (e: Error): never => {
    if (!this.failed.has(ref)) {
      this.failed.add(ref);
      console.error(`ui: the picture ${ref} did not load: ${e.message}`);
      this.tell(e);
    }
    throw e;
  };

  /** The pack's files, for what draws them itself (3D models). */
  get source(): AssetSource {
    return this.assets();
  }

  /** An asset's bytes (sound data the UI reads: the Pokédex cry page's wave and sequence). */
  async bytes(ref: AssetRef): Promise<Uint8Array> {
    return new Uint8Array(await (await this.assets().get(ref)).arrayBuffer());
  }

  url(ref: AssetRef): Promise<string> {
    if (this.urls.has(ref)) {
      touch(this.resolvedUrls, ref);
      return this.urls.get(ref)!;
    }
    return loadOnce(this.urls, ref, () =>
      this.assets()
        .get(ref)
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          this.resolvedUrls.set(ref, url);
          return url;
        })
        .catch(this.report(ref)),
    );
  }

  image(ref: AssetRef): Promise<HTMLImageElement> {
    if (this.images.has(ref)) {
      touch(this.ready, ref);
      touch(this.resolvedUrls, ref);
      return this.images.get(ref)!;
    }
    return loadOnce(this.images, ref, async () => {
      const src = await this.url(ref);
      return new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          this.ready.set(ref, img);
          resolve(img);
        };
        img.onerror = () => reject(new Error(`ui: cannot decode ${ref}`));
        img.src = src;
      }).catch(this.report(ref));
    });
  }

  /** The picture if it has loaded; else null, and `then` once it has. */
  loaded(ref: AssetRef, then: () => void): HTMLImageElement | null {
    const img = this.ready.get(ref);
    if (img) {
      touch(this.ready, ref);
      touch(this.resolvedUrls, ref);
      return img;
    }
    void this.image(ref).then(then);
    return null;
  }

  /**
   * Evicts least-recently-used decoded images and blob URLs past the given limits, revoking evicted blob URLs.
   * Keeps blob URLs for any image still in-flight or retained in `ready` so cached `HTMLImageElement`s can always
   * re-decode if the browser drops decoded pixels under memory pressure.
   * Call only when no active DOM screen is referencing blob URLs from this `Art` instance.
   */
  prune(maxUrls = 256, maxImages = 256): void {
    if (this.ready.size > maxImages) {
      for (const [ref] of this.ready) {
        if (this.ready.size <= maxImages) break;
        this.ready.delete(ref);
        this.images.delete(ref);
      }
    }
    if (this.resolvedUrls.size > maxUrls) {
      for (const [ref, url] of this.resolvedUrls) {
        if (this.resolvedUrls.size <= maxUrls) break;
        // Keep the blob URL alive while an `HTMLImageElement` for it is still cached or decoding.
        if (this.images.has(ref)) continue;
        this.resolvedUrls.delete(ref);
        this.urls.delete(ref);
        URL.revokeObjectURL(url);
      }
    }
  }

  /** An empty canvas of `width` × `height` DS px, for `drawPieces`. */
  blank(width: number, height: number, scale: number): HTMLCanvasElement {
    return this.canvas(width, height, wholePixels(scale));
  }

  /** A canvas of `width` × `height` DS px, each of them `k` device pixels. */
  private canvas(width: number, height: number, k: number): HTMLCanvasElement {
    const dpr = devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = width * k;
    canvas.height = height * k;
    canvas.style.width = `${(width * k) / dpr}px`;
    canvas.style.height = `${(height * k) / dpr}px`;
    canvas.setAttribute('aria-hidden', 'true');
    return canvas;
  }

  /**
   * Draws a picture on `canvas` in place of what is there: before the next frame when it has loaded, else once it has,
   * unless something else is asked of the canvas by then. `readBack`: the drawing is read (`recolour`), which is said with
   * the first context, or the read waits for the GPU.
   */
  private paint(canvas: HTMLCanvasElement, ref: AssetRef, draw: (g: CanvasRenderingContext2D, img: HTMLImageElement) => void, readBack = false): void {
    if (this.asked.has(canvas)) this.wipe(canvas);
    const turn = Symbol();
    this.asked.set(canvas, turn);
    void this.image(ref).then((img) => {
      if (this.asked.get(canvas) !== turn) return;
      const g = canvas.getContext('2d', { willReadFrequently: readBack })!;
      g.imageSmoothingEnabled = false;
      draw(g, img);
    });
  }

  /** Takes a drawing off its canvas. */
  wipe(canvas: HTMLCanvasElement): void {
    this.asked.set(canvas, Symbol());
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
  }

  /** An element whose background is the asset (set once it loads); sized by CSS. */
  background(el: HTMLElement, ref: AssetRef): HTMLElement {
    void this.url(ref).then((src) => (el.style.backgroundImage = `url("${src}")`));
    return el;
  }

  /** A base pack sheet by path (`poketch/digits`), or any pack's by full id (a mod Pokétch app's own sheets). */
  sheet(path: string): Ui2dSheet | undefined {
    if (path.includes(':')) return this.registries().ui2d.get(path as Id);
    return this.registries().ui2d.get(`${baseNs(this.registries())}:ui2d/${path}` as Id);
  }

  /**
   * A Pokémon's party icon (two 32×32 frames, top first), animated with the shared icon animation
   * (`ui2d/pokemon/icon_frames`, POKEICON_ANIM_*): CSS steps between the frames at the NANR's speed.
   */
  pokemonIcon(species: Id, form: number, anim: number, egg: boolean): HTMLElement {
    const reg = this.registries();
    if (egg) form = species.endsWith(':SPECIES_MANAPHY') ? 1 : 0;
    // Eggs use the egg record's icon (decomp PokeIconSpriteIndex: ICON_EGG).
    const sprites = reg.pokemonSprites.get(egg ? (`${nsOf(species)}:SPECIES_EGG` as Id) : species);
    const box = document.createElement('span');
    box.className = 'mon-icon-box';
    box.setAttribute('aria-hidden', 'true');
    if (!sprites) {
      box.append(speciesPlaceholder(species));
      return box;
    }
    const icon = document.createElement('span');
    icon.className = 'mon-icon-sprite';
    this.background(icon, (sprites.forms[form] ?? sprites.forms[0]!).icon);
    const seq = this.sheet('pokemon/icon_frames')?.animations?.[anim];
    if (seq && seq.frames.length > 1) {
      const flips = seq.frames.some((f) => f.cell === 1);
      const ticks = seq.frames.reduce((n, f) => n + f.ticks, 0);
      icon.style.setProperty('--icon-period', `${(ticks / 30).toFixed(3)}s`);
      icon.classList.add(flips ? 'icon-flip' : 'icon-shake');
    }
    box.append(icon);
    return box;
  }

  /** A 32×32 item icon (1 CSS px per DS px in lists, `big` = one dot per DS px). */
  itemIcon(item: Id, big = false): HTMLElement {
    const rec = this.registries().items.get(item);
    if (!rec) throw new Error(`ui: unknown item ${item}`);
    const el = document.createElement('span');
    el.className = big ? 'item-icon big' : 'item-icon';
    el.setAttribute('aria-hidden', 'true');
    return this.background(el, rec.icon);
  }

  /** A big item icon on a canvas, for a list that shows the item under its cursor there (`drawItem`). */
  itemPicture(item: Id, scale: number): HTMLElement {
    const el = document.createElement('span');
    el.className = 'item-icon big';
    el.setAttribute('aria-hidden', 'true');
    el.append(this.canvas(ITEM_PX, ITEM_PX, wholePixels(scale)));
    this.drawItem(el, item);
    return el;
  }

  /** Shows another item in an `itemPicture`. */
  drawItem(picture: HTMLElement, item: Id): void {
    const rec = this.registries().items.get(item);
    if (!rec) throw new Error(`ui: unknown item ${item}`);
    const canvas = picture.querySelector('canvas')!;
    this.paint(canvas, rec.icon, (g, img) => g.drawImage(img, 0, 0, canvas.width, canvas.height));
  }

  /**
   * Draws cells of a sheet (by name, or by index) left to right on a canvas (one DS px = `scale` CSS px,
   * whole device pixels), recoloured with `ink`. Returns null when the pack has no such sheet. `over`: a canvas this made
   * for cells of the same size, to draw them on.
   */
  cells(path: string, names: (string | number)[], scale: number, ink?: Palette, over?: HTMLCanvasElement): HTMLCanvasElement | null {
    const sheet = this.sheet(path);
    if (!sheet || (names.some((n) => typeof n === 'string') && !sheet.names)) return null;
    const cells = names.map((n) => {
      const i = typeof n === 'number' ? n : sheet.names!.indexOf(n);
      if (i < 0 || !sheet.cells[i]) throw new Error(`ui: sheet ${path} has no cell ${n}`);
      return sheet.cells[i]!;
    });
    const width = cells.reduce((w, c) => w + c.w, 0);
    const height = Math.max(...cells.map((c) => c.h));
    const k = wholePixels(scale);
    const canvas = over ?? this.canvas(width, height, k);
    this.paint(canvas, sheet.atlas, (g, img) => {
      let x = 0;
      for (const c of cells) {
        g.drawImage(img, c.x, c.y, c.w, c.h, x * k, 0, c.w * k, c.h * k);
        x += c.w;
      }
      if (ink) recolour(canvas, inksOf(ink)[0]!, inksOf(ink)[1]!);
    }, !!ink);
    return canvas;
  }

  /**
   * A sheet's cell recomposed at another size (`width` × `height` DS px) from pieces of it, each stretched to its
   * place: a DS screen or bar made longer in its plain parts. Null without the sheet.
   */
  pieces(path: string, width: number, height: number, parts: Piece[], scale: number, cell = 0): HTMLCanvasElement | null {
    if (!this.sheet(path)) return null;
    const canvas = this.blank(width, height, scale);
    this.drawPieces(canvas, path, parts, scale, cell);
    return canvas;
  }

  /** Draws `pieces` on a canvas it made, in place of what is there (`wipe` leaves it empty). */
  drawPieces(canvas: HTMLCanvasElement, path: string, parts: Piece[], scale: number, cell = 0): void {
    const sheet = this.sheet(path)!;
    this.paint(canvas, sheet.atlas, (g, img) => drawParts(g, img, sheet.cells[cell]!, parts, wholePixels(scale)));
  }

  /**
   * A one-cell sheet (a BG image: wallpapers, the naming screen) as an element background, sized by CSS in
   * dots (`--w`, `--h` are set to its DS size). Null when the pack has no such sheet.
   */
  picture(el: HTMLElement, path: string): HTMLElement | null {
    const sheet = this.sheet(path);
    if (!sheet) return null;
    const cell = sheet.cells[0]!;
    el.style.setProperty('--w', String(cell.w));
    el.style.setProperty('--h', String(cell.h));
    el.classList.add('rom-picture');
    return this.background(el, sheet.atlas);
  }

  /**
   * The most common opaque colours of the top and bottom opaque rows of a screen's pictures as they are seen
   * (CSS colours): the backdrop above and below a DS screen shown full screen on a phone, so the screen runs on
   * to the phone's edges. `spec` lists the pictures back to front, separated by spaces, each `path[#cell][@y]`:
   * a sheet, its cell by name (default the first) and its DS y on the screen (default 0); e.g. the naming
   * screen's keys over its background, `naming/bg naming/keys_0@80`. The first one sets the size. `left`, `right`:
   * each row's colour in the edge column (null where it is not opaque).
   */
  edgeColors(spec: string): Promise<EdgeColors> {
    const have = this.edges.get(spec);
    if (have) return have;
    const layers = spec.split(' ').map((layer) => {
      const [, path, name, y] = /^([^#@]+)(?:#([^@]+))?(?:@(\d+))?$/.exec(layer) ?? [];
      const sheet = path ? this.sheet(path) : undefined;
      if (!sheet) throw new Error(`ui: no sheet for the backdrop ${layer}`);
      const cell = sheet.cells[name === undefined ? 0 : (sheet.names?.indexOf(name) ?? -1)];
      if (!cell) throw new Error(`ui: backdrop ${layer}: no such cell`);
      return { atlas: sheet.atlas, cell, y: Number(y ?? 0) };
    });
    const { w, h } = layers[0]!.cell;
    return loadOnce(this.edges, spec, async () => {
      const images = await Promise.all(layers.map((l) => this.image(l.atlas)));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      layers.forEach(({ cell: c, y }, i) => g.drawImage(images[i]!, c.x, c.y, c.w, c.h, 0, y, c.w, c.h));
      const px = steady(g.getImageData(0, 0, w, h)).data;
      const row = (y: number): string | null => {
        const counts = new Map<number, number>();
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (px[i + 3]! < 255) continue;
          const rgb = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!;
          counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
        }
        return counts.size ? `#${[...counts].sort((a, b) => b[1] - a[1])[0]![0].toString(16).padStart(6, '0')}` : null;
      };
      // The outermost rows with opaque pixels (a panel picture may leave its edge rows clear).
      const first = (ys: number[]) => {
        for (const y of ys) {
          const c = row(y);
          if (c) return c;
        }
        throw new Error(`ui: ${spec} has no opaque pixel`);
      };
      const ys = Array.from({ length: h }, (_, i) => i);
      // Each row's colour at the screen's left and right edges (a striped backdrop runs on sideways in its own stripes).
      const at = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return px[i + 3]! === 255 ? `#${((px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!).toString(16).padStart(6, '0')}` : null;
      };
      return { top: first(ys), bottom: first([...ys].reverse()), left: ys.map((y) => at(0, y)), right: ys.map((y) => at(w - 1, y)) };
    });
  }

  /** Where a front picture is: its atlas and its row's y there (80×80, the two frames side by side); null without one. */
  front(species: Id, form: number, shiny: boolean, female: boolean, egg: boolean): { atlas: AssetRef; y: number } | null {
    // BoxPokemon_BuildSpriteTemplate hides the hatchling; only Manaphy has distinct egg art.
    if (egg) {
      form = species.endsWith(':SPECIES_MANAPHY') ? 1 : 0;
      species = `${nsOf(species)}:SPECIES_EGG` as Id;
    }
    const sprites = this.registries().pokemonSprites.get(species);
    const f = sprites?.forms[form] ?? sprites?.forms[0];
    if (!f) return null;
    return { atlas: shiny ? f.shinyAtlas : f.atlas, y: ((female && f.frontFemale) || f.front).y };
  }

  /**
   * A Pokémon's front picture (pokemonSprites: frame 0 of the front face, 80×80 DS px, the female face
   * where it differs, the shiny atlas), or null when the pack has none.
   */
  pokemonFront(species: Id, form: number, shiny: boolean, female: boolean, scale: number, egg: boolean): HTMLCanvasElement | null {
    const front = this.front(species, form, shiny, female, egg);
    if (!front) return null;
    const dpr = devicePixelRatio || 1;
    const k = Math.max(1, Math.round(scale * dpr));
    const canvas = document.createElement('canvas');
    canvas.width = 80 * k;
    canvas.height = 80 * k;
    canvas.style.width = `${(80 * k) / dpr}px`;
    canvas.style.height = `${(80 * k) / dpr}px`;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'mon-front';
    void this.image(front.atlas).then((img) => {
      const g = canvas.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, front.y, 80, 80, 0, 0, 80 * k, 80 * k);
    });
    return canvas;
  }

  /** A type's (or move category's) icon from `battle/type_icons` (32×16), null without the sheet. */
  typeIcon(type: Id | 'physical' | 'special' | 'status', scale: number): HTMLCanvasElement | null {
    const name = type.includes(':') ? type.slice(type.indexOf(':') + 1).replace(/^TYPE_/, '').toLowerCase() : type;
    const sheet = this.sheet('battle/type_icons');
    if (!sheet?.names?.includes(name)) return null;
    return this.cells('battle/type_icons', [name], scale);
  }

  /** CSS border-image from a nine-slice window frame sheet (`windows/standard_field`, `windows/message_box_NN`); false when absent. */
  frame(el: HTMLElement, path: string): boolean {
    const sheet = this.sheet(path);
    if (!sheet?.nineSlice) return false;
    const [l, t, r, b] = sheet.nineSlice;
    el.classList.add('rom-frame');
    el.style.setProperty('--slice', `${t} ${r} ${b} ${l}`);
    el.style.setProperty('--slice-w', `calc(var(--dot) * ${t}) calc(var(--dot) * ${r}) calc(var(--dot) * ${b}) calc(var(--dot) * ${l})`);
    void this.url(sheet.atlas).then((src) => el.style.setProperty('--frame-src', `url("${src}")`));
    return true;
  }
}
