/**
 * What loads but does not do in the game what its author would expect, as warnings of `opensinnoh check`: what a battle
 * cannot do with the mod's records, a Pokémon without a picture or a cry, a move without an animation, a trainer's lines nobody ever says, a set of map
 * textures with holes, a map that changes its ground with the clock, an `engine` that lets in an OpenSinnoh without what
 * the mod uses.
 */
import { baseRecord, satisfies, type Id, type PackData, type RegistryRecord } from '@opensinnoh/core';
import { animSupport, battleGaps, moveAnimation } from '@opensinnoh/battle';
import type { Flag, Matrix, Registries, RegistryName, Weather } from '@opensinnoh/contracts';
import type { Diagnostic } from '@opensinnoh/game';
import { readAsset, type Workspace } from './workspace.ts';

/** The kinds of a trainer's `messages` (the importer's names for the decomp's TRMSG_*); a double trainer's have a number per member. */
const SINGLE_LINES = ['preBattle', 'defeat', 'postBattle', 'rematch', 'firstDamage', 'activeBattlerHalfHp', 'lastBattler', 'lastBattlerHalfHp', 'notMorningUnused', 'notNightUnused'];
const DOUBLE_LINES = ['preDoubleBattle', 'doubleBattleDefeat', 'postDoubleBattle', 'doubleBattleNotEnoughPokemon', 'doubleBattleRematch'].flatMap((k) => [`${k}1`, `${k}2`]);
const LINES = new Set([...SINGLE_LINES, ...DOUBLE_LINES]);

/** The records a mod added or changed. */
const touched = <T extends { id: Id }>(records: ReadonlyMap<Id, T>): T[] => [...records.values()].filter((r) => baseRecord(records, r.id) !== r);

/** The first thing in the mod that mod API 1.2.0 added, where its `engine` lets in an older one: that would fail in the middle of the game, not refuse the mod. */
export function engineHint(mod: PackData): Diagnostic[] {
  if (!satisfies('1.1.0', mod.manifest.engine)) return [];
  const { flags = [], weathers = [], matrices = [] } = mod.registries as { flags?: Flag[]; weathers?: Weather[]; matrices?: Matrix[] };
  const script = Object.entries(mod.scripts.labels).flatMap(([label, commands]) => {
    const c = commands.find((c) => c.args.some((a) => a.kind === 'weather' || a.kind === 'sequence' || a.kind === 'mart'));
    return c ? [[`label ${label}`, c.op]] : [];
  });
  const [found] = [
    ...flags.filter((f) => f.daily).map((f) => [`flags ${f.id}`, 'a daily flag']),
    ...weathers.filter((w) => w.schedule).map((w) => [`weathers ${w.id}`, 'a weather by the clock']),
    ...matrices.filter((m) => m.variants?.some((v) => v.when.some((w) => !('var' in w)))).map((m) => [`matrices ${m.id}`, 'a map by the clock']),
    ...script,
  ];
  return found ? [{ severity: 'warning', location: found[0]!, message: `${found[1]} needs mod API 1.2.0, and pack.json lets in older versions (engine ${mod.manifest.engine}): write "engine": "^1.2.0"` }] : [];
}

export function modHints(ws: Workspace, reg: Registries): Diagnostic[] {
  const out: Diagnostic[] = battleGaps(reg).map((g) => ({ severity: 'warning', location: `${g.registry} ${g.id}`, message: g.message }));
  const hint = (registry: RegistryName, id: Id, field: string, message: string) => out.push({ severity: 'warning', location: `${registry} ${id}${field && ` ${field}`}`, message });

  for (const { id } of touched(reg.species)) {
    if (!reg.pokemonSprites.has(id)) hint('species', id, '', 'it has no picture: a pokemonSprites record with the same id gives it one');
    if (reg.cries.size && !reg.cries.has(id)) hint('species', id, '', 'it is silent: a cries record with the same id gives it a cry');
  }

  // The fixture has no animations: every move there is the generic hit.
  if (reg.battleAnimations.size) {
    for (const { id } of touched(reg.moves)) {
      const animation = moveAnimation(reg, id);
      if (!animation) hint('moves', id, 'animation', "it plays the generic hit: name the move of the game whose animation it should play (\"animation\": \"platinum:MOVE_SURF\")");
      else {
        const missing = animSupport(animation, reg);
        if (missing.length) hint('battleAnimations', animation.id, '', `the generic hit plays for ${id}: the animation needs ${missing.join(', ')}`);
      }
    }
  }

  for (const t of touched(reg.trainers)) {
    const lines = Object.keys(t.messages);
    for (const key of lines) if (!LINES.has(key)) hint('trainers', t.id, `messages.${key}`, `there is no such line: a trainer has ${SINGLE_LINES.slice(0, 8).join(', ')}, and a double battle's ${DOUBLE_LINES.join(', ')}`);
    if (!t.double) continue;
    const missing = ['doubleBattleDefeat1', 'doubleBattleDefeat2'].filter((k) => !lines.includes(k));
    if (missing.length) hint('trainers', t.id, 'messages', `a double battle ends with doubleBattleDefeat1 and doubleBattleDefeat2, one line each${lines.includes('defeat') ? ', and never says defeat' : ''}: ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} missing`);
  }

  // The land of a map names its textures in the area's set: what a new set lacks is drawn white.
  const names = (set: string) => JSON.parse(readAsset(ws, `${set}/index.json` as Id)) as string[];
  for (const area of touched(reg.areas) as unknown as RegistryRecord[]) {
    const was = baseRecord(reg.areas, area.id) as unknown as RegistryRecord | undefined;
    for (const field of ['mapTextures', 'propTextures']) {
      const [before, now] = [was?.[field], area[field]];
      if (typeof before !== 'string' || typeof now !== 'string' || before === now) continue;
      const has = new Set(names(now));
      const lost = names(before).filter((n) => !has.has(n));
      if (lost.length) hint('areas', area.id, field, `${now} lacks ${lost.length} of the ${names(before).length} textures of ${before}: what names them is drawn white (${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ', …' : ''})`);
    }
  }

  // A map picks its variant when it opens: by a var a script changes at the door, but the clock goes on under the player.
  for (const m of touched(reg.matrices)) {
    const ground = (id: Id) => {
      const x = reg.matrices.get(id)!;
      return JSON.stringify([x.width, x.height, x.altitudes ?? null, x.chunks.map((c) => c && reg.chunks.get(c)!.tiles)]);
    };
    for (const [i, v] of (m.variants ?? []).entries()) {
      if (v.when.some((w) => !('var' in w)) && ground(v.matrix) !== ground(m.id)) hint('matrices', m.id, `variants[${i}]`, `the clock picks ${v.matrix}, whose ground differs: the time can pass while the player stands there, so keep the tiles the same and change only what is drawn`);
    }
  }
  return out;
}
