/**
 * A Pokémon's front picture as its animation moves it (contracts `PokemonEntranceView`), on a menu scene's canvas
 * (`drawFront`) and on the summary, whose canvas is redrawn in place so nothing around it is rebuilt.
 */
import type { PokemonEntranceView, SummaryView } from '@opensinnoh/contracts';
import { applyEntrance, fadeImage } from '../battle/anim/draw.ts';
import type { Art } from './art.ts';

const SIZE = 80;
/** White as a BGR555 colour. */
export const WHITE = 0x7fff;
/** The frame with its tint, before it is moved. */
let scratch: HTMLCanvasElement | null = null;

export interface FrontLook {
  entrance?: PokemonEntranceView | undefined;
  mirrored?: boolean;
  /** Blended toward `color` (BGR555) by `amount` / 16, over the entrance's own. */
  fade?: { color: number; amount: number } | null;
}

/** Draws the face at `y` of the atlas `img` with its centre at (x, y) of `g`, `k` of its pixels to a DS px. */
export function drawFront(g: CanvasRenderingContext2D, img: CanvasImageSource, y: number, at: { x: number; y: number; k: number }, look: FrontLook): void {
  const e = look.entrance;
  if (!scratch) {
    scratch = document.createElement('canvas');
    scratch.width = scratch.height = SIZE;
  }
  const p = scratch.getContext('2d')!;
  p.clearRect(0, 0, SIZE, SIZE);
  p.drawImage(img, (e?.frame ?? 0) * SIZE, y, SIZE, SIZE, 0, 0, SIZE, SIZE);
  fadeImage(p, SIZE, SIZE, e?.fade ?? null);
  fadeImage(p, SIZE, SIZE, look.fade ?? null);
  const x = at.x + (e?.dx ?? 0) * at.k;
  const top = at.y + (e?.dy ?? 0) * at.k;
  const size = Math.round(SIZE * at.k);
  g.save();
  g.imageSmoothingEnabled = false;
  if (e) applyEntrance(g, e, { x, y: top, k: at.k });
  g.translate(x, top);
  if (look.mirrored) g.scale(-1, 1);
  g.drawImage(scratch, 0, 0, SIZE, SIZE, Math.round(-size / 2), Math.round(-size / 2), size, size);
  g.restore();
}

/** The DS px the summary's canvas reaches past the picture on each side: no species' animation goes further. */
const REACH = 32;
/** The summary's canvas on the page; `img` null while it loads. */
let shown: { canvas: HTMLCanvasElement; img: HTMLImageElement | null; y: number; k: number; mirrored: boolean; entrance: PokemonEntranceView | undefined } | null = null;

function paint(p: NonNullable<typeof shown>): void {
  if (!p.img) return;
  const { width } = p.canvas;
  const g = p.canvas.getContext('2d')!;
  g.clearRect(0, 0, width, width);
  drawFront(g, p.img, p.y, { x: width / 2, y: width / 2, k: p.k }, p);
}

/** The summary's picture at `scale`, drawn over what is beside it while it moves; null for a species without pictures. */
export function summaryPicture(art: Art, m: SummaryView['mon'], scale: number): HTMLCanvasElement | null {
  const front = art.front(m.species, m.form, m.shiny, m.gender === 'female', m.egg);
  if (!front) return null;
  const dpr = devicePixelRatio || 1;
  const k = Math.max(1, Math.round(scale * dpr));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (SIZE + 2 * REACH) * k;
  canvas.style.width = canvas.style.height = `${canvas.width / dpr}px`;
  canvas.style.margin = `${(-REACH * k) / dpr}px`;
  canvas.style.pointerEvents = 'none';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'mon-front';
  const picture: NonNullable<typeof shown> = { canvas, img: null, y: front.y, k, mirrored: m.mirrored, entrance: m.entrance };
  shown = picture;
  void art.image(front.atlas).then((img) => {
    picture.img = img;
    paint(picture);
  });
  return canvas;
}

/** Moves the picture on the page to where its animation has it now. */
export function moveSummaryPicture({ mon }: SummaryView): void {
  if (!shown || (!mon.entrance && !shown.entrance)) return;
  shown.entrance = mon.entrance;
  paint(shown);
}
