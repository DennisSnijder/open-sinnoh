/** Saves of older versions: what each held, and the step from each to the next. */
import { pokeBallOf, DRESS_UP_PHOTOS, newTvState, CONTEST_TYPES, newFashionCase, newMapHistory, newSealCase, BOX_SIZE, DEFAULT_DEVICE_OPTIONS, DEFAULT_WALLPAPERS, markSeen, newPoketchState, newRoamerState, PLAY_HOURS_MAX, seenFormOf, setupPidIvs, trainerIdFor, type GameState, type ObjectState, type PoketchState, type Registries } from '@opensinnoh/contracts';
import { addItem, createPokemon, zeroCondition, DEFAULT_CLOCK, Dex, emptyBag, emptyDaycare, type Id, type Pokemon, type UndergroundState } from '@opensinnoh/core';
import { newBerryPatches } from '@opensinnoh/services';
import { SaveError } from './save-errors.ts';

/**
 * Seed of the wild-encounter stream, derived from the game seed (or, for migrated saves, the main
 * stream's state) so it never shares values with the main stream.
 */
export function encounterSeed(seed: number): number {
  let x = (seed ^ 0x454e4352) >>> 0; // "ENCR"
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** A v1–v4 party member (contracts < 0.9 `Monster`). */
interface MonsterV4 {
  species: Id;
  level: number;
  heldItem?: Id;
  moves?: Id[];
}
/** The fields v7 added. */
type V7Fields = 'startDate' | 'playTime' | 'coins' | 'registeredItem' | 'wallpapersUnlocked' | 'repel' | 'records' | 'signature' | 'options';
/** A Pokémon of schemas v5–v10 (no markings, no ribbons). */
type PokemonV10 = Omit<Pokemon, 'markings' | 'ribbons'>;
/** A Pokémon of schemas v11–v18 (no condition). */
type PokemonV18 = Omit<Pokemon, 'condition'>;
/** v20 (the contest photos): the Underground without laid traps, a base or their records. */
type UndergroundV20 = Omit<UndergroundState, 'placedTraps' | 'base' | 'records'> & { records: Omit<UndergroundState['records'], 'trapsTriggered' | 'baseMoves'> };
/** v26 (field poison): no recent route. */
type StateV26 = Omit<GameState, 'schemaVersion' | 'mapHistory'> & { schemaVersion: 26 };
/** v25 (mail): no poison steps. */
type StateV25 = Omit<StateV26, 'schemaVersion' | 'poisonSteps'> & { schemaVersion: 25 };
/** v24 (the tough words): no mailbox. */
type StateV24 = Omit<StateV25, 'schemaVersion' | 'mailbox'> & { schemaVersion: 24 };
/** v23 (the TV, the gallery): no unlocked tough words. */
type StateV23 = Omit<StateV24, 'schemaVersion' | 'unlockedToughWords'> & { schemaVersion: 23 };
/** v22 (the Seal Case, the journal): no TV, no gallery photos. */
type StateV22 = Omit<StateV23, 'schemaVersion' | 'tv' | 'dressUpPhotos'> & { schemaVersion: 22 };
/** v21 (the Underground's traps and base): no Seal Case. */
type StateV21 = Omit<StateV22, 'schemaVersion' | 'sealCase' | 'journal'> & { schemaVersion: 21 };
type StateV20 = Omit<StateV21, 'schemaVersion' | 'underground'> & { schemaVersion: 20; underground?: UndergroundV20 };
/** v19 (Poffins, the Fashion Case, the Underground): no contest photos. */
type StateV19 = Omit<StateV20, 'schemaVersion' | 'contestPhotos' | 'contest'> & { schemaVersion: 19 };
type StateV18 = Omit<StateV19, 'schemaVersion' | 'party' | 'boxes' | 'daycare' | 'poffins' | 'fashionCase'> & {
  schemaVersion: 18;
  party: PokemonV18[];
  boxes: { name: string; wallpaper: number; slots: (PokemonV18 | null)[] }[];
  daycare: { mons: ({ mon: PokemonV18; steps: number } | null)[]; offspring: number; stepCounter: number };
};
/** v17: no berry patches. */
type StateV17 = Omit<StateV18, 'schemaVersion' | 'berryPatches'> & { schemaVersion: 17 };
/** v16 (the Hall of Fame): no tablet name, and no Pokémon carries the fateful-encounter bit. */
type StateV16 = Omit<StateV17, 'schemaVersion' | 'tabletName' | 'safari'> & { schemaVersion: 16 };
/** v15 (the roamers): no Hall of Fame. */
type StateV15 = Omit<StateV16, 'schemaVersion' | 'hallOfFame'> & { schemaVersion: 15 };
/** v14 (the gym puzzles): no roamers. */
type StateV14 = Omit<StateV15, 'schemaVersion' | 'roamers'> & { schemaVersion: 14 };
/** v13: no map features. */
type StateV13 = Omit<StateV14, 'schemaVersion' | 'mapFeatures'> & { schemaVersion: 13 };
/** v12 (the Pokétch): records without `counts`. */
type StateV12 = Omit<StateV13, 'schemaVersion' | 'records'> & { schemaVersion: 12; records: Omit<GameState['records'], 'counts'> };
/** v11: the v8 Pokétch (enabled, apps, current). */
type StateV11 = Omit<StateV12, 'schemaVersion' | 'poketch'> & { schemaVersion: 11; poketch: Pick<PoketchState, 'enabled' | 'apps' | 'current'> };
type StateV10 = Omit<StateV11, 'schemaVersion' | 'party' | 'boxes' | 'pokedex' | 'daycare'> & {
  schemaVersion: 10;
  party: PokemonV10[];
  boxes: { name: string; wallpaper: number; slots: (PokemonV10 | null)[] }[];
  pokedex: Omit<GameState['pokedex'], 'forms'>;
  daycare: { mons: ({ mon: PokemonV10; steps: number } | null)[]; offspring: number; stepCounter: number };
};
type StateV8 = Omit<StateV10, 'schemaVersion' | 'daycare'> & { schemaVersion: 8 };
type StateV7 = Omit<StateV8, 'schemaVersion' | 'gameTime'> & { schemaVersion: 7 };
type StateV6 = Omit<StateV7, 'schemaVersion' | V7Fields> & { schemaVersion: 6 };
type StateV5 = Omit<StateV6, 'schemaVersion' | 'previousZone' | 'platformLift'> & { schemaVersion: 5 };
type StateV4 = Omit<StateV5, 'schemaVersion' | 'trainerId' | 'party' | 'boxes' | 'currentBox' | 'bag' | 'pokedex'> & {
  schemaVersion: 4;
  party: MonsterV4[];
  items: Record<Id, number>;
  pokedex: { obtained: boolean; national: boolean };
};
type StateV3 = Omit<StateV4, 'schemaVersion' | 'cyclingGear' | 'weather' | 'specialLocation'> & { schemaVersion: 3 };
type StateV2 = Omit<StateV3, 'schemaVersion' | 'seed'> & { schemaVersion: 2 };
type StateV1 = Omit<StateV2, 'schemaVersion' | 'objects' | 'follower' | 'encounterRng' | 'badges' | 'pokedex' | 'poketch' | 'playerState'> & {
  schemaVersion: 1;
  objects: Omit<ObjectState, 'zone' | 'wander'>[];
  follower: (Omit<ObjectState, 'zone' | 'wander'> & { sprite: Id; label?: Id }) | null;
};

/**
 * v1 → v2: objects (and the follower) belong to the player's zone, new progress fields start empty, and
 * the encounter stream is derived from the main stream's saved state.
 */
export function migrateStateV1(v1: StateV1): StateV2 {
  const zone = v1.player.zone;
  return {
    ...v1,
    schemaVersion: 2,
    objects: v1.objects.map((o) => ({ zone, ...o })),
    follower: v1.follower ? { zone, ...v1.follower } : null,
    encounterRng: { seed: encounterSeed(v1.rng.seed) },
    badges: [],
    pokedex: { obtained: false, national: false },
    poketch: { enabled: false, apps: [], current: null },
    playerState: 'walk',
  };
}

/** v2 → v3: the new-game seed is not known any more; the main stream's saved state stands in for it. */
export function migrateStateV2(v2: StateV2): StateV3 {
  return { ...v2, schemaVersion: 3, seed: v2.rng.seed };
}

/**
 * v3 → v4: the weather is the player's zone's header weather (`registries.zones`; a yearly value is
 * resolved by the world on the next map change), gear 0, no special location.
 */
export function migrateStateV3(v3: StateV3, registries: Registries): StateV4 {
  const zone = registries.zones.get(v3.player.zone);
  if (!zone) throw new SaveError(`invalid save: state.player.zone: unknown zones ${v3.player.zone}`);
  return { ...v3, schemaVersion: 4, cyclingGear: 0, weather: zone.weather, specialLocation: null };
}

/**
 * v4 → v5 (the Pokémon model): party members become real Pokémon (PID and IVs from the seed per slot,
 * the player as OT, the pack's ball, the kept moves or the default ones), items move into their bag
 * pockets (in item order), boxes start empty with their default names, the trainer id and Pokédex sets
 * are derived (party species seen and caught).
 */
export function migrateStateV4(v4: StateV4, registries: Registries): StateV5 {
  const record = [...registries.newGame.values()][0];
  if (!record) throw new SaveError('invalid save: the packs have no newGame record');
  const { party, items, pokedex, ...rest } = v4;
  const dex = new Dex(registries);
  const trainerId = trainerIdFor(v4.seed);
  const trainer = { otId: trainerId, otName: v4.names.player, otGender: v4.gender };
  const mons = party.map((m, slot) =>
    createPokemon(dex, { species: m.species, level: m.level, ...setupPidIvs(v4.seed, slot), ...trainer, ball: pokeBallOf(registries), heldItem: m.heldItem ?? null, ...(m.moves ? { moves: m.moves } : {}) }),
  );
  const bag = emptyBag(record.pockets);
  const order = (id: Id) => registries.items.get(id)?.sourceIndex ?? 0;
  for (const [item, count] of Object.entries(items).sort(([a], [b]) => order(a as Id) - order(b as Id))) {
    const rec = registries.items.get(item as Id);
    const pocket = record.pockets.find((p) => p.name === rec?.pocket);
    if (!rec || !pocket) throw new SaveError(`invalid save: state.items.${item}: no bag pocket`);
    if (!addItem(bag, pocket, rec.id, Math.min(count, pocket.max), order)) throw new SaveError(`invalid save: state.items.${item}: does not fit the bag`);
  }
  const species = [...new Set(party.map((m) => m.species))];
  const boxes = record.boxNames.map((text, i) => {
    const name = registries.texts.get(text);
    if (!name) throw new SaveError(`newGame box name: unknown text ${text}`);
    return { name: name.text, wallpaper: i % DEFAULT_WALLPAPERS, slots: Array.from({ length: BOX_SIZE }, () => null) };
  });
  return { ...rest, schemaVersion: 5, trainerId, party: mons, boxes, currentBox: 0, bag, pokedex: { ...pokedex, seen: species, caught: species } };
}

/** v5 → v6: no previous zone is known and no platform lift was entered yet. */
export function migrateStateV5(v5: StateV5): StateV6 {
  return { ...v5, schemaVersion: 6, previousZone: null, platformLift: null };
}

/**
 * v6 → v7: the play time from the tick counter, no start date (the card shows the blank date), no
 * coins, no registered item, no extra wallpapers, no Repel steps, empty records, no signature, and the
 * DS option defaults (the device kept them before; text speed stays a device option).
 */
export function migrateStateV6(v6: StateV6): StateV7 {
  const seconds = Math.min(Math.floor(v6.tick / 30), PLAY_HOURS_MAX * 3600 + 59 * 60 + 59);
  return {
    ...v6,
    schemaVersion: 7,
    startDate: null,
    playTime: { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60 },
    coins: 0,
    registeredItem: null,
    wallpapersUnlocked: 0,
    repel: 0,
    records: { score: 0, hallOfFame: null, timesLinked: 0, linkBattleWins: 0, linkBattleLosses: 0, linkTrades: 0 },
    signature: null,
    options: { sound: DEFAULT_DEVICE_OPTIONS.sound, battleScene: DEFAULT_DEVICE_OPTIONS.battleScene, battleStyle: DEFAULT_DEVICE_OPTIONS.battleStyle, buttonMode: DEFAULT_DEVICE_OPTIONS.buttonMode, frame: DEFAULT_DEVICE_OPTIONS.frame },
  };
}

/**
 * v7 → v8: the saved clock is not known; it starts at DEFAULT_CLOCK with no penalty. The load moves it to
 * the game clock (as after any time away).
 */
export function migrateStateV7(v7: StateV7): StateV8 {
  return { ...v7, schemaVersion: 8, gameTime: { now: { ...DEFAULT_CLOCK }, penaltyMinutes: 0 } };
}

/**
 * v8 → v10 (daycare; v9 was a draft number, never released): an empty daycare. Eggs
 * keep their friendship, which is now their egg cycles (earlier eggs had the species' base friendship).
 */
export function migrateStateV8(v8: StateV8): StateV10 {
  return { ...v8, schemaVersion: 10, daycare: emptyDaycare() };
}

/**
 * v10 → v11: Pokémon get no markings and no ribbons; the Pokédex's seen forms and genders
 * are not known, so each caught species gets those of the Pokémon owned now (party, then boxes; the DS
 * recorded them at the catch), and seen-only species none.
 */
export function migrateStateV10(v10: StateV10, registries: Registries): StateV11 {
  const upgrade = (m: PokemonV10): PokemonV18 => ({ ...m, markings: 0, ribbons: [] });
  const party = v10.party.map(upgrade);
  const boxes = v10.boxes.map((b) => ({ ...b, slots: b.slots.map((m) => (m ? upgrade(m) : null)) }));
  const daycare = { ...v10.daycare, mons: v10.daycare.mons.map((d) => (d ? { ...d, mon: upgrade(d.mon) } : null)) };
  const state: StateV11 = { ...v10, schemaVersion: 11, party, boxes, daycare, pokedex: { ...v10.pokedex, forms: {} } };
  const caught = new Set(v10.pokedex.caught);
  for (const mon of [...party, ...boxes.flatMap((b) => b.slots)]) if (mon && !mon.isEgg && caught.has(mon.species)) markSeen(state, mon.species, seenFormOf(registries, mon));
  return state;
}

/**
 * v11 → v12 (the Pokétch; it only touches `poketch`): the apps and the current app are kept; the rest is a
 * new Pokétch's (decomp Poketch_Init: no steps, green, alarm off, the default markers, no dot art, no
 * history). The current app, if any, must be registered (the card used to show the first app otherwise).
 */
export function migrateStateV11(v11: StateV11): StateV12 {
  const { enabled, apps, current } = v11.poketch;
  return { ...v11, schemaVersion: 12, poketch: { ...newPoketchState(), enabled, apps: [...apps], current: current !== null && apps.includes(current) ? current : (apps[0] ?? null) } };
}

/** v12 → v13: no game record was counted yet. */
export function migrateStateV12(v12: StateV12): StateV13 {
  return { ...v12, schemaVersion: 13, records: { ...v12.records, counts: {} } };
}

/**
 * v13 → v14 (the map features): a save in a gym room gets that gym's freshly selected slot, as if its
 * onTransition had just run (Eterna's clock is rebuilt from its saved var; Veilstone and Hearthome start their
 * puzzle again); elsewhere none.
 */
export function migrateStateV13(v13: StateV13, registries: Registries): StateV14 {
  const gyms = [...registries.newGame.values()][0]?.gyms;
  const zone = v13.player.zone;
  const mapFeatures: GameState['mapFeatures'] =
    !gyms ? null
    : zone === gyms.eterna.zone ? { kind: 'eterna-gym', clock: 0 }
    : zone === gyms.veilstone.zone ? { kind: 'veilstone-gym', initialized: false, bags: [], stacks: [] }
    : gyms.hearthome.rooms.some((r) => r.zone === zone) ? { kind: 'hearthome-gym', initialized: false, correctDoor: 0, clueX: 0, clueZ: 0 }
    : null;
  return { ...v13, schemaVersion: 14, mapFeatures };
}

/** v14 → v15 (the roamers): none was ever activated (activate_roaming_pokemon was a stub). */
export function migrateStateV14(v14: StateV14): StateV15 {
  return { ...v14, schemaVersion: 15, roamers: newRoamerState() };
}

/** v15 → v16 (the Hall of Fame): no entry (clear_game was a stub). */
export function migrateStateV15(v15: StateV15): StateV16 {
  return { ...v15, schemaVersion: 16, hallOfFame: { total: 0, entries: [] } };
}

/**
 * v16 → v17 (the fateful-encounter bit and Route 224's tablet): nothing to add. No Pokémon was fateful
 * (`start_fateful_encounter` was a stub and no distribution existed) and no tablet was written
 * (`open_shaymin_tablet_naming_screen` was a stub), so both stay absent.
 */
export function migrateStateV16(v16: StateV16): StateV17 {
  return { ...v16, schemaVersion: 17 };
}

/**
 * v17 → v18 (the berry patches): every patch as a new game has it (decomp BerryPatches_Init): the berry soil was
 * inert before, so nothing was planted or picked. Packs without berry tables have none.
 */
export function migrateStateV17(v17: StateV17, registries: Registries): StateV18 {
  const tables = [...registries.newGame.values()][0]?.berries;
  return { ...v17, schemaVersion: 18, berryPatches: tables ? newBerryPatches(tables) : [] };
}

/**
 * v18 → v19 (Poffins, the Fashion Case): every Pokémon's condition is 0, as on a DS Pokémon that never ate a Poffin
 * (nothing raised it before; NPC trades kept none), the Poffin Case is empty and the Fashion Case holds nothing
 * (`give_poffin` and `add_accessory` were logged stubs).
 */
export function migrateStateV18(v18: StateV18): StateV19 {
  const upgrade = (m: PokemonV18): Pokemon => ({ ...m, condition: zeroCondition() });
  return {
    ...v18,
    schemaVersion: 19,
    party: v18.party.map(upgrade),
    boxes: v18.boxes.map((b) => ({ ...b, slots: b.slots.map((m) => (m ? upgrade(m) : null)) })),
    daycare: { ...v18.daycare, mons: v18.daycare.mons.map((d) => (d ? { ...d, mon: upgrade(d.mon) } : null)) },
    poffins: [],
    fashionCase: newFashionCase(),
  };
}

/** v19 → v20 (the contest photos): none, as no contest could be won before (`end_contest` was a logged stub). */
export function migrateStateV19(v19: StateV19): StateV20 {
  return { ...v19, schemaVersion: 20, contestPhotos: CONTEST_TYPES.map(() => null) };
}

/**
 * v20 → v21 (the Underground's traps and secret base): no laid traps, no base and none set off or moved, as neither could
 * be laid or dug before (both were logged stubs).
 */
export function migrateStateV20(v20: StateV20): StateV21 {
  const { underground, ...rest } = v20;
  if (!underground) return { ...rest, schemaVersion: 21 };
  return { ...rest, schemaVersion: 21, underground: { ...underground, records: { ...underground.records, trapsTriggered: 0, baseMoves: 0 }, placedTraps: [], base: null } };
}

/**
 * v21 → v22 (the Seal Case, the journal): an empty case and no capsule on any Pokémon, as no seal could be had before
 * (the seal ops were logged stubs); an empty journal (`give_journal` was a logged stub). A save that owns the journal
 * (FLAG_JOURNAL_ACQUIRED) gets today's page at the load (Journal_GetSavedPage), as the DS opens one.
 */
export function migrateStateV21(v21: StateV21): StateV22 {
  return { ...v21, schemaVersion: 22, sealCase: newSealCase(), journal: [] };
}

/**
 * v22 → v23 (the TV, the gallery): an empty TV (no segment could be recorded before: every recorder was a logged stub) whose
 * slot ends at the next minute, and no gallery photo (the gallery's dress-up was a logged stub).
 */
export function migrateStateV22(v22: StateV22): StateV23 {
  return { ...v22, schemaVersion: 23, tv: newTvState(), dressUpPhotos: Array.from({ length: DRESS_UP_PHOTOS.count }, () => null) };
}

/**
 * v23 → v24 (the tough words): none unlocked, as at a new game (decomp EasyChatWords_Init); the Snowpoint expert's
 * commands were logged stubs, so no word could be unlocked before.
 */
export function migrateStateV23(v23: StateV23): StateV24 {
  return { ...v23, schemaVersion: 24, unlockedToughWords: 0 };
}

/**
 * v24 → v25 (mail): an empty mailbox. Mail given to a Pokémon before was never written on, so it stays what it was, a held
 * item without a message.
 */
export function migrateStateV24(v24: StateV24): StateV25 {
  return { ...v24, schemaVersion: 25, mailbox: [] };
}

/** v25 → v26 (field poison): the steps count from 0, as at a new game. */
export function migrateStateV25(v25: StateV25): StateV26 {
  return { ...v25, schemaVersion: 26, poisonSteps: 0 };
}

/** v26 → v27 (the Town Map's recent route): it starts empty, as at a new game. */
export function migrateStateV26(v26: StateV26): GameState {
  return { ...v26, schemaVersion: 27, mapHistory: newMapHistory() };
}

/** A validated state of an older version, taken up to this build's one step at a time. */
export function migrateState(version: number, state: unknown, registries: Registries): GameState {
  const v3 =
    version === 1 ? migrateStateV2(migrateStateV1(state as StateV1))
    : version === 2 ? migrateStateV2(state as StateV2)
    : version === 3 ? (state as StateV3)
    : null;
  const v4 = v3 ? migrateStateV3(v3, registries) : version === 4 ? (state as StateV4) : null;
  const v5 = v4 ? migrateStateV4(v4, registries) : version === 5 ? (state as StateV5) : null;
  const v6 = v5 ? migrateStateV5(v5) : version === 6 ? (state as StateV6) : null;
  const v7 = v6 ? migrateStateV6(v6) : version === 7 ? (state as StateV7) : null;
  const v8 = v7 ? migrateStateV7(v7) : version === 8 ? (state as StateV8) : null;
  const v10 = v8 ? migrateStateV8(v8) : version === 10 ? (state as StateV10) : null;
  const v11 = v10 ? migrateStateV10(v10, registries) : version === 11 ? (state as StateV11) : null;
  const v12 = v11 ? migrateStateV11(v11) : version === 12 ? (state as StateV12) : null;
  const v13 = v12 ? migrateStateV12(v12) : version === 13 ? (state as StateV13) : null;
  const v14 = v13 ? migrateStateV13(v13, registries) : version === 14 ? (state as StateV14) : null;
  const v15 = v14 ? migrateStateV14(v14) : version === 15 ? (state as StateV15) : null;
  const v16 = v15 ? migrateStateV15(v15) : version === 16 ? (state as StateV16) : null;
  const v17 = v16 ? migrateStateV16(v16) : version === 17 ? (state as StateV17) : null;
  const v18 = v17 ? migrateStateV17(v17, registries) : version === 18 ? (state as StateV18) : null;
  const v19 = v18 ? migrateStateV18(v18) : version === 19 ? (state as StateV19) : null;
  const v20 = v19 ? migrateStateV19(v19) : version === 20 ? (state as StateV20) : null;
  const v21 = v20 ? migrateStateV20(v20) : version === 21 ? (state as StateV21) : null;
  const v22 = v21 ? migrateStateV21(v21) : version === 22 ? (state as StateV22) : null;
  const v23 = v22 ? migrateStateV22(v22) : version === 23 ? (state as StateV23) : null;
  const v24 = v23 ? migrateStateV23(v23) : version === 24 ? (state as StateV24) : null;
  const v25 = v24 ? migrateStateV24(v24) : version === 25 ? (state as StateV25) : null;
  const v26 = v25 ? migrateStateV25(v25) : version === 26 ? (state as StateV26) : null;
  if (!v26) throw new Error(`no migration from save version ${version}`);
  return migrateStateV26(v26);
}
