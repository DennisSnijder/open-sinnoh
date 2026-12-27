/**
 * The ordinary field actions in a mod's own zones, with its own Pokémon, move and flag in play: fishing, Cut, the way
 * out of a cave (Escape Rope, Dig), the Day Care and a hidden item. The real world and script runner on the fixture pack;
 * `away` is a mod made here, its records without numbers as a mod's are.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseIR, readPackFolder, type Button, type Id, type PackData } from '@opensinnoh/core';
import { giveItem, itemCount, setupPokemon, type BattleSetup, type CreateBattle, type Facing } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, type Game } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { useFieldItem, type FieldItemDeps } from '../../packages/game/src/field-items.ts';

const root = join(import.meta.dirname, '../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const f = (n: string) => `fixture:${n}` as Id;
const a = (n: string) => `away:${n}` as Id;

/** The records this test makes and changes, as the pack files hold them. */
type Tables = { [K in 'zones' | 'matrices' | 'encounters' | 'species' | 'moves' | 'items' | 'flags' | 'sprites' | 'texts' | 'tileBehaviors' | 'chunks' | 'newGame']: (typeof game.registries)[K] extends ReadonlyMap<Id, infer T> ? T[] : never };

/** The base game: the fixture with rods, a rope, Cut, Dig, a tree, cave mouths and a Safari Game. */
function base(): PackData {
  const pack = structuredClone(readPackFolder(read, 'packs/fixture'));
  const reg = pack.registries as unknown as Tables;
  const guide = reg.items.find((i) => i.id === f('ITEM_TOWN_GUIDE'))!;
  (['OLD_ROD', 'GOOD_ROD', 'SUPER_ROD', 'ESCAPE_ROPE'] as const).forEach((n, i) => reg.items.push({ ...structuredClone(guide), id: f(`ITEM_${n}`), sourceIndex: 900 + i, fieldUse: [16, 17, 18, 21][i]! }));
  const surf = reg.moves.find((m) => m.id === f('MOVE_SURF'))!;
  ['CUT', 'DIG'].forEach((n, i) => reg.moves.push({ ...structuredClone(surf), id: f(`MOVE_${n}`), sourceIndex: 900 + i }));
  reg.sprites.push({ ...structuredClone(reg.sprites.find((s) => s.id === f('SPRITE_BOULDER'))!), id: f('OBJ_EVENT_GFX_CUT_TREE'), sourceIndex: 900 });
  for (const n of ['LandedAPokemon', 'NotEvenANibble', 'ReeledItInTooQuickly', 'ThePokemonGotAway']) reg.texts.push({ id: f(`CommonStrings_Text_${n}`), text: n });
  reg.tileBehaviors.push({ id: f('TILE_BEHAVIOR_WARP_NORTH'), sourceIndex: 0x6e, name: 'WARP_NORTH' });
  reg.flags.push({ id: f('FLAG_SAFARI_GAME_ACTIVE'), sourceIndex: 2407, initial: false, scope: 'saved' }, { id: f('FLAG_POKETCH_HIDDEN'), sourceIndex: 2408 + 100, initial: false, scope: 'saved' });
  const label = f('Room_TV');
  Object.assign(reg.newGame[0]!, { greatMarsh: { zones: Array(6).fill(f('ROOM')), flag: f('FLAG_SAFARI_GAME_ACTIVE'), daily: { regional: Array(32).fill(f('SPECIES_SKYLET')), national: Array(32).fill(f('SPECIES_SKYLET')) }, lookout: [], labels: { outOfSteps: label, outOfBalls: label, outOfBallsBattle: label, retire: label, noRoom: label } } });
  const terrain = reg.chunks.find((c) => c.id === f('CHUNK_TERRAIN'))!;
  terrain.tiles[28 * 32 + 3] = 0x6e;
  Object.assign(pack.scripts.labels, parseIR(`
fixture:FieldMoves_UseCutFromMenu::
  find_party_slot_with_move var(fixture:VAR_RESULT), 900
  buffer_party_move_name 0, 0, 0
  remove_object 1
  end
`, 'base').labels);
  return pack;
}

