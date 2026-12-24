/**
 * A Pokémon's front picture as a menu scene sets it moving: its two frames and the script that moves the whole of it (the
 * battle's `PokemonAnimPlayer`), and its cry, `cryDelay` ticks in (decomp PokemonSprite_InitAnim, PokemonSprite_LoadAnim
 * and Sound_PlayDelayedPokemonCry). Made where the DS starts them, ticked once a tick from then on.
 */
import { PokemonAnimPlayer } from '@opensinnoh/battle/pokemon-anim';
import type { AppHost, PokemonEntranceView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { MenuContext } from './context.ts';

/** A script that ends at once: the picture's frames alone move. */
const NO_SCRIPT = [[0]];

export class FrontAnim {
  /** Null for a species without pictures. */
  private readonly player: PokemonAnimPlayer | null;
  private cryIn: number | null;

  /** `flip`: the picture is drawn mirrored. `framesOnly`: the scene runs no script. `silent`: it plays no cry, or its own. */
  constructor(
    private readonly ctx: Pick<MenuContext, 'registries' | 'log'> & { host: Pick<AppHost, 'sound'> },
    private readonly mon: { species: Id; form: number },
    o: { flip?: boolean; framesOnly?: boolean; silent?: boolean } = {},
  ) {
    const front = ctx.registries.pokemonSprites.get(mon.species)?.front;
    let scripts: readonly (readonly number[])[] | undefined;
    if (!o.framesOnly) {
      scripts = [...ctx.registries.battleAnimData.values()][0]?.pokemonAnims;
      if (!scripts) ctx.log.stub('menus:pokemon-anims', 'the packs have no battle animation data: Pokémon only change between their two pictures');
    }
    this.player = front ? new PokemonAnimPlayer(scripts ? front : { ...front, animation: 0, startDelay: 0 }, scripts ?? NO_SCRIPT, o.flip) : null;
    this.cryIn = o.silent ? null : (front?.cryDelay ?? 0);
  }

  tick(): void {
    this.player?.tick();
    if (this.cryIn === null || --this.cryIn > 0) return;
    this.cryIn = null;
    this.ctx.host.sound?.playCry(this.mon.species, this.mon.form);
  }

  /** The picture has come to rest (the cry may still sound). */
  get done(): boolean {
    return this.player?.done ?? true;
  }

  /** The cry waits for its delay, or sounds. */
  get crying(): boolean {
    return this.cryIn !== null || (this.ctx.host.sound?.cryPlaying() ?? false);
  }

  get view(): PokemonEntranceView | undefined {
    return this.player && !this.player.done ? this.player.view : undefined;
  }
}
