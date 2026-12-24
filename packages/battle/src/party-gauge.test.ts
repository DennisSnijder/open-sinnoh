import { describe, expect, it } from 'vitest';
import { PartyGauge, type PartyGaugeInput } from './party-gauge.ts';

const SLOTS: PartyGaugeInput['slots'] = ['alive', 'fainted', 'status', 'none', 'none', 'none'];
/** Ticks until it rests; `each` after every tick. */
function rest(g: PartyGauge, each?: () => void): number {
  let n = 0;
  while (g.busy) {
    g.tick();
    n++;
    each?.();
    if (n > 500) throw new Error('never rests');
  }
  return n;
}
const xs = (g: PartyGauge) => g.view.sprites.map((s) => s.x);

describe('party gauge', () => {
  it("a battle's start: the arrow, then the balls one by one past their places, and all back together", () => {
    const heard: number[] = [];
    const g = new PartyGauge({ side: 'player', type: 'start', slots: SLOTS, sound: (n) => heard.push(n) });
    expect(xs(g)).toEqual([352, 276, 276, 276, 276, 276, 276]);
    expect(heard).toEqual([1809]);
    for (let i = 0; i < 6; i++) g.tick();
    // The first ball waits five ticks behind the arrow, the next three more each.
    expect(xs(g).slice(0, 3)).toEqual([244, 258, 276]);
    const seen: number[][] = [];
    rest(g, () => seen.push(xs(g).slice(1)));
    // Rolled in as far as 15 px apart, then back to 16.
    expect(seen).toContainEqual([156, 171, 186, 201, 216, 231]);
    expect(xs(g)).toEqual([224, 162, 178, 194, 210, 226, 242]);
    expect(g.view.sprites.map((s) => s.y)).toEqual([120, 114, 114, 114, 114, 114, 114]);
    // They end on the other roll's still picture: alive, fainted, status, empty.
    expect(g.view.sprites.map((s) => [s.anim, s.tick])).toEqual([[8, 0], [0, 0], [2, 0], [1, 0], [6, 0], [6, 0], [6, 0]]);
    expect(heard).toEqual([1809, 1810, 1810, 1810, 1811, 1811, 1811]);
  });

  it('goes on across the screen as it fades', () => {
    const g = new PartyGauge({ side: 'player', type: 'start', slots: SLOTS });
    rest(g);
    g.hide();
    for (let i = 0; i < 5; i++) g.tick();
    expect(g.view.alpha).toBe(15 / 16);
    expect(xs(g).slice(0, 3)).toEqual([220, 150, 178]);
    const n = rest(g);
    expect(5 + n).toBe(21);
    expect(g.gone).toBe(true);
    expect(g.view.alpha).toBe(0);
  });

  it("the enemy's comes from the left with its own pictures and no ball sounds", () => {
    const heard: number[] = [];
    const g = new PartyGauge({ side: 'enemy', type: 'start', slots: SLOTS, sound: (n) => heard.push(n) });
    expect(g.view.sprites.map((s) => s.anim)).toEqual([7, 0, 2, 1, 6, 6, 6]);
    rest(g);
    expect(xs(g)).toEqual([32, 94, 78, 62, 46, 30, 14]);
    expect(g.view.sprites.map((s) => s.anim)).toEqual([7, 3, 5, 4, 6, 6, 6]);
    expect(heard).toEqual([1809]);
  });

  it('a switch: the balls come with the arrow, still, and the row fades where it is', () => {
    const g = new PartyGauge({ side: 'enemy', type: 'switch', slots: SLOTS, high: true });
    g.tick();
    expect(xs(g)).toEqual([-78, -2, -2, -2, -2, -2, -2]);
    expect(rest(g)).toBeLessThan(10);
    const at = g.view.sprites;
    expect(at.map((s) => s.x)).toEqual([32, 94, 78, 62, 46, 30, 14]);
    expect(at.map((s) => s.y)).toEqual([20, 14, 14, 14, 14, 14, 14]);
    expect(at.every((s) => s.tick === 0)).toBe(true);
    g.hide();
    g.tick();
    expect(g.view).toEqual({ side: 'enemy', sprites: at, alpha: 15 / 16 });
    expect(rest(g)).toBe(16);
    expect(g.gone).toBe(true);
  });
});