/** The mod: a shore with water, a tree, a hidden item and a cave mouth, the cave, a Pokémon, its move and a flag. */
function away(from: PackData): PackData {
  const r = from.registries as unknown as Tables;
  const copy = <T extends { id: Id; sourceIndex?: number }>(list: T[], id: string, as: string, more: Partial<T> = {}): T => {
    const own = structuredClone(list.find((x) => x.id === f(id))!);
    delete own.sourceIndex;
    return { ...own, id: a(as), ...more };
  };
  const shore = copy(r.zones, 'TERRAIN', 'SHORE', { matrix: a('MATRIX_SHORE'), encounters: a('ENC_SHORE') });
  const event = { movementType: 0, trainerType: 0, facing: 'down', data: [0, 0, 0] as [number, number, number], range: { x: 0, z: 0 }, y: 0 } as const;
  shore.events.objects = [{ ...event, localId: 1, sprite: f('OBJ_EVENT_GFX_CUT_TREE'), x: 20, z: 24 }];
  shore.events.bgs = [{ label: a('HiddenItem'), kind: 'hidden-item', x: 12, z: 24, y: 0, facing: 'any', hiddenItem: { flag: a('FLAG_FOUND'), range: 1, item: a('ITEM_SHELL'), quantity: 2 } }];
  shore.events.warps = [{ x: 3, z: 28, toZone: a('CAVE'), toWarp: 0 }];
  const cave = copy(r.zones, 'GROTTO', 'CAVE', { matrix: a('MATRIX_CAVE') });
  cave.events.warps[0]!.toZone = a('SHORE');
  const slots = Array.from({ length: 5 }, () => ({ species: a('SPECIES_FOAMLET'), minLevel: 5, maxLevel: 5 }));
  const rod = { rate: 100, slots };
  return {
    manifest: { id: 'away', name: 'Away', version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] },
    registries: {
      zones: [shore, cave],
      matrices: [copy(r.matrices, 'MATRIX_TERRAIN', 'MATRIX_SHORE'), copy(r.matrices, 'MATRIX_GROTTO', 'MATRIX_CAVE')],
      encounters: [copy(r.encounters, 'ENC_TERRAIN', 'ENC_SHORE', { oldRod: rod, goodRod: rod, superRod: rod })],
      species: [copy(r.species, 'SPECIES_SKYLET', 'SPECIES_FOAMLET', { name: 'Foamlet', regionalDex: undefined })],
      moves: [copy(r.moves, 'MOVE_LEAF_TAP', 'MOVE_SPLUTTER', { name: 'Splutter' })],
      items: [copy(r.items, 'ITEM_TONIC', 'ITEM_SHELL', { name: 'Shell' })],
      texts: [{ id: a('Text_Stored'), text: '{var 0} knows {var 1}, yes, {var 2}.' }],
      flags: [{ id: a('FLAG_FOUND'), initial: false, scope: 'saved' }],
    },
    patches: [],
    scripts: parseIR(`
away:HiddenItem::
  add_item var(fixture:VAR_MSG_PRE), var(fixture:VAR_MSG_POST), var(fixture:VAR_RESULT)
  buffer_item_name_with_article 1, var(fixture:VAR_MSG_PRE)
  set_flag_from_var var(fixture:VAR_MSG_FEW)
  end

away:DayCare::
  set_var_from_value var(fixture:VAR_0x8004), 0
  try_revert_pokemon_form var(fixture:VAR_0x8004), var(fixture:VAR_RESULT)
  get_party_mon_species var(fixture:VAR_0x8004), var(fixture:VAR_0x8005)
  check_party_mon_has_move var(fixture:VAR_0x8006), 900, 0
  buffer_party_move_name 1, 0, 0
  get_party_mon_move var(fixture:VAR_RESULT), 0, 0
  buffer_move_name 2, var(fixture:VAR_RESULT)
  buffer_party_mon_nickname_return_species 0, var(fixture:VAR_0x8004), var(fixture:VAR_0x8005)
  store_party_mon_into_daycare var(fixture:VAR_0x8004)
  play_cry var(fixture:VAR_0x8005), 0
  set_var_from_var var(fixture:VAR_SCENE), var(fixture:VAR_0x8005)
  message text(away:Text_Stored)
  wait_button
  close_message
  end
`, 'away'),
    remove: [],
    provenance: 'original',
  } as unknown as PackData;
}

let game: Game;
let battles: BattleSetup[];

beforeEach(() => {
  battles = [];
  const createBattle: CreateBattle = (setup, deps) => {
    battles.push(setup);
    return { step: () => {}, done: () => ({ outcome: 'fled', turns: 0, ballsThrown: 0, defeated: 0, party: deps.party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled: [] }), view: () => ({ battlers: [] }), prompting: () => false, waitsForButton: () => false, onScreen: () => [], ending: () => null, app: () => null } as unknown as ReturnType<CreateBattle>;
  };
  const pack = base();
  game = createGame({ packs: [pack, away(pack)], createWorld, createScriptRunner, createBattle, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });
});

/** The player in a zone, with a Foamlet that knows the mod's move first, and the base game's `moves`. */
function stand(zone: Id, x: number, z: number, facing: Facing, moves: Id[] = [f('MOVE_LEAF_TAP')]) {
  game.state.player = { zone, x, z, y: 0, facing };
  game.state.objects = [];
  game.state.party = [setupPokemon(game.state, game.registries, 0, a('SPECIES_FOAMLET'), 20, [a('MOVE_SPLUTTER'), ...moves])];
  game.world.enter('arrival');
  until(() => game.world.idle());
}

