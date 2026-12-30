import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { orEnglish, untranslated } from '@opensinnoh/core';
import { SUPPORTED_ROMS } from '@opensinnoh/nds';
import { keyLabel, reservedKey } from '../controls.ts';
import { ASK } from '../title/setup-questions.ts';
import type { Question } from '../question.ts';
import { labelCase } from '../ui/options-screen.ts';
import { SECTIONS, SETTINGS } from '../ui/settings.ts';
import { setLanguage, strings, WRITTEN } from './all.ts';
import { chooseLanguage, language, loadLanguage, S, UNWRITTEN, wordsLanguage, type Language } from './index.ts';

const LANGUAGES = Object.keys(WRITTEN) as Language[];
const shaOf = (language: string) => Object.entries(SUPPORTED_ROMS).find(([, r]) => r.language === language)![0];

// Test files share workers (vitest.config.ts `isolate: false`): every test leaves the app in English.
afterEach(() => setLanguage('en'));

describe('the language', () => {
  it("is the stored game's, whatever the browser prefers", () => {
    expect(chooseLanguage(shaOf('de'), ['en-US'])).toBe('de');
    expect(chooseLanguage(shaOf('en'), ['de-DE', 'de'])).toBe('en');
    for (const l of LANGUAGES) expect(chooseLanguage(shaOf(l), ['en-US'])).toBe(l);
  });

  it("is the browser's first choice without a known game, else English", () => {
    expect(chooseLanguage(undefined, ['de-DE', 'en'])).toBe('de');
    expect(chooseLanguage(undefined, ['DE'])).toBe('de');
    expect(chooseLanguage('0'.repeat(40), ['de-AT'])).toBe('de');
    expect(chooseLanguage(undefined, ['en-GB', 'de-DE'])).toBe('en');
    expect(['fr-CA', 'es-419', 'it', 'ja-JP', 'nl-NL', 'constructor'].map((l) => chooseLanguage(undefined, [l]))).toEqual(['fr', 'es', 'it', 'ja', 'en', 'en']);
    expect(chooseLanguage(undefined, [])).toBe('en');
  });

  it('is English for a browser in a language we have no words in yet, and so are the words of its game', () => {
    for (const l of UNWRITTEN) {
      expect(chooseLanguage(undefined, [l])).toBe('en');
      setLanguage(l);
      expect([language(), wordsLanguage(), S.rom.startPlaying]).toEqual([l, 'en', strings('en').rom.startPlaying]);
    }
    expect(LANGUAGES.filter((l) => Object.keys(WRITTEN[l]).length === 0)).toEqual(UNWRITTEN);
  });

  it('is loaded when it is chosen, as the app has it', async () => {
    for (const l of [...LANGUAGES].reverse()) {
      await loadLanguage(l);
      expect(language()).toBe(l);
      expect(shape(S)).toEqual(shape(strings(l)));
      expect(S.rom.startPlaying).toBe(strings(l).rom.startPlaying);
    }
  });
});

/** Every leaf's path and kind (a function, or a string), and every list's length, so the tables can be compared. */
function shape(v: unknown, path = ''): string[] {
  if (typeof v === 'function') return [`${path}: function`];
  if (typeof v === 'string') return [`${path}: ${v === '' ? 'empty' : 'string'}`];
  if (Array.isArray(v)) return [`${path}: list of ${v.length}`, ...v.flatMap((x, i) => shape(x, `${path}[${i}]`))];
  if (v && typeof v === 'object') return Object.keys(v).sort().flatMap((k) => shape((v as Record<string, unknown>)[k], `${path}.${k}`));
  throw new Error(`strings: ${path} is ${typeof v}`);
}

