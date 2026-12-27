/**
 * Mod Pokétch apps (contracts `PoketchAppRecord`, 0.54.0) end to end on the fixture: demo-mod's Tally runs in the
 * sandbox through the real game, Pokétch and replay runner (`packs/demo-mod/replays/tally.replay`, which `opensinnoh test` runs too, twice from one seed,
 * with a save round trip); its state is saved; the same inputs give the same views over 1,000 ticks; an app that fails
 * is turned off with a notice while the game goes on; the committed `.js` modules are the builds of their `.ts`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { PoketchAppRecord, SaveEnvelope } from '@opensinnoh/contracts';
import { createBattle } from '@opensinnoh/battle';
import { createGame, gameDriver, runReplay, saveFromJson, saveToJson, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { loadSandboxEngine } from '@opensinnoh/sandbox';
import { PACKS_DIR, readPack } from '../../packages/game/test/packs.ts';
import { buildPoketchApp, poketchAppFiles } from '../../packages/cli/src/poketch-build.ts';

const TALLY = 'demo-mod:APP_TALLY' as Id;
const WATCH = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;
const packs = [readPack('fixture'), readPack('demo-mod')];
/** Pack files by AssetRef, from the packs folder; `override` replaces a file's text. */
const files = (override: Record<string, string> = {}) => async (ref: Id) => override[ref] ?? readFileSync(join(PACKS_DIR, ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)), 'utf8');

async function game(override: Record<string, string> = {}, failed: string[] = [], modClock?: () => number): Promise<Game> {
  const g = createGame({ packs, createWorld, createScriptRunner, createApp, createBattle, createPoketch, seed: 1, now: () => '1970-01-01T00:00:00.000Z', modFiles: files(override), modSandbox: loadSandboxEngine, modAppFailed: (app: PoketchAppRecord, e) => failed.push(`${app.name}: ${e.message}`), ...(modClock ? { modClock } : {}) });
  await g.loadModCode();
  return g;
}

/** A game with the Digital Watch and Tally given, Tally shown, standing in the town. */
async function withTally(override: Record<string, string> = {}, failed: string[] = [], modClock?: () => number): Promise<Game> {
  const g = await game(override, failed, modClock);
  // Past the room's opening scene.
  g.state.vars['fixture:VAR_ROOM_INTRO' as Id] = 1;
  for (let i = 0; i < 600 && !g.canSave(); i++) g.advance(1);
  const s = g.save();
  Object.assign(s.state.poketch, { enabled: true, apps: [WATCH, TALLY], current: TALLY });
  Object.assign(s.state.player, { zone: 'fixture:TOWN', x: 20, z: 25 });
  s.state.objects = [];
  g.load(s, 'arrival');
  g.advance(10);
  return g;
}

const tap = (g: Game, x: number, y: number) => {
  g.touch(x, y);
  g.advance(2);
  g.untouch();
  g.advance(2);
};

