import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Game, SaveMoment } from '@opensinnoh/game';
import { LEFT_KEY, otherAdventure, SUSPEND_SLOT } from './saved-game.ts';
import { createSuspend, type LeftIn } from './suspend.ts';

/** A game whose state is its tick, saveable when `idle`; `walking`, only between two of its steps. */
function fake(slots = new Map<string, string>(), from = 0) {
  const g = { tick: from, idle: true, walking: false, sound: true, busy: null as LeftIn | null, menu: false, challenge: null as SaveMoment | null };
  /** What the point goes through, in order. */
  const did: string[] = [];
  /** A moment takes two ticks to read and two to write. */
  const momentOf = (save: SaveEnvelope): SaveMoment => {
    const { savedAt, state: { tick } } = save;
    let [reads, writes] = [0, 0];
    const read = () => {
      if (reads < 2 && ++reads === 2) did.push(`read ${tick}@${g.tick}`);
      return reads === 2;
    };
    const write = () => {
      while (!read());
      if (++writes < 2) return null;
      did.push(`write ${tick}@${g.tick}`);
      if (!g.sound) throw new Error('would not load');
      return JSON.stringify(save);
    };
    return { savedAt, tick, read, write, save: () => save, text: () => write() ?? write()! };
  };
  const now = () => momentOf({ format: 'lantern-nds-save', version: 1, savedAt: 'x', state: { tick: g.tick } } as unknown as SaveEnvelope);
  const game = { canSave: () => g.idle, app: () => (g.menu ? { app: 'bag' } : null), momentOf, readMoment: () => (g.idle || (g.walking && g.tick % 8 === 0) ? now() : null), challengeMoment: () => g.challenge } as unknown as Game;
  const store = {
    change: async (texts: Readonly<Record<string, string>>) => Object.entries(texts).forEach(([slot, text]) => slots.set(slot, text)),
    get: async (slot: string) => slots.get(slot),
    remove: async (slot: string) => void slots.delete(slot),
  };
  let on = true;
  const check = () => {
    if (!g.sound) throw new Error('would not load');
  };
  const aside = async (point: string) => void (slots.set('aside', point), slots.delete(SUSPEND_SLOT));
  const suspend = createSuspend({ game: () => game, store, on: () => on, slot: SUSPEND_SLOT, busy: () => g.busy, check, aside });
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) {
      g.tick++;
      void suspend.tick();
    }
  };
  const stored = () => (slots.has(SUSPEND_SLOT) ? (JSON.parse(slots.get(SUSPEND_SLOT)!) as { state: { tick: number } }).state.tick : null);
  return { g, did, now, suspend, tick, stored, slots, store, off: () => (on = false) };
}
const save = (tick: number) => JSON.stringify({ state: { tick } });
const f500 = (slots: Map<string, string>) => (JSON.parse(slots.get(SUSPEND_SLOT)!) as SaveEnvelope).state.tick;

/** A localStorage of its own: a crash is remembered in it. */
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

