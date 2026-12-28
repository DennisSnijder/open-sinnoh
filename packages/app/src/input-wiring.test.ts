/** Where Start does nothing, so that Enter is A (input-wiring.ts). */
import { describe, expect, it } from 'vitest';
import { startIsIdle } from './input-wiring.ts';

type Where = Parameters<typeof startIsIdle>[0];

describe('Start does nothing', () => {
  const idle = { running: false, message: null as object | null };
  const at = (o: { app?: string; battle?: { kind: string | null; battlers: number }; script?: Partial<typeof idle>; buttonMode?: number } = {}) =>
    startIsIdle({
      app: () => (o.app ? { app: o.app } : null),
      inBattle: () => !!o.battle,
      battle: o.battle ? { view: () => ({ prompt: o.battle!.kind ? { kind: o.battle!.kind } : null, battlers: Array(o.battle!.battlers) }) } : null,
      scripts: { running: () => o.script?.running ?? false, view: () => ({ panel: { kind: 'idle' }, message: o.script?.message ?? null, yesNo: null, menu: null }) },
      state: { options: { buttonMode: o.buttonMode ?? 0 } },
    } as unknown as Where);

  it("in a script's message and in a battle, not in the field, whose menu it opens", () => {
    expect(at()).toBe(false);
    expect(at({ script: { message: {} } })).toBe(true);
    expect(at({ script: { running: true } })).toBe(true);
    expect(at({ battle: { kind: null, battlers: 2 } })).toBe(true);
    expect(at({ battle: { kind: 'command', battlers: 2 } })).toBe(true);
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
