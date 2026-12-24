/**
 * The Underground on the ROM: mining a wall, burying a sphere and its growth across a day, a vendor,
 * a treasure into the bag.
 */
import { describe, expect, it } from 'vitest';
import type { MiningView } from '@opensinnoh/contracts';
import { createUnderground, Rand32 } from '@opensinnoh/core';
import { createGame } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { createApp } from '../fixtures/settled.ts';
import { romPacks, romSlice } from '../rom.ts';
import { undergroundReplay } from './underground-replays.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Underground mining and spheres (OPENSINNOH_NDS_ROM)', () => {
  undergroundReplay('sys-underground-dig');
  undergroundReplay('sys-sphere-growth');
  undergroundReplay('sys-underground-vendor');
  undergroundReplay('sys-underground-treasure');

  it('shakes the wall as it collapses and leaves it straight for the fade (MINING_STATE_COLLAPSE_SHAKE)', () => {
    const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, seed: 1 });
    createUnderground(game.state, 1).spots.push({ x: 0, z: 0 });
    const rand = new Rand32(1n);
    const app = createApp({ app: 'mining', spot: 0 }, { registries: game.registries, state: game.state, log: game.log, host: { undergroundMiningRand: () => rand, options: () => ({ textSpeed: 2 }) } as never });
    const view = () => app.view() as MiningView;
    const step = (tap?: string) => void app.step({ held: [], pressed: [], touch: null, ...(tap ? { tap } : {}) });
    step();
    step('yes');
    let shaken = false;
    // The hammer at one corner until the wall is gone; A for the first messages.
    for (let i = 0; view().fade === 0 || !shaken; i++) {
      if (i > 5000) throw new Error('the wall still stands');
      step(view().message?.waiting ? 'next' : view().tool === 'pickaxe' ? 'hammer' : i % 20 ? undefined : 'hit:8,40');
      shaken ||= view().crack <= 0 && (view().shake.x !== 0 || view().shake.y !== 0);
    }
    for (let i = 0; !view().message; i++) {
      if (i > 200) throw new Error('no message');
      expect(view().shake).toEqual({ x: 0, y: 0 });
      step();
    }
  });
});
