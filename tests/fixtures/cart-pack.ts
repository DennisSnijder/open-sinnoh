/** The fixture pack dressed as Platinum, for the cartridge save tests: its zones numbered 1 to 7 and the few records a cartridge save needs, with a mod (`guest`) beside it. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newGameRecord, type GameState } from '@opensinnoh/contracts';
import { readPackFolder, type Id } from '@opensinnoh/core';
import { loadGamePacks, newGameState } from '../../packages/game/src/index.ts';
import { savedPacks } from '../../packages/game/src/packs.ts';
import { checkSave } from '../../packages/game/src/save.ts';

export const id = (name: string) => `platinum:${name}` as Id;
export const guest = (name: string) => `guest:${name}` as Id;

const root = join(import.meta.dirname, '../../packs/fixture');
const text = (p: string) => readFileSync(join(root, p), 'utf8').replaceAll('fixture', 'platinum');
const DATA = JSON.parse(text('data.json')) as Record<string, Record<string, unknown>[]>;
const platinum = readPackFolder((p) => {
  if (p !== 'data.json') {
    try {
      return text(p);
    } catch {
      return undefined;
    }
  }
  const data = structuredClone(DATA);
  data.zones!.forEach((z, i) => (z.sourceIndex = i + 1));
  // A road of the roaming Pokémon (ROAMING_ROUTES 12).
  data.zones!.push({ ...structuredClone(data.zones!.find((z) => z.id === id('ROOM'))!), id: id('MAP_HEADER_ROUTE_210_NORTH'), sourceIndex: 342 });
  for (const kind of ['weathers', 'cameras']) data[kind]!.forEach((r, i) => (r.sourceIndex = i));
  for (const [name, sourceIndex] of [['FLAG_COMMUNICATION_CLUB_ACCESSIBLE', 2500], ['FLAG_HAS_PARTNER', 2501], ['FLAG_STORY', 100], ['FLAG_LAST', 2911]] as const) data.flags!.push({ id: id(name), sourceIndex, initial: false, scope: 'saved' });
  ['FACTORY', 'HALL', 'CASTLE', 'ARCADE', 'TOWER'].forEach((f, i) => data.vars!.push({ id: id(`VAR_BATTLE_${f}_LOBBY_LOAD_ACTION`), sourceIndex: 0x4100 + i, initial: 0, scope: 'saved' }));
  data.vars!.push({ id: id('VAR_STORY'), sourceIndex: 0x4080, initial: 0, scope: 'saved' }, { id: id('VAR_LAST'), sourceIndex: 0x411f, initial: 0, scope: 'saved' });
  Object.assign(data.newGame![0]!, { language: 2, flyDestinations: [{ zone: id('TOWN'), x: 10, z: 14 }], mail: [{ item: id('ITEM_LEAF_LETTER'), ink: ['#000', '#888'], writeInk: ['#000', '#888'] }] });
  // The species' names by number, the Egg's at 494.
  const named = new Map(data.species!.map((s) => [s.sourceIndex as number, s.name as string]));
  const messages = Array.from({ length: 496 }, (_, n) => id(`SpeciesName_${n}`));
  data.texts!.push(...messages.map((m, n) => ({ id: m, text: (n === 494 ? 'Egg' : named.get(n)) ?? `No. ${n}` })));
  data.textBanks!.push({ id: id('TEXT_BANK_SPECIES_NAME'), messages });
  return JSON.stringify(data);
}, 'packs/fixture');

const beside = (kind: string, of: string, name: string) => ({ ...DATA[kind]!.find((r) => r.id === id(of))!, id: guest(name), sourceIndex: undefined });
const mod = readPackFolder(
  (p) =>
    p === 'pack.json'
      ? JSON.stringify({ id: 'guest', name: 'Guest', version: '1.0.0', engine: '^1.0.0', base: 'platinum', dependencies: { platinum: '^0.1.0' }, loadAfter: ['platinum'] })
      : p === 'data.json'
        ? JSON.stringify({ flags: [{ id: guest('FLAG_VISITED'), initial: false, scope: 'saved' }], items: [beside('items', 'ITEM_TONIC', 'ITEM_CIDER'), beside('items', 'ITEM_BONUS_ORB', 'ITEM_PEARL')], species: [beside('species', 'SPECIES_MOSSLET', 'SPECIES_PEBBLE')], moves: [beside('moves', 'MOVE_BOP', 'MOVE_HUG')] })
        : undefined,
  'guest',
);
export const { registries, loaded, labels } = loadGamePacks([platinum, mod]);
export const base = (): GameState => newGameState(newGameRecord(registries), registries, savedPacks(loaded.order), 5);
/** What the app does with a state it made: our own save rules hold. */
export const check = (state: GameState): void => void checkSave({ format: 'lantern-nds-save', version: 1, savedAt: 'now', state: JSON.parse(JSON.stringify(state)) as GameState }, registries, loaded.order, labels);
