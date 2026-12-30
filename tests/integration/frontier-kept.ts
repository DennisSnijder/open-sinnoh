/**
 * A Battle Frontier challenge played by its prompts, on a game that may be killed at any tick: CONTINUE then loads what
 * the app would (the kept place when it is later than the save), in a new game, and the challenge is played on from there.
 */
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { createGame, CountingStubLog, memoryDevice, applySetupLine, battleAuto, canonicalState, saveToJson, saveFromJson, untilTarget, type Game } from '@opensinnoh/game';
import { parseReplay, type Button, type Pokemon } from '@opensinnoh/core';
import { FRONTIER_RUN_VERSION, type FrontierRun, type GameState } from '@opensinnoh/contracts';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { pointWins } from '../../packages/app/src/saved-game.ts';
import { romPacks, romSlice } from '../rom.ts';
import { shared } from '../soak.ts';

/** What the player does at the next prompt of a kind; every message in between is read on. */
export type Step =
  /** Picks the menu's entry. */
  | { menu: number }
  | { yes: boolean }
  /** Taps ids and presses buttons on the open app, two ticks apart (a number: waits so many ticks; `stop`: once the Arcade's button is up, so many ticks later). */
  | { app: string; keys: readonly (string | number | { stop: number })[] }
  | { battle: 'win' | 'forfeit' | number }
  /** On the idle field: walks one way to a tile, or turns that way and talks. */
  | { walk: Button; to: readonly [number, number] }
  | { talk: Button };

/** The page is gone. */
class Killed extends Error {}
/** The game has reset. */
class Reset extends Error {}

const BUTTONS = new Set<string>(['a', 'b', 'up', 'down', 'left', 'right']);
const WAIT = 6000;

export interface Played {
  state: GameState;
  /** Who stood in each battle as it started (a battle fought again is there again). */
  battles: string[];
  kills: number;
  /** The party before the challenge. */
  party: Pokemon[];
  /** What was read since the last kill. */
  said: string[];
  /** What its points are made of (`pathsOf`), as a hash. */
  shape: string;
  /** The save in the slot at the end. */
  save: string | null;
}

export const make = (seed: number, onSave: (json: string) => void): Game =>
  createGame({
    packs: romPacks(romSlice().pack),
    createWorld,
    createScriptRunner,
    createBattle,
    createApp,
    seed,
    log: new CountingStubLog(() => {}),
    now: () => '2009-03-22T12:00:00.000Z',
    device: { ...memoryDevice(), persist: (env) => (expect(env.state.frontier?.run).toBeUndefined(), onSave(saveToJson(env))) },
  });

/**
 * Plays `steps` from `setup` (a replay's setup lines) until the field stands idle after the last. `kill(at)` says whether
 * the page goes after this tick; without `kept` (Options), CONTINUE is always the save, after which nothing is done.
 */