function until(cond: () => boolean, held: Button[] = [], tap: Button[] = []) {
  for (let i = 0; i < 2000; i++) {
    if (cond()) return;
    game.step({ held, pressed: i % 2 ? [] : tap, touch: null });
  }
  throw new Error(`not reached; script ${JSON.stringify(game.scripts.view())}`);
}

const idle = () => !game.inBattle() && game.canSave();
/** Casts the rod and reels in on the bite. */
function fish() {
  stand(a('SHORE'), 1, 4, 'right');
  use(f('ITEM_OLD_ROD'));
  until(() => !!game.world.view().actors[0]!.emote);
  until(() => battles.length > 0, [], ['a']);
}
const use = (item: Id) => useFieldItem({ registries: game.registries, state: game.state, world: game.world, scripts: game.scripts, log: game.log, ns: 'fixture' } as unknown as FieldItemDeps, item);
/** Into the cave by its mouth. */
function enterCave() {
  stand(a('SHORE'), 3, 29, 'up', [f('MOVE_DIG')]);
  until(() => game.state.player.zone === a('CAVE') && idle(), ['up']);
}

describe("the field in a mod's zones", () => {
  it('fishing: the line, the messages and the battle are the base game’s', () => {
    fish();
    expect(battles[0]).toMatchObject({ kind: 'wild', fishing: true, wild: [{ species: a('SPECIES_FOAMLET'), level: 5 }] });
  });

  it('fishing in a Safari Game is a safari battle', () => {
    game.state.flags[f('FLAG_SAFARI_GAME_ACTIVE')] = true;
    game.state.safari = { balls: 12, steps: 0, caught: 0 };
    fish();
    expect(battles[0]).toMatchObject({ kind: 'safari', safariBalls: 12, fishing: true });
  });

  it('Cut from the party menu, with a move of the mod beside it', () => {
    stand(a('SHORE'), 20, 25, 'up', [f('MOVE_CUT')]);
    game.state.badges.push(f('BADGE_ID_FOREST'));
    expect(game.usableFieldMoves()).toEqual([{ slot: 0, move: f('MOVE_CUT') }]);
    game.useFieldMove(0, f('MOVE_CUT'));
    until(idle);
    expect(game.state.objects).toEqual([]);
  });

  it('the Escape Rope and Dig lead out of the cave where the player went in', () => {
    for (const out of [() => use(f('ITEM_ESCAPE_ROPE')), () => game.useFieldMove(0, f('MOVE_DIG'))]) {
      enterCave();
      expect(game.state.escapeLocation).toMatchObject({ zone: a('SHORE'), x: 3, z: 29 });
      giveItem(game.state, game.registries, f('ITEM_ESCAPE_ROPE'), 1);
      out();
      until(() => game.state.player.zone === a('SHORE') && idle());
      expect(game.state.player).toMatchObject({ x: 3, z: 29 });
    }
    expect(itemCount(game.state, f('ITEM_ESCAPE_ROPE'))).toBe(1);
  });

  it('neither is offered in a cave the player did not walk into', () => {
    stand(a('CAVE'), 10, 10, 'down', [f('MOVE_DIG')]);
    expect(game.state.escapeLocation).toBeUndefined();
    expect(game.usableFieldMoves()).toEqual([]);
  });

  it('the Day Care takes the mod’s Pokémon, names its move and plays its cry', () => {
    stand(a('SHORE'), 20, 20, 'down');
    game.scripts.start({ label: a('DayCare'), zone: a('SHORE'), source: 'bg' });
    until(() => game.scripts.view().message?.waitingForInput === true);
    expect(game.scripts.view().message!.text).toBe('Foamlet knows Splutter, yes, Splutter.');
    until(idle, [], ['a']);
    expect(game.state.party).toEqual([]);
    expect(game.state.daycare!.mons[0]!.mon.species).toBe(a('SPECIES_FOAMLET'));
    // The number stands for the species in this run, and for no other record.
    const n = game.state.vars[f('VAR_SCENE')];
    expect(n).toBeGreaterThan(0);
    expect([...game.registries.species.values()].some((s) => s.sourceIndex === n)).toBe(false);
  });

  it('a hidden item with the mod’s own item and flag is found once', () => {
    stand(a('SHORE'), 12, 25, 'up');
    for (let i = 0; i < 2; i++) {
      game.step({ held: ['a'], pressed: ['a'], touch: null });
      until(idle);
    }
    expect(itemCount(game.state, a('ITEM_SHELL'))).toBe(2);
    expect(game.state.flags[a('FLAG_FOUND')]).toBe(true);
  });
});
