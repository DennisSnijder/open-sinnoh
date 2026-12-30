/** Every lift of Sinnoh (OPENSINNOH_NDS_ROM), from each of its floors to each: the doors open on the floor chosen, in front of its lift. */
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Button, Id } from '@opensinnoh/core';
import { floorsOf, playAnswers, quickGame, savedGame } from '../answers.ts';
import { ROM, romSlice } from '../rom.ts';
import { chainAnchor } from './checkpoints-anchors.ts';

describe.skipIf(!ROM)('lifts (OPENSINNOH_NDS_ROM)', () => {
  it('each goes from every floor to every floor', async () => {
    const { game } = quickGame([romSlice().pack]);
    game.load(JSON.parse(await chainAnchor('cp24.replay', 1)) as SaveEnvelope);
    const save = savedGame(game);
    const walk = (way: Button, until: () => boolean) => {
      game.press(way);
      for (let t = 0; t < 400 && !until(); t++) game.tick();
      game.release(way);
      for (let t = 0; t < 400 && !game.canSave(); t++) game.tick();
    };
    const lifts = [...game.registries.zones.values()].map((cabin) => ({ cabin, floors: floorsOf(game.registries, cabin) })).filter((l) => l.floors.length);
    expect(lifts.map((l) => l.floors.length)).toEqual([4, 2, 2, 6, 2, 2]);
    for (const { cabin, floors } of lifts)
      for (const from of floors) {
        const [mat] = cabin.events.warps;
        const [attendant] = cabin.events.objects;
        const reached = new Set<string>();
        // The menu's entries, the floors before EXIT; one without an attendant goes to its other floor by itself.
        for (let entry = 0; entry < (attendant ? floors.length : 1); entry++) {
          const { state } = structuredClone(save);
          Object.assign(state, { player: { zone: cabin.id, x: mat!.x, z: mat!.z, y: 0, facing: 'up' }, specialLocation: from, playerState: 'walk', objects: [], follower: null });
          delete state.partyFollower;
          // A member of the Ribbon Syndicate, which stops everyone else at the door.
          state.vars['platinum:VAR_RESORT_AREA_RIBBON_SYNDICATE_1F_STATE' as Id] = 1;
          game.load({ ...save, state }, 'arrival');
          expect(playAnswers(game, [], 4000).ended).toBe(true);
          if (attendant) {
            walk('left', () => game.state.player.x === attendant.x + 1);
            game.press('a');
            game.tick();
            game.release('a');
            expect(playAnswers(game, [entry], 4000).ended, `${cabin.id}, entry ${entry}`).toBe(true);
          }
          // One without an attendant lets its passenger out.
          if (attendant) {
            walk('right', () => game.state.player.x === mat!.x);
            walk('down', () => game.state.player.zone !== cabin.id);
          }
          const { zone, x, z } = game.state.player;
          const there = floors.find((f) => f.zone === zone);
          expect(there, `${cabin.id} from ${from.zone}, entry ${entry}: out at ${zone} ${x},${z}`).toBeDefined();
          expect([Math.abs(x - there!.x) + Math.abs(z - there!.z) <= 1, game.canSave()], `${zone} ${x},${z}`).toEqual([true, true]);
          reached.add(zone);
        }
        expect(reached.size, `${cabin.id} from ${from.zone}: ${[...reached].join()}`).toBe(attendant ? floors.length : 1);
        if (!attendant) expect([...reached]).not.toContain(from.zone);
      }
  }, 60_000);
});