describe('mod Pokétch apps', () => {
  it('tally.replay: switching to the app, taps, the saved state and a reload, twice from one seed', async () => {
    const g = await game();
    const r = await runReplay(gameDriver(g), readFileSync(join(PACKS_DIR, 'demo-mod/replays/tally.replay'), 'utf8'), { registries: g.registries, seed: 1, name: 'tally.replay' });
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, determinism: 'identical' });
  });

  it('keeps its state in the save: a fresh game loads it and the app goes on from there', async () => {
    const g = await withTally();
    tap(g, 100, 120);
    tap(g, 100, 120);
    expect(g.poketch()!.info).toMatchObject({ taps: 2 });
    const json = saveToJson(g.save());
    const other = await game();
    other.load(saveFromJson(json));
    other.advance(10);
    expect(other.poketch()!.info).toMatchObject({ taps: 2 });
    tap(other, 100, 120);
    expect(other.state.poketch.appState).toEqual({ [TALLY]: { taps: 3, pressed: false, steps: 0, hp: '' } });
  });

  it('gives the same views for the same inputs over 1,000 ticks, in two sandboxes', async () => {
    const run = async () => {
      const g = await withTally();
      const views: string[] = [];
      for (let t = 0; t < 1000; t++) {
        if (t % 7 === 0) g.touch(80 + (t % 60), 110 + (t % 30));
        if (t % 7 === 3) g.untouch();
        g.advance(1);
        views.push(JSON.stringify(g.poketch()));
      }
      return views;
    };
    const [a, b] = [await run(), await run()];
    expect(b).toEqual(a);
    expect(JSON.parse(a.at(-1)!).info.taps).toBeGreaterThan(100);
  }, 60_000);

  it('turns an app that fails off with a notice; the game and the other apps go on', async () => {
    const failed: string[] = [];
    // A step that throws once two taps are counted.
    const tally = readFileSync(join(PACKS_DIR, 'demo-mod/poketch/tally.js'), 'utf8').replace('export function step(s, input) {', 'export function step(s, input) {\n    if (s.taps === 2) throw new Error("the lantern went out");');
    const g = await withTally({ 'demo-mod:poketch/tally.js': tally }, failed);
    tap(g, 100, 120);
    expect(failed).toEqual([]);
    tap(g, 100, 120);
    expect(failed).toEqual([expect.stringMatching(/^Tally: mod demo-mod:APP_TALLY: step threw: Error: the lantern went out/)]);
    // The LCD says so; the state stays as the last good step left it; the game ticks on and the side button still changes apps.
    expect(g.poketch()!.info).toEqual({ app: 'Tally', off: true });
    expect(g.state.poketch.appState).toEqual({ [TALLY]: { taps: 2, pressed: true, steps: 0, hp: '' } });
    const tick = g.state.tick;
    g.advance(30);
    expect(g.state.tick).toBe(tick + 30);
    tap(g, 240, 64);
    g.advance(20);
    expect(g.state.poketch.current).toBe(WATCH);
    expect(failed).toHaveLength(1);
    // A new game tries it again.
    g.reset(1);
    expect(failed).toHaveLength(1);
  });

  it('keeps an app that failed off in its save: a fresh game loading it shows it off and runs none of its code', async () => {
    const failed: string[] = [];
    const tally = readFileSync(join(PACKS_DIR, 'demo-mod/poketch/tally.js'), 'utf8').replace('export function step(s, input) {', 'export function step(s, input) {\n    if (s.taps === 1) throw new Error("the lantern went out");');
    const g = await withTally({ 'demo-mod:poketch/tally.js': tally }, failed);
    tap(g, 100, 120);
    g.advance(2);
    expect(g.state.poketch.appsOff).toEqual({ [TALLY]: expect.stringMatching(/step threw: Error: the lantern went out/) });
    const other: string[] = [];
    const next = await game({ 'demo-mod:poketch/tally.js': tally }, other);
    next.load(saveFromJson(saveToJson(g.save())));
    next.advance(10);
    expect(next.poketch()!.info).toEqual({ app: 'Tally', off: true });
    expect(next.state.poketch.appState).toEqual(g.state.poketch.appState);
    expect(other).toEqual([]);
  });

  it("starts a module's own variables afresh with every new game and loaded save", async () => {
    // A step that counts its calls in a module variable, which the docs say never to rely on.
    const tally = readFileSync(join(PACKS_DIR, 'demo-mod/poketch/tally.js'), 'utf8').replace('export function step(s, input) {', 'let calls = 0;\nexport function step(s, input) {\n    calls++;\n    if (calls === 30) throw new Error("thirty calls in this sandbox");');
    const g = await withTally({ 'demo-mod:poketch/tally.js': tally });
    const save = saveToJson(g.save());
    // 40 ticks would reach the 30th call in one sandbox; each load starts the count again.
    for (let i = 0; i < 4; i++) {
      g.load(saveFromJson(save));
      g.advance(10);
    }
    expect(g.state.poketch.appsOff).toBeUndefined();
    g.advance(40);
    expect(g.state.poketch.appsOff).toEqual({ [TALLY]: expect.stringMatching(/thirty calls in this sandbox/) });
  });

  it('turns off an app whose view is not a drawable, or whose module does not load', async () => {
    const failed: string[] = [];
    const bad = readFileSync(join(PACKS_DIR, 'demo-mod/poketch/tally.js'), 'utf8').replace("targets: [BUTTON],", "targets: [BUTTON], icons: [],");
    const g = await withTally({ 'demo-mod:poketch/tally.js': bad }, failed);
    expect(g.poketch()!.info).toEqual({ app: 'Tally', off: true });
    expect(failed).toEqual(['Tally: view() returned a bad view.icons: expected one of the fields fill, bg, blits, bitmap, sprites, text, targets, info, backlight']);
    const broken: string[] = [];
    await withTally({ 'demo-mod:poketch/tally.js': 'export function (' }, broken);
    expect(broken).toEqual([expect.stringMatching(/^Tally: mod demo-mod:APP_TALLY: <module> threw: SyntaxError/)]);
  });

  it('turns an app off for this session once it takes over a quarter of the time for five seconds in a row', async () => {
    const failed: string[] = [];
    // A clock of its own: each look at it is `cost` ms after the last, so every call of the app takes `cost` ms.
    let time = 0;
    let cost = 10;
    const g = await withTally({}, failed, () => (time += cost));
    g.advance(120);
    expect(failed).toEqual([]);
    g.advance(60);
    expect(failed).toEqual(['Tally: It slowed the whole game down: its code took about 10 ms of every 33 ms.']);
    expect(g.poketch()!.info).toEqual({ app: 'Tally', off: true });
    // Nothing of it reaches the save, and the game goes on. A new game or a loaded save does not try it again.
    const save = g.save();
    expect(save.state.poketch.appsOff).toBeUndefined();
    expect(save.state.poketch.appState).toHaveProperty([TALLY]);
    cost = 0;
    g.load(save, 'arrival');
    g.advance(60);
    expect(g.poketch()!.info).toEqual({ app: 'Tally', off: true });
    expect(failed).toHaveLength(1);
  });

  it('keeps an app that is slow only now and then: hitches, a bad few seconds, a tab that wakes up', async () => {
    const failed: string[] = [];
    let time = 0;
    let cost = 3;
    const g = await withTally({}, failed, () => (time += cost));
    const at = (ms: number, ticks: number) => {
      cost = ms;
      g.advance(ticks);
      cost = 3;
    };
    for (let minute = 0; minute < 3; minute++) {
      at(400, 4); // a hitch
      g.advance(100);
      at(3_600_000, 1); // the tab slept for an hour in the middle of a call
      g.advance(100);
      at(80, 100); // three seconds in which the whole phone is slow
      g.advance(100);
    }
    expect(failed).toEqual([]);
    tap(g, 100, 120);
    expect(g.poketch()!.info).toMatchObject({ taps: 1 });
  });

  it('turns an app off whose state is nested too deep to be saved; the game still saves', async () => {
    const failed: string[] = [];
    const deep = `export const init = () => 0;
      export const step = () => { let s = 0; for (let i = 0; i < 3000; i++) s = [s]; return s; };
      export const view = () => ({});`;
    const g = await withTally({ 'demo-mod:poketch/tally.js': deep }, failed);
    expect(failed).toEqual(["Tally: mod demo-mod:APP_TALLY: step returned a bad result: the result's lists and objects are nested more than 64 deep"]);
    expect((saveFromJson(saveToJson(g.save())) as SaveEnvelope).state.poketch.appState).toEqual({ [TALLY]: 0 });
  });

  it('runs before its code is loaded only loudly', async () => {
    const g = createGame({ packs, createWorld, createScriptRunner, createApp, createBattle, createPoketch, seed: 1 });
    await expect(g.loadModCode()).rejects.toThrow(/cannot read mod files \(GameOptions\.modFiles\)/);
  });

  it('the committed .js modules are the builds of their .ts (opensinnoh build)', () => {
    const apps = ['demo-mod', 'fogbound-valley'].flatMap((pack) => poketchAppFiles(join(PACKS_DIR, pack)));
    expect(apps.length).toBeGreaterThan(0);
    for (const app of apps) expect(readFileSync(app.js, 'utf8'), app.js).toBe(buildPoketchApp(readFileSync(app.ts, 'utf8'), app.ts));
  });
});