describe('the suspend point (OpenSinnoh)', () => {
  it('says what leaving now would go back to', () => {
    const f = fake();
    f.g.idle = false;
    // A new game before its first moment: there is no place yet.
    expect(f.suspend.keeps()).toBe('save');
    f.g.idle = true;
    f.tick(100);
    expect(f.suspend.keeps()).toBe('here');
    f.g.idle = false;
    f.tick(20);
    expect(f.suspend.keeps(), 'between two steps').toBe('here');
    f.g.menu = true;
    expect(f.suspend.keeps(), 'in a menu').toBe('scene');
    f.g.menu = false;
    f.g.busy = 'scene';
    expect(f.suspend.keeps()).toBe('scene');
    f.g.busy = 'battle';
    f.tick(1);
    expect(f.suspend.keeps()).toBe('battle');
    f.g.busy = 'scene';
    expect(f.suspend.keeps(), 'after the battle, no moment since').toBe('battle');
    f.off();
    expect(f.suspend.keeps()).toBe('save');
  });

  it('about once a minute of play the last idle moment is written, for a tab that is killed', () => {
    const f = fake();
    f.tick(1700);
    expect(f.stored()).toBeNull();
    f.tick(200);
    expect(f.stored()).toBe(1801);
    // Busy when the next is due (a long battle): at the first idle moment after it.
    f.g.idle = false;
    f.tick(4000);
    expect(f.stored()).toBe(1801);
    f.g.idle = true;
    f.tick(4);
    expect(f.stored()).toBe(5901);
    const off = fake();
    off.off();
    off.tick(4000);
    expect(off.stored()).toBeNull();
  });

  it('tells a CONTINUE that it goes on from before the battle or the scene the player left in, and only then', async () => {
    const leftIn = async (play: (f: ReturnType<typeof fake>) => void) => {
      const f = fake();
      f.tick(200);
      play(f);
      await f.suspend.hide();
      const next = fake(f.slots);
      await next.suspend.loaded(JSON.parse((await next.suspend.pick(save(1)))!) as SaveEnvelope, true);
      const before = next.suspend.before();
      await next.suspend.hide();
      return before;
    };
    const busy = (f: ReturnType<typeof fake>, what: LeftIn | null, ticks: number) => {
      Object.assign(f.g, { idle: false, busy: what });
      f.tick(ticks);
    };
    expect(await leftIn((f) => busy(f, 'battle', 5))).toBe('battle');
    // The words after a battle still go on from before it.
    expect(await leftIn((f) => (busy(f, 'battle', 600), busy(f, 'scene', 5)))).toBe('battle');
    expect(await leftIn((f) => busy(f, 'scene', 600))).toBe('scene');
    // A sign just opened, a step, a menu, the idle field.
    expect(await leftIn((f) => busy(f, 'scene', 30))).toBeNull();
    expect(await leftIn((f) => busy(f, null, 900))).toBeNull();
    expect(await leftIn(() => {})).toBeNull();
  });

  it('forgets it once a later point is in the slot, or the game goes on from the save', async () => {
    const f = fake();
    f.tick(200);
    Object.assign(f.g, { idle: false, busy: 'battle' });
    f.tick(300);
    await f.suspend.hide();
    const old = JSON.parse(f.slots.get(SUSPEND_SLOT)!) as SaveEnvelope;
    // Played on, and the tab was killed: the minute's point is the newer one, and the note is of the old.
    Object.assign(f.g, { idle: true, busy: null });
    f.tick(2000);
    const next = fake(f.slots);
    await next.suspend.loaded(JSON.parse(f.slots.get(SUSPEND_SLOT)!) as SaveEnvelope, true);
    expect(next.suspend.before()).toBeNull();
    await next.suspend.loaded(old, false);
    expect(next.suspend.before()).toBeNull();
  });

  it('reads, checks and writes a little each tick, the moment it began with; writes only the minute\'s', () => {
    const f = fake();
    f.tick(1801);
    // The first at once, the next ones over two ticks.
    expect(f.did.slice(0, 2)).toEqual(['read 1@1', 'read 91@92']);
    expect([f.did.at(-1), f.stored()]).toEqual(['read 1711@1712', null]);
    // Whatever the game does in between.
    f.g.idle = false;
    f.tick(1);
    expect([f.did.at(-1), f.stored()]).toEqual(['read 1801@1802', null]);
    f.tick(1);
    expect(f.stored()).toBeNull();
    f.tick(1);
    expect([f.did.at(-1), f.stored()]).toEqual(['write 1801@1804', 1801]);
    f.tick(1000);
    expect(f.did.at(-1)).toBe('write 1801@1804');
  });

  it('a minute\'s point that would not load is not written, and the next minute\'s is', async () => {
    const f = fake();
    f.tick(100);
    await f.suspend.hide();
    f.tick(1703);
    f.g.sound = false;
    f.g.tick++;
    await expect(f.suspend.tick()).rejects.toThrow('would not load');
    f.g.sound = true;
    f.tick(100);
    expect(f.stored()).toBe(100);
    f.tick(1800);
    expect(f.stored()).toBe(3601);
  });

  it("a page that hides, goes away or starts another game between them has its own point, and the one on its way goes", async () => {
    for (const steps of [0, 1, 2]) {
      const at = async () => {
        const f = fake();
        f.tick(1801 + steps);
        return f;
      };
      const hidden = await at();
      await hidden.suspend.hide();
      expect(hidden.stored()).toBe(1801 + steps);
      hidden.tick(50);
      expect(hidden.stored()).toBe(1801 + steps);
      const left = await at();
      left.suspend.leave();
      left.tick(50);
      expect(left.stored()).toBeNull();
      expect(JSON.parse(localStorage.getItem(LEFT_KEY + SUSPEND_SLOT)!)).toMatchObject({ state: { tick: 1801 + steps } });
      const loaded = await at();
      await loaded.suspend.loaded();
      loaded.tick(50);
      expect(loaded.stored()).toBeNull();
      const crashed = await at();
      expect(await crashed.suspend.crashed()).toBe(true);
      expect(crashed.stored()).toBe(1801);
    }
  });

  it('a player who walks without a pause is kept too: the moment between two steps', async () => {
    const f = fake();
    Object.assign(f.g, { idle: false, walking: true });
    f.tick(110);
    expect(JSON.parse(f.suspend.place()!)).toMatchObject({ state: { tick: 104 } });
    await f.suspend.hide();
    expect(f.stored()).toBe(104);
  });

  it('a Frontier challenge is kept as it goes, each point as soon as it is there, and never as "before the battle"', async () => {
    const f = fake();
    f.tick(200);
    Object.assign(f.g, { idle: false, busy: 'battle', challenge: f.now() });
    f.tick(3);
    expect(f.stored()).toBe(200);
    f.tick(900);
    // The battle is lost, and the page goes before the point is on its way.
    f.g.challenge = f.now();
    f.tick(1);
    f.suspend.leave();
    const next = fake(f.slots, 1200);
    await next.suspend.arrive();
    expect(next.stored()).toBe(1103);
    await next.suspend.loaded(JSON.parse((await next.suspend.pick(save(150)))!) as SaveEnvelope, true);
    expect(next.suspend.before()).toBeNull();
    // Walking about in it, the moments between are the later ones; after it there is no point of it any more.
    Object.assign(next.g, { idle: false, challenge: next.now() });
    next.tick(3);
    expect(next.stored()).toBe(1200);
    expect(next.suspend.keeps(), 'between two battles').toBe('here');
    next.g.busy = 'battle';
    expect(next.suspend.keeps(), 'a battle in it').toBe('battle');
    next.g.busy = null;
    next.g.idle = true;
    next.tick(100);
    next.g.idle = false;
    await next.suspend.hide();
    expect(next.stored()).toBeGreaterThan(1200);
    next.tick(1);
    next.g.challenge = null;
    next.tick(1);
    next.g.idle = true;
    next.tick(10);
    await next.suspend.hide();
    expect(next.stored()).toBe(next.g.tick);
  });

  it('a crash keeps the last idle moment, and nothing the crashed game says after it', async () => {
    const f = fake();
    f.tick(100);
    f.g.tick = 150;
    expect(await f.suspend.crashed()).toBe(true);
    expect(f.stored()).toBe(91);
    // Reload: the page goes away.
    await f.suspend.hide();
    expect(f.stored()).toBe(91);
  });

  it("a crash does not replace the point of the last minute with the moment just before it", async () => {
    const f = fake();
    f.tick(2500);
    await new Promise((r) => setTimeout(r)); // the minute's point is written
    expect(await f.suspend.crashed()).toBe(true);
    expect(f.stored()).toBe(1801);
  });

  it('a game that crashes before its first idle moment keeps the place CONTINUE took it from, once', async () => {
    const f = fake();
    f.g.idle = false;
    f.slots.set(SUSPEND_SLOT, save(500));
    await f.suspend.loaded(JSON.parse(save(500)) as SaveEnvelope, true);
    // It stays until this run writes its own: a phone can kill the tab while the place loads.
    expect(f.stored()).toBe(500);
    f.tick(3);
    expect(await f.suspend.crashed()).toBe(true);
    expect(f.stored()).toBe(500);
    const second = fake(f.slots);
    await second.suspend.loaded(JSON.parse(save(500)) as SaveEnvelope, true);
    expect(await second.suspend.crashed()).toBe(false);
    expect(second.stored()).toBeNull();
    // Out of the way, not gone.
    expect(f.slots.get('aside')).toBe(save(500));
  });

  it('a tab gone while the place loads keeps it; gone a second time, the place goes aside and CONTINUE is the save', async () => {
    const slots = new Map([[SUSPEND_SLOT, save(500)]]);
    const start = async () => {
      const f = fake(slots);
      f.g.idle = false;
      const picked = (await f.suspend.pick(save(40)))!;
      expect(await f.suspend.pick(save(40))).toBe(picked);
      await f.suspend.loaded(JSON.parse(picked) as SaveEnvelope, picked !== save(40));
      return picked;
    };
    expect(await start()).toBe(save(500));
    expect(await start()).toBe(save(500));
    expect(await start()).toBe(save(40));
    expect(slots.get('aside')).toBe(save(500));
  });

  it('a page left in order while the place loads is no crash', async () => {
    const slots = new Map([[SUSPEND_SLOT, save(500)]]);
    for (let i = 0; i < 4; i++) {
      const f = fake(slots);
      f.g.idle = false;
      expect(await f.suspend.pick(save(40))).toBe(slots.get(SUSPEND_SLOT));
      await f.suspend.loaded(JSON.parse(save(500)) as SaveEnvelope, true);
      await f.suspend.hide();
    }
    expect(f500(slots)).toBe(500);
  });

  it("a tab another took over from writes its moment, but never over that tab's", async () => {
    const a = fake();
    a.tick(100);
    await a.suspend.hide();
    a.tick(50);
    await a.suspend.handOver();
    expect(a.stored()).toBe(150);
    // The page reloads onto the other-tab screen: nothing more is written.
    a.tick(50);
    await a.suspend.hide();
    expect(a.stored()).toBe(150);
    // Frozen by the phone, it hears of it only when it is shown again: the other tab has played on.
    const frozen = fake(a.slots, 150);
    await frozen.suspend.loaded(JSON.parse(a.slots.get(SUSPEND_SLOT)!) as SaveEnvelope, true);
    const other = fake(a.slots, 150);
    await other.suspend.loaded(JSON.parse(a.slots.get(SUSPEND_SLOT)!) as SaveEnvelope, true);
    other.tick(5000);
    await other.suspend.hide();
    await frozen.suspend.handOver();
    expect(frozen.stored()).toBe(5150);
    // Or has cleared it (EXIT without saving).
    await other.suspend.loaded();
    const late = fake(a.slots, 150);
    late.tick(100);
    await late.suspend.hide();
    await other.suspend.loaded();
    await late.suspend.handOver();
    expect(late.stored()).toBeNull();
  });

  it('a place that crashes again within a minute goes: CONTINUE is the save, also when the page was hidden in between', async () => {
    const f = fake();
    f.tick(100);
    await f.suspend.crashed();
    const reload = () => fake(f.slots, f.g.tick);
    const second = reload();
    expect(JSON.parse((await second.suspend.pick(save(1)))!)).toMatchObject({ state: { tick: 91 } });
    await second.suspend.loaded();
    second.tick(100);
    await second.suspend.hide();
    expect(second.stored()).not.toBeNull();
    expect(await second.suspend.crashed()).toBe(false);
    expect(second.stored()).toBeNull();
    expect(await second.suspend.pick(save(1))).toBe(save(1));
    // Played for a minute since: the next crash keeps the place again.
    const third = reload();
    third.tick(1900);
    expect(await third.suspend.crashed()).toBe(true);
    expect(third.stored()).not.toBeNull();
  });

  it('a damaged point never hides the save', async () => {
    const f = fake();
    f.tick(50);
    await f.suspend.hide();
    f.g.sound = false;
    expect(await f.suspend.pick(save(40))).toBe(save(40));
    expect(f.slots.has('aside')).toBe(true);
  });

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

  it('a page that goes away leaves its point at once, for the next start to put in the slot', async () => {
    const f = fake();
    f.tick(100);
    f.suspend.leave();
    expect(f.stored()).toBeNull();
    const next = fake(f.slots);
    await next.suspend.arrive();
    expect(next.stored()).toBe(100);
    // Taken once: the slot's own point, newer by now, stays.
    next.tick(50);
    await next.suspend.loaded();
    await next.suspend.arrive();
    expect(next.stored()).toBeNull();
    // A point another tab wrote later stays; an old one does not.
    for (const [there, kept] of [[500, 500], [20, 100]] as const) {
      f.suspend.leave();
      f.slots.set(SUSPEND_SLOT, save(there));
      await next.suspend.arrive();
      expect(next.stored()).toBe(kept);
    }
  });

  it('a full disk at the start: the game opens, CONTINUE takes the place from localStorage, and it stays until this run writes one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = fake();
    f.tick(100);
    f.suspend.leave();
    const next = fake(f.slots, 100);
    const change = next.store.change;
    next.store.change = () => Promise.reject(new Error('full'));
    await next.suspend.arrive();
    expect(next.stored()).toBeNull();
    const json = (await next.suspend.pick(save(40)))!;
    expect(JSON.parse(json)).toMatchObject({ state: { tick: 100 } });
    await next.suspend.loaded(JSON.parse(json) as SaveEnvelope, true);
    // The tab is killed before it wrote: the next start still has it.
    const again = fake(f.slots, 100);
    expect(await again.suspend.pick(save(40))).toBe(json);
    await again.suspend.loaded(JSON.parse(json) as SaveEnvelope, true);
    next.store.change = change;
    next.tick(1900);
    await vi.waitFor(() => expect(next.stored()).toBe(1901));
    f.slots.delete(SUSPEND_SLOT);
    expect(await next.suspend.pick(save(40))).toBe(save(40));
  });

  it('a page that goes away with the point off, or after a crash, leaves nothing', async () => {
    const f = fake();
    f.tick(100);
    f.off();
    f.suspend.leave();
    const g = fake();
    g.tick(100);
    await g.suspend.crashed();
    g.slots.clear();
    g.suspend.leave();
    await g.suspend.arrive();
    expect(g.stored()).toBeNull();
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
    // It takes the slot's next point with it, so it is kept.
    expect(f.slots.get('aside')).toBe(env(18_000, 2, '2026-12-19T10:00:00.000Z', 22));
    // One adventure: more play, or play from after the save (an older file imported in play, and played on) is where the
    // player is. A save from before trainer IDs is the same adventure's.
    const earlier = env(500_000, 1, '2026-12-24T10:00:00.000Z', 11);
    expect(await pick(earlier, old)).toBe(earlier);
    f.slots.delete('aside');
    expect(await pick(env(500_000, 1, '2026-12-19T10:00:00.000Z', 11), old)).toBe(old);
    expect(f.slots.has('aside')).toBe(false);
    const longer = env(600_000, 1, '2026-12-01T10:00:00.000Z', 11);
    expect(await pick(longer, env(540_000, 1, '2026-12-20T10:00:00.000Z'))).toBe(longer);
    // An unreadable one loses, and is kept.
    expect(await pick('{', old)).toBe(old);
    expect(f.slots.get('aside')).toBe('{');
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
