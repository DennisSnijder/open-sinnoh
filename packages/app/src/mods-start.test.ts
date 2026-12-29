import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import { CountingStubLog, createGame } from '@opensinnoh/game';
import { createFakeScriptRunner, createFakeWorld } from '../../game/test/fakes.ts';
import { readPack } from '../../game/test/packs.ts';
import { modsThatLoad, modsToAsk, modsToOpen } from './mods-start.ts';
import { ASIDE_KEY, keepOff, MODS_KEY, storedMods, storeMods, turnedOff } from './mods-store.ts';
import type { ModInfo } from './pack-source.ts';

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const list = () => JSON.parse(storedMods(null) ?? '[]') as string[];
const needs = [{ id: 'hgss', range: '^1.0.0', have: null }];
const info = (id: string, more: Partial<ModInfo> = {}): ModInfo => ({ id, name: id.toUpperCase(), version: '1.0.0', source: 'bundled', needs: [], ...more });

/** One start of the game: `fails` do not load. Returns what it opened with, and what came back. */
async function start(offered: ModInfo[], build = 'v1', fails: string[] = []) {
  const source = { mods: async () => offered, load: async () => [], scope: null };
  const s = await modsToOpen(source, list().filter((id) => offered.some((m) => m.id === id)), build);
  s.opened(s.mods);
  const on = s.mods.filter((id) => !fails.includes(id));
  const back = s.opened(on);
  return { tried: s.mods, on, back, lacking: s.lacking.map((m) => m.id) };
}

it('mods whose add-on is gone wait, start after start, and come back with it in the order they had', async () => {
  const [a, b, c] = [info('a', { needs }), info('b'), info('c', { needs })];
  storeMods(['a', 'b', 'c'], null);
  for (let i = 0; i < 3; i++) expect(await start([a, b, c])).toMatchObject({ on: ['b'], lacking: ['a', 'c'] });
  expect(list()).toEqual(['b']);
  expect(await start([info('a'), b, info('c')])).toMatchObject({ on: ['a', 'b', 'c'], back: ['a', 'c'] });
  expect(await start([info('a'), b, info('c')])).toMatchObject({ on: ['a', 'b', 'c'], back: [] });
  expect(stored.has(ASIDE_KEY)).toBe(false);
});

it('takes the waiting mods as v0.36.1 stored them', async () => {
  stored.set(MODS_KEY, '["b"]');
  stored.set(ASIDE_KEY, '["a"]');
  expect((await start([info('a'), info('b')])).on).toEqual(['b', 'a']);
});

it('a mod that does not load waits, is not tried at every start, and is tried again by a new build or a new version of it', async () => {
  storeMods(['a', 'b'], null);
  const both = [info('a'), info('b')];
  expect(await start(both, 'v1', ['a'])).toMatchObject({ tried: ['a', 'b'], on: ['b'] });
  expect((await start(both, 'v1', ['a'])).tried).toEqual(['b']);
  expect(await start(both, 'v2', ['a'])).toMatchObject({ tried: ['a', 'b'], on: ['b'], back: [] });
  expect((await start(both, 'v2', ['a'])).tried).toEqual(['b']);
  expect(await start([info('a', { version: '1.0.1' }), info('b')], 'v2')).toMatchObject({ on: ['a', 'b'], back: ['a'] });
});

it('a mod that came back and stops the game is off for good after "Start without mods"', async () => {
  storeMods(['a'], null);
  await start([info('a')], 'v1', ['a']);
  expect((await start([info('a')], 'v2')).back).toEqual(['a']);
  // mods-on.ts `startWithoutMods`.
  storeMods([], null);
  for (const build of ['v2', 'v3']) expect((await start([info('a')], build)).tried).toEqual([]);
  expect(turnedOff(null)).toEqual(['a']);
});

it('what the player changes while a mod waits keeps it waiting; one removed from the device is forgotten', async () => {
  storeMods(['a', 'b'], null);
  await start([info('a', { needs }), info('b')]);
  storeMods([], null);
  storeMods(['c'], null);
  expect((await start([info('a'), info('b'), info('c')])).on.sort()).toEqual(['a', 'c']);
  storeMods(['b'], null);
  await start([info('b', { needs })]);
  await start([]);
  expect((await start([info('b')])).on).toEqual([]);
});

const FIXTURE = readPack('fixture');
const mod = (id: string, version = '1.0.0', flag = true): PackData => ({
  manifest: { id, name: id.toUpperCase(), version, engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] },
  registries: flag ? { flags: [{ id: `${id}:FLAG`, initial: false, scope: 'saved' } as never] } : {},
  scripts: { labels: {} },
  patches: [],
  remove: [],
  provenance: 'original',
});
const sourceOf = (packs: PackData[], more: Record<string, Partial<ModInfo>> = {}) => ({
  scope: null,
  mods: async () => packs.map((p) => info(p.manifest.id, { version: p.manifest.version, ...more[p.manifest.id] })),
  load: async (ids: readonly string[]) => [FIXTURE, ...ids.map((id) => packs.find((p) => p.manifest.id === id)!)],
});

it('of two mods that clash the bundled one stays on, though the installed one is first; what stays on keeps its order', async () => {
  const theirs = mod('theirs');
  theirs.registries = { flags: [{ id: 'ours:FLAG', initial: false, scope: 'saved' } as never] };
  const source = sourceOf([theirs, mod('fine'), mod('ours')], { theirs: { source: 'installed' }, fine: { source: 'installed' } });
  const { kept, problem } = await modsThatLoad(source, ['theirs', 'fine', 'ours']);
  expect(kept).toEqual(['fine', 'ours']);
  expect(problem).toMatch(/^The game opened without THEIRS: /);
});

const save = (packs: PackData[]) => JSON.stringify(createGame({ packs: [FIXTURE, ...packs], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}) }).save());

it('asks about a mod the save was made with that is on this device and off, but not for one the player turned off, one that waits or one that cannot open the save', async () => {
  const [a, b] = [mod('a'), mod('b')];
  const both = save([a, b]);
  const asks = async (packs: PackData[], on: string[], json = both, saved?: string, more = {}) => {
    const { ask, next } = await modsToAsk(sourceOf(packs, more), on, json, saved);
    return [ask.map((m) => m.id), next];
  };
  expect(await asks([a, b], ['b'])).toEqual([['a'], ['a', 'b']]);
  expect(await asks([b], ['b'])).toEqual([[], ['b']]);
  expect(await asks([a, b], ['b'], both, undefined, { a: { needs } })).toEqual([[], ['b']]);
  // Another major cannot open it.
  expect(await asks([mod('a', '2.0.0'), b], ['b'])).toEqual([[], ['b']]);
  // Played on without it: the last SAVE still has it.
  expect(await asks([a, b], ['b'], save([b]), both)).toEqual([['a'], ['a', 'b']]);
  keepOff(['a'], null);
  expect(await asks([a, b], ['b'])).toEqual([[], ['b']]);
  // Turned on by the player, then lost: asked again.
  storeMods(['a', 'b'], null);
  expect(turnedOff(null)).toEqual([]);
});
