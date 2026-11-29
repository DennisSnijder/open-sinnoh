/**
 * Mod Pokétch apps in the device (0.54.0), with a stand-in for the sandbox: app order after the 25 base apps, the
 * side buttons skipping an app outside its zones or without its flag, the screen moving on when the shown app stops
 * showing or is taken, the input snapshot, and the checked view.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Id, type JsonValue } from '@opensinnoh/core';
import { nextPoketchApp, POKETCH_APP_STATE_CHARS, poketchAppIndex, poketchAppShown, registerPoketchApp, takePoketchApp, type GameState, type PoketchAppRecord, type PoketchModCode, type PoketchModInput, type Registries } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createPoketch } from './index.ts';
import { toLayers } from './poketch/mod-app.ts';

const read = (name: string) => readPackFolder((p) => (existsSync(join(import.meta.dirname, '../../../packs', name, p)) ? readFileSync(join(import.meta.dirname, '../../../packs', name, p), 'utf8') : undefined), `packs/${name}`);
const loaded = loadGamePacks([read('fixture'), read('demo-mod')]);
const WATCH = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;
const CALC = 'fixture:POKETCH_APPID_CALCULATOR' as Id;
const TALLY = 'demo-mod:APP_TALLY' as Id;
const ROAMING = 'demo-mod:APP_ROAMING' as Id;
const FLAG = 'demo-mod:FLAG_HOLLOW_SEEN' as Id;

/** demo-mod's Tally plus a second app shown only in the hollow while a flag is set. */
function registries(): Registries {
  const r = loaded.registries;
  const apps = new Map(r.poketchApps);
  apps.set(ROAMING, { id: ROAMING, name: 'Roaming', code: 'demo-mod:poketch/tally.js' as Id, zones: ['demo-mod:HOLLOW' as Id], unlockFlag: FLAG });
  const flags = new Map(r.flags);
  flags.set(FLAG, { id: FLAG, initial: false, scope: 'saved' });
  return { ...r, poketchApps: apps, flags } as Registries;
}

function state(reg: Registries, apps: Id[]): GameState {
  const s = newGameState([...reg.newGame.values()][0]!, reg, loaded.loaded.order, 1);
  s.poketch.enabled = true;
  for (const a of apps) registerPoketchApp(s.poketch, a, reg.poketchApps);
  s.player = { ...s.player, zone: 'fixture:TOWN' as Id, x: 20, z: 25 };
  return s;
}

/** A sandbox stand-in: a counter app that records its inputs. */
function counter(inputs: PoketchModInput[], view: (s: JsonValue) => JsonValue = (s) => ({ info: { n: (s as { n: number }).n } })): PoketchModCode {
  return {
    call(fn, ...args) {
      if (fn === 'init') return { n: 0 };
      if (fn === 'step') {
        inputs.push(args[1] as unknown as PoketchModInput);
        return { n: (args[0] as { n: number }).n + 1 };
      }
      if (fn === 'view') return view(args[0]!);
      throw new Error(`no ${fn}`);
    },
  };
}

function device(reg: Registries, s: GameState, code: PoketchModCode) {
  const failures: string[] = [];
  const model = createPoketch({
    registries: reg,
    state: s,
    log: { stub: () => {} },
    rng: () => 0,
    clock: () => DEFAULT_CLOCK,
    modApps: { code: (app) => (failures.length ? null : code) ?? (app as never), failed: (app, e) => void failures.push(`${app}: ${e.message}`) },
  });
  const tick = (touch: { x: number; y: number } | null = null) => model.step({ touch, busy: false, moved: false });
  const press = (half: 'up' | 'down') => {
    tick({ x: 240, y: half === 'up' ? 64 : 128 });
    tick();
    for (let i = 0; i < 15; i++) tick();
  };
  return { model, tick, press, failures };
}

