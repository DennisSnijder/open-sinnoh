import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { loadGamePacks, ENGINE_VERSION } from '@opensinnoh/game';
import type { PackData, RegistryRecord } from '@opensinnoh/core';
import { readPack } from '../../game/test/packs.ts';
import { characterGltf, MOD_ID, modFiles, modManifest, modZip } from '../../../tests/fixtures/mod.ts';
import { assetsFromUrls } from './bundled-mods.ts';
import { HGSS_PACK } from '@opensinnoh/importer';
import { addonRefErrors, checkMod, IMPORTABLE_ADDONS, MAX_MOD_FILES, MAX_MOD_MB, ModRefused, zipFiles, type ModTarget } from './mod-install.ts';
import { openModsDb } from './mods-db.ts';
import { connect } from './store.ts';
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

  it('refuses a bad manifest, a mod for another game, a wrong engine range, and a bundled mod id', () => {
    expect(refusal(() => checkMod(files({}, modManifest({ version: 'one' })), target))).toBe(S.mods.badManifest('version must be x.y.z'));
    expect(refusal(() => checkMod(files({ 'pack.json': strToU8('{') }), target))).toMatch(/^Its pack\.json is not right: /);
    expect(refusal(() => checkMod(files({ 'data.json': strToU8('[') }), target))).toMatch(/^One of its files cannot be read: data\.json: /);
    expect(refusal(() => checkMod(files({}, modManifest({ base: undefined })), target))).toBe(S.mods.notAMod('Lantern folk'));
    expect(refusal(() => checkMod(files({}, modManifest({ base: 'platinum' })), target))).toBe(S.mods.otherBase('Lantern folk', 'platinum', 'fixture'));
    expect(refusal(() => checkMod(files({}, modManifest({ engine: '^0.1.0' })), target))).toBe(S.mods.engine('Lantern folk', '^0.1.0', '1.0.0'));
    expect(refusal(() => checkMod(files({}, modManifest({ engine: 'soon' })), target))).toBe(S.mods.badManifest('engine "soon" is not a version range'));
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
    expect(refusal(() => checkMod(files({ 'models/character.bin': null }), target))).toBe(S.mods.missingFile('Lantern folk', 'models/character.bin'));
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
});
