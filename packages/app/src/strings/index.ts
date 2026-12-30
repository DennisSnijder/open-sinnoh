/**
 * The app shell's language (OpenSinnoh's own words; the game's text is the ROM's). The imported game's language when
 * there is one (its SHA-1 in SUPPORTED_ROMS), else the browser's first choice, else English. Chosen once at boot
 * (main.ts; a new import reloads the page) and, in the import worker, from the page's request.
 *
 * Only English comes with the app; another language's table is a chunk of its own, loaded when it is chosen
 * (`loadLanguage`). Tests have them all at once (all.ts).
 *
 * `S` is the live table: read it where a string is shown, never into a module-level constant.
 */
import { orEnglish } from '@opensinnoh/core';
import { SUPPORTED_ROMS, type RomLanguage } from '@opensinnoh/nds';
import { loadChunk } from '../chunk.ts';
import { EN, type Strings } from './en.ts';

export type { Strings };
export type Language = RomLanguage;

/** The languages' tables, a file each. One that is still being translated says the rest in English (docs/translating.md). */
const LOAD: Record<Language, () => Promise<Strings>> = {
  en: async () => EN,
  de: async () => (await import('./de.ts')).DE,
  fr: async () => orEnglish(EN, (await import('./fr.ts')).FR),
  es: async () => orEnglish(EN, (await import('./es.ts')).ES),
  it: async () => orEnglish(EN, (await import('./it.ts')).IT),
  ja: async () => orEnglish(EN, {}),
  ko: async () => orEnglish(EN, (await import('./ko.ts')).KO),
};
/** The languages with a game but no words of ours yet: all they say is English, so a page without their game is an English one. */
export const UNWRITTEN: readonly Language[] = ['ja'];

export let S: Strings = EN;
let current: Language = 'en';

/** `S` and `language()` from now on. */
export function useStrings(language: Language, table: Strings): void {
  current = language;
  S = table;
}

/** Loads a language's table and speaks it. */
export async function loadLanguage(language: Language): Promise<void> {
  if (language !== current) useStrings(language, await loadChunk(LOAD[language]));
}

export const language = (): Language => current;
/** The language the page's words are in (its `lang`). */
export const wordsLanguage = (): Language => (UNWRITTEN.includes(current) ? 'en' : current);

/** The language for the stored game (`romSha1`, if any) and the browser's preferred languages. */
export function chooseLanguage(romSha1: string | undefined, browser: readonly string[]): Language {
  const rom = romSha1 === undefined ? undefined : SUPPORTED_ROMS[romSha1];
  if (rom) return rom.language;
  const first = browser[0]?.toLowerCase().split('-')[0] ?? 'en';
  return Object.hasOwn(LOAD, first) && !UNWRITTEN.includes(first as Language) ? (first as Language) : 'en';
}
