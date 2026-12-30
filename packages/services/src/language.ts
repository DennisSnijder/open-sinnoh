/**
 * The game language's rules (the base pack's NewGame `language`, decomp GAME_LANGUAGE; core ENGLISH, GERMAN …):
 * the order of the DS's sorted name and word lists, and a name's first letter for the A–Z groups.
 */
import { ENGLISH, forLanguage, FRENCH, GERMAN, ITALIAN, SPANISH } from '@opensinnoh/core';
import { dexOf, type Registries } from '@opensinnoh/contracts';

/** The game's language (core `Dex.language`). */
export const gameLanguage = (registries: Registries): number => dexOf(registries).language;

type Order = (a: string, b: string) => number;

const byCodeUnit: Order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * The localized builds' order: letters only (spaces, hyphens and punctuation left out, an accented letter as the plain one, the
 * Spanish Ñ after N). It gives exactly the German, French, Spanish and Italian ROMs' sorted lists: the Pokédex A–Z list
 * (zukan_data member 13; M. MIME sorts as MMIME) and the Easy Chat word lists in the arm9 (a word with a space, a comma or a
 * leading ¿ sorts as if written without it).
 */
const byLetters = (locale: string): Order => new Intl.Collator(locale, { ignorePunctuation: true }).compare;
const LOCALIZED = { [GERMAN]: byLetters('de'), [FRENCH]: byLetters('fr'), [SPANISH]: byLetters('es'), [ITALIAN]: byLetters('it') };
const english: Order = new Intl.Collator('en').compare;

/**
 * The Pokédex A–Z order (zukan_data members 13 and 18–26, checked against the ROM by the Pokédex ROM test):
 * English compares the names by code unit (decomp strcmp of the names); the others by their letters.
 */
export const dexNameOrder = (language: number): Order => forLanguage(language, { [ENGLISH]: byCodeUnit, ...LOCALIZED });

/** The Easy Chat word lists' order: English by its collation, the others by their letters (the ROMs' lists). */
export const wordOrder = (language: number): Order => forLanguage(language, { [ENGLISH]: english, ...LOCALIZED });

/** The letter a name files under in the A–Z groups (ABC … YZ): its first letter without accents (Ä under A). */
export const nameInitial = (name: string): string => name.normalize('NFD').charAt(0).toUpperCase();
