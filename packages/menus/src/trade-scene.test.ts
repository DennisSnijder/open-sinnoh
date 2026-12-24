import type { TradeView } from '@opensinnoh/contracts';
import { describe, expect, it } from 'vitest';
import { TradeScene } from './trade-scene.ts';

type Frame = ReturnType<TradeScene['view']> & { at: number };

/** The whole scene, a frame a tick, with its cues as they came. */
function play() {
  const cues: [string, string | number | null][] = [];
  let phase: TradeView['phase'] = 'send';
  const cue = (name: string) => (v: string | number | null) => void cues.push([phase, v === null ? `${name} off` : `${name} ${v}`]);
  const scene = new TradeScene({ se: cue('se'), message: cue('message'), cry: cue('cry'), fanfare: () => cue('fanfare')(1), fanfarePlaying: () => false });
  const frames: Frame[] = [];
  for (let at = 0; !scene.tick(); at++) {
    if (at > 5000) throw new Error('the trade scene does not end');
    frames.push({ at, ...scene.view() });
    phase = scene.phase;
  }
  return { frames, cues, of: (p: TradeView['phase']) => frames.filter((f) => f.phase === p) };
}

const { frames, cues, of } = play();

describe('the trade scene', () => {
  it('runs its seven phases in order, the sent ball crossing the sky before the wormhole', () => {
    expect([...new Set(frames.map((f) => f.phase))]).toEqual(['send', 'tube', 'flyby', 'wormhole', 'arrive', 'reveal', 'receive']);
    expect(frames.every((f, i) => i === 0 || f.phase !== frames[i - 1]!.phase || f.tick === frames[i - 1]!.tick + 1)).toBe(true);
    expect(cues.filter(([, c]) => /^(message|cry)/.test(String(c))).map(([, c]) => c)).toEqual([
      'message 0', 'message 1', 'cry sent', 'message off', 'cry received', 'message 2', 'message 3', 'message off',
    ]);
  });

  it('sends the ball out over the DS and up the light on the upper screen', () => {
    const tube = of('tube');
    // The DS comes from close by to its own size, and a ring of light goes out every 30 ticks.
    expect(tube[0]!.ds!.scale).toBeLessThan(0.3);
    expect(tube.at(-1)!.ds!.scale).toBe(1);
    const lit = tube.slice(0, 30).flatMap((f) => f.ds!.lit);
    expect([...new Set(lit)]).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    const ball = tube.filter((f) => f.ball);
    expect(ball[0]!.ball!.alpha).toBeLessThan(0.1);
    // It circles to both sides, leaves by the top, and the view goes up after it.
    const low = ball.filter((f) => !f.ball!.upper);
    expect(Math.min(...low.map((f) => f.ball!.screen.x))).toBeLessThan(110);
    expect(Math.max(...low.map((f) => f.ball!.screen.x))).toBeGreaterThan(146);
    expect(low.at(-1)!.ball!.screen.y).toBeLessThan(0);
    expect(low.every((f) => f.rise === 0)).toBe(true);
    expect(tube.at(-1)!.rise).toBe(1);
    // Streaks fall past it.
    const beams = tube.map((f) => f.ds!.beams.length);
    expect(Math.max(...beams)).toBeGreaterThan(2);
    expect(beams[0]).toBe(0);
  });

  it('the sent ball flies off and shrinks to a point; the other one comes back the same way', () => {
    const size = (p: 'flyby' | 'arrive') => of(p).filter((f) => f.ball && f.ball.screen.y > -20 && f.ball.screen.y < 212).map((f) => f.ball!.screen.r);
    const out = size('flyby');
    expect(out[0]).toBeGreaterThan(out.at(-1)! * 8);
    const back = size('arrive');
    expect(back.at(-1)).toBeGreaterThan(back[0]! * 8);
    expect(of('flyby').at(-1)!.rise).toBe(1);
    expect(of('arrive')[0]!.rise).toBe(1);
    expect(of('arrive').at(-1)!.rise).toBe(0);
    for (const p of ['flyby', 'arrive'] as const) expect(of(p).some((f) => f.light), p).toBe(true);
  });

  it('the ball goes into the DS, then opens on the received Pokémon', () => {
    const reveal = of('reveal');
    expect(reveal[0]!.ball!.alpha).toBe(1);
    expect(reveal.at(-1)!.ball).toBeNull();
    expect(reveal.at(-1)!.ds!.scale).toBe(0.25);
    const receive = of('receive');
    const opened = receive.findIndex((f) => f.mon === 'received');
    expect(receive.slice(0, opened).some((f) => f.ball)).toBe(true);
    expect(receive.slice(opened).every((f) => !f.ball)).toBe(true);
    expect(receive[opened]!.white).toBeGreaterThan(12);
    expect(receive.at(-1)!.fade).toEqual({ color: 'black', level: 16 });
  });

  it('is the same every time', () => {
    expect(play().frames).toEqual(frames);
  });
});
