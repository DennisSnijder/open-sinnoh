/** A game with every list of its state as long as it may be: what a player of many hours has. */
import { ACCESSORIES, CONTEST_TYPES, DRESS_UP_PHOTOS, HALL_OF_FAME_ENTRIES, ITEM_WHEEL_SIZE, JOURNAL_LOCATION_EVENTS, JOURNAL_PAGES, MAIL, MAP_HISTORY_LENGTH, MODS_OFF, POFFIN_CASE_SIZE, POKETCH_HISTORY_MAX, SEALS, setupPokemon, TV, WONDER_CARD_SLOTS, type DressUpPhoto } from '@opensinnoh/contracts';
import { createUnderground, PARTY_SIZE, specialEncounters, UNDERGROUND_LIMITS as L, type Id, type Mail, type Pokemon } from '@opensinnoh/core';
import { frontierState, mysteryGiftOf, newArcadeState, newCastleState, newFactoryState, newHallState } from '@opensinnoh/services';
import { createGame } from '../src/game.ts';
import { CARTRIDGE_REST } from '../src/save-schema.ts';
import { CountingStubLog } from '../src/stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from './fakes.ts';
import { readPack } from './packs.ts';

const list = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i));

export function fullGame() {
  const game = createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
  const s = game.state;
  const ids = (registry: 'species' | 'moves' | 'items') => [...game.registries[registry].keys()];
  const [species, letter, text] = ['fixture:SPECIES_EMBERKIT' as Id, 'fixture:ITEM_LEAF_LETTER' as Id, [...game.registries.texts.keys()][0]!];
  const moves = ids('moves').slice(0, 4);
  const mail = (): Mail => ({ item: letter, writer: { name: 'Ada', id: 7, gender: 'female' }, icons: list(MAIL.icons, () => ({ species, form: 0 })), sentences: [0, 1, 2].map(() => ({ template: text, words: list(MAIL.words, () => text) })) as Mail['sentences'], cartridge: list(CARTRIDGE_REST.mail, () => 0xffff) });
  const mon = (): Pokemon => ({ ...setupPokemon(s, game.registries, 0, species, 50), moves, pp: list(4, () => 1), ppUps: list(4, () => 3), ribbons: list(80, (i) => i), heldItem: letter, mail: mail(), cartridge: list(CARTRIDGE_REST.pokemon, () => 0xffff) });
  const seals = list(SEALS.perCapsule, (i) => ({ seal: i + 1, x: 190, y: 70 }));

  s.party = list(PARTY_SIZE, (i) => ({ ...mon(), capsule: { id: i + 1, seals } }));
  for (const box of s.boxes) box.slots = box.slots.map(mon);
  s.daycare.mons = s.daycare.mons.map(() => ({ mon: mon(), steps: 1 }));
  s.mailbox = list(MAIL.mailbox, mail);
  s.cartridge = list(CARTRIDGE_REST.state, () => 0xffffffff);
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
