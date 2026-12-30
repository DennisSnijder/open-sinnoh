import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id, PackData } from '@opensinnoh/core';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { checkSave, CountingStubLog, createGame, IndexedDbSaveStore, loadGamePacks, saveFromJson, SaveStorageFullError } from '@opensinnoh/game';
import { createFakeScriptRunner, createFakeWorld } from '../../game/test/fakes.ts';
import { readPack } from '../../game/test/packs.ts';
import type { Session } from './boot.ts';
import { alsoChanged } from './mod-words.ts';
import { openModsDb } from './mods-db.ts';
import { installedMods, modSource } from './pack-source.ts';
import type { Question } from './question.ts';
import { COPY_SLOTS, createSaveCopy } from './save-copy.ts';
import { readSave } from './saved-game.ts';
import { connect } from './store.ts';

const COPY_SLOT = COPY_SLOTS[0]!;

const FIXTURE = readPack('fixture');
const json = (v: unknown) => strToU8(JSON.stringify(v));
interface Parts { version?: string; flags?: string[]; loadAfter?: string[]; patches?: unknown[]; extra?: Record<string, Uint8Array> }
/** A mod's .zip: some saved flags, and patches. */
const zip = (id: string, name: string, { version = '1.0.0', flags = ['FLAG_LIT'], loadAfter = [], patches = [], extra = {} }: Parts = {}) =>
  zipSync({
    'pack.json': json({ id, name, version, engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture', ...loadAfter] }),
    'data.json': json({ flags: flags.map((f) => ({ id: `${id}:${f}`, initial: false, scope: 'saved' })) }),
    ...(patches.length ? { 'patches.json': json(patches) } : {}),
    ...extra,
  });
const text = FIXTURE.registries.texts![0]!.id;
const rename = (id: string, to: string) => ({ registry: 'texts', id, operations: [{ op: 'replace', path: '/text', value: to }] });

/** The file the next dialog answers with. */
let file: Uint8Array;
beforeEach(() => {
  const dialog = () => {
    const on: Record<string, () => void> = {};
    return { addEventListener: (type: string, f: () => void) => (on[type] = f), remove() {}, click: () => on.change!(), files: [new File([file as Uint8Array<ArrayBuffer>], 'mod.zip')] };
  };
  vi.stubGlobal('document', { createElement: dialog, body: { append() {} } });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  // Node decodes no pictures: the installer's own decoding has its tests in mod-install.test.ts.
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close() {} }));
});
afterEach(() => vi.unstubAllGlobals());

