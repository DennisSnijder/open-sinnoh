/**
 * Obedience (decomp BattleControllerPlayer_CheckObedience): the player's Pokémon with another original trainer obeys up
 * to a level the badges set. Above it, a command may be ignored for another move, a nap, a blow at itself or nothing.
 * Checked after sleep, paralysis and the like, before the PP is spent.
 */
import type { Battle as SimBattle } from '@pkmn/sim';
import { PASS_MOVE } from '../sim/dex.ts';
import type { SimMon } from './host.ts';

/** The log line that tells it: `|-opensinnohdisobey|<Pokémon>|<battle string>`. */
export const DISOBEY = '-opensinnohdisobey';

/** The highest level that always obeys. */
export const obeyLevel = (badges: number) => (badges >= 8 ? 100 : badges >= 6 ? 70 : badges >= 4 ? 50 : badges >= 2 ? 30 : 10);

/** decomp subscript_disobey_do_nothing's four lines. */
const IDLE = ['PokemonIsLoafingAround', 'PokemonWontObey', 'PokemonTurnedAway', 'PokemonPretendedNotToNotice'] as const;
export const DISOBEY_STRINGS = ['PokemonIgnoredOrders', 'PokemonIgnoredOrdersWhileAsleep', 'PokemonBeganToNap', ...IDLE] as const;

/** The sim rules that check it. `traded`: the player's own Pokémon with another trainer's; numbers are drawn only for one above `max`. */
export function obedienceRules(o: { max: number; traded: (mon: SimMon) => boolean; rand16: () => number }): object {
  /** The Pokémon that uses another move than it was told to: that move picks its own target. */
  let retarget: SimMon | null = null;
  const roll = () => o.rand16() & 0xff;
  return {
    onBeforeMovePriority: -100,
    onBeforeMove(this: SimBattle, mon: SimMon, _target: unknown, move: { id: string }) {
      if (move.id === PASS_MOVE || mon.level <= o.max || !o.traded(mon) || mon.getLockedMove()) return;
      const tell = (text: (typeof DISOBEY_STRINGS)[number]) => this.add(DISOBEY, mon, text);
      const idle = () => tell(IDLE[o.rand16() % 4]!);
      const obeys = () => (roll() * (mon.level + o.max)) >> 8 < o.max;
      if (obeys()) return;
      mon.removeVolatile('rage');
      if (mon.status === 'slp' && (move.id === 'snore' || move.id === 'sleeptalk')) {
        tell('PokemonIgnoredOrdersWhileAsleep');
        return false;
      }
      if (obeys()) {
        const others = mon.moveSlots.map((m) => m.id !== move.id && m.pp > 0 && !m.disabled);
        if (!others.includes(true)) {
          idle();
          return false;
        }
        let slot: number;
        do slot = o.rand16() & 3;
        while (!others[slot]);
        tell('PokemonIgnoredOrders');
        // The sim goes on with this very object: it becomes the other move.
        const other = this.dex.getActiveMove(mon.moveSlots[slot]!.id);
        for (const key of Object.keys(move)) delete (move as Record<string, unknown>)[key];
        Object.assign(move, other);
        retarget = mon;
        return;
      }
      const over = mon.level - o.max;
      const rand = roll();
      if (rand < over && !mon.status && !mon.hasAbility(['insomnia', 'vitalspirit']) && !this.getAllActive().some((p) => p.volatiles['uproar'])) {
        tell('PokemonBeganToNap');
        mon.setStatus('slp', mon, null, true);
        return false;
      }
      if (rand < 2 * over) {
        tell('PokemonWontObey');
        this.damage(this.actions.getDamage(mon, mon, 40) as number, mon, mon, { id: 'confused', effectType: 'Move', type: '???' } as never);
        return false;
      }
      idle();
      return false;
    },
    onModifyTargetPriority: 100,
    onModifyTarget(this: SimBattle, relay: { target: SimMon | null }, source: SimMon, _target: unknown, move: never) {
      if (retarget !== source) return;
      retarget = null;
      relay.target = this.getRandomTarget(source, move);
    },
  };
}
