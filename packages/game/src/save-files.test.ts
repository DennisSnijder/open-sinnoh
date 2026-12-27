import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGame } from './game.ts';
import { checkSave } from './save.ts';
import { NewerSaveError, NotASaveError, PackMismatchError, SaveError } from './save-errors.ts';
import { SAVE_SCHEMA_VERSION } from './save-schema.ts';
import { saveToJson } from './storage.ts';
import type { GameState, SaveEnvelope } from '@opensinnoh/contracts';
import { createPokemon, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, JOURNAL_EVENT } from '@opensinnoh/contracts';
import { loadGamePacks } from './packs.ts';
import { CountingStubLog } from './stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const newGame = () => createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });

/** `release-v0.8.json` was written by the v0.8 release (git tag v0.8) on the fixture pack; the save format has not changed since. */
const release = () => JSON.parse(readFileSync(join(import.meta.dirname, '../test/saves/release-v0.8.json'), 'utf8')) as { savedAt: string; state: Record<string, unknown> };

describe('save files from other places', () => {
  it("loads the previous release's save and exports it again unchanged in meaning", () => {
    const game = newGame();
    game.load(release());
    expect(game.state.names.player).toBe('Ari');
    expect(game.state.party).toHaveLength(1);
    expect(game.state.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    // Exported and imported again (what Options › Data does): the same state.
    const again = newGame();
    again.load(JSON.parse(saveToJson(game.save())));
    expect(again.state).toEqual(game.state);
  });

  it('says what is wrong with a file that is not a usable save', () => {
    const game = newGame();
    expect(() => game.load({ hello: 'world' })).toThrow(NotASaveError);
    expect(() => game.load([1, 2])).toThrow(NotASaveError);
    expect(() => game.load(null)).toThrow(NotASaveError);
    const newer = release();
    newer.state.schemaVersion = SAVE_SCHEMA_VERSION + 1;
    expect(() => game.load(newer)).toThrow(NewerSaveError);
    expect(() => game.load(newer)).toThrow(/newer version of OpenSinnoh/);
    // A field this version does not know: most likely a newer one's, which adds them without a new schema number.
    const field = release();
    (field.state as Record<string, unknown>).tomorrow = 1;
    expect(() => game.load(field)).toThrow(NewerSaveError);
    expect(() => game.load(field)).toThrow('state.tomorrow: unknown field');
    const damaged = release();
    delete damaged.state.names;
    expect(() => game.load(damaged)).toThrow(SaveError);
    expect(() => game.load(damaged)).not.toThrow(NotASaveError);
    expect(() => game.load(damaged)).not.toThrow(NewerSaveError);
  });

  it('a __proto__ in the file is an unknown field, not a way past the checks', () => {
    const text = JSON.stringify(newGame().save());
    const load = (from: string, to: string) => () => {
      expect(text).toContain(from);
      newGame().load(JSON.parse(text.replace(from, to)));
    };
    expect(load('"state":{', '"state":{"__proto__":{"safari":{"balls":"many"}},')).toThrow(/invalid save: state\.__proto__: unknown field/);
    expect(load('"state":{', '"state":{"toString":1,')).toThrow(/invalid save: state\.toString: unknown field/);
    expect(load('"flags":{', '"flags":{"__proto__":true,')).toThrow(/invalid save: state\.flags\.__proto__: unknown field/);
    // The kind of a tagged value.
    expect(load('"mapFeatures":null', '"mapFeatures":{"kind":"toString"}')).toThrow(/invalid save: state\.mapFeatures\.kind: expected one of/);
  });

  it('a pack mismatch lists what the save needs and what it lacks', () => {
    const game = newGame();
    const file = release();
    file.state.packs = [{ id: 'fixture', version: '0.2.0' }];
    try {
      game.load(file);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PackMismatchError);
      expect((e as PackMismatchError).needed).toEqual(['fixture@0.2.0']);
      expect((e as PackMismatchError).extra).toEqual(['fixture@0.1.0']);
    }
  });
});

/** Every value of `was` that `now` has differently or not at all, by path. */
function lost(was: unknown, now: unknown, at = 'state'): string[] {
  if (was === null || typeof was !== 'object') return Object.is(was, now) ? [] : [`${at}: ${JSON.stringify(was)} → ${JSON.stringify(now)}`];
  if (now === null || typeof now !== 'object') return [`${at}: gone`];
  if (Array.isArray(was) && was.length !== (now as unknown[]).length) return [`${at}: ${was.length} → ${(now as unknown[]).length}`];
  return Object.entries(was).flatMap(([k, v]) => lost(v, (now as Record<string, unknown>)[k], `${at}.${k}`));
}