describe('mod Pokétch apps in the device', () => {
  it('orders mod apps after the 25 base apps, in registry order, and skips those not shown', () => {
    const reg = registries();
    expect(poketchAppIndex(WATCH, reg.poketchApps)).toBe(0);
    expect(poketchAppIndex(TALLY, reg.poketchApps)).toBe(25);
    expect(poketchAppIndex(ROAMING, reg.poketchApps)).toBe(26);
    expect(() => poketchAppIndex('demo-mod:APP_NONE' as Id, reg.poketchApps)).toThrow('unknown Pokétch app id demo-mod:APP_NONE');
    const s = state(reg, [TALLY, WATCH, ROAMING, CALC]);
    const shown = (a: Id) => poketchAppShown(a, s, reg);
    s.poketch.current = CALC;
    expect(nextPoketchApp(s.poketch, 1, reg.poketchApps, shown)).toBe(TALLY);
    // Roaming shows only in the hollow and with its flag.
    s.poketch.current = TALLY;
    expect(nextPoketchApp(s.poketch, 1, reg.poketchApps, shown)).toBe(WATCH);
    s.player.zone = 'demo-mod:HOLLOW' as Id;
    expect(nextPoketchApp(s.poketch, 1, reg.poketchApps, shown)).toBe(WATCH);
    s.flags[FLAG] = true;
    expect(nextPoketchApp(s.poketch, 1, reg.poketchApps, shown)).toBe(ROAMING);
    expect(nextPoketchApp(s.poketch, -1, reg.poketchApps, shown)).toBe(CALC);
  });

  it('takes an app with its state; the current one moves on in app order', () => {
    const reg = registries();
    const s = state(reg, [WATCH, TALLY, CALC]);
    s.poketch.current = TALLY;
    s.poketch.appState = { [TALLY]: { n: 4 } };
    expect(takePoketchApp(s.poketch, TALLY, reg.poketchApps)).toBe(true);
    expect(s.poketch).toMatchObject({ apps: [WATCH, CALC], current: WATCH, appState: {} });
    expect(takePoketchApp(s.poketch, TALLY, reg.poketchApps)).toBe(false);
    const only = state(reg, [TALLY]);
    takePoketchApp(only.poketch, TALLY, reg.poketchApps);
    expect(only.poketch).toMatchObject({ apps: [], current: null });
  });

  it('runs the app on its state each tick with the snapshot, and shows its view', () => {
    const reg = registries();
    const s = state(reg, [WATCH, TALLY]);
    s.poketch.current = TALLY;
    const inputs: PoketchModInput[] = [];
    const d = device(reg, s, counter(inputs));
    // Before the first tick the LCD is blank: no mod code runs to draw it. The first tick (revealing) stores the initial state and shows it.
    expect(d.model.view().info).toEqual({});
    expect(s.poketch.appState).toBeUndefined();
    d.tick();
    expect(s.poketch.appState).toEqual({ [TALLY]: { n: 0 } });
    expect(d.model.view().info).toEqual({ n: 0 });
    for (let i = 0; i < 5; i++) d.tick();
    expect(s.poketch.appState).toEqual({ [TALLY]: { n: 2 } });
    expect(d.model.view()).toMatchObject({ app: TALLY, info: { n: 2 } });
    d.tick({ x: 100, y: 120 });
    const input = inputs.at(-1)!;
    expect(input).toMatchObject({ touch: { x: 100, y: 120 }, tapped: true, busy: false, zone: 'fixture:TOWN', player: { x: 20, z: 25 }, steps: 0, party: [], clock: DEFAULT_CLOCK });
    // Only the mod's own flags and vars; no objects of a zone the mod neither owns nor added a script to.
    expect(Object.keys(input.flags).every((f) => f.startsWith('demo-mod:'))).toBe(true);
    expect(input.flags[FLAG]).toBe(false);
    expect(input.vars).toEqual({ 'demo-mod:VAR_HOLLOW_STATE': 0 });
    expect(input.objects.map((o) => o.localId)).toEqual(loaded.registries.zones.get('fixture:TOWN' as Id)!.events.objects.filter((o) => o.label?.startsWith('demo-mod:')).map((o) => o.localId));
    // In its own zone, all of the zone's objects.
    s.player.zone = 'demo-mod:HOLLOW' as Id;
    d.tick();
    expect(inputs.at(-1)!.objects).toEqual(loaded.registries.zones.get('demo-mod:HOLLOW' as Id)!.events.objects.map((o) => ({ localId: o.localId, x: o.x, z: o.z, shown: !o.hideFlag || !(s.flags[o.hideFlag] ?? false) })));
  });

  it('moves on when the shown app stops showing (out of its zones), and counts it 26th while skipping', () => {
    const reg = registries();
    const s = state(reg, [WATCH, ROAMING]);
    s.player.zone = 'demo-mod:HOLLOW' as Id;
    s.flags[FLAG] = true;
    s.poketch.current = ROAMING;
    const d = device(reg, s, counter([]));
    for (let i = 0; i < 6; i++) d.tick();
    expect(d.model.view().app).toBe(ROAMING);
    s.player.zone = 'fixture:TOWN' as Id;
    for (let i = 0; i < 15; i++) d.tick();
    expect(s.poketch.current).toBe(WATCH);
    // Back in: the side button reaches it again; skipping shows its number.
    s.player.zone = 'demo-mod:HOLLOW' as Id;
    d.tick({ x: 240, y: 128 });
    d.tick();
    d.tick({ x: 240, y: 128 });
    d.tick();
    for (let i = 0; i < 6 && d.model.view().counter === null; i++) d.tick();
    expect(d.model.view().counter).toBe(27);
  });

  it('turns the app off when its view is not a drawable', () => {
    const reg = registries();
    const s = state(reg, [WATCH, TALLY]);
    s.poketch.current = TALLY;
    const d = device(reg, s, counter([], () => ({ text: [{ text: 'hi', x: 1.5, y: 2 }] })));
    d.tick();
    expect(d.model.view().info).toEqual({ app: 'Tally', off: true });
    expect(d.failures).toEqual(['demo-mod:APP_TALLY: view() returned a bad text[0].x: expected an integer -4096–4096']);
    // Off in the saved state, with why: a reload or a replay sees it too.
    expect(s.poketch.appsOff).toEqual({ [TALLY]: 'view() returned a bad text[0].x: expected an integer -4096–4096' });
  });

  it('runs mod code only at tick time: drawing and snapshots never call it, so a run headless matches one drawn every tick', () => {
    const reg = registries();
    // A view that is bad once n reaches 3.
    const run = (draw: boolean) => {
      const s = state(reg, [WATCH, TALLY]);
      s.poketch.current = TALLY;
      const calls: string[] = [];
      const counting = counter([], (st) => ((st as { n: number }).n === 3 ? { bogus: 1 } : { info: { n: (st as { n: number }).n } }) as JsonValue);
      const d = device(reg, s, { call: (fn, ...args) => (calls.push(fn), counting.call(fn, ...args)) });
      for (let i = 0; i < 20; i++) {
        d.tick();
        if (draw) for (let j = 0; j < 3; j++) d.model.view();
      }
      return { appState: s.poketch.appState, appsOff: s.poketch.appsOff, calls, failures: d.failures };
    };
    const headless = run(false);
    expect(run(true)).toEqual(headless);
    // Stepped from n 0 to 3, whose view failed: off from then on, its state as the step left it.
    expect(headless.appState).toEqual({ [TALLY]: { n: 3 } });
    expect(headless.calls).toEqual(['init', 'view', 'step', 'view', 'step', 'view', 'step', 'view']);
    expect(headless.failures).toEqual(['demo-mod:APP_TALLY: view() returned a bad view.bogus: expected one of the fields fill, bg, blits, bitmap, sprites, text, targets, info, backlight']);
  });

  it('turns the app off when its state grows past the limit, keeping the last good one', () => {
    const reg = registries();
    const s = state(reg, [WATCH, TALLY]);
    s.poketch.current = TALLY;
    const d = device(reg, s, {
      call(fn, ...args): JsonValue {
        if (fn === 'init') return { log: '' };
        if (fn === 'step') return { log: (args[0] as { log: string }).log + 'x'.repeat(20_000) };
        return {};
      },
    });
    for (let i = 0; i < 10; i++) d.tick();
    expect((s.poketch.appState![TALLY] as { log: string }).log).toHaveLength(60_000);
    expect(d.failures).toEqual([`demo-mod:APP_TALLY: step returned a state of 80010 characters of JSON, over the limit of ${POKETCH_APP_STATE_CHARS}`]);
    expect(d.model.view().info).toEqual({ app: 'Tally', off: true });
  });

  it('checks every drawable field at the boundary', () => {
    const app: PoketchAppRecord = { id: TALLY, name: 'Tally', code: 'demo-mod:poketch/tally.js' as Id, sheets: ['demo-mod:ui2d/tally' as Id] };
    const ok = toLayers(
      {
        fill: 2,
        backlight: true,
        bg: ['poketch/digits'],
        blits: [{ sheet: 'demo-mod:ui2d/tally', from: { x: 0, y: 0, width: 8, height: 8 }, x: 16, y: 16, hFlip: true }],
        bitmap: { x: 16, y: 16, width: 2, height: 1, scale: 2, data: '1f' },
        sprites: [{ sheet: 'poketch/digits', anim: { seq: 3, t: 0 }, x: 40, y: 40, angle: 90 }],
        text: [{ text: 'A', x: 1, y: 2, align: 'center' }],
        targets: [{ x: 0, y: 0, width: 10, height: 10 }],
        info: { a: 1, b: 'x', c: null, d: [1, 'y', null] },
      },
      app,
    );
    expect(ok).toMatchObject({ fill: 2, backlight: true, bg: ['poketch/digits'], bitmap: { data: '1f' }, info: { d: [1, 'y', null] } });
    const bad = (v: JsonValue) => () => toLayers(v, app);
    expect(bad({ bg: ['menu/frame'] })).toThrow(/bg\[0\]: expected a poketch\/… sheet or one of the app's sheets \(demo-mod:ui2d\/tally\)/);
    expect(bad({ bitmap: { x: 0, y: 0, width: 2, height: 2, scale: 1, data: '12' } })).toThrow(/bitmap.data: expected 4 hex digits/);
    expect(bad({ sprites: [{ sheet: 'poketch/digits', x: 0, y: 0 }] })).toThrow(/sprites\[0\]: expected a cell or an anim/);
    expect(bad({ info: { o: { deep: 1 } } })).toThrow(/info.o: expected a string, number/);
    expect(bad([1])).toThrow(/view: expected an object/);
  });
});
