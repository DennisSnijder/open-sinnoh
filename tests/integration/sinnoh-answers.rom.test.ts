/**
 * Every answer of every menu in Sinnoh (OPENSINNOH_NDS_ROM): tests/answers.ts at the saves the story's checkpoints end with, with
 * five and with six Pokémon. The gate takes a share of the zones at two of them, the soak all zones at each.
 */
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { answerSweep, quickGame, savedGame, withParty } from '../answers.ts';
import { regionWalk } from '../region-walk.ts';
import { ROM, romSlice } from '../rom.ts';
import { SINNOH } from '../sinnoh.ts';
import { SOAK } from '../soak.ts';
import { chainAnchor } from './checkpoints-anchors.ts';

/** Their scenes on arrival begin where the story's own way in ends: a player is not to come there before. */
const SUNYSHORE = 'platinum:MAP_HEADER_SUNYSHORE_CITY';
const FIGHT_AREA = 'platinum:MAP_HEADER_FIGHT_AREA';
/** Its event is taken away once the door is open. */
const WINDWORKS_DOOR = 'platinum:ValleyWindworksOutside_Door';
const STAGES: { after: string; party: number; closed: string[]; part?: readonly [number, number] }[] = [
  { after: 'cp3', party: 5, closed: [SUNYSHORE, FIGHT_AREA] },
  { after: 'cp6', party: 6, closed: [SUNYSHORE, FIGHT_AREA] },
  { after: 'cp8', party: 5, closed: [SUNYSHORE, FIGHT_AREA], part: [0, 8] },
  { after: 'cp11', party: 6, closed: [SUNYSHORE, FIGHT_AREA] },
  { after: 'cp13', party: 5, closed: [SUNYSHORE, FIGHT_AREA] },
  { after: 'cp15', party: 6, closed: [SUNYSHORE, FIGHT_AREA] },
  { after: 'cp19', party: 5, closed: [FIGHT_AREA] },
  { after: 'cp24', party: 5, closed: [] },
  { after: 'cp24', party: 6, closed: [], part: [4, 8] },
];

describe.skipIf(!ROM)('Sinnoh: every answer of every menu (OPENSINNOH_NDS_ROM)', () => {
  for (const { after, party, closed, part } of STAGES.filter((s) => SOAK || s.part))
    it(`after ${after}, with ${party} Pokémon`, async () => {
      const { game, battles } = quickGame([romSlice().pack]);
      game.load(JSON.parse(await chainAnchor(`${after}.replay`, 1)) as SaveEnvelope);
      game.load(withParty(savedGame(game), party));
      const walk = regionWalk(game.registries, SINNOH);
      const { talked, answers, wrong } = answerSweep(game, walk, { reached: walk.flood('waterfalls'), zones: (z) => !closed.includes(z.id), battles, skip: [WINDWORKS_DOOR], ...(part && !SOAK ? { part } : {}) });
      console.log(`Sinnoh's answers after ${after}, ${party} Pokémon: ${talked} people, signs and things, ${answers} answers`);
      expect(wrong).toEqual([]);
      expect(talked).toBeGreaterThan(SOAK ? 3000 : 200);
      expect(answers).toBeGreaterThan(SOAK ? 4000 : 200);
    }, 600_000);
});
