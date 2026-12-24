import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { createSuspend, otherAdventure, SUSPEND_SLOT } from './suspend.ts';

/** A game whose state is its tick, saveable when `idle`. */
function fake() {
  const g = { tick: 0, idle: true, sound: true };
  const game = { canSave: () => g.idle, save: () => ({ format: 'lantern-nds-save', version: 1, savedAt: 'x', state: { tick: g.tick } }) as unknown as SaveEnvelope } as unknown as Game;
  const slots = new Map<string, string>();
  const store = {
    put: async (slot: string, save: SaveEnvelope) => void slots.set(slot, JSON.stringify(save)),
    get: async (slot: string) => slots.get(slot),
    remove: async (slot: string) => void slots.delete(slot),
  };
  let on = true;
  const check = () => {
    if (!g.sound) throw new Error('would not load');
  };
  const suspend = createSuspend({ game: () => game, store, on: () => on, slot: SUSPEND_SLOT, check });
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) {
      g.tick++;
      suspend.tick();
    }
  };
  const stored = () => (slots.has(SUSPEND_SLOT) ? (JSON.parse(slots.get(SUSPEND_SLOT)!) as { state: { tick: number } }).state.tick : null);
  return { g, suspend, tick, stored, slots, off: () => (on = false) };
}
const save = (tick: number) => JSON.stringify({ state: { tick } });

describe('the suspend point (OpenSinnoh)', () => {
  it('a hide keeps the game now when it can be saved, else its last idle moment', async () => {
    const f = fake();
    f.tick(100);
    await f.suspend.hide();
    expect(f.stored()).toBe(100);
    // Busy at the hide (a menu, a battle): the last idle moment, kept every 90 ticks.
    f.tick(30);
    f.g.idle = false;
    f.tick(200);
    await f.suspend.hide();
    expect(f.stored()).toBe(91);
  });

  it('CONTINUE takes it only when it is newer than the save, or there is no save; a load clears it', async () => {
    const f = fake();
    f.tick(50);
    await f.suspend.hide();
    expect(await f.suspend.pick(save(40))).toBe(f.slots.get(SUSPEND_SLOT));
    expect(await f.suspend.pick(save(60))).toBe(save(60));
    expect(await f.suspend.pick(undefined)).toBe(f.slots.get(SUSPEND_SLOT));
    await f.suspend.loaded();
    expect(f.stored()).toBeNull();
    expect(await f.suspend.pick(save(40))).toBe(save(40));
    expect(await f.suspend.pick(undefined)).toBeUndefined();
  });

  it('off in Options: nothing is kept', async () => {
    const f = fake();
    f.off();
    f.tick(100);
    await f.suspend.hide();
    expect(f.stored()).toBeNull();
  });

  it("a new game's point wins over an older, longer save of another adventure, unless that save was written later", async () => {
    const f = fake();
    const env = (tick: number, seed: number, savedAt?: string, trainerId?: number) => JSON.stringify({ savedAt, state: { tick, seed, trainerId } });
    const pick = (point: string, save: string) => {
      f.slots.set(SUSPEND_SLOT, point);
      return f.suspend.pick(save);
    };
    const old = env(540_000, 1, '2026-12-20T10:00:00.000Z', 11);
    const fresh = env(18_000, 2, '2026-12-24T10:00:00.000Z', 22);
    expect(await pick(fresh, old)).toBe(fresh);
    // The other way round: the save was written after the point.
    expect(await pick(env(18_000, 2, '2026-12-19T10:00:00.000Z', 22), old)).toBe(old);
    // No time to go by: the point (the save stays in its slot).
    expect(await pick(env(18_000, 2), old)).toBe(env(18_000, 2));
    // One adventure: play ticks decide, whatever the clock said, and a save from before trainer IDs is the same one.
    const earlier = env(500_000, 1, '2026-12-24T10:00:00.000Z', 11);
    expect(await pick(earlier, old)).toBe(old);
    const longer = env(600_000, 1, '2026-12-01T10:00:00.000Z', 11);
    expect(await pick(longer, env(540_000, 1, '2026-12-20T10:00:00.000Z'))).toBe(longer);
    // An unreadable one loses.
    expect(await pick('{', old)).toBe(old);
    expect(await pick(fresh, '{')).toBe(fresh);
    expect(otherAdventure(fresh, old)).toBe(true);
    expect(otherAdventure(longer, old)).toBe(false);
  });

  it('a point that would not load is not written over a good one', async () => {
    const f = fake();
    f.tick(100);
    await f.suspend.hide();
    f.tick(10);
    f.g.sound = false;
    await expect(f.suspend.hide()).rejects.toThrow('would not load');
    expect(f.stored()).toBe(100);
  });

  it('a reload the player must make keeps the moment even when it is off, and says whether there was one', async () => {
    const f = fake();
    f.off();
    f.g.idle = false;
    expect(await f.suspend.keep()).toBe(false);
    f.g.idle = true;
    f.tick(100);
    f.g.idle = false;
    expect(await f.suspend.keep()).toBe(true);
    expect(f.stored()).toBe(91);
  });
});
