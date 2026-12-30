/**
 * OpenSinnoh's own words that a language does not have yet, by place and path (docs/translating.md): `pnpm words` counts them for
 * every language, `pnpm words fr` lists them with the English. The game says those in English.
 */
import { untranslated, type Partly } from '@opensinnoh/core';
import { EN as SHELL } from '../packages/app/src/strings/en.ts';
import { WRITTEN } from '../packages/app/src/strings/all.ts';
import type { Language } from '../packages/app/src/strings/index.ts';
import * as own from '../packages/game/src/own-words/index.ts';
import * as menus from '../packages/menus/src/own-words/index.ts';

const LANGUAGES = Object.keys(WRITTEN) as Language[];
/** The three places: the file's folder, the English table and what each language's file has. */
const PLACES: { folder: string; english: object; written: Record<Language, Partly<object>> }[] = [
  { folder: 'packages/app/src/strings', english: SHELL, written: WRITTEN },
  { folder: 'packages/game/src/own-words', english: own.WRITTEN.en, written: own.WRITTEN },
  { folder: 'packages/menus/src/own-words', english: menus.WRITTEN.en, written: menus.WRITTEN },
];

const at = (table: object, path: string): unknown => path.split('.').reduce<unknown>((t, key) => (t as Record<string, unknown>)[key], table);
const shown = (v: unknown): string => (typeof v === 'function' ? v.toString() : JSON.stringify(v));

const asked = process.argv[2];
if (asked !== undefined && !(LANGUAGES as string[]).includes(asked)) throw new Error(`pnpm words [${LANGUAGES.join('|')}], not ${asked}`);
for (const language of asked === undefined ? LANGUAGES.filter((l) => l !== 'en') : [asked as Language]) {
  for (const { folder, english, written } of PLACES) {
    const [missing, all] = [untranslated(english, written[language]), untranslated(english, {})];
    console.log(`${folder}/${language}.ts: ${missing.length} of ${all.length} missing`);
    if (asked !== undefined) for (const path of missing) console.log(`  ${path}: ${shown(at(english, path))}`);
  }
}
