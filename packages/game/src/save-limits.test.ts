/** A save with every list as long as it may be: what a player of many hours has. A limit off by one would refuse their save. */
import { describe, expect, it } from 'vitest';
import { ACCESSORIES, CONTEST_TYPES, DRESS_UP_PHOTOS, HALL_OF_FAME_ENTRIES, ITEM_WHEEL_SIZE, JOURNAL_LOCATION_EVENTS, JOURNAL_PAGES, MAIL, MAP_HISTORY_LENGTH, MODS_OFF, POFFIN_CASE_SIZE, POKETCH_HISTORY_MAX, SEALS, setupPokemon, TV, WONDER_CARD_SLOTS, type DressUpPhoto, type GameState, type MapFeatures } from '@opensinnoh/contracts';
import { createUnderground, PARTY_SIZE, specialEncounters, UNDERGROUND_LIMITS as L, type Id, type Mail, type Pokemon } from '@opensinnoh/core';
import { frontierState, mysteryGiftOf, newArcadeState, newCastleState, newFactoryState, newHallState } from '@opensinnoh/services';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';
import { createGame } from './game.ts';
import { GAME_STATE_SCHEMA } from './save-schema.ts';
import { validate, type Schema } from './schema.ts';
import { CountingStubLog } from './stub-log.ts';

const list = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i));

