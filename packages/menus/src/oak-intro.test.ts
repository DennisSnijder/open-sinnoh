/**
 * Oak's intro headless on the fixture pack, its words our own under the msg_0219 numbers (and a three-frame sheet for
 * Marill's sprite): the DS order, the branches (ADVENTURE INFO, NO at the gender and at the name), the time of day,
 * and the name and gender it returns.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { asId, readPackFolder, type Button } from '@opensinnoh/core';
import type { AppModel, AppResult, AppView, AudioHost, InputFrame, NamingView, OakIntroView, StubLog, Ui2dSheet } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { createOakIntro, timeOfDayMessage } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const { registries } = loadGamePacks([readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture')]);
const ns = [...registries.newGame.keys()][0]!.split(':')[0]!;
const WORDS: Record<number, string> = {
  1: 'Morning already?{clear}',
  2: 'Noon already?{clear}',
  3: 'Dusk already?{clear}',
  4: 'Night already?{clear}',
  5: 'A visitor, so late?{clear}',
  6: 'Hello there!{clear}I study Pokémon.{clear}',
  7: 'Some things to know first.',
  28: 'Block one.',
  29: 'Block two.',
  30: 'Block three.',
  31: 'Block four.',
  32: 'Block five.',
  33: 'Block six.',
  34: 'Pokémon live here.{clear}',
  35: 'We are friends.{clear}',
  36: 'Now, about you.{clear}',
  37: 'Boy or girl?{indicator 0}',
  38: 'A boy? {indicator 0}',
  39: 'A girl? {indicator 0}',
  40: 'Your name?',
  41: 'You are {var 0}? {indicator 0}',
  42: 'You are {var 0}? {indicator 0}',
  43: 'Off you go, {var 0}!{clear}',
  45: 'ADVENTURE',
  46: 'NO THANKS',
  47: 'YES',
  48: 'NO',
};
const texts = new Map(registries.texts);
for (const [n, text] of Object.entries(WORDS)) {
  const id = asId(`${ns}:msg_0219_${n.padStart(5, '0')}`);
  texts.set(id, { id, text });
}
/** Marill's sheet: the ball (anim 3), coming out (anim 1, forward once over 4 ticks) and the cry (anim 2). */
const marill: Ui2dSheet = {
  id: asId(`${ns}:ui2d/intro/marill`),
  atlas: asId(`${ns}:ui2d/intro/marill.png`),
  cells: [0, 1, 2].map((i) => ({ x: i * 8, y: 0, w: 8, h: 8, ox: 4, oy: 4 })),
  animations: [
    { mode: 'forward', loopStart: 0, frames: [{ cell: 0, ticks: 1 }] },
    { mode: 'forward', loopStart: 0, frames: [{ cell: 0, ticks: 2, scaleX: 0.5, scaleY: 0.5 }, { cell: 0, ticks: 2 }] },
    { mode: 'forward', loopStart: 0, frames: [{ cell: 1, ticks: 4 }, { cell: 0, ticks: 4 }] },
    { mode: 'loop', loopStart: 0, frames: [{ cell: 2, ticks: 1 }] },
  ],
};

