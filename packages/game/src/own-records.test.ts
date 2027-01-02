import { describe, expect, it } from 'vitest';
import { baseRecord, ENGLISH, FRENCH, GERMAN, ITALIAN, JAPANESE, KOREAN, SPANISH, type Id, type PackData, type RegistryRecord } from '@opensinnoh/core';
import type { ObjectiveTables } from '@opensinnoh/contracts';
import { readPack } from '../test/packs.ts';
import { JOHTO_WORDS } from './johto-words/index.ts';
import { OBJECTIVES, ownTexts, withOwnRecords } from './own-records.ts';
import { loadGamePacks, recordsPassed, trustPack } from './packs.ts';

const TITLE = 'platinum:Lantern_Options_AutoRun' as Id;
const STEP = 'platinum:OpenSinnoh_Objective_Roark' as Id;

/** The fixture pack under Platinum's name, as an import without our records. */
function imported(edit: (pack: PackData, newGame: RegistryRecord) => void = () => {}): PackData {
  const pack = JSON.parse(JSON.stringify(readPack('fixture')).replaceAll('"fixture:', '"platinum:')) as PackData;
  pack.manifest.id = 'platinum';
  pack.registries.texts = pack.registries.texts!.filter((t) => !(t.id.replace('platinum:', '') in ownTexts('platinum', ENGLISH)));
  const newGame = pack.registries.newGame![0]!;
  delete newGame.objectives;
  edit(pack, newGame);
  return pack;
}
/** The same as an older version wrote it. */
const old = () => imported((pack, newGame) => {
  pack.registries.texts!.unshift({ id: TITLE, text: 'Old words' }, { id: STEP, text: 'Old step' });
  newGame.objectives = { title: STEP, explore: STEP, steps: [] };
});
const mod = (over: Partial<PackData>): PackData => ({ manifest: { id: 'mod', name: 'Mod', version: '1.0.0', engine: '^1.0.0', base: 'platinum', dependencies: {}, loadAfter: [] }, registries: {}, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original', ...over });
const table = (packs: PackData[]) => [...loadGamePacks(packs).registries.newGame.values()][0]!.objectives!;

describe('our own words', () => {
  it('are the same texts in every language, the objectives each in words of their own', () => {
    const en = ownTexts('platinum', ENGLISH);
    const de = ownTexts('platinum', GERMAN);
    for (const language of [GERMAN, FRENCH, SPANISH, ITALIAN, JAPANESE, KOREAN]) {
      const own = ownTexts('platinum', language);
      expect(Object.keys(own)).toEqual(Object.keys(en));
      for (const id of Object.keys(en)) expect(/\{var 0( \d)?\}/.test(own[id]!), `${language} ${id}`).toBe(en[id]!.includes('{var 0}'));
    }
    const objectives = Object.keys(en).filter((id) => id.includes('Objective'));
    for (const id of objectives) expect(de[id], id).not.toBe(en[id]);
    // The German games' names: Buck is Avenaro there, and Team Galactic is Team Galaktik.
    for (const id of objectives) expect(de[id]!, id).not.toMatch(/Buck|Galakti\b|Galactic/);
    // The rival goes by the name the player gave him.
    for (const id of objectives) expect(en[id]! + de[id]!).not.toContain('Barry');
    for (const { text } of OBJECTIVES.steps) expect(en).toHaveProperty(text.replace('platinum:', ''));
  });
});

it('the Japanese words are in the letters the Japanese font has: no kanji, no ー and no ASCII spaces', () => {
  // The Options' names are drawn by OpenSinnoh's own screen, in its own fonts.
  for (const [id, text] of Object.entries(ownTexts('platinum', JAPANESE)).filter(([id]) => !id.includes('_Options_'))) expect(text.replace(/\{var \d\}|\{clear\}|\n/g, ''), id).toMatch(/^[\u3041-\u3093\u30a1-\u30f3\uff01-\uff5a\u3000、。・「」]*$/);
});

it("the Johto expansion's objectives and our words for them are the same steps", () => {
  const words = Object.keys(ownTexts('platinum', ENGLISH)).filter((name) => name.includes('_Johto_')).map((name) => `platinum:${name}`);
  const { explore, steps } = (readPack('johto').patches.flatMap((p) => p.operations).find((o) => o.path === '/objectives') as unknown as { value: ObjectiveTables }).value;
  expect([explore, ...steps.map((s) => s.text)]).toEqual(words);
});

describe("our words for Johto, in the language of the player's HeartGold or SoulSilver", () => {
  const johto = readPack('johto');
  const texts = johto.registries.texts! as unknown as { id: string; text: string }[];
  /** What a text says to the message window apart from its words and pages. */
  const commands = (s: string) => (s.match(/\{[^}]*\}/g) ?? []).filter((c) => c !== '{clear}' && c !== '{scroll}').sort();

  it('are every text and step of the pack in each language', () => {
    const steps = Object.keys(ownTexts('platinum', ENGLISH)).filter((name) => name.includes('_Johto_'));
    for (const [language, words] of Object.entries(JOHTO_WORDS)) {
      expect(Object.keys(words.steps), language).toEqual(steps);
      expect(Object.keys(words.texts), language).toEqual(texts.map((t) => t.id));
      for (const { id, text } of texts) {
        expect(commands(words.texts[id]!), `${language} ${id}`).toEqual(commands(text));
        // A message that ends on a page break waits for the next one.
        expect(words.texts[id]!.endsWith('{clear}'), `${language} ${id}`).toBe(text.endsWith('{clear}'));
      }
    }
  });

  it("follow the add-on's language, and the steps beside Platinum's words only when it is the same", () => {
    const step = 'platinum:OpenSinnoh_Objective_Johto_Goldenrod';
    const says = (pack: PackData, language: number, id: string) => withOwnRecords(pack, language).registries.texts!.find((t) => t.id === id)!.text;
    expect(says(johto, GERMAN, 'johto:Text_SailorAsk')).toBe('Wollen wir nach Johto in See stechen?');
    expect(withOwnRecords(johto, ENGLISH)).toBe(johto);
    const german = imported((_, newGame) => (newGame.language = GERMAN));
    expect(says(german, GERMAN, step)).toBe('Reise durch den Steineichenwald bis Dukatia City.');
    expect(says(german, ENGLISH, step)).toBe('Reise durch den Ilex Forest bis Goldenrod City.');
    expect(says(german, ITALIAN, step)).toBe('Reise durch den Ilex Forest bis Goldenrod City.');
    expect(says(imported(), GERMAN, step)).toBe('Head west through Ilex Forest to Goldenrod City.');
  });
});

describe("our own records over the player's import", () => {
  it('the objective names what can be done now, before what it opens', () => {
    // The line from step `from` on, and after each thing the story marks.
    const lines = (from: string, ...story: string[]) => {
      const start = OBJECTIVES.steps.findIndex((s) => s.text.endsWith(`_${from}`));
      const done = new Set<string>();
      const line = () => OBJECTIVES.steps.slice(start).find((s) => !s.done.some((c) => done.has(c.kind === 'flag' ? c.flag : c.kind === 'badge' ? c.badge : `${c.var} ${c.atLeast}`)))!.text.replace(/.*_/, '');
      return [line(), ...story.map((mark) => (done.add(`platinum:${mark}`), line()))];
    };
    // The Bicycle does not open Eterna's exits, the Explorer Kit does; Hearthome's Gym is closed until Fantina is spoken to.
    expect(lines('Bicycle', 'FLAG_RECEIVED_BICYCLE', 'FLAG_RECEIVED_EXPLORER_KIT', 'FLAG_FIRST_ARRIVAL_HEARTHOME_CITY', 'FLAG_HIDE_HEARTHOME_CITY_GYM_GUIDE')).toEqual(['Bicycle', 'ExplorerKit', 'Hearthome', 'ContestHall', 'Fantina']);
    // Pastoria counts from the arrival; where the grunt runs to is told on Route 213.
    expect(lines('Pastoria', 'FLAG_FIRST_ARRIVAL_PASTORIA_CITY', 'BADGE_ID_FEN')).toEqual(['Pastoria', 'Wake', 'PastoriaOutside']);
    expect(lines('GreatMarsh', 'VAR_PASTORIA_CITY_STATE 5', 'FLAG_ROUTE_213_GRUNT_M_LEFT')).toEqual(['GreatMarsh', 'GruntEscape', 'GruntChase']);
    // The rival keeps the library shut without Strength; Riley may have given it before the Gym.
    expect(lines('CanalaveOutside', 'VAR_CANALAVE_LIBRARY_STATE 1', 'FLAG_HIDE_IRON_ISLAND_RILEY')).toEqual(['CanalaveOutside', 'IronIsland', 'Library']);
    expect(lines('CanalaveOutside', 'FLAG_HIDE_IRON_ISLAND_RILEY', 'VAR_CANALAVE_LIBRARY_STATE 1')).toEqual(['CanalaveOutside', 'CanalaveOutside', 'Library']);
    // Once Cyrus is beaten, Giratina waits.
    expect(lines('DistortionWorld', 'VAR_DISTORTION_WORLD_PROGRESS 10', 'VAR_EXITED_DISTORTION_WORLD_STATE 1')).toEqual(['DistortionWorld', 'Giratina', 'RowanReturn']);
    // Inside Stark Mountain the way there is behind the player.
    expect(lines('StarkMountain', 'FLAG_FIRST_ARRIVAL_STARK_MOUNTAIN_INTERIOR', 'FLAG_ARRESTED_CHARON_STARK_MOUNTAIN')).toEqual(['StarkMountain', 'StarkInside', 'Buck']);
  });

  it('replace what an older version wrote, in its place, and leave the import itself alone', () => {
    const pack = old();
    const { texts } = loadGamePacks([pack]).registries;
    expect([...texts.keys()].slice(0, 2)).toEqual([TITLE, STEP]);
    expect(texts.get(TITLE)!.text).toBe('AUTO-RUN');
    expect(texts.get(STEP)!.text).toBe('Beat Roark at the Oreburgh Gym.');
    expect(table([pack])).toEqual(OBJECTIVES);
    expect(pack.registries.texts![0]!.text).toBe('Old words');
  });

  it('are there when the import has none', () => {
    const pack = imported();
    const { texts } = loadGamePacks([pack]).registries;
    for (const [name, text] of Object.entries(ownTexts('platinum', ENGLISH))) expect(texts.get(`platinum:${name}` as Id)).toEqual({ id: `platinum:${name}`, text });
    expect(table([pack])).toEqual(OBJECTIVES);
  });

  it("are in the import's language", () => {
    const { texts } = loadGamePacks([imported((_, newGame) => (newGame.language = GERMAN))]).registries;
    expect(texts.get(TITLE)!.text).toBe('AUTO-RENNEN');
    expect(texts.get(STEP)!.text).toBe('Besiege Veit in der Arena Erzelingen.');
  });

  it('give way to a mod that replaces or patches them', () => {
    const packs = [old(), mod({
      registries: { texts: [{ id: TITLE, text: 'Mod words' }, { id: 'mod:Text_Step' as Id, text: 'Mod step' }] },
      patches: [
        { registry: 'texts', id: STEP, operations: [{ op: 'replace', path: '/text', value: 'Patched' }] },
        { registry: 'newGame', id: [...loadGamePacks([old()]).registries.newGame.keys()][0]!, operations: [{ op: 'replace', path: '/objectives/steps/0/text', value: 'mod:Text_Step' }] },
      ],
    })];
    const { texts } = loadGamePacks(packs).registries;
    expect([texts.get(TITLE)!.text, texts.get(STEP)!.text]).toEqual(['Mod words', 'Patched']);
    expect(baseRecord(texts, TITLE)!.text).toBe('AUTO-RUN');
    expect(table(packs).steps.map((s) => s.text)).toEqual(['mod:Text_Step', ...OBJECTIVES.steps.slice(1).map((s) => s.text)]);
  });

  it('are checked over an import that is not checked again, and only they are', () => {
    const pack = old();
    expect(recordsPassed(pack, loadGamePacks([pack]).registries)).toBe(true);
    const damaged = (registry: string) => {
      const p = old();
      p.registries[registry]![0]!.colour = 'red';
      trustPack(p);
      return () => loadGamePacks([p]);
    };
    expect(damaged('zones')).not.toThrow();
    expect(damaged('newGame')).toThrow('colour: unknown field');
  });

  it('are for the imported games only', () => {
    const fixture = readPack('fixture');
    expect([...loadGamePacks([fixture]).registries.texts.values()]).toEqual(fixture.registries.texts);
  });
});