function fullGame() {
  const game = createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
  const s = game.state;
  const ids = (registry: 'species' | 'moves' | 'items') => [...game.registries[registry].keys()];
  const [species, letter, text] = ['fixture:SPECIES_EMBERKIT' as Id, 'fixture:ITEM_LEAF_LETTER' as Id, [...game.registries.texts.keys()][0]!];
  const moves = ids('moves').slice(0, 4);
  const mail = (): Mail => ({ item: letter, writer: { name: 'Ada', id: 7, gender: 'female' }, icons: list(MAIL.icons, () => ({ species, form: 0 })), sentences: [0, 1, 2].map(() => ({ template: text, words: list(MAIL.words, () => text) })) as Mail['sentences'] });
  const mon = (): Pokemon => ({ ...setupPokemon(s, game.registries, 0, species, 50), moves, pp: list(4, () => 1), ppUps: list(4, () => 3), ribbons: list(80, (i) => i), heldItem: letter, mail: mail() });
  const seals = list(SEALS.perCapsule, (i) => ({ seal: i + 1, x: 190, y: 70 }));

  s.party = list(PARTY_SIZE, (i) => ({ ...mon(), capsule: { id: i + 1, seals } }));
  for (const box of s.boxes) box.slots = box.slots.map(mon);
  s.daycare.mons = s.daycare.mons.map(() => ({ mon: mon(), steps: 1 }));
  s.mailbox = list(MAIL.mailbox, mail);
  s.registeredWheel = ids('items').slice(0, ITEM_WHEEL_SIZE);
  s.poketch.history = list(POKETCH_HISTORY_MAX, () => ({ species, form: 0 }));
  s.hallOfFame = { total: HALL_OF_FAME_ENTRIES, entries: list(HALL_OF_FAME_ENTRIES, () => ({ date: '2009-01-01', party: list(PARTY_SIZE, () => ({ species, form: 0, level: 50, pid: 1, otId: 2, nickname: 'Nick', otName: 'Ada', moves })) })) };
  s.leagues = { hgss: { first: '2009-01-01', ...structuredClone(s.hallOfFame) } };
  s.poffins = list(POFFIN_CASE_SIZE, () => ({ type: 1, flavors: [1, 2, 3, 4, 5], smoothness: 9 }));
  s.fashionCase = { accessories: list(ACCESSORIES.count, (i) => (i < ACCESSORIES.nonUnique ? ACCESSORIES.maxNonUnique : ACCESSORIES.maxUnique)), backdrops: list(ACCESSORIES.backdrops, (i) => i) };
  s.sealCase = { counts: list(SEALS.count, () => SEALS.max), capsules: list(SEALS.capsules, () => seals) };
  const dressUp = (n: number) => ({ accessories: list(n, (i) => ({ accessory: i, x: 1, y: 1, priority: 0 })), monPriority: 0, backdrop: 0 });
  s.contestPhotos = list(CONTEST_TYPES.length, () => ({ mon: { species, form: 0, pid: 1, otId: 2, nickname: 'Nick' }, trainerName: 'Ada', rank: 3, dressUp: dressUp(20) }));
  s.dressUpPhotos = list(DRESS_UP_PHOTOS.count, (): DressUpPhoto => ({ mon: { species, form: 0, pid: 1, otId: 2, nickname: 'Nick', x: 1, y: 1 }, trainerName: 'Ada', trainerGender: 'female', dressUp: dressUp(DRESS_UP_PHOTOS.accessories), title: 1 }));
  s.journal = list(JOURNAL_PAGES, () => ({ date: { year: 9, month: 1, day: 1, weekday: 4 }, zone: s.player.zone, events: list(JOURNAL_LOCATION_EVENTS, () => ({ type: 1, value: 0, trainer: 0 })), mon: null, trainer: null }));
  s.tv.played = list(TV.played, (i) => i + 1);
  s.tv.interviews = list(TV.slots, () => ({ data: { kind: 'in-your-face', question: 1, word: 1 }, plays: TV.plays }));
  s.tv.sightings = list(TV.slots, () => ({ data: { kind: 'name-change', species, nickname: 'Nick' }, plays: TV.plays }));
  s.tv.records = list(TV.slots, () => ({ data: { kind: 'bp', total: 30 }, plays: TV.plays }));
  s.mapHistory = { cells: list(MAP_HISTORY_LENGTH, () => ({ x: 1, z: 1 })), current: { x: 1, z: 1 } };
  s.pokegear = { cards: 3, contacts: list(75, (i) => i) };
  s.apricorns = { box: list(7, () => 99), picked: [1], kurt: null };
  s.roamers.johto = { slots: [null, null], routes: [0, 1] };
  s.modsOff = list(MODS_OFF.mods, (i) => ({ id: `mod-${i}`, version: '1.0.0', date: '2009-01-01', flags: {}, vars: {}, apps: [`mod-${i}:APP` as Id] }));
  s.badges = ['fixture:BADGE_ID_COAL' as Id];
  s.bag[Object.keys(s.bag)[0]!] = [{ item: ids('items')[0]!, count: 999 }];
  s.berryPatches = [{ berry: null, stage: 'none', stageMinutes: 0, moistureMinutes: 0, replants: 0, yield: 0, moisture: 0, yieldRating: 0, mulch: null, growing: false }];
  s.pokedex = { obtained: true, national: true, seen: [species], caught: [species], forms: { [species]: [{ form: 0, gender: 'male' }] } };
  s.poketch.apps = ['fixture:POKETCH_APPID_DIGITALWATCH' as Id];
  s.poketch.current = s.poketch.apps[0]!;
  specialEncounters(s);
  const gift = mysteryGiftOf(s);
  gift.received = ['darkrai', 'shaymin', 'arceus', 'rotom', 'regigigas'];
  gift.cards = list(WONDER_CARD_SLOTS, () => ({ gift: 'darkrai', received: '2009-01-01' }));
  gift.deliveries = gift.deliveries.map(() => ({ gift: 'darkrai', card: 0 }));
  Object.assign(frontierState(s), { factory: newFactoryState(), hall: newHallState(), castle: newCastleState(), arcade: newArcadeState() });
  s.frontier!.towerSave.partnerParty = { otId: 1, sets: [1], pids: [1], reserved: false };

  const u = createUnderground(s, 1);
  const tile = (i: number) => ({ x: 40 + (i % 100), z: 70 + Math.floor(i / 100) });
  u.spheres = list(L.spheres, () => ({ type: 1, size: L.sphereSize }));
  u.treasures = list(L.treasures, () => 11);
  u.traps = list(L.traps, () => 1);
  u.goods = list(L.goods, () => 1);
  u.goodsPc = list(L.goodsPc, () => 1);
  u.buried = list(L.buried, (i) => ({ ...tile(i), type: 1, size: 1, growth: 1 }));
  u.spots = list(L.spots, tile);
  u.spawnedTraps = list(L.spawnedTraps, (i) => ({ trap: 1, ...tile(i) }));
  u.placedTraps = list(L.placedTraps, (i) => ({ trap: 1, ...tile(i) }));
  u.vendorTalks = [1];
  u.base = { entrance: { x: 101, z: 120, dir: 'down' }, goods: list(L.placedGoods, (i) => ({ good: 1, x: i, z: 1, slot: L.goodsPc - 1 - i })), boulders: list(L.boulders, (i) => ({ x: i, z: 2 })) };
  return game;
}

