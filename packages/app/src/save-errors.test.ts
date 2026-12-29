import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { SaveEnvelope, SaveWrite, StubLog } from '@opensinnoh/contracts';
import { NewerSaveError, NotASaveError, PackMismatchError, SaveError, SaveStorageFullError } from '@opensinnoh/game';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { savedGameMessage, saveImportMessage } from './save-errors.ts';
import { setLanguage, strings } from './strings/index.ts';
import { createDevice } from './ui/options.ts';

describe('what the player reads when a save file cannot be used', () => {
  it('names each kind of problem', () => {
    // Which files work, and nothing of the parser's.
    expect(saveImportMessage(new NotASaveError('This file is not an OpenSinnoh save (it is not JSON: Unexpected token).'))).toBe(
      'This file is not a save: choose one exported from OpenSinnoh (.json) or a Pokémon Platinum cartridge save (.sav or .dsv).',
    );
    expect(saveImportMessage(new NewerSaveError('x'))).toMatch(/newer version/);
    setLanguage('de');
    expect(saveImportMessage(new NotASaveError('x'))).toMatch(/^Diese Datei ist kein Spielstand: .*\.json.*\.sav/);
    expect(saveImportMessage(new NewerSaveError('x'))).toMatch(/neueren Version/);
    setLanguage('en');
    expect(saveImportMessage(new SaveError('invalid save: state.party: expected array'))).toBe('This save file is damaged or incomplete (state.party: expected array). Your current save was not changed.');
  });

  it('a mismatch says which mod to turn on or off, or which version differs', () => {
    expect(saveImportMessage(new PackMismatchError('x', ['demo-mod@1.0.0'], []))).toMatch(/needs demo-mod 1\.0\.0, which is not on: turn it on under Options › Data, or install it there first\./);
    expect(saveImportMessage(new PackMismatchError('x', [], ['demo-mod@1.0.0']))).toMatch(/made without demo-mod 1\.0\.0: turn that mod off/);
    expect(saveImportMessage(new PackMismatchError('x', ['platinum@2.0.0'], ['platinum@3.0.0']))).toMatch(/another version of platinum \(the save has platinum 2\.0\.0\)/);
    // A mod the save still uses (where, in the player's words).
    expect(saveImportMessage(new PackMismatchError('x', ['demo-mod@0.1.0'], [], ['state.player.zone (demo-mod:HOLLOW)', 'state.party[0].met.zone (demo-mod:HOLLOW)', 'state.boxes[0].slots[3].met.zone (demo-mod:HOLLOW)']))).toBe(
      'This save was made with a different set of packs. It still uses demo-mod 0.1.0 (where you are, a Pokémon from it): turn it on, or leave its places and part with its Pokémon and items first.',
    );
  });

  it('names the mod as the save does, its Pokémon and where they are, and HeartGold as the ROM to add', () => {
    const uses = ['state.party[0].met.zone (quest:HILL)', 'state.boxes[1].slots[3].met.zone (quest:HILL)'];
    const pokemon = [{ name: 'Bolt', in: 'party' as const }, { name: null, in: { box: 2, name: 'BOX 2' } }];
    expect(saveImportMessage(new PackMismatchError('x', ['quest@1.2.0'], [], uses, pokemon, { quest: 'Old quest' }))).toBe(
      'This save was made with a different set of packs. It still uses Old quest 1.2.0 (Bolt in your party, a Pokémon in the PC box BOX 2): turn it on, or leave its places and part with its Pokémon and items first.',
    );
    // What this browser calls it comes first.
    expect(saveImportMessage(new PackMismatchError('x', ['quest@1.2.0'], [], [], [], { quest: 'Old quest' }), new Map([['quest', 'The old quest']]))).toContain('It needs The old quest 1.2.0,');
    const johto = { johto: 'Johto', hgss: 'HeartGold assets' };
    expect(saveImportMessage(new PackMismatchError('x', ['hgss@1.1.0', 'johto@0.9.0'], [], ['state.player.zone (hgss:T20)'], [], johto))).toBe(
      'This save was made with a different set of packs. It still uses HeartGold and Johto 0.9.0 (where you are): add your HeartGold ROM under Options › Data to go on.',
    );
  });

  it("the player's own save that does not open: as it was, and what to do; no parser words, and no file to import", () => {
    for (const lang of ['en', 'de'] as const) {
      setLanguage(lang);
      const [unreadable, newer] = [savedGameMessage(new SaveError('invalid save: state.party: expected array')), savedGameMessage(new NewerSaveError('x'))];
      for (const line of [unreadable, newer]) expect(line).toMatch(lang === 'en' ? /It has not been changed\./ : /Er wurde nicht verändert\./);
      expect(unreadable).toMatch(/Options › Data|Optionen › Daten/);
      expect(unreadable).toMatch(/Discord/);
      expect(unreadable).not.toMatch(/state\.party/);
      expect(newer).toMatch(/Reload|Lade die Seite neu/);
      expect(newer).not.toMatch(/import/);
    }
    setLanguage('en');
    expect(savedGameMessage(new PackMismatchError('x', ['demo-mod@1.0.0'], []))).toMatch(/needs demo-mod 1\.0\.0/);
    expect(() => savedGameMessage(new TypeError('boom'))).toThrow('boom');
  });

  it('a save in Johto while Johto is off: where it is, and to turn Johto on; never to add HeartGold, which is there', () => {
    const closed = new PackMismatchError('x', ['johto@0.11.1'], [], ['state.player.zone (hgss:MAP_OLIVINE)'], [], { johto: 'Johto' }, { addon: 'hgss', place: 'Olivine City' });
    for (const lang of ['en', 'de'] as const) {
      setLanguage(lang);
      const turnOn = lang === 'en' ? /Johto \(Olivine City\), and Johto is off\. Turn it on under Options › Data/ : /Johto \(Olivine City\), und Johto ist aus\. Schalte es unter Optionen › Daten ein/;
      for (const line of [savedGameMessage(closed), saveImportMessage(closed)]) {
        expect(line).toMatch(turnOn);
        expect(line).not.toMatch(/HeartGold|hgss|MAP_/);
      }
      expect(savedGameMessage(closed)).toMatch(lang === 'en' ? /has not been changed\.$/ : /wurde nicht verändert\.$/);
    }
    setLanguage('en');
  });

  it('errors that are not about the file are not hidden', () => {
    expect(() => saveImportMessage(new TypeError('boom'))).toThrow('boom');
  });
});

