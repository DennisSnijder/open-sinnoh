import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { deflateSync, strFromU8, strToU8, zipSync } from 'fflate';
import { loadGamePacks, ENGINE_VERSION } from '@opensinnoh/game';
import type { PackData, RegistryRecord } from '@opensinnoh/core';
import { PACKS_DIR, readPack } from '../../game/test/packs.ts';
import { characterGltf, MOD_ID, modFiles, modManifest, modZip } from '../../../tests/fixtures/mod.ts';
import { assetsFromUrls } from './bundled-mods.ts';
import { HGSS_PACK } from '@opensinnoh/importer';
import { encodePng } from '@opensinnoh/text';
import { addonRefErrors, checkMod, decodePictures, folderFiles, IMPORTABLE_ADDONS, MAX_MOD_FILES, MAX_MOD_MB, ModRefused, zipFiles, type ModTarget } from './mod-install.ts';
import { modsThatMayFail } from './mod-recheck.ts';
import { openModsDb } from './mods-db.ts';
import { connect, done } from './store.ts';
import { bundledAsset, installedMods, modSource } from './pack-source.ts';
import { strings } from './strings/index.ts';

const S = strings('en');
const fixture = readPack('fixture');
const target: ModTarget = { packs: [fixture], engine: ENGINE_VERSION, bundled: ['demo-mod'] };

/** The test mod's files with `edit` applied (a file set to null is left out). */
function files(edit: Record<string, Uint8Array | null> = {}, manifest = modManifest()): Map<string, Uint8Array> {
  const all = { ...modFiles(manifest), ...edit };
  return new Map(Object.entries(all).filter((e): e is [string, Uint8Array] => e[1] !== null));
}

const json = (v: unknown) => strToU8(JSON.stringify(v));
const refusal = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof ModRefused) return e.message;
    throw e;
  }
  throw new Error('not refused');
};

