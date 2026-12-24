/**
 * Pokémon as they come in (decomp Task_SetEncounter, Task_ShowEncounter, Task_ShowPokemon): from full size on, or from a
 * wild one's slide in, each plays its species' own entrance (anim/pokemon-anim.ts) while the colour it came in lifts.
 * They run beside the battle's script, which waits for them (`playing`).
 */
import type { BattleDeps, BattlerView } from '@opensinnoh/contracts';
import { PokemonAnimPlayer } from '../anim/pokemon-anim.ts';
import type { Side } from './host.ts';

const rgb = (r: number, g: number, b: number) => r | (g << 5) | (b << 10);
/** The colour a Pokémon has as it leaves or enters its ball, by the ball's number (decomp sFadeColors). */
const BALL_COLORS = [
  rgb(0, 0, 0),
  rgb(23, 20, 28),
  rgb(31, 31, 15),
  rgb(16, 23, 30),
  rgb(31, 22, 30),
  rgb(23, 30, 20),
  rgb(21, 31, 25),
  rgb(12, 25, 30),
  rgb(30, 27, 10),
  rgb(31, 24, 16),
  rgb(29, 30, 30),
  rgb(31, 17, 10),
  rgb(31, 9, 10),
  rgb(14, 14, 17),
  rgb(31, 24, 28),
  rgb(17, 26, 31),
  rgb(30, 8, 5),
];
const POKE_BALL = 4;
/** A ball's colour; a ball of another game's (HeartGold's Apricorn balls) has a Poké Ball's, as its burst does. */
export const ballColor = (ball: number): number => BALL_COLORS[ball] ?? BALL_COLORS[POKE_BALL]!;

type Tint = NonNullable<BattlerView['tint']>;
/** A wild Pokémon slides in half black. */
export const WILD_SHADE: Tint = { color: 0, amount: 8 };

interface Entrance {
  /** Null where the packs have no animation scripts. */
  player: PokemonAnimPlayer | null;
  tint: Tint;
  /** Ticks for each of the tint's steps, and those gone by. */
  every: number;
  tick: number;
}

export class Entrances {
  private readonly running = new Map<Side, Entrance>();

  constructor(private readonly host: { readonly deps: BattleDeps }) {}

  /** `side`'s Pokémon stands in its place under `tint`, which lifts by one every `every` ticks. */
  start(side: Side, tint: Tint, every = 1): void {
    const reg = this.host.deps.registries;
    const scripts = [...reg.battleAnimData.values()][0]?.pokemonAnims;
    const pictures = reg.pokemonSprites.get(side.mon.species);
    const player = scripts && pictures ? new PokemonAnimPlayer(side.id & 1 ? pictures.front : pictures.back, scripts) : null;
    this.running.set(side, { player, tint, every, tick: 0 });
  }

  playing(sides: Side[]): boolean {
    return sides.some((s) => this.running.has(s));
  }

  tick(): void {
    for (const [side, e] of this.running) {
      const { view } = side;
      const amount = e.tint.amount - Math.floor(e.tick++ / e.every);
      if (amount > 0) view.tint = { ...e.tint, amount };
      else delete view.tint;
      e.player?.tick();
      if (e.player && !e.player.done) view.entrance = e.player.view;
      else {
        delete view.entrance;
        if (amount <= 0) this.running.delete(side);
      }
    }
  }
}
