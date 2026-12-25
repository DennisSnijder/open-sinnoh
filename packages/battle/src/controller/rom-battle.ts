/** Test-only: battles of a few chosen Pokémon on the real ROM's records (OPENSINNOH_NDS_ROM), and what they say and play. */
import type { Battle as SimBattle } from '@pkmn/sim';
import { createTrainerPokemon, type Id, type PackData, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Battle, type BattleChoice, type BattleDeps, type BattleSetup, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { BattleText } from '../messages.ts';
import { idle } from './idle.ts';

export const P = (s: string) => `platinum:${s}` as Id;
/** A name of the ROM's (`TACKLE`), or a mod's whole id (`mod:MOVE_GLINT`). */
const named = (prefix: string, name: string) => (name.includes(':') ? (name as Id) : P(`${prefix}_${name}`));

/** A Pokémon: its species, moves (Splash) and level (50), and what else matters. */
export type RomMon = { species: string; moves?: string[]; level?: number; item?: string; ability?: string; hp?: number; status?: Pokemon['status']; otId?: number };

let loaded: { reg: Registries; text: BattleText } | null = null;
export function romRecords(): { reg: Registries; text: BattleText } {
  if (loaded) return loaded;
  const reg = loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries;
  return (loaded = { reg, text: new BattleText(reg) });
}

/** The registries of the ROM with mods, each given as what it has beside a manifest. */
export function romWith(...mods: (Partial<PackData> & { id: string })[]): Registries {
  const packs = mods.map(({ id, ...data }): PackData => ({ manifest: { id, name: id, version: '1.0.0', engine: '^1.0.0', base: 'platinum', dependencies: { platinum: '*' }, loadAfter: [] }, registries: {}, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original', ...data }));
  return loadGamePacks([(romSlice() as { pack: PackData }).pack, ...packs]).registries;
}

export function romMon(m: RomMon, reg = romRecords().reg): Pokemon {
  const p = createTrainerPokemon(dexOf(reg), { species: named('SPECIES', m.species), level: m.level ?? 50, ivs: 31, pid: 1, otId: m.otId ?? 1, moves: (m.moves ?? ['SPLASH']).map((x) => named('MOVE', x)) }, 'Lucas', P('ITEM_POKE_BALL'));
  if (m.item) p.heldItem = named('ITEM', m.item);
  if (m.ability) p.ability = named('ABILITY', m.ability);
  if (m.hp) p.hp = m.hp;
  if (m.status) p.status = m.status;
  return p;
}

/** The controller's `party` is the player's, as the battle has it now. */
export type RomBattle = Battle & { readonly sim: SimBattle; readonly party: Pokemon[] };

/** The player's `own` against a trainer's `foe`, or wild ones. */
export function romBattle(own: RomMon[], foe: RomMon[], o: { wild?: boolean; double?: boolean; setup?: Partial<BattleSetup>; deps?: Partial<BattleDeps>; trainer?: Partial<Trainer>; reg?: Registries } = {}): RomBattle {
  const reg = o.reg ?? romRecords().reg;
  const base = [...reg.trainers.values()].find((t) => t.party.length && !t.items.length)!;
  const id = P('TRAINER_TEST');
  const foes = foe.map((m) => ({ ...base.party[0]!, species: named('SPECIES', m.species), form: 0, level: m.level ?? 50, moves: (m.moves ?? ['SPLASH']).map((x) => named('MOVE', x)), item: m.item ? named('ITEM', m.item) : undefined }));
  const trainers = o.wild ? reg.trainers : new Map(reg.trainers).set(id, { ...base, id, double: !!o.double, party: foes, ...o.trainer } as Trainer);
  return createBattle(
    {
      kind: o.wild ? 'wild' : 'trainer',
      trainers: o.wild ? [] : [id],
      wild: o.wild ? foe.map((m) => ({ species: named('SPECIES', m.species), level: m.level ?? 50, moves: (m.moves ?? ['SPLASH']).map((x) => named('MOVE', x)), ...(m.item ? { heldItem: named('ITEM', m.item) } : {}) })) : [],
      background: null,
      terrain: null,
      time: 'day',
      ...(o.double ? { topology: 'double' as const } : {}),
      ...o.setup,
    },
    { registries: o.wild ? reg : { ...reg, trainers }, party: own.map((m) => romMon(m, reg)), bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 5, textSpeed: 1, log: new CountingStubLog(() => {}), ...o.deps },
  ) as RomBattle;
}

/** Answers the prompt with `choice` (none: runs to the first one) and steps to the next prompt or the end: the messages told, in order. */
export function tell(b: Battle, choice?: BattleChoice, each?: () => void): string[] {
  const said: string[] = [];
  if (choice) b.choose(choice);
  for (let t = 0; t < 60_000; t++) {
    b.step(idle(b));
    each?.();
    const m = b.view().message;
    if (m?.done && said.at(-1) !== m.text) said.push(m.text);
    if (b.prompting() || b.done()) return said;
  }
  throw new Error('the battle never came to a prompt');
}
