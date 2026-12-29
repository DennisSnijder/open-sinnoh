/**
 * Draws the way down to the Underground and back up (`World.undergroundTransition`, world underground-transition.ts) on
 * the overlay canvas over the field: the 256×192 DS frame centred on the view at the field's own scale, as Fly's
 * cut-in is (its centre on the player, as there), the hole (`ui2d/underground/transition_hole`) under the player
 * (`transition_<gender>`; Ethan or Lyra in the HeartGold look, player-picture.ts), each at its animation's frame.
 */
import type { AssetSource, Registries, Ui2dSheet, UndergroundTransitionView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { hgssPlayerPicture } from './player-picture.ts';

const W = 256;
const H = 192;

/** The cell `frame` frames into animation `anim` (looping ones wrap from their loop start; forward ones hold their last). */
export function transitionCell(sheet: Pick<Ui2dSheet, 'animations'>, anim: number, frame: number): number {
  const a = sheet.animations?.[anim];
  if (!a?.frames.length) throw new Error(`underground transition: the sheet has no animation ${anim}`);
  const total = a.frames.reduce((n, f) => n + f.ticks, 0);
  const start = a.frames.slice(0, a.loopStart).reduce((n, f) => n + f.ticks, 0);
  let t = Math.floor(frame);
  if (t >= total) t = a.mode === 'forward' ? total - 1 : start + ((t - start) % (total - start));
  for (const f of a.frames) {
    if (t < f.ticks) return f.cell;
    t -= f.ticks;
  }
  return a.frames.at(-1)!.cell;
}

export function createUndergroundTransitionDrawer(assets: AssetSource, registries: () => Registries) {
  const images = new Map<Id, ImageBitmap | null>();
  const sheet = (path: string): Ui2dSheet | undefined => registries().ui2d.get(`platinum:ui2d/${path}` as Id);
  const image = (atlas: Id): ImageBitmap | null => {
    if (!images.has(atlas)) {
      images.set(atlas, null);
      void assets
        .get(atlas)
        .then((blob) => createImageBitmap(blob))
        .then((img) => images.set(atlas, img));
    }
    return images.get(atlas) ?? null;
  };

  return (g: CanvasRenderingContext2D, view: UndergroundTransitionView | null, k: number, player: { x: number; y: number }) => {
    if (!view || (!view.player && !view.hole)) return;
    const cw = g.canvas.width;
    const ch = g.canvas.height;
    g.save();
    g.imageSmoothingEnabled = false;
    const ox = Math.round((cw - W * k) / 2 + player.x);
    const oy = Math.round((ch - H * k) / 2 + player.y);
    const put = (path: string, s: { anim: number; frame: number; x: number; y: number }) => {
      const sh = sheet(path);
      if (!sh) throw new Error(`underground transition: no sheet ui2d/${path}`);
      const cell = transitionCell(sh, s.anim, s.frame);
      const c = sh.cells[cell]!;
      const own = s === view.player && view.hgssLook ? hgssPlayerPicture(registries(), view.gender, 'underground', cell) : null;
      const img = image(own?.atlas ?? sh.atlas);
      if (!img || !c.w) return;
      g.drawImage(img, own?.x ?? c.x, own ? 0 : c.y, c.w, c.h, ox + (Math.trunc(s.x) - c.ox) * k, oy + (Math.trunc(s.y) - c.oy) * k, c.w * k, c.h * k);
    };
    // The hole's priority is under the player's (UndergroundMapTransition_GetSprite: 1 and 0).
    if (view.hole) put('underground/transition_hole', view.hole);
    if (view.player) put(`underground/transition_${view.gender}`, view.player);
    g.restore();
  };
}