describe('installing a mod from a file', () => {
  it('reads a .zip with the mod at its root or in one folder, leaving out code and what archivers add', () => {
    const flat = zipFiles(modZip());
    expect([...flat.keys()].sort()).toEqual(['data.json', 'models/character.bin', 'models/character.gltf', 'pack.json', 'patches.json']);
    const extra = { ...modFiles(), 'scripts/quest.ts': strToU8('export default []'), '.DS_Store': strToU8('x'), 'models/.hidden.png': strToU8('x') };
    const nested = zipFiles(modZip(extra, 'lantern-folk-1.2.0'));
    expect([...nested.keys()].sort()).toEqual([...flat.keys()].sort());
    expect(nested.get('models/character.bin')).toEqual(characterGltf().bin);
  });

  it('checks a good mod against the game and keeps its assets; the game then loads it with the model replaced', () => {
    const { pack, assets } = checkMod(zipFiles(modZip()), target);
    expect(pack.manifest).toMatchObject({ id: MOD_ID, version: '1.2.0', author: 'The OpenSinnoh tests', base: 'fixture' });
    expect([...assets.keys()].sort()).toEqual(['models/character.bin', 'models/character.gltf']);
    const game = loadGamePacks([fixture, pack]);
    expect(game.registries.models.get('fixture:MODEL_TABLE' as never)!.gltf).toBe('lantern-folk:models/character.gltf');
    expect(game.registries.sprites.get('fixture:SPRITE_HELPER' as never)).toEqual({ id: 'fixture:SPRITE_HELPER', model: 'lantern-folk:MODEL_CHARACTER', turns: true, clips: { stand: 'stand', walk: 'walk' } });
  });

  it("keeps a Pokétch app's .js module (run in the sandbox) and leaves out every other code file", () => {
    const data = JSON.parse(new TextDecoder().decode(modFiles()['data.json']!)) as Record<string, unknown[]>;
    data.poketchApps = [{ id: 'lantern-folk:APP_LANTERN', name: 'Lantern', code: 'lantern-folk:apps/lantern.js' }];
    const extra = { 'data.json': json(data), 'apps/lantern.js': strToU8('export const init = () => 0;'), 'apps/stray.js': strToU8('x'), 'apps/lantern.ts': strToU8('x'), 'apps/lantern.mjs': strToU8('x') };
    const { assets } = checkMod(zipFiles(modZip({ ...modFiles(), ...extra })), target);
    expect([...assets.keys()].sort()).toEqual(['apps/lantern.js', 'models/character.bin', 'models/character.gltf']);
    expect(refusal(() => checkMod(files({ 'data.json': json(data) }), target))).toBe(S.mods.missingFile('Lantern folk', 'apps/lantern.js'));
  });

  it('refuses a script the game could not run, naming the command', () => {
    const script = (body: string) => refusal(() => checkMod(files({ 'scripts.ir': strToU8(`${MOD_ID}:Talk::\n${body}`) }), target));
    expect(script('  lock_all\n  mesage 1\n  end\n')).toBe(S.mods.badData('Lantern folk', `label ${MOD_ID}:Talk #1 mesage: there is no script command mesage`));
    expect(script('  lock_all\n')).toBe(S.mods.badData('Lantern folk', `label ${MOD_ID}:Talk: runs past its last command: end it with end, go_to or return`));
  });

  it('checked again after an update: a mod that names what the game no longer has is named, and stays on', async () => {
    const { pack } = checkMod(zipFiles(modZip()), target);
    // The next version of the game lacks the model the mod's record draws.
    const data = { ...pack, registries: { ...pack.registries, sprites: [{ id: `${MOD_ID}:SPRITE_X`, model: 'fixture:MODEL_GONE' } as unknown as RegistryRecord] } };
    const source = { load: async (mods: readonly string[]) => [fixture, ...(mods.length ? [data] : [])], mods: async () => [{ id: MOD_ID, name: 'Lantern folk', version: '1.2.0', source: 'installed' as const, needs: [] }] };
    const said = await modsThatMayFail(source, [MOD_ID]);
    expect(said).toMatch(/^Lantern folk may not work with this version of OpenSinnoh: sprites .*fixture:MODEL_GONE.* Look for a newer version of the mod\.$/);
    expect(await modsThatMayFail({ ...source, load: async (mods) => [fixture, ...(mods.length ? [pack] : [])] }, [MOD_ID])).toBe('');
  });

  it('refuses a file that is not a mod, saying why', () => {
    expect(refusal(() => zipFiles(strToU8('not a zip at all')))).toBe(S.mods.notZip);
    expect(refusal(() => zipFiles(modZip({ 'data.json': json({}) })))).toBe(S.mods.noManifest);
    expect(refusal(() => zipFiles(modZip({ 'pack.json': modFiles()['pack.json']!, '../evil.png': strToU8('x') })))).toBe(S.mods.unsafePath('../evil.png'));
    const big = new Uint8Array(MAX_MOD_MB * 1024 * 1024 + 1);
    expect(refusal(() => zipFiles(big))).toBe(S.mods.tooLarge(MAX_MOD_MB));
  });

  it('refuses a zip bomb from the sizes its directory declares, before inflating anything, and too many files', () => {
    // A small zip whose entries declare more than MAX_MOD_MB unpacked (the central directory's uncompressed size, at 24).
    const zip = modZip({ ...modFiles(), 'a.png': new Uint8Array(1000), 'b.png': new Uint8Array(1000) });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let declared = 0;
    for (let at = 0; at + 46 <= zip.byteLength; at++) {
      if (view.getUint32(at, true) !== 0x02014b50) continue;
      view.setUint32(at + 24, 0x7fffffff, true);
      declared++;
    }
    expect(declared).toBe(7);
    expect(refusal(() => zipFiles(zip))).toBe(S.mods.tooLarge(MAX_MOD_MB));
    const many = Object.fromEntries(Array.from({ length: MAX_MOD_FILES + 1 }, (_, i) => [`f/${i}.png`, new Uint8Array(0)]));
    expect(refusal(() => zipFiles(modZip({ ...modFiles(), ...many })))).toBe(S.mods.tooManyFiles(MAX_MOD_FILES));
  });

  /** A .zip of `count` files that are all the same `packed` bytes and say they unpack to `declared` (their checksum that of no bytes). */
  function sharing(packed: Uint8Array, method: 0 | 8, count: number, declared = 0): Uint8Array {
    const [local, entry] = [30 + 1, 46 + 4];
    const zip = new Uint8Array(local + packed.length + entry * count + 22);
    const v = new DataView(zip.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(26, 1, true);
    zip.set(packed, local);
    const directory = local + packed.length;
    for (let i = 0; i < count; i++) {
      const at = directory + entry * i;
      v.setUint32(at, 0x02014b50, true);
      v.setUint16(at + 10, method, true);
      v.setUint32(at + 20, packed.length, true);
      v.setUint32(at + 24, declared, true);
      v.setUint16(at + 28, 4, true);
      zip.set(strToU8(String(1000 + i)), at + 46);
    }
    const end = directory + entry * count;
    v.setUint32(end, 0x06054b50, true);
    v.setUint16(end + 8, count, true);
    v.setUint16(end + 10, count, true);
    v.setUint32(end + 16, directory, true);
    return zip;
  }

  it('refuses files that share bytes of the .zip, or hold more than they say', () => {
    const damaged = (name: string) => S.modFiles.damaged(name);
    // 5 MB that would become 1.5 GB: 300 files of the same bytes, which say they are empty.
    expect(refusal(() => zipFiles(sharing(new Uint8Array(5_000_000), 0, 300)))).toBe(damaged('1001'));
    // 50 kB that would inflate to 1 GB: 20 files of the same bytes.
    const zeros = deflateSync(new Uint8Array(50_000_000));
    expect(zeros.length).toBeLessThan(60_000);
    expect(refusal(() => zipFiles(sharing(zeros, 8, 20)))).toBe(damaged('1001'));
    // One file alone.
    expect(refusal(() => zipFiles(sharing(new Uint8Array(1000), 0, 1)))).toBe(damaged('1000'));
    expect(refusal(() => zipFiles(sharing(zeros, 8, 1)))).toBe(damaged('1000'));
    expect(refusal(() => zipFiles(sharing(zeros, 8, 1, 49_999_999)))).toBe(damaged('1000'));
  });

  it('unpacks a file longer than one step of the inflater whole', () => {
    const noise = Uint8Array.from({ length: 300_000 }, (_, i) => (Math.imul(i, 2654435761) >>> 24) ^ (i >> 7));
    expect(zipFiles(modZip({ ...modFiles(), 'noise.png': noise })).get('noise.png')).toEqual(noise);
  });

  it('refuses a .zip with a damaged file in it, naming the file', () => {
    const zip = zipSync(modFiles(), { level: 0 });
    const at = strFromU8(zip, true).indexOf(strFromU8(characterGltf().bin.subarray(0, 40), true));
    expect(at).toBeGreaterThan(0);
    expect(zipFiles(zip).get('models/character.bin')).toEqual(characterGltf().bin);
    zip[at + 9]! ^= 1;
    expect(refusal(() => zipFiles(zip))).toBe('models/character.bin: the file is damaged in the .zip. Download the mod again.');
  });

  it("counts a picked folder's files before reading any, without the ones it leaves out", async () => {
    let reads = 0;
    const file = (path: string, bytes = new Uint8Array()) => ({ name: path, webkitRelativePath: `my-mod/${path}`, size: bytes.byteLength, arrayBuffer: async () => (reads++, bytes.slice().buffer) }) as unknown as File;
    const mod = Object.entries(modFiles()).map(([path, bytes]) => file(path, bytes.slice()));
    const many = (folder: string) => Array.from({ length: MAX_MOD_FILES + 1 }, (_, i) => file(`${folder}/${i}`));
    expect([...(await folderFiles([...mod, ...many('.git/objects')])).keys()].sort()).toEqual(Object.keys(modFiles()).sort());
    expect(reads).toBe(5);
    await expect(folderFiles([...mod, ...many('notes')])).rejects.toThrow(S.mods.tooManyFiles(MAX_MOD_FILES));
    expect(reads).toBe(5);
  });

  it('refuses names and texts that break or rewrite the mod list', () => {
    const bad = (edit: Record<string, unknown>) => refusal(() => checkMod(files({}, modManifest(edit)), target));
    expect(bad({ name: 'n'.repeat(41) })).toBe('pack.json: the name is 41 characters long, and 40 is the most.');
    expect(bad({ name: ' ' })).toBe('pack.json: the name is empty.');
    expect(bad({ author: 'a'.repeat(41) })).toBe('pack.json: the author is 41 characters long, and 40 is the most.');
    expect(bad({ description: 'd'.repeat(301) })).toBe('pack.json: the description is 301 characters long, and 300 is the most.');
    expect(bad({ author: 'Kai \u202Etxet' })).toBe('pack.json: the author holds a line break or another character that is not plain text.');
    expect(bad({ name: 'Two\nlines' })).toMatch(/^pack\.json: the name holds a line break/);
    // At the limits, and in any script, they are fine.
    for (const name of ['🏔️'.repeat(20), 'مغامرة في الوادي', '霧の谷']) expect(() => checkMod(files({}, modManifest({ name, author: 'a'.repeat(40), description: 'd'.repeat(300) })), target)).not.toThrow();
  });

  it('refuses more than 16 Pokétch apps, and files nested so deep that reading them would overflow', () => {
    const data = JSON.parse(strFromU8(modFiles()['data.json']!)) as Record<string, unknown[]>;
    const apps = (n: number) => files({ 'data.json': json({ ...data, poketchApps: Array.from({ length: n }, (_, i) => ({ id: `${MOD_ID}:APP_${i}`, name: 'Lantern', code: `${MOD_ID}:app.js` })) }), 'app.js': strToU8('export const init = () => 0;') });
    expect(() => checkMod(apps(16), target)).not.toThrow();
    expect(refusal(() => checkMod(apps(17), target))).toBe('data.json: 17 Pokétch apps, and 16 is the most for one mod.');
    const deep = `${'['.repeat(20_000)}${']'.repeat(20_000)}`;
    expect(refusal(() => checkMod(files({ 'patches.json': strToU8(`[{"registry":"models","id":"fixture:MODEL_TABLE","operations":[{"op":"add","path":"/x","value":${deep}}]}]`) }), target))).toBe('patches.json: lists and objects are nested more than 64 deep.');
    expect(refusal(() => checkMod(files({ 'data.json': strToU8(`{"flags":[{"id":"${MOD_ID}:F","initial":${deep}}]}`) }), target))).toBe('data.json: lists and objects are nested more than 64 deep.');
  });

  it('refuses models the game could not read, naming the file', () => {
    const { gltf, bin } = characterGltf();
    const model = (v: unknown) => refusal(() => checkMod(files({ 'models/character.gltf': typeof v === 'string' ? strToU8(v) : json(v) }), target));
    const good = JSON.parse(gltf) as Record<string, unknown>;
    const notGltf = 'models/character.gltf: the model is not a glTF 2.0 file (.gltf with its JSON, not .glb).';
    for (const v of ['null', '{}', 'glTF', '[]', { ...good, asset: { version: '1.0' } }, { ...good, buffers: [null] }, { ...good, images: {} }]) expect(model(v)).toBe(notGltf);
    for (const uri of ['https://example.com/a.bin', '//example.com/a.bin', '/etc/a.bin', '../../a.bin', 'a%.bin']) {
      expect(model({ ...good, buffers: [{ uri, byteLength: 1 }] })).toBe(`models/character.gltf: it names ${uri}, which is not a file of the mod.`);
    }
    expect(refusal(() => checkMod(files({ 'models/character.bin': bin.subarray(0, 100) }), target))).toBe(
      `models/character.bin: the file is cut off (100 bytes of the ${bin.byteLength} that models/character.gltf reads).`,
    );
    // The name of the file does not matter: a model record's file is a model.
    const data = JSON.parse(strFromU8(modFiles()['data.json']!)) as { models: { gltf: string }[] };
    data.models[0]!.gltf = `${MOD_ID}:models/Other.GLTF`;
    expect(refusal(() => checkMod(files({ 'data.json': json(data), 'models/Other.GLTF': strToU8('{}') }), target))).toMatch(/^models\/Other\.GLTF: the model is not/);
  });

  it('refuses a picture that is none, or that declares a size no phone draws, before anything decodes it', async () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255));
    /** The same small file, declaring another size. */
    const declaring = (width: number, height: number) => {
      const p = png.slice();
      new DataView(p.buffer).setUint32(16, width);
      new DataView(p.buffer).setUint32(20, height);
      return p;
    };
    const hero = fixture.registries.sprites!.find((r) => r.id === 'fixture:SPRITE_HERO')!;
    const data = json({ sprites: [{ ...hero, atlas: `${MOD_ID}:hero.png` }] });
    const withHero = (bytes: Uint8Array, more: Record<string, Uint8Array> = {}) => checkMod(files({ 'data.json': data, 'patches.json': null, 'hero.png': bytes, ...more }), target);
    expect(refusal(() => withHero(strToU8('nope')))).toBe('hero.png: the picture is not a PNG or JPEG file.');
    expect(refusal(() => withHero(declaring(60_000, 60_000)))).toBe('hero.png: the picture is 60000×60000 pixels, and 4096×4096 is the most.');
    expect(refusal(() => withHero(declaring(0, 4)))).toBe('hero.png: the picture is not a PNG or JPEG file.');
    // One no record names is never drawn, so it is not looked at.
    expect(withHero(png, { 'notes/screenshot.png': declaring(9000, 9000) }).pictures.map((p) => p.path)).toEqual(['hero.png']);

    // Each is decoded once, one at a time; the first that fails refuses the mod.
    const { pictures } = withHero(declaring(4096, 4096));
    const decoded: string[] = [];
    await decodePictures(pictures, async (blob) => (decoded.push(`${blob.type} ${blob.size}`), { close: () => decoded.push('closed') }));
    expect(decoded).toEqual([`image/png ${png.byteLength}`, 'closed']);
    await expect(decodePictures(pictures, async () => Promise.reject(new DOMException('The source image could not be decoded.')))).rejects.toThrow('hero.png: the picture is damaged and cannot be read.');
  });

  it("checks a model's pictures wherever they are: a file, inside the .gltf, or inside its buffer", () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255));
    const { gltf, bin } = characterGltf();
    const good = JSON.parse(gltf) as { buffers: { uri: string; byteLength: number }[]; bufferViews: unknown[] };
    const buffer = new Uint8Array(bin.byteLength + png.byteLength);
    buffer.set(bin);
    buffer.set(png, bin.byteLength);
    const images = (list: unknown[]) =>
      checkMod(
        files({
          'models/character.gltf': json({ ...good, buffers: [{ uri: 'character.bin', byteLength: buffer.byteLength }], bufferViews: [...good.bufferViews, { buffer: 0, byteOffset: bin.byteLength, byteLength: png.byteLength }], images: list }),
          'models/character.bin': buffer,
          'coat.png': png,
        }),
        target,
      ).pictures;
    const inside = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
    const found = images([{ uri: '../coat.png' }, { uri: '../coat.png' }, { uri: inside }, { bufferView: good.bufferViews.length, mimeType: 'image/png' }]);
    expect(found.map((p) => p.path)).toEqual(['coat.png', 'models/character.gltf', 'models/character.gltf']);
    for (const p of found) expect(new Uint8Array(p.bytes)).toEqual(png);
    expect(refusal(() => images([{ uri: 'data:image/png;base64,bm9wZQ==' }]))).toBe('models/character.gltf: the picture is not a PNG or JPEG file.');
    expect(refusal(() => images([{ bufferView: 0 }]))).toBe('models/character.gltf: the picture is not a PNG or JPEG file.');
  });

  it('installs the mods that come with OpenSinnoh and stay on this base unchanged', () => {
    const dir = join(PACKS_DIR, 'demo-mod');
    const all = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    const demo = new Map(all.map((f) => [`demo-mod/${relative(dir, f)}`, new Uint8Array(readFileSync(f))]));
    expect(checkMod(zipFiles(zipSync(Object.fromEntries(demo))), { ...target, bundled: [] }).pack.manifest.id).toBe('demo-mod');
  });

  it('refuses a bad manifest, a mod for another game, a wrong engine range, and a bundled mod id', () => {
    expect(refusal(() => checkMod(files({}, modManifest({ version: 'one' })), target))).toBe(S.mods.badManifest('version must be x.y.z'));
    expect(refusal(() => checkMod(files({ 'pack.json': strToU8('{') }), target))).toMatch(/^Its pack\.json is not right: /);
    expect(refusal(() => checkMod(files({ 'data.json': strToU8('[') }), target))).toMatch(/^One of its files cannot be read: data\.json: /);
    expect(refusal(() => checkMod(files({}, modManifest({ base: undefined })), target))).toBe(S.mods.notAMod('Lantern folk'));
    expect(refusal(() => checkMod(files({}, modManifest({ base: 'platinum' })), target))).toBe(S.mods.otherBase('Lantern folk', 'platinum', 'fixture'));
    expect(refusal(() => checkMod(files({}, modManifest({ engine: '^0.1.0' })), target))).toBe(S.mods.engine('Lantern folk', '^0.1.0', ENGINE_VERSION));
    expect(refusal(() => checkMod(files({}, modManifest({ engine: 'soon' })), target))).toBe(S.mods.badManifest('engine "soon" is not a version range'));
    expect(refusal(() => checkMod(files({}, modManifest({ dependencies: { fixture: '' } })), target))).toBe(S.mods.badManifest('its dependencies: invalid version range ""'));
    expect(refusal(() => checkMod(files({}, modManifest({ id: 'demo-mod' })), target))).toBe(S.mods.bundled('Lantern folk'));
    expect(refusal(() => checkMod(files({}, modManifest({ dependencies: { fixture: '^0.1.0', other: '*' } })), target))).toBe(S.mods.needsPack('Lantern folk', 'other'));
  });

  it('a mod that needs an add-on the player can still add installs without it, and is checked against it when present', () => {
    expect(IMPORTABLE_ADDONS).toEqual([HGSS_PACK]);
    // The mod's own follower draws the asset pack's sprite.
    const data = JSON.parse(new TextDecoder().decode(modFiles()['data.json']!)) as Record<string, unknown[]>;
    data.followers = [{ id: `${MOD_ID}:FOLLOWER_MOSSLET`, species: 'fixture:SPECIES_MOSSLET', form: 0, sprite: 'hgss:SPRITE_FOLLOWER_MOSSLET', size: 'small', animation: 'loop' }];
    const needing = files({ 'data.json': json(data) }, modManifest({ dependencies: { fixture: '^0.1.0', hgss: '^1.0.0' } }));
    const helper = fixture.registries.sprites!.find((r) => r.id === 'fixture:SPRITE_HELPER')!;
    const hgss = (version: string, sprites: RegistryRecord[]): PackData => ({
      manifest: { id: 'hgss', name: 'HeartGold/SoulSilver assets', version, engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], cosmetic: true, addon: true },
      registries: { sprites },
      scripts: { labels: {} },
      patches: [],
      remove: [],
      provenance: 'original',
    });
    // Missing: it installs (its manifest kept as it is), the reference into the add-on left for later.
    expect(checkMod(needing, target).pack.manifest.dependencies).toEqual({ fixture: '^0.1.0', hgss: '^1.0.0' });
    // At another version: it installs too.
    expect(() => checkMod(needing, { ...target, packs: [fixture, hgss('2.0.0', [])] })).not.toThrow();
    // Present: what the mod names of it must be there.
    const art = hgss('1.0.0', [{ ...helper, id: 'hgss:SPRITE_FOLLOWER_MOSSLET' } as RegistryRecord]);
    const { pack } = checkMod(needing, { ...target, packs: [fixture, art] });
    expect(addonRefErrors(loadGamePacks([fixture, art, pack]), pack.manifest)).toEqual([]);
    const bare = hgss('1.0.0', []);
    expect(refusal(() => checkMod(needing, { ...target, packs: [fixture, bare] }))).toBe(S.mods.brokenRefs('Lantern folk', `followers ${MOD_ID}:FOLLOWER_MOSSLET sprite: unknown sprites hgss:SPRITE_FOLLOWER_MOSSLET`));
    // Turned on once the add-on was added without that sprite: the same reason (data-actions.ts `addonProblem`).
    expect(addonRefErrors(loadGamePacks([fixture, bare, pack]), pack.manifest)).toEqual([`followers ${MOD_ID}:FOLLOWER_MOSSLET sprite: unknown sprites hgss:SPRITE_FOLLOWER_MOSSLET`]);
    // An add-on this game cannot add is refused as before, and no mod may take the asset pack's id.
    expect(refusal(() => checkMod(files({}, modManifest({ dependencies: { fixture: '^0.1.0', art: '*' } })), target))).toBe(S.mods.needsPack('Lantern folk', 'art'));
    expect(refusal(() => checkMod(files({}, modManifest({ id: 'hgss' })), target))).toBe(S.mods.badManifest('its id hgss is the id of a pack this game runs'));
  });

  it('refuses malformed pack files with the reason, never a raw error', () => {
    const bad = (file: string, value: unknown) => refusal(() => checkMod(files({ [file]: json(value) }), target));
    expect(bad('data.json', [])).toBe(S.mods.badFile('data.json: must be an object of registry names to record lists'));
    expect(bad('data.json', { flags: [null] })).toBe(S.mods.badFile('data.json: flags[0] must be a record with a string id'));
    expect(bad('data.json', { flags: [{ id: 7 }] })).toBe(S.mods.badFile('data.json: flags[0] must be a record with a string id'));
    expect(bad('patches.json', {})).toBe(S.mods.badFile('patches.json: must be an array'));
    expect(bad('patches.json', [{ registry: 'models', id: 'fixture:MODEL_TABLE' }])).toBe(S.mods.badFile('patches.json: [0] must be a patch {registry: string, id: string, operations: array}'));
    expect(bad('remove.json', [null])).toBe(S.mods.badFile('remove.json: [0] must be a removal {registry: string, id: string}'));
    expect(bad('patches.json', [{ registry: 'models', id: 'fixture:MODEL_TABLE', operations: [null] }])).toBe(
      S.mods.badData('Lantern folk', 'patch of models fixture:MODEL_TABLE: patch op #0 must be an object with a string op and path (and from for move and copy)'),
    );
    expect(bad('patches.json', [{ registry: 'models', id: 'fixture:MODEL_TABLE', operations: [{ op: 'test', path: '/gltf', value: 'x' }] }])).toBe(
      S.mods.badData('Lantern folk', 'patch of models fixture:MODEL_TABLE: patch op #0 (test /gltf): test failed at "/gltf"'),
    );
  });

  it("refuses records outside the mod's namespace, data the game rejects, and files its records or models name but it lacks", () => {
    const data = (models: unknown[]) => json({ models });
    expect(refusal(() => checkMod(files({ 'data.json': data([{ id: 'fixture:MODEL_NEW', gltf: 'lantern-folk:models/character.gltf' }]) }), target))).toBe(
      S.mods.namespace('Lantern folk', "new models record fixture:MODEL_NEW is outside the mod's namespace (lantern-folk:…)"),
    );
    expect(refusal(() => checkMod(files({ 'data.json': data([{ id: 'lantern-folk:MODEL_X', gltf: 7 }]) }), target))).toMatch(/^Lantern folk's data does not fit this game: models lantern-folk:MODEL_X: gltf: /);
    expect(refusal(() => checkMod(files({ 'data.json': data([{ id: 'lantern-folk:MODEL_X', gltf: 'lantern-folk:models/gone.gltf' }]) }), target))).toBe(S.mods.missingFile('Lantern folk', 'models/gone.gltf'));
    expect(refusal(() => checkMod(files({ 'models/character.bin': null }), target))).toBe('models/character.gltf: it names models/character.bin, which is not in the mod.');
  });

  it('refuses what would leave the game naming something it lacks: dangling refs, removed base records, a bad form, unused game files', () => {
    const withData = (edit: Record<string, unknown[]>) => {
      const data = JSON.parse(new TextDecoder().decode(modFiles()['data.json']!)) as Record<string, unknown[]>;
      return files({ 'data.json': json({ ...data, ...edit }) });
    };
    const encounter = (e: Record<string, unknown>) => withData({ staticEncounters: [{ id: 'lantern-folk:ENC', species: 'fixture:SPECIES_MOSSLET', level: 5, ...e }] });
    expect(checkMod(encounter({}), target).pack.manifest.id).toBe(MOD_ID);
    expect(refusal(() => checkMod(encounter({ species: 'lantern-folk:SPECIES_NOPE' }), target))).toBe(
      S.mods.brokenRefs('Lantern folk', 'staticEncounters lantern-folk:ENC species: unknown species lantern-folk:SPECIES_NOPE'),
    );
    expect(refusal(() => checkMod(encounter({ form: 3 }), target))).toBe(S.mods.brokenRefs('Lantern folk', 'staticEncounters lantern-folk:ENC form: fixture:SPECIES_MOSSLET has no form 3'));
    // A mod removes only its own records: a base species or the new game record stays.
    for (const [registry, id] of [['species', 'fixture:SPECIES_MOSSLET'], ['newGame', [...fixture.registries.newGame!][0]!.id]]) {
      expect(refusal(() => checkMod(files({ 'remove.json': json([{ registry, id }]) }), target))).toBe(
        S.mods.badData('Lantern folk', `cannot remove ${registry} record ${id}: a mod removes only its own records (patch the others instead)`),
      );
    }
    // A file of the game is named only as the game's own records name it.
    const model = (gltf: string) => withData({ models: [{ id: 'lantern-folk:MODEL_CHARACTER', gltf: 'lantern-folk:models/character.gltf' }, { id: 'lantern-folk:MODEL_B', gltf }] });
    expect(checkMod(model('fixture:models/room.gltf'), target).pack.manifest.id).toBe(MOD_ID);
    expect(refusal(() => checkMod(model('fixture:models/nope.gltf'), target))).toBe(S.mods.gameFile('Lantern folk', 'fixture:models/nope.gltf'));
    expect(refusal(() => checkMod(model('other-mod:models/x.gltf'), target))).toBe(S.mods.gameFile('Lantern folk', 'other-mod:models/x.gltf'));
  });

  it("refuses an object with another object's localId in a zone, naming both packs; two mods doing so do not load together", () => {
    const object = (localId: number) => ({ localId, sprite: 'fixture:SPRITE_HELPER', movementType: 15, trainerType: 0, facing: 'down', data: [0, 0, 0], range: { x: 0, z: 0 }, x: 21, z: 24, y: 0 });
    const patch = (localId: number) => json([{ registry: 'zones', id: 'fixture:TOWN', operations: [{ op: 'add', path: '/events/objects/-', value: object(localId) }] }]);
    expect(refusal(() => checkMod(files({ 'patches.json': patch(0) }), target))).toBe(
      S.mods.badData('Lantern folk', 'zones fixture:TOWN: two objects have localId 0 (from fixture and lantern-folk): each object of a zone needs a localId of its own'),
    );
    const mod = checkMod(files({ 'patches.json': patch(100) }), target).pack;
    expect(() => loadGamePacks([fixture, readPack('demo-mod'), mod])).toThrow(
      'zones fixture:TOWN: two objects have localId 100 (from demo-mod and lantern-folk): each object of a zone needs a localId of its own',
    );
  });
});