export function playChallenge(setup: string, steps: readonly Step[], options: { seed?: number; kill?: (at: { game: Game; step: number; sincePoint: number; place: string; kills: number }) => boolean; kept?: boolean } = {}): Played {
  const { seed = 1, kill = () => false, kept = true } = options;
  let save: string | null = null;
  let game = make(seed, (json) => (save = json));
  const { state } = game.snapshot();
  for (const line of parseReplay(setup).setup) {
    if (line.setup.type === 'clock') throw new Error('no clock lines here');
    const failure = applySetupLine(state, line.setup, game.registries);
    if (failure) throw new Error(failure);
  }
  game.load({ format: 'lantern-nds-save', version: 1, savedAt: '2009-03-22T00:00:00.000Z', state }, 'arrival');
  const out: Played = { state, battles: [], kills: 0, party: structuredClone(state.party), save, said: [], shape: '' };

  let at = 0;
  let moment = game.challengeMoment();
  /** The kept place as it is written, and the step the player was at. */
  let point = null as { json: string; at: number } | null;
  const paths = new Set<string>();
  let sincePoint = 0;
  /** Where the last point stands: its scripts' places, the step, and whether its battle is over. */
  let place = '';
  const tick = () => {
    game.tick();
    const { message } = game.scripts.view();
    if (message?.waitingForInput && message.text !== out.said.at(-1)) out.said.push(message.text);
    sincePoint++;
    if (game.challengeMoment() !== moment) {
      moment = game.challengeMoment();
      if (moment) {
        point = { json: moment.text(), at };
        pathsOf(moment.save().state.frontier!.run, '', paths);
        place = placeOf(moment.save().state.frontier!.run!, at);
        sincePoint = 0;
      }
    }
    // On the idle field the app reads a moment every three seconds; more often here.
    else if (game.canSave() && game.state.tick % 15 === 0) {
      point = { json: JSON.stringify(game.moment()), at };
      place = `${at} idle`;
      sincePoint = 0;
    }
    // The game starts again from the save it has just written (the Tower's REST).
    if (game.hasReset()) throw new Reset();
    if (kill({ game, step: at, sincePoint, place, kills: out.kills })) throw new Killed();
  };
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) tick();
  };
  const press = (b: Button) => {
    game.press(b);
    tick();
    game.release(b);
    tick();
  };
  const until = (what: string, holds: () => boolean, read = true) => {
    for (let n = 0; n < WAIT; n++) {
      if (holds()) return;
      const view = game.scripts.view();
      if (read && !view.yesNo && !view.menu && (view.message?.waitingForInput || view.waitsForAB || view.frontier?.waitsForAB)) press('a');
      else tick();
    }
    throw new Error(`step ${at}: no ${what} after ${WAIT} ticks (${standing(game)})`);
  };
  const play = (step: Step) => {
    if ('menu' in step) {
      until('menu', () => game.scripts.view().menu !== null);
      ticks(12);
      at++;
      for (let i = 0; i < step.menu; i++) press('down');
      press('a');
      until('answer', () => game.scripts.view().menu === null);
    } else if ('yes' in step) {
      until('yes/no', () => game.scripts.view().yesNo !== null);
      ticks(12);
      at++;
      // The question before RETIRE has the cursor on NO.
      if (step.yes) press('up');
      press(step.yes ? 'a' : 'b');
      until('answer', () => game.scripts.view().yesNo === null);
    } else if ('app' in step) {
      until(step.app, () => game.app()?.app === step.app);
      at++;
      for (const key of step.keys) {
        if (typeof key === 'number') ticks(key);
        else if (typeof key === 'object') {
          until('button', () => (game.app() as { button?: number } | null)?.button === 0, false);
          ticks(key.stop);
          game.tap('stop');
          tick();
        } else if (BUTTONS.has(key)) press(key as Button);
        else {
          game.tap(key);
          ticks(3);
        }
      }
      until('end of the app', () => game.app() === null);
    } else if ('walk' in step) {
      until('idle field', () => game.canSave());
      const there = () => game.state.player.x === step.to[0] && game.state.player.z === step.to[1];
      game.press(step.walk);
      until('tile', there);
      game.release(step.walk);
      at++;
      until('idle field', () => game.canSave());
    } else if ('talk' in step) {
      until('idle field', () => game.canSave());
      press(step.talk);
      ticks(12);
      until('idle field', () => game.canSave());
      at++;
      press('a');
    } else {
      until('battle', () => game.battle?.prompting() === true);
      out.battles.push(JSON.stringify(game.battle!.view().battlers.map((b) => [b.side, b.species, b.level, b.hp, b.maxHp])));
      at++;
      const t = { ...untilTarget(game), tick };
      if (step.battle === 'forfeit') {
        game.battleChoose({ kind: 'run' });
        until('question', () => game.battle?.view().prompt?.kind === 'forfeit');
        game.battleChoose({ kind: 'answer', yes: true });
        until('end of the battle', () => !game.inBattle());
      } else if (battleAuto(t, 30000, step.battle === 'win' ? undefined : step.battle) === null) throw new Error(`step ${at}: the battle does not end`);
    }
  };
  // The attendant is talked to, unless the lobby starts by itself (a challenge at REST).
  until('start', () => game.canSave() || game.scripts.running(), false);
  if (!game.scripts.running()) press('a');
  for (;;) {
    try {
      while (at < steps.length) play(steps[at]!);
      let idle = 0;
      until('idle field', () => (idle = game.canSave() ? idle + 1 : 0) > 2);
      break;
    } catch (e) {
      if (!(e instanceof Killed || e instanceof Reset)) throw e;
      if (e instanceof Killed) out.kills++;
      out.said = [];
      const env = kept && e instanceof Killed && point && (!save || pointWins(point.json, save)) ? point.json : save;
      if (!env) throw new Error('killed with nothing to go on from', { cause: e });
      game = make(seed, (json) => (save = json));
      game.load(saveFromJson(env));
      game.onContinue();
      moment = game.challengeMoment();
      if (!kept) at = steps.length;
      else if (env === point?.json) at = point.at;
      sincePoint = 0;
    }
  }
  return { ...out, state: canonicalState(game.state), save, shape: createHash('sha1').update([...paths].sort().join()).digest('hex').slice(0, 8) };
}

