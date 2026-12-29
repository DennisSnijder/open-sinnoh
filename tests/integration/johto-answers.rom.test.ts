/**
 * Every answer of every menu in Johto (both ROMs): tests/answers.ts at several places in the story. The gate takes a share of the
 * zones, the soak all of them.
 */
import { describe, expect, it } from 'vitest';
import { answerSweep, quickGame, savedGame, withParty } from '../answers.ts';
import { johtoPacks, playedEnd } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { JOHTO_EDGES, JOHTO_FALLS, johtoWalk } from '../johto-walk.ts';
import { SOAK } from '../soak.ts';

/** Scenes that begin as the player comes in, which no save can stand before. */
const SCENES = /DRAGONS_DEN_SHRINE|LEAGUE_HALL_OF_FAME/;
const STAGES: { file: string; party: number; part?: readonly [number, number] }[] = [
  { file: 'j1-trip.replay', party: 5, part: [0, 4] },
  { file: 'j1-trip.replay', party: 6 },
  { file: 'j6-tower.replay', party: 5 },
  { file: 'j6-tower.replay', party: 6 },
  { file: 'j11-home.replay', party: 5 },
  { file: 'j11-home.replay', party: 6, part: [2, 4] },
];

describe.skipIf(!JOHTO_ROMS)('Johto: every answer of every menu (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const { file, party, part } of STAGES.filter((s) => SOAK || s.part))
    it(`after ${file}, with ${party} Pokémon`, async () => {
      const { game, battles } = quickGame(Object.values(johtoPacks()));
      game.load(withParty(savedGame(await playedEnd(file)), party));
      const walk = johtoWalk(game.registries, JOHTO_EDGES, JOHTO_FALLS);
      const { talked, answers, wrong } = answerSweep(game, walk, { reached: walk.flood('waterfalls'), zones: (z) => !SCENES.test(z.id), battles, ...(part && !SOAK ? { part } : {}) });
      console.log(`Johto's answers after ${file}, ${party} Pokémon: ${talked} people and signs, ${answers} answers`);
      expect(wrong).toEqual([]);
      expect(talked).toBeGreaterThan(SOAK ? 1000 : 150);
      expect(answers).toBeGreaterThan(SOAK ? 1500 : 200);
    }, 300_000);
});
