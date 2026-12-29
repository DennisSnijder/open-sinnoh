/**
 * The bundled mods on together, headless (both ROMs): Aurora Isle, the Fogbound Valley and Johto load in any order the player
 * turned them on in, and on Canalave City's dock each boat still sails with the others' people there.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { readPackFolder, type Id, type PackData } from '@opensinnoh/core';
import { gameDriver, loadGamePacks, PackMismatchError } from '@opensinnoh/game';
import { johtoGame, johtoPacks, playedEnd, readJohtoReplay, resolveJohtoReplay, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { runReplay } from '../replay.ts';
import { anchoredDriver, chainAnchor } from './checkpoints-anchors.ts';

const CANALAVE = 'platinum:MAP_HEADER_CANALAVE_CITY';
const folder = (id: string) => join(import.meta.dirname, `../../packs/${id}`);
const bundled = (id: string) => readPackFolder((p) => (existsSync(join(folder(id), p)) ? readFileSync(join(folder(id), p), 'utf8') : undefined), `packs/${id}`);

describe.skipIf(!JOHTO_ROMS)('the bundled mods on together (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  const aurora = bundled('aurora-isle');
  const fogbound = bundled('fogbound-valley');
  const all = () => {
    const { platinum, hgss, johto } = johtoPacks();
    return [platinum, hgss, johto, aurora, fogbound];
  };

  it('load in either order, with everyone on the dock', () => {
    const [platinum, hgss, johto] = all() as [never, never, never];
    for (const packs of [all(), [platinum, hgss, fogbound, aurora, johto]]) {
      const labels = loadGamePacks(packs).registries.zones.get(CANALAVE)!.events.objects.map((o) => o.label);
      expect(labels).toEqual(expect.arrayContaining(['johto:Canalave_Sailor', 'aurora-isle:Canalave_Halvard']));
    }
  });

  it("Aurora Isle's quest plays from the dock and back", async () => {
    const game = johtoGame(1, all());
    const quest = readFileSync(join(folder('aurora-isle'), 'replays/quest.replay'), 'utf8').replace(/^party .*\n/gm, '');
    const result = await runReplay(anchoredDriver(gameDriver(game), await chainAnchor('cp11.replay', 1)), quest, { registries: game.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    expect(game.state.player).toMatchObject({ zone: CANALAVE, x: 44, z: 750 });
  }, 600_000);

  it("the ship home after Johto's League, and the friend on the dock", async () => {
    const start = savedGame(await playedEnd('j11-ending.replay'));
    const game = johtoGame(1, all());
    const home = readJohtoReplay('j11-home.replay').replace(/^from .*$/m, '');
    const result = await runReplay(anchoredDriver(gameDriver(game), JSON.stringify(start)), home, { registries: game.registries, seed: 1, resolve: resolveJohtoReplay });
    expect(result.error).toBeUndefined();
    expect(game.state.player.zone).toBe(CANALAVE);
  }, 900_000);

  const copy = (save: SaveEnvelope) => JSON.parse(JSON.stringify(save)) as SaveEnvelope;
  /** The mods' people on these two maps, whose own have lower local ids. */
  const modPeople = (g: ReturnType<typeof johtoGame>) => g.state.objects.map((o) => o.localId).filter((id) => id >= 100);

  it('turned on over a save on the dock or on Route 210: their people are there at once, as after coming back', async () => {
    const { platinum, hgss } = johtoPacks();
    const finished = JSON.parse(await chainAnchor('cp11.replay', 1)) as SaveEnvelope;
    finished.state.flags['platinum:FLAG_GAME_COMPLETED' as Id] = true;
    for (const [zone, x, z, y, people] of [[CANALAVE, 44, 750, 16, [160, 161]], ['platinum:MAP_HEADER_ROUTE_210_NORTH', 548, 525, 0, [100]]] as const) {
      const start = copy(finished);
      Object.assign(start.state.player, { zone, x, z, y, facing: 'right' });
      start.state.objects = [];
      start.state.follower = null;
      const without = johtoGame(1, [platinum, hgss]);
      without.load(start, 'arrival');
      const save = savedGame(without);
      expect(modPeople(without)).toEqual([]);
      const game = johtoGame(1, all());
      game.load(copy(save));
      expect(modPeople(game), zone).toEqual(people);
      const { state } = savedGame(game);
      expect(modPeople(game)).toEqual(people);
      // The place is as it was saved: the player, the game's own people, its flags and vars.
      const own = (of: Record<string, unknown>) => Object.fromEntries(Object.entries(of).filter(([id]) => id.startsWith('platinum:')));
      expect(state.player).toEqual(save.state.player);
      expect(state.objects.map((o) => o.localId).filter((id) => id < 100)).toEqual(save.state.objects.map((o) => o.localId));
      expect([own(state.flags), own(state.vars)]).toEqual([own(save.state.flags), own(save.state.vars)]);
      game.load(copy(save), 'arrival');
      savedGame(game);
      expect(modPeople(game)).toEqual(people);
      // Off again: gone.
      without.load(copy({ ...save, state }));
      expect(modPeople(without)).toEqual([]);
    }
  }, 600_000);

  it('a save in Johto does not open with Johto off, also one saved there so; with Johto on it goes on', async () => {
    const { platinum, hgss, johto } = johtoPacks();
    const save = savedGame(await playedEnd('j7-mineral.replay'));
    const off: PackData[] = [platinum, hgss, aurora, fogbound];
    const refusal = (env: SaveEnvelope) => {
      try {
        johtoGame(1, off).load(copy(env));
      } catch (e) {
        if (e instanceof PackMismatchError) return e.closed;
        throw e;
      }
      return null;
    };
    const closed = { addon: 'hgss', place: loadGamePacks(off).registries.zones.get(save.state.player.zone)!.name };
    expect(refusal(save)).toEqual(closed);
    // v0.36 opened it, and saved it there: Johto out of the packs, what it kept put away.
    const there = copy(save);
    const take = <T>(of: Record<Id, T>) => {
      const mine = Object.entries(of).filter(([id]) => id.startsWith('johto:'));
      for (const [id] of mine) delete of[id as Id];
      return Object.fromEntries(mine) as Record<Id, T>;
    };
    there.state.packs = there.state.packs.filter((p) => p.id !== 'johto');
    there.state.modsOff = [{ id: 'johto', version: '0.11.1', date: there.state.gameTime.now.date, flags: take(there.state.flags), vars: take(there.state.vars) }];
    expect(refusal(there)).toEqual(closed);
    const game = johtoGame(1, [...off, johto]);
    expect(game.load(copy(there)).restored).toEqual(['johto']);
    const { state } = savedGame(game);
    expect([state.player, state.flags, state.vars]).toEqual([save.state.player, save.state.flags, save.state.vars]);
    // Walks on, and out.
    game.press('down');
    game.advance(200);
    game.release('down');
    expect(savedGame(game).state.player).not.toEqual(save.state.player);
  }, 600_000);

  it('a save back in Canalave opens without Johto, whatever Pokémon Center and lift of Johto came last', async () => {
    const { platinum, hgss } = johtoPacks();
    for (const end of ['j5-plain.replay', 'j7-mineral.replay']) {
      const save = savedGame(await playedEnd(end));
      const { state } = save;
      expect(state.blackOut).toMatch(/^hgss:/);
      Object.assign(state.player, { zone: CANALAVE, x: 44, z: 750, y: 16 });
      state.objects = [];
      state.partyFollower = null;
      const game = johtoGame(1, [platinum, hgss]);
      game.load(copy(save));
      // The Pokémon Center of the town the player is in.
      expect(game.state.blackOut).toBe('platinum:MAP_HEADER_CANALAVE_CITY_POKECENTER_1F');
      expect(game.state.specialLocation?.zone ?? 'platinum:').toMatch(/^platinum:/);
      // Without HeartGold too, once nothing of it is carried.
      const alien = (value: unknown) => /"(hgss|johto):/.test(JSON.stringify(value));
      state.party = state.party.filter((m) => !alien(m));
      for (const b of state.boxes) b.slots = b.slots.map((m) => (alien(m) ? null : m));
      state.daycare.mons = state.daycare.mons.map((m) => (alien(m) ? null : m)) as typeof state.daycare.mons;
      for (const [pocket, slots] of Object.entries(state.bag)) if (Array.isArray(slots)) (state.bag as Record<string, unknown>)[pocket] = slots.filter((s) => !alien(s));
      if (alien(state.registeredItem)) state.registeredItem = null as never;
      const alone = johtoGame(1, [platinum]);
      alone.load(copy(save));
      expect(alone.state.blackOut).toBe('platinum:MAP_HEADER_CANALAVE_CITY_POKECENTER_1F');
    }
  }, 600_000);
});
