/**
 * The Easy Chat word picker (decomp applications/easy_chat, opened by ScrCmd_ChooseCustomMessageWord(s)): the blanks,
 * CONFIRM and CANCEL, then the words by group (GROUP MODE) or by first letter (ABC MODE; SELECT or the touch screen's
 * buttons switch, main.c), in two columns. A word fills the blank and the cursor moves on; once every blank is filled,
 * "Is this your answer?". B on the blanks asks "Quit without doing anything?". The groups are the word banks themselves
 * (decomp easy_chat_word_list.c sorts its own lists): POKéMON lists the seen species, MOVE the moves once the game was
 * completed, TOUGH WORDS the unlocked ones; a group or letter without words shows as closed. Every greeting is offered
 * (the DS locks the other languages' ones).
 *
 * Sentence mode (EASY_CHAT_TYPE_SENTENCE: a line of Mail): the same blanks inside a sentence; left and right turn through
 * the 100 sentences, keeping the words.
 */
import { bySharedSource, JAPANESE, KOREAN, type Button, type Id } from '@opensinnoh/core';
import { EASY_CHAT_GENERAL, EASY_CHAT_SENTENCE_BANKS, MAIL, type EasyChatBank, type EasyChatView, type GameState, type MailSentence, type Registries } from '@opensinnoh/contracts';
import { easyChatWord, gameLanguage, isToughWordUnlocked, wordOrder, WORD_NONE } from '@opensinnoh/services';
import { INSTANT, menuDialog, menuSe, type MenuContext } from './context.ts';
import { tapIndex, type Screen, type Step } from './stack.ts';
import { MenuText } from './strings.ts';

type Input = { button: Button } | { tap: string };

/** The words' rows shown at once (two columns). */
export const EASY_CHAT_ROWS = 5;
const COLUMNS = 2;
/** The cursor, the switch of modes, a group without words. */
const SE = { select: 1500, mode: 1508, closed: 1522 } as const;
const TEXT = {
  prompt: 'pl_msg_00000437_00007', confirm: 'pl_msg_00000437_00006', quit: 'pl_msg_00000437_00008', yes: 'pl_msg_00000437_00009', no: 'pl_msg_00000437_00010',
  group: 'pl_msg_00000437_00011', letter: 'pl_msg_00000437_00012', ok: 'pl_msg_00000438_00000', cancel: 'pl_msg_00000438_00001',
} as const;
/** Decomp EasyChatGroup: its EasyChatGroups label and banks; the species' and the moves' second groups start at the letters' `second`. */
const GROUPS: readonly { label: string; banks: readonly EasyChatBank[]; half?: 0 | 1 }[] = [
  { label: 'EasyChatGroups_Text_Pokemon', banks: ['TEXT_BANK_SPECIES_NAME'], half: 0 },
  { label: 'EasyChatGroups_Text_Pokemon2', banks: ['TEXT_BANK_SPECIES_NAME'], half: 1 },
  { label: 'EasyChatGroups_Text_Move', banks: ['TEXT_BANK_MOVE_NAMES_UPPERCASE'], half: 0 },
  { label: 'EasyChatGroups_Text_Move2', banks: ['TEXT_BANK_MOVE_NAMES_UPPERCASE'], half: 1 },
  { label: 'EasyChatGroups_Text_Status', banks: ['TEXT_BANK_POKEMON_TYPE_NAMES', 'TEXT_BANK_ABILITY_NAMES_UPPERCASE'] },
  { label: 'EasyChatGroups_Text_Trainer', banks: ['TEXT_BANK_TRAINER_WORDS'] },
  { label: 'EasyChatGroups_Text_People', banks: ['TEXT_BANK_PEOPLE_WORDS'] },
  { label: 'EasyChatGroups_Text_Greetings', banks: ['TEXT_BANK_GREETINGS'] },
  { label: 'EasyChatGroups_Text_Lifestyle', banks: ['TEXT_BANK_LIFESTYLE_WORDS'] },
  { label: 'EasyChatGroups_Text_Feelings', banks: ['TEXT_BANK_FEELINGS'] },
  { label: 'EasyChatGroups_Text_ToughWords', banks: ['TEXT_BANK_TOUGH_WORDS'] },
  { label: 'EasyChatGroups_Text_Union', banks: ['TEXT_BANK_UNION_WORDS'] },
];
/**
 * The entries that are in no list of the ROM (easy_chat_word_list.c; the same in every language): each name bank's "-----", the
 * ??? type, and the moves and abilities of Pokémon that were still to be given away: Judgment, Dark Void, Seed Flare, Multitype
 * and Bad Dreams. A save may hold one of these, and shows it.
 */
