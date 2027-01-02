/**
 * An expansion's level bands (docs/research/johto-expansion.md decision 5; `levelRules` records): Johto's trainers and
 * wild Pokémon at fixed levels by the Johto badges the player has, the same numbers for every player. Without a
 * `levelRules` record nothing changes (Platinum's battles never do).
 */
import { nsOf, type Id } from '@opensinnoh/core';
import type { EncounterSlot, EncounterTable, LevelRules, Trainer } from './records.ts';
import { journalTables } from './journal.ts';
import type { Registries } from './runtime.ts';
import type { GameState } from './state.ts';

/** The rules of a game's namespace, if a pack has them. */
export function levelRulesOf(registries: Pick<Registries, 'levelRules'>, ns: string): LevelRules | undefined {
  for (const r of registries.levelRules.values()) if (r.ns === ns) return r;
  return undefined;
}

/** The trainers' band for the badges the player has: `bands[n]` for n badges counted, the last for more. */
export function levelBand(rules: LevelRules, badges: readonly Id[]): number {
  const n = rules.badges.filter((b) => badges.includes(b)).length;
  return rules.bands[Math.min(n, rules.bands.length - 1)]!;
}

/**
 * A trainer as the rules field it: raised so its strongest Pokémon stands at the band, the others keeping their distance
 * below it; its own party at the band or above is kept. A swapped party (another trainer's: a species list written for
 * another moment of the story) comes to the band either way, up or down. A moved Pokémon keeps its species and held item;
 * set moves are kept, else its moves are the learnset's at the new level. A trainer in `above` (a Gym Leader) stands that
 * many levels above the band.
 */
export function levelledTrainer(registries: Pick<Registries, 'levelRules' | 'trainers'>, badges: readonly Id[], trainer: Trainer): Trainer {
  const rules = levelRulesOf(registries, nsOf(trainer.id));
  if (!rules) return trainer;
  const swap = rules.swaps?.[trainer.id];
  const party = swap ? need(registries.trainers.get(swap), `levelRules ${rules.id}: no trainer ${swap}`).party : trainer.party;
  const band = levelBand(rules, badges) + (rules.above?.[trainer.id] ?? 0);
  const top = Math.max(...party.map((m) => m.level));
  const by = swap ? band - top : Math.max(0, band - top);
  return { ...trainer, party: party.map((m) => ({ ...m, level: Math.max(1, Math.min(100, m.level + by)) })) };
}

/** The trainers a battle reads, with the rules applied: the registries' own map when no pack has level rules. */
export function levelledTrainers(registries: Pick<Registries, 'levelRules' | 'trainers'>, badges: readonly Id[]): Registries['trainers'] {
  if (!registries.levelRules.size) return registries.trainers;
  const out = new Map(registries.trainers);
  for (const t of registries.trainers.values()) if (levelRulesOf(registries, nsOf(t.id))) out.set(t.id, levelledTrainer(registries, badges, t));
  return out;
}

/** A scripted wild Pokémon's level (or a roamer's) as the rules of its game field it: never below the wild band. */
export function levelledWild(registries: Pick<Registries, 'levelRules'>, badges: readonly Id[], ns: string, level: number): number {
  const rules = levelRulesOf(registries, ns);
  return rules ? Math.max(level, levelBand(rules, badges) - rules.wildBelow) : level;
}

/**
 * A wild encounter table as the rules field it: each kind's slots keep their spread above the kind's lowest level, from
 * `band − wildBelow`; a slot already higher is kept.
 */
export function levelledTable(registries: Pick<Registries, 'levelRules'>, badges: readonly Id[], table: EncounterTable): EncounterTable {
  const rules = levelRulesOf(registries, nsOf(table.id));
  if (!rules) return table;
  const floor = levelBand(rules, badges) - rules.wildBelow;
  const raise = (slots: EncounterSlot[]): EncounterSlot[] => {
    if (!slots.length) return slots;
    const low = Math.min(...slots.map((s) => Math.min(s.minLevel, s.maxLevel)));
    const by = Math.max(0, floor - low);
    return slots.map((s) => ({ ...s, minLevel: Math.min(100, s.minLevel + by), maxLevel: Math.min(100, s.maxLevel + by) }));
  };
  const water = (w: EncounterTable['oldRod']) => ({ ...w, slots: raise(w.slots) });
  return {
    ...table,
    land: raise(table.land),
    surf: raise(table.surf),
    oldRod: water(table.oldRod),
    goodRod: water(table.goodRod),
    superRod: water(table.superRod),
    ...(table.rockSmash ? { rockSmash: water(table.rockSmash) } : {}),
  };
}

/**
 * 0.157.0. The level cap (`DeviceOptions.levelCap`, an OpenSinnoh addition): the level of the strongest Pokémon of the next
 * Gym Leader, by how many of the badges the player has and not by which, as some Gyms can wait; with all of them the
 * Champion's. Read from the trainers themselves, so a mod's own count. None once the player entered the Hall of Fame.
 */
export function levelCap(registries: Registries, state: Pick<GameState, 'badges' | 'hallOfFame'>): number | undefined {
  const tables = journalTables(registries);
  if (!tables || state.hallOfFame.total) return undefined;
  const best = (trainer: Id) => Math.max(...need(registries.trainers.get(trainer), `level cap: no trainer ${trainer}`).party.map((m) => m.level));
  const gyms = tables.gyms.map((g) => best(g.trainer)).sort((a, b) => a - b);
  return gyms[tables.gyms.filter((g) => state.badges.includes(g.badge)).length] ?? best(tables.champion[0]!);
}

function need<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(what);
  return v;
}
