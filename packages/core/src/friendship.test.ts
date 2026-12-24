import { describe, expect, it } from 'vitest';
import { friendshipAfter, poisonDamage, updateFriendship, walkFriendship } from './friendship.ts';
import type { Id } from './ids.ts';
import type { Dex, Pokemon } from './pokemon.ts';

const dex = { holdEffect: (item: Id | null) => ({ holdEffect: item === 'test:ITEM_BELL' ? 'FRIENDSHIP_UP' : 'NONE', holdParam: 0 }) } as unknown as Dex;
const mon = (o: Partial<Pokemon> = {}) => ({ friendship: 70, hp: 20, status: 'none', isEgg: false, ball: 'test:ITEM_POKE_BALL', heldItem: null, ...o }) as Pokemon;

describe('friendship', () => {
  it('changes by event and tier (sFriendshipChangeTable)', () => {
    const at = (e: Parameters<typeof friendshipAfter>[0]) => [99, 100, 200].map((f) => friendshipAfter(e, f, false, false) - f);
    expect(at('levelUp')).toEqual([5, 3, 2]);
    expect(at('beatLeader')).toEqual([3, 2, 1]);
    expect(at('learnMachine')).toEqual([1, 1, 0]);
    expect(at('walk')).toEqual([1, 1, 1]);
    expect(at('faint')).toEqual([-1, -1, -1]);
    expect(at('faintFarBelow')).toEqual([-5, -5, -10]);
    expect(at('poisonFaint')).toEqual([-5, -5, -10]);
    expect(at('contestWin')).toEqual([3, 2, 1]);
  });

  it('a gain is one more in a Luxury Ball, then half more with a Soothe Bell; a loss and no change are not', () => {
    expect(friendshipAfter('contestWin', 0, true, true)).toBe(6);
    expect(friendshipAfter('walk', 0, true, true)).toBe(3);
    expect(friendshipAfter('walk', 0, false, true)).toBe(1);
    expect(friendshipAfter('learnMachine', 200, true, true)).toBe(200);
    expect(friendshipAfter('faint', 50, true, true)).toBe(49);
    const m = mon({ ball: 'test:ITEM_LUXURY_BALL' as Id, heldItem: 'test:ITEM_BELL' as Id });
    updateFriendship(dex, m, 'levelUp');
    expect(m.friendship).toBe(79);
  });

  it('stays in 0–255 and leaves an egg its cycles', () => {
    expect(friendshipAfter('levelUp', 254, false, false)).toBe(255);
    expect(friendshipAfter('faint', 0, false, false)).toBe(0);
    const egg = mon({ isEgg: true, friendship: 20 });
    updateFriendship(dex, egg, 'levelUp');
    expect(egg.friendship).toBe(20);
  });

  it('a walk cycle draws once per member, eggs too, and an odd draw changes nothing', () => {
    const party = [mon(), mon({ isEgg: true }), mon()];
    const draws = [1, 0, 2];
    walkFriendship(dex, party, () => draws.shift()!);
    expect(party.map((m) => m.friendship)).toEqual([70, 70, 71]);
    expect(draws).toEqual([]);
  });

  it('poison takes 1 HP but not the last, which counts as fainting', () => {
    const party = [mon({ status: 'poison', hp: 3 }), mon({ status: 'burn', hp: 3 }), mon({ status: 'toxic', hp: 0 })];
    expect(poisonDamage(dex, party)).toBe('poisoned');
    expect(party.map((m) => m.hp)).toEqual([2, 3, 0]);
    expect(poisonDamage(dex, party)).toBe('fainted');
    expect(party[0]).toMatchObject({ hp: 1, friendship: 65, status: 'poison' });
    expect(poisonDamage(dex, [mon()])).toBe('none');
  });
});
