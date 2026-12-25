/**
 * What happens as Pokémon come in (decomp subscript_hazards_check, BattleSystem_TriggerEffectOnSwitch): each meets the
 * hazards as it comes, Toxic Spikes, Spikes, then Stealth Rock. Once all are in, their abilities show kind by kind,
 * the fastest first within a kind, then what they hold works. The sim deals with one Pokémon wholly before the next.
 */
import type { Battle, Pokemon } from '@pkmn/sim';

const hazard = (onEntryHazardPriority: number) => ({ inherit: true, condition: { inherit: true, onEntryHazardPriority } });
export const hazards = { toxicspikes: hazard(3), spikes: hazard(2), stealthrock: hazard(1) };

/** The order of the kinds (decomp SWITCH_IN_CHECK_STATE_*); abilities the DS shows nothing for come last. */
const KINDS = [['trace'], ['drizzle', 'sandstream', 'drought', 'snowwarning'], ['intimidate'], ['download'], ['anticipation'], ['forewarn'], ['frisk'], ['slowstart'], ['moldbreaker'], ['pressure'], ['forecast', 'flowergift']];
const kind = (p: Pokemon) => {
  const i = KINDS.findIndex((k) => k.includes(p.ability));
  return i < 0 ? KINDS.length : i;
};

/** The Pokémon in, with the others still to come in before their abilities show. */
const waiting = new WeakMap<Battle, Pokemon[]>();

function showAbilities(battle: Battle, mons: Pokemon[]): void {
  const start = (p: Pokemon) => p.hp > 0 && !p.fainted && battle.singleEvent('Start', p.getAbility(), p.abilityState, p);
  // Trace copies first; the ability it copied waits for its own kind.
  for (const p of mons.filter((m) => m.ability === 'trace')) {
    const { singleEvent } = battle;
    battle.singleEvent = ((event: string, effect: { id: string }, ...rest: unknown[]) =>
      event === 'Start' && effect.id !== 'trace' ? undefined : (singleEvent as (...a: unknown[]) => unknown).call(battle, event, effect, ...rest)) as typeof singleEvent;
    start(p);
    battle.singleEvent = singleEvent;
  }
  for (const p of mons.filter((m) => m.ability !== 'trace').sort((a, b) => kind(a) - kind(b))) start(p);
  for (const p of mons) if (p.hp > 0 && !p.fainted) battle.singleEvent('Start', p.getItem(), p.itemState, p);
}

/** The sim's `runSwitch`: the queue has every Pokémon that comes in at once in a row, the fastest first. */
export function runSwitch(this: { battle: Battle }, pokemon: Pokemon): boolean {
  const { battle } = this;
  battle.runEvent('EntryHazard', pokemon);
  battle.runEvent('SwitchIn', pokemon);
  if (pokemon.hp) {
    pokemon.isStarted = true;
    for (const foe of pokemon.foes()) foe.removeVolatile('substitutebroken');
    pokemon.draggedIn = null;
  }
  const mons = [...(waiting.get(battle) ?? []), pokemon];
  if ((battle.queue.peek() as { choice: string } | null)?.choice === 'runSwitch') waiting.set(battle, mons);
  else {
    waiting.delete(battle);
    showAbilities(battle, mons);
  }
  return pokemon.hp > 0;
}
