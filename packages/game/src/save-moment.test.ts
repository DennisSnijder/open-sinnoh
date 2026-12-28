import { describe, expect, it } from 'vitest';
import type { GameState, SaveEnvelope } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { fullGame } from '../test/full-game.ts';
import { canonicalSave, checkSave } from './save.ts';
import type { SaveMoment } from './save-moment.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const textOf = (save: SaveEnvelope) => JSON.stringify(canonicalSave(save));
const written = (moment: SaveMoment): string => {
  while (!moment.read());
  for (;;) {
    const text = moment.write();
    if (text !== null) return text;
  }
};

const checked = (game: ReturnType<typeof fullGame>, save: SaveEnvelope): string => {
  checkSave(save, game.registries, game.loadOrder, game.labels);
  return textOf(save);
};
const outcome = (f: () => string): string => {
  try {
    return f();
  } catch (e) {
    return `refused: ${(e as Error).message}`;
  }
};

/** What may be wrong with the value `k` of `at`, where it makes sense: false where it does not. */
const damages: ((at: Record<string, Json>, k: string) => boolean)[] = [
  (at, k) => typeof at[k] === 'number' && ((at[k] = -7), true),
  (at, k) => typeof at[k] === 'number' && ((at[k] = 1e9), true),
  (at, k) => typeof at[k] === 'string' && ((at[k] = 'fixture:NOTHING_HAS_THIS_ID'), true),
  (at, k) => Array.isArray(at[k]) && ((at[k] = Array.from({ length: 1000 }, () => (at[k] as Json[])[0] ?? 1)), true),
  (at, k) => typeof at[k] !== 'number' && ((at[k] = at[k] === null ? 1 : null), true),
  (at, k) => !Array.isArray(at) && typeof at[k] !== 'number' && ((at['fixture:NOTHING_HAS_THIS_ID'] = at[k]!), true),
  (at, k) => !Array.isArray(at) && delete at[k],
];

/** The save with no more than two of anything that may be fewer: enough to damage, and quick to check thousands of times. */
function small(game: ReturnType<typeof fullGame>): SaveEnvelope {
  const save = plain(game.save());
  const lists = (v: Json): Json[][] => (v === null || typeof v !== 'object' ? [] : [...(Array.isArray(v) && v.length > 2 ? [v] : []), ...Object.values(v).flatMap(lists)]);
  save.state.boxes.splice(1);
  for (const list of lists(save.state as unknown as Json)) {
    const rest = list.splice(2);
    if (outcome(() => checked(game, save)).startsWith('refused')) list.push(...rest);
  }
  return save;
}

/** Every place of `v` by its path without numbers, once: its parent and its key there. */
function places(v: Json, path = '', out = new Map<string, [Record<string, Json>, string]>()) {
  if (v === null || typeof v !== 'object') return out;
  for (const [k, x] of Object.entries(v)) {
    const at = Array.isArray(v) ? `${path}[]` : `${path}.${k}`;
    if (!out.has(at) || (x !== null && typeof x === 'object')) {
      if (!out.has(at)) out.set(at, [v as Record<string, Json>, k]);
      places(x, at, out);
    }
  }
  return out;
}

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

  it('refuses what a load refuses, in the same words, after it has passed the same save undamaged', { timeout: 60_000 }, () => {
    const game = fullGame();
    const good = small(game);
    const now = textOf(good);
    expect(written(game.momentOf(good))).toBe(now);
    for (const path of places(good.state as unknown as Json).keys()) {
      const field = path.split(/[.[]/)[1]! as keyof GameState;
      for (const damage of damages) {
        // Only the field with the damage is a copy.
        const state = { ...good.state, ...plain({ [field]: good.state[field] }) };
        const [at, k] = places({ [field]: state[field] } as unknown as Json).get(path)!;
        if (!damage(path === `.${field}` ? (state as unknown as Record<string, Json>) : at, k)) continue;
        // The game's own code moves Pokémon about in the boxes: they are boxes.
        if (!Array.isArray(state.boxes) || !state.boxes.every((b) => Array.isArray(b?.slots))) continue;
        const bad = { ...good, state };
        expect(outcome(() => written(game.momentOf(bad))), path).toBe(outcome(() => checked(game, bad)));
      }
    }
    // What was refused is not taken for good later, nor the good for bad.
    expect(written(game.momentOf(good))).toBe(now);
  });
});