let dbs = 0;
/** OPTIONS › DATA over a fake session: the packs and the save are checked as the game does it, nothing is drawn. */
async function setup(o: { atTitle?: boolean; bundled?: PackData[]; addons?: PackData[] } = {}) {
  const { createDataActions } = await import('./data-actions.ts');
  const db = await connect(openModsDb);
  for (const m of await (await installedMods(async () => [], [], db)).list()) await (await installedMods(async () => [], [], db)).installs.remove(m.manifest.id);
  const installed = await installedMods(async () => [FIXTURE], [], db);
  let mods: readonly string[] = [];
  const source = { label: 'test', scope: null, initialMods: [], remember: (list: readonly string[]) => ((mods = list), null), ...modSource(FIXTURE, o.bundled ?? [], async () => [], o.addons ?? [], installed.list), installs: installed.installs, assets: { get: async () => new Blob() } };
  const store = new IndexedDbSaveStore(`data-actions-${dbs++}`);
  const says: string[] = [];
  const t = { atTitle: o.atTitle ?? false, broken: null as string | null, place: null as string | null, disposed: 0, opened: 0, answers: [] as boolean[], says };
  const play = (packs: PackData[]) => createGame({ packs, createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-12-25T10:00:00.000Z' });
  const open = async (next: readonly string[]): Promise<Session> => {
    const packs = await source.load(next);
    const game = play(packs);
    // What only opening the game finds: a picture that does not decode.
    if (t.broken && packs.some((p) => `${p.manifest.id}@${p.manifest.version}` === t.broken)) throw new Error('The source image could not be decoded.');
    return { game, load: async (save: string) => void game.load(saveFromJson(save)), dispose: () => t.disposed++ } as unknown as Session;
  };
  let session = await open([]);
  const copy = createSaveCopy({ store, slots: COPY_SLOTS, saveSlot: 'main', suspendSlot: 'suspend' });
  const { actions, refresh, cheatSave } = createDataActions({
    source, saves: store, saveSlot: 'main', copy, open, atTitle: () => t.atTitle, session: () => session, mods: () => mods,
    imported: (o.addons ? { addon: 'HeartGold', keptRom: null } : null) as never, demo: null as never,
    stored: async () => [await store.get('main'), t.atTitle ? await store.get('suspend') : undefined].filter((x) => x !== undefined),
    modNames: () => new Map([['a', 'Guest one'], ['b', 'Guest two']]),
    openAgain: () => void t.opened++,
    notice: () => {},
    loadedSave: async () => {},
    place: () => t.place,
    swapIn: async (fresh, next) => void ((session = fresh), (mods = next)),
  });
  await refresh();
  const ask = async (q: Question) => (says.push([q.title, q.text, q.loss].filter(Boolean).join(' ')), t.answers.shift() ?? true);
  const install = async (bytes: Uint8Array) => ((file = bytes), actions.mods.install('zip', ask));
  /** The running game saved, with these flags set. */
  const save = async (...flags: string[]) => {
    for (const f of flags) session.game.state.flags[f as Id] = true;
    await copy.replace(session.game.save());
  };
  const versions = async () => (await source.mods()).map((m) => `${m.id}@${m.version}`);
  return { t, store, install, save, versions, ask, says, mods: actions.mods, on: () => mods, session: () => session, source, actions, refresh, cheatSave };
}

describe('the save from before cheats', () => {
  it('is kept with a row under Data, also when the game is saved over with cheats on', async () => {
    const s = await setup();
    expect([await s.cheatSave.lastSave(), await s.cheatSave.keepSave(), s.actions.earlier]).toEqual([false, false, []]);
    await s.save();
    const before = (await s.store.get('main'))!;
    expect([await s.cheatSave.lastSave(), await s.cheatSave.keepSave()]).toEqual([true, true]);
    expect(s.actions.earlier).toHaveLength(1);
    s.session().game.state.cheats = { on: true, since: '2026-12-25', walls: true };
    await s.save();
    expect((JSON.parse((await s.store.get('main'))!) as SaveEnvelope).state.cheats?.walls).toBe(true);
    expect(await s.store.get(COPY_SLOT)).toBe(before);
    await s.actions.earlier[0]!.restore();
    expect(await s.store.get('main')).toBe(before);
  });
  it("is not another adventure's", async () => {
    const s = await setup();
    await s.save();
    s.session().game.state.trainerId ^= 1;
    expect([await s.cheatSave.lastSave(), await s.cheatSave.keepSave(), s.actions.earlier]).toEqual([false, false, []]);
  });
});

describe('a new version of a mod that is on', () => {
  it('goes in its place, and the save goes on with what the mod kept in it', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    expect(await s.install(zip('quest', 'Old quest', { version: '1.1.0', flags: ['FLAG_LIT', 'FLAG_NEW'] }))).toBe('Updated Old quest from 1.0.0 to 1.1.0. Back at your last save.');
    expect(s.says).toEqual(['Update Old quest from 1.0.0 to 1.1.0? The game restarts from your last save, with the new version. Progress since your last save is lost.']);
    expect([await s.versions(), s.on(), s.session().game.state.flags['quest:FLAG_LIT' as Id]]).toEqual([['quest@1.1.0'], ['quest'], true]);
    // No: nothing changes.
    s.t.answers.push(false);
    expect(await s.install(zip('quest', 'Old quest', { version: '1.2.0' }))).toBe('Nothing was changed. Your save is as it was.');
    expect(await s.versions()).toEqual(['quest@1.1.0']);
  });

  it('that lacks something the save has: the question counts it, and the save as it was is kept first', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    await s.install(zip('quest', 'Old quest', { version: '1.1.0', flags: ['FLAG_OTHER'] }));
    expect(s.says).toHaveLength(1);
    expect(s.says[0]).toContain('Your save holds 1 thing that has no place in this game now');
    expect((JSON.parse((await s.store.get(COPY_SLOT))!) as SaveEnvelope).state.flags['quest:FLAG_LIT' as Id]).toBe(true);
    // The save itself changes with the next SAVE only.
    expect((JSON.parse((await s.store.get('main'))!) as SaveEnvelope).state.flags['quest:FLAG_LIT' as Id]).toBe(true);
    expect(s.session().game.state.flags['quest:FLAG_LIT' as Id]).toBeUndefined();
  });

  it('that the save cannot take is refused before anything is changed', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    await expect(s.install(zip('quest', 'Old quest', { version: '2.0.0' }))).rejects.toThrow('Old quest stays at 1.0.0. Your save was made with version 1.0.0 and cannot go on with 2.0.0.');
    expect([await s.versions(), s.says]).toEqual([['quest@1.0.0'], []]);
  });

  it('whose start fails puts the old version back, files and all, in a game and at the title', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    const before = s.session();
    s.t.broken = 'quest@1.1.0';
    for (const atTitle of [false, true]) {
      s.t.atTitle = atTitle;
      await expect(s.install(zip('quest', 'Old quest', { version: '1.1.0' }))).rejects.toThrow('Old quest stays at 1.0.0. The source image could not be decoded.');
      expect([await s.versions(), s.on(), s.session() === before, s.t.opened]).toEqual([['quest@1.0.0'], ['quest'], true, 0]);
    }
    const save = saveFromJson((await s.store.get('main'))!);
    const { registries, loaded, labels } = loadGamePacks(await s.source.load(['quest']));
    expect(checkSave(save, registries, loaded.order, labels).change.dropped).toBe(0);
  });

  it('at the title goes in and opens the page again, the save untouched', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    const save = await s.store.get('main');
    s.t.atTitle = true;
    await s.install(zip('quest', 'Old quest', { version: '1.1.0', flags: [] }));
    expect([await s.versions(), s.t.opened, s.says, (await s.store.get('main')) === save]).toEqual([['quest@1.1.0'], 1, [], true]);
  });
});

