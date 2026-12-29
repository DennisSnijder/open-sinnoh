import { describe, expect, it } from 'vitest';
import { marksOf, textFromSave } from './film/camera.ts';
import { blank, difference, differs, fold, oddFrames, pairs, sheetLayout, summary, type Frame, type Picture } from './film/frames.ts';
import { parseFilmArgs } from './film/options.ts';

const WIDTH = 16;
const HEIGHT = 10;
/** A generated picture: `at` gives the grey of each pixel, or null where the controls are. */
const picture = (at: (x: number, y: number) => number | null): Picture => ({
  width: WIDTH,
  height: HEIGHT,
  pixels: Array.from({ length: WIDTH * HEIGHT }, (_, i) => at(i % WIDTH, Math.floor(i / WIDTH))).flatMap((v) => (v === null ? [0, 0, 0, 0] : [v, v, v, 255])),
});
const plain = (grey: number) => picture(() => grey);
/** A bright square on grey, `x` pixels in: a thing that moves. */
const square = (x: number) => picture((px, py) => (px >= x && px < x + 3 && py > 2 && py < 6 ? 230 : 90));

/** A film of these pictures from tick 100; the same picture has the same hash. */
const filmOf = (pictures: readonly Picture[]): Frame[] => pictures.map((p, i) => ({ tick: 100 + i, hash: String(p.pixels), file: `${100 + i}.png` }));
/** What the detector names in a film of these pictures. */
const odd = (pictures: readonly Picture[]) => {
  const runs = fold(filmOf(pictures), (f) => f.hash);
  return oddFrames(runs, runs.map((r) => pictures[r.frame.tick - 100]!));
};

describe('folding', () => {
  it('folds identical frames in a row into the first, with a count', () => {
    const runs = fold(filmOf([plain(9), plain(9), plain(9), square(1), plain(9)]), (f) => f.hash);
    expect(runs.map((r) => [r.frame.tick, r.count])).toEqual([[100, 3], [103, 1], [104, 1]]);
  });

  it('folds nothing out of no frames', () => expect(fold([], String)).toEqual([]));
});

describe('the single-frame check', () => {
  it('measures the mean difference per channel', () => {
    expect(difference(plain(10), plain(10))).toBe(0);
    expect(difference(plain(10), plain(40))).toBe(30);
    expect(() => difference(plain(0), { width: 1, height: 1, pixels: [0, 0, 0, 255] })).toThrow('pictures of 16x10 and 1x1');
  });

  it('names one frame unlike both neighbours that resemble each other', () => {
    expect(odd([square(2), square(3), plain(200), square(4), square(5)])).toEqual([{ tick: 102, why: expect.stringMatching(/^unlike both neighbours \(\d+ of 255\)$/) as string }]);
  });

  it('names a frame that is fully black or white', () => {
    expect(odd([square(2), plain(0), square(9)])).toEqual([{ tick: 101, why: 'fully black' }]);
    expect(odd([plain(60), plain(255), plain(180)])).toEqual([{ tick: 101, why: 'fully white' }]);
  });

  it('looks for black beside the on-screen controls', () => {
    const over = (grey: number) => picture((x, y) => (y > 7 || (x > 12 && y < 2) ? null : grey));
    expect(blank(over(0))).toBe('black');
    expect(blank(over(255))).toBe('white');
    expect(blank(picture((x) => (x === 5 ? 60 : 0)))).toBeNull();
  });

  it('leaves alone what moves, cuts, fades, stays or stands at the ends', () => {
    expect(odd([0, 1, 2, 3, 4, 5].map(square))).toEqual([]);
    expect(odd([plain(20), plain(20), plain(220), plain(221)])).toEqual([]); // a cut
    expect(odd([150, 100, 50, 0, 0, 0, 50, 100].map(plain))).toEqual([]); // a fade that stays black
    expect(odd([plain(100), plain(200), plain(200), plain(100)])).toEqual([]); // two ticks
    expect(odd([plain(0), plain(100), plain(255)])).toEqual([]);
  });
});

describe('comparing two films', () => {
  it('pairs the frames from the first mark and says which differ', () => {
    const here = filmOf([plain(1), plain(2), plain(3)]);
    const there = filmOf([plain(1), plain(9)]).map((f) => ({ ...f, tick: f.tick + 7 }));
    const both = pairs(here, there);
    expect(both.map(([a, b]) => [a?.tick, b?.tick])).toEqual([[100, 107], [101, 108], [102, undefined]]);
    expect(both.map(differs)).toEqual([false, true, true]);
  });
});

