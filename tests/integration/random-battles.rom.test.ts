/**
 * Random presses in battles on the real game (OPENSINNOH_NDS_ROM): every kind of battle, with the bag, the party and the card.
 * FIGHT with a Ditto that came back ended the game, and a Poké Doll beat any trainer; no test had pressed that far.
 */
import { describe, expect, it } from 'vitest';
import { ROM, romSlice } from '../rom.ts';
import { SOAK_FACILITIES, soakWorld } from '../battle-soak.ts';
import { OTHER_BATTLES, playRandomBattle } from '../random-battle.ts';
import { shared, SOAK } from '../soak.ts';

const KINDS = [...SOAK_FACILITIES, ...OTHER_BATTLES];
const world = shared(() => soakWorld(romSlice().pack));
const PER_KIND = SOAK ? 40 : 1;

describe.skipIf(!ROM)('random presses in battles (OPENSINNOH_NDS_ROM)', () => {
  it.each(KINDS.map((k, i) => [k, i] as const))('%s', (kind, i) => {
    // Seeds apart by kind: `soakCase` picks the trainer and the team by seed.
    for (let n = 0; n < PER_KIND; n++) expect(playRandomBattle(world(), kind, 1 + i + n * KINDS.length).presses).toBeGreaterThan(0);
  }, 600_000);
});
