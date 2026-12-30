/**
 * The moving parts of the Pokédex's size and forms pages: the weight check's scale (decomp ov21_021E737C.c; the motion
 * itself is menus' dex-scale.ts) and the forms' sliding boxes (formmain.c). Each is a canvas in DS pixels, drawn from
 * the game's tick, so the page's view stays the same while they move and its buttons stay where they are. With the
 * system's reduced motion they show the end at once.
 */
import { reducedMotion } from '@opensinnoh/render/motion';
import type { AssetRef, DexScaleFrame, PokedexEntryView, Ui2dSheet } from '@opensinnoh/contracts';
import type { DrawContext } from './apps.ts';
import { at } from './board.ts';
import { el } from './core.ts';
import { hgssPlayerIcon } from '../player-picture.ts';

type Rect = readonly [number, number, number, number];
type Size = NonNullable<PokedexEntryView['size']>;
type Forms = NonNullable<PokedexEntryView['forms']>;

/** A canvas over `view` of the DS screen; once its pictures are `ready`, `draw(g, t)` runs for every tick `t` since `since`, until it returns false (the end). */
function stage(d: DrawContext, view: Rect, className: string, since: number, ready: Promise<unknown>, draw: (g: CanvasRenderingContext2D, t: number) => boolean): HTMLElement {
  const canvas = document.createElement('canvas');
  canvas.width = view[2];
  canvas.height = view[3];
  canvas.className = 'dex-stage-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.translate(-view[0], -view[1]);
  const still = !d.sound || reducedMotion().matches;
  let shown = -1;
  const step = () => {
    const t = still ? Infinity : Math.max(0, d.sound!().tick - since);
    if (t === shown) return true;
    shown = t;
    g.clearRect(...view);
    canvas.dataset.tick = String(t);
    return draw(g, t);
  };
  let attached = false;
  const loop = () => {
    if (canvas.isConnected) attached = true;
    else if (attached) return;
    if (step()) requestAnimationFrame(loop);
  };
  void ready.then(loop);
  return at(el('div', `dex-stage ${className}`, canvas), ...view);
}

/** The images of `refs` by reference, once `ready`. */
function pictures(d: DrawContext, refs: (AssetRef | undefined)[]): { get(ref: AssetRef): CanvasImageSource; ready: Promise<unknown> } {
  const got = new Map<AssetRef, HTMLImageElement>();
  return { get: (ref) => got.get(ref)!, ready: Promise.all(refs.filter((r) => r !== undefined).map(async (r) => got.set(r, await d.art.image(r)))) };
}

const cellOf = (s: Ui2dSheet, anim: number) => s.cells[s.animations![anim]!.frames[0]!.cell]!;
const put = (g: CanvasRenderingContext2D, img: CanvasImageSource, c: Ui2dSheet['cells'][number], x: number, y: number) => g.drawImage(img, c.x, c.y, c.w, c.h, x - c.ox, y - c.oy, c.w, c.h);

/** The size page under the banner, down to the names. */
const SCALE_VIEW: Rect = [0, 16, 256, 132];
/** size_check_icons: the tray, the pivot, the trainers. */
const SCALE_ANIMS = { tray: 0, pivot: 1, male: 3, female: 4 } as const;

/** The scale without the ROM's art (the fixture, the demo): the beam, its trays and a block for each. */
function plainScale(g: CanvasRenderingContext2D, f: DexScaleFrame): void {
  g.fillStyle = '#2f4a3a';
  for (const side of [f.pokemon, f.trainer]) {
    g.fillRect(side.tray[0] - 20, side.tray[1] + 16, 40, 4);
    g.fillRect(side.x - 8, side.y, 16, 16);
  }
  g.beginPath();
  g.moveTo(f.pokemon.tray[0], f.pokemon.tray[1] + 32);
  g.lineTo(f.trainer.tray[0], f.trainer.tray[1] + 32);
  g.stroke();
  g.fillRect(126, 96, 4, 20);
}

