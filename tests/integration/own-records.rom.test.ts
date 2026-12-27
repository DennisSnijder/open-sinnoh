/**
 * Our own texts and objectives over a real import (OPENSINNOH_NDS_ROM; game own-records.ts): the same game whether the
 * import has this version's, an older version's or none, and an objective table that names only what the game has.
 */
import { describe, expect, it } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import { checkReferences, loadGamePacks, OBJECTIVES, ownTexts, type GamePacks } from '@opensinnoh/game';
import { ROM, romSlice } from '../rom.ts';

/** The records of every registry by id: their order is the import's. */
const content = ({ registries }: GamePacks) => Object.fromEntries(Object.entries(registries).map(([name, records]) => [name, Object.fromEntries(records as Map<string, unknown>)]));

describe.skipIf(!ROM)('our own records over the import (OPENSINNOH_NDS_ROM)', () => {
  const { pack } = ROM ? romSlice() : ({} as { pack: PackData });
  const ours = (id: string) => id.replace('platinum:', '') in ownTexts('platinum', pack.registries.newGame![0]!.language as number);
  /** The import with its texts and new game changed. */
  const as = (texts: PackData['registries'][string], objectives: object): PackData => ({ ...pack, registries: { ...pack.registries, texts, newGame: pack.registries.newGame!.map(({ objectives: _, ...n }) => ({ ...n, ...objectives }) as typeof n) } });

  it('make the same game of an import with these, older ones or none', () => {
    const { texts } = pack.registries as { texts: { id: `${string}:${string}`; text: string }[] };
    const game = content(loadGamePacks([pack]));
    expect(texts.filter((t) => ours(t.id))).toHaveLength(109);
    expect(content(loadGamePacks([as(texts.map((t) => (ours(t.id) ? { ...t, text: 'old' } : t)), { objectives: { ...OBJECTIVES, steps: [] } })]))).toEqual(game);
    expect(content(loadGamePacks([as(texts.filter((t) => !ours(t.id)), {})]))).toEqual(game);
  });

  it("the objectives name the game's flags, vars, zones and texts, and towns of the Town Map", () => {
    const game = loadGamePacks([pack]);
    expect(checkReferences(game).filter((d) => d.location.includes('objectives'))).toEqual([]);
    const towns = [...game.registries.newGame.values()][0]!.townMap!.locations.map((l) => l.zone);
    for (const { to } of OBJECTIVES.steps) if (to) expect(towns).toContain(to);
  });
});