describe('the tables', () => {
  it.each(LANGUAGES)('%s has every English key, list entry and function, and no empty string', (l) => {
    expect(shape(strings(l))).toEqual(shape(strings('en')));
    expect(shape(strings(l)).filter((s) => s.endsWith('empty'))).toEqual([]);
  });

  it('say in English what a language does not say yet, and can list it', () => {
    const { rom, page } = strings('en');
    const words = { rom: { ...rom, steps: { check: 'Vérification' } }, page };
    const table = orEnglish(strings('en'), words);
    expect([table.rom.steps.check, table.rom.steps.data, table.title.options]).toEqual(['Vérification', rom.steps.data, strings('en').title.options]);
    const missing = untranslated(strings('en'), words);
    expect(missing).toContain('rom.steps.data');
    expect(missing).toContain('title.options');
    expect(missing.filter((path) => path === 'rom.steps.check' || path.startsWith('page.'))).toEqual([]);
    expect(untranslated(strings('en'), WRITTEN.de)).toEqual([]);
  });

  it('is what the screens read once chosen: nothing keeps the English from module load', () => {
    setLanguage('de');
    expect(S.rom.startPlaying).toBe('Losspielen');
    expect(SECTIONS.map((s) => s.label)).toEqual(['Spiel', 'Gerät', 'Tasten', 'Daten', 'Datenschutz']);
    expect(ASK.textSpeed.title).toBe('Text-Tempo');
    expect(SETTINGS.find((s) => s.id === 'bind/up')!.label({} as never)).toBe('Steuerkreuz oben');
    expect(keyLabel('Space')).toBe('Leertaste');
    expect(reservedKey('Backquote')).toBe('die Taste links neben der 1 schaltet den Schnellvorlauf um');
    setLanguage('en');
    expect(SECTIONS[0]!.label).toBe('GAME');
    expect(reservedKey('Backquote')).toBe('the key left of 1 toggles fast-forward');
  });
});

describe('the questions', () => {
  it.each(LANGUAGES)('in %s: a short title, answers that say what they do, and what is lost apart from the text', (language) => {
    const { game, leave, options: o, mods, modSaves, modStart, heartGoldCopy } = strings(language);
    const asked: Question[] = [
      leave.here, leave.battle, leave.scene, leave.save, game.replaceSaved, game.replaceGame, o.resetControlsConfirm, o.updateConfirm, o.updateConfirmRom(['Platinum']), o.updateConfirmConverts, o.keptRomConfirm, heartGoldCopy.confirm, o.addonConfirm('', false, null), o.addonConfirm('A and B', true, { place: 'Johto' }), o.deleteRomConfirm,
      o.modConfirmOn, o.modConfirmOff, o.modConfirmOnTitle, o.modConfirmOffTitle, o.modConfirmMove, o.modConfirmMoveTitle,
      o.removeModConfirm('A mod', true), o.removeModConfirm('A mod', false), o.removeModConfirmSaved('A mod', false), o.removeModConfirmTitle('A mod'),
      mods.updateAsk('A mod', '1.0.0', '1.1.0'), mods.newMajor('A mod', '1.0.0', '2.0.0'), modSaves.noRoom, modSaves.confirm('Ari', '24 Dec', ''), modSaves.confirmUnreadable,
      modStart.turnOn(['Johto']), modStart.turnOn(['The Fogbound Valley']), modStart.turnOn(['Johto', 'Aurora Isle']),
    ];
    for (const q of asked) {
      expect(q.title).toMatch(/^[^.?!。？！]*(\d\.\d\.\d[^.?!。？！]*)*[?？]$/);
      expect(q.title.length, q.title).toBeLessThan(48);
      expect([q.yes, q.no].filter((a) => /^(yes|no|ja|nein|oui|non|s[íì]|はい|いいえ)$/i.test(a) || a.length > 16)).toEqual([]);
      expect(q.text ?? '', q.title).not.toMatch(/\blost\b|verloren|perdue?s?\b|perdid|\bpers[oaie]\b/);
    }
  });
});