/** The slot of a gym or the Distortion World holds one at a time. */
const SLOTS: MapFeatures[] = [
  { kind: 'veilstone-gym', initialized: true, bags: [{ x: 1, z: 1 }], stacks: [{ x: 2, z: 1 }] },
  { kind: 'distortion-world', valid: true, hiddenGhostGroups: 0, support: null, cameraAngle: [0, 0, 0], platformFlags: 0, puzzleFlags: 0, movingDir: 'up', platforms: [{ zone: 'fixture:TOWN' as Id, index: 0, x: 1, y: 1, z: 1, path: 0 }] },
];

/** Lists that grow with the game's own data or the player's things, with no limit in the schema. */
const OPEN = [
  'packs', 'boxes', 'objects', 'badges', 'bag{}', 'pokedex.seen', 'pokedex.caught', 'pokedex.forms{}', 'berryPatches', 'apricorns.picked', 'modsOff[].apps',
  'frontier.towerSave.partnerParty.sets', 'frontier.towerSave.partnerParty.pids', 'underground.vendorTalks', 'mapFeatures.bags', 'mapFeatures.stacks', 'mapFeatures.platforms',
];

/** Lists that are always empty: only a Pokémon of the party has a Ball Capsule. */
const NEVER = ['boxes[].slots[].capsule.seals', 'daycare.mons[].mon.capsule.seals'];

/** Every list of the schema with those of `value` in its place, by path without its numbers. */
function lists(s: Schema, value: unknown, path = '', out = new Map<string, unknown[][]>()): Map<string, unknown[][]> {
  const v = value as Record<string, unknown> | null | undefined;
  switch (s.t) {
    case 'opt':
    case 'nullable':
      return lists(s.of, value, path, out);
    case 'arr': {
      const found = out.get(path) ?? [];
      out.set(path, found);
      if (Array.isArray(value)) found.push(value);
      for (const x of Array.isArray(value) && value.length ? value : [undefined]) lists(s.of, x, `${path}[]`, out);
      return out;
    }
    case 'tuple':
      s.of.forEach((e, i) => lists(e, (value as unknown[] | undefined)?.[i], `${path}[]`, out));
      return out;
    case 'obj':
      for (const [k, f] of Object.entries(s.fields)) lists(f, v?.[k], path ? `${path}.${k}` : k, out);
      return out;
    case 'dict':
      for (const x of v && Object.keys(v).length ? Object.values(v) : [undefined]) lists(s.of, x, `${path}{}`, out);
      return out;
    case 'tagged':
      for (const [k, c] of Object.entries(s.cases)) lists(c, v?.[s.tag] === k ? v : undefined, path, out);
      return out;
    default:
      return out;
  }
}

describe('a save with every list full', () => {
  it('is saved and loads as it was', () => {
    const game = fullGame();
    for (const slot of [null, ...SLOTS]) {
      game.state.mapFeatures = slot;
      const saved = JSON.parse(JSON.stringify(game.save())) as { state: GameState };
      game.load(structuredClone(saved));
      expect(game.save()).toEqual(saved);
    }
  });

  it('has each list of the schema at its limit: one more is refused', () => {
    const { state } = fullGame();
    /** By list, whether one more of what it holds is refused. */
    const limited = new Map<string, boolean>();
    const empty = new Set<string>();
    for (const slot of SLOTS) {
      const full = JSON.parse(JSON.stringify({ ...state, mapFeatures: slot })) as GameState;
      expect(() => validate(GAME_STATE_SCHEMA, full)).not.toThrow();
      for (const [path, found] of lists(GAME_STATE_SCHEMA, full)) {
        const one = found.find((l) => l.length);
        if (!one) {
          empty.add(path);
          continue;
        }
        one.push(structuredClone(one.at(-1)));
        let refused = false;
        try {
          validate(GAME_STATE_SCHEMA, full);
        } catch {
          refused = true;
        }
        one.pop();
        limited.set(path, refused);
      }
    }
    // A new list joins here: fill it in `fullGame`, or say in `OPEN` that it has no limit.
    expect([...empty].filter((p) => !limited.has(p))).toEqual(NEVER);
    expect([...limited].filter(([, refused]) => !refused).map(([p]) => p).sort()).toEqual([...OPEN].sort());
  // Under a second alone; it checks a full save hundreds of times, so a busy machine needs more than the usual 5 s.
  }, 20_000);
});
