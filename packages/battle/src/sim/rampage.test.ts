import { expect, it } from 'vitest';
import { set, start } from './parity-fixture.ts';

/** A Thrash that has hit once, with `turns` left after its first (decomp MON_COND_CHECK_STATE_THRASH). */
function rampage(turns: number, foe = ['splash', 'protect']) {
  const b = start([set(['thrash'])], [set(foe)]);
  for (const p of b.getAllPokemon()) p.hp = p.maxhp = p.baseMaxhp = 900;
  const random = b.random.bind(b);
  b.random = (from?: number, to?: number) => (from === 2 && to === 4 ? turns + 1 : random(from, to));
  b.makeChoices('move 1', 'move 1');
  const user = b.p1.active[0]!;
  return { b, user, state: () => [Boolean(user.volatiles['lockedmove']), Boolean(user.volatiles['confusion'])] };
}

it('confuses after its last turn', () => {
  const { b, state } = rampage(1);
  expect(state()).toEqual([true, false]);
  b.makeChoices('move 1', 'move 1');
  expect(state()).toEqual([false, true]);
  expect(b.log.some((l) => l.includes('confusion|[fatigue]'))).toBe(true);
});

it.each([[1], [2]])('a turn lost to flinching ends it without confusion (%i left)', (turns) => {
  const { b, user, state } = rampage(turns);
  user.addVolatile('flinch');
  b.makeChoices('move 1', 'move 1');
  expect(state()).toEqual([false, false]);
});

it('a type it does nothing to ends it without confusion', () => {
  const { b, state } = rampage(1);
  b.p2.active[0]!.setType('Ghost');
  b.makeChoices('move 1', 'move 1');
  expect(state()).toEqual([false, false]);
});

it('Protect does not end it, and its last turn confuses all the same', () => {
  const { b, state } = rampage(2);
  b.makeChoices('move 1', 'move 2');
  expect(state()).toEqual([true, false]);
  b.makeChoices('move 1', 'move 1');
  expect(state()).toEqual([false, true]);
  const last = rampage(1);
  last.b.makeChoices('move 1', 'move 2');
  expect(last.state()).toEqual([false, true]);
});

it('a miss does not end it', () => {
  const { b, state } = rampage(2);
  const roll = b.randomChance.bind(b);
  b.randomChance = (n, d) => d !== 100 && roll(n, d);
  b.makeChoices('move 1', 'move 1');
  expect(b.log.some((l) => l.startsWith('|-miss|p1a'))).toBe(true);
  expect(state()).toEqual([true, false]);
});
