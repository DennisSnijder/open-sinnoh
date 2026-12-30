import { gameTables, scriptGame, type InputFrame, type LeagueCreditsView, type SceneLine } from '@opensinnoh/contracts';
import { forLanguage } from '@opensinnoh/core';
import { gameLanguage } from '@opensinnoh/services';
import { markedText } from '@opensinnoh/text';
import type { MenuContext } from './context.ts';
import { CARD_FADE, CARD_MAX, CARD_MIN } from './credits.ts';
import { MENU_WORDS } from './own-words/index.ts';
import type { Screen, Step } from './stack.ts';

/** credits.c: the fades around the staff pages, the music's as they are skipped, and those of THE END. */
const FADE = 30;
const MUSIC_FADE = 26;
const END_FADE = 60;
/** MUSIC_BOX_WAIT_FRAMES: THE END's own music starts this long after it. */
const END_MUSIC = 380;
/** The clouds' ticks over a change of the border. */
const CLOUD_TICKS = 31;

/**
 * HeartGold's credits (credits.c; docs/research/johto-expansion.md J11), a tick a frame: the staff pages and the small
 * scenes on their own times, THE END until A or Start, then the OpenSinnoh card. On a repeat clear Start skips to THE END.
 */
export function leagueCreditsScreen(ctx: MenuContext, league: string, skippable: boolean): Screen {
  const data = gameTables(ctx.registries, scriptGame(league)).staffCredits;
  if (!data) throw new Error(`credits: ${league} has no GameTables.staffCredits`);
  const cardLines = forLanguage(gameLanguage(ctx.registries), MENU_WORDS).creditsCard;
  const pages = data.pages.map((p) => p.lines.map((l): SceneLine => ({ text: markedText(ctx.text.markup(l.text)), x: l.x, y: l.y })));
  const sound = ctx.host.sound;
  sound?.playCutsceneBgm(data.music);

  let part: 'in' | 'pages' | 'out' | 'end' | 'end-out' | 'card' = 'in';
  /** Ticks in this part, and the credits' own clock. */
  let t = 0;
  let frame = 0;
  /** The card goes from this tick on. */
  let cardOut: number | null = null;
  const go = (next: typeof part) => void ([part, t] = [next, 0]);

  const tick = (f: InputFrame): Step => {
    const start = f.pressed.includes('start');
    const on = start || f.pressed.includes('a') || f.tap === 'next';
    t++;
    switch (part) {
      case 'in':
        if (t >= FADE) go('pages');
        return;
      case 'pages':
        if (skippable && (start || f.tap === 'skip')) {
          sound?.fadeOutBgm(0, MUSIC_FADE);
          go('out');
        } else if (++frame >= data.frames) go('out');
        return;
      case 'out':
        if (t >= FADE) go('end');
        return;
      case 'end':
        if (on) go('end-out');
        else if (t === END_MUSIC) sound?.playBgm(data.endMusic);
        return;
      case 'end-out':
        if (t === 1) sound?.fadeOutBgm(0, END_FADE);
        if (t >= END_FADE) go('card');
        return;
      case 'card':
        if (cardOut === null) {
          if (t >= CARD_FADE + CARD_MIN && (on || t >= CARD_FADE + CARD_MAX)) cardOut = t;
        } else if (t - cardOut >= CARD_FADE) return { close: { app: 'credits' } };
        return;
    }
  };

  return {
    tick,
    input: () => undefined,
    view(): LeagueCreditsView {
      const staff = part === 'in' || part === 'pages' || part === 'out';
      const page = staff ? data.pages.findIndex((p) => frame >= p.at && frame < p.at + p.frames) : -1;
      const scene = data.scenes.filter((s) => frame >= s.at).length - 1;
      const since = frame - data.scenes[scene]!.at;
      const cast = data.cutscenes.filter((c) => frame <= c.until).flatMap((c) => c.sprites.filter((s) => frame >= s.at));
      return {
        app: 'league-credits',
        league,
        frame,
        page: page < 0 ? null : page,
        lines: page < 0 ? [] : pages[page]!,
        scene,
        cloud: staff && scene > 0 && since < CLOUD_TICKS ? since : null,
        sprites: staff ? cast.map((s) => ({ sheet: ctx.state.gender === 'female' && s.girl ? s.girl : s.sheet, sequence: s.sequence, x: s.x, y: s.y, tick: frame - s.at })) : [],
        level: part === 'in' ? t / FADE : part === 'pages' ? 1 : part === 'out' ? 1 - t / FADE : 0,
        end: part === 'end' ? 1 : part === 'end-out' ? 1 - t / END_FADE : null,
        card: part === 'card' ? { title: 'OpenSinnoh', lines: [...cardLines], level: Math.min(1, t / CARD_FADE) * (cardOut === null ? 1 : Math.max(0, 1 - (t - cardOut) / CARD_FADE)) } : null,
      };
    },
  };
}
