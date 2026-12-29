/**
 * Johto's desks for playing with others, without wireless (both ROMs): the Union Room's and the Colosseum's in every Pokémon
 * Center and in the League's entrance, and the groups man in Violet's Pokémon School.
 */
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { describe, expect, it } from 'vitest';
import { at, johtoGame, johtoPacks, playAnswers, playedEnd, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';

/** Cherrygrove's desks stay closed: what opens them in HeartGold is part of Oak's scene at Mr. Pokémon's, which Johto plays without. */
const CENTERS = ['VIOLET', 'ROUTE_32', 'AZALEA', 'GOLDENROD', 'ECRUTEAK', 'OLIVINE', 'CIANWOOD', 'MAHOGANY', 'BLACKTHORN'].map((n) => `${n}_POKECENTER_1F`);
const LEAGUE = 'POKEMON_LEAGUE_ENTRANCE';
const DESK_FLAG = 'hgss:FLAG_UNK_966' as Id;
/** YES to all of the Union Room's desk: enter, launch the wireless, save, over the save there is. */
const ENTER = [0, 0, 0, 0];
type Save = ReturnType<typeof savedGame>;

/** Talks to who stands at the counter (or right there) in front of the player: `answers`, then until the field is idle. */
function talk(game: Game, save: Save, zone: string, [x, z]: readonly [number, number], answers: readonly number[]) {
  game.load(at(save, zone, x, z, 'up'), 'arrival');
  for (let i = 0; i < 300 && !game.canSave(); i++) game.tick();
  game.press('a');
  game.tick();
  game.release('a');
  game.tick();
  const played = playAnswers(game, answers);
  settle(game);
  return played;
}
/** On until the field has been idle for a while: a frame script starts a tick after the one before it. */
function settle(game: Game) {
  for (let t = 0, idle = 0; t < 900 && idle < 10; t++) {
    game.tick();
    idle = game.canSave() ? idle + 1 : 0;
  }
}
const place = (game: Game) => [game.state.player.x, game.state.player.z];
/** Whether the player gets a step further down, away from the desk. */
function stepsAway(game: Game): boolean {
  const { z } = game.state.player;
  game.press('down');
  for (let i = 0; i < 40; i++) game.tick();
  game.release('down');
  settle(game);
  return game.state.player.z > z;
}

describe.skipIf(!JOHTO_ROMS)('Johto: the desks for playing with others (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  it('the Union Room lets the player in and straight out again, in every Pokémon Center and at the League', async () => {
    const game = johtoGame(1);
    const save = savedGame(await playedEnd('j11-home.replay'));
    for (const [zone, from, out] of [...CENTERS.map((c) => [c, [6, 6], [7, 6]] as const), [LEAGUE, [3, 15], [4, 15]] as const]) {
      expect(talk(game, save, zone, from, ENTER), zone).toMatchObject({ asked: [3, 2, 2, 2], ended: true });
      expect(place(game), zone).toEqual(out);
      expect(game.state.flags[DESK_FLAG] ?? false, zone).toBe(false);
      expect(game.scripts.view().saveInfo, zone).toBeUndefined();
      expect(stepsAway(game), zone).toBe(true);
    }
  }, 300_000);

  it('a save from behind the desk, where the way out once did not run, walks out as it loads; no other save moves', async () => {
    const save = savedGame(await playedEnd('j11-home.replay'));
    // 0.37.1 and before: the way out took every place for no Pokémon Center.
    const { platinum, hgss, johto } = johtoPacks();
    const wayOut = 'hgss:scr_seq_0004_013' as Id;
    const giveUp = [{ op: 'go_to', args: [{ kind: 'label' as const, id: 'hgss:scr_seq_0004/off_27a' as Id }] }];
    const old = johtoGame(1, [platinum, hgss, { ...johto, scripts: { ...johto.scripts, labels: { ...johto.scripts.labels, [wayOut]: giveUp } } }]);
    const game = johtoGame(1);
    const loaded = (s: Save, [x, z]: readonly [number, number]) => {
      const there = structuredClone(s);
      Object.assign(there.state.player, { x, z });
      game.load(there);
      settle(game);
      return place(game);
    };
    for (const [zone, from, door, out, behind] of [
      ['VIOLET_POKECENTER_1F', [6, 6], [7, 2], [7, 6], [[7, 2], [7, 3], [7, 4], [8, 3], [8, 4], [6, 3], [5, 3], [5, 4]]],
      [LEAGUE, [3, 15], [4, 11], [4, 15], [[4, 11], [4, 12], [4, 13], [3, 12], [2, 12], [2, 13], [5, 12], [5, 13]]],
    ] as const) {
      talk(old, save, zone, from, ENTER);
      expect(place(old), zone).toEqual(door);
      const trapped = old.save();
      for (const tile of behind) {
        expect(loaded(trapped, tile), `${zone} ${tile}`).toEqual(out);
        expect(game.state.flags[DESK_FLAG] ?? false).toBe(false);
      }
      expect(stepsAway(game), zone).toBe(true);
      // The same save, but in front of the desk; and one that never went in, by the door.
      expect(loaded(trapped, from), zone).toEqual(from);
      expect(loaded(at(save, zone, door[0], door[1], 'up'), door), zone).toEqual(door);
    }
  }, 300_000);

  it("the Wi-Fi Club's desk downstairs saves, and the window with the save's facts goes away again", async () => {
    const game = johtoGame(1);
    const save = savedGame(await playedEnd('j11-home.replay'));
    // The first visit's scene walks the player from the stairs.
    game.load(at(save, 'VIOLET_POKECENTER_B1F', 14, 10, 'left'), 'arrival');
    playAnswers(game, [1]);
    const { asked, ended } = talk(game, savedGame(game), 'VIOLET_POKECENTER_B1F', [8, 6], [0, 0, 0, 0]);
    expect([asked, ended]).toEqual([[3, 2, 2, 2], true]);
    expect(game.scripts.view().saveInfo).toBeUndefined();
    expect(stepsAway(game)).toBe(true);
  }, 300_000);

  it("the Colosseum's desk: every battle mode ends in front of it, as Sinnoh's does", async () => {
    const game = johtoGame(1);
    const save = savedGame(await playedEnd('j11-home.replay'));
    // For two: SINGLE, DOUBLE and FLAT BATTLE have sets of rules; MIX BATTLE, and the four players', save and go to the group's menu.
    const group = [0, 0, 0, 0, 1, 0, 2];
    for (const [zone, from] of [['VIOLET_POKECENTER_1F', [11, 6]], [LEAGUE, [19, 15]]] as const)
      for (const answers of [[0, 0], [0, 1], [0, 3], [0, 2, ...group], [1, 0, ...group], [3]]) {
        const { asked, ended } = talk(game, save, zone, from, answers);
        expect([asked.length, ended, ...place(game)], `${zone} ${answers}`).toEqual([answers.length, true, ...from]);
        expect(game.scripts.view().saveInfo, `${zone} ${answers}`).toBeUndefined();
      }
  }, 300_000);

  it("Violet's Pokémon School: a group of one's own gets no name, as in Jubilife", async () => {
    const game = johtoGame(1);
    const save = savedGame(await playedEnd('j11-home.replay'));
    for (const answers of [[0], [1, 0], [2]]) expect(talk(game, save, 'VIOLET_POKEMON_SCHOOL', [13, 9], answers), String(answers)).toMatchObject({ asked: answers.map(() => 3), ended: true });
  }, 300_000);
});
