import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { fullGame } from '../test/full-game.ts';
import { textOf, written } from '../test/save-damage.ts';

describe('a save written a little each tick', () => {
  it('is the save `canonicalSave` makes, minute after minute', () => {
    const game = fullGame();
    const s = game.state;
    const [flag, other] = [...game.registries.flags.keys()] as [Id, Id];
    const pc = s.boxes[3]!;
    const minutes: (() => void)[] = [
      () => {},
      () => void s.playTime.minutes++,
      () => void (s.flags[other] = true),
      () => void (s.flags[flag] = true),
      () => void delete s.flags[other],
      () => void ([pc.slots[0], pc.slots[1]] = [null, pc.slots[0]!]),
      () => void (pc.slots[1]!.nickname = 'a "slots":[] $& }'),
      () => void (pc.name = '"slots":[] $1'),
      () => void s.party.pop(),
      () => void (s.boxes.at(-1)!.slots = s.boxes.at(-1)!.slots.map(() => null)),
      () => void (s.underground = undefined),
      () => void (s.mailbox = []),
    ];
    for (const minute of minutes) {
      minute();
      const now = textOf(game.save());
      expect(written(game.readMoment()!)).toBe(now);
      expect(textOf(game.moment()!)).toBe(now);
    }
  });

  it('writes two moments by turns, each as it was', () => {
    const game = fullGame();
    const moments = [0, 1].map((i) => {
      game.state.flags[[...game.registries.flags.keys()][i]!] = true;
      game.state.boxes[i]!.slots[0] = null;
      game.state.money = i;
      const now = textOf(game.save());
      const moment = game.readMoment()!;
      while (!moment.read());
      return { moment, now };
    });
    const texts: (string | null)[] = [null, null];
    while (texts.includes(null)) moments.forEach(({ moment }, i) => (texts[i] = moment.write()));
    expect(texts).toEqual(moments.map(({ now }) => now));
  });
});