describe('a mod that is off and in the save', () => {
  it('says so before it is removed and before another major takes its place', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    s.t.atTitle = true;
    await s.mods.set('quest', false, s.ask);
    expect([s.on(), await s.mods.savedWith('quest'), await s.mods.savedWith('other')]).toEqual([[], 'save', null]);
    await s.refresh();
    s.t.answers.push(false);
    expect(await s.install(zip('quest', 'Old quest', { version: '2.0.0' }))).toBe('Nothing was changed. Your save is as it was.');
    expect(s.says).toEqual(['Replace Old quest 1.0.0? Your save was made with this version, and 2.0.0 takes its place. The save cannot go on with 2.0.0.']);
    expect(await s.versions()).toEqual(['quest@1.0.0']);
    // The same major is what the save can take: no question.
    await s.install(zip('quest', 'Old quest', { version: '1.0.1' }));
    expect([s.says.length, await s.versions()]).toEqual([1, ['quest@1.0.1']]);
    // Turned off in a game and saved, only the copy has it.
    s.t.atTitle = false;
    await s.refresh();
    await s.mods.set('quest', true, s.ask);
    await s.mods.set('quest', false, s.ask);
    await s.save();
    await s.refresh();
    expect(await s.mods.savedWith('quest')).toBe('earlier');
  });

  it('has what it kept back when it is turned on again', async () => {
    const s = await setup();
    await s.install(zip('quest', 'Old quest'));
    await s.mods.set('quest', true, s.ask);
    await s.save('quest:FLAG_LIT');
    expect(await s.mods.set('quest', false, s.ask)).toBe('Old quest is off. Back at your last save.');
    await s.save();
    expect(s.session().game.state.flags['quest:FLAG_LIT' as Id]).toBeUndefined();
    expect(await s.mods.set('quest', true, s.ask)).toBe('Old quest is on. Back at your last save, with what you did in the mod before.');
    expect([s.session().game.state.flags['quest:FLAG_LIT' as Id], s.says]).toEqual([true, []]);
  });
});

