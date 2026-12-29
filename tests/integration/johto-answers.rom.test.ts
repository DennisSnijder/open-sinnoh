/**
 * Every answer of every menu in Johto (both ROMs): each person and sign a player can get to is talked to until no menu has an
 * entry left to try (tests/johto-answers.ts). None throws, none sticks, and the player always has a way on afterwards.
 */
import { describe, expect, it } from 'vitest';
import { answerSweep } from '../johto-answers.ts';
import { johtoGame, playedEnd, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { JOHTO_EDGES, JOHTO_FALLS, johtoWalk } from '../johto-walk.ts';
import { SOAK } from '../soak.ts';

/** Leaders a player this early is not to meet yet, and whole battles the replays fight. */
const LEADERS = ['T25GYM0101_000', 'T28GYM0101_000', 'T30GYM0101_000', 'T29_001', 'D26R0102_002', 'R34_011'].map((l) => `hgss:scr_seq_${l}`);
/** The balls on the machine in Elm's lab (T20R0101_012) before he gave his partner, with a full party: not mended here. */
const LAB = 'hgss:scr_seq_T20R0101_012';
/** Scenes that begin as the player comes in, which no save can stand before. */
const SCENES = /DRAGONS_DEN_SHRINE|LEAGUE_HALL_OF_FAME/;
const STAGES = [
  { file: 'j1-trip.replay', party: 5, skip: [...LEADERS, LAB], gate: true },
  { file: 'j1-trip.replay', party: 6, skip: [...LEADERS, LAB], gate: false },
  { file: 'j6-tower.replay', party: 5, skip: LEADERS, gate: false },
  { file: 'j6-tower.replay', party: 6, skip: LEADERS, gate: false },
  { file: 'j11-home.replay', party: 5, skip: [], gate: false },
  { file: 'j11-home.replay', party: 6, skip: [], gate: true },
];

describe.skipIf(!JOHTO_ROMS)('Johto: every answer of every menu (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const { file, party, skip } of STAGES.filter((s) => SOAK || s.gate))
    it(`after ${file}, with ${party} Pokémon`, async () => {
      const game = johtoGame(1);
      const save = savedGame(await playedEnd(file));
      const { party: team } = save.state;
      save.state.party = Array.from({ length: party }, (_, i) => structuredClone(team[i % team.length]!));
      save.state.money = 900_000;
      game.load(save);
      const walk = johtoWalk(game.registries, JOHTO_EDGES, JOHTO_FALLS);
      const { talked, answers, wrong } = answerSweep(game, walk, walk.flood('waterfalls'), (z) => !SCENES.test(z.id), skip);
      console.log(`Johto's answers after ${file}, ${party} Pokémon: ${talked} people and signs, ${answers} answers`);
      expect(wrong).toEqual([]);
      expect(talked).toBeGreaterThan(850);
      expect(answers).toBeGreaterThan(700);
    }, 300_000);
});
