/**
 * HeartGold H2's screens on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md): the title's record and
 * Oak's intro, headless: ADVENTURE INFO and back, NO INFO NEEDED, Oak, Marill, the gender (a NO, then the girl), the
 * name (a NO back to the gender, then a name) and the shrink; the game it starts is in the player's bedroom.
 */
import { describe, expect, it } from 'vitest';
import type { Button } from '@opensinnoh/core';
import type { AppModel, AppResult, AppView, AudioHost, InputFrame, NamingView, OakIntroView, StubLog } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, loadGamePacks } from '@opensinnoh/game';
import { createApp, createOakIntro } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';

class Driver {
  readonly app: AppModel;
  result: AppResult | null = null;
  readonly seen: string[] = [];
  constructor(registries: Parameters<typeof createOakIntro>[0]['registries'], log: StubLog, sound?: AudioHost) {
    this.app = createOakIntro({ registries, log, textDelay: 1, defaults: { player: 'Ethan', rival: 'Silver' }, time: { hour: 9, minute: 30 }, ...(sound ? { sound } : {}) });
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
    const v = this.view;
    if (v.app === 'oak-intro' && v.message && this.seen.at(-1) !== v.message.text) this.seen.push(v.message.text);
  }
  /** A on every other tick until `done` holds; stops at a choice. */
  until(done: (v: AppView) => boolean, max = 6000): void {
    for (let i = 0; !done(this.view); i++) {
      const v = this.view;
      if (v.app === 'naming' || (v.app === 'oak-intro' && (v.menu || v.gender))) throw new Error(`stopped at a choice: ${JSON.stringify(v).slice(0, 300)}`);
      if (i > max || this.result) throw new Error(`not reached in ${max} ticks (seen ${JSON.stringify(this.seen.slice(-4))})`);
      this.step(i % 2 ? ['a'] : []);
    }
  }
  /** A choice's tap (or button), then the frame's 20-frame flash until the window closes. */
  pick(tap: string | Button): void {
    if (tap.includes(':')) this.step([], tap);
    else this.step([tap as Button]);
    for (let i = 0; this.view.app === 'oak-intro' && this.intro.menu; i++) {
      if (i > 30) throw new Error('the choice did not close');
      this.step();
    }
  }
  menu(): NonNullable<OakIntroView['menu']> {
    this.until((v) => v.app === 'oak-intro' && v.menu !== null);
    return this.intro.menu!;
  }
}

