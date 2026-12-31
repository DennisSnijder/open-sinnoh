/**
 * Our saves as Platinum cartridge files, on the real ROM (OPENSINNOH_NDS_ROM; docs/research/cartridge-save.md): the
 * original's own save code (tests/original-save.ts) loads them whole, reads the same Pokémon in them and saves on, and
 * what comes back is what went out. With HeartGold's ROM, Johto stays behind and is there again after an update.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { newGameRecord, type GameState } from '@opensinnoh/contracts';
import type { Id, Pokemon } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { exportCartSave, importCartSave, updateFromCart } from '@opensinnoh/cart-save';
import { CountingStubLog, createGame, gameDriver, newGameState, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { newHallState } from '@opensinnoh/services';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { ENCOUNTERS, PART, PARTY, SYSTEM, UNDERGROUND } from '../../packages/cart-save/src/layout.ts';
import { newGameSave } from '../../packages/cart-save/src/new-game.ts';
import { cartRoundTrip } from '../cart-round-trip.ts';
import { midGame } from '../fixtures/cart-save.ts';
import { playedEnd } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { OriginalSave } from '../original-save.ts';
import { runReplay } from '../replay.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const pt = (name: string) => `platinum:${name}` as Id;
const GENERAL = 0xcf2c;
const newGame = () => createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2009-06-02T14:31:00Z' });
const baseOf = ({ registries, state }: Game) => newGameState(newGameRecord(registries), registries, state.packs, 7);
/** The numbers of Pokemon_GetValue (decomp MON_DATA_*). Gender is not here: the game looks the species up in its files for it. */
const DATA = { personality: 0, checksumFailed: 3, species: 5, item: 6, otId: 7, exp: 8, friendship: 9, ability: 10, markings: 11, language: 12, hpEv: 13, cool: 19, move: 54, pp: 58, ppUps: 62, hpIv: 70, isEgg: 76, hasNickname: 77, fateful: 110, form: 112, game: 122, pokerus: 154, ball: 155, metLevel: 156, otFemale: 157, level: 161, hp: 163, maxHp: 164 };

/** A game with something of everything, by what made-up play and the systems' own replays leave. */
const REPLAYS = ['svc-daycare', 'svc-egg', 'sys-mail', 'sys-seals-capsule', 'sys-poffin-cook', 'sys-underground-base', 'sys-underground-traps-record', 'sys-frontier-records', 'sys-bp-exchange', 'sys-hof-pc', 'sys-trade-abra', 'sys-berries', 'sys-trophy-garden', 'm6-mesprit-roam'];