class Driver {
  readonly app: AppModel;
  result: AppResult | null = null;
  ticks = 0;
  readonly seen: string[] = [];
  readonly stubs: string[] = [];
  readonly played: string[] = [];
  constructor(time = { hour: 9, minute: 0 }, withMarill = true) {
    // The intro's sounds by name (the fixture's archive has none of HeartGold's): records enough for the lookup.
    const sequences = new Map([...registries.sequences, ...['SEQ_GS_STARTING', 'SEQ_GS_STARTING2', 'SEQ_SE_DP_SELECT', 'SEQ_SE_DP_BOWA2', 'SEQ_SE_GS_HERO_SHUKUSHOU'].map((n) => [asId(`${ns}:${n}`), { id: asId(`${ns}:${n}`) }] as const)]) as unknown as typeof registries.sequences;
    const regs = { ...registries, texts, sequences, ...(withMarill ? { ui2d: new Map([...registries.ui2d, [marill.id, marill]]) } : {}) };
    const log = { stub: (key: string) => void this.stubs.push(key) } as unknown as StubLog;
    const sound = { playBgm: (s: string) => this.played.push(s), playSe: () => {}, fadeOutBgm: () => {}, fadeActive: () => false, stopBgm: () => {}, playCry: () => {} } as unknown as AudioHost;
    this.app = createOakIntro({ registries: regs, log, sound, textDelay: 1, defaults: { player: 'Ari', rival: 'Bo' }, time });
  }
  get view(): AppView {
    return this.app.view();
  }
  get intro(): OakIntroView {
    const v = this.view;
    if (v.app !== 'oak-intro') throw new Error(`expected the intro, got ${v.app}`);
    return v;
  }
  step(pressed: Button[] = [], tap?: string): void {
    const frame: InputFrame = { held: pressed, pressed, touch: null, ...(tap ? { tap } : {}) };
    this.result = this.app.step(frame) ?? this.result;
    this.ticks++;
    const v = this.view;
    if (v.app === 'oak-intro' && v.message && this.seen.at(-1) !== v.message.text) this.seen.push(v.message.text);
  }
  until(done: (v: AppView) => boolean, max = 4000): void {
    for (let i = 0; !done(this.view); i++) {
      const v = this.view;
      if (v.app === 'naming' || (v.app === 'oak-intro' && (v.menu || v.gender))) throw new Error(`stopped at a choice (seen ${JSON.stringify(this.seen.slice(-4))}): ${JSON.stringify(v).slice(0, 300)}`);
      if (i > max || this.result) throw new Error(`not reached in ${max} ticks (seen ${JSON.stringify(this.seen.slice(-8))})`);
      this.step(i % 2 ? ['a'] : []);
    }
  }
  menu(): NonNullable<OakIntroView['menu']> {
    this.until((v) => v.app === 'oak-intro' && v.menu !== null);
    return this.intro.menu!;
  }
  /** A choice, then its 20 frames of the frame's flash. */
  pick(input: string | Button): void {
    if (input.includes(':')) this.step([], input);
    else this.step([input as Button]);
    for (let i = 0; i < 20; i++) {
      expect(this.intro.menu).not.toBeNull();
      this.step();
    }
    expect(this.view.app !== 'oak-intro' || this.intro.menu === null).toBe(true);
  }
  name(text: string): void {
    this.until((v) => v.app === 'naming');
    this.step();
    this.step([], `type:${text}`);
    expect((this.view as NamingView).text).toBe(text);
    this.step([], 'ok');
  }
}