describe('the sheet', () => {
  it('fits every frame on a canvas the browser can draw', () => {
    for (const [cells, across, size] of [[1, 1, { width: 1280, height: 800 }], [36, 1, { width: 390, height: 844 }], [6000, 2, { width: 1180, height: 820 }]] as const) {
      const l = sheetLayout(cells, across, size);
      expect(Math.max(l.sheet.width, l.sheet.height)).toBeLessThanOrEqual(16_000);
      expect(l.columns * Math.floor(l.sheet.height / l.cell.height)).toBeGreaterThanOrEqual(cells);
      expect(l.width / l.height).toBeCloseTo(size.width / size.height, 1);
    }
  });
});

describe('the summary', () => {
  const report = { title: 'a door', frames: filmOf([plain(1), plain(1), plain(2)]), pageErrors: [], consoleErrors: ['404', '404'], odd: [{ tick: 101, why: 'fully black' }] };
  it('counts the ticks, the errors and the suspicious frames', () => {
    expect(summary(report).split('\n')).toEqual(['a door', '  ticks filmed: 3 (100 to 102), 2 after folding identical ones', '  page errors: none', '  console errors: 2', '    404 (2 times)', '  suspicious single frames: 1', '    tick 101: fully black']);
  });
  it('names the stills', () => expect(summary({ ...report, frames: report.frames.slice(0, 2), shots: ['before', 'after'] })).toContain('stills: before (tick 100), after (tick 101)'));
});

describe('the options', () => {
  it('films the desktop in the DS look with the original menus', () =>
    expect(parseFilmArgs(['a.replay'])).toEqual({ replay: 'a.replay', views: ['desktop'], look: 'ds', angled: false, menus: 'original', shot: false, video: false }));

  it('reads every option, and several views once each', () => {
    const args = '--view phone --view tablet-side --view phone --look cinematic --angled --menus modern --from cp4:2 --video --compare HEAD~1 --out /tmp/x --port 5199 a.replay';
    expect(parseFilmArgs(args.split(' '))).toEqual({ replay: 'a.replay', views: ['phone', 'tablet-side'], look: 'cinematic', angled: true, menus: 'modern', from: 'cp4:2', shot: false, video: true, compare: 'HEAD~1', out: '/tmp/x', port: 5199 });
  });

  it.each([
    ['', 'which replay file?'],
    ['a.replay b.replay', 'one replay file at a time'],
    ['a.replay --view watch', '--view watch: expected desktop, phone, phone-side, tablet, tablet-side'],
    ['a.replay --look 3d', '--look 3d: expected ds, subtle, cinematic'],
    ['a.replay --menus new', '--menus new: expected original, modern'],
    ['a.replay --port high', '--port high: expected a port'],
    ['a.replay --shot --video', '--video needs a film'],
    ['a.replay --compare=--force', '--compare --force: expected a git ref'],
    ['a.replay --slow', '--slow'],
  ])('refuses "%s"', (args, message) => expect(() => parseFilmArgs(args.split(' ').filter(Boolean))).toThrow(message));
});

describe('the marks', () => {
  const film = 'until idle\n+0 screenshot film-start\n+5 screenshot between\n+0 screenshot film-end\n';
  it("are the replay's own screenshot lines", () => {
    expect(marksOf(film, false)).toEqual(['film-start', 'film-end']);
    expect(marksOf(film, true)).toEqual(['film-start', 'between', 'film-end']);
  });
  it('are asked for when they are missing or the wrong way round', () => {
    expect(() => marksOf('+0 screenshot film-start\n', false)).toThrow('it needs one of each, in that order');
    expect(() => marksOf('+0 screenshot film-end\n+0 screenshot film-start\n', false)).toThrow('it needs one of each, in that order');
    expect(() => marksOf('until idle\n', true)).toThrow('the replay has none');
  });
  it('--from takes the place of the `from` line and the reload after it', () =>
    expect(textFromSave('# door\nfrom cp4.replay\n+0 reload\nuntil idle\n+0 reload\n')).toBe('# door\n#\n#\nuntil idle\n+0 reload\n'));
});
