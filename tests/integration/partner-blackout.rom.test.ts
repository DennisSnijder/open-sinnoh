/**
 * A walk with Cheryl, Mira, Riley, Marley or Buck on the real ROM (OPENSINNOH_NDS_ROM), and a battle lost on the way:
 * the blackout ends the walk (decomp FieldSystem_ClearPartnerTrainer), the partner waits where they were met, and the walk
 * can be done again to its end. A save of up to v0.35.0-beta, whose blackout left the partner on, is put right when it loads.
 * The maps' own scripts run; the battles are stand-ins that end at once.
 */
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { battle, loseBattle, meet, p, settle, startsScript, walkGame, walkOn, WALKS, type Walk } from '../partner-walks.ts';
import { romPacks, romSlice } from '../rom.ts';

const walking = (game: Game, walk: Walk) => {
  expect(game.state).toMatchObject({ hasPartner: true, follower: expect.anything() });
  expect(game.state.vars[p('VAR_PARTNER_TRAINER_ID')]).toBe(game.registries.trainers.get(p(`TRAINER_${walk.trainer}`))!.sourceIndex);
  expect(game.state.vars[p(`VAR_${walk.state}`)]).toBe(1);
};
const alone = (game: Game) => {
  expect(game.state).toMatchObject({ hasPartner: false, follower: null });
  expect(game.state.vars[p('VAR_PARTNER_TRAINER_ID')] ?? 0).toBe(0);
};

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('a battle lost beside a walking partner (OPENSINNOH_NDS_ROM)', () => {
  const newGame = () => walkGame(romPacks(romSlice().pack));

  describe.each(WALKS)('$name', (walk) => {
    it.each(['wild', 'trainer'] as const)('a %s battle lost ends the walk, and it can be done again to its end', (kind) => {
      const game = newGame();
      meet(game, walk);
      loseBattle(game, walk, kind);
      settle(game);
      expect(game.state.player.zone).toBe(p('MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F'));
      alone(game);
      battle.outcome = 'won';

      // The save an older version made there: the same, with the partner still on. It loads as this one's.
      const save = JSON.parse(JSON.stringify(game.save())) as SaveEnvelope;
      const old = structuredClone(save);
      old.state.hasPartner = true;
      old.state.vars[p('VAR_PARTNER_TRAINER_ID')] = game.registries.trainers.get(p(`TRAINER_${walk.trainer}`))!.sourceIndex!;
      game.load(old);
      settle(game);
      alone(game);

      // The partner waits where they were met, and the walk goes on from there; a save on the way keeps it.
      meet(game, walk);
      const midway = JSON.parse(JSON.stringify(game.save())) as SaveEnvelope;
      game.load(midway);
      settle(game);
      walking(game, walk);

      const [x, z, button] = walk.end;
      walkOn(game, [x, z], button);
      startsScript(game, button);
      settle(game);
      expect(game.state).toMatchObject({ hasPartner: false, follower: null });
      expect(game.state.vars[p(`VAR_${walk.state}`)]).toBe(2);
    });
  });

  it("a load leaves a good save's partner alone: one who follows, whoever the last walk was with, and a mod's who only fights along", () => {
    const game = newGame();
    // The Pokémon of Amity Square has no trainer: the var still names the last walk's.
    meet(game, WALKS[0]!);
    game.load(JSON.parse(JSON.stringify(game.save())) as SaveEnvelope);
    settle(game);
    walking(game, WALKS[0]!);
    const save = JSON.parse(JSON.stringify(game.save())) as SaveEnvelope;
    Object.assign(save.state, { objects: [], follower: null });
    save.state.vars[p('VAR_PARTNER_TRAINER_ID')] = game.registries.trainers.get(p('TRAINER_CHERYL_BATTLEGROUND'))!.sourceIndex!;
    game.load(save);
    expect(game.state.hasPartner).toBe(true);
  });
});
