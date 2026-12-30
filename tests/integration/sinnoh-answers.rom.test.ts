/**
 * Every answer of every menu in Sinnoh (OPENSINNOH_NDS_ROM): tests/answers.ts at the saves the story's checkpoints end with, with
 * five and with six Pokémon. The gate takes a share of the zones at two of them, the soak all zones at each.
 */
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { answerSweep, quickGame, savedGame, withChallengers, withParty } from '../answers.ts';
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
/** Rooms with more in them than people: the Battle Frontier's challenges, the contests, the desks to the wireless rooms, the lifts. */
const ROOMS = /_BATTLE_(TOWER|FACTORY|HALL|CASTLE|ARCADE)$|_CONTEST_HALL_LOBBY$|_JUBILIFE_CITY_POKECENTER_2F$|_ELEVATOR$/;

describe.skipIf(!ROM)('Sinnoh: every answer of every menu (OPENSINNOH_NDS_ROM)', () => {
  for (const { after, party, closed, part } of STAGES.filter((s) => SOAK || s.part))
    it(`after ${after}, with ${party} Pokémon`, async () => {
      const { game, battles, saves } = quickGame([romSlice().pack]);
      game.load(JSON.parse(await chainAnchor(`${after}.replay`, 1)) as SaveEnvelope);
      game.load(withParty(savedGame(game), party));
      const walk = regionWalk(game.registries, SINNOH);
      const { talked, answers, resumed, wrong } = answerSweep(game, walk, { reached: walk.flood('waterfalls'), zones: (z) => !closed.includes(z.id), battles, saves, skip: [WINDWORKS_DOOR], ...(part && !SOAK ? { part } : {}) });
      console.log(`Sinnoh's answers after ${after}, ${party} Pokémon: ${talked} people, signs and things, ${answers} answers, ${resumed} saves gone on from`);
      expect(wrong).toEqual([]);
      expect(talked).toBeGreaterThan(SOAK ? 3000 : 200);
      expect(answers).toBeGreaterThan(SOAK ? 4000 : 200);
    }, 600_000);

  it('in the Battle Frontier, the contests, the desks to the wireless rooms and the lifts, with Pokémon that may enter everything', async () => {
    const { game, battles, saves } = quickGame([romSlice().pack]);
    game.load(JSON.parse(await chainAnchor('cp24.replay', 1)) as SaveEnvelope);
    game.load(withChallengers(savedGame(game), game.registries));
    const walk = regionWalk(game.registries, SINNOH);
    const { talked, answers, resumed, said, wrong } = answerSweep(game, walk, { reached: walk.flood('waterfalls'), zones: (z) => ROOMS.test(z.id), battles, saves });
    console.log(`Sinnoh's rooms: ${talked} people, signs and things, ${answers} answers, ${resumed} saves gone on from`);
    expect(wrong).toEqual([]);
    // Each facility's challenge was under way, its battles over.
    const heard = [...said.values()].flatMap((lines) => [...lines]).join('\n');
    const asked = ['BattleCastleScene', 'BattleFactoryScene', 'BattleArcadeScene', 'BattleHallScene', 'BattleTowerBattleRoom', 'BattleTowerMultiBattleRoom'].filter((room) => {
      const text = game.registries.texts.get(`platinum:${room}_Text_${room === 'BattleTowerMultiBattleRoom' ? 'AskSaveBattleVideo' : 'SaveAsVideo'}` as Id)!.text;
      return heard.includes(text.split(/\{(?:clear|scroll)\}/)[0]!);
    });
    expect(asked.length).toBeGreaterThanOrEqual(5);
    expect(answers).toBeGreaterThan(400);
    expect(resumed).toBeGreaterThan(30);
  }, 600_000);
});
