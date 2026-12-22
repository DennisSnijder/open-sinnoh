/**
 * The ranking machines of Jubilife TV's third floor (decomp rankings_machine.c, rankings.c; behaviour only): a list of
 * the machine's records, then the chosen record's ranking with its explanation in the message box. Machines 0–2 are the
 * global room's (Battle Tower, Pokémon, Contests), 3–5 the group room's. The other entries of a ranking come only from
 * mixing records over wireless (docs/scope.md), so the player's own row is the whole ranking, and SELECT's deletion of
 * another player's entry has nothing to delete (the DS refuses the player's own).
 */
import type { GameState, InputFrame } from '@opensinnoh/contracts';
import { recordStreak, TOWER_MODE, TOWER_RECORDS } from '@opensinnoh/services';
import { TEXT_SPEED, TextPrinter, toPrintOps } from '@opensinnoh/text';
import { MENU_RESULT, ScriptMenu } from './menu.ts';
import { formatNumber, PADDING_SPACES } from './m1b-ops.ts';
import { measureText } from './ops.ts';
import type { Handler, Runner } from './runner.ts';

/** TEXT_BANK_RANKINGS_MACHINE and its RankingsMachine_Text_* numbers; titles and explanations are one per record. */
const TEXT = { bank: 532, title: 0, exit: 13, entry: 14, which: 22, explanation: 23 } as const;
/** RankingsMachine_Text_*Value. */
const VALUE = { wins: 15, streak: 16, ribbons: 17, hatched: 18, pokemon: 19, percent: 20, contestWins: 21 } as const;
/** Decomp RECORD_* (generated/game_records.txt). */
const RECORD = { caught: 9, fished: 10, hatched: 11, defeated: 41, contests: 90, linkContests: 91, contestWins: 92, linkContestWins: 93, ribbons: 94 } as const;
/** Window_Add(…, 4, 1, 24, …): the list and the ranking at tile (4, 1), 24 tiles wide; the ranking 12 tiles high, its text 8 px in. */
const WINDOW = { x: 4, y: 1, width: 24, rankingHeight: 12, margin: 8 } as const;
const TILE = 8;
const SE_CONFIRM = 1500;

interface Ranked {
  value: (s: GameState) => number;
  max: number;
  digits: number;
  text: number;
}

const count = (s: GameState, id: number) => s.records.counts[id] ?? 0;
const streak = (mode: number): Ranked => ({ value: (s) => recordStreak(s, mode), max: 9999, digits: 4, text: VALUE.wins });
const pokemon = (id: number, text: number): Ranked => ({ value: (s) => count(s, id), max: 999999, digits: 6, text });
const contestWins = (s: GameState) => count(s, RECORD.contestWins) + count(s, RECORD.linkContestWins);
const share = (n: number, of: number) => (of > 0 ? Math.floor(n / of) : 0);

/** The records in RANKING_STAT_* order, by category (decomp GetRecordValues, sRecordsPrintingData). */
const CATEGORIES: Ranked[][] = [
  [
    streak(TOWER_MODE.single),
    streak(TOWER_MODE.double),
    streak(TOWER_MODE.multi),
    streak(TOWER_MODE.linkMulti),
    streak(TOWER_MODE.wifi),
    { value: (s) => share(count(s, TOWER_RECORDS.victories), count(s, TOWER_RECORDS.challenges)), max: 7, digits: 1, text: VALUE.streak },
  ],
  [pokemon(RECORD.defeated, VALUE.pokemon), pokemon(RECORD.caught, VALUE.pokemon), pokemon(RECORD.hatched, VALUE.hatched), pokemon(RECORD.fished, VALUE.pokemon)],
  [
    { value: contestWins, max: 9999, digits: 4, text: VALUE.contestWins },
    { value: (s) => share(contestWins(s) * 100, count(s, RECORD.contests) + count(s, RECORD.linkContests)), max: 100, digits: 4, text: VALUE.percent },
    { value: (s) => count(s, RECORD.ribbons), max: 65535, digits: 5, text: VALUE.ribbons },
  ],
];

export function rankingsHandlers(r: Runner): Record<string, Handler> {
  const text = (n: number) => r.textOf(r.bankText(TEXT.bank, n));
  const line = (n: number, slots: string[] = []) => r.plainSlots(text(n), slots);
  const say = (n: number) => (r.ui.message = { printer: new TextPrinter(toPrintOps(text(n)), { speed: TEXT_SPEED.instant }) });
  return {
    start_rankings_machine: (t, c, a) => {
      const machine = r.val(t, a[0]);
      const category = machine % CATEGORIES.length;
      const records = CATEGORIES[category]!;
      const first = CATEGORIES.slice(0, category).reduce((n, x) => n + x.length, 0);
      const list = new ScriptMenu({ x: WINDOW.x, y: WINDOW.y }, 0, true, TEXT.bank);
      records.forEach((_, i) => list.add({ text: line(TEXT.title + first + i), index: i }));
      list.add({ text: line(TEXT.exit), index: MENU_RESULT.cancel });
      list.show('list', (s) => measureText(r, s), 1, WINDOW.width);
      const openList = () => {
        r.ui.floorWindow = null;
        r.ui.menu = list;
        say(TEXT.which);
      };
      const openRanking = (i: number) => {
        const { value, max, digits, text: label } = records[i]!;
        const shown = line(label, [formatNumber(Math.min(max, value(r.state)), PADDING_SPACES, digits)]);
        const width = WINDOW.width * TILE;
        r.ui.menu = null;
        const lines = [
          { text: line(TEXT.entry, ['1', r.state.names.player]), x: WINDOW.margin, y: 0 },
          { text: shown, x: width - measureText(r, shown) - WINDOW.margin, y: 0 },
        ];
        r.ui.floorWindow = { view: { x: WINDOW.x * TILE, y: WINDOW.y * TILE, width, height: WINDOW.rankingHeight * TILE, lines }, thread: t, closeVar: null };
        say(TEXT.explanation + first + i);
      };
      openList();
      return r.pause(c, (input: InputFrame) => {
        const tap = input.touch?.screen === 'main' && !r.lastTouch ? input.touch : null;
        if (r.ui.floorWindow) {
          if (!tap && !input.pressed.includes('a') && !input.pressed.includes('b')) return false;
          r.playFieldSe(SE_CONFIRM);
          openList();
          return false;
        }
        const before = list.current;
        const picked = list.step(input, tap);
        if (picked !== null || list.current !== before) r.playFieldSe(SE_CONFIRM);
        if (picked === null) return false;
        if (picked !== MENU_RESULT.cancel) {
          openRanking(picked);
          return false;
        }
        r.ui.menu = null;
        r.ui.message = null;
        return true;
      });
    },
  };
}
