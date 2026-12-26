import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { checkPack, checkSummary, ownFinding } from './check.ts';
import { classifyOp, coverageReport, coverageSummary } from './coverage.ts';
import { arrivalStatus, EXCLUDED_ZONE, EXEMPT_ZONE, m5Exemption, sweepSummary, sweepZones } from './sweep.ts';
import { LOCAL_IMPORTS, loadWorkspace } from './workspace.ts';
import { loadEngine } from './engine.ts';
import { parseArgs } from './index.ts';
import { testPack, testSummary } from './test-command.ts';

const PACKS = join(import.meta.dirname, '../../../packs');

describe('opensinnoh cli', () => {
  it('parses arguments', () => {
    const a = parseArgs(['packs/demo-mod', '--dependency', 'fixture=../f', '--replay', 'a.replay', '--browser', '--seed', '3']);
    expect(a).toMatchObject({ positional: ['packs/demo-mod'], dependencies: { fixture: '../f' }, replays: ['a.replay'], values: { seed: '3' } });
    expect(a.flags.has('browser')).toBe(true);
    expect(() => parseArgs(['--dependency', 'nope'])).toThrow('--dependency expects id=path');
    expect(() => parseArgs(['--frobnicate'])).toThrow('unknown option --frobnicate');
  });

  it('check reports load order, overrides and diagnostics', () => {
    const r = checkPack(join(PACKS, 'demo-mod'));
    expect(r.loadOrder.map((p) => p.id)).toEqual(['fixture', 'demo-mod']);
    expect(r.overrides).toEqual([{ label: 'fixture:Town_Guide', previousPack: 'fixture', pack: 'demo-mod' }]);
    expect(r.diagnostics).toEqual([]);
    // The fixture's abilities do nothing in battle: counted, not shown.
    expect(checkSummary(r)).toBe('demo-mod: ok (0 errors, 0 warnings, 2 packs, 1 label overrides; not shown: 6 warnings of the packs below it (--all shows them))');
  });

  it("check fails loudly on a mod record outside the mod's namespace", () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'opensinnoh-ns-')), 'demo-mod');
    cpSync(join(PACKS, 'demo-mod'), dir, { recursive: true });
    const data = JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as { texts: { id: string; text: string }[] };
    data.texts.push({ id: 'fixture:Text_NotMine', text: 'Hello' });
    writeFileSync(join(dir, 'data.json'), JSON.stringify(data));
    const r = checkPack(dir, { fixture: join(PACKS, 'fixture') });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.message)).toEqual(["demo-mod: new texts record fixture:Text_NotMine is outside the mod's namespace (demo-mod:…)"]);
  });

  it("check shows the mod's own findings; the base game's are counted, and --all shows them", () => {
    // A base with an unreachable label of its own, and a mod with one of its own.
    const root = mkdtempSync(join(tmpdir(), 'opensinnoh-own-'));
    cpSync(join(PACKS, 'fixture'), join(root, 'fixture'), { recursive: true });
    cpSync(join(PACKS, 'demo-mod'), join(root, 'demo-mod'), { recursive: true });
    writeFileSync(join(root, 'fixture/scripts.ir'), readFileSync(join(root, 'fixture/scripts.ir'), 'utf8') + '\nfixture:Base_Unused::\n  end\n');
    writeFileSync(join(root, 'demo-mod/scripts.ir'), readFileSync(join(root, 'demo-mod/scripts.ir'), 'utf8') + '\ndemo-mod:Mod_Unused::\n  end\n');
    const r = checkPack(join(root, 'demo-mod'));
    expect(r.diagnostics).toEqual([{ severity: 'warning', location: 'label demo-mod:Mod_Unused', message: 'unreachable: no record or reachable label refers to it' }]);
    expect(r.hidden).toEqual({ errors: 0, warnings: 7 });
    expect(checkSummary(r)).toBe('demo-mod: ok (0 errors, 1 warnings, 2 packs, 1 label overrides; not shown: 7 warnings of the packs below it (--all shows them))\n  warning: label demo-mod:Mod_Unused: unreachable: no record or reachable label refers to it');
    const all = checkPack(join(root, 'demo-mod'), {}, true);
    expect(all.diagnostics.map((d) => d.location).filter((l) => l.startsWith('label')).sort()).toEqual(['label demo-mod:Mod_Unused', 'label fixture:Base_Unused']);
    expect(checkSummary(all)).toMatch(/^demo-mod: ok \(0 errors, 8 warnings, 2 packs, 1 label overrides\)\n/);
  });

  it("a finding is the mod's own when it names the mod, or sits in a record or label the mod's files hold", () => {
    const ws = loadWorkspace(join(PACKS, 'demo-mod'));
    const own = ownFinding(ws.packs[0]!, loadGamePacks(ws.packs));
    const at = (location: string, message = 'unknown flags fixture:FLAG_X') => own({ severity: 'error', location, message });
    expect(at('zones fixture:ROUTE_1 events/objects/0 label', 'unknown labels demo-mod:Nope')).toBe(true);
    expect(at('species fixture:SPECIES_DRIPLING evolutions/0')).toBe(true); // patched by the mod
    expect(at('zones fixture:TOWN events/objects/2 label')).toBe(true); // patched by the mod
    expect(at('label fixture:Town_Guide #3 message')).toBe(true); // overridden by the mod
    expect(at('label fixture:Town_Guide_Other #3 message')).toBe(false);
    expect(at('zones fixture:ROUTE_1 events/objects/0 label')).toBe(false);
    expect(at('species fixture:SPECIES_EMBERKIT')).toBe(false);
  });

  it('check fails loudly on a missing dependency', () => {
    const r = checkPack(join(PACKS, 'demo-mod'), { fixture: join(PACKS, 'nope') });
    expect(r.ok).toBe(false);
    expect(r.diagnostics[0]!.message).toMatch(/nope: no pack.json|missing pack.json/);
  });

  it.skipIf(existsSync(join(LOCAL_IMPORTS, 'hgss')))('check tells the modder to import the HGSS asset pack a mod needs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'opensinnoh-addon-'));
    const mod = join(dir, 'dragon');
    cpSync(join(PACKS, 'demo-mod'), mod, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(mod, 'pack.json'), 'utf8')) as { dependencies: Record<string, string> };
    writeFileSync(join(mod, 'pack.json'), JSON.stringify({ ...manifest, dependencies: { ...manifest.dependencies, hgss: '^1.0.0' } }));
    const r = checkPack(mod, { fixture: join(PACKS, 'fixture') });
    expect(r.ok).toBe(false);
    expect(r.diagnostics[0]!.message).toContain('requires pack hgss: not found next to');
    expect(r.diagnostics[0]!.message).toContain('it is the HGSS asset pack: import your HeartGold or SoulSilver ROM once (pnpm opensinnoh import <heartgold.nds> --output .opensinnoh-cache/hgss)');
  });

  it('test runs every replay headless on the real World and VM and writes results.json', async () => {
    const output = mkdtempSync(join(tmpdir(), 'opensinnoh-test-'));
    const r = await testPack({ packDir: join(PACKS, 'demo-mod'), engine: loadEngine, output });
    expect(r.ok).toBe(true);
    expect(r.results.map((x) => [x.file.replace(/.*\//, ''), x.mode, x.ok, x.roundTrip])).toEqual([
      ['burrowbit-caught.replay', 'node', true, 'identical'],
      ['burrowbit-won.replay', 'node', true, 'identical'],
      ['hollow.replay', 'node', true, 'identical'],
      ['keeper-not-yet.replay', 'node', true, 'identical'],
      ['starter-swap.replay', 'node', true, 'identical'],
      // The demo mod's Pokétch app runs in the sandbox, its code read from the pack folder.
      ['tally.replay', 'node', true, 'identical'],
    ]);
    expect(testSummary(r)).toBe('demo-mod: 6/6 replay runs passed');
    expect(JSON.parse(readFileSync(join(output, 'results.json'), 'utf8'))).toEqual(JSON.parse(JSON.stringify(r)));
    await expect(testPack({ packDir: join(PACKS, 'demo-mod'), files: [], engine: loadEngine, output })).rejects.toThrow(
      /no .replay files/,
    );
  });

  it('coverage follows labels from the zones and classifies each op', () => {
    const r = coverageReport(join(PACKS, 'fixture'), {}, null);
    expect(r.zones).toEqual({ matched: 7, regex: null });
    expect(r.ops.distinct).toBe(r.ops.real + r.ops.stub + r.ops.unknown);
    expect(r.ops.unknown).toBe(0);
    expect(r.byOp.find((o) => o.op === 'end')).toMatchObject({ kind: 'real' });
    const room = coverageReport(join(PACKS, 'fixture'), {}, ':ROOM$');
    expect(room.zones.matched).toBe(1);
    expect(room.labels).toBeLessThan(r.labels);
    expect(coverageSummary(r)).toMatch(/^fixture: 7 zones, \d+ labels \(ROM-wide roots: \d+ zone labels, \+9 behaviour, \+2 new-game, \+\d+ entry labels\); \d+ distinct ops/);
    // ROM-wide roots: every script entry counts, so labels no zone reaches (behaviour and new-game scripts) are in.
    expect(r.roots.entries).toBeGreaterThan(0);
    expect(r.labels).toBeGreaterThan(r.roots.zones);
    expect(room.roots).toMatchObject({ behaviors: 0, newGame: 0, entries: 0 });
    expect(r.realMissing).toEqual([]);
    expect(coverageSummary({ ...r, realMissing: ['use_surf (M1b)', 'select_move_tutor_pokemon (M3a)'] })).toMatch(/FAIL: tagged real ops not implemented: use_surf \(M1b\), select_move_tutor_pokemon \(M3a\)$/);
    expect(classifyOp('play_music').kind).toBe('real');
    expect(classifyOp('play_trainer_encounter_bgm').kind).toBe('real');
    expect(classifyOp('no_such_op').kind).toBe('unknown');
  });

  it('sweep loads every zone headless and reports per zone', async () => {
    const ws = loadWorkspace(join(PACKS, 'fixture'));
    const r = sweepZones(ws.packs, await loadEngine(), { ticks: 10 });
    expect(r.zones).toEqual({ registry: 7, swept: 7, exempt: 0, excluded: [] });
    expect(r.failed).toBe(0);
    expect(r.results.map((z) => [z.zone, z.ok, z.spawn.from])).toEqual([
      ['fixture:ROOM', true, 'warp'],
      ['fixture:TOWN', true, 'warp'],
      ['fixture:TERRAIN', true, 'warp'],
      ['fixture:GROTTO', true, 'warp'],
      ['fixture:SHOP', true, 'object'],
      ['fixture:ROUTE_W', true, 'centre'],
      ['fixture:ROUTE_E', true, 'object'],
    ]);
    expect(r.results.map((z) => z.warps.map((w) => `${w.to} ${w.toWarp} ${w.x},${w.z} ${w.status}`))).toEqual([['fixture:TOWN 0 10,13 ok'], ['fixture:ROOM 0 15,20 ok'], ['fixture:GROTTO 0 16,27 ok'], ['fixture:TERRAIN 0 3,28 ok'], [], [], []]);
    expect(r.arrivals).toEqual({ checked: 4, dynamic: 0, unreachable: 0, bad: 0 });
    expect(r).toMatchObject({ unknownOps: {}, unknownMovementTypes: {}, unknownActions: {}, unnamedBehaviours: {}, exemptions: [] });
    expect(m5Exemption('behaviour', 'JUMP_NORTH_TWICE')).toBeUndefined();
    expect(m5Exemption('op', 'press_pastoria_gym_button')?.reason).toBe('gym puzzles (M5)');
    expect(m5Exemption('op', 'trigger_platform_lift')).toBeUndefined();
    expect(sweepSummary(r)).toMatch(/swept 7\/7 zones/);
    const { registries } = loadGamePacks(ws.packs);
    const town = registries.zones.get('fixture:TOWN' as Id)!;
    const room = registries.zones.get('fixture:ROOM' as Id)!;
    expect(arrivalStatus(registries, town, -1, 0, null)).toBe('out-of-bounds');
    // The room's arrival (15,20) is blocked: the player walks one step north onto the mat; south is the wall.
    expect(arrivalStatus(registries, room, 15, 20, 'up')).toBe('ok');
    expect(arrivalStatus(registries, room, 15, 20, 'down')).toBe('blocked');
    expect(EXCLUDED_ZONE.test('platinum:MAP_HEADER_UNUSED_BATTLE_PARK')).toBe(true);
    expect(EXCLUDED_ZONE.test('platinum:MAP_HEADER_NOTHING')).toBe(true);
    expect(EXCLUDED_ZONE.test('platinum:MAP_HEADER_UNKNOWN_578')).toBe(true);
    expect(EXCLUDED_ZONE.test('platinum:MAP_HEADER_TWINLEAF_TOWN')).toBe(false);
    expect(EXEMPT_ZONE.test('platinum:MAP_HEADER_DISTORTION_WORLD_B1F')).toBe(false);
    expect(EXEMPT_ZONE.test('platinum:MAP_HEADER_UNDERGROUND')).toBe(true);
    expect(EXEMPT_ZONE.test('platinum:MAP_HEADER_ETERNA_CITY_UNDERGROUND_MAN_HOUSE')).toBe(false);
  });
});
