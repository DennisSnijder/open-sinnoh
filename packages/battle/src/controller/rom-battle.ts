/** Test-only: battles of a few chosen Pokémon on the real ROM's records (OPENSINNOH_NDS_ROM), and what they say and play. */
import type { Battle as SimBattle } from '@pkmn/sim';
import { createTrainerPokemon, type Id, type PackData, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Battle, type BattleChoice, type BattleDeps, type BattleSetup, type InputFrame, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { BattleText } from '../messages.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
export const P = (s: string) => `platinum:${s}` as Id;

/** A Pokémon: its species, moves (Splash) and level (50), and what else matters. */
export type RomMon = { species: string; moves?: string[]; level?: number; item?: string; ability?: string; hp?: number; status?: Pokemon['status']; otId?: number };

let loaded: { reg: Registries; text: BattleText } | null = null;
export function romRecords(): { reg: Registries; text: BattleText } {
  if (loaded) return loaded;
  const reg = loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries;
  return (loaded = { reg, text: new BattleText(reg) });
}

export function romMon(m: RomMon): Pokemon {
  const { reg } = romRecords();
  const p = createTrainerPokemon(dexOf(reg), { species: P(`SPECIES_${m.species}`), level: m.level ?? 50, ivs: 31, pid: 1, otId: m.otId ?? 1, moves: (m.moves ?? ['SPLASH']).map((x) => P(`MOVE_${x}`)) }, 'Lucas', P('ITEM_POKE_BALL'));
  if (m.item) p.heldItem = P(`ITEM_${m.item}`);
  if (m.ability) p.ability = P(`ABILITY_${m.ability}`);
  if (m.hp) p.hp = m.hp;
  if (m.status) p.status = m.status;
  return p;
}

/** The controller's `party` is the player's, as the battle has it now. */
export type RomBattle = Battle & { readonly sim: SimBattle; readonly party: Pokemon[] };

/** The player's `own` against a trainer's `foe`, or wild ones. */
export function romBattle(own: RomMon[], foe: RomMon[], o: { wild?: boolean; double?: boolean; setup?: Partial<BattleSetup>; deps?: Partial<BattleDeps>; trainer?: Partial<Trainer> } = {}): RomBattle {
  const { reg } = romRecords();
  const base = [...reg.trainers.values()].find((t) => t.party.length && !t.items.length)!;
  const id = P('TRAINER_TEST');
  const foes = foe.map((m) => ({ ...base.party[0]!, species: P(`SPECIES_${m.species}`), form: 0, level: m.level ?? 50, moves: (m.moves ?? ['SPLASH']).map((x) => P(`MOVE_${x}`)), item: m.item ? P(`ITEM_${m.item}`) : undefined }));
  const trainers = new Map(reg.trainers).set(id, { ...base, id, double: !!o.double, party: foes, ...o.trainer } as Trainer);
  return createBattle(
    {
      kind: o.wild ? 'wild' : 'trainer',
      trainers: o.wild ? [] : [id],
      wild: o.wild ? foe.map((m) => ({ species: P(`SPECIES_${m.species}`), level: m.level ?? 50, moves: (m.moves ?? ['SPLASH']).map((x) => P(`MOVE_${x}`)), ...(m.item ? { heldItem: P(`ITEM_${m.item}`) } : {}) })) : [],
      background: null,
      terrain: null,
      time: 'day',
      ...(o.double ? { topology: 'double' as const } : {}),
      ...o.setup,
    },
    { registries: { ...reg, trainers } as Registries, party: own.map(romMon), bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 5, textSpeed: 1, log: new CountingStubLog(() => {}), ...o.deps },
  ) as RomBattle;
}

/** Answers the prompt with `choice` (none: runs to the first one) and steps to the next prompt or the end: the messages told, in order. */
export function tell(b: Battle, choice?: BattleChoice, each?: () => void): string[] {
  const said: string[] = [];
  if (choice) b.choose(choice);
  for (let t = 0; t < 60_000; t++) {
    b.step(IDLE);
    each?.();
    const m = b.view().message;
    if (m?.done && said.at(-1) !== m.text) said.push(m.text);
    if (b.prompting() || b.done()) return said;
  }
  throw new Error('the battle never came to a prompt');
}
