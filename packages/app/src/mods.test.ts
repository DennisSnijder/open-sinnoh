import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import { BUNDLED_MODS, packsFromFiles } from './bundled-mods.ts';
import { backWithAddon, parseMods, rememberedMods, setAside } from './mods-store.ts';
import { DEMO_MOD, devPacksIfServed, modSource, toggleMod } from './pack-source.ts';
import { strings } from './strings/index.ts';

const pack = (id: string, base?: string, name = id): PackData => ({
  manifest: { id, name, version: '0.1.0', engine: '^1.0.0', dependencies: base ? { [base]: '^0.1.0' } : {}, loadAfter: base ? [base] : [], ...(base ? { base } : {}) },
  registries: {},
  scripts: { labels: {} },
  patches: [],
  remove: [],
  provenance: base ? 'original' : 'rom-derived',
});

describe('mods', () => {
  it('bundles the original platinum-demo mod and the aurora-isle, fogbound-valley and johto expansions (no ROM content) for the platinum base', () => {
    expect(BUNDLED_MODS.map((p) => [p.manifest.id, p.manifest.base, p.provenance])).toEqual([
      ['aurora-isle', 'platinum', 'original'],
      ['fogbound-valley', 'platinum', 'original'],
      ['johto', 'platinum', 'original'],
      ['platinum-demo', 'platinum', 'original'],
    ]);
    const [isle, valley, johto, demo] = BUNDLED_MODS as [PackData, PackData, PackData, PackData];
    // Aurora Isle: needs only Platinum, and touches only Canalave City (Halvard at the dock).
    expect(isle.manifest.dependencies).toEqual({ platinum: '^0.1.0' });
    expect(isle.patches.map((p) => p.id)).toEqual(['platinum:MAP_HEADER_CANALAVE_CITY']);
    expect(Object.keys(isle.scripts.labels).every((l) => l.startsWith('aurora-isle:'))).toBe(true);
    // Johto: the add-on's content made playable; its own labels, some of HeartGold's in new words, and patches into Platinum's and the add-on's zones.
    expect(johto.manifest.dependencies).toEqual({ platinum: '^0.1.0', hgss: '^1.1.0' });
    expect(Object.keys(johto.scripts.labels).filter((l) => !l.startsWith('johto:')).map((l) => l.slice('hgss:scr_seq_'.length)).sort()).toEqual(
      [
        // Floria without the Berry Pots, Oak's part at Mr. Pokémon's house, Fly's giver without the Radio Tower's story, Baoba without a phone number.
        'R36/off_1c6', 'R30R0201/off_2e8', 'T24/off_f0', 'R39/off_156',
        // J11: the Gym Leaders stay in their halls after Johto's League, whose scripts would send them out.
        'T23GYM0102/off_6c', 'T25GYM0101_004', 'T27GYM0101/off_83', 'T26GYM0101_007', 'T28GYM0101/off_1b', 'T28GYM0101/off_198', 'T30GYM0101/off_44',
        'D17R1101/off_1b', 'T25R1006/off_33', 'T26R0701/off_4e', 'T29/off_139', 'R47/off_b2', 'D44R0102/off_7d', 'T24/off_276',
        // J11: the ways that stay shut, the Hall of Fame's first visit, Elm after it, the rankings machine.
        'P01R0101_000', 'W40R0101_001', 'W40R0101/off_b1', 'W40R0101/off_108', 'T10R0701/off_1b4', 'T20R0101/off_526', 'T10R0101_007',
      ].sort(),
    );
    expect(johto.patches.map((p) => p.id)).toContain('platinum:MAP_HEADER_CANALAVE_CITY');
    expect(Object.keys(demo.scripts.labels)).toEqual(['platinum:TwinleafTown_Collector']);
    expect(demo.patches.map((p) => p.id)).toEqual(['platinum:SPECIES_CHIMCHAR', 'platinum:SPECIES_PIPLUP']);
    // The expansion: its own zones of ROM chunks by id, an elder patched into Route 210 north, only new labels.
    expect(valley.registries.zones!.map((z) => z.id)).toEqual(['MISTWARD_PATH', 'ECHO_HOLLOW', 'FOGWOOD', 'FOGBOUND_VALLEY', 'MISTMERE'].map((z) => `fogbound-valley:${z}`));
    expect(valley.registries.matrices!.find((m) => m.id === 'fogbound-valley:MATRIX_VALLEY')!.chunks).toEqual(['platinum:chunk/444']);
    expect(valley.patches.map((p) => p.id)).toEqual(['platinum:MAP_HEADER_ROUTE_210_NORTH']);
    expect(Object.keys(valley.scripts.labels).every((l) => l.startsWith('fogbound-valley:'))).toBe(true);
    // Their own records are all in their namespace.
    for (const mod of [isle, valley, demo]) for (const records of Object.values(mod.registries)) for (const r of records) expect(r.id.startsWith(`${mod.manifest.id}:`)).toBe(true);
  });

  it('reads bundled files grouped by pack folder', () => {
    const packs = packsFromFiles({
      '/packs/b/pack.json': JSON.stringify(pack('b', 'platinum').manifest),
      '/packs/a/pack.json': JSON.stringify(pack('a', 'platinum').manifest),
      '/packs/a/scripts.ir': 'platinum:X::\n  end\n',
    });
    expect(packs.map((p) => p.manifest.id)).toEqual(['a', 'b']);
    expect(packs[0]!.scripts.labels['platinum:X']).toHaveLength(1);
    expect(() => packsFromFiles({ '/elsewhere/pack.json': '{}' })).toThrow(/outside packs/);
  });

  it('lists the mods for the loaded base and toggles them; disabling restores the base alone', async () => {
    const base = pack('platinum');
    const bundled = [pack('platinum-demo', 'platinum', 'Demo'), pack('demo-mod', 'fixture')];
    const served = [pack('platinum-demo', 'platinum', 'Demo (dev server)'), pack('other', 'platinum', 'Other')];
    const offline = modSource(base, bundled, async () => []);
    expect(await offline.mods()).toEqual([{ id: 'platinum-demo', name: 'Demo', version: '0.1.0', source: 'bundled', needs: [] }]);
    // A dev server's mod replaces the bundled one with the same id.
    const dev = modSource(base, bundled, async () => served);
    expect(await dev.mods()).toEqual([
      { id: 'platinum-demo', name: 'Demo (dev server)', version: '0.1.0', source: 'dev', needs: [] },
      { id: 'other', name: 'Other', version: '0.1.0', source: 'dev', needs: [] },
    ]);
    // An installed mod replaces a bundled one and gives way to a served one; its author and description are listed.
    const mine = { ...pack('mine', 'platinum', 'Mine'), manifest: { ...pack('mine', 'platinum', 'Mine').manifest, author: 'Me', description: 'Mine.' } };
    const installed = modSource(base, bundled, async () => [served[1]!], [], async () => [mine, pack('other', 'platinum', 'Other (installed)')]);
    expect(await installed.mods()).toEqual([
      { id: 'platinum-demo', name: 'Demo', version: '0.1.0', source: 'bundled', needs: [] },
      { id: 'mine', name: 'Mine', version: '0.1.0', author: 'Me', description: 'Mine.', source: 'installed', needs: [] },
      { id: 'other', name: 'Other', version: '0.1.0', source: 'dev', needs: [] },
    ]);
    expect((await installed.load(['mine'])).map((p) => p.manifest.id)).toEqual(['platinum', 'mine']);

    let enabled = toggleMod([], 'platinum-demo', true);
    expect(enabled).toEqual(['platinum-demo']);
    expect((await offline.load(enabled)).map((p) => p.manifest.id)).toEqual(['platinum', 'platinum-demo']);
    expect(toggleMod(enabled, 'platinum-demo', true)).toEqual(['platinum-demo']);
    enabled = toggleMod(enabled, 'platinum-demo', false);
    expect(enabled).toEqual([]);
    expect(await offline.load(enabled)).toEqual([base]);
    await expect(offline.load(['demo-mod'])).rejects.toThrow('mod demo-mod is not available');
  });

  it('dev-served mods: none without a dev server (network error, 404); 5xx and bad bodies throw', async () => {
    const answer = (status: number, body: string, type = 'application/json') => (async () => new Response(body, { status, headers: { 'content-type': type } })) as typeof fetch;
    expect(await devPacksIfServed((async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch)).toEqual([]);
    expect(await devPacksIfServed(answer(404, 'not found', 'text/plain'))).toEqual([]);
    expect(await devPacksIfServed(answer(200, JSON.stringify({ packs: [pack('a', 'platinum')] })))).toHaveLength(1);
    await expect(devPacksIfServed(answer(500, 'boom', 'text/plain'))).rejects.toThrow(/500 boom/);
    await expect(devPacksIfServed(answer(200, '<!doctype html>', 'text/html'))).rejects.toThrow(/not JSON \(text\/html\)/);
    await expect(devPacksIfServed(answer(200, '{}'))).rejects.toThrow(/no "packs" list/);
  });

  it('the demo mod is hidden from players: a production build marks it, a development one lists it', async () => {
    const hidden = async () => (await modSource(pack('platinum'), [pack('platinum-demo', 'platinum'), pack('other', 'platinum')], async () => []).mods()).map((m) => m.hidden ?? false);
    expect(await hidden()).toEqual([false, false]);
    vi.stubEnv('DEV', false);
    try {
      expect(await hidden()).toEqual([true, false]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a production build never asks for dev-served mods: a start does not wait on the network', async () => {
    vi.stubEnv('DEV', false);
    try {
      const get = vi.fn<typeof fetch>();
      expect(await devPacksIfServed(get)).toEqual([]);
      expect(get).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('the HGSS asset pack (an add-on)', () => {
  const base = pack('platinum');
  const addon = (version = '1.0.0'): PackData => ({ ...pack('hgss'), manifest: { ...pack('hgss').manifest, version, dependencies: { platinum: '*' }, cosmetic: true, addon: true } });

  it('loads between the base and the mods, so a mod overrides it and it overrides the base', async () => {
    const mod = pack('platinum-demo', 'platinum');
    const source = modSource(base, [mod], async () => [], [addon()]);
    expect((await source.load([])).map((p) => p.manifest.id)).toEqual(['platinum', 'hgss']);
    expect((await source.load(['platinum-demo'])).map((p) => p.manifest.id)).toEqual(['platinum', 'hgss', 'platinum-demo']);
  });

  it('a mod that needs it lists it as needed while it is missing or at another version', async () => {
    const valley = pack('valley', 'platinum');
    valley.manifest.dependencies.hgss = '^1.0.0';
    const needs = async (addons: PackData[]) => (await modSource(base, [valley], async () => [], addons).mods())[0]!.needs;
    expect(await needs([])).toEqual([{ id: 'hgss', range: '^1.0.0', have: null }]);
    expect(await needs([addon('2.0.0')])).toEqual([{ id: 'hgss', range: '^1.0.0', have: '2.0.0' }]);
    expect(await needs([addon('1.1.0')])).toEqual([]);
  });

  it('the bundled Johto expansion and the Fogbound Valley are listed without it too, with what they need', async () => {
    const johto = BUNDLED_MODS.find((m) => m.manifest.id === 'johto')!;
    const valley = BUNDLED_MODS.find((m) => m.manifest.id === 'fogbound-valley')!;
    const listed = async (addons: PackData[]) => (await modSource(base, [johto, valley], async () => [], addons).mods()).map((m) => [m.id, m.hidden ?? false, m.needs.map((n) => n.id)]);
    expect(await listed([])).toEqual([['johto', false, ['hgss']], ['fogbound-valley', false, ['hgss']]]);
    expect(await listed([addon('1.1.0')])).toEqual([['johto', false, []], ['fogbound-valley', false, []]]);
  });

  it('what each adventure is, on its row, is what its pack.json says', () => {
    const ours = BUNDLED_MODS.filter((m) => m.manifest.id !== DEMO_MOD).map((m) => [m.manifest.id, m.manifest.description]);
    expect(Object.fromEntries(ours)).toEqual(strings('en').options.adventures);
    expect(Object.keys(strings('de').options.adventures)).toEqual(Object.keys(strings('en').options.adventures));
  });

  it('the bundled Fogbound Valley needs it', () => {
    expect(BUNDLED_MODS.find((m) => m.manifest.id === 'fogbound-valley')!.manifest.dependencies).toMatchObject({ hgss: '^1.0.0' });
  });
});


describe('the mods that are on, kept across reloads (lantern-nds:mods)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses a list of distinct pack ids strictly, and says why it rejects one', () => {
    expect(parseMods(null)).toEqual({ mods: [], problem: null });
    expect(parseMods('["fogbound-valley","platinum-demo"]')).toEqual({ mods: ['fogbound-valley', 'platinum-demo'], problem: null });
    expect(parseMods('{').problem).toMatch(/^not JSON/);
    expect(parseMods('{"a":1}')).toEqual({ mods: [], problem: 'not a list' });
    expect(parseMods('["Fogbound Valley"]')).toEqual({ mods: [], problem: '"Fogbound Valley" is not a pack id' });
    expect(parseMods('[3]')).toEqual({ mods: [], problem: '3 is not a pack id' });
    expect(parseMods('["a","a"]')).toEqual({ mods: [], problem: 'a mod is listed twice' });
  });

  it('keeps the stored mods this base offers, in order; a missing one or a bad list is left off with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(rememberedMods(['platinum-demo', 'fogbound-valley'], '["fogbound-valley","platinum-demo"]')).toEqual(['fogbound-valley', 'platinum-demo']);
    expect(warn).not.toHaveBeenCalled();
    expect(rememberedMods(['platinum-demo'], '["gone","platinum-demo"]')).toEqual(['platinum-demo']);
    expect(warn).toHaveBeenLastCalledWith('lantern-nds:mods: gone not available, left off');
    expect(rememberedMods(['platinum-demo'], 'nope')).toEqual([]);
    expect(warn.mock.lastCall![0]).toMatch(/^lantern-nds:mods: ignored \(not JSON/);
  });

  it('a mod left off for want of its add-on comes back with it, once; one removed meanwhile does not', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    try {
      const lacks = (id: string) => ({ id, needs: ['hgss'] });
      const ready = (id: string) => ({ id, needs: [] });
      expect(backWithAddon([ready('a')], null)).toEqual([]);
      setAside(['a'], null);
      setAside(['b', 'gone'], null);
      expect(backWithAddon([lacks('a'), lacks('b'), ready('c')], null)).toEqual([]);
      expect(backWithAddon([ready('a'), ready('b'), ready('c'), ready('gone')], null)).toEqual(['a', 'b']);
      expect(backWithAddon([ready('a'), ready('b')], null)).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the bundled mods can all be on together: no two put someone with the same number into one map', () => {
    const numbers = BUNDLED_MODS.flatMap((mod) =>
      mod.patches.flatMap((p) => (p.registry === 'zones' ? p.operations.flatMap((o) => ('value' in o && (o.value as { localId?: number } | null)?.localId !== undefined ? [`${p.id} ${(o.value as { localId: number }).localId}`] : [])) : [])),
    );
    expect(numbers.length).toBeGreaterThan(5);
    expect(numbers.filter((n, i) => numbers.indexOf(n) !== i)).toEqual([]);
  });
});
