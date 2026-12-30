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
/** What a player hears who does what does not go: the soak has to have done each. */
const REFUSED = ['no running from a', 'has no moves left!', 'no PP left for this move', 'has no energy left to battle', 'is already in battle', 'can’t be switched out', 'An Egg can’t battle', 'It won’t have any effect', 'no room left in the PC', 'Can’t escape!', 'give up on learning', 'Poof!', 'was transferred to BOX', 'forfeit the match'];

describe.skipIf(!ROM)('random presses in battles (OPENSINNOH_NDS_ROM)', () => {
  const heard = new Set<string>();
  it.each(KINDS.map((k, i) => [k, i] as const))('%s', (kind, i) => {
    // Seeds apart by kind: `soakCase` picks the trainer and the team by seed.
    for (let n = 0; n < PER_KIND; n++) {
      const { presses, said } = playRandomBattle(world(), kind, 1 + i + n * KINDS.length);
      expect(presses).toBeGreaterThan(0);
      for (const text of said) heard.add(text.replace(/\s+/g, ' '));
    }
  }, 600_000);
  it.skipIf(!SOAK)('everything that does not go was tried', () => {
    const all = [...heard].join('|');
    expect(REFUSED.filter((text) => !all.includes(text))).toEqual([]);
  });
});
