/** Where Start does nothing, so that Enter is A (input-wiring.ts). */
import { describe, expect, it } from 'vitest';
import { startIsIdle } from './input-wiring.ts';
import { menusShut } from './ui/index.ts';

type Where = Parameters<typeof startIsIdle>[0];

describe('Start does nothing', () => {
  type At = { app?: string; battle?: { kind: string | null; battlers: number }; lost?: boolean; script?: { running?: boolean; message?: object }; buttonMode?: number };
  const game = (o: At = {}) =>
    ({
      app: () => (o.app ? { app: o.app } : null),
      inBattle: () => !!o.battle,
      blackOutScreen: () => (o.lost ? { text: '' } : null),
      battle: o.battle ? { view: () => ({ prompt: o.battle!.kind ? { kind: o.battle!.kind } : null, battlers: Array(o.battle!.battlers) }) } : null,
      scripts: { running: () => o.script?.running ?? false, view: () => ({ panel: { kind: 'idle' }, message: o.script?.message ?? null, yesNo: null, menu: null }) },
      state: { options: { buttonMode: o.buttonMode ?? 0 } },
    }) as unknown as Where;
  const at = (o?: At) => startIsIdle(game(o));

  it("in a script's message and in a battle, not in the field, whose menu it opens", () => {
    expect(at()).toBe(false);
    expect(at({ script: { message: {} } })).toBe(true);
    expect(at({ script: { running: true } })).toBe(true);
    expect(at({ battle: { kind: null, battlers: 2 } })).toBe(true);
    expect(at({ battle: { kind: 'command', battlers: 2 } })).toBe(true);
  });

  it('on the text after losing a battle, where the menu and the Pokétch are shut too', () => {
    expect(at({ lost: true })).toBe(true);
    expect([game(), game({ lost: true }), game({ battle: { kind: null, battlers: 2 } }), game({ script: { message: {} } })].map(menusShut)).toEqual([false, true, true, true]);
  });

  it("not at a double battle's commands, where it shows the HP as numbers", () => {
    expect(at({ battle: { kind: 'command', battlers: 4 } })).toBe(false);
    expect(at({ battle: { kind: 'move', battlers: 4 } })).toBe(true);
  });

  it('nor in the menus that use it, nor where the player made it X', () => {
    expect([at({ app: 'bag' }), at({ app: 'evolution' }), at({ app: 'naming' }), at({ app: 'journal' })]).toEqual([true, true, false, false]);
    expect(at({ app: 'bag', buttonMode: 1 })).toBe(false);
    expect(at({ battle: { kind: 'command', battlers: 2 }, buttonMode: 1 })).toBe(false);
    expect(at({ script: { message: {} }, buttonMode: 1 })).toBe(true);
  });
});
