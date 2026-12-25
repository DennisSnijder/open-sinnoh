/**
 * The modder's commands on the fixture base: `opensinnoh new` makes a mod that builds, checks clean and plays (its
 * person says hello); `eject` writes a base label into it as TypeScript that builds to the same IR; `pack` zips it,
 * and the app's install check takes the zip. Mods are made in the git-ignored `.opensinnoh-cache/test-mods/`.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { strToU8, unzipSync } from 'fflate';
import { parseIR } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createGame, ENGINE_VERSION, gameDriver, inspectModFiles, loadGamePacks, pictureHead, runReplay } from '@opensinnoh/game';
import { encodePng } from '@opensinnoh/g3d';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { checkMod, zipFiles } from '../../packages/app/src/mod-install.ts';
import { checkMod as checkSources, checkPack } from '../../packages/cli/src/check.ts';
import { ejectToPack } from '../../packages/cli/src/eject-command.ts';
import { pngDecodes } from '../../packages/cli/src/mod-files.ts';
import { newMod, pickLocalId } from '../../packages/cli/src/new-command.ts';
import { packMod, packWarning } from '../../packages/cli/src/pack-command.ts';
import { CHECKOUT, readDevStart, readPackDir } from '../../packages/cli/src/workspace.ts';
import { readPack } from '../../packages/game/test/packs.ts';
import { characterGltf, modFiles, modManifest } from '../fixtures/mod.ts';

const ROOT = join(CHECKOUT, '.opensinnoh-cache/test-mods');
mkdirSync(ROOT, { recursive: true });
const runDir = mkdtempSync(join(ROOT, 'run-'));
afterAll(() => rmSync(runDir, { recursive: true, force: true }));

const fixture = readPack('fixture');

describe('the modder commands (fixture base)', () => {
  it('new makes a mod that builds, checks clean and plays: its person in the town says hello', async () => {
    const { dir, files } = await newMod('hello-mod', 'fixture', join(runDir, 'hello-mod'));
    expect(files).toEqual(['.gitignore', 'README.md', 'data.json', 'dev.json', 'pack.json', 'patches.json', 'scripts.ir', 'scripts/greeter.ts', 'tsconfig.json']);
    // `opensinnoh dev`'s link starts the game beside the person, where the replay below stands.
    expect(readDevStart(dir)).toBe('fixture:TOWN,11,15,right');
    expect(JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8'))).toMatchObject({ id: 'hello-mod', engine: `^${ENGINE_VERSION}`, base: 'fixture', dependencies: { fixture: '^0.1.0' } });
    expect(JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8')).extends).toBe('../../../../tsconfig.json');
    expect(Object.keys(parseIR(readFileSync(join(dir, 'scripts.ir'), 'utf8')).labels)).toEqual(['hello-mod:Greeter']);
    const check = checkPack(dir);
    expect(check).toMatchObject({ ok: true, diagnostics: [], overrides: [] });
    expect(check.loadOrder.map((p) => p.id)).toEqual(['fixture', 'hello-mod']);

    const g = createGame({ packs: [fixture, readPackDir(dir)], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const replay = `warp fixture:TOWN 11 15 right
until idle
+1 press a
+1 release a
until message
+0 assert text hello-mod:Text_Hello 0
+1 press a
+1 release a
until idle
+0 assert position fixture:TOWN 11 15`;
    const r = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1 });
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
  });

  it("new gives the person a local id from the mod's id that no pack in the checkout uses in the zone", async () => {
    const localIdOf = (dir: string) => (JSON.parse(readFileSync(join(dir, 'patches.json'), 'utf8')) as { operations: { value?: { localId: number } }[] }[])[0]!.operations[1]!.value!.localId;
    const { dir } = await newMod('lamp-mod', 'fixture', join(runDir, 'lamp-mod'));
    const id = localIdOf(dir);
    expect(id).toBe(pickLocalId('lamp-mod', new Set([0, 100])));
    expect(id).toBeGreaterThanOrEqual(100);
    // It loads beside demo-mod, which puts its keeper (local id 100) into the same town.
    expect(() => loadGamePacks([fixture, readPack('demo-mod'), readPackDir(dir)])).not.toThrow();
    // The first free one from where the id points, wrapping within 100–255.
    const all = new Set(Array.from({ length: 156 }, (_, i) => 100 + i));
    all.delete(140);
    expect(pickLocalId('lamp-mod', all)).toBe(140);
    all.delete(140);
    all.add(140);
    expect(() => pickLocalId('lamp-mod', all)).toThrow('every local id from 100 to 255 is taken in that zone');
  });

  it('new refuses a bad id, an unknown base, or a folder that exists', async () => {
    await expect(newMod('Hello', 'fixture', join(runDir, 'x'))).rejects.toThrow('a mod id is lowercase letters');
    await expect(newMod('hello', 'emerald', join(runDir, 'x'))).rejects.toThrow('--base emerald: one of platinum, fixture');
    await expect(newMod('hello-mod', 'fixture', join(runDir, 'hello-mod'))).rejects.toThrow('exists');
    await expect(newMod('demo-mod', 'fixture', join(runDir, 'demo-mod'))).rejects.toThrow('demo-mod is the id of a pack that comes with OpenSinnoh');
  });

  it('a mod may be in a folder of its own anywhere: its scripts find @opensinnoh/script through a link', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'opensinnoh-outside-'));
    const { dir } = await newMod('far-mod', 'fixture', join(outside, 'far-mod'));
    expect(existsSync(join(dir, 'node_modules/@opensinnoh/script/src/index.ts'))).toBe(true);
    // As after a clone, where the link (git-ignored) is not there: the next build makes it.
    rmSync(join(dir, 'node_modules'), { recursive: true });
    rmSync(join(dir, 'scripts.ir'));
    expect(await checkSources(dir)).toMatchObject({ ok: true, diagnostics: [] });
    expect((await packMod(dir)).files).toEqual(['data.json', 'pack.json', 'patches.json', 'scripts.ir']);
    rmSync(outside, { recursive: true, force: true });
  });

  it('check builds the scripts first, and a script that does not build is what it finds', async () => {
    const dir = join(runDir, 'unbuilt');
    cpSync(join(runDir, 'hello-mod'), dir, { recursive: true });
    rmSync(join(dir, 'scripts.ir'));
    expect(await checkSources(dir)).toMatchObject({ ok: true, diagnostics: [] });
    writeFileSync(join(dir, 'scripts/b.ts'), 'export default 1;\n');
    const r = await checkSources(dir);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.message)).toEqual(['scripts/b.ts: needs `export default [label(...), ...]`']);
  });

  it('check warns of what a battle would not do as written', () => {
    const dir = join(runDir, 'duo');
    cpSync(join(runDir, 'hello-mod'), dir, { recursive: true });
    const move = { ...fixture.registries.moves![0]!, id: 'hello-mod:MOVE_FLOP', sourceIndex: 9000, effect: 'hello-mod:EFFECT_FLOP' };
    const twins = fixture.registries.trainers!.find((t) => t.id === 'fixture:TRAINER_TWINS')!;
    const data = JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as object;
    const trainer = { ...twins, id: 'hello-mod:TRAINER_DUO', sourceIndex: 9000, messages: { defeat: 'hello-mod:Text_Hello', defeated: 'hello-mod:Text_Hello' } };
    writeFileSync(join(dir, 'data.json'), JSON.stringify({ ...data, moves: [move], trainers: [trainer] }));
    const found = checkPack(dir).diagnostics.map((d) => `${d.severity} ${d.location}: ${d.message}`);
    expect(found.filter((f) => f.includes('MOVE_FLOP'))).toHaveLength(1);
    expect(found).toContainEqual(expect.stringMatching(/^warning trainers hello-mod:TRAINER_DUO messages\.defeated: there is no such line/));
    expect(found).toContainEqual('warning trainers hello-mod:TRAINER_DUO messages: a double battle ends with doubleBattleDefeat1 and doubleBattleDefeat2, one line each, and never says defeat: doubleBattleDefeat1 and doubleBattleDefeat2 are missing');
  });

  it('pack refuses files and scripts copied from the imported game, and warns of its texts and whole records', async () => {
    // A game outside the checkout's packs/ stands for the player's import.
    const outside = mkdtempSync(join(tmpdir(), 'opensinnoh-copies-'));
    cpSync(join(CHECKOUT, 'packs/fixture'), join(outside, 'fixture'), { recursive: true });
    const dir = join(runDir, 'copier');
    cpSync(join(runDir, 'hello-mod'), dir, { recursive: true });
    const [label, commands] = Object.entries(fixture.scripts.labels).find(([, c]) => c.length >= 5)!;
    const game = { fixture: join(outside, 'fixture') };
    writeFileSync(join(dir, 'scripts/copy.ts'), readFileSync(ejectToPack(label, dir).file, 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n'));
    for (const f of readdirSync(join(dir, 'scripts'))) if (!['greeter.ts', 'copy.ts'].includes(f)) rmSync(join(dir, 'scripts', f));
    expect(commands.length).toBeGreaterThanOrEqual(5);
    await expect(packMod(dir, game)).rejects.toThrow(`the script ${label} is ${label}`);
    rmSync(join(dir, 'scripts/copy.ts'));

    const hero = fixture.registries.sprites!.find((r) => r.id === 'fixture:SPRITE_HERO') as { id: string; atlas: string };
    cpSync(join(CHECKOUT, 'packs/fixture', hero.atlas.slice('fixture:'.length)), join(dir, 'mine.png'));
    const text = (fixture.registries.texts as unknown as { id: string; text: string }[]).find((t) => t.text.length >= 40)!;
    const data = JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as { texts: object[] };
    const write = (atlas: string) => writeFileSync(join(dir, 'data.json'), JSON.stringify({ texts: [...data.texts, { id: 'hello-mod:Text_Copy', text: text.text }], sprites: [{ ...hero, atlas }] }));
    write('hello-mod:mine.png');
    await expect(packMod(dir, game)).rejects.toThrow(`mine.png is the file ${hero.atlas}`);
    write(hero.atlas);
    const { warnings } = await packMod(dir, game);
    expect(warnings).toContainEqual(expect.stringContaining(`texts hello-mod:Text_Copy (${text.id})`));
    rmSync(outside, { recursive: true, force: true });
  });

  it('eject writes a base label into the mod as TypeScript; built, it overrides that label with the same IR', async () => {
    const dir = join(runDir, 'hello-mod');
    const r = ejectToPack('fixture:Town_Guide', dir);
    expect(r).toMatchObject({ file: join(dir, 'scripts/Town_Guide.ts'), labels: ['fixture:Town_Guide'], from: 'fixture' });
    expect(readFileSync(r.file, 'utf8')).toContain("label('fixture:Town_Guide', (s) => {\n    s.lockAll();");
    expect(() => ejectToPack('fixture:Town_Guide', dir)).toThrow('exists: move it away first');
    expect(() => ejectToPack('hello-mod:Greeter', dir)).toThrow("hello-mod:Greeter is hello-mod's own label");
    expect(() => ejectToPack('fixture:Nope', dir)).toThrow('no label fixture:Nope in fixture');

    // As eject wrote it, the script is the game's: pack refuses the mod.
    await expect(packMod(dir)).rejects.toThrow('scripts/Town_Guide.ts was written by opensinnoh eject: a mod may hold only scripts you wrote.');
    // Rewritten as the modder's own (here: its eject lines dropped), it packs, with a warning: a replaced label is often an
    // edited ROM script, which the modder may not share.
    writeFileSync(r.file, readFileSync(r.file, 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n'));
    const packed = await packMod(dir);
    expect(packed.overrides).toEqual(['fixture:Town_Guide']);
    expect(packWarning(packed)).toBe(
      'warning: the mod replaces 1 label of the game below it: fixture:Town_Guide.\n' +
        '  A replaced label is often an ejected script of your ROM, edited. Share only scripts you wrote yourself:\n' +
        '  docs/modding.md#rom-content-what-you-may-never-share',
    );
    const packFile = packed.file;
    const ir = parseIR(new TextDecoder().decode(unzipSync(readFileSync(packFile))['scripts.ir']!));
    expect(ir.labels['fixture:Town_Guide' as never]).toEqual(fixture.scripts.labels['fixture:Town_Guide' as never]);
    expect(checkPack(dir).overrides).toEqual([{ label: 'fixture:Town_Guide', previousPack: 'fixture', pack: 'hello-mod' }]);
  });

  it('eject writes a label of a game outside packs/ (the player\'s import) only where git ignores it', async () => {
    // A base outside the checkout's packs/ stands for the player's imported game.
    const outside = mkdtempSync(join(tmpdir(), 'opensinnoh-eject-'));
    symlinkSync(join(CHECKOUT, 'packs/fixture'), join(outside, 'fixture'));
    cpSync(join(runDir, 'hello-mod'), join(outside, 'hello-mod'), { recursive: true });
    rmSync(join(outside, 'hello-mod/scripts/Town_Guide.ts'));
    execFileSync('git', ['init', '-q', outside]);
    expect(() => ejectToPack('fixture:Town_Guide', join(outside, 'hello-mod'), { fixture: join(outside, 'fixture') })).toThrow('is not git-ignored: a label of your game is ROM material');
    const inside = join(runDir, 'rom-eject');
    cpSync(join(outside, 'hello-mod'), inside, { recursive: true });
    const r = ejectToPack('fixture:Town_Guide', inside, { fixture: join(outside, 'fixture') });
    expect(readFileSync(r.file, 'utf8')).toContain('never commit or share it');
    rmSync(outside, { recursive: true, force: true });
  });

  it('pack builds the scripts and zips what the game reads; the app installs the zip', async () => {
    const dir = join(runDir, 'hello-mod');
    writeFileSync(join(dir, 'notes.txt'), 'not part of the mod');
    const { packFile, files } = await pack(dir);
    expect(packFile).toBe(join(runDir, 'hello-mod-0.1.0.zip'));
    expect(files).toEqual(['data.json', 'pack.json', 'patches.json', 'scripts.ir']);
    const { pack: installed } = checkMod(zipFiles(new Uint8Array(readFileSync(packFile))), { packs: [fixture], engine: ENGINE_VERSION, bundled: ['demo-mod'] });
    expect(installed.manifest).toMatchObject({ id: 'hello-mod', version: '0.1.0', base: 'fixture' });
    const town = loadGamePacks([fixture, installed]).registries.zones.get('fixture:TOWN' as never)!;
    expect(town.events.objects.find((o) => o.label === 'hello-mod:Greeter')).toMatchObject({ x: 12, z: 15 });
  });

  it("pack builds the mod's Pokétch app and ships its .js, not the TypeScript", async () => {
    const dir = join(runDir, 'tally-mod');
    cpSync(join(runDir, 'hello-mod'), dir, { recursive: true });
    rmSync(join(dir, 'scripts/Town_Guide.ts'));
    writeFileSync(join(dir, 'pack.json'), readFileSync(join(dir, 'pack.json'), 'utf8').replaceAll('hello-mod', 'tally-mod'));
    writeFileSync(join(dir, 'scripts/greeter.ts'), readFileSync(join(dir, 'scripts/greeter.ts'), 'utf8').replaceAll('hello-mod', 'tally-mod'));
    writeFileSync(join(dir, 'patches.json'), readFileSync(join(dir, 'patches.json'), 'utf8').replaceAll('hello-mod', 'tally-mod'));
    writeFileSync(join(dir, 'data.json'), JSON.stringify({ texts: [{ id: 'tally-mod:Text_Hello', text: 'Hi' }], poketchApps: [{ id: 'tally-mod:APP_TALLY', name: 'Tally', code: 'tally-mod:poketch/tally.js' }] }));
    mkdirSync(join(dir, 'poketch'));
    cpSync(join(CHECKOUT, 'packs/demo-mod/poketch/tally.ts'), join(dir, 'poketch/tally.ts'));
    const { packFile, files } = await pack(dir);
    expect(files).toEqual(['data.json', 'pack.json', 'patches.json', 'poketch/tally.js', 'scripts.ir']);
    expect(readFileSync(join(dir, 'poketch/tally.js'), 'utf8')).toBe(readFileSync(join(CHECKOUT, 'packs/demo-mod/poketch/tally.js'), 'utf8'));
    expect(checkMod(zipFiles(new Uint8Array(readFileSync(packFile))), { packs: [fixture], engine: ENGINE_VERSION, bundled: [] }).assets.has('poketch/tally.js')).toBe(true);
  });

  it('pack refuses a mod that does not check clean, or one with the id of a mod that comes with OpenSinnoh', async () => {
    const dir = join(runDir, 'broken');
    cpSync(join(runDir, 'hello-mod'), dir, { recursive: true });
    writeFileSync(join(dir, 'data.json'), JSON.stringify({ texts: [{ id: 'fixture:Text_NotMine', text: 'Hi' }] }));
    await expect(packMod(dir)).rejects.toThrow("new texts record fixture:Text_NotMine is outside the mod's namespace");
    const taken = join(runDir, 'taken');
    cpSync(join(CHECKOUT, 'packs/demo-mod'), taken, { recursive: true });
    await expect(packMod(taken)).rejects.toThrow('demo-mod is the id of a pack that comes with OpenSinnoh');
    expect(existsSync(join(runDir, 'demo-mod-0.1.0.zip'))).toBe(false);
  });

  it('pack takes the files the records name and the files their glTFs name, and refuses one that is missing', async () => {
    const dir = join(runDir, 'lantern-folk');
    for (const [path, bytes] of Object.entries(modFiles())) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), bytes);
    }
    writeFileSync(join(dir, 'models/unused.png'), 'not named by any record');
    const packed = await packMod(dir);
    const { file: packFile, files } = packed;
    expect(files).toEqual(['data.json', 'models/character.bin', 'models/character.gltf', 'pack.json', 'patches.json']);
    expect(packWarning(packed)).toBeNull();
    expect(checkMod(zipFiles(new Uint8Array(readFileSync(packFile))), { packs: [fixture], engine: ENGINE_VERSION, bundled: [] }).assets.size).toBe(2);
    const model = join(dir, 'models/character.gltf');
    const whole = readFileSync(model, 'utf8');
    const glowing = (glow: string) => {
      const gltf = JSON.parse(whole) as { materials?: object[] };
      writeFileSync(model, JSON.stringify({ ...gltf, materials: [{ ...gltf.materials?.[0], name: 'fire', extras: { lantern: { glow } } }] }));
      return checkPack(dir).diagnostics.map((d) => `${d.location}: ${d.message}`);
    };
    expect(glowing('lamp')).toEqual([]);
    expect(glowing('torch')).toEqual(['models/character.gltf: the material fire has a glow that is not one of lamp, window']);
    writeFileSync(model, whole);
    rmSync(join(dir, 'models/character.bin'));
    await expect(packMod(dir)).rejects.toThrow('models/character.gltf: it names models/character.bin, which is not in the mod');
  });

  it("check and pack hold a mod to the installer's limits, and find a damaged picture", async () => {
    const dir = join(runDir, 'limits');
    const hero = fixture.registries.sprites!.find((r) => r.id === 'fixture:SPRITE_HERO')!;
    const write = (name: string, png: Uint8Array) => {
      rmSync(dir, { recursive: true, force: true });
      const mod = { ...modFiles(modManifest({ id: 'limits', name })), 'hero.png': png, 'data.json': strToU8(JSON.stringify({ sprites: [{ ...hero, atlas: 'limits:hero.png' }] })) };
      delete (mod as Record<string, Uint8Array>)['patches.json'];
      for (const [path, bytes] of Object.entries(mod)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), bytes);
      }
      return checkPack(dir).diagnostics.map((d) => `${d.severity} ${d.location}: ${d.message}`);
    };
    const png = encodePng(3, 2, new Uint8Array(24).fill(90));
    expect(write('Limits', png)).toEqual([]);
    expect((await packMod(dir)).files).toEqual(['data.json', 'hero.png', 'pack.json']);
    expect(write('L'.repeat(41), png)).toEqual(['error pack.json: the name is 41 characters long, and 40 is the most']);
    await expect(packMod(dir)).rejects.toThrow('pack.json: the name is 41 characters long, and 40 is the most');
    const huge = png.slice();
    new DataView(huge.buffer).setUint32(16, 50_000);
    expect(write('Limits', huge)).toEqual(['error hero.png: the picture is 50000×2 pixels, and 4096×4096 is the most']);
    // Its image data damaged, cut off, or of another size than it declares.
    const flipped = png.slice();
    flipped[45]! ^= 1;
    const other = png.slice();
    new DataView(other.buffer).setUint32(16, 300);
    for (const bad of [flipped, png.subarray(0, 60), other]) expect(write('Limits', bad)).toEqual(['error hero.png: the picture is damaged and cannot be read']);
  });

  it('takes every picture and model of the original packs', () => {
    let pictures = 0;
    for (const id of ['fixture', 'demo']) {
      const dir = join(CHECKOUT, 'packs', id);
      const found = inspectModFiles(id, loadGamePacks([readPackDir(dir)]).registries, (path) => readFileSync(join(dir, path)));
      expect(found.problems).toEqual([]);
      for (const p of found.pictures) expect(pngDecodes(p.bytes), p.path).toBe(true);
      pictures += found.pictures.length;
    }
    expect(pictures).toBeGreaterThan(50);
  });

  it("reads a JPEG's size past its other parts", () => {
    const part = (marker: number, ...bytes: number[]) => [0xff, marker, 0, bytes.length + 2, ...bytes];
    const jpeg = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]);
    const size = [8, 0x10, 0x00, 0x00, 0x40, 3, 0, 0, 0];
    expect(pictureHead(jpeg(part(0xe0, 74, 70, 73, 70), [0xff], part(0xc4, 1, 2), part(0xc2, ...size)))).toEqual({ type: 'image/jpeg', width: 64, height: 4096 });
    expect(pictureHead(jpeg(part(0xe0, 74, 70, 73, 70)))).toBeNull();
    expect(pictureHead(new Uint8Array())).toBeNull();
  });

  it('pack refuses a record naming a folder, ".", or ".." instead of one file', async () => {
    const dir = join(runDir, 'lantern-folk');
    writeFileSync(join(dir, 'models/character.bin'), characterGltf().bin);
    const data = JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as { models: { id: string; gltf: string }[] };
    for (const [gltf, why] of [
      ['lantern-folk:models', 'lantern-folk:models names a folder: a record names one file'],
      ['lantern-folk:.', 'missing asset lantern-folk:.'],
      ['lantern-folk:models/../data.json', 'lantern-folk:models/../data.json is not a path of a file in the mod'],
    ]) {
      writeFileSync(join(dir, 'data.json'), JSON.stringify({ ...data, models: [...data.models, { id: 'lantern-folk:MODEL_ODD', gltf }] }));
      await expect(packMod(dir)).rejects.toThrow(why);
    }
  });
});

async function pack(dir: string): Promise<{ packFile: string; files: string[] }> {
  const r = await packMod(dir);
  return { packFile: r.file, files: r.files };
}