describe.skipIf(!HEARTGOLD_ROM)("HeartGold's title and Oak's intro (OPENSINNOH_HGSS_ROM)", () => {
  it('the title: Ho-Oh and its twinkling sparkles with their clips, its flight, its theme', () => {
    const { pack, report } = hgssSlice();
    const { registries } = loadGamePacks([pack]);
    const title = [...registries.titleScreens.values()][0]!;
    expect(title.music).toBe('heartgold:SEQ_GS_POKEMON_THEME');
    expect(registries.sequences.has(title.music!)).toBe(true);
    expect(registries.models.has(title.model!.model)).toBe(true);
    expect(title.model!.clip).toBe('houou_test');
    expect(title.model!.path!.legs).toHaveLength(4);
    expect(title.effects!.map((e) => registries.models.has(e.model))).toEqual([true]);
    // The sparkles twinkle (their texture pattern); Ho-Oh's cry is imported (H4).
    expect(title.effects![0]!.patterns!.map((p) => p.material)).toContain('lambert30');
    expect(report.unknowns.title).toBeUndefined();
    expect(registries.cries.has(title.cry!)).toBe(true);
  });

  it('runs Oak\'s intro to the bedroom: the girl, a name, with a NO at each question', () => {
    const { pack } = hgssSlice();
    const stubs: string[] = [];
    const log = { stub: (key: string) => void stubs.push(key) } as unknown as StubLog;
    const { registries } = loadGamePacks([pack]);
    // The intro's own sounds by name: the BGMs and the sound effects it plays.
    const played: string[] = [];
    const sound = { playBgm: (s: string) => played.push(s), playSe: (s: string) => played.push(s), fadeOutBgm: () => {}, fadeActive: () => false, stopBgm: () => {}, playCry: () => {} } as unknown as AudioHost;
    const d = new Driver(registries, log, sound);
    /** A msg_0219 message's first page as the box prints it (its codes dropped). */
    const page = (n: number) => registries.texts.get(`heartgold:msg_0219_${String(n).padStart(5, '0')}` as never)!.text.split(/\{clear\}|\{scroll\}/)[0]!.replace(/\{[^}]*\}/g, '').trimEnd();

    // The topics: ADVENTURE INFO's six blocks, then the topics again.
    expect(d.menu().entries).toEqual(['ADVENTURE INFO', 'NO INFO NEEDED']);
    expect(d.intro.backdrop).toBe('menu');
    d.pick('menu:0');
    let blocks = 0;
    for (let i = 0; i < 4000 && !d.intro.menu; i++) {
      const b = d.intro.block;
      if (b?.waiting) {
        blocks++;
        expect(d.intro.backdrop).toBe('adventure');
        d.step(['a']);
      } else d.step();
    }
    expect(blocks).toBe(6);
    // NO INFO NEEDED: Oak wakes up (half past nine: the morning's words), fades in and slides right.
    d.pick('menu:1');
    d.until((v) => v.app === 'oak-intro' && v.message?.text === page(1));
    expect(d.intro.backdrop).toBeNull();
    d.until((v) => v.app === 'oak-intro' && v.layers.some((l) => l.cell === 'oak' && l.x === 52));
    // The Poké Ball, the flash, Marill out of it, whitened, then its cry frames.
    d.until((v) => v.app === 'oak-intro' && v.marill?.anim === 3);
    d.until((v) => v.app === 'oak-intro' && v.marill?.anim === 1 && v.marill.white === 16);
    d.until((v) => v.app === 'oak-intro' && v.marill?.anim === 2 && v.marill.white === 0);
    d.until((v) => v.app === 'oak-intro' && v.marill === null);
    // The gender: Ethan and Lyra in their frames; the girl, then NO, and the question again.
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    expect(d.intro.backdrop).toBe('gender');
    expect(d.intro.layers.map((l) => [l.cell, l.x])).toEqual([['ethan', -64], ['lyra', 64]]);
    d.step(['right']);
    expect(d.intro.gender).toBe('female');
    d.step(['a']);
    expect(d.intro.layers.map((l) => l.cell)).toEqual(['lyra']);
    expect(d.menu().entries).toEqual(['YES', 'NO']);
    expect(d.intro.message!.text.trimEnd()).toBe(page(39));
    d.pick('b');
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    d.step([], 'girl');
    d.menu();
    d.pick('menu:0');
    // The name: the keyboard, "Your name is …?" NO goes back to the gender; then YES.
    const name = (text: string) => {
      d.until((v) => v.app === 'naming');
      d.step();
      d.step([], `type:${text}`);
      expect((d.view as NamingView).text).toBe(text);
      d.step([], 'ok');
    };
    name('Kris');
    expect(d.menu().entries).toEqual(['YES', 'NO']);
    expect(d.intro.message!.text).toContain('Kris');
    d.pick('menu:1');
    d.until((v) => v.app === 'oak-intro' && v.gender !== null);
    d.step([], 'girl');
    d.menu();
    d.pick('menu:0');
    name('Lyra');
    d.menu();
    d.pick('menu:0');
    // The closing words, then Lyra's picture shrinks away and the screens fade out.
    d.until((v) => v.app === 'oak-intro' && v.layers.some((l) => l.cell === 'lyra-shrink-4'));
    d.until(() => d.result !== null);
    expect(d.result).toEqual({ app: 'oak-intro', names: { player: 'Lyra', rival: 'Silver' }, gender: 'female' });
    // The naming keyboard's keys and OK play HeartGold's own sounds (NewGame.sounds, H4).
    expect([...new Set(played)].filter((s) => !s.endsWith('SEQ_SE_DP_SELECT'))).toEqual(['heartgold:SEQ_GS_STARTING', 'heartgold:SEQ_GS_STARTING2', 'heartgold:SEQ_SE_DP_BOWA2', 'heartgold:SEQ_SE_DP_BOX02', 'heartgold:SEQ_SE_DP_PIRORIRO', 'heartgold:SEQ_SE_GS_HERO_SHUKUSHOU']);
    // Marill cries (the cries are imported, H4) and nothing is missing.
    expect([...new Set(stubs)]).toEqual([]);

    // The game starts in the player's bedroom with that name and gender.
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z', newGame: { names: { player: 'Lyra', rival: 'Silver' }, gender: 'female' } });
    expect(game.state.player).toMatchObject({ zone: 'heartgold:MAP_NEW_BARK_PLAYER_HOUSE_2F', x: 6, z: 6, facing: 'down' });
    expect(game.state.names.player).toBe('Lyra');
    expect(game.state.gender).toBe('female');
  });
});
