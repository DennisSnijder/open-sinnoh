/**
 * An add-on's places are open while a mod that opens them (`PackManifest.opens`) is on, as Johto opens HeartGold's: with
 * the mod off a save that stands in one does not load, and one that is back in the base game keeps no way there.
 */
import { describe, expect, it } from 'vitest';
import type { GameState, Labels, SaveEnvelope } from '@opensinnoh/contracts';
import type { Id, PackData } from '@opensinnoh/core';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';
import { checkSave, createGame, PackMismatchError, saveToJson } from './index.ts';
import { loadGamePacks } from './packs.ts';
import { CountingStubLog } from './stub-log.ts';

const base = readPack('fixture');
const f = (n: string) => `fixture:${n}` as Id;
const SHORE = 'land:SHORE' as Id;
const blank = { registries: {}, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' as const };
/** The add-on: one place, with a Pokémon Center's blackout spawn. */
const land: PackData = {
  ...blank,
  manifest: { id: 'land', name: 'Land', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], addon: true },
  registries: { zones: [{ ...base.registries.zones!.find((z) => z.id === f('ROOM'))!, id: SHORE, name: 'Far Shore' }] },
};
const mod = (id: string, more: Partial<PackData['manifest']> = {}): PackData => ({
  ...blank,
  manifest: { id, name: id, version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '*', land: '^1.0.0' }, loadAfter: [], ...more },
  registries: { flags: [{ id: `${id}:FLAG_LANDED` as Id, initial: false, scope: 'saved' }] },
});
const boat = mod('boat', { opens: 'land' });
const other = mod('other');

const check = (env: SaveEnvelope, ...packs: PackData[]) => {
  const { registries, loaded, labels } = loadGamePacks([base, ...packs]);
  return checkSave(JSON.parse(saveToJson(env)), registries, loaded.order, labels as Labels);
};
function saved(packs: PackData[], edit: (s: GameState) => void): SaveEnvelope {
  const env = createGame({ packs: [base, ...packs], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' }).save();
  edit(env.state);
  return env;
}
const refusal = (run: () => unknown): PackMismatchError => {
  try {
    run();
  } catch (e) {
    if (e instanceof PackMismatchError) return e;
    throw e;
  }
  throw new Error('it loaded');
};
const ashore = (s: GameState) => {
  s.player.zone = SHORE;
  s.flags['boat:FLAG_LANDED' as Id] = true;
};

describe("an add-on's places and the mod that opens them", () => {
  it('a save that stands there does not load without the mod, whichever others are on, and says where', () => {
    const env = saved([land, boat, other], ashore);
    expect(check(env, land, boat).change.removed).toEqual(['other@1.0.0']);
    for (const packs of [[land], [land, other]]) {
      const e = refusal(() => check(env, ...packs));
      expect(e.closed).toEqual({ addon: 'land', place: 'Far Shore' });
      expect(e.needed).toContain('boat@1.0.0');
    }
  });

  it('nor one that was saved there with the mod off already; with the mod on again it goes on', () => {
    const env = saved([land, boat], ashore);
    // As v0.36 left it: the mod out of the pack set, what it kept put away.
    env.state.packs = env.state.packs.filter((p) => p.id !== 'boat');
    delete env.state.flags['boat:FLAG_LANDED' as Id];
    env.state.modsOff = [{ id: 'boat', version: '1.0.0', date: env.state.gameTime.now.date, flags: { ['boat:FLAG_LANDED' as Id]: true }, vars: {} }];
    expect(refusal(() => check(env, land)).closed).toEqual({ addon: 'land', place: 'Far Shore' });
    const on = check(env, land, boat);
    expect(on.change).toMatchObject({ added: ['boat@1.0.0'], restored: ['boat'], dropped: 0 });
    expect(on.env.state).toMatchObject({ player: env.state.player, flags: { 'boat:FLAG_LANDED': true } });
  });

  it('a mod that goes there without `opens` (made before it) plays on', () => {
    expect(check(saved([land, other], (s) => (s.player.zone = SHORE)), land, other).env.state.player.zone).toBe(SHORE);
  });

  it('back in the base game, nothing leads there any more: the lift, the way out, the Pokémon Center', () => {
    const at = (zone: Id) => ({ zone, warp: -1, x: 15, z: 18, facing: 'down' as const });
    const back = (s: GameState, zone: Id) => {
      s.player.zone = zone;
      s.previousZone = SHORE;
      s.specialLocation = at(SHORE);
      s.escapeLocation = { zone: SHORE, x: 15, z: 18, facing: 'down' };
      s.blackOut = SHORE;
    };
    // With the add-on and without it. The town's own Pokémon Center (behind one of its doors) takes the player in a blackout.
    for (const packs of [[land], []]) {
      const { state } = check(saved([land, boat], (s) => back(s, f('TOWN'))), ...packs).env;
      expect(state).toMatchObject({ previousZone: f('TOWN'), specialLocation: null, blackOut: f('ROOM') });
      expect(state.escapeLocation).toBeUndefined();
      // None in reach: the start's.
      expect(check(saved([land, boat], (s) => back(s, f('ROUTE_W'))), ...packs).env.state.blackOut).toBeUndefined();
    }
    // The base game's own stay, and with the mod on so do the add-on's.
    const home = saved([land, boat], (s) => {
      back(s, f('ROUTE_W'));
      s.specialLocation = at(f('TOWN'));
      s.blackOut = f('ROOM');
    });
    expect(check(home, land).env.state).toMatchObject({ specialLocation: at(f('TOWN')), blackOut: f('ROOM') });
    expect(check(saved([land, boat], (s) => back(s, f('TOWN'))), land, boat).env.state).toMatchObject({ specialLocation: at(SHORE), blackOut: SHORE });
  });
});