const UNLISTED: Partial<Record<EasyChatBank, readonly number[]>> = {
  TEXT_BANK_MOVE_NAMES_UPPERCASE: [0, 449, 464, 465],
  TEXT_BANK_POKEMON_TYPE_NAMES: [9],
  TEXT_BANK_ABILITY_NAMES_UPPERCASE: [0, 121, 123],
};
const CLOSED = 'EasyChatGroups_Text_QuestionMarks';
const CANCEL = 'EasyChatGroups_Text_Cancel';
/**
 * ABC MODE's table (decomp sABCModeChars; the Japanese and the Korean ROM's own): its rows with a space where there is no
 * letter, the columns' and rows' places, and the letter the species' and the moves' second groups start at. The last
 * letter ("!") is every other first character.
 */
interface Letters {
  rows: readonly string[];
  x: readonly number[];
  y: number;
  height: number;
  half: string;
}
const LATIN: Letters = { rows: ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ   !'], x: Array.from({ length: 10 }, (_, i) => 28 + 16 * i), y: 12, height: 16, half: 'M' };
const ASIAN: Readonly<Record<number, Letters>> = {
  [JAPANESE]: {
    rows: ['あいうえおなにぬねのやゆよ', 'かきくけこはひふへほわ！ ', 'さしすせそまみむめも   ', 'たちつてとらりるれろ   '],
    x: [0, 13, 26, 39, 52, 78, 91, 104, 117, 130, 156, 169, 182], y: 0, height: 16, half: 'な',
  },
  // The syllables' first consonants (ㄱ to ㅅ, ㅇ to ㅎ), as a syllable's decomposition writes them.
  [KOREAN]: { rows: ['\u1100\u1102\u1103\u1105\u1106\u1107\u1109 ', '\u110b\u110c\u110e\u110f\u1110\u1111\u1112!'], x: Array.from({ length: 8 }, (_, i) => 30 + 20 * i), y: 18, height: 20, half: '\u1109' },
};
/** A first letter's own: katakana as hiragana, a doubled consonant (ㄲ) as the single one. */
const plainLetter = (c: string): string => {
  if (c >= 'ァ' && c <= 'ヶ') return String.fromCharCode(c.charCodeAt(0) - 0x60);
  return /[\u1101\u1104\u1108\u110a\u110d]/.test(c) ? String.fromCharCode(c.charCodeAt(0) - 1) : c;
};

/** The rows of the groups, for the cursor (decomp adjacentGroups). CANCEL is below them all. */
const GROUP_ROWS: readonly (readonly (number | undefined)[])[] = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]];

/** A table's letters in the ROM's order ("!" is the last), their places and rows, and where a word files in it. */
function letterTable({ rows, x, y, height, half }: Letters) {
  const other = (letter: string) => Number(!/\p{L}/u.test(letter));
  const letters = rows
    .flatMap((row, r) => [...row].map((letter, c) => ({ letter, at: { x: x[c]!, y: y + r * height } })))
    .filter((l) => l.letter !== ' ')
    .sort((a, b) => other(a.letter) - other(b.letter) || (a.letter < b.letter ? -1 : 1));
  const index = (letter: string) => letters.findIndex((l) => l.letter === letter);
  return {
    letters,
    rows: rows.map((row) => [...row].map((letter) => (letter === ' ' ? undefined : index(letter)))),
    half: index(half),
    /** By the word's first letter or figure: without accents (¿QUÉ? is under Q, ガ under か), katakana as hiragana. */
    letterOf(text: string): number {
      const first = /[\p{L}\p{N}]/u.exec(text.normalize('NFD'))?.[0].toUpperCase() ?? '';
      const at = index(plainLetter(first));
      return at < 0 ? letters.length - 1 : at;
    },
  };
}
type LetterTable = ReturnType<typeof letterTable>;

export const EASY_CHAT_MESSAGES = [...Object.values(TEXT), ...GROUPS.map((g) => g.label), CLOSED, CANCEL];
const SENTENCE = 'EasyChat_Text_ChooseWordOrPhrase';

/** A listed word: its number (`easyChatWord`), its text record and that text. */
interface Word {
  word: number;
  id: Id;
  text: string;
}

/**
 * A group's words: each bank's named entries, the duplicates the decomp keeps (sDummy*) once, in the game language's
 * order (services `wordOrder`: the localized ROMs' own word lists' order).
 */
