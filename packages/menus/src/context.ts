import { engineSequence, type AppHost, type GameState, type Registries, type StubLog } from '@opensinnoh/contracts';
import type { Cue } from './dialog.ts';
import { EVOLUTION_STRINGS } from './evolution.ts';
import { STORAGE_MESSAGES } from './storage.ts';
import { MenuText } from './strings.ts';
import { SUMMARY_MESSAGES } from './summary.ts';
import { MOVE_REMINDER_MESSAGES } from './move-reminder.ts';
import { TRADE_MESSAGES } from './trade.ts';
import { POFFIN_TEXTS } from './poffin-cooking.ts';
import { CONTEST_APP_TEXTS } from './contest/contest.ts';
import { CONTEST_ROUND_TEXTS } from './contest/rounds.ts';
import { FRONTIER_APP_TEXTS } from './frontier.ts';
import { CASTLE_APP_TEXTS } from './frontier-castle.ts';

/** What every screen gets: the live state, the records, the game's services and the labels. */
export interface MenuContext {
  registries: Registries;
  state: GameState;
  log: StubLog;
  host: AppHost;
  text: MenuText;
  memory: MenuMemory;
}

/**
 * Cursors the DS keeps between openings of a menu (field system memory, not saved): the start menu entry
 * and the bag pocket (and the battle bag's, decomp BagCursor's battle part). Kept per game state object, so a reset or a load starts fresh.
 */
export interface MenuMemory {
  startEntry: string;
  bagPocket: number;
  /** Each pocket's cursor row by pocket id, as the bag left it (decomp BagCursor, kept in the field's memory). */
  pocketCursors: Record<string, number>;
  battlePocket: number;
}

const memories = new WeakMap<GameState, MenuMemory>();
/** The messages the menu apps' shared strings check when they are made, beyond MenuText's own. */
export const CONTEXT_TEXTS = [...SUMMARY_MESSAGES, ...STORAGE_MESSAGES, ...EVOLUTION_STRINGS, ...MOVE_REMINDER_MESSAGES, ...TRADE_MESSAGES, ...POFFIN_TEXTS, ...CONTEST_APP_TEXTS, ...CONTEST_ROUND_TEXTS, ...FRONTIER_APP_TEXTS, ...CASTLE_APP_TEXTS];
const texts = new WeakMap<Registries, MenuText>();

export function menuContext(deps: { registries: Registries; state: GameState; log: StubLog; host: AppHost }): MenuContext {
  let memory = memories.get(deps.state);
  if (!memory) memories.set(deps.state, (memory = { startEntry: 'bag', bagPocket: 0, pocketCursors: {}, battlePocket: 0 }));
  let text = texts.get(deps.registries);
  if (!text) texts.set(deps.registries, (text = new MenuText(deps.registries, CONTEXT_TEXTS)));
  return { ...deps, text, memory };
}

/**
 * Accepted menu transitions play the engine's own sounds by Platinum's sequence numbers (contracts `engineSequence`: the
 * base's equivalent; `role`, a sound the base plays there instead, as HeartGold's cancel).
 */
export function menuSe(ctx: Pick<MenuContext, 'registries' | 'log'> & { host: Pick<AppHost, 'sound'> }, source: number, role?: string): void {
  const seq = engineSequence(ctx.registries, source, role);
  if (seq) ctx.host.sound?.playSe(seq);
  else ctx.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${source} in the packs (the engine's own sound): not played`);
}

/** A dialog page's sound effect (the printers' `{wait 3}` and its wait). */
export const seCue = (ctx: MenuContext, source: number): Cue => ({
  start: () => menuSe(ctx, source),
  busy: () => {
    const seq = engineSequence(ctx.registries, source);
    return seq !== undefined && (ctx.host.sound?.sePlaying(seq) ?? false);
  },
});

/** SEQ_FANFA1, the fanfare of a new level or a learned move (the printers' `{wait 4}{wait 2}`). */
export const fanfareCue = (ctx: MenuContext): Cue => ({
  start: () => {
    const seq = engineSequence(ctx.registries, 1155);
    if (seq) ctx.host.sound?.playFanfare(seq);
  },
  busy: () => ctx.host.sound?.waitFanfare() ?? false,
});
/** SEQ_SE_DP_KON: the forgotten move's "Poof!". */
export const SE_POOF = 1510;

/** Play time (GameState.playTime) in the trainer card's H:MM format. */
export function playTime(ctx: MenuContext): string {
  const p = ctx.state.playTime;
  return ctx.text.t('cardTimeFormat', String(p.hours), String(p.minutes).padStart(2, '0'));
}
