/**
 * What a mod does with the world by script and by the clock, on the fixture with the real world and script runner: weather
 * with its light and sky, a map drawn by the hour, flags of the day (contracts 0.99.0).
 */
import { describe, expect, it } from 'vitest';
import type { Id, PackData } from '@opensinnoh/core';
import { weatherAt } from '@opensinnoh/contracts';
import { checkReferences, createGame, loadGamePacks, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { engineHint, modHints } from '../../packages/cli/src/hints.ts';
import { readPack } from '../../packages/game/test/packs.ts';
import { momentMod } from '../fixtures/moment-mod.ts';

const f = (name: string) => `fixture:${name}` as Id;
const M = 'sky-mod';
const m = (name: string) => `${M}:${name}` as Id;
const HOUR = 3600;
const base = readPack('fixture');

/** A mod whose storm a script brings, whose western route has misty mornings, and whose town is another picture at night. */
function skyMod(edit: (mod: PackData) => void = () => {}): PackData {
  const town = base.registries.matrices!.find((x) => x.id === f('MATRIX_TOWN'))!;
  const mod = momentMod({
    id: M,
    moments: [],
    lights: [{ ...base.registries.lights!.find((l) => l.id === f('LIGHT_LAMP'))!, id: m('LIGHT_STORM') }],
    weathers: [
      { id: m('STORM'), name: 'STORM', light: m('LIGHT_STORM') },
      { id: m('MISTY_MORNINGS'), name: 'MISTY_MORNINGS', schedule: [{ until: 5 * HOUR, weather: f('OVERWORLD_WEATHER_CLEAR') }, { until: 9 * HOUR, weather: f('OVERWORLD_WEATHER_FOG') }, { until: 24 * HOUR, weather: f('OVERWORLD_WEATHER_CLEAR') }] },
    ],
    matrices: [{ ...town, id: m('TOWN_NIGHT') }],
    ir: `~:Storm::\n  opensinnoh_set_weather weather(~:STORM)\n  end\n`,
  });
  mod.patches = [
    { registry: 'zones', id: f('ROUTE_W'), operations: [{ op: 'replace', path: '/weather', value: m('MISTY_MORNINGS') }] },
    { registry: 'matrices', id: f('MATRIX_TOWN'), operations: [{ op: 'add', path: '/variants', value: [{ matrix: m('TOWN_NIGHT'), when: [{ from: 20 * HOUR, until: 4 * HOUR }] }] }] },
  ];
  edit(mod);
  return mod;
}

function at(zone: string, x: number, z: number, time: string, mod = skyMod()): Game {
  const g = createGame({ packs: [base, mod], createWorld, createScriptRunner, createApp, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
  g.setClock(undefined, time);
  settle(g);
  const s = g.save();
  Object.assign(s.state.player, { zone: f(zone), x, z, facing: 'left' });
  s.state.objects = [];
  g.load(s, 'arrival');
  settle(g);
  return g;
}
/** Presses A until the field is idle. */
function settle(g: Game): void {
  for (let i = 0; i < 900 && !g.canSave(); i++) {
    if (i % 4 === 0) g.press('a');
    else if (i % 4 === 2) g.release('a');
    g.advance(1);
  }
  g.release('a');
  expect(g.canSave()).toBe(true);
}
const weather = (g: Game) => g.world.view().weather;

describe('weather', () => {
  it('a script changes it at once, with its light; the save keeps it, and the next map has its own', () => {
    const g = at('ROUTE_W', 20, 20, '12:00');
    expect(weather(g)).toBe(f('OVERWORLD_WEATHER_CLEAR'));
    g.scripts.start({ label: m('Storm'), zone: f('ROUTE_W'), source: 'test' });
    g.advance(2);
    expect(weather(g)).toBe(m('STORM'));
    const again = at('ROUTE_W', 20, 20, '12:00');
    again.load(g.save());
    settle(again);
    expect(weather(again)).toBe(m('STORM'));
    again.world.warp(f('TOWN'), 12, 16, 'down');
    settle(again);
    expect(weather(again)).toBe(f('OVERWORLD_WEATHER_CLEAR'));
  });

  it("set in a map's transition script, it is the weather the map opens with", () => {
    const mod = skyMod((p) => p.patches[0]!.operations.push({ op: 'add', path: '/mapScripts/onTransition', value: m('Storm') }));
    expect(weather(at('ROUTE_W', 20, 20, '12:00', mod))).toBe(m('STORM'));
  });

  it('by the clock: it changes under the player when the hour comes, and Defog clears the mist of the moment', () => {
    const g = at('ROUTE_W', 20, 20, '04:59');
    expect([weather(g), g.state.weather]).toEqual([f('OVERWORLD_WEATHER_CLEAR'), m('MISTY_MORNINGS')]);
    g.setClock(undefined, '05:00');
    g.advance(2);
    expect(weather(g)).toBe(f('OVERWORLD_WEATHER_FOG'));
    g.setClock(undefined, '09:00');
    g.advance(2);
    expect(weather(g)).toBe(f('OVERWORLD_WEATHER_CLEAR'));
    const s = g.save();
    s.state.flags[f('FLAG_DEFOG_ACTIVE')] = true;
    g.setClock(undefined, '06:00');
    g.load(s, 'arrival');
    settle(g);
    expect(g.state.weather).toBe(f('OVERWORLD_WEATHER_CLEAR'));
  });

  it('weatherAt: the first step still to end', () => {
    const { registries } = loadGamePacks([base, skyMod()]);
    const now = (h: number) => weatherAt(registries.weathers, m('MISTY_MORNINGS'), h * HOUR).name;
    expect([0, 4.99, 5, 8.99, 9, 23.99].map(now)).toEqual(['CLEAR', 'CLEAR', 'FOG', 'FOG', 'CLEAR', 'CLEAR']);
    expect(weatherAt(registries.weathers, m('STORM'), 0).id).toBe(m('STORM'));
  });
});

describe('daily flags', () => {
  const [TODAY, EVER] = [m('FLAG_TODAY'), m('FLAG_EVER')];
  const daily = () => skyMod((mod) => (mod.registries.flags = [{ id: TODAY, initial: false, scope: 'saved', daily: true }, { id: EVER, initial: false, scope: 'saved' }] as never));
  const flags = (g: Game) => [TODAY, EVER].map((id) => g.state.flags[id] ?? false);

  it('are down again at midnight, in the game and in a save opened another day; the others stay', () => {
    const g = at('ROUTE_W', 20, 20, '23:58', daily());
    Object.assign(g.state.flags, { [TODAY]: true, [EVER]: true });
    const save = g.save();
    g.setClock(undefined, '23:59');
    g.advance(2);
    expect(flags(g)).toEqual([true, true]);
    g.setClock('2009-03-23', '00:00');
    g.advance(2);
    expect(flags(g)).toEqual([false, true]);
    g.load(save);
    expect(flags(g)).toEqual([false, true]);
    g.setClock('2009-03-22', '23:58');
    g.load(save);
    expect(flags(g)).toEqual([true, true]);
  });

  it('are saved flags', () => {
    expect(() => loadGamePacks([base, skyMod((mod) => (mod.registries.flags = [{ id: TODAY, initial: false, scope: 'map', daily: true }] as never))])).toThrow('a daily flag has the scope "saved"');
  });
});

describe('a map by the clock', () => {
  it('the night picks its picture when the map opens, across midnight', () => {
    const matrix = (time: string) => at('TOWN', 12, 16, time).world.view().matrix;
    expect(['19:59', '20:00', '00:00', '03:59', '04:00'].map(matrix)).toEqual([f('MATRIX_TOWN'), m('TOWN_NIGHT'), m('TOWN_NIGHT'), m('TOWN_NIGHT'), f('MATRIX_TOWN')]);
  });
});

describe('the checks', () => {
  const problems = (edit: (mod: PackData) => void) => {
    const game = loadGamePacks([base, skyMod(edit)]);
    return checkReferences(game).filter((d) => d.severity === 'error').map((d) => `${d.location}: ${d.message}`);
  };
  const hints = (edit: (mod: PackData) => void) => modHints({} as never, loadGamePacks([base, skyMod(edit)]).registries).filter((d) => d.location.startsWith('matrices')).map((d) => `${d.location}: ${d.message}`);
  const weathers = (mod: PackData) => mod.registries.weathers as unknown as { id: Id; schedule: { until: number; weather: Id }[]; light?: Id }[];

  it('a weather by the clock names plain weathers, ends at midnight and has nothing else of its own', () => {
    expect(problems(() => {})).toEqual([]);
    expect(problems((mod) => (weathers(mod)[1]!.schedule[0]!.weather = m('MISTY_MORNINGS')))).toEqual([`weathers ${m('MISTY_MORNINGS')} schedule[0]: ${m('MISTY_MORNINGS')} is a weather by the clock itself: name the weather it should be`]);
    expect(problems((mod) => (weathers(mod)[1]!.schedule[0]!.weather = f('OVERWORLD_WEATHER_SNOWPOINT_CITY')))[0]).toContain('is a weather of the year itself');
    expect(() => problems((mod) => void weathers(mod)[1]!.schedule.pop())).toThrow('schedule must be non-empty, in order and end at 86400 (midnight)');
    expect(() => problems((mod) => (weathers(mod)[1]!.light = m('LIGHT_STORM')))).toThrow('a weather by the clock (schedule) has no light of its own');
  });

  it('a script that names a weather there is none of', () => {
    expect(problems((mod) => (weathers(mod)[0]!.id = m('GALE')))).toEqual([`label ${m('Storm')} #0 opensinnoh_set_weather: unknown weathers ${m('STORM')}`]);
  });

  it('an engine that lets in an OpenSinnoh without these is warned of', () => {
    const said = (edit: (mod: PackData) => void) => engineHint(skyMod(edit)).map((d) => `${d.location}: ${d.message}`);
    const engine = (range: string, edit: (mod: PackData) => void = () => {}) => (mod: PackData) => ((mod.manifest.engine = range), edit(mod));
    const needs = 'needs mod API 1.2.0, and pack.json lets in older versions (engine ^1.0.0): write "engine": "^1.2.0"';
    const none = (mod: PackData) => ((mod.registries.flags = []), (mod.registries.weathers = []), (mod.registries.matrices = []));
    expect(said(engine('^1.2.0'))).toEqual([]);
    expect(said(engine('^1.0.0', (mod) => (mod.registries.flags = [{ id: m('FLAG_TODAY'), initial: false, scope: 'saved', daily: true }] as never)))).toEqual([`flags ${m('FLAG_TODAY')}: a daily flag ${needs}`]);
    expect(said(engine('^1.0.0', none))).toEqual([expect.stringContaining(`opensinnoh_set_weather ${needs}`)]);
    expect(said(engine('^1.0.0', (mod) => (none(mod), (mod.scripts.labels = {}))))).toEqual([]);
  });

  it('a clock that changes the ground is warned of', () => {
    expect(hints(() => {})).toEqual([]);
    const other = hints((mod) => ((mod.registries.matrices![0] as unknown as { chunks: Id[] }).chunks = [f('CHUNK_TOWN_WEST'), f('CHUNK_TOWN_WEST')]));
    expect(other).toEqual([expect.stringContaining(`matrices ${f('MATRIX_TOWN')} variants[0]: the clock picks ${m('TOWN_NIGHT')}, whose ground differs`)]);
  });
});
