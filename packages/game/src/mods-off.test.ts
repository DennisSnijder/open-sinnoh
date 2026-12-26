import { describe, expect, it } from 'vitest';
import { MODS_OFF, type GameState, type Labels, type SaveEnvelope } from '@opensinnoh/contracts';
import type { Id, PackData } from '@opensinnoh/core';
import { readPack } from '../test/packs.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { createGame, type Game } from './game.ts';
import { checkSave, saveToJson } from './index.ts';
import { loadGamePacks } from './packs.ts';
import { CountingStubLog } from './stub-log.ts';

const base = readPack('fixture');
const WATCH = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;

/** A mod with a quest: two flags (one of the day, one of the map), a var, and a Pokétch app when `app`. */
function quest(id = 'quest', { version = '1.0.0', lacks = [], app = false }: { version?: string; lacks?: string[]; app?: boolean } = {}): PackData {
  const ids = (names: string[]) => names.filter((n) => !lacks.includes(n)).map((n) => `${id}:${n}` as Id);
  return {
    manifest: { id, name: `The ${id}`, version, engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '*' }, loadAfter: [] },
    registries: {
      flags: [
        ...ids(['FLAG_MET']).map((i) => ({ id: i, initial: false, scope: 'saved' })),
        ...ids(['FLAG_TODAY']).map((i) => ({ id: i, initial: false, scope: 'saved', daily: true })),
        ...ids(['FLAG_ROOM']).map((i) => ({ id: i, initial: false, scope: 'map' })),
      ],
      vars: ids(['VAR_STEP']).map((i) => ({ id: i, initial: 0, scope: 'saved' })),
      weathers: [{ id: `${id}:MIST`, name: 'MIST' }],
      ...(app ? { poketchApps: ids(['APP_LOG']).map((i) => ({ id: i, name: 'Log', code: `${id}:poketch/log.js` })) } : {}),
    } as unknown as PackData['registries'],
    scripts: { labels: {} },
    patches: [],
    remove: [],
    provenance: 'original',
  };
}

