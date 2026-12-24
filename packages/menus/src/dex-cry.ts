/**
 * The Pokédex cry page's machine (decomp applications/pokedex/crysub.c), what the DS has on its touch screen: PLAY, LOOP,
 * the switch (CHORUS or PAN), the dial (reverb one way, a filter the other) and the Poké Ball, which bends the cry
 * while it is held: its upper half by the switch, left to right, its lower half two octaves down.
 */
import type { DexCryControl, DexCryView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { menuSe, type MenuContext } from './context.ts';
import { tapIndex } from './stack.ts';

/** SEQ_SE_DP_KATI (the switch and the dial), SEQ_SE_DP_DECIDE (LOOP). */
const SE = { click: 1527, loop: 1501 } as const;
/** The ticks between a looping cry's end and its next start. */
const PAUSE = 10;
/** The dial's end on either side. */
const DIAL = 8;
/** The Poké Ball's radius (DS px), and its lower half's pitch (1/64 semitones). */
const BALL = 72;
const LOW = -1536;
/** The buttons' order as they lie on the panel, and where on the ball the keys press. */
const CONTROLS: DexCryControl[] = ['mode', 'reverb', 'filter', 'left', 'right', 'low', 'play', 'loop'];
const PRESSES: Partial<Record<DexCryControl, { x: number; low: boolean }>> = { left: { x: -44, low: false }, right: { x: 44, low: false }, low: { x: 0, low: true } };

export interface CryMachine {
  /** Null without the machine's texts (HeartGold's Pokédex has none): the page plays the cry only. */
  view(): DexCryView | null;
  /** A press of PLAY: the cry again, or while it loops, off and on. */
  press(): void;
  /** Another species, or the page left: the cry stops; `reset` also puts every control back. */
  stop(reset: boolean): void;
  tap(id: string): void;
  /** Left and right move over the controls, A works the one under the cursor. */
  button(b: 'left' | 'right' | 'a'): void;
  tick(held: readonly string[]): void;
}

export function cryMachine(ctx: MenuContext, labels: Record<DexCryView['mode'], string> | null, cry: () => { species: Id; form: number }): CryMachine {
  let playing = false;
  let loop = false;
  let pause = PAUSE;
  let mode: DexCryView['mode'] = 'chorus';
  let dial = 0;
  let ball: DexCryView['ball'] = null;
  let cursor: DexCryControl = 'play';
  /** The ball is held by the A button. */
  let byKey = false;
  let silent = false;

  const bend = () => {
    const x = ball && !ball.low ? ball.x : null;
    ctx.host.sound?.bendCry({
      pitch: ball?.low ? LOW : 0,
      pan: x !== null && mode === 'pan' ? Math.trunc((127 * x) / BALL) : 0,
      echo: x !== null && mode === 'chorus' ? Math.trunc((127 * (x + BALL)) / (2 * BALL)) : 0,
    });
  };
  const play = () => {
    if (!ctx.host.sound) {
      if (!silent) ctx.log.stub('menus:pokedex-cry', 'no sound in this host: the cry page plays no cry');
      silent = true;
      return;
    }
    const { species, form } = cry();
    ctx.host.sound.playCry(species, form, 'pokedex-chorus');
    bend();
    playing = true;
    pause = PAUSE;
  };
  const stopCry = () => {
    if (playing) ctx.host.sound!.stopCries();
    playing = false;
  };
  const press = () => (loop && playing ? stopCry() : play());
  const setLoop = () => {
    menuSe(ctx, SE.loop);
    loop = !loop;
    pause = PAUSE;
  };
  const setMode = (to: DexCryView['mode']) => {
    if (to === mode) return;
    stopCry();
    menuSe(ctx, SE.click);
    mode = to;
  };
  const setDial = (to: number) => {
    if (to === dial || Math.abs(to) > DIAL) return;
    stopCry();
    menuSe(ctx, SE.click);
    dial = to;
    ctx.host.sound?.setOutputEffect(dial === 0 ? null : dial > 0 ? { kind: 'filter', size: dial } : { kind: 'reverb', volume: -dial * 8 - 1 });
  };
  const setBall = (to: DexCryView['ball']) => {
    ball = to;
    bend();
  };
  const release = () => {
    byKey = false;
    setBall(null);
  };
  return {
    view: () => labels && { playing, loop, mode, label: labels[mode], dial, ball, cursor },
    press,
    stop(reset) {
      stopCry();
      if (!reset) return;
      if (dial) ctx.host.sound?.setOutputEffect(null);
      loop = byKey = false;
      dial = 0;
      mode = 'chorus';
      ball = null;
      cursor = 'play';
    },
    tap(id) {
      if (id === 'cry' || id === 'cry:play') return press();
      if (!labels) return;
      if (id === 'cry:loop') return setLoop();
      if (id === 'cry:mode') return setMode(mode === 'pan' ? 'chorus' : 'pan');
      if (id === 'cry:ball:up') return release();
      const to = tapIndex(id, 'cry:dial');
      if (to !== null) return setDial(to);
      const at = /^cry:ball:(-?\d+):(high|low)$/.exec(id);
      if (at) setBall({ x: Math.max(-BALL, Math.min(BALL, Number(at[1]))), low: at[2] === 'low' });
    },
    button(b) {
      if (b === 'a') {
        if (cursor === 'play') press();
        else if (cursor === 'loop') setLoop();
        else if (cursor === 'mode') setMode(mode === 'pan' ? 'chorus' : 'pan');
        else if (cursor === 'reverb' || cursor === 'filter') setDial(dial + (cursor === 'filter' ? 1 : -1));
        else {
          byKey = true;
          setBall(PRESSES[cursor]!);
        }
      } else if (labels) {
        if (byKey) release();
        menuSe(ctx, SE.click);
        cursor = CONTROLS[(CONTROLS.indexOf(cursor) + (b === 'left' ? -1 : 1) + CONTROLS.length) % CONTROLS.length]!;
      }
    },
    tick(held) {
      if (byKey && !held.includes('a')) release();
      if (!playing || ctx.host.sound!.cryPlaying()) return;
      if (!loop) playing = false;
      else if (--pause === 0) play();
    },
  };
}