function groupWords(registries: Registries, text: MenuText, state: GameState, table: LetterTable, { banks, half }: (typeof GROUPS)[number]): Word[] {
  const seen = new Set(state.pokedex.seen);
  const words = new Map<string, Word>();
  const ns = text.ns;
  for (const bank of banks) {
    // Decomp EasyChatWordList_ProcessMoves: none before the Hall of Fame.
    if (bank === 'TEXT_BANK_MOVE_NAMES_UPPERCASE' && state.records.hallOfFame === null) continue;
    const messages = registries.textBanks.get(`${ns}:${bank}` as Id)!.messages;
    messages.forEach((id, entry) => {
      if (bank === 'TEXT_BANK_SPECIES_NAME') {
        const species = bySharedSource(registries.species, entry)?.id;
        if (!species || !seen.has(species)) return;
      }
      if (bank === 'TEXT_BANK_TOUGH_WORDS' && !isToughWordUnlocked(state.unlockedToughWords, entry)) return;
      const s = text.text(id);
      if (!s || UNLISTED[bank]?.includes(entry) || words.has(s)) return;
      // A figure (10만볼트) is before every letter.
      if (half !== undefined && half !== Number(table.letterOf(s) >= table.half && !/^\p{N}/u.test(s))) return;
      words.set(s, { word: easyChatWord(registries, bank, entry), id, text: s });
    });
  }
  return sorted(registries, [...words.values()]);
}

function sorted(registries: Registries, words: Word[]): Word[] {
  const order = wordOrder(gameLanguage(registries));
  return words.sort((a, b) => order(a.text, b.text));
}

export function easyChatScreen(ctx: MenuContext, count: 1 | 2, done: (words: number[] | null) => Step): Screen {
  return picker(ctx, new MenuText(ctx.registries, EASY_CHAT_MESSAGES), { count, done });
}

/** The sentence `s` with its words in place. */
export const sentenceText = (t: MenuText, s: MailSentence): string => t.text(s.template, ...s.words.map((w) => t.text(w)));

/** Sentence mode: starts from `initial` or the first general sentence; `done(null)` leaves it as it was. */
export function easyChatSentenceScreen(ctx: MenuContext, initial: MailSentence | null, done: (sentence: MailSentence | null) => Step): Screen {
  return picker(ctx, new MenuText(ctx.registries, [...EASY_CHAT_MESSAGES, SENTENCE]), { initial, done });
}

type Kind = { count: 1 | 2; done: (words: number[] | null) => Step } | { initial: MailSentence | null; done: (sentence: MailSentence | null) => Step };