const game = (...mods: PackData[]): Game => createGame({ packs: [base, ...mods], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
const check = (env: SaveEnvelope, ...mods: PackData[]) => {
  const { registries, loaded, labels } = loadGamePacks([base, ...mods]);
  return checkSave(env, registries, loaded.order, labels as Labels);
};
/** A save made with these mods, edited. */
function saved(mods: PackData[], edit: (s: GameState) => void = () => {}): SaveEnvelope {
  const env = game(...mods).save();
  edit(env.state);
  return JSON.parse(saveToJson(env)) as SaveEnvelope;
}
/** Through the file, as the browser keeps it. */
const stored = (env: SaveEnvelope) => JSON.parse(saveToJson(env)) as SaveEnvelope;
const played = (s: GameState, id = 'quest') => {
  Object.assign(s.flags, { [`${id}:FLAG_MET`]: true, [`${id}:FLAG_TODAY`]: true, [`${id}:FLAG_ROOM`]: true });
  s.vars[`${id}:VAR_STEP` as Id] = 3;
};
const kept = (s: GameState, id = 'quest') => [s.flags[`${id}:FLAG_MET` as Id], s.flags[`${id}:FLAG_TODAY` as Id], s.flags[`${id}:FLAG_ROOM` as Id], s.vars[`${id}:VAR_STEP` as Id]];

describe('a mod turned off and on again', () => {
  it('has its flags, vars and Pokétch app back, through the save file and any play in between', () => {
    const mod = quest('quest', { app: true });
    const log = 'quest:APP_LOG' as Id;
    const env = saved([mod], (s) => {
      played(s);
      s.names.extra = { 'quest:rival': 'SOREN' };
      Object.assign(s.poketch, { enabled: true, apps: [WATCH, log], current: log, appState: { [log]: { seen: 2 } } });
    });
    const off = check(env);
    expect(off.change).toEqual({ added: [], restored: [], removed: ['quest@1.0.0'], updated: [], dropped: 0, losing: [] });
    expect(kept(off.env.state)).toEqual([undefined, undefined, undefined, undefined]);
    expect(off.env.state.names.extra).toBeUndefined();
    expect(off.env.state.poketch).toMatchObject({ apps: [WATCH], current: WATCH, appState: {} });
    // Played on without it, saved twice.
    off.env.state.money = 777;
    const plain = check(stored(off.env));
    expect(plain.change).toEqual({ added: [], restored: [], removed: [], updated: [], dropped: 0, losing: [] });
    const on = check(stored(plain.env), mod);
    expect(on.change).toEqual({ added: ['quest@1.0.0'], restored: ['quest'], removed: [], updated: [], dropped: 0, losing: [] });
    // The day is the same; what the map kept went with it.
    expect(kept(on.env.state)).toEqual([true, true, undefined, 3]);
    expect(on.env.state).toMatchObject({ money: 777, names: { extra: { 'quest:rival': 'SOREN' } } });
    expect(on.env.state.poketch).toMatchObject({ apps: [WATCH, log], current: WATCH, appState: { [log]: { seen: 2 } } });
    expect('modsOff' in on.env.state).toBe(false);
  });

  it('in the game: the saves after it load as they are', () => {
    const g = game();
    g.load(saved([quest()], (s) => played(s)));
    const again = game(quest());
    expect(again.load(stored(g.save()))).toMatchObject({ restored: ['quest'] });
    expect(kept(again.state)[3]).toBe(3);
    expect(again.load(stored(again.save()))).toMatchObject({ added: [], restored: [], dropped: 0 });
  });

  it('on another day its flags of the day are down', () => {
    const off = check(saved([quest()], (s) => played(s))).env;
    off.state.gameTime.now = { ...off.state.gameTime.now, date: '2009-03-24' };
    expect(kept(check(stored(off), quest()).env.state)).toEqual([true, undefined, undefined, 3]);
  });

  it('at a newer version within its major: what that lacks goes, and is counted; another major starts afresh and the state waits on', () => {
    const off = check(saved([quest()], (s) => played(s))).env;
    const newer = check(stored(off), quest('quest', { version: '1.2.0', lacks: ['VAR_STEP'] }));
    expect(newer.change).toMatchObject({ restored: ['quest'], dropped: 1, losing: ['quest'] });
    expect(kept(newer.env.state)).toEqual([true, true, undefined, undefined]);
    const major = check(stored(off), quest('quest', { version: '2.0.0' }));
    expect(major.change).toMatchObject({ added: ['quest@2.0.0'], restored: [], dropped: 0 });
    expect(kept(major.env.state)).toEqual([undefined, undefined, undefined, undefined]);
    expect(kept(check(stored(check(stored(major.env)).env), quest()).env.state)[3]).toBe(3);
  });

  it("its weather over a map of the game gives way to the map's own", () => {
    const { env } = check(saved([quest()], (s) => (s.weather = 'quest:MIST' as Id)));
    expect(env.state.weather).toBe(base.registries.zones!.find((z) => z.id === env.state.player.zone)!.weather);
  });
});

describe('what the save keeps of mods that are off', () => {
  it('nothing where no mod kept anything: the save is the one it was before', () => {
    const plain = saved([]);
    expect('modsOff' in plain.state).toBe(false);
    expect(saveToJson(check(stored(plain)).env)).toBe(saveToJson(plain));
    // A mod on and off again without a trace.
    const through = check(stored(check(stored(plain), quest()).env)).env;
    expect(saveToJson(through)).toBe(saveToJson(plain));
  });

  it('at most so many mods, and so much: the oldest goes for good, and the player is asked', () => {
    let env = saved([]);
    const ids = Array.from({ length: MODS_OFF.mods + 1 }, (_, i) => `mod-${i}`);
    const changes = ids.map((id) => {
      const on = check(stored(env), quest(id)).env;
      played(on.state, id);
      const off = check(stored(on));
      env = off.env;
      return [off.change.dropped, off.change.losing];
    });
    expect(changes.slice(0, -1)).toEqual(ids.slice(0, -1).map(() => [0, []]));
    // Its two flags, the map's and the var.
    expect(changes.at(-1)).toEqual([4, ['mod-0']]);
    expect(env.state.modsOff!.map((m) => m.id)).toEqual(ids.slice(1));

    // One mod's own data over the bound: it goes itself.
    const mod = quest('quest', { app: true });
    const log = (i: number) => `quest:APP_${i}` as Id;
    mod.registries.poketchApps = [0, 1, 2, 3, 4].map((i) => ({ ...mod.registries.poketchApps![0]!, id: log(i) }));
    const big = check(saved([mod], (s) => {
      s.poketch.apps = [WATCH, ...[0, 1, 2, 3, 4].map(log)];
      s.poketch.appState = Object.fromEntries([0, 1, 2, 3, 4].map((i) => [log(i), 'x'.repeat(60_000)]));
    }));
    expect(big.change).toMatchObject({ dropped: 10, losing: ['quest'] });
    expect('modsOff' in big.env.state).toBe(false);
  });

  it('is checked as the rest of the save is', () => {
    const { env } = check(saved([quest()], (s) => played(s)));
    const bad = (edit: (m: NonNullable<GameState['modsOff']>) => void) => () => {
      const e = structuredClone(env);
      edit(e.state.modsOff!);
      check(e);
    };
    expect(bad((m) => (m[0]!.flags['fixture:FLAG_HIDE_GUIDE' as Id] = true))).toThrow('invalid save: state.modsOff[0]: fixture:FLAG_HIDE_GUIDE is not of the mod quest');
    expect(bad((m) => (m[0]!.vars['quest:VAR_STEP' as Id] = 70_000))).toThrow('state.modsOff[0].vars');
    expect(bad((m) => m.push(...Array.from({ length: MODS_OFF.mods }, () => m[0]!)))).toThrow('modsOff has more than 8 mods');
  });
});
