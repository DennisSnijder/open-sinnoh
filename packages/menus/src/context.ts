import { engineSequence, inHgssLook, type AppHost, type GameState, type Registries, type StubLog } from '@opensinnoh/contracts';
import { TEXT_SPEED } from '@opensinnoh/text';
import { Dialog, type DialogOptions } from './dialog.ts';
import { EVOLUTION_STRINGS } from './evolution.ts';
import { STORAGE_MESSAGES } from './storage.ts';
import { MenuText } from './strings.ts';
import { SUMMARY_MESSAGES } from './summary.ts';
import { MOVE_REMINDER_MESSAGES } from './move-reminder.ts';
import { TRADE_MESSAGES } from './trade.ts';
import { POFFIN_TEXTS } from './poffin-cooking.ts';
import { CONTEST_APP_TEXTS } from './contest/contest.ts';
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
  battlePocket: number | null;
}

const memories = new WeakMap<GameState, MenuMemory>();
/** The messages the menu apps' shared strings check when they are made, beyond MenuText's own. */
export const CONTEXT_TEXTS = [...SUMMARY_MESSAGES, ...STORAGE_MESSAGES, ...EVOLUTION_STRINGS, ...MOVE_REMINDER_MESSAGES, ...TRADE_MESSAGES, ...POFFIN_TEXTS, ...CONTEST_APP_TEXTS, ...FRONTIER_APP_TEXTS, ...CASTLE_APP_TEXTS];
const texts = new WeakMap<Registries, MenuText>();

export function menuContext(deps: { registries: Registries; state: GameState; log: StubLog; host: AppHost }): MenuContext {
  let memory = memories.get(deps.state);
  if (!memory) memories.set(deps.state, (memory = { startEntry: 'bag', bagPocket: 0, pocketCursors: {}, battlePocket: null }));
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

/** SEQ_SE_DP_KON: the forgotten move's "Poof!"; SEQ_FANFA1: a new level or a learned move. */
const SE_POOF = 1510;
const FANFARE_LEARNED = 1155;

/** Render calls per character at the player's text speed (decomp Options_TextFrameDelay). */
export const textSpeed = (ctx: { host: Pick<AppHost, 'options'> }): number => {
  const { textSpeed: option } = ctx.host.options();
  const speed = [TEXT_SPEED.slow, TEXT_SPEED.normal, TEXT_SPEED.fast][option];
  if (speed === undefined) throw new Error(`menus: unknown text speed ${option}`);
  return speed;
};

/** The sound effect with SDAT index `source` plays. */
export const sePlaying = (ctx: MenuContext, source: number): boolean => {
  const seq = engineSequence(ctx.registries, source);
  return seq !== undefined && (ctx.host.sound?.sePlaying(seq) ?? false);
};

/** The `{wait n}` codes of the party's and the move tutors' messages (decomp TextPrinter_HandleSound, MoveReminder_TextPrinterCallback). */
const messageCues = (ctx: MenuContext) => (param: number): boolean => {
  if (param === 2) return ctx.host.sound?.waitFanfare() ?? false;
  if (param === 3) menuSe(ctx, SE_POOF);
  else if (param === 4) {
    const seq = engineSequence(ctx.registries, FANFARE_LEARNED);
    if (seq) ctx.host.sound?.playFanfare(seq);
  } else if (param === 5) return sePlaying(ctx, SE_POOF);
  return false;
};

/** A screen's dialog: the DS's text speed, YES/NO and the party's sound codes, unless the screen has its own. */
export const menuDialog = (ctx: MenuContext, o: Partial<DialogOptions> = {}): Dialog =>
  new Dialog({ yes: ctx.text.t('yes'), no: ctx.text.t('no'), sound: (n) => menuSe(ctx, n), speed: () => textSpeed(ctx), cues: messageCues(ctx), ...o });

/** A contest round's dialog: messages only. */
export const contestDialog = (ctx: Pick<MenuContext, 'registries' | 'log' | 'host'>): Dialog =>
  new Dialog({ yes: '', no: '', sound: (n) => menuSe(ctx, n), speed: () => textSpeed(ctx) });

/** For the screens whose DS app draws its messages at once. */
export const INSTANT: Pick<DialogOptions, 'speed'> = { speed: () => TEXT_SPEED.instant };

/** Play time (GameState.playTime) in the trainer card's H:MM format. */
export function playTime(ctx: MenuContext): string {
  const p = ctx.state.playTime;
  return ctx.text.t('cardTimeFormat', String(p.hours), String(p.minutes).padStart(2, '0'));
}

/** The views' `hgssLook`: set where the player is drawn as Ethan or Lyra. */
export const hgssLook = (ctx: Pick<MenuContext, 'registries' | 'host'>): { hgssLook?: true } => (inHgssLook(ctx.registries, ctx.host.options()) ? { hgssLook: true } : {});