describe('a save that is not written', () => {
  const stubs = { stub() {} } as unknown as StubLog;
  const setup = (fails?: Error, waits = false) => {
    const told: string[] = [];
    const device = createDevice({ log: () => stubs, write: async () => { if (fails) throw fails; }, failed: (m) => void told.push(m), touch: false, waits: () => waits });
    return { told, device };
  };
  const save = {} as SaveEnvelope;
  afterEach(() => setLanguage('en'));

  it("says so in the game's language, with the reason, whatever the browser threw", async () => {
    const f = setup(new Error('Internal error'));
    f.device.persist(save, 'menu');
    await vi.waitFor(() => expect(f.told).toEqual(['This save could not be written (Internal error). Your previous save is kept. Try again in a moment.']));
    setLanguage('de');
    f.device.persist(save, 'script');
    await vi.waitFor(() => expect(f.told[1]).toBe('Dieser Spielstand konnte nicht geschrieben werden (Internal error). Dein vorheriger Spielstand bleibt erhalten. Versuch es gleich noch einmal.'));
    const full = setup(new SaveStorageFullError('full'));
    full.device.persist(save, 'menu');
    await vi.waitFor(() => expect(full.told).toEqual([strings('de').storage.saveFull]));
  });

  it('the game waits for the write: written only then, and a failed one is for the SAVE screen to show, a script\'s for the notice too', async () => {
    const f = setup(undefined, true);
    const write = f.device.persist(save, 'menu') as SaveWrite;
    expect(write.state).toBe('writing');
    await vi.waitFor(() => expect(write.state).toBe('written'));
    const full = setup(new SaveStorageFullError('full'), true);
    const failed = full.device.persist(save, 'menu') as SaveWrite;
    await vi.waitFor(() => expect(failed).toEqual({ state: 'failed', failure: { error: strings('en').storage.saveFull, again: 'Try again', back: 'Back to the game' } }));
    expect(full.told).toEqual([]);
    full.device.persist(save, 'script');
    await vi.waitFor(() => expect(full.told).toEqual([strings('en').storage.saveFull]));
    // A replay does not wait.
    expect(setup().device.persist(save, 'menu')).toBeUndefined();
  });

  it("refused by the game's check: the SAVE screen shows the words itself, a script's and the clear's go to the notice", () => {
    const f = setup();
    expect(f.device.saveRefused(new Error('invalid save: state.coins'), 'menu')).toBe(strings('en').storage.saveRefused);
    expect(f.told).toEqual([]);
    f.device.saveRefused(new Error('invalid save: state.coins'), 'script');
    f.device.saveRefused(new Error('invalid save: state.coins'), 'clear');
    expect(f.told).toEqual([strings('en').storage.saveRefused, strings('en').storage.saveRefused]);
  });
});

describe('the app is not tied to one host', () => {
  const root = join(import.meta.dirname, '../../..');
  // Link previews and the canonical link are the exceptions: they need absolute URLs (index.html's og:/twitter: meta, rel=canonical).
  it('names no production domain in the code, the page or the manifest (everything is relative to the origin)', () => {
    const files = [join(root, 'index.html'), join(root, 'public/manifest.webmanifest'), join(root, 'public/sw.js'), join(root, 'vite.config.ts'), join(root, 'vercel.json')];
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [join(dir, e.name)] : []));
    for (const file of [...files, ...walk(join(root, 'packages/app/src'))]) expect(readFileSync(file, 'utf8').replace(/^ *<(meta (property="og:|name="twitter:)|link rel="canonical").*$/gm, ''), file).not.toMatch(/opensinnoh\.(com|app)/);
  });

  it('the manifest id, start URL and scope are origin-relative', () => {
    const m = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
    expect([m.id, m.start_url, m.scope]).toEqual(['/', '/', '/']);
  });
});