describe('the order of mods', () => {
  it('says what two mods both change and who wins, and moving one changes that', async () => {
    const s = await setup();
    await s.install(zip('blue', 'Blue words', { patches: [rename(text, 'Blue')] }));
    await s.install(zip('red', 'Red words', { patches: [rename(text, 'Red')] }));
    await s.mods.set('blue', true, s.ask);
    expect(await s.mods.set('red', true, s.ask)).toContain('It changes some of the same things as Blue words: 1 text. Where they differ, Red words wins.');
    const rows = () => s.mods.list().map((m) => [m.id, m.order]);
    expect(rows()).toEqual([
      ['blue', { at: 1, of: 2, up: false, down: true }],
      ['red', { at: 2, of: 2, up: true, down: false }],
    ]);
    const said = () => s.session().game.registries.texts.get(text)!.text;
    expect(said()).toBe('Red');
    expect(await s.mods.move('blue', false, s.ask)).toMatch(/^Blue words now loads 2 of 2\. .* Where they differ, Blue words wins\.$/);
    expect([s.on(), said(), s.mods.list().map((m) => m.id)]).toEqual([['red', 'blue'], 'Blue', ['red', 'blue']]);
    // At the title: the list alone, and the page opens again.
    s.t.atTitle = true;
    await s.mods.move('blue', true, s.ask);
    expect([s.on(), s.t.opened, said()]).toEqual([['blue', 'red'], 1, 'Blue']);
  });

  it('a mod that asks to load after another stays there', async () => {
    const s = await setup();
    await s.install(zip('late', 'Late', { loadAfter: ['early'] }));
    await s.install(zip('early', 'Early'));
    await s.mods.set('late', true, s.ask);
    await s.mods.set('early', true, s.ask);
    expect(s.mods.list().map((m) => [m.id, m.order!.up, m.order!.down])).toEqual([['early', false, false], ['late', false, false]]);
  });

  it('ours load first and stand in no order: an installed mod wins where they differ, whichever was turned on last', async () => {
    const guest = { registry: 'zones', id: FIXTURE.registries.zones![0]!.id, operations: [{ op: 'add', path: '/events/warps/-', value: { x: 0, z: 0 } }] } as PackData['patches'][number];
    const ours = (id: string, patches: PackData['patches']): PackData => ({ ...FIXTURE, manifest: { ...FIXTURE.manifest, id, name: id, version: '1.0.0', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] }, registries: {}, remove: [], scripts: { ...FIXTURE.scripts, labels: {} }, patches });
    expect(alsoChanged(ours('isle', [guest]), [ours('isle', [guest]), ours('valley', [guest])])).toEqual([]);
    const s = await setup({ bundled: [ours('isle', [rename(text, 'Ours') as PackData['patches'][number]]), ours('valley', [])] });
    await s.install(zip('red', 'Red words', { patches: [rename(text, 'Red')] }));
    for (const id of ['red', 'isle', 'valley']) await s.mods.set(id, true, s.ask);
    expect(s.on()).toEqual(['red', 'isle', 'valley']);
    expect(s.session().game.registries.texts.get(text)!.text).toBe('Red');
    expect(s.mods.list().map((m) => [m.id, m.order, m.also])).toEqual([
      ['isle', undefined, ['It changes some of the same things as Red words: 1 text. Where they differ, Red words wins.']],
      ['valley', undefined, []],
      ['red', { at: 1, of: 1, up: false, down: false }, ['It changes some of the same things as isle: 1 text. Where they differ, Red words wins.']],
    ]);
    await s.install(zip('blue', 'Blue words'));
    await s.mods.set('blue', true, s.ask);
    expect(await s.mods.move('blue', true, s.ask)).toMatch(/^Blue words now loads 1 of 2\./);
    expect(s.on()).toEqual(['isle', 'valley', 'blue', 'red']);
  });

  it('two that cannot be on together are named', async () => {
    const zone = FIXTURE.registries.zones!.find((z) => (z as { events?: { objects?: unknown[] } }).events?.objects?.length)!;
    const object = (zone as unknown as { events: { objects: Record<string, unknown>[] } }).events.objects[0]!;
    const guest = [{ registry: 'zones', id: zone.id, operations: [{ op: 'add', path: '/events/objects/-', value: { ...object, localId: 150 } }] }];
    const s = await setup();
    await s.install(zip('a', 'Guest one', { patches: guest }));
    await s.install(zip('b', 'Guest two', { patches: guest }));
    await s.mods.set('a', true, s.ask);
    await expect(s.mods.set('b', true, s.ask)).rejects.toThrow('Guest two stays off. Guest one and Guest two cannot be on together: both add someone with the same number to one map');
    expect(s.on()).toEqual(['a']);
  });
});