describe('the chosen words (docs/design-system.md, Words)', () => {
  const source = (language: string) => readFileSync(join(import.meta.dirname, `${language}.ts`), 'utf8').split('\n').filter((line) => !/^\s*(\/?\*|\/\/)/.test(line));
  const said = (language: string, wrong: RegExp) => source(language).filter((line) => wrong.test(line));

  it('are the only ones used for their things', () => {
    // A row or section is named as it shows: labelCase turns its capitals into sentence case.
    expect(said('en', /Options › [A-Z]{2}|stays as [A-Z]{2}|[^'`]\b(EARLIER SAVE|ADD YOUR ROM)\b/)).toEqual([]);
    expect(said('en', /'[^']*\bgamepads? |\bGAMEPAD|Gamepad (dis)?connected|Enabled|Disabled|[Rr]e-import/)).toEqual([]);
    expect(said('de', /Gamepad[- ]|evtl\.|speicher(e|n) dann|Gespeichert\. Neu/)).toEqual([]);
  });

  it('German has one form of the imperative for each verb: the short one where it is what one says', () => {
    expect(said('de', /\b(drücke|tippe|versuche|gehe|suche|probiere|spiele|klicke|ziehe|schreibe|grabe)\b (?!ich)/i)).toEqual([]);
  });

  it("name no place of Johto: the player's HeartGold or SoulSilver may speak another language", () => {
    for (const l of LANGUAGES.filter((x) => !UNWRITTEN.includes(x))) expect(said(l, /New Bark|Neuborkia|Pueblo Primavera|Foglianova|Bourg Geon|ワカバ/), l).toEqual([]);
  });

  it('more than one mod is spoken of in the plural', () => {
    for (const language of ['en', 'de'] as const) {
      const { mods, saveErrors } = strings(language);
      const [one, two] = [false, true].map((many) => [mods.leftOffAddon('A', many, 'B'), saveErrors.needs('A', many)].join(' '));
      expect(one).toMatch(language === 'en' ? /it needs.*which is not on/ : /Die Mod braucht.*die ist nicht/);
      expect(two).toMatch(language === 'en' ? /they need.*which are not on/ : /Sie brauchen.*die sind nicht/);
    }
  });

  it.each(LANGUAGES)('in %s: only a mod that waits for HeartGold sends the player to its ROM', (language) => {
    const { mods } = strings(language);
    const heartGold = strings(language).rom.heartgold.replace(/^\S+ /, '');
    expect(mods.leftOffAddon('A', false, 'hgss')).toContain(heartGold);
    const other = mods.leftOffAddon('A', false, 'big-map');
    expect(other).toContain('big-map');
    expect(other).not.toContain(heartGold);
  });
});

describe('the menus choice', () => {
  it('does not promise bigger text for Modern: on a desktop it is not', () => {
    expect(strings('en').ask.menuStyle.entries[1]!.description).toMatch(/more at a glance and bigger touch targets\.$/);
    expect(strings('de').ask.menuStyle.entries[1]!.description).not.toMatch(/größerer Text/);
  });
});

describe('Options labels in capitals', () => {
  it('are sentence case in English, ROM and HGSS kept', () => {
    expect(labelCase('BATTLE STYLE')).toBe('Battle style');
    expect(labelCase('HGSS ADD-ON')).toBe('HGSS add-on');
    expect(labelCase('EV/IV VIEW')).toBe('EV/IV view');
    expect(labelCase('Mixed Case')).toBe('Mixed Case');
  });

  it('capitalise German nouns, after a hyphen too, but not the small words', () => {
    setLanguage('de');
    expect(labelCase('KAMPFSTIL')).toBe('Kampfstil');
    expect(labelCase('TEXT-TEMPO')).toBe('Text-Tempo');
    expect(labelCase('STIL DES KAMPFES')).toBe('Stil des Kampfes');
    expect(labelCase('ROM-IMPORT')).toBe('ROM-Import');
    expect(labelCase('EV/IV-ANSICHT')).toBe('EV/IV-Ansicht');
    expect(labelCase('POKéDEX')).toBe('POKéDEX');
  });
});

describe('the shell', () => {
  it('shows no literal where the player reads words: they come from the tables', () => {
    const shown = /(?:aria-label', |toast\(|notice\(|banner\(|statusChip\(|label: \(\) => |description: \(\) => |confirm: \(\) => )['"`][A-Za-z]/;
    const src = join(import.meta.dirname, '..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !/\.test\.ts$|^strings|^debug|ui-gallery|recorder/.test(f));
    expect(files.length).toBeGreaterThan(50);
    expect(files.flatMap((f) => readFileSync(join(src, f), 'utf8').split('\n').filter((line) => shown.test(line)).map((line) => `${f}: ${line.trim()}`))).toEqual([]);
  });
});