/** The scale with the trainer on its right and the Pokémon, its party icon, on its left. */
export function scaleStage(d: DrawContext, v: PokedexEntryView, size: Size): HTMLElement {
  const weigh = size.weigh!;
  const icons = d.art.sheet('pokedex/size_check_icons');
  const beam = d.art.sheet('pokedex/weight_scale');
  const sprites = d.registries.pokemonSprites.get(v.species);
  const icon = (sprites?.forms[v.form] ?? sprites?.forms[0])?.icon;
  const own = size.trainer.hgssLook && hgssPlayerIcon(d.registries, size.trainer.gender, 'body');
  const art = pictures(d, [icons?.atlas, beam?.atlas, icon, own ? own.atlas : undefined]);
  return stage(d, SCALE_VIEW, 'dex-scale', weigh.since, art.ready, (g, t) => {
    const f = weigh.frames[Math.min(t, weigh.frames.length - 1)]!;
    const more = t < weigh.frames.length - 1;
    if (!icons || !beam || !icon) return plainScale(g, f), more;
    const img = art.get(icons.atlas);
    // The things stand on the trays, the beam is over them and the pivot in front of it.
    put(g, img, cellOf(icons, SCALE_ANIMS.tray), f.trainer.tray[0], f.trainer.tray[1] + 24);
    put(g, img, cellOf(icons, SCALE_ANIMS.tray), f.pokemon.tray[0], f.pokemon.tray[1] + 24);
    if (own) put(g, art.get(own.atlas), own.cell, f.trainer.x, f.trainer.y);
    else put(g, img, cellOf(icons, SCALE_ANIMS[size.trainer.gender]), f.trainer.x, f.trainer.y);
    g.drawImage(art.get(icon), 0, 0, 32, 32, f.pokemon.x - 16, f.pokemon.y - 16, 32, 32);
    const b = beam.cells[0]!;
    g.save();
    g.translate(128, 96);
    g.rotate(f.angle);
    g.drawImage(art.get(beam.atlas), b.x, b.y, b.w, b.h, -b.w / 2, -b.h / 2, b.w, b.h);
    g.restore();
    put(g, img, cellOf(icons, SCALE_ANIMS.pivot), 128, 106);
    return more;
  });
}

/** The forms page: the two boxes' picture centres, the distance a slide covers, its ticks, and the arrow's place and the tick it comes back. */
const FORMS = { front: 76, back: 180, y: 88, box: 8, slide: 256, ticks: 16, arrow: [248, 96], arrowAt: 24, label: [64, 136, 128] } as const;
const FORMS_VIEW: Rect = [0, 16, 256, 148];

/** A form's front and back pictures in their boxes with its name; the next one slides in as the one before leaves. */
export function formsStage(d: DrawContext, v: PokedexEntryView, forms: Forms): HTMLElement {
  const box = d.art.sheet('pokedex/form_box');
  const sprites = d.registries.pokemonSprites.get(v.species);
  const slide = forms.slide;
  const look = (i: number) => {
    const o = forms.list[i]!;
    const f = sprites && (sprites.forms[o.form] ?? sprites.forms[0]!);
    return f ? { label: o.label, atlas: f.atlas, front: (o.female && f.frontFemale) || f.front, back: (o.female && f.backFemale) || f.back } : null;
  };
  const now = look(forms.cursor);
  const before = slide && look(slide.from);
  const art = pictures(d, [box?.atlas, now?.atlas, before?.atlas]);
  return stage(d, FORMS_VIEW, 'dex-form-boxes', slide?.since ?? 0, art.ready, (g, t) => {
    const boxes = (form: NonNullable<typeof now>, dx: number) => {
      if (box) {
        put(g, art.get(box.atlas), cellOf(box, 0), FORMS.front + dx, FORMS.y + FORMS.box);
        put(g, art.get(box.atlas), cellOf(box, 2), FORMS.back + dx, FORMS.y + FORMS.box);
      }
      for (const [face, x] of [[form.front, FORMS.front], [form.back, FORMS.back]] as const) g.drawImage(art.get(form.atlas), 0, face.y, 80, 80, x - 40 + dx, FORMS.y - 40, 80, 80);
      d.paint?.(g, form.label, 'ink', FORMS.label[0] + FORMS.label[2] - (d.measure?.(form.label) ?? 0) + dx, FORMS.label[1]);
    };
    const part = slide ? Math.min(1, t / FORMS.ticks) : 1;
    if (now) boxes(now, Math.round(-FORMS.slide * (slide?.dir ?? 1) * (1 - part)));
    if (before && part < 1) boxes(before, Math.round(FORMS.slide * slide.dir * part));
    if (forms.list.length < 2 || !box) return part < 1;
    const arrow = box.animations![1]!.frames;
    const beat = t === Infinity ? 0 : Math.floor(t / arrow[0]!.ticks) % arrow.length;
    if (!slide || t >= FORMS.arrowAt) put(g, art.get(box.atlas), box.cells[arrow[beat]!.cell]!, FORMS.arrow[0] + (arrow[beat]!.dx ?? 0), FORMS.arrow[1]);
    return t !== Infinity;
  });
}
