import { describe, expect, it } from 'vitest';
import type { PokemonSpriteAnim } from '@opensinnoh/contracts';
import { PokemonAnimPlayer } from './pokemon-anim.ts';

const still: PokemonSpriteAnim = { frames: [], animation: 0, startDelay: 0, cryDelay: 0 };
const END = 0;
const WAIT = 1;
const WAIT_TRANSFORM = 24;
const player = (code: number[], anim: Partial<PokemonSpriteAnim> = {}, flip = false) => new PokemonAnimPlayer({ ...still, ...anim }, [code], flip);
/** The view after each tick until it is done. */
function views(p: PokemonAnimPlayer) {
  const out = [];
  while (!p.done) {
    p.tick();
    out.push(p.view);
    if (out.length > 1000) throw new Error('never ends');
  }
  return out;
}
const REST = { frame: 0, dx: 0, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 0, fade: null };

describe("a Pokémon's entrance", () => {
  it('steps through the frame table, each row a tick longer than its wait, and ends on the first picture', () => {
    const p = player([END], { frames: [{ frame: 1, ticks: 2, dx: 3, dy: 9 }, { frame: 0, ticks: 0, dx: -1, dy: 0 }, { frame: 1, ticks: 1, dx: 0, dy: 0 }] });
    expect(p.view).toMatchObject({ frame: 1, dx: 3, dy: 0 });
    expect(views(p).map((v) => [v.frame, v.dx])).toEqual([[1, 3], [1, 3], [0, -1], [1, 0], [1, 0], [0, 0]]);
  });

  it('waits its start delay, moves evenly, and the wait goes on through the last tick', () => {
    // LinearEven, set, no delay, offset x, 9 px over 3 ticks.
    const code = [29, 24, 0, 35, 9, 3, WAIT_TRANSFORM, END];
    const p = player(code, { startDelay: 2 });
    expect(views(p).map((v) => v.dx)).toEqual([0, 0, 3, 6, 9, 0]);
    expect(p.view).toEqual(REST);
    // A mirrored picture moves the other way.
    expect(views(player(code, {}, true)).map((v) => v.dx)).toEqual([-3, -6, -9, 0]);
  });

  it('swings on a curve and keeps its feet down while it is squashed', () => {
    // SetYNormalization (shrunk); CurveEven, set, no delay, −sin, scale y, 64, half a turn, from 0, 2 ticks.
    const v = views(player([25, 27, 27, 24, 0, 32, 38, 64, 32768, 0, 2, WAIT_TRANSFORM, END]));
    expect(v.map((x) => [x.scaleY, x.dy])).toEqual([[192 / 256, 8], [1, 0], [1, 0]]);
  });

  it('counts, compares and loops', () => {
    // var 0 = 5; three times: var 0 += 2, over 8 → 1, offset x = var 0, apply, wait.
    const code = [4, 0, 5, 11, 3, 6, 0, 18, 0, 2, 3, 20, 0, 8, 16, 20, 0, 1, 23, 0, 10, 21, WAIT, 12, END];
    expect(views(player(code)).map((v) => v.dx)).toEqual([7, 1, 3, 0]);
  });

  it('moves by a growing speed up to a bound', () => {
    // LinearBounded, set, no delay, offset y, speed −1, growth −1, down to −5.
    expect(views(player([30, 24, 0, 36, -1, -1, -5, WAIT_TRANSFORM, END])).map((v) => v.dy)).toEqual([-1, -3, -5, 0]);
  });

  it('tints the picture and waits for the tint', () => {
    // Fade 0 → 2 of 16 toward red, WaitFade.
    const v = views(player([32, 0, 2, 0, 31, 33, END]));
    expect(v.map((x) => x.fade?.amount ?? 0)).toEqual([0, 1, 2, 2]);
    expect(v[1]!.fade).toEqual({ color: 31, amount: 1 });
  });

  it('turns about a pivot', () => {
    // UpdateSpriteAttribute pivot x = −20; UpdateAttribute rotation = a quarter; apply; wait.
    const [turned] = views(player([15, 10, 20, -20, 22, 20, 14, 20, 16384, 22, 22, WAIT, END]));
    expect(turned).toMatchObject({ rotation: 0.25, pivotX: -20 });
  });

  it('says what it cannot run', () => {
    expect(() => views(player([13, 0, 0, END]))).toThrow('command 13');
    expect(() => player([END], { animation: 7 })).toThrow('script 7');
  });
});
