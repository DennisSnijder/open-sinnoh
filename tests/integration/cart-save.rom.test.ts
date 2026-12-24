/**
 * Platinum cartridge saves on the real ROM (OPENSINNOH_NDS_ROM; docs/research/cartridge-save.md). The saves are made up
 * by our own writer (tests/fixtures/cart-save.ts); the layout they and the reader share is checked against the ROM's code.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newGameRecord, type AppView, type GameState, type StartMenuView } from '@opensinnoh/contracts';
import { Prng, type Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { importCartSave } from '@opensinnoh/cart-save';
import { CountingStubLog, createGame, newGameState, saveToJson, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { NitroFs } from '@opensinnoh/nds';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { PART } from '../../packages/cart-save/src/map.ts';
import { liftOf } from '../../packages/world/src/platform-lift.ts';
import { midGame, Part, type CartWriter } from '../fixtures/cart-save.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const pt = (name: string) => `platinum:${name}` as Id;
const zone = (name: string) => pt(`MAP_HEADER_${name}`);
const envelope = (state: GameState) => ({ format: 'lantern-nds-save', version: 1, savedAt: '2009-06-02T14:30:15Z', state });
const newGame = (now = '2009-06-02T14:31:00Z') => createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => now });

/** Brings `w` over the way the app does and goes on from it. */
function bring(w: CartWriter) {
  // Taken up years after it was saved, as a real one is.
  const game = newGame('2026-12-24T10:00:00Z');
  // The ROM's own language, so the test holds on every build.
  w.player({ language: newGameRecord(game.registries).language ?? 2 });
  const result = importCartSave(w.file(), game.registries, newGameState(newGameRecord(game.registries), game.registries, game.state.packs, 7));
  game.load(envelope(structuredClone(result.state)));
  game.onContinue();
  game.advance(60);
  return { game, ...result };
}

const press = (game: Game, b: 'x' | 'b' | 'up' | 'down' | 'left' | 'right', held = 2, after = 20) => {
  game.press(b);
  game.advance(held);
  game.release(b);
  game.advance(after);
};

/** Takes one step in each direction that is free, and says how many tiles the player moved in all. */
function walk(game: Game): number {
  let moved = 0;
  for (const dir of ['down', 'left', 'right', 'up'] as const) {
    const { x, z } = game.state.player;
    press(game, dir, 12, 40);
    moved += Math.abs(game.state.player.x - x) + Math.abs(game.state.player.z - z);
  }
  return moved;
}

function openMenus(game: Game): string[] {
  press(game, 'x');
  const menu = game.app() as StartMenuView;
  expect(menu.app).toBe('start-menu');
  const opened: string[] = [];
  menu.entries.forEach((e, i) => {
    if (e.id === 'exit') return;
    game.tap(`entry:${i}`);
    game.advance(40);
    opened.push(game.app()!.app);
    for (let k = 0; k < 4 && (game.app() as AppView | null)?.app !== 'start-menu'; k++) press(game, 'b', 2, 40);
    expect(game.app()?.app).toBe('start-menu');
  });
  press(game, 'b', 2, 30);
  expect(game.app()).toBeNull();
  return opened;
}

