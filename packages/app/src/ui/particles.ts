/** Particles of the DS's own systems (`AnimParticle`) on a menu scene's canvas: the egg hatching, the party's form change. */
import type { AnimParticle, PartyView } from '@opensinnoh/contracts';
import { ParticleTextures } from '../battle/anim/draw.ts';
import type { DrawContext } from './apps.ts';
import type { Art } from './art.ts';

const textures = new WeakMap<Art, ParticleTextures>();

/** Draws `particles` at 1:1 with DS (0, 0) at `origin` of `g`; one whose picture is still loading is left out. */
export function drawParticles(d: DrawContext, g: CanvasRenderingContext2D, particles: AnimParticle[], origin = { x: 0, y: 0 }): void {
  let t = textures.get(d.art);
  if (!t) {
    const images = new Map<string, HTMLImageElement | null>();
    t = new ParticleTextures((id) => {
      const sheet = d.registries.ui2d.get(id);
      if (!sheet) throw new Error(`ui: unknown particle sheet ${id}`);
      if (!images.has(sheet.atlas)) {
        images.set(sheet.atlas, null);
        void d.art.image(sheet.atlas).then((img) => images.set(sheet.atlas, img));
      }
      const img = images.get(sheet.atlas);
      return img ? { sheet, img } : null;
    });
    textures.set(d.art, t);
  }
  t.draw(g, particles, origin, 1);
}

/** Half the side of the burst's canvas, in DS px: past it lies nothing (the sheets' particles stay nearer). */
const REACH = 96;

/** A form change's burst on a canvas whose middle is the icon's, `scale` CSS px a DS px; it takes no touches. */
export function burstCanvas(d: DrawContext, burst: NonNullable<PartyView['burst']>, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = REACH * 2;
  canvas.className = 'party-burst';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.width = canvas.style.height = `${canvas.width * scale}px`;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  drawParticles(d, g, burst.particles, { x: REACH - burst.x, y: REACH - burst.y });
  return canvas;
}
