/**
 * Our own texts and objectives over a real import (OPENSINNOH_NDS_ROM; game own-records.ts): the same game whether the
 * import has none, as this version's, or what an older version wrote, and an objective table that names only what the game has.
 */
import { describe, expect, it } from 'vitest';
import { ENGLISH, FRENCH, GERMAN, ITALIAN, SPANISH, type PackData } from '@opensinnoh/core';
import { checkReferences, loadGamePacks, OBJECTIVES, ownTexts, type GamePacks } from '@opensinnoh/game';
import { loadFont, textWidth } from '../../packages/text/src/index.ts';
import { JOHTO_WORDS } from '../../packages/game/src/johto-words/index.ts';
import { johtoPack } from '../johto-rom.ts';
import { ROM, romSlice } from '../rom.ts';

/** The records of every registry by id: their order is the import's. */
const content = ({ registries }: GamePacks) => Object.fromEntries(Object.entries(registries).map(([name, records]) => [name, Object.fromEntries(records as Map<string, unknown>)]));

describe.skipIf(!ROM)('our own records over the import (OPENSINNOH_NDS_ROM)', () => {
  const { pack } = ROM ? romSlice() : ({} as { pack: PackData });
  /** The import with its texts and new game changed. */
  const as = (texts: PackData['registries'][string], objectives: object): PackData => ({ ...pack, registries: { ...pack.registries, texts, newGame: pack.registries.newGame!.map(({ objectives: _, ...n }) => ({ ...n, ...objectives }) as typeof n) } });

  it('make the same game of an import with none and one with older ones', () => {
    const { texts, newGame } = pack.registries as unknown as { texts: { id: `${string}:${string}`; text: string }[]; newGame: { language: number; objectives?: object }[] };
    const names = Object.keys(ownTexts('platinum', newGame[0]!.language));
    expect(names).toHaveLength(190);
    expect(texts.filter((t) => names.includes(t.id.replace('platinum:', '')))).toEqual([]);
    expect(newGame[0]!.objectives).toBeUndefined();
    const older = names.map((name) => ({ id: `platinum:${name}` as const, text: 'old' }));
    expect(content(loadGamePacks([as([...texts, ...older], { objectives: { ...OBJECTIVES, steps: [] } })]))).toEqual(content(loadGamePacks([pack])));
  });

  it("our words for Johto fit the message window, two lines a page, in every language", () => {
    const [font] = pack.registries.fonts as unknown as Parameters<typeof loadFont>[0][];
    const width = (line: string) => textWidth(loadFont(font!, {} as never), line.replaceAll(/\{var [\d ]+\}/g, 'Dominik').replaceAll(/\{indicator \d\}/g, ''));
    const english = Object.fromEntries((johtoPack().registries.texts as unknown as { id: string; text: string }[]).map((t) => [t.id, t.text]));
    const bad: string[] = [];
    for (const [language, texts] of Object.entries({ english, ...Object.fromEntries(Object.entries(JOHTO_WORDS).map(([l, w]) => [l, w.texts])) }))
      for (const [id, text] of Object.entries(texts))
        for (const page of text.split('{clear}')) {
          const lines = page.split(/\n|\{scroll\}/);
          if (page.split('{scroll}')[0]!.split('\n').length > 2) bad.push(`${language} ${id}: ${lines.length} lines`);
          for (const line of lines) if (width(line) > 216) bad.push(`${language} ${id} ${width(line)}: ${line}`);
        }
    expect(bad).toEqual([]);
  });

  it('our line in a battle fits its window, two lines, in every language of the Latin font', () => {
    const font = loadFont((pack.registries.fonts as unknown as Parameters<typeof loadFont>[0][])[0]!, {} as never);
    for (const language of [ENGLISH, GERMAN, FRENCH, SPANISH, ITALIAN]) {
      const lines = ownTexts('platinum', language).OpenSinnoh_Battle_TeamExp!.replace('{clear}', '').split('\n');
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const line of lines) expect(textWidth(font, line), line).toBeLessThanOrEqual(216);
    }
  });

  it("the objectives name the game's flags, vars, zones and texts, and towns of the Town Map", () => {
    const game = loadGamePacks([pack]);
    expect(checkReferences(game).filter((d) => d.location.includes('objectives'))).toEqual([]);
    const towns = [...game.registries.newGame.values()][0]!.townMap!.locations.map((l) => l.zone);
    for (const { to } of OBJECTIVES.steps) if (to) expect(towns).toContain(to);
  });
});
