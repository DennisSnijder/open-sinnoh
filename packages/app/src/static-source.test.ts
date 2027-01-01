import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import { isChunkError, StaleBuildError } from './chunk.ts';
import { scoped } from './game-scope.ts';
import { openModsDb } from './mods-db.ts';
import { connect } from './store.ts';
import { staticSource } from './pack-source.ts';

const ROOT = '/demo/0123456789ab/';
const manifest = { id: 'demo', name: 'Demo', version: '0.1.0', engine: '^1.0.0', dependencies: {}, loadAfter: [] };
const demo: PackData = { manifest, registries: { zones: [{ id: 'demo:TOWN' }] }, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' };
/** The demo's folder as the build ships it (tools/demo-pack.ts): its files and their list. */
const folder = (files: Record<string, string | object>, root = ROOT) => ({
  ...Object.fromEntries(Object.entries(files).map(([p, body]) => [`${root}${p.split('/').map(encodeURIComponent).join('/')}`, body])),
  [`${root}files.json`]: { files: Object.keys(files) },
});

/** A static server: the given files under their URLs (404 for anything else, the dev server's packs.json too), and the URLs asked for. */
function server(files: Record<string, string | object>) {
  const asked: string[] = [];
  const get = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const body = files[url];
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { get, asked };
}

afterEach(() => vi.unstubAllGlobals());

describe('the demo (a static pack source)', () => {
  it('loads the base pack from its folder and its files by ref, with its own scope and no mods', async () => {
    const { get, asked } = server(folder({ 'pack.json': manifest, 'data.json': demo.registries, 'models/a b.gltf': '{"asset":{}}' }));
    const source = await staticSource(ROOT, get, await connect(openModsDb));
    expect([source.label, source.scope, source.initialMods]).toEqual(['demo pack demo', 'demo', []]);
    expect(await source.load([])).toEqual([demo]);
    // The bundled mods are the platinum base's: none fits the demo.
    expect(await source.mods()).toEqual([]);
    expect(await (await source.assets.get('demo:models/a b.gltf'))!.text()).toBe('{"asset":{}}');
    await expect(source.assets.get('demo:models/gone.gltf')).rejects.toThrow('the demo has no file models/gone.gltf (404)');
    // Only the pack files it has (no scripts.ir, patches.json, remove.json here), then each asset when asked for.
    expect(asked.filter((u) => u.startsWith(ROOT))).toEqual([`${ROOT}files.json`, `${ROOT}pack.json`, `${ROOT}data.json`, `${ROOT}models/a%20b.gltf`, `${ROOT}models/gone.gltf`]);
  });

  it('a missing file list is a build that was replaced (the start restarts once into the latest); a mod or a bad manifest is refused', async () => {
    const gone = await staticSource(ROOT, server({}).get, await connect(openModsDb)).catch((e: unknown) => e);
    expect(gone).toBeInstanceOf(StaleBuildError);
    expect(isChunkError(gone)).toBe(true);
    const spa = (async () => new Response('<!doctype html><title>OpenSinnoh</title>', { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch;
    const fallback = await staticSource(ROOT, spa, await connect(openModsDb)).catch((e: unknown) => e);
    expect(fallback).toBeInstanceOf(StaleBuildError);
    const mod = { ...manifest, id: 'demo-mod', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] };
    await expect(staticSource(ROOT, server(folder({ 'pack.json': mod })).get, await connect(openModsDb))).rejects.toThrow('demo-mod is a mod (its base is fixture), not a base pack');
    await expect(staticSource(ROOT, server(folder({ 'pack.json': { id: 'demo' } })).get, await connect(openModsDb))).rejects.toThrow(/pack\.json/);
  });

  it('a dropped connection asks for the file once more; a second failure is the error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { get, asked } = server(folder({ 'pack.json': manifest, 'models/a.gltf': '{}' }));
    let drops = 0;
    const flaky = (async (...args: Parameters<typeof fetch>) => {
      if (drops > 0 && drops--) throw new TypeError('Failed to fetch');
      return get(...args);
    }) as typeof fetch;
    const source = await staticSource(ROOT, flaky, await connect(openModsDb));
    vi.useFakeTimers();
    try {
      drops = 1;
      const read = source.assets.get('demo:models/a.gltf');
      await vi.runAllTimersAsync();
      expect(await (await read)!.text()).toBe('{}');
      expect(asked.at(-1)).toBe(`${ROOT}models/a.gltf`);
      drops = 2;
      const lost = expect(source.assets.get('demo:models/a.gltf')).rejects.toThrow('Failed to fetch');
      await vi.runAllTimersAsync();
      await lost;
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps its mods under its own name, never the imported game's", async () => {
    const stored = new Map<string, string>([['lantern-nds:mods', '["platinum-demo"]']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    const source = await staticSource(ROOT, server(folder({ 'pack.json': manifest })).get, await connect(openModsDb));
    expect(source.initialMods).toEqual([]);
    expect(source.remember!([])).toBeNull();
    expect(Object.fromEntries(stored)).toEqual({ 'lantern-nds:mods': '["platinum-demo"]', 'lantern-nds:mods:demo': '[]' });
  });
});

describe('stored names per game', () => {
  it("the imported game keeps its names; another base pack's carry its id", () => {
    expect([scoped('main', null), scoped('main', 'demo'), scoped('lantern-nds:new-game', 'demo')]).toEqual(['main', 'main:demo', 'lantern-nds:new-game:demo']);
  });
});
