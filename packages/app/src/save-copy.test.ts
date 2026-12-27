import 'fake-indexeddb/auto';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { IndexedDbSaveStore, SaveStorageFullError, type PackChange } from '@opensinnoh/game';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agreeToLoss, COPY_SLOT, copyStays, createSaveCopy, lossQuestion, packNames } from './save-copy.ts';

const NAMES = new Map([['a', 'Lantern folk'], ['b', 'Old lantern'], ['johto', 'Johto']]);
/** A save of adventure `seed` at `tick`, made with these mods (`id@version`), saved at `tick` seconds. */
const save = (tick: number, mods: string[], seed = 1): SaveEnvelope =>
  ({ format: 'lantern-nds-save', version: 1, savedAt: new Date(tick * 1000).toISOString(), state: { tick, seed, trainerId: seed, packs: ['base@1.0.0', ...mods].map((p) => ({ id: p.split('@')[0]!, version: p.split('@')[1]! })) } }) as unknown as SaveEnvelope;
const text = (s: SaveEnvelope) => JSON.stringify(s);
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());
let dbs = 0;
function setup() {
  const store = new IndexedDbSaveStore(`save-copy-${dbs++}`);
  const copy = createSaveCopy({ store, slot: COPY_SLOT, saveSlot: 'main', suspendSlot: 'suspend' });
  const tick = async (slot: string) => {
    const json = await store.get(slot);
    return json === undefined ? null : (JSON.parse(json) as SaveEnvelope).state.tick;
  };
  return { store, copy, tick };
}
const change = (losing: string[], o: Partial<PackChange> = {}): PackChange => ({ added: [], restored: [], removed: losing.map((id) => `${id}@1.0.0`), updated: [], dropped: losing.length, losing, ...o });

describe('the save from before the mods changed', () => {
  it('is kept when a save with other mods takes its place, and not for the saves after it', async () => {
    const { store, copy, tick } = setup();
    expect(await copy.replace(save(10, ['a@1.0.0', 'b@1.0.0']))).toBe(true);
    await copy.replace(save(20, ['b@1.0.0', 'a@1.0.0']));
    expect(await tick(COPY_SLOT)).toBeNull();
    await copy.replace(save(30, ['a@1.0.0']));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([30, 20]);
    await copy.replace(save(40, ['a@1.0.0']));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([40, 20]);
    expect((await copy.info())!.packs).toEqual(['base@1.0.0', 'b@1.0.0', 'a@1.0.0']);
    // The mod comes back: the copy still has what was in it, the save does not.
    await copy.replace(save(50, ['a@1.0.0', 'b@1.1.0']));
    expect(await tick(COPY_SLOT)).toBe(20);
    // The next change starts from a save that has it again.
    await copy.replace(save(60, ['a@1.0.0']));
    expect(await tick(COPY_SLOT)).toBe(50);
    // Another adventure over it is the player's own choice, and the one it replaced is the copy.
    await copy.replace(save(5, [], 2));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([5, 60]);
    expect(await store.get('suspend')).toBeUndefined();
  });

  it('a suspend point kept when CONTINUE asked is not replaced by the older save under it', () => {
    const point = text(save(90, ['a@1.0.0', 'b@1.0.0']));
    expect(copyStays(point, text(save(80, ['a@1.0.0', 'b@1.0.0'])), ['base@1.0.0', 'a@1.0.0'])).toBe(true);
    expect(copyStays(point, text(save(95, ['a@1.0.0', 'b@1.0.0'])), ['base@1.0.0', 'a@1.0.0'])).toBe(false);
    expect(copyStays(point, text(save(80, ['a@1.0.0', 'b@1.0.0'], 2)), ['base@1.0.0', 'a@1.0.0'])).toBe(false);
    expect(copyStays('{', point, [])).toBe(false);
  });

  it('a full disk: the game is saved, and the caller is told there is no copy', async () => {
    const { store, copy, tick } = setup();
    await copy.replace(save(10, ['a@1.0.0']));
    const change = store.change.bind(store);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    store.change = async (slots) => {
      if (COPY_SLOT in slots) throw new SaveStorageFullError(new Error('full'));
      return change(slots);
    };
    expect(await copy.replace(save(20, []))).toBe(false);
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([20, null]);
  });

  it('put back, the two change places and the suspend point of the other goes', async () => {
    const { store, copy, tick } = setup();
    await copy.replace(save(10, ['a@1.0.0']));
    await copy.replace(save(20, []));
    await store.put('suspend', save(25, []));
    await copy.restore();
    // The place was newer than the save: it is what comes back.
    expect([await tick('main'), await tick(COPY_SLOT), await tick('suspend')]).toEqual([10, 25, null]);
    await copy.restore();
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([25, 10]);
  });
});

