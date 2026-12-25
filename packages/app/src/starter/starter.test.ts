import { describe, expect, it } from 'vitest';
import { answerAt, starterLayout } from './layout.ts';
import { colourLines } from './text.ts';

describe('starter scene words', () => {
  it('splits markup into lines of colour runs', () => {
    expect(colourLines('{color 2}Penguin Pokémon{color 0} {color 2}PIPLUP{color 0}!\nIs this Pokémon the one for you?')).toEqual([
      [
        { text: 'Penguin Pokémon', color: 2 },
        { text: ' ', color: 0 },
        { text: 'PIPLUP', color: 2 },
        { text: '!', color: 0 },
      ],
      [{ text: 'Is this Pokémon the one for you?', color: 0 }],
    ]);
    expect(colourLines('Look!\nThere is one!{clear}')).toEqual([[{ text: 'Look!', color: 0 }], [{ text: 'There is one!', color: 0 }]]);
  });
});

describe('starter scene layout', () => {
  it.each([
    [1280, 720, 1],
    [1920, 1080, 2],
    [844, 390, 3],
    [390, 696, 3],
    [390, 844, 3],
    [768, 1024, 2],
  ])('%i×%i: the case in the middle, everything on screen, crisp', (w, h, dpr) => {
    const l = starterLayout(w, h, dpr);
    expect(Number.isInteger(l.u * dpr) && Number.isInteger(l.preview.k * dpr)).toBe(true);
    expect(Math.abs(l.ds.x + l.ds.width / 2 - w / 2)).toBeLessThanOrEqual(1);
    // The open lid's rim (54 DS px over the DS view), the windows with their 8 px frames, the disc.
    expect(l.ds.y).toBeGreaterThanOrEqual(54 * l.u - 1);
    for (const r of [l.message, l.yesNo]) {
      expect(r.x - 8 * l.u).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width + 8 * l.u).toBeLessThanOrEqual(w);
      expect(r.y + r.height + 8 * l.u).toBeLessThanOrEqual(h + 1);
    }
    expect(l.preview.y - 48 * l.preview.k).toBeGreaterThanOrEqual(0);
    // The disc stays off the balls (their tops at 88 DS px) and the YES/NO window.
    expect(l.preview.y + 48 * l.preview.k).toBeLessThanOrEqual(l.yesNo.y + 1);
    if (w === 1280) expect(l.u).toBe(3);
  });

  it('YES and NO each take a tap as large as a finger', () => {
    const l = starterLayout(390, 844, 3);
    const x = l.yesNo.x + 10;
    const middle = l.yesNo.y + l.yesNo.height / 2;
    expect([middle - 43, middle - 1, middle + 1, middle + 43].map((y) => answerAt(l, { x, y }))).toEqual(['yes', 'yes', 'no', 'no']);
    expect([{ x, y: middle - 60 }, { x, y: middle + 60 }, { x: l.yesNo.x - 40, y: middle }].map((p) => answerAt(l, p))).toEqual([null, null, null]);
  });
});