const placeOf = ({ script, scene, battle }: FrontierRun, step: number): string => [step, ...(scene ? [scene.context.at] : script!.contexts.map((c) => c.at)).map((p) => `${p.label.replace(/^\w+:/, '')}+${p.pc} ${p.op}`), battle ? battle.outcome : ''].join(' ');

/** The names of every field in a point, down through its lists. */
function pathsOf(v: unknown, path: string, into: Set<string>): void {
  if (Array.isArray(v)) for (const x of v) pathsOf(x, `${path}[]`, into);
  // Records by id: the script's own variables.
  else if (typeof v === 'object' && v !== null && !path.endsWith('.temps')) {
    for (const [k, x] of Object.entries(v)) {
      into.add(`${path}.${k}`);
      pathsOf(x, `${path}.${k}`, into);
    }
  }
}

/** Kills once at every place a challenge stands at, so many ticks after it got there. */
export function atEveryPlace(after: number): (at: { place: string; sincePoint: number }) => boolean {
  const seen = new Set<string>();
  return ({ place, sincePoint }) => place !== '' && sincePoint >= after && !seen.has(place) && seen.add(place) !== undefined;
}

/** What a challenge leaves: the state without the time it took and where the lobby's people walk. */
export function outcome({ state, battles }: Played): object {
  return { ...state, tick: 0, playTime: null, objects: null, battles: battles.filter((b, i) => b !== battles[i - 1]) };
}

/** The test of a facility: the challenge killed at every place it can stand at, early and late in what follows it, ends as one that nothing stopped. */
export function keptChallenge(name: string, setup: string, steps: readonly Step[], shape?: string): void {
  const whole = shared(() => playChallenge(setup, steps));
  if (shape)
    it(`${name}: a point is made of what FRONTIER_RUN_VERSION ${FRONTIER_RUN_VERSION} says (raise it when this changes, with the hash)`, () => expect(whole().shape).toBe(shape));
  for (const after of [1, 40, 500]) {
    it(`${name}, killed ${after} ticks after each place it can stand at`, () => {
      const cut = playChallenge(setup, steps, { kill: atEveryPlace(after) });
      expect(outcome(cut)).toEqual(outcome(whole()));
      // The party went in and came out: neither the challenge's changes nor its items are on it.
      expect(cut.state.party).toEqual(cut.party);
      if (after === 1) expect(cut.kills).toBeGreaterThan(3);
    }, 600000);
  }
}

/** What stands on the screen, in a word. */
function standing(game: Game): string {
  const view = game.scripts.view();
  const box = view.message ? `"${view.message.text.slice(0, 40)}"` : '';
  return [game.inBattle() ? 'battle' : '', game.app()?.app ?? '', view.menu ? 'menu' : '', view.yesNo ? 'yes/no' : '', box, view.frontier ? 'room' : 'field', game.state.player.zone].filter(Boolean).join(' ');
}