describe("Oak's intro (fixture pack)", () => {
  it('runs the DS order and returns the name and gender (the rival keeps the default)', () => {
    const d = new Driver();
    // Black, then the topic menu's backdrop fades in over 6 frames, 41 more, and the topics' text fades in.
    expect(d.intro).toMatchObject({ backdrop: null, layers: [], brightness: -16, message: null });
    expect(d.played).toEqual([]);
    d.step();
    expect(d.played).toEqual([`${ns}:SEQ_GS_STARTING`]);
    const topics = d.menu();
    expect(topics.entries).toEqual(['ADVENTURE', 'NO THANKS']);
    expect(d.intro).toMatchObject({ backdrop: 'menu', block: { text: 'Some things to know first.', alpha: 16 } });
    // ADVENTURE INFO: six blocks, each waiting for A, then the topics again.
    d.pick('menu:0');
    const blocks: string[] = [];
    for (let i = 0; i < 4000 && !d.intro.menu; i++) {
      const b = d.intro.block;
      if (b?.waiting) {
        expect(d.intro.backdrop).toBe('adventure');
        blocks.push(b.text);
        d.step(['a']);
      } else d.step();
    }
    expect(blocks).toEqual(['Block one.', 'Block two.', 'Block three.', 'Block four.', 'Block five.', 'Block six.']);
    expect(d.intro.backdrop).toBe('menu');
    // NO INFO NEEDED (B picks the last entry): the morning's words on black, then Oak fades in with the second theme.
    d.pick('b');
    d.until((v) => v.app === 'oak-intro' && v.message?.text === 'Morning already?');
    expect(d.intro.backdrop).toBeNull();
    d.until((v) => v.app === 'oak-intro' && v.layers.length > 0);
    expect(d.intro).toMatchObject({ backdrop: 'plain', layers: [{ cell: 'oak', x: 0, y: 0, alpha: 16 }], brightness: -16 });
    expect(d.played.at(-1)).toBe(`${ns}:SEQ_GS_STARTING2`);
    for (let i = 0; i < 16; i++) d.step();
    expect(d.intro.brightness).toBe(0);
    // Oak slides right 52 px, 2 a frame; the Poké Ball, its flash from white, Marill out of it whitened, its cry frames.
    d.until((v) => v.app === 'oak-intro' && v.layers[0]!.x === 52);
    d.until((v) => v.app === 'oak-intro' && v.marill !== null);
    expect(d.intro.marill).toMatchObject({ anim: 3, x: 160, y: 80, white: 0 });
    for (let i = 0; i < 31; i++) d.step();
    expect(d.intro.flash).toBe(16);
    d.until((v) => v.app === 'oak-intro' && v.marill?.anim === 1);
    expect(d.intro.marill!.white).toBe(16);
    d.until((v) => v.app === 'oak-intro' && v.marill?.anim === 2);
    expect(d.intro.marill!.white).toBe(0);
    // Marill fades away, Oak slides back, "boy or girl".
    d.until((v) => v.app === 'oak-intro' && v.marill === null);
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    expect(d.intro).toMatchObject({ backdrop: 'gender', gender: 'male' });
    expect(d.intro.layers.map((l) => [l.cell, l.x])).toEqual([['ethan', -64], ['lyra', 64]]);
    // The boy, then NO: back to the question with Oak.
    d.step(['a']);
    expect(d.intro.layers.map((l) => l.cell)).toEqual(['ethan']);
    expect(d.menu().entries).toEqual(['YES', 'NO']);
    expect(d.intro.message!.text).toBe('A boy? ');
    d.pick('menu:1');
    d.until((v) => v.app === 'oak-intro' && v.layers.some((l) => l.cell === 'oak'));
    // The girl by a tap, YES, a name, NO (back to the gender), the girl again, another name, YES.
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    d.step(['right']);
    expect(d.intro.gender).toBe('female');
    d.step([], 'girl');
    d.menu();
    d.pick('menu:0');
    d.name('Kai');
    expect(d.menu().entries).toEqual(['YES', 'NO']);
    expect(d.intro.message!.text).toBe('You are Kai? ');
    expect(d.intro.layers.map((l) => l.cell)).toEqual(['oak']);
    d.pick('menu:1');
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    d.step([], 'girl');
    d.menu();
    d.pick('menu:0');
    d.name('Mae');
    d.menu();
    d.pick('menu:0');
    // The closing words, then Lyra's picture shrinks away: a picture every 9 frames, then the fade.
    d.until((v) => v.app === 'oak-intro' && v.layers[0]?.cell === 'lyra' && v.message === null);
    d.until((v) => v.app === 'oak-intro' && v.layers[0]?.cell === 'lyra-shrink-1');
    const at = d.ticks;
    d.until((v) => v.app === 'oak-intro' && v.layers[0]?.cell === 'lyra-shrink-2');
    expect(d.ticks - at).toBe(9);
    d.until(() => d.result !== null);
    expect(d.result).toEqual({ app: 'oak-intro', names: { player: 'Mae', rival: 'Bo' }, gender: 'female' });
    expect(d.seen).toContain('Off you go, Mae!');
    // Logged: Marill's cry (no cry in the pack) and the naming keyboard's sounds (by Platinum's numbers; the fixture has none).
    expect([...new Set(d.stubs)].sort()).toEqual(['audio:sequence-missing', 'menus:intro-marill-cry']);
  });

  it('picks the time of day\'s words as the DS does (OakSpeech_GetTimeOfDayIntroMsg)', () => {
    expect([[4, 0], [10, 59], [11, 0], [15, 59], [16, 0], [18, 59], [19, 0], [23, 59], [0, 0], [3, 59]].map(([h, m]) => timeOfDayMessage(h!, m!))).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it('without Marill\'s sheet the Poké Ball opens on nothing, logged', () => {
    const d = new Driver({ hour: 22, minute: 0 }, false);
    d.menu();
    d.pick('menu:1');
    d.until((v) => v.app === 'oak-intro' && v.message?.text === 'Night already?');
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    expect(d.stubs).toContain('menus:intro-marill');
  });
});
