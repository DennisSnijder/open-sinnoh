/**
 * The Pokédex entry of a new catch as it opens and closes (contracts `PokedexEntryView.registered`), over either drawing of
 * the page (dex.ts, modern-dex.ts). The screen fades to what is behind it, which is black by then: the battle's own scene.
 * The caught Pokémon's picture (the page marks it `data-caught`) leaves the page and slides to where
 * the battle shows it alone (`BattleView.caught`). Moved in place: the page is not made again as it fades.
 */
import type { PokedexEntryView, PokedexView } from '@opensinnoh/contracts';
import type { Rect } from '../layout.ts';

type Registered = PokedexEntryView & { registered: NonNullable<PokedexEntryView['registered']> };

export const isRegistered = (v: { app: string } | null): v is Registered => v?.app === 'pokedex' && (v as PokedexView).screen === 'entry' && !!(v as PokedexEntryView).registered;

/** The view without the fade and the slide, for the layer's "has it changed": `moveRegistered` shows those. */
export const registeredDrawn = (v: PokedexView): PokedexView => (isRegistered(v) ? { ...v, registered: { ...v.registered, black: 0, slide: 0 } } : v);

/** `to`: the picture's place in the battle's scene, in CSS px of the page. */
export function moveRegistered(host: HTMLElement, { registered: { black, slide } }: Registered, to: Rect): void {
  let lifted = host.querySelector<HTMLCanvasElement>(':scope > .dex-lifted');
  for (const e of host.children) if (e !== lifted) (e as HTMLElement).style.opacity = String(1 - black);
  const pic = host.querySelector<HTMLCanvasElement>('[data-caught] canvas');
  if (!slide || !pic) return;
  if (!lifted) {
    lifted = document.createElement('canvas');
    lifted.className = 'dex-lifted';
    lifted.width = pic.width;
    lifted.height = pic.height;
    lifted.getContext('2d')!.drawImage(pic, 0, 0);
    host.append(lifted);
    pic.style.visibility = 'hidden';
  }
  const from = pic.getBoundingClientRect();
  const page = host.getBoundingClientRect();
  const mid = (a: number, b: number) => a + (b - a) * slide;
  lifted.style.width = `${mid(from.width, to.width)}px`;
  lifted.style.height = `${mid(from.height, to.height)}px`;
  lifted.style.left = `${mid(from.x, to.x) - page.x}px`;
  lifted.style.top = `${mid(from.y, to.y) - page.y}px`;
}
