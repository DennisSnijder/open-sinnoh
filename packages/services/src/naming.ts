/**
 * Naming rules (decomp naming_screen.c): the keyboard pages UPPER, lower and Others (5 rows × 13 keys,
 * sCharCodes*, as the message font's Unicode) of the game, the length per kind and the "all spaces
 * keeps the old name" rule. Typed text is user input: only characters the game can enter are taken.
 */
import { newGameRecord, type Registries } from '@opensinnoh/contracts';

const row = (s: string) => {
  const keys = [...s];
  if (keys.length !== 13) throw new Error(`naming: a keyboard row has ${keys.length} keys`);
  return keys;
};

type Pages = readonly (readonly string[][])[];
type KeyboardRegistries = Pick<Registries, 'newGame'>;
type NameRegistries = Pick<Registries, 'newGame' | 'fonts'>;

/** Decomp sCharCodesUpper/Lower/Others (CHAR_SPACE keys enter a space). */
const US_PAGES: Pages = [
  ['ABCDEFGHIJ ,.', 'KLMNOPQRST ’-', 'UVWXYZ     ♂♀', '             ', '0123456789   '].map(row),
  ['abcdefghij ,.', 'klmnopqrst ’-', 'uvwxyz     ♂♀', '             ', '0123456789   '].map(row),
  [',.:;!?   ♂♀  ', '“”‘’()       ', '…·~@#%+-*/=  ', '◉●■▲◆♠♥♦♣★♪  ', '☀☁☂☃☺♚♛☹☽↗↘  '].map(row),
];
/** The keyboard pages of the game (`NewGame.keyboard`: the build's, read from the ROM at import; else the US pages). */
export function keyboardPages(registries: KeyboardRegistries): Pages {
  return newGameRecord(registries as Registries).keyboard?.map((page) => page.map(row)) ?? US_PAGES;
}

/** The Japanese keyboard's keys that change the last character instead of entering one: the voiced and the half-voiced mark (codes 0xD001, 0xD002). */
export const VOICED_KEY = '゛';
export const HALF_VOICED_KEY = '゜';

/** `[plain, voiced or '', small or half-voiced or '']` for each kana (and, for the R button, each letter) with another form. */
const forms = (plain: string, voiced: string, third: string): string[][] => [...plain].map((c, i) => [c, voiced[i] ?? '', third[i] ?? '']);
const HALF_VOICED = forms('はひふへほハヒフヘホ', 'ばびぶべぼバビブベボ', 'ぱぴぷぺぽパピプペポ');
const VOICED = [
  ...HALF_VOICED,
  ...forms('つツ', 'づヅ', 'っッ'),
  ...forms('かきくけこさしすせそたちてとカキクケコサシスセソタチテト', 'がぎぐげござじずぜぞだぢでどガギグゲゴザジズゼゾダヂデド', ''),
];
const FORMS = [
  ...VOICED,
  ...forms('あいうえおやゆよアイウエオヤユヨ', '', 'ぁぃぅぇぉゃゅょァィゥェォャュョ'),
  ...forms('ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ', '', 'ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ'),
];
/** What a mark's key makes of a kana: the marked form (a small or otherwise marked one too), a marked one plain again. */
const marked = (rows: string[][], column: 1 | 2, c: string): string | undefined => {
  const row = rows.find((r) => r.includes(c));
  return row && (row[column] === c ? row[0] : row[column]);
};
/** The R button's: the kana's next form. */
const nextForm = (c: string): string | undefined => {
  const row = FORMS.find((r) => r.includes(c))?.filter(Boolean);
  return row && row[(row.indexOf(c) + 1) % row.length];
};

/** The Korean syllables' parts in Unicode's order (a syllable is 0xAC00 + (initial × 21 + vowel) × 28 + final), and what two of them make. */
const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const VOWELS = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const FINALS = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const DOUBLES = new Map(['ㅗㅏㅘ', 'ㅗㅐㅙ', 'ㅗㅣㅚ', 'ㅜㅓㅝ', 'ㅜㅔㅞ', 'ㅜㅣㅟ', 'ㅡㅣㅢ', 'ㄱㅅㄳ', 'ㄴㅈㄵ', 'ㄴㅎㄶ', 'ㄹㄱㄺ', 'ㄹㅁㄻ', 'ㄹㅂㄼ', 'ㄹㅅㄽ', 'ㄹㅌㄾ', 'ㄹㅍㄿ', 'ㄹㅎㅀ', 'ㅂㅅㅄ'].map((s) => [s.slice(0, 2), s[2]!]));
const SYLLABLES = 0xac00;
const isSyllable = (c: string) => c >= '가' && c <= '힣';
const isJamo = (c: string) => INITIALS.includes(c) || VOWELS.includes(c);
const syllable = (initial: number, vowel: number, final = 0) => String.fromCharCode(SYLLABLES + (initial * VOWELS.length + vowel) * FINALS.length + final);
const partsOf = (c: string): [number, number, number] => {
  const n = c.charCodeAt(0) - SYLLABLES;
  return [Math.floor(n / FINALS.length / VOWELS.length), Math.floor(n / FINALS.length) % VOWELS.length, n % FINALS.length];
};
/** The character `last` becomes with the letter `c` put to it, or undefined when they do not go together. */
function joined(last: string, c: string): string | undefined {
  if (!isSyllable(last)) return INITIALS.includes(last) && VOWELS.includes(c) ? syllable(INITIALS.indexOf(last), VOWELS.indexOf(c)) : undefined;
  const [initial, vowel, final] = partsOf(last);
  const double = DOUBLES.get((final ? FINALS : VOWELS)[final || vowel]! + c);
  if (double) return final ? syllable(initial, vowel, FINALS.indexOf(double)) : syllable(initial, VOWELS.indexOf(double));
  return !final && FINALS.includes(c) ? syllable(initial, vowel, FINALS.indexOf(c)) : undefined;
}
/** The consonant a syllable's final gives up to a vowel after it: the final, or a double one's second part. */
function lastConsonant(c: string): string | undefined {
  const final = isSyllable(c) && partsOf(c)[2];
  if (!final) return undefined;
  return [...DOUBLES].find(([, double]) => double === FINALS[final])?.[0][1] ?? FINALS[final];
}