describe("the releases' own saves", () => {
  // Each written by that release's code on the fixture pack (only our own ids): v0.8's save filled (party, a box, the Day
  // Care, money, mail and the journal) and played on. One release for each version of the save since.
  const files = readdirSync(join(import.meta.dirname, '../test/saves')).filter((f) => f.startsWith('release-v0.') && f.endsWith('-beta.json'));

  it.each(files)('%s loads with every value it had', (file) => {
    const env = JSON.parse(readFileSync(join(import.meta.dirname, '../test/saves', file), 'utf8')) as SaveEnvelope;
    const base = loadGamePacks([readPack('fixture')]);
    const { env: loaded, change } = checkSave(structuredClone(env), base.registries, base.loaded.order, base.labels);
    expect(change).toMatchObject({ dropped: 0, removed: [], added: [] });
    expect(lost({ ...env.state, schemaVersion: SAVE_SCHEMA_VERSION }, loaded.state)).toEqual([]);
    const game = newGame();
    game.load(env);
    expect(game.save().state).toMatchObject({ party: loaded.state.party, boxes: loaded.state.boxes, bag: loaded.state.bag, flags: loaded.state.flags, money: 4321, coins: 55 });
  });
});

describe('saves and mods (the pack-set rule)', () => {
  const FIXTURE = readPack('fixture');
  const MOD = readPack('demo-mod');
  const game = (mod: boolean) => createGame({ packs: mod ? [FIXTURE, MOD] : [FIXTURE], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
  /** A save made with the mod on, edited. */
  const withMod = (edit: (s: GameState) => void = () => {}) => {
    const env = JSON.parse(saveToJson(game(true).save())) as SaveEnvelope;
    edit(env.state);
    return env;
  };
  const testPokemon = (): Pokemon =>
    createPokemon(dexOf(loadGamePacks([FIXTURE]).registries), { species: 'fixture:SPECIES_MOSSLET' as Id, level: 5, pid: 1, ivs: 10, otId: 1, otName: 'Ari', otGender: 'female', ball: 'fixture:ITEM_CAPTURE_ORB' as Id });
  const refusal = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      expect(e).toBeInstanceOf(PackMismatchError);
      return e as PackMismatchError;
    }
    return expect.unreachable();
  };

  it('a save made without a mod loads with it: its flags and vars start at their initial values', () => {
    const before = game(false).save();
    const g = game(true);
    expect(g.load(JSON.parse(saveToJson(before)))).toEqual({ added: ['demo-mod@0.1.0'], restored: [], removed: [], updated: [], dropped: 0, losing: [] });
    expect(g.state.packs).toEqual([{ id: 'fixture', version: '0.1.0' }, { id: 'demo-mod', version: '0.1.0', name: 'Demo mod' }]);
    expect(g.state.flags['demo-mod:FLAG_HIDE_HOLLOW_BURROWBIT' as Id]).toBeUndefined();
    // Saved again, it is a save with the mod: it loads as it is.
    expect(game(true).load(JSON.parse(saveToJson(g.save())))).toEqual({ added: [], restored: [], removed: [], updated: [], dropped: 0, losing: [] });
  });

  it('a save made with a mod loads without it when nothing refers to it: its flags and vars are put away, its patched-in objects go', () => {
    const env = withMod((s) => {
      s.flags['demo-mod:FLAG_HIDE_HOLLOW_BURROWBIT' as Id] = true;
      s.vars['demo-mod:VAR_HOLLOW_STATE' as Id] = 1;
      s.flags['fixture:FLAG_HIDE_GUIDE' as Id] = true;
      // The keeper the mod patches into the town (local id 100), saved where it stands.
      s.objects = [{ localId: 100, x: 20, z: 24, y: 0, facing: 'down', movementType: 15, zone: 'fixture:TOWN' as Id }];
    });
    const g = game(false);
    expect(g.load(env)).toEqual({ added: [], restored: [], removed: ['demo-mod@0.1.0'], updated: [], dropped: 0, losing: [] });
    expect(g.state.packs).toEqual([{ id: 'fixture', version: '0.1.0' }]);
    expect(Object.keys(g.state.flags).filter((k) => k.startsWith('demo-mod:'))).toEqual([]);
    expect(g.state.vars['demo-mod:VAR_HOLLOW_STATE' as Id]).toBeUndefined();
    expect(g.state.flags['fixture:FLAG_HIDE_GUIDE' as Id]).toBe(true);
    // (The fake world spawns the room's objects again on load: the save boundary's own result shows the drop.)
    const base = loadGamePacks([FIXTURE]);
    expect(checkSave(env, base.registries, base.loaded.order, base.labels).env.state.objects).toEqual([]);
  });

  it("a save holding the mod's Pokétch app loads without it: the app and its state are put away, a TV interview naming it goes", () => {
    const tally = 'demo-mod:APP_TALLY' as Id;
    const watch = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;
    const env = withMod((s) => {
      Object.assign(s.poketch, { enabled: true, apps: [watch, tally], current: tally, appState: { [tally]: { taps: 2 } } });
      s.tv.interviews[0] = { data: { kind: 'poketch', app: tally, word: 0 }, plays: 0 };
    });
    // With the mod the save loads as it is.
    expect(game(true).load(structuredClone(env))).toMatchObject({ removed: [] });
    const base = loadGamePacks([FIXTURE]);
    const { env: { state }, change } = checkSave(env, base.registries, base.loaded.order, base.labels);
    // The player loses the interview.
    expect(change).toMatchObject({ dropped: 1, losing: ['demo-mod'] });
    expect(state.modsOff).toMatchObject([{ id: 'demo-mod', apps: [tally], appState: { [tally]: { taps: 2 } } }]);
    expect(state.poketch).toMatchObject({ apps: [watch], current: watch, appState: {} });
    expect(state.tv.interviews[0]).toBeNull();
    // An app no pack has, or state for an app not given, is refused.
    const loadedWithMod = loadGamePacks([FIXTURE, MOD]);
    const check = (edit: (s: GameState) => void) => () => checkSave(withMod(edit), loadedWithMod.registries, loadedWithMod.loaded.order, loadedWithMod.labels);
    expect(check((s) => Object.assign(s.poketch, { apps: ['demo-mod:APP_NONE'], current: null }))).toThrow('invalid save: state.poketch: unknown Pokétch app demo-mod:APP_NONE');
    expect(check((s) => Object.assign(s.poketch, { apps: [], current: null, appState: { [tally]: 1 } }))).toThrow(/appState has demo-mod:APP_TALLY, which is not a registered mod app/);
    expect(check((s) => Object.assign(s.poketch, { apps: [tally], current: tally, appState: { [tally]: { f: Infinity } } }))).toThrow(/expected a JSON value/);
    expect(check((s) => Object.assign(s.poketch, { apps: [tally], current: tally, appState: { [tally]: 'x'.repeat(70_000) } }))).toThrow(/appState of demo-mod:APP_TALLY is over 65536 characters of JSON/);
    expect(check((s) => Object.assign(s.poketch, { apps: [], current: null, appsOff: { [tally]: 'threw' } }))).toThrow(/appsOff has demo-mod:APP_TALLY, which is not a registered mod app/);
  });

  it('a save that still uses the mod does not load without it, and says where', () => {
    const inHollow = refusal(() => game(false).load(withMod((s) => (s.player.zone = 'demo-mod:HOLLOW' as Id))));
    expect(inHollow.needed).toEqual(['demo-mod@0.1.0']);
    expect(inHollow.extra).toEqual([]);
    expect(inHollow.uses).toEqual(['state.player.zone (demo-mod:HOLLOW)']);
    expect(inHollow.message).toMatch(/the save still uses demo-mod$/);
    const met = refusal(() => game(false).load(withMod((s) => (s.party = [{ ...testPokemon(), met: { zone: 'demo-mod:HOLLOW' as Id, level: 6, date: null } }]))));
    expect(met.uses).toEqual(['state.party[0].met.zone (demo-mod:HOLLOW)']);
    // The mod by the name the save has, and the Pokémon by theirs and where they are.
    expect(met.names).toMatchObject({ 'demo-mod': 'Demo mod' });
    const met2 = { zone: 'demo-mod:HOLLOW' as Id, level: 6, date: null };
    const species = createGame({ packs: [FIXTURE], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' }).registries.species.get(testPokemon().species)!.name;
    const boxed = refusal(() => game(false).load(withMod((s) => {
      s.party = [{ ...testPokemon(), nickname: 'Bolt', met: met2 }];
      s.boxes[1]!.slots[3] = { ...testPokemon(), met: met2 };
    })));
    expect(boxed.pokemon).toEqual([{ name: 'Bolt', in: 'party' }, { name: species, in: { box: 2, name: withMod(() => {}).state.boxes[1]!.name } }]);
  });

  it("a save just out of the mod's zone loads without it: the previous zone becomes the player's, the roamers' recent zones and the way back out none", () => {
    const env = withMod((s) => {
      s.previousZone = 'demo-mod:HOLLOW' as Id;
      s.escapeLocation = { zone: 'demo-mod:HOLLOW' as Id, x: 3, z: 4, facing: 'down' };
      s.roamers.previous = 'demo-mod:HOLLOW' as Id;
      s.roamers.current = s.player.zone;
    });
    const base = loadGamePacks([FIXTURE]);
    const state = checkSave(env, base.registries, base.loaded.order, base.labels).env.state;
    expect([state.previousZone, state.roamers.previous, state.roamers.current]).toEqual([state.player.zone, null, state.player.zone]);
    expect(state.escapeLocation).toBeUndefined();
    expect(game(false).load(env)).toMatchObject({ removed: ['demo-mod@0.1.0'] });
  });

  it("the journal keeps its pages without the mod: a day begun there becomes the player's place, its caves and trainers go", () => {
    const env = withMod((s) => {
      s.journal = [{ date: { year: 9, month: 3, day: 22, weekday: 0 }, zone: 'demo-mod:HOLLOW' as Id, events: [{ type: JOURNAL_EVENT.leftCave, value: 1000, trainer: 0 }, { type: JOURNAL_EVENT.pcBox, value: 0, trainer: 0 }], mon: null, trainer: { trainer: 'demo-mod:KEEPER' as Id, zone: 'demo-mod:HOLLOW' as Id } }];
    });
    const base = loadGamePacks([FIXTURE]);
    const { state } = checkSave(env, base.registries, base.loaded.order, base.labels).env;
    expect(state.journal).toEqual([{ date: { year: 9, month: 3, day: 22, weekday: 0 }, zone: state.player.zone, events: [{ type: JOURNAL_EVENT.pcBox, value: 0, trainer: 0 }], mon: null, trainer: null }]);
  });

  it('a mod may change version within its major; another major, or another base version, is refused', () => {
    const minor = withMod((s) => (s.packs[1]!.version = '0.0.9'));
    expect(game(true).load(minor)).toEqual({ added: [], restored: [], removed: [], updated: ['demo-mod@0.0.9→0.1.0'], dropped: 0, losing: [] });
    const major = refusal(() => game(true).load(withMod((s) => (s.packs[1]!.version = '1.0.0'))));
    expect([major.needed, major.extra]).toEqual([['demo-mod@1.0.0'], ['demo-mod@0.1.0']]);
    const base = refusal(() => game(true).load(withMod((s) => (s.packs[0]!.version = '0.1.1'))));
    expect([base.needed, base.extra]).toEqual([['fixture@0.1.1'], ['fixture@0.1.0']]);
  });

  it('an update within the major drops what the new version no longer has (a renamed flag starts again), and clears its apps turned off', () => {
    const tally = 'demo-mod:APP_TALLY' as Id;
    const watch = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;
    const FLAG = 'demo-mod:FLAG_HIDE_HOLLOW_BURROWBIT' as Id;
    // 0.2.0 renames the flag, drops the app and the hollow zone.
    const next = structuredClone(MOD);
    next.manifest.version = '0.2.0';
    next.registries.flags = next.registries.flags!.map((f) => (f.id === FLAG ? { ...f, id: `${FLAG}_2` } : f));
    next.registries.poketchApps = [];
    const updated = () => createGame({ packs: [FIXTURE, next], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
    const env = withMod((s) => {
      s.flags[FLAG] = true;
      s.flags['fixture:FLAG_HIDE_GUIDE' as Id] = true;
      Object.assign(s.poketch, { enabled: true, apps: [watch, tally], current: tally, appState: { [tally]: { taps: 2 } }, appsOff: { [tally]: 'mod demo-mod:APP_TALLY: step threw' } });
    });
    const g = updated();
    expect(g.load(structuredClone(env))).toEqual({ added: [], restored: [], removed: [], updated: ['demo-mod@0.1.0→0.2.0'], dropped: 3, losing: ['demo-mod'] });
    expect(g.state.flags[FLAG]).toBeUndefined();
    expect(g.state.flags[`${FLAG}_2` as Id]).toBeUndefined();
    expect(g.state.flags['fixture:FLAG_HIDE_GUIDE' as Id]).toBe(true);
    expect(g.state.poketch).toMatchObject({ apps: [watch], current: watch, appState: {}, appsOff: {} });
    // A save still standing in something the new version lacks keeps the old version.
    const zones = structuredClone(next);
    zones.registries.zones = zones.registries.zones!.filter((z) => z.id !== 'demo-mod:HOLLOW');
    zones.patches = zones.patches.filter((p) => p.registry !== 'zones');
    const inHollow = refusal(() => createGame({ packs: [FIXTURE, zones], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' }).load(withMod((s) => (s.player.zone = 'demo-mod:HOLLOW' as Id))));
    expect([inHollow.needed, inHollow.uses]).toEqual([['demo-mod@0.1.0'], ['state.player.zone (demo-mod:HOLLOW)']]);
    // With the app the new version keeps, an app turned off runs again.
    const kept = createGame({ packs: [FIXTURE, { ...structuredClone(MOD), manifest: { ...MOD.manifest, version: '0.1.1' } }], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
    kept.load(structuredClone(env));
    expect(kept.state.poketch).toMatchObject({ apps: [watch, tally], current: tally, appState: { [tally]: { taps: 2 } }, appsOff: {} });
  });
});