describe('what removing HeartGold holds up', () => {
  const pack = (id: string, over: Partial<PackData['manifest']>, zone?: string): PackData => ({
    ...FIXTURE,
    manifest: { ...FIXTURE.manifest, id, name: id, version: '1.0.0', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'], ...over },
    registries: zone ? { zones: [{ ...FIXTURE.registries.zones![0]!, id: zone as Id }] } : {},
    remove: [], patches: [], scripts: { ...FIXTURE.scripts, labels: {} },
  });
  const heartgold = pack('hgss', { addon: true }, 'hgss:TOWN');
  const johto = pack('johto', { name: 'Johto', base: 'fixture', dependencies: { fixture: '^0.1.0', hgss: '^1.0.0' } });

  it('names the mods that are on and need it, and says where the save CONTINUE loads is', async () => {
    const s = await setup({ addons: [heartgold], bundled: [johto, pack('isle', { base: 'fixture' })] });
    const holds = () => s.actions.rom!.addonHolds();
    // Never saved.
    expect(await holds()).toEqual({ mods: [], save: null });
    await s.mods.set('isle', true, s.ask);
    await s.mods.set('johto', true, s.ask);
    await s.save();
    expect(await holds()).toEqual({ mods: ['Johto'], save: null });
    s.session().game.state.player.zone = 'hgss:TOWN' as Id;
    const there = JSON.stringify(s.session().game.save());
    // Not saved there yet: CONTINUE goes on from where the player is, unless Suspend is off.
    s.t.place = there;
    expect(await holds()).toEqual({ mods: ['Johto'], save: { place: 'Johto' } });
    s.t.place = null;
    expect(await holds()).toEqual({ mods: ['Johto'], save: null });
    s.t.atTitle = true;
    await s.store.change({ main: there });
    expect(await holds()).toEqual({ mods: ['Johto'], save: { place: 'Johto' } });
  });
});

describe('a save file and the player\'s own game', () => {
  const yes = async () => true;
  const first = async () => 0;
  /** The running game's save as a file, moved on or back to `tick`; `seed`: another adventure's. */
  const other = (s: Awaited<ReturnType<typeof setup>>, tick: number, seed = 1): string => {
    const env = JSON.parse(JSON.stringify(s.session().game.save())) as SaveEnvelope;
    Object.assign(env.state, { tick, seed });
    return JSON.stringify(env);
  };
  const ticks = async (s: Awaited<ReturnType<typeof setup>>) => Object.fromEntries(await Promise.all(['main', 'suspend', COPY_SLOT].map(async (slot) => [slot, readSave((await s.store.get(slot)) ?? '')?.ticks ?? null])));
  beforeEach(() => {
    vi.stubGlobal('location', { reload() {} });
    vi.stubGlobal('history', { state: null });
  });

  it('imported at the title: it is the save, and what CONTINUE would have gone on from is the earlier one', async () => {
    const s = await setup({ atTitle: true });
    await s.store.change({ main: other(s, 5000), suspend: other(s, 6000) });
    file = strToU8(other(s, 100, 2));
    await s.actions.importSave(yes, first, yes);
    expect(await ticks(s)).toEqual({ main: 100, suspend: null, [COPY_SLOT]: 6000 });
  });

  it('that does not fit changes nothing, the place never saved included', async () => {
    const s = await setup({ atTitle: true });
    await s.store.change({ main: other(s, 5000), suspend: other(s, 6000) });
    const change = s.store.change.bind(s.store);
    s.store.change = () => Promise.reject(new SaveStorageFullError(new Error('full')));
    file = strToU8(other(s, 100, 2));
    await expect(s.actions.importSave(yes, first, yes)).rejects.toThrow('this file was not imported');
    s.store.change = change;
    expect(await ticks(s)).toEqual({ main: 5000, suspend: 6000, [COPY_SLOT]: null });
  });

  it('imported in a game: the save slot waits for SAVE; a file that is no save touches nothing', async () => {
    const s = await setup();
    await s.store.change({ main: other(s, 5000), suspend: other(s, 6000) });
    for (const text of ['{"hello":"world"}', 'my notes']) {
      file = strToU8(text);
      // Checked before the question: nobody is asked to give up a game for a file that cannot take its place.
      const asked = vi.fn(yes);
      await expect(s.actions.importSave(asked, first, yes)).rejects.toThrow('This file is not a save');
      expect(asked).not.toHaveBeenCalled();
    }
    expect(await ticks(s)).toEqual({ main: 5000, suspend: 6000, [COPY_SLOT]: null });
    file = strToU8(other(s, 100));
    await s.actions.importSave(yes, first, yes);
    expect(s.session().game.state.tick).toBe(100);
    expect(await ticks(s)).toMatchObject({ main: 5000, [COPY_SLOT]: 6000 });
    // Options has its row at once.
    expect(s.actions.earlier).toMatchObject([{ save: { mods: '' } }]);
  });

  it('exported at the title is the place, when that is newer than the save', async () => {
    const s = await setup({ atTitle: true });
    await s.store.change({ main: other(s, 5000), suspend: other(s, 6000) });
    let out: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((out = b as Blob), 'blob:x'));
    vi.stubGlobal('document', { createElement: () => ({ click() {} }) });
    await s.actions.exportSave();
    expect(readSave(await out!.text())!.ticks).toBe(6000);
  });

  it('a mod turned on in a game never saved goes on where the player was', async () => {
    const s = await setup();
    await s.install(zip('a', 'Lantern folk'));
    s.t.place = other(s, 700);
    expect(await s.mods.set('a', true, s.ask)).toContain('Back where you were.');
    expect(s.session().game.state.tick).toBe(700);
  });
});