/** The game's font: which syllables a Korean name can hold (the 2350 of KS X 1001 and five more). */
const fontChars = (registries: NameRegistries): string => registries.fonts.get(newGameRecord(registries as Registries).messageFont)!.chars;

/** Every character a name can hold in the game: its keys, the kana the marks make, the syllables the letters make. */
function nameChars(registries: NameRegistries): ReadonlySet<string> {
  const keys = new Set(keyboardPages(registries).flat(2));
  const marks = keys.delete(VOICED_KEY);
  keys.delete(HALF_VOICED_KEY);
  if (marks) for (const c of FORMS.flat()) if (c) keys.add(c);
  if (keys.has('ㄱ')) for (const c of fontChars(registries)) if (isSyllable(c)) keys.add(c);
  return keys;
}

/** The ways to write a typed character the game may have: itself, its plain or its full-width form (Japanese), the long mark's minus. */
const spellings = (c: string): string[] => {
  const plain = c === 'ー' ? '-' : c.normalize('NFKC');
  const code = plain.length === 1 ? plain.charCodeAt(0) : 0;
  return [c, plain, plain === ' ' ? '　' : code > 0x20 && code < 0x7f ? String.fromCharCode(code + 0xfee0) : plain];
};

/**
 * Typed text as the game's characters; what it has no character for is left out. Straight quotes become the DS's curly
 * ones, half-width kana whole ones, and in Japanese a letter, digit or space its full-width form.
 */
export function typedChars(text: string, registries: NameRegistries): string[] {
  const chars = nameChars(registries);
  const whole = text.replace(/[\uff66-\uff9f]+/g, (kana) => kana.normalize('NFKC')).normalize('NFC');
  return [...whole.replace(/'/g, '’').replace(/"/g, '”')].flatMap((c) => spellings(c).find((s) => chars.has(s)) ?? []);
}

/**
 * The name being entered (naming_screen.c). Japanese: the mark keys and `nextForm` change the last kana. Korean: the
 * keys are single letters, put together into the last syllable while it is `composing`; a vowel after a syllable with a
 * final takes that consonant along into a new one, and `erase` takes the letters back one at a time.
 */
export interface NameEntry {
  text(): string;
  /** The last character still takes letters (Korean). */
  composing(): boolean;
  full(): boolean;
  /** A key, or a typed character; false when nothing changed. */
  enter(c: string): boolean;
  /** The last kana's or letter's next form (the Japanese game's R button); false when it has none. */
  nextForm(): boolean;
  erase(): boolean;
  /** The last character is done (a page change). */
  settle(): void;
}

export function nameEntry(registries: NameRegistries, maxLength: number, initial: string): NameEntry {
  const name = [...initial];
  /** What the last character was with each letter put to it so far, itself last; empty once it is done. */
  let steps: string[] = [];
  const full = () => name.length >= maxLength;
  const add = (c: string, next: string[] = []): boolean => {
    if (full()) return false;
    name.push(c);
    steps = next;
    return true;
  };
  const change = (c: string | undefined): boolean => {
    if (!c) return false;
    name[name.length - 1] = c;
    return true;
  };
  const inFont = (c: string | undefined): c is string => !!c && fontChars(registries).includes(c);
  const letter = (c: string): boolean => {
    const last = steps.at(-1);
    if (!last) return add(c, [c]);
    const whole = joined(last, c);
    if (inFont(whole)) {
      steps.push(whole);
      return change(whole);
    }
    const consonant = VOWELS.includes(c) ? lastConsonant(last) : undefined;
    if (!consonant || full()) return add(c, [c]);
    const next = joined(consonant, c);
    if (!inFont(next)) return add(c, [c]);
    change(steps.at(-2));
    return add(next, [consonant, next]);
  };
  return {
    text: () => name.join(''),
    composing: () => steps.length > 0,
    full,
    enter(c) {
      const last = name.at(-1);
      if (c === VOICED_KEY || c === HALF_VOICED_KEY) return change(last && (c === VOICED_KEY ? marked(VOICED, 1, last) : marked(HALF_VOICED, 2, last)));
      return isJamo(c) ? letter(c) : add(c);
    },
    nextForm: () => change(name.length ? nextForm(name.at(-1)!) : undefined),
    erase() {
      if (!name.length) return false;
      steps.pop();
      if (steps.length) return change(steps.at(-1));
      name.pop();
      return true;
    },
    settle: () => void (steps = []),
  };
}

/** The name OK gives: null (unchanged) when empty or all spaces (decomp NamingScreen_IsRawStringAllSpaces), trailing spaces kept as typed. */
export function finishName(text: string): string | null {
  return text.trim() === '' ? null : text;
}
