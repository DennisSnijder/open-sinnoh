/**
 * Draws Fly's cut-in and landing (`FieldView.fly`, world fly.ts) on the overlay canvas over the field: the 256×192 DS
 * frame centred on the view at the field's own scale (CSS px per DS px times the pixel ratio), so the sprites stand
 * where the DS draws them over the player. The window band hides the field under the cut-in pattern, its rows those of
 * the DS frame, spanning the view once it reaches both DS edges (it widens from the right edge as on the DS); the
 * pattern and the wind repeat every 256 DS px across it. The Pokémon's front picture (it comes from and leaves past the
 * view's edges, `monX`), the player and the bird (which does so above and below, `flyShift`) are scaled and turned about
 * their centres; in the HeartGold look the player is Ethan or Lyra (player-picture.ts). Those two stand where the player
 * does: at a map's edge a tall or wide view's camera stops short of them (render camera-hold.ts).
 */
import { baseNs, type AssetRef, type AssetSource, type FlySceneView, type Registries, type Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { hgssPlayerPicture } from './player-picture.ts';

const W = 256;
const H = 192;
const PICTURE = 80;
/** Where the cut-in's Pokémon waits (HMCutIn's 256 + 40), stops short of the middle, stands, and is gone (−40), DS px. */
const MON = { wait: W + PICTURE / 2, stop: 192, middle: W / 2, gone: -PICTURE / 2 };

/**
 * The cut-in Pokémon's x in a view `width` DS px wide: the DS has it wait and leave just past its screen's edges, which a wide
 * view shows, so its ways in and out reach the view's own edges in the same ticks. Between its two stops it moves as on the DS.
 */
export function monX(x: number, width: number): number {
  const beyond = Math.max(0, (width - W) / 2);
  if (x > MON.stop) return x + (beyond * (x - MON.stop)) / (MON.wait - MON.stop);
  if (x < MON.middle) return x - (beyond * (MON.middle - x)) / (MON.middle - MON.gone);
  return x;
}

/** The bird's way up and down, DS px: as on the DS from `above` to `below` (the cut-in's band); by `top` and `bottom` it is at the screen's edges. */
const BIRD = { top: -10, above: 56, below: 136, bottom: 208 };

/**
 * What to add to the bird's `y` in a view `height` DS px high: the DS hides it, and brings it back, just past its screen's
 * edges, which an upright phone shows, so above and below the band it goes on to the view's own edges in the same ticks.
 * `player`: how far under the view's middle the player stands.
 */
export function flyShift(y: number, height: number, player = 0): number {
  const beyond = (height - H) / 2;
  if (y < BIRD.above) return -Math.max(0, beyond + player) * Math.min(1, (BIRD.above - y) / (BIRD.above - BIRD.top));
  if (y > BIRD.below) return Math.max(0, beyond - player) * Math.min(1, (y - BIRD.below) / (BIRD.bottom - BIRD.below));
  return 0;
}

export function createFlyDrawer(assets: AssetSource, registries: () => Registries) {
  const images = new Map<AssetRef, ImageBitmap | null>();
  const image = (ref: AssetRef): ImageBitmap | null => {
    if (!images.has(ref)) {
      images.set(ref, null);
      void assets
        .get(ref)
        .then((blob) => createImageBitmap(blob))
        .then((img) => images.set(ref, img));
    }
    return images.get(ref)!;
  };
  const sheet = (path: string): Ui2dSheet | undefined => {
    const reg = registries();
    const ns = baseNs(reg);
    return reg.ui2d.get(`${ns}:ui2d/${path}` as Id);
  };

  return (g: CanvasRenderingContext2D, fly: FlySceneView | null, k: number, player: { x: number; y: number }) => {
    if (!fly) return;
    const cw = g.canvas.width;
    const ch = g.canvas.height;
    g.save();
    g.imageSmoothingEnabled = false;
    const ox = Math.round((cw - W * k) / 2);
    const oy = Math.round((ch - H * k) / 2);
    /** DS x positions repeating every 256 px across [left, right). */
    const across = (x: number, left: number, right: number) => {
      const out: number[] = [];
      const first = x + Math.floor((left - ox) / (W * k)) * W - W;
      for (let sx = first; ox + sx * k < right; sx += W) if (ox + (sx + W) * k > left) out.push(sx);
      return out;
    };

    const b = fly.band;
    if (b && b.y2 > b.y1) {
      // A band at the right edge widens across the view as its left edge sweeps from 255 to 0.
      const left = b.x1 <= 0 ? 0 : b.x2 >= 255 ? Math.round((cw * b.x1) / 255) : ox + b.x1 * k;
      const right = b.x2 >= 255 ? cw : ox + b.x2 * k;
      const band = { left, right, top: oy + Math.trunc(b.y1) * k, bottom: oy + Math.trunc(b.y2) * k };
      g.save();
      g.beginPath();
      g.rect(band.left, band.top, band.right - band.left, band.bottom - band.top);
      g.clip();
      g.fillStyle = '#000';
      g.fillRect(band.left, band.top, band.right - band.left, band.bottom - band.top);
      const pattern = b.pattern ? sheet('field_cutin/pattern') : undefined;
      const img = pattern ? image(pattern.atlas) : null;
      const c = pattern?.cells[0];
      if (img && c) for (const sx of across(0, band.left, band.right)) g.drawImage(img, c.x, c.y, c.w, c.h, ox + sx * k, oy, c.w * k, c.h * k);
      const wind = sheet('field_cutin/wind');
      const windImg = wind ? image(wind.atlas) : null;
      if (wind && windImg)
        for (const p of fly.wind) {
          const cell = wind.cells[wind.animations![p.anim]!.frames[0]!.cell]!;
          for (const sx of across(Math.trunc(p.x) % W, band.left, band.right))
            g.drawImage(windImg, cell.x, cell.y, cell.w, cell.h, ox + (sx - cell.ox) * k, oy + (Math.trunc(p.y) - cell.oy) * k, cell.w * k, cell.h * k);
        }
      g.restore();
    }

    /** A sprite at its position (x, y), its image's (originX, originY) there, scaled and turned about it. */
    const sprite = (img: CanvasImageSource, sx: number, sy: number, w: number, h: number, originX: number, originY: number, at: { x: number; y: number; scale: number; rotation: number }) => {
      g.save();
      g.translate(ox + Math.trunc(at.x) * k, oy + Math.trunc(at.y) * k);
      if (at.rotation) g.rotate((at.rotation * Math.PI) / 180);
      g.scale(at.scale * k, at.scale * k);
      g.drawImage(img, sx, sy, w, h, -originX, -originY, w, h);
      g.restore();
    };
    if (fly.mon) {
      const form = registries().pokemonSprites.get(fly.mon.species)?.forms[fly.mon.form] ?? registries().pokemonSprites.get(fly.mon.species)?.forms[0];
      const img = form ? image(fly.mon.shiny ? form.shinyAtlas : form.atlas) : null;
      if (form && img) {
        const face = (fly.mon.female && form.frontFemale) || form.front;
        sprite(img, 0, face.y, PICTURE, PICTURE, PICTURE / 2, PICTURE / 2, { x: monX(fly.mon.x, cw / k), y: fly.mon.y, scale: 1, rotation: 0 });
      }
    }
    const cell = (path: string, index: number, at: { x: number; y: number; scale: number; rotation: number }, own?: { atlas: AssetRef; x: number }) => {
      const s = sheet(path);
      const img = s ? image(own?.atlas ?? s.atlas) : null;
      const c = s?.cells[index];
      if (img && c) sprite(img, own?.x ?? c.x, own ? 0 : c.y, c.w, c.h, c.ox, c.oy, at);
    };
    const down = (y: number) => flyShift(y, ch / k, player.y / k);
    const bird = fly.bird && { ...fly.bird, y: fly.bird.y + down(fly.bird.y) };
    g.translate(Math.round(player.x), Math.round(player.y));
    if (fly.player) {
      const s = sheet(`field_cutin/player_${fly.gender}`);
      const frames = s?.animations?.[fly.player.anim]?.frames ?? [];
      let t = fly.player.tick;
      let index = frames[0]?.cell ?? 0;
      for (const f of frames) {
        index = f.cell;
        if (t < f.ticks) break;
        t -= f.ticks;
      }
      // The bird carries the player away from the middle, and leaves the player's sprite where it was hidden itself.
      const carried = fly.player.x !== W / 2;
      cell(`field_cutin/player_${fly.gender}`, index, carried ? { ...fly.player, y: fly.player.y + down((fly.bird ?? fly.player).y) } : fly.player, fly.hgssLook && hgssPlayerPicture(registries(), fly.gender, 'cutIn', index));
    }
    if (bird) cell('field_cutin/bird', 0, bird);

    g.restore();
  };
}