describe.skipIf(!ROM)('a Platinum cartridge save (OPENSINNOH_NDS_ROM)', () => {
  it("lies as the ROM's save table has it: each part's place from the sizes its own code gives", () => {
    const fs = new NitroFs(new Uint8Array(readFileSync(ROM!)));
    const { arm9RamAddress: base } = fs.header;
    const code = fs.arm9();
    const view = new DataView(code.buffer, code.byteOffset, code.byteLength);
    const u32 = (at: number) => (at + 4 <= code.length ? view.getUint32(at, true) : 0);
    // 38 entries of { id, block, size function, init function }: ids 0 to 37, the last (the PC boxes) in block 1.
    const isTable = (at: number) => Array.from({ length: 38 }, (_, i) => u32(at + i * 16) === i && u32(at + i * 16 + 4) === (i === 37 ? 1 : 0)).every(Boolean);
    const tables: number[] = [];
    for (let at = 0; at + 38 * 16 <= code.length; at += 4) if (u32(at) === 0 && u32(at + 16) === 1 && isTable(at)) tables.push(at);
    expect(tables).toHaveLength(1);
    /** Runs a Thumb function that returns a constant. */
    const constant = (address: number): number => {
      let r0 = 0;
      for (let at = (address & ~1) - base; ; at += 2) {
        const op = view.getUint16(at, true);
        if (op === 0x4770) return r0; // bx lr
        if (op >> 8 === 0x20) r0 = op & 0xff; // mov r0, #n
        else if (op >> 8 === 0x30) r0 += op & 0xff; // add r0, #n
        else if (op >> 11 === 0 && (op & 0x3f) === 0) r0 <<= (op >> 6) & 31; // lsl r0, r0, #n
        else if (op >> 8 === 0x48) r0 = u32(((at + base + 4) & ~3) - base + (op & 0xff) * 4); // ldr r0, [pc, #n]
        else throw new Error(`not a constant: ${op.toString(16)} at ${at.toString(16)}`);
      }
    };
    // Each part takes its size, 1 to 4 bytes of padding, and 4 for a checksum (SaveBlockInfo).
    const places: number[] = [];
    let next = 0;
    for (let i = 0; i < 38; i++) {
      const size = constant(u32(tables[0]! + i * 16 + 8));
      if (i === 37) {
        expect(next + 0x14).toBe(0xcf2c);
        next = 0;
      }
      places.push(next);
      next += size + (4 - (size % 4)) + 4;
    }
    expect(next + 0x14).toBe(0x121e4);
    // The parts by their place in the table (decomp save_table.c).
    const order = ['system', 'player', 'party', 'bag', 'varsFlags', 'poketch', 'field', 'pokedex', 'daycare', 'palPad', 'misc', 'objects', 'underground', 'regulation', 'imageClips', 'mailbox', 'poffins', 'mixedRng', 'journal', 'trainerCase', 'records', 'seals', 'chatot', 'frontier', 'ribbons', 'encounters', 'globalTrade', 'tv', 'rankings', 'wifiList', 'wifiHistory', 'mysteryGift', 'palPark', 'linkContest', 'words'];
    expect(Object.fromEntries(Object.keys(PART).map((k) => [k, places[order.indexOf(k)]]))).toEqual(PART);
  });

  it('goes on in the middle of the game: walks, opens every menu, saves again', () => {
    const { game, state, summary, dropped } = bring(midGame());
    expect(summary).toMatchObject({ name: 'Ari', badges: 5, boxed: 12, zone: zone('HEARTHOME_CITY'), playTime: { hours: 31, minutes: 7, seconds: 42 } });
    expect(dropped).toEqual([{ code: 'link', count: 1 }]);
    expect(game.state.player).toMatchObject({ zone: zone('HEARTHOME_CITY'), x: 465, z: 699 });
    expect(game.state.blackOut).toBe(zone('HEARTHOME_CITY_POKECENTER_1F'));
    expect(state.party.map((m) => [m.species, m.met.zone, m.isEgg])).toEqual([
      [pt('SPECIES_GROTLE'), zone('ROUTE_201'), false],
      [pt('SPECIES_STARAVIA'), zone('ROUTE_201'), false],
      [pt('SPECIES_LUXIO'), expect.stringContaining('OREBURGH_MINE'), false],
      [pt('SPECIES_HAPPINY'), zone('HEARTHOME_CITY'), true],
    ]);
    expect(state.party[1]!.mail).toMatchObject({ item: pt('ITEM_GRASS_MAIL'), writer: { name: 'Ari' }, icons: [{ species: pt('SPECIES_GROTLE'), form: 0 }, { species: pt('SPECIES_PIKACHU'), form: 0 }] });
    expect(state.party[1]!.mail!.sentences.map((s) => typeof s?.template)).toEqual(['string', 'undefined', 'undefined']);
    expect(state.daycare.mons.map((m) => [m?.mon.species, m?.steps])).toEqual([[pt('SPECIES_PACHIRISU'), 300], [pt('SPECIES_BUIZEL'), 120]]);
    expect(state.registeredItem).toBe(pt('ITEM_BICYCLE'));
    // The people the save holds are placed again, the rest of the map's as it lists them.
    expect(state.objects.map((o) => [o.localId, o.x, o.z])).toEqual([[0, 487, 714], [1, 478, 722]]);

    expect(walk(game)).toBeGreaterThanOrEqual(2);
    expect(openMenus(game)).toEqual(['pokedex', 'party', 'bag', 'trainer-card', 'save', 'options']);
    expect(game.canSave()).toBe(true);
    const again = game.save();
    const next = newGame();
    next.load(JSON.parse(saveToJson(again)) as unknown);
    next.advance(60);
    const { party, boxes, bag, flags, vars, player, daycare, pokedex, poketch, berryPatches, records } = again.state;
    expect(next.save().state).toMatchObject({ party, boxes, bag, flags, vars, player, daycare, pokedex, poketch, berryPatches, records });
  });

  it('keeps every flag and var by its number, the whole range', () => {
    const w = midGame();
    const flags = Array.from({ length: 2911 }, (_, i) => i + 1).filter((n) => (n * 7919) % 3 === 0 && n !== 2406 && n !== 2401);
    const lobby = [0x40b7, 0x40ba, 0x40bc, 0x40bf, 0x40d8];
    for (const n of flags) w.flag(n);
    for (let v = 0x4000; v < 0x4120; v++) w.var(v, lobby.includes(v) ? 0 : (v * 40503) & 0xffff);
    const game = newGame();
    w.player({ language: newGameRecord(game.registries).language ?? 2 });
    const { state } = importCartSave(w.file(), game.registries, newGameState(newGameRecord(game.registries), game.registries, game.state.packs, 7));
    const numberOf = (kind: 'flags' | 'vars', id: string) => game.registries[kind].get(id as Id)!.sourceIndex!;
    const mid = [144, 2400, 2482, 2483, 2487, 2489, 2490, 2491, 2500, 2511];
    expect(Object.keys(state.flags).map((f) => numberOf('flags', f)).sort((a, b) => a - b)).toEqual([...new Set([...flags, ...mid])].sort((a, b) => a - b));
    expect(Object.fromEntries(Object.entries(state.vars).map(([v, n]) => [numberOf('vars', v), n]))).toEqual(
      Object.fromEntries(Array.from({ length: 0x120 }, (_, i) => 0x4000 + i).filter((v) => !lobby.includes(v) && ((v * 40503) & 0xffff) !== 0).map((v) => [v, (v * 40503) & 0xffff])),
    );
  });

  it('never makes a save of ours that does not load, whatever bytes the parts hold', () => {
    const game = newGame();
    const base = newGameState(newGameRecord(game.registries), game.registries, game.state.packs, 7);
    const rng = new Prng(0x5eed);
    const bad: string[] = [];
    // Every part but the trainer's language, the place and the script's flags and vars, one at a time and then together.
    const parts = Object.entries(PART).filter(([name]) => !['player', 'field', 'varsFlags'].includes(name));
    const ends = [...Object.values(PART), 0xcf18].sort((a, b) => a - b);
    for (let round = 0; round < parts.length * 2 + 60; round++) {
      const w = midGame().player({ language: newGameRecord(game.registries).language ?? 2 });
      const noisy = round < parts.length * 2 ? [parts[round % parts.length]!] : parts;
      for (const [, at] of noisy) for (let i = at; i < ends.find((e) => e > at)! - 8; i++) w.general.u8(i, rng.next() & 0xff);
      if (round >= parts.length * 2) {
        for (let i = 73444; i < 74183; i++) w.storage.u8(i, rng.next() & 0xff);
        // Whole Pokémon with any numbers in them (species, moves, forms, places met, status), checksums right.
        const n = (max: number) => rng.next() % (max + 1);
        for (let i = 0; i < 40; i++) {
          w.box(i % 18, i % 30, {
            species: n(520), pid: n(0xffff) * 0x10000 + n(0xffff), exp: n(0xffff) * 64, item: n(600), friendship: n(255), ability: n(255), markings: n(255), language: n(255), form: n(31), egg: n(1) === 1, pokerus: n(255), ball: n(255), ivs: Array.from({ length: 6 }, () => n(31)), evs: Array.from({ length: 6 }, () => n(255)),
            condition: Array.from({ length: 6 }, () => n(255)), moves: [[n(600), n(255), n(255)]], ribbons: { sinnoh: n(0xffff) * 0x10000 + n(0xffff), hoenn: n(0xffff) * 0x10000, contest: n(0xffff) }, met: { place: n(3100), level: n(127), date: [n(255), n(255), n(255)] }, eggMet: { place: n(3100), date: [n(255), n(255), n(255)] },
          });
        }
        w.fame = new Part(0x2ab0);
        for (let i = 0; i < 10924; i++) w.fame.u8(i, rng.next() & 0xff);
      }
      const what = noisy.map(([name]) => name).join(' ');
      try {
        game.load(envelope(importCartSave(w.file(), game.registries, base).state));
        game.advance(2);
      } catch (e) {
        bad.push(`${what}: ${(e as Error).message}`);
      }
    }
    expect([...new Set(bad)]).toEqual([]);
  }, 240_000);

  it('leaves out nobody a map lists: every object of every map, as the cartridge has it, comes over', () => {
    const { registries, state } = newGame();
    const base = newGameState(newGameRecord(registries), registries, state.packs, 7);
    const number = (id: Id) => registries.zones.get(id)!.sourceIndex!;
    const w = midGame().player({ language: newGameRecord(registries).language ?? 2 });
    const missing: string[] = [];
    let people = 0;
    let standIns = 0;
    const zones = [...registries.zones.values()].filter((z) => z.sourceIndex !== undefined);
    // 63 slots beside the player's: several maps to a save.
    const all = zones.flatMap((z) => z.events.objects.map((e) => ({ z, e })));
    for (let i = 0; i < all.length; i += 63) {
      const some = all.slice(i, i + 63);
      w.general.bytes.fill(0, PART.objects + 80, PART.objects + 64 * 80);
      some.forEach(({ z, e }, k) => {
        // The ROM flags a clone by its script and names its map; a border's stand-in has no script and no flag.
        const flagged = e.cloneOf && e.cloneLocalId === undefined;
        w.object(k + 1, { localId: e.localId, map: z.sourceIndex!, sprite: 18, type: e.movementType, x: e.x, z: e.z, script: flagged ? 0xffff : 0, flag: flagged ? number(e.cloneOf!) : 0 });
        if (e.cloneLocalId !== undefined) standIns++;
      });
      const { state: got } = importCartSave(w.file(), registries, base);
      people += got.objects.length;
      const key = (o: { zone: Id; localId: number; cloneOf?: Id }) => `${o.zone} ${o.localId} ${o.cloneOf ?? ''}`;
      const have = got.objects.map(key);
      for (const { z, e } of some) if (!have.includes(key({ zone: z.id, localId: e.localId, ...(e.cloneOf ? { cloneOf: e.cloneOf } : {}) }))) missing.push(`${z.id} ${e.localId}`);
    }
    expect(missing).toEqual([]);
    expect(people).toBe(all.length);
    expect(standIns).toBeGreaterThan(0);
  });

  it.each([
    ['the Union Room', { map: 466, x: 7, z: 7, facing: 0 }],
    ['a map that is not there', { map: 9999, x: 7, z: 7, facing: 0 }],
    ['a place outside its map', { map: 101, x: 200, z: 200, facing: 0 }],
  ])('a save in %s goes on outside the last Pokémon Center', (_, at) => {
    const { game, dropped, summary } = bring(midGame().location(0, at));
    expect(dropped).toContainEqual({ code: 'place', count: 1 });
    expect(summary.zone).toBe(zone('HEARTHOME_CITY'));
    expect(game.state.player).toMatchObject({ zone: zone('HEARTHOME_CITY'), x: 465, z: 698 });
    // The ground's own height, which midGame writes for the tile below it.
    expect(game.state.player.y).toBe(32);
    expect(walk(game)).toBeGreaterThanOrEqual(1);
    expect(game.canSave()).toBe(true);
    // The way there is used up: the next load stays where the player is.
    expect(game.state.flags[pt('FLAG_COMMUNICATION_CLUB_ACCESSIBLE')]).not.toBe(true);
  });

  it('stands in every map a player can save in, without an error', () => {
    const game = newGame();
    const base = newGameState(newGameRecord(game.registries), game.registries, game.state.packs, 7);
    // One place per map: beside the first way out, where a player who came in stands.
    const spots = [...game.registries.zones.values()].flatMap((z) => {
      const w = z.events.warps[0];
      return w && z.sourceIndex ? [{ zone: z.id, at: { map: z.sourceIndex, x: w.x, z: w.z, facing: 0 } }] : [];
    });
    expect(spots.length).toBeGreaterThan(400);
    const bad: string[] = [];
    for (const [i, spot] of spots.entries()) {
      // Every fifth: the whole set is a zone sweep's work (zone-sweep.rom.test.ts).
      if (i % 5) continue;
      try {
        const w = midGame().location(0, spot.at).player({ language: newGameRecord(game.registries).language ?? 2 });
        // A map with a platform lift saves which one and where it stands.
        if (liftOf(spot.zone) >= 0) w.general.u32(PART.misc + 1792, 7).u16(PART.misc + 1796, 0, liftOf(spot.zone));
        const { state, dropped } = importCartSave(w.file(), game.registries, base);
        game.load(envelope(state));
        game.advance(5);
        if (!dropped.some((d) => d.code === 'place') && state.player.zone !== spot.zone) bad.push(`${spot.zone}: ${state.player.zone}`);
      } catch (e) {
        bad.push(`${spot.zone}: ${(e as Error).message}`);
      }
    }
    expect(bad).toEqual([]);
  }, 240_000);
});
