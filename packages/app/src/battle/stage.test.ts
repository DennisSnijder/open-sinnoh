import { describe, expect, it } from 'vitest';
import { portraitStage, side } from './stage.ts';

/** The battlers' centres (scene.ts POS, DOUBLES_POS) by side; their pictures are 80 px square. */
const SPOTS = {
  single: { foe: [[192, 50]], own: [[64, 112]] },
  double: { foe: [[216, 50], [176, 42]], own: [[40, 112], [80, 120]] },
} as const;
/** The views (CSS px, the canvas without the touch controls' strip): phones with and without controls, tablets. */
const VIEWS = [
  [390, 632, 3],
  [390, 844, 3],
  [375, 455, 2],
  [375, 667, 2],
  [360, 588, 3],
  [412, 703, 2.625],
  [430, 932, 3],
  [820, 968, 2],
  [820, 1180, 2],
  [768, 1024, 1],
] as const;

describe('portraitStage', () => {
  for (const [w, h, dpr] of VIEWS)
    for (const doubles of [false, true])
      it(`${w}×${h} @${dpr}${doubles ? ' doubles' : ''}: the battlers and boxes are in the view, the foe over the player, no row bare`, () => {
        const W = Math.round(w * dpr);
        const H = Math.round(h * dpr);
        const s = portraitStage(W, H, dpr, doubles, { top: 0, bottom: 0 });
        const { frame, back, boxes, text, levelUp, deck } = s;
        for (const v of [frame.x, frame.y, frame.k, back.x, back.y, back.kx, back.ky, text.x, text.y, text.k, boxes.enemy.y, boxes.player.x]) expect(Number.isInteger(v)).toBe(true);
        // The deck rests on the bottom, room for three rows of buttons.
        expect(deck.y + deck.height).toBe(H);
        expect(deck.height / dpr).toBeGreaterThanOrEqual(168);
        // On a phone, at least the scale at which the whole DS screen fits the width.
        if (w < 700) expect(frame.k).toBeGreaterThanOrEqual(Math.floor(W / 256));
        const at = ([x, y]: readonly [number, number]) => ({ x: frame.x + s.shift(x, y).x + x * frame.k, y: frame.y + s.shift(x, y).y + y * frame.k });
        const spots = SPOTS[doubles ? 'double' : 'single'];
        const half = 40 * frame.k;
        for (const p of [...spots.foe, ...spots.own]) {
          const c = at(p as readonly [number, number]);
          expect(c.x - half, 'left edge').toBeGreaterThanOrEqual(0);
          expect(c.x + half, 'right edge').toBeLessThanOrEqual(W);
        }
        const foe = at(spots.foe[0]);
        const own = at(spots.own[0]);
        // Never closer than on the DS, and the player's Pokémon where the DS has it over the textbox's row.
        expect(own.y - foe.y).toBeGreaterThanOrEqual(62 * frame.k);
        expect(own.y).toBe(deck.y - 32 * frame.k);
        // The backgrounds pass behind both battlers at the DS's rows.
        expect(Math.abs(back.y + 50 * back.ky - foe.y)).toBeLessThanOrEqual(1);
        expect(back.y + 112 * back.ky).toBe(own.y);
        expect(boxes.enemy.y).toBeGreaterThanOrEqual(0);
        // The player's lowest box ends at DS row 144 in singles and 148 in doubles, and bobs a row: clear of the deck.
        expect(boxes.player.y + (doubles ? 149 : 144) * boxes.player.k).toBeLessThanOrEqual(deck.y);
        expect(boxes.player.x + 256 * boxes.player.k).toBeLessThanOrEqual(W);
        // The level-up box, at the DS screen's right edge, is whole in the view; where the DS's width fits, it is the text's.
        expect(levelUp.x + 256 * levelUp.k).toBeLessThanOrEqual(W);
        if (W >= 256 * text.k) expect(levelUp).toEqual(text);
      });

  it('runs the backdrop under the notch and keeps the foe, its box and the deck clear of the insets', () => {
    const H = 844 * 3;
    const s = portraitStage(1170, H, 3, false, { top: 47, bottom: 34 });
    expect(s.deck.y + s.deck.height).toBe(H - 34 * 3);
    expect(s.boxes.enemy.y).toBeGreaterThanOrEqual(47 * 3);
    // The foe's 80 px picture under the HUD's buttons, which are under the notch.
    expect(s.frame.y + s.shift(192, 50).y + 20 * s.frame.k).toBeGreaterThanOrEqual((47 + 52) * 3 - 1);
  });

  for (const [w, h, dpr] of VIEWS)
    for (const doubles of [false, true])
      it(`${w}×${h} @${dpr}${doubles ? ' doubles' : ''}: a trainer who comes back to speak is whole in the view, and gone when it has left`, () => {
        const W = Math.round(w * dpr);
        const s = portraitStage(W, Math.round(h * dpr), dpr, doubles, { top: 0, bottom: 0 });
        // Drawn at its battler's spot (scene.ts trainerSpots), from DS x 336 to 224 to speak, and gone past 296.
        const spot = SPOTS[doubles ? 'double' : 'single'].foe[0];
        const at = (x: number) => s.frame.x + s.shift(spot[0], spot[1]).x + x * s.frame.k;
        const left = (x: number) => at(x - s.speaker(x) - 40);
        expect(left(224), 'left edge').toBeGreaterThanOrEqual(0);
        expect(left(224) + 80 * s.frame.k, 'right edge').toBeLessThanOrEqual(W);
        for (const x of [296, 336]) expect(left(x), `at ${x}`).toBeGreaterThanOrEqual(Math.min(W, at(256)));
        // It only ever moves one way.
        for (let x = 224; x < 336; x += 5) expect(left(x + 5)).toBeGreaterThan(left(x));
        // Where the DS has it, or at the view's edge.
        expect(s.speaker(224)).toBe(Math.max(0, Math.ceil((at(264) - W) / s.frame.k)));
      });

  it('moves a thing at a battler with it, and nothing jumps between the two', () => {
    const s = portraitStage(1170, 1896, 3, false, { top: 0, bottom: 0 });
    const foe = s.shift(192, 50);
    const own = s.shift(64, 112);
    expect(own.y).toBeCloseTo(0);
    expect(foe.y).toBeLessThan(0);
    // An impact's particles around either battler keep their places about it.
    for (const [dx, dy] of [[-24, 0], [16, -24], [24, 16], [0, 24]] as const) {
      expect(Math.abs(s.shift(192 + dx, 50 + dy).y - foe.y)).toBeLessThanOrEqual(-foe.y * 0.12);
      expect(Math.abs(s.shift(64 + dx, 112 + dy).y - own.y)).toBeLessThanOrEqual(-foe.y * 0.12);
    }
    // What lies at the foe's feet, or bursts under it, is the foe's; over the player's Pokémon the stage's upper part is as far up.
    for (const [x, y] of [[188, 78], [188, 115], [229, 115], [188, -9], [68, -40]] as const) expect(s.shift(x, y).y, `${x}, ${y}`).toBeLessThanOrEqual(foe.y * 0.97);
    for (const [x, y] of [[68, 134], [90, 119], [40, 112], [80, 120]] as const) expect(s.shift(x, y).y, `${x}, ${y}`).toBeGreaterThanOrEqual(foe.y * 0.08);
    // A shower keeps to its rows: its lowest drops reach the deck on both sides.
    for (const x of [40, 128, 200]) {
      expect(s.spread(x, 140).y).toBeGreaterThanOrEqual(foe.y * 0.2);
      expect(s.spread(x, 0).y).toBeLessThanOrEqual(foe.y * 0.9);
    }
    // A projectile's way across: each step on is a step up and right, with no jump.
    let last = side(64, 112);
    for (let t = 1; t <= 32; t++) {
      const now = side(64 + 4 * t, 112 - (62 * t) / 32);
      expect(now).toBeGreaterThanOrEqual(last);
      expect(now - last).toBeLessThan(0.1);
      last = now;
    }
    expect(last).toBeGreaterThan(0.95);
  });

  it('what is aimed at no battler: down to the textbox on the DS is down to the deck, the foe’s row goes with the foe', () => {
    const s = portraitStage(1170, 2532, 3, false, { top: 0, bottom: 0 });
    expect([s.rise(144), s.rise(190)].map(Math.abs)).toEqual([0, 0]);
    expect(s.rise(50)).toBe(s.shift(192, 50).y);
    expect(s.rise(0)).toBeLessThan(s.rise(50));
  });
});