describe.skipIf(!ROM)('a save of ours as a cartridge file (OPENSINNOH_NDS_ROM)', () => {
  let original: OriginalSave;
  let game: Game;
  beforeAll(() => {
    original = new OriginalSave(new Uint8Array(readFileSync(ROM!)));
    game = newGame();
  });

  /** The state of a cartridge in the middle of the game, with a Hall of Fame and a full PC. */
  function full(): GameState {
    const { registries } = game;
    const { state } = importCartSave(midGame().player({ language: newGameRecord(registries).language ?? 2 }).file(), registries, baseOf(game));
    // Another personality, so what the file said beside is not about it.
    const copy = ({ cartridge: _, ...mon }: Pokemon): Pokemon => structuredClone(mon);
    const some = state.boxes.flatMap((b) => b.slots).filter((m) => m !== null);
    state.boxes.forEach((box, b) => (box.slots = box.slots.map((m, i) => m ?? { ...copy(some[(b * 30 + i) % some.length]!), pid: (b * 30 + i + 1) * 0x01234567 % 0x100000000 })));
    const { species, form, level, pid, otId, otName, moves } = state.party[0]!;
    state.hallOfFame = { total: 2, entries: [1, 2].map((day) => ({ date: `2009-06-0${day}`, party: [{ species, form, level, pid, otId, otName, moves, nickname: 'Moos' }] })) as never };
    state.flags[pt('FLAG_GAME_COMPLETED')] = true;
    state.records.hallOfFame = '2009-06-01';
    const hall = newHallState();
    state.frontier = { ...state.frontier!, hall: { ...hall, ranks: hall.ranks.map((r, t) => r.map((_, i) => (i + t) % 11)), records: [{ [pt('SPECIES_BULBASAUR')]: 12 }, {}, { [pt('SPECIES_ARCEUS')]: 9999 }] } };
    return state;
  }

  /** Puts the file in the original: it loads whole, and holds the very bytes of it. */
  function put(file: Uint8Array): Uint8Array {
    expect(original.start(file.slice())).toBe(0);
    const body = original.body();
    // The footers are the card's: the game writes its own.
    for (const [at, size] of [[0, GENERAL - 20], [GENERAL, 0x121e4 - 20]] as const) expect(Buffer.compare(body.subarray(at, at + size), file.subarray(at, at + size))).toBe(0);
    return body;
  }

  /** What the original reads of a Pokémon at `at` of its save. */
  function readsMon(at: number, m: Pokemon, party: boolean): void {
    const { registries } = game;
    const of = (what: number) => original.value(at, what) >>> 0;
    const number = (kind: 'species' | 'items' | 'moves' | 'abilities', id: Id | null | undefined) => (id ? registries[kind].get(id)!.sourceIndex! : 0);
    const { hp, attack, defense, speed, spAttack, spDefense } = m.ivs;
    const read = Object.fromEntries((Object.keys(DATA) as (keyof typeof DATA)[]).filter((k) => party || !['level', 'hp', 'maxHp'].includes(k)).map((k) => [k, of(DATA[k])]));
    expect(read).toEqual({
      personality: m.pid, checksumFailed: 0, species: m.isEgg ? read.species : number('species', m.species), item: number('items', m.heldItem), otId: m.otId, exp: m.exp, friendship: m.friendship, ability: number('abilities', m.ability), markings: m.markings, language: m.language ?? 2,
      hpEv: m.evs.hp, cool: m.condition.cool, move: number('moves', m.moves[0]), pp: m.pp[0], ppUps: m.ppUps[0], hpIv: hp, isEgg: m.isEgg ? 1 : 0, hasNickname: m.nickname === null ? 0 : 1, fateful: m.fatefulEncounter ? 1 : 0, form: m.form, game: read.game, pokerus: m.pokerus,
      ball: number('items', m.ball), metLevel: m.isEgg ? 0 : m.met.level, otFemale: m.otGender === 'female' ? 1 : 0, ...(party ? { level: m.level, hp: m.hp, maxHp: m.stats.hp } : {}),
    });
    expect([attack, defense, speed, spAttack, spDefense]).toEqual([1, 2, 3, 4, 5].map((i) => of(DATA.hpIv + i)));
  }

  it('starts from the very save a new game of the original has', () => {
    const rom = original.newGame();
    const { general, storage } = newGameSave(newGameRecord(game.registries).language ?? 2);
    const differs = [...general.data.subarray(0, GENERAL - 20)].flatMap((v, i) => (v === rom[i] ? [] : [i]));
    // The clock and the start time, and the random seeds.
    const random: [number, number][] = [[PART.system, PART.player], [PART.underground + UNDERGROUND.seed, PART.underground + UNDERGROUND.seed + 4], [PART.encounters + ENCOUNTERS.marsh, PART.encounters + ENCOUNTERS.marsh + 4], [PART.encounters + ENCOUNTERS.swarm, PART.encounters + ENCOUNTERS.swarm + 4]];
    expect(SYSTEM.year).toBeLessThan(PART.player);
    expect(differs.filter((i) => !random.some(([from, to]) => i >= from && i < to))).toEqual([]);
    expect(Buffer.compare(storage.data.subarray(0, 0x121e4 - 20), rom.subarray(GENERAL, GENERAL + 0x121e4 - 20))).toBe(0);
  });

  it('loads in the original, which reads every Pokémon as it is and saves on: that file comes back too', () => {
    const state = full();
    const { out, back, lost, drift, update } = cartRoundTrip(state, game.registries, baseOf(game));
    expect([lost, drift, update]).toEqual([[], [], []]);
    put(out.file);
    state.party.forEach((m, i) => readsMon(PART.party + PARTY.mons + i * 236, m, true));
    // Every 11th of the 540 in the PC.
    state.boxes.flatMap((b) => b.slots).forEach((m, i) => i % 11 === 0 && readsMon(GENERAL + 4 + i * 136, m!, false));
    expect(original.hallOfFame()).not.toBeNull();
    const list = new DataView(original.battleHall()!.buffer);
    expect([1, 495 * 2 + 493].map((i) => list.getUint16(4 + i * 2, true))).toEqual([12, 9999]);
    // The original's own SAVE over our file, and its next start.
    expect(original.save()).toBe(2);
    expect(original.start(original.flash)).toBe(0);
    expect(importCartSave(original.flash, game.registries, baseOf(game)).state).toEqual(back);
  });

  it("loads in the original whatever its trainer's language says, and in ours", () => {
    for (const language of [1, 5, 200]) {
      const file = midGame().player({ language: newGameRecord(game.registries).language ?? 2 }).player({ language }).file();
      expect(original.start(file.slice())).toBe(0);
      const { state } = importCartSave(file, game.registries, baseOf(game));
      put(exportCartSave(state, game.registries).file);
      expect(original.body()[PART.player + 29]).toBe(language);
    }
  });

  it.each(REPLAYS)('comes back as it was, and loads in the original: %s', async (name) => {
    const played = newGame();
    const result = await runReplay(gameDriver(played), readReplay(`${name}.replay`), { name: `${name}.replay`, resolve: resolveReplay, registries: played.registries, seed: 1, repeat: false });
    expect(result.error).toBeUndefined();
    played.advance(30);
    const { state } = played.save();
    const { out, lost, drift, update } = cartRoundTrip(state, played.registries, baseOf(played));
    expect({ lost, drift, update }).toEqual({ lost: [], drift: [], update: [] });
    put(out.file);
  }, 600_000);

  it('goes on in our game too: the file of a game on foot stands where it stood', () => {
    const { registries, state: { packs } } = game;
    const state = full();
    const again = newGame();
    const { state: back } = importCartSave(exportCartSave(state, registries).file, registries, newGameState(newGameRecord(registries), registries, packs, 7));
    again.load({ format: 'lantern-nds-save', version: 1, savedAt: '2009-06-02T14:30:15Z', state: back });
    again.onContinue();
    again.advance(60);
    expect(again.state.player).toMatchObject({ zone: state.player.zone, x: state.player.x, z: state.player.z, y: state.player.y });
    expect(again.canSave()).toBe(true);
  });

  it.skipIf(!JOHTO_ROMS)('leaves Johto behind, says so, and has it again when the played file updates the save', async () => {
    const johto = await playedEnd('j3-falkner.replay');
    johto.advance(30);
    const { state } = johto.save();
    const { out, lost, drift, update } = cartRoundTrip(state, johto.registries, baseOf(johto));
    expect({ lost, drift, update }).toEqual({ lost: [], drift: [], update: [] });
    expect(out.left.map((l) => l.code)).toEqual(expect.arrayContaining(['center', 'johto', 'start']));
    put(out.file);
    // Played on in the original for a while: what it says of Sinnoh is taken, Johto stays, and the player is in Sinnoh.
    const cart = importCartSave(out.file, johto.registries, baseOf(johto)).state;
    cart.playTime.hours++;
    cart.money += 100;
    const u = updateFromCart(state, cart, johto.registries, baseOf(johto));
    if (typeof u === 'string') throw new Error(u);
    expect(u.state.money).toBe(cart.money);
    expect([u.state.pokegear, u.state.badges.filter((b) => b.startsWith('hgss:')), u.state.flags['hgss:FLAG_GOT_POKEGEAR' as Id]]).toEqual([state.pokegear, state.badges.filter((b) => b.startsWith('hgss:')), true]);
    johto.load({ format: 'lantern-nds-save', version: 1, savedAt: '2009-06-02T14:30:15Z', state: u.state });
    johto.onContinue();
    johto.advance(60);
    expect(johto.state.player.zone).toMatch(/^platinum:/);
    expect(johto.canSave()).toBe(true);
  }, 600_000);
});