describe('installed mods (lantern-nds-mods)', () => {
  it('are listed, loadable and serve their files; a new version replaces the old one; removing one deletes its files', async () => {
    const db = await connect(openModsDb);
    const installed = await installedMods(async () => [fixture], [], db);
    const mod = checkMod(zipFiles(modZip()), target);
    expect(await installed.installs.put(mod)).toBeNull();
    // Listed for the fixture base and loadable with it.
    const source = modSource(fixture, [], async () => [], [], installed.list);
    expect(await source.mods()).toEqual([{ id: MOD_ID, name: 'Lantern folk', version: '1.2.0', author: 'The OpenSinnoh tests', description: modManifest().description, source: 'installed', needs: [] }]);
    const packs = await source.load([MOD_ID]);
    expect(packs.map((p) => p.manifest.id)).toEqual(['fixture', MOD_ID]);
    expect(() => loadGamePacks(packs)).not.toThrow();
    // Its files, by AssetRef; another pack's are not its to serve.
    expect(new Uint8Array(await (await installed.file(MOD_ID, 'models/character.bin'))!.arrayBuffer())).toEqual(characterGltf().bin);
    expect(await installed.file('fixture', 'models/room.gltf')).toBeUndefined();
    await expect(installed.file(MOD_ID, 'models/nope.png')).rejects.toThrow('installed mod lantern-folk has no file models/nope.png');
    // As bytes: Safari's private windows store no Blobs. One of an earlier version, a Blob, is served too.
    const stored = await db.use((d) => done(d.transaction('files').objectStore('files').get(`${MOD_ID}/models/character.bin`)));
    expect(stored).toEqual(characterGltf().bin);
    await db.use((d) => done(d.transaction('files', 'readwrite').objectStore('files').put(new Blob(['old']), `${MOD_ID}/models/character.bin`)));
    expect(await (await installed.file(MOD_ID, 'models/character.bin'))!.text()).toBe('old');
    // Kept across a reload of the list (a new source on the same database).
    expect((await (await installedMods(async () => [fixture], [], db)).list()).map((p) => p.manifest.version)).toEqual(['1.2.0']);
    // A new version replaces it, and its old files go.
    const next = checkMod(files({ 'models/character.bin': null, 'models/other.bin': characterGltf().bin, 'models/character.gltf': strToU8(characterGltf('other.bin').gltf) }, modManifest({ version: '1.3.0' })), target);
    expect(await installed.installs.put(next)).toBe('1.2.0');
    await expect(installed.file(MOD_ID, 'models/character.bin')).rejects.toThrow(/no file/);
    expect(await installed.file(MOD_ID, 'models/other.bin')).toBeDefined();
    await installed.installs.remove(MOD_ID);
    expect(await installed.list()).toEqual([]);
    expect(await installed.file(MOD_ID, 'models/other.bin')).toBeUndefined();
    expect((await (await installedMods(async () => [fixture], [], db)).list())).toEqual([]);
    db.close();
  });

  it("serves a bundled mod's files from the build by AssetRef", async () => {
    const assets = assetsFromUrls({ '/packs/my-mod/sprites/a.png': 'data:text/plain,png-bytes' }, [{ ...fixture, manifest: { ...fixture.manifest, id: 'my-mod' } }]);
    expect([...assets.keys()]).toEqual(['my-mod:sprites/a.png']);
    expect(await (await bundledAsset('my-mod:sprites/a.png', assets))!.text()).toBe('png-bytes');
    expect(await bundledAsset('my-mod:sprites/b.png', assets)).toBeUndefined();
    expect(() => assetsFromUrls({ '/packs/elsewhere/a.png': 'x' }, [fixture])).toThrow(/outside a bundled mod's folder/);
  });

  it("asks once more for a bundled mod's file when the connection drops, and not when the server refuses", async () => {
    const assets = new Map([['my-mod:a.png', '/a.png']] as const);
    let answers: (Response | Error)[] = [new TypeError('Failed to fetch'), new Response('png-bytes')];
    const fetched = vi.fn(async () => {
      const a = answers.shift()!;
      if (a instanceof Error) throw a;
      return a;
    });
    vi.stubGlobal('fetch', fetched);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await (await bundledAsset('my-mod:a.png', assets))!.text()).toBe('png-bytes');
      expect(fetched).toHaveBeenCalledTimes(2);
      answers = [new Response('gone', { status: 404 })];
      await expect(bundledAsset('my-mod:a.png', assets)).rejects.toThrow('GET /a.png: 404');
      expect(fetched).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