describe('the earlier save, whatever took its place', () => {
  it('is the save an older one goes over', async () => {
    const { copy, tick } = setup();
    await copy.replace(save(90, []));
    await copy.replace(save(10, []));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([10, 90]);
    await copy.replace(save(20, []));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([20, 90]);
  });

  it('is where the player was when a save file is imported, and stays when the wrong file is followed by the right one', async () => {
    const { store, copy, tick } = setup();
    await copy.replace(save(90, []));
    await store.put('suspend', save(95, []));
    await copy.importing(text(save(10, [], 2)), true);
    expect([await tick('main'), await tick(COPY_SLOT), await tick('suspend')]).toEqual([10, 95, null]);
    await copy.importing(text(save(80, [])), true);
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([80, 95]);
    // Played since: it is the player's again.
    await copy.replace(save(85, []));
    await copy.importing(text(save(80, [])), true);
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([80, 85]);
  });

  it('a file imported in a game leaves the save slot to SAVE, and into an empty browser leaves no copy', async () => {
    const { copy, tick } = setup();
    await copy.importing(text(save(10, [])), false);
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([null, null]);
    await copy.replace(save(90, []));
    await copy.importing(text(save(15, [])), false);
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([90, 90]);
  });

  it('a new game does not cost a place that was never saved', async () => {
    const { store, copy, tick } = setup();
    await copy.settle(text(save(30, [])));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([30, null]);
    await copy.settle(text(save(40, [])));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([40, null]);
    // Beside another adventure's save.
    await copy.settle(text(save(7, [], 2)));
    expect([await tick('main'), await tick(COPY_SLOT)]).toEqual([40, 7]);
    expect(await store.get('suspend')).toBeUndefined();
  });

  it('is told at the title when it is further on than the save, and newer', async () => {
    const { store, copy } = setup();
    const named = (tick: number, seed = 1) => ({ ...save(tick, [], seed), state: { ...save(tick, [], seed).state, names: { player: 'Ari' } } }) as SaveEnvelope;
    expect(await copy.ahead(undefined)).toBeNull();
    await store.put('suspend', named(50));
    await copy.aside(text(named(50)));
    expect(await store.get('suspend')).toBeUndefined();
    expect(await copy.ahead(undefined)).toBe('Ari');
    expect(await copy.ahead(text(named(40)))).toBe('Ari');
    expect(await copy.ahead(text(named(60)))).toBeNull();
    expect(await copy.ahead(text(named(40, 2)))).toBeNull();
  });
});

describe('before a save loses what mods kept in it', () => {
  const run = async (o: { change: PackChange; answers?: boolean[]; room?: boolean; asked?: string; copy?: null }) => {
    const said: string[] = [];
    const keep = vi.fn(async () => o.room ?? true);
    const answers = [...(o.answers ?? [])];
    const yes = await agreeToLoss({ change: o.change, json: text(save(1, [])), packs: [], copy: o.copy === null ? null : { keep }, names: NAMES, ask: async (q) => (said.push(q.title), answers.shift()!), ...(o.asked ? { asked: o.asked } : {}) });
    return { yes, said, kept: keep.mock.calls.length };
  };

  it('nothing is lost: no question and no copy', async () => {
    expect(await run({ change: change([], { removed: ['a@1.0.0'] }) })).toEqual({ yes: true, said: [], kept: 0 });
  });
  it('YES keeps the copy first; NO keeps nothing and changes nothing', async () => {
    expect(await run({ change: change(['b']), answers: [true] })).toEqual({ yes: true, said: ['Go on without Old lantern?'], kept: 1 });
    expect(await run({ change: change(['b']), answers: [false] })).toEqual({ yes: false, said: ['Go on without Old lantern?'], kept: 0 });
  });
  it('without room for the copy it asks again', async () => {
    expect(await run({ change: change(['b']), answers: [true, false], room: false })).toEqual({ yes: false, said: ['Go on without Old lantern?', 'Go on without a copy?'], kept: 1 });
    expect((await run({ change: change(['b']), answers: [true, true], room: false })).yes).toBe(true);
  });
  it('the mod just turned off was asked about; another that loses something with it was not', async () => {
    expect(await run({ change: change(['b']), asked: 'b' })).toEqual({ yes: true, said: [], kept: 1 });
    expect((await run({ change: change(['a', 'b']), asked: 'b', answers: [false] })).yes).toBe(false);
  });
  it("a save file keeps itself: no copy, and the question does not promise one", async () => {
    expect(await run({ change: change(['b']), copy: null, answers: [true] })).toEqual({ yes: true, said: ['Go on without Old lantern?'], kept: 0 });
    expect(lossQuestion(change(['b']), NAMES, false).text).not.toContain('copy');
  });

  it('names HeartGold as the ROM to add again, a new version as one, and a mod nobody knows by its id', () => {
    const johto = lossQuestion(change(['hgss', 'johto'], { dropped: 12 }), NAMES, true);
    expect(johto.title).toBe('Go on without HeartGold and Johto?');
    expect(johto.text).toMatch(/^Your save holds 12 things you did there, .* add your HeartGold ROM again under Options › DATA\.$/);
    const updated = lossQuestion(change(['a'], { removed: [], updated: ['a@1.0.0→1.1.0'] }), NAMES, true);
    expect(updated.title).toBe('Go on with this version of Lantern folk?');
    expect(updated.text).toMatch(/^Your save holds 1 thing .* install the older version again\.$/);
    // What goes is its own sentence, and the answers say what they do.
    expect([johto.loss, updated.loss, updated.yes, updated.no]).toEqual(['If you go on, what you did there is left out of your save.', 'If you go on, what you did there is left out of your save.', 'Go on', 'Go back']);
    expect(updated.text).not.toContain('left out');
    expect(packNames(['a', 'b', 'gone'], NAMES)).toBe('Lantern folk, Old lantern and gone');
  });
});
