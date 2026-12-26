/** What a mod's record says that would only show in play is refused at load, naming the mod and the record (packs.ts `checkRecords`). */
import { describe, expect, it } from 'vitest';
import type { Id, PackData, RegistryRecord } from '@opensinnoh/core';
import { PLATINUM_BADGES } from '@opensinnoh/contracts';
import { BELL, CRACKER, itemMod, RINGS } from '../../../tests/fixtures/item-mod.ts';
import { checkReferences, loadGamePacks } from './packs.ts';
import { readPack } from '../test/packs.ts';

const load = (edit: (mod: PackData) => void) => {
  const mod = itemMod();
  edit(mod);
  return loadGamePacks([readPack('fixture'), mod]);
};
const item = (mod: PackData, id: string) => mod.registries.items!.find((i) => i.id === id)! as unknown as Record<string, unknown>;

describe("a mod's records at load", () => {
  it('an item runs a script there is, instead of a use of the game, and only then says that a use takes it', () => {
    expect(load(() => {}).registries.items.get(CRACKER as Id)).toMatchObject({ useLabel: 'small-tools:Cracker_Use', useConsumes: true });
    expect(() => load((m) => (item(m, BELL).useLabel = 'small-tools:Bell_Usse'))).toThrow('small-tools: items small-tools:ITEM_BELL: useLabel: there is no script small-tools:Bell_Usse');
    expect(() => load((m) => (item(m, BELL).fieldUse = 4))).toThrow("small-tools: items small-tools:ITEM_BELL: useLabel replaces the game's use of the item: fieldUse must be 0, not 4");
    expect(() => load((m) => delete item(m, CRACKER).useLabel)).toThrow('small-tools: items small-tools:ITEM_CRACKER: useConsumes needs a useLabel');
    expect(() => load((m) => (item(m, BELL).useConsumes = false))).toThrow(/items small-tools:ITEM_BELL: useConsumes: expected one of true/);
    // A patch to an item of the game is the mod's doing too.
    const patch = { registry: 'items', id: 'fixture:ITEM_TRAIL_BIKE' as Id, operations: [{ op: 'add' as const, path: '/useLabel', value: 'small-tools:Bell_Use' }] };
    expect(() => load((m) => m.patches.push(patch))).toThrow('small-tools: items fixture:ITEM_TRAIL_BIKE: useLabel replaces');
    // A script of an add-on that is not loaded is the reference check's (the player can still add it).
    const later = load((m) => (item(m, BELL).useLabel = 'hgss:Some_Script'));
    expect(checkReferences(later)).toContainEqual({ severity: 'error', location: `items ${BELL} useLabel`, message: 'unknown labels hgss:Some_Script' });
  });

  it('a moment has a script and a saved var there are, and at a step always a condition', () => {
    const moment = (record: Record<string, unknown>) => (m: PackData) => void (m.registries.moments = [{ id: 'small-tools:MOMENT', on: 'caught', label: 'small-tools:Bell_Use', ...record } as unknown as RegistryRecord]);
    const when = (variable: string) => ({ when: { var: variable, equals: 1 } });
    expect(load(moment({ on: 'step', ...when(RINGS) })).registries.moments.size).toBe(1);
    expect(() => load(moment({ on: 'battle-end' }))).not.toThrow();
    const refused = 'small-tools: moments small-tools:MOMENT: ';
    expect(() => load(moment({ label: 'small-tools:Nope' }))).toThrow(`${refused}label: there is no script small-tools:Nope`);
    // It comes by itself, so also a name of an add-on that is not loaded.
    expect(() => load(moment({ label: 'hgss:Some_Script' }))).toThrow(`${refused}label: there is no script hgss:Some_Script`);
    expect(() => load(moment(when('small-tools:VAR_NOPE')))).toThrow(`${refused}when: there is no var small-tools:VAR_NOPE`);
    expect(() => load(moment(when('fixture:VAR_RESULT')))).toThrow(`${refused}when: fixture:VAR_RESULT is a temp var`);
    expect(() => load(moment({ on: 'step' }))).toThrow(`${refused}a step moment needs a when`);
    expect(() => load(moment({ on: 'warp' }))).toThrow(/moments small-tools:MOMENT: on: expected one of/);
  });

  it("an arena's platforms are battleTerrains there are", () => {
    const picture = 'fixture:sprites/items/tonic.png';
    const arena = (terrain?: string) => (m: PackData) => void (m.registries.battleBackgrounds = [{ id: 'small-tools:BACKGROUND_STARS', ...(terrain ? { terrain } : {}), day: picture, twilight: picture, night: picture } as unknown as RegistryRecord]);
    expect(() => load(arena())).not.toThrow();
    expect(() => load(arena('small-tools:TERRAIN_STARS'))).toThrow('small-tools: battleBackgrounds small-tools:BACKGROUND_STARS: terrain: there are no battleTerrains small-tools:TERRAIN_STARS');
  });

  it('level rules count badges there are, and the refusal names them', () => {
    const rules = (...badges: string[]) => (m: PackData) => void (m.registries.levelRules = [{ id: 'small-tools:RULES', ns: 'fixture', badges, bands: [10, 20], wildBelow: 2 } as unknown as RegistryRecord]);
    expect(checkReferences(load(rules('platinum:BADGE_ID_COAL'))).filter((d) => d.location.startsWith('levelRules'))).toEqual([]);
    expect(() => load(rules('platinum:BADGE_ID_COAL', 'platinum:BADGE_COAL'))).toThrow(`small-tools: levelRules small-tools:RULES: badges: there is no badge platinum:BADGE_COAL; the badges are ${PLATINUM_BADGES.join(', ')}`);
    // Johto's, with no Johto in the game: the reference check's.
    expect(checkReferences(load(rules('hgss:BADGE_HIVE')))).toContainEqual({ severity: 'error', location: 'levelRules small-tools:RULES badges', message: 'unknown badge hgss:BADGE_HIVE' });
  });

  it("level rules are for a game that is loaded, one record each", () => {
    const rules = (...ns: string[]) => checkReferences(load((m) => void (m.registries.levelRules = ns.map((n, i) => ({ id: `small-tools:RULES_${i}`, ns: n, badges: [], bands: [10], wildBelow: 2 }) as unknown as RegistryRecord)))).filter((d) => d.location.startsWith('levelRules'));
    expect(rules('fixture', 'small-tools')).toEqual([]);
    expect(rules('platnum')).toEqual([{ severity: 'error', location: 'levelRules small-tools:RULES_0 ns', message: 'there are no trainers and no wild Pokémon with ids that start with platnum:' }]);
    expect(rules('fixture', 'fixture')).toEqual([{ severity: 'error', location: 'levelRules small-tools:RULES_1 ns', message: '"fixture" has the rules small-tools:RULES_0 already, and only those count' }]);
  });
});
