/**
 * The game language's rules (the base pack's NewGame `language`, decomp GAME_LANGUAGE; core ENGLISH, GERMAN …):
 * the order of the DS's sorted name and word lists, and a name's first letter for the A–Z groups.
 */
import { ENGLISH, forLanguage, FRENCH, GERMAN, ITALIAN, JAPANESE, KOREAN, SPANISH } from '@opensinnoh/core';
import { dexOf, type Registries } from '@opensinnoh/contracts';

/** The game's language (core `Dex.language`). */
export const gameLanguage = (registries: Registries): number => dexOf(registries).language;

type Order = (a: string, b: string) => number;

const byCodeUnit: Order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * The localized builds' order: letters only (spaces, hyphens and punctuation left out, an accented letter as the plain one, the
 * Spanish Ñ after N). It gives exactly the German, French, Spanish and Italian ROMs' sorted lists: the Pokédex A–Z list
 * (zukan_data member 13; M. MIME sorts as MMIME) and the Easy Chat word lists in the arm9 (a word with a space, a comma or a
 * leading ¿ sorts as if written without it). The Korean Pokédex list has the same rule; the Japanese one too, with the long
 * mark read as one (its character is a full-width minus in the game's font).
 */
const byLetters = (locale: string): Order => new Intl.Collator(locale, { ignorePunctuation: true }).compare;
const japanese = byLetters('ja');
const byKana: Order = (a, b) => japanese(a.replaceAll('－', 'ー'), b.replaceAll('－', 'ー'));
const LOCALIZED = { [GERMAN]: byLetters('de'), [FRENCH]: byLetters('fr'), [SPANISH]: byLetters('es'), [ITALIAN]: byLetters('it'), [JAPANESE]: byKana, [KOREAN]: byLetters('ko') };
const english: Order = new Intl.Collator('en').compare;

/**
 * The Pokédex A–Z order (zukan_data members 13 and 18–26, checked against the ROM by the Pokédex ROM test):
 * English compares the names by code unit (decomp strcmp of the names); the others by their letters.
 */
export const dexNameOrder = (language: number): Order => forLanguage(language, { [ENGLISH]: byCodeUnit, ...LOCALIZED });

/** The Easy Chat word lists' order: English by its collation, the others by their letters (the ROMs' lists). */
export const wordOrder = (language: number): Order => forLanguage(language, { [ENGLISH]: english, ...LOCALIZED });

/** `letters`: the first letters (`nameInitial`) of the group's names; `label`: the Pokédex text bank's name for it (`pl_msg_pokedex_<label>`). */
export interface NameGroup {
  letters: string;
  label: 'abc' | 'def' | 'ghi' | 'jkl' | 'mno' | 'pqr' | 'stu' | 'vwx' | 'yz';
}
const LATIN: readonly NameGroup[] = (['abc', 'def', 'ghi', 'jkl', 'mno', 'pqr', 'stu', 'vwx', 'yz'] as const).map((label) => ({ letters: label.toUpperCase(), label }));
const groups = (letters: readonly string[]): NameGroup[] => letters.map((l, i) => ({ letters: l, label: LATIN[i]!.label }));
const NAME_GROUPS: Readonly<Record<number, readonly NameGroup[]>> = {
  ...Object.fromEntries([ENGLISH, GERMAN, FRENCH, SPANISH, ITALIAN].map((l) => [l, LATIN])),
  // The rows of the kana table; the game lists the ra row before ya, yu, yo and wa, whose texts stand the other way round.
  [JAPANESE]: [...groups(['アイウエオ', 'カキクケコ', 'サシスセソ', 'タチツテト', 'ナニヌネノ', 'ハヒフヘホ', 'マミムメモ']), { letters: 'ラリルレロ', label: 'yz' }, { letters: 'ヤユヨワ', label: 'vwx' }],
  // The syllables' first consonants, two and their doubles at a time (as nameInitial's decomposition writes them).
  [KOREAN]: groups(['\u1100\u1101\u1102', '\u1103\u1104\u1105', '\u1106\u1107\u1108', '\u1109\u110a\u110b', '\u110c\u110d\u110e', '\u110f\u1110', '\u1111\u1112']),
};
/** The name groups of the A–Z lists in the game's order (decomp zukan_data members 18–26: ABC … YZ; the Korean game has seven). */
export const nameGroups = (language: number): readonly NameGroup[] => forLanguage(language, NAME_GROUPS);

/** The letter a name files under in the name groups: its first without accents (Ä under A, ガ under カ), of a Hangul syllable its consonant. */
export const nameInitial = (name: string): string => name.normalize('NFD').charAt(0).toUpperCase();