function picker(ctx: MenuContext, t: MenuText, kind: Kind): Screen {
  const { registries, state } = ctx;
  const se = (n: number): undefined => {
    menuSe(ctx, n);
  };
  const dialog = menuDialog(ctx, { yes: t.message(TEXT.yes), no: t.message(TEXT.no), ...INSTANT });
  const banks = 'initial' in kind ? EASY_CHAT_SENTENCE_BANKS.map((b) => registries.textBanks.get(`${t.ns}:${b}` as Id)!.messages) : [];
  const sentences = banks.flat();
  const words: (Word | null)[] = Array.from({ length: 'count' in kind ? kind.count : MAIL.words }, () => null);
  let sentence = 0;
  if ('initial' in kind) {
    sentence = sentences.indexOf(kind.initial?.template ?? banks[EASY_CHAT_GENERAL]![0]!);
    if (sentence < 0) throw new Error(`easy chat: ${kind.initial?.template} is no sentence`);
    // A word's number only matters to group mode's scripts.
    kind.initial?.words.forEach((id, i) => (words[i] = { word: WORD_NONE, id, text: t.text(id) }));
  }
  /** The sentence's bank (decomp EasyChatSentenceType). */
  const sentenceKind = (): number => {
    let end = 0;
    return banks.findIndex((b) => sentence < (end += b.length));
  };
  /** The sentence as lines of text and blanks (their indexes). */
  const BLANKS = ['\ue000', '\ue001'];
  const lines = (): (string | number)[][] =>
    t.text(sentences[sentence]!, ...BLANKS).split('\n').map((line) => line.split(/([\ue000\ue001])/).filter((p) => p !== '').map((p) => (BLANKS.includes(p) ? BLANKS.indexOf(p) : p)));
  /** The blanks to fill: all of the word pickers', the shown sentence's. */
  const count = (): number => ('count' in kind ? kind.count : lines().flat().filter((p) => typeof p === 'number').length);
  const table = letterTable(ASIAN[gameLanguage(registries)] ?? LATIN);
  const byGroup = GROUPS.map((g) => groupWords(registries, t, state, table, g));
  const byLetter = (() => {
    const once = new Map<string, Word>();
    for (const w of byGroup.flat()) if (!once.has(w.text)) once.set(w.text, w);
    const lists = table.letters.map((): Word[] => []);
    for (const w of sorted(registries, [...once.values()])) lists[table.letterOf(w.text)]!.push(w);
    return lists;
  })();
  let by: EasyChatView['by'] = 'group';
  const lists = () => (by === 'group' ? byGroup : byLetter);
  const list = () => lists()[group]!;
  let mode: EasyChatView['mode'] = 'slots';
  let slot = 0;
  /** CONFIRM (0) or CANCEL (1), with the cursor below the blanks. */
  let button: 0 | 1 | null = null;
  let group = 0;
  /** The column the cursor left for the lists' CANCEL. */
  let column = 0;
  let cursor = 0;
  let top = 0;

  const ask = (): Step =>
    dialog.confirm(t.printMessage(TEXT.confirm), (yes) => {
      if (!yes) return;
      const picked = words.slice(0, count()).map((w) => w!);
      return 'count' in kind ? kind.done(picked.map((w) => w.word)) : kind.done({ template: sentences[sentence]!, words: picked.map((w) => w.id) });
    });
  const quit = (): Step => dialog.confirm(t.printMessage(TEXT.quit), (yes) => (yes ? kind.done(null) : undefined));
  /** The first blank without a word, or -1. */
  const empty = () => words.slice(0, count()).indexOf(null);
  const turn = (by: 1 | -1): undefined => {
    se(SE.select);
    sentence = (sentence + by + sentences.length) % sentences.length;
    slot = 0;
    button = null;
  };
  /** CONFIRM: every blank needs a word. */
  const confirm = (): Step => {
    se(SE.select);
    button = 0;
    return empty() < 0 ? ask() : dialog.say(t.printMessage(TEXT.prompt));
  };
  const openGroups = (s: number): undefined => {
    se(SE.select);
    slot = s;
    button = null;
    mode = 'groups';
    group = 0;
  };
  const closeGroups = (): undefined => {
    se(SE.select);
    mode = 'slots';
  };
  const openGroup = (g: number): undefined => {
    if (g === lists().length) return closeGroups();
    if (!lists()[g]!.length) return se(SE.closed);
    se(SE.select);
    group = g;
    mode = 'words';
    cursor = 0;
    top = 0;
  };
  const switchTo = (to: EasyChatView['by']): undefined => {
    if (to === by) return;
    se(SE.mode);
    by = to;
    group = 0;
    if (mode === 'words') mode = 'groups';
  };
  const pick = (i: number): Step => {
    const w = list()[i];
    if (!w) return;
    se(SE.select);
    words[slot] = w;
    mode = 'slots';
    if (empty() >= 0) return void (slot = empty());
    return ask();
  };
  /** The lists' cursor: around a row, down a column to CANCEL and on from it. */
  const moveGroup = (b: Button): undefined => {
    const rows = by === 'group' ? GROUP_ROWS : table.rows;
    const cancel = lists().length;
    const to = (() => {
      if (group === cancel) {
        const stops = rows.map((r) => r[column]).filter((g) => g !== undefined);
        return b === 'up' ? stops.at(-1)! : b === 'down' ? stops[0]! : group;
      }
      const row = rows.findIndex((r) => r.includes(group));
      const at = rows[row]!.indexOf(group);
      if (b === 'left' || b === 'right') {
        const stops = rows[row]!.filter((g) => g !== undefined);
        return stops[(stops.indexOf(group) + (b === 'left' ? -1 : 1) + stops.length) % stops.length]!;
      }
      column = at;
      return rows[row + (b === 'up' ? -1 : 1)]?.[at] ?? cancel;
    })();
    if (to === group) return;
    se(SE.select);
    group = to;
  };
  const moveWord = (to: number): undefined => {
    const n = list().length;
    // Down past a short last row stays in the first column.
    const at = to === n && n % COLUMNS === 1 ? to - 1 : to;
    if (at < 0 || at >= n || at === cursor) return;
    se(SE.select);
    cursor = at;
    const row = Math.floor(cursor / COLUMNS);
    top = Math.max(row - EASY_CHAT_ROWS + 1, Math.min(top, row));
  };
  /** A page of rows up or down, the cursor on the same row of the screen. */
  const page = (dir: 1 | -1): undefined => {
    const last = Math.max(0, Math.ceil(list().length / COLUMNS) - EASY_CHAT_ROWS);
    const to = Math.max(0, Math.min(last, top + dir * EASY_CHAT_ROWS));
    if (to === top) return;
    se(SE.select);
    cursor = Math.min(list().length - 1, cursor + (to - top) * COLUMNS);
    top = to;
  };
  const slotsInput = (b: Button): Step => {
    const last = Math.max(0, count() - 1);
    if (button !== null) {
      if (b === 'a') return button === 0 ? confirm() : (se(SE.select), quit());
      if (b === 'left' || b === 'right') button = button === 0 ? 1 : 0;
      else if (b === 'up') [button, slot] = [null, last];
      else if (b === 'start') button = 0;
      else return;
      return se(SE.select);
    }
    const sentences = !('count' in kind);
    if (sentences && (b === 'left' || b === 'right')) return turn(b === 'right' ? 1 : -1);
    if (b === 'a' && count()) return openGroups(slot);
    if (b === 'down' ? !sentences || slot === last : b === 'start' || b === 'a') button = 0;
    else if (b === 'down' || b === 'right') {
      if (slot === last) return;
      slot++;
    } else if (b === (sentences ? 'up' : 'left')) {
      if (slot === 0) return;
      slot--;
    } else return;
    se(SE.select);
  };

  return {
    view(): EasyChatView {
      const open = mode === 'words' ? list() : [];
      return {
        app: 'easy-chat',
        prompt: t.message('count' in kind ? TEXT.prompt : SENTENCE),
        slots: words.slice(0, count()).map((w) => w?.text ?? ''),
        ...('count' in kind ? {} : { sentence: { lines: lines(), kind: sentenceKind() } }),
        buttons: { labels: [t.message(TEXT.ok), t.message(TEXT.cancel)], cursor: mode === 'slots' ? button : null },
        mode,
        cursor: mode === 'slots' ? slot : mode === 'groups' ? group : cursor,
        by,
        modes: [t.message(TEXT.group), t.message(TEXT.letter)],
        groups: [...lists().map((l, g) => ({ ...(by === 'letter' ? { label: table.letters[g]!.letter, at: table.letters[g]!.at } : { label: t.message(l.length ? GROUPS[g]!.label : CLOSED) }), empty: !l.length })), { label: t.message(CANCEL), empty: false }],
        words: open.map((w) => w.text),
        top,
        rows: EASY_CHAT_ROWS,
        message: dialog.message(),
        yesNo: dialog.yesNo(),
      };
    },
    dialog,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if ('tap' in i) {
        if (i.tap === 'back') return this.input({ button: 'b' });
        if (i.tap === 'by:group' || i.tap === 'by:letter') return switchTo(i.tap === 'by:group' ? 'group' : 'letter');
        const s = tapIndex(i.tap, 'slot');
        if (s !== null && s >= 0 && s < count()) return openGroups(s);
        if (mode === 'slots') {
          if (i.tap === 'confirm') return confirm();
          if (i.tap === 'cancel') return se(SE.select), quit();
          if (!('count' in kind) && (i.tap === 'sentence:prev' || i.tap === 'sentence:next')) return turn(i.tap === 'sentence:next' ? 1 : -1);
        }
        const g = tapIndex(i.tap, 'group');
        if (g !== null && mode === 'groups' && g >= 0 && g <= lists().length) return openGroup(g);
        if (mode !== 'words') return;
        const w = tapIndex(i.tap, 'word');
        if (w !== null) return pick(w);
        // `word:<text id>`: the listed word with that text, wherever the game language sorts it (replays).
        const named = /^word:([a-z0-9-]+:\S+)$/.exec(i.tap)?.[1];
        if (named) {
          const at = list().findIndex((x) => x.text === t.text(named as Id));
          if (at < 0) throw new Error(`easy chat: ${named} is not a word of the open group`);
          return pick(at);
        }
        if (i.tap === 'up' || i.tap === 'down') return page(i.tap === 'up' ? -1 : 1);
        return;
      }
      const b = i.button;
      if (b === 'select') return switchTo(by === 'group' ? 'letter' : 'group');
      if (mode === 'slots') {
        if (b === 'b') return se(SE.select), quit();
        return slotsInput(b);
      }
      if (mode === 'groups') {
        if (b === 'a') return openGroup(group);
        if (b === 'b') return closeGroups();
        if (b === 'up' || b === 'down' || b === 'left' || b === 'right') moveGroup(b);
        return;
      }
      if (b === 'a') return pick(cursor);
      if (b === 'b') return se(SE.select), (mode = 'groups'), undefined;
      if (b === 'left' || b === 'right') moveWord(cursor % COLUMNS ? cursor - 1 : cursor + 1);
      else if (b === 'up' || b === 'down') moveWord(cursor + (b === 'up' ? -COLUMNS : COLUMNS));
      else if (b === 'l' || b === 'r') page(b === 'l' ? -1 : 1);
    },
  };
}
