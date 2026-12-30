/**
 * Which member of a build's `pl_msg.narc` is which text bank. Our numbers and message names are the US build's (importer/data/names.json);
 * the Japanese and Korean games came first and lack some banks (the ones with articles, plurals and capitals), so every number after a gap
 * is lower there, and some Japanese banks end earlier. Each difference is declared here; any other is an error.
 */

import type { RomLanguage } from './supported-roms.ts';

/** What a US bank the build lacks holds in the pack: another bank's texts, texts given here, or nothing (no script or screen of this build reads it). */
export type MissingBank = { sameAs: number } | { texts: readonly string[] } | 'unused';

export interface TextBankChanges {
  /** By US number. */
  missing: Readonly<Record<number, MissingBank>>;
  /** The build's own banks that the US build lacks, by their own number: not imported. */
  extra: readonly number[];
  /** By US number: the messages this build's bank has, the first ones of the US bank. */
  shorter: Readonly<Record<number, number>>;
  /** By US number: what follows a shorter bank's end where our screens need it, each a message of the same bank, or a text of ours. */
  added: Readonly<Record<number, readonly (number | string)[]>>;
}

/** The builds whose banks are the US build's. */
export const US_BANKS: TextBankChanges = { missing: {}, extra: [], shorter: {}, added: {} };

/** Both Asian games have one name per thing where the western ones also have it with an article, as a plural or in capitals. */
const PLAIN_NAMES: TextBankChanges['missing'] = {
  13: { sameAs: 12 }, // ball seals, plural
  387: { sameAs: 386 }, // contest accessories, with article
  393: { sameAs: 392 }, // items, with article
  394: { sameAs: 392 }, // items, plural
  413: { sameAs: 412 }, // species, with article
  611: { sameAs: 610 }, // abilities, capitals
  620: { sameAs: 619 }, // trainer classes, with article
  627: { sameAs: 626 }, // Underground goods, with article
  629: { sameAs: 628 }, // Underground items, with article
  631: { sameAs: 630 }, // Underground traps, with article
  648: { sameAs: 647 }, // moves, capitals
};

export const KOREAN_BANKS: TextBankChanges = { ...US_BANKS, missing: PLAIN_NAMES, extra: [652] };

export const JAPANESE_BANKS: TextBankChanges = {
  missing: {
    ...PLAIN_NAMES,
    414: { texts: Array.from({ length: 12 }, (_, i) => `${i + 1}`) }, // the months: the Japanese dates have the word after a number
    698: 'unused', // Diamond's Pokédex entries
    717: 'unused', // the Japanese names and categories for the other games' Pokédex pages
    723: 'unused',
  },
  extra: [],
  shorter: { 20: 95, 147: 26, 212: 4, 338: 74, 344: 18, 354: 50, 397: 35, 534: 5, 548: 184, 616: 14, 637: 25, 671: 176, 674: 150, 675: 61, 697: 125 },
  // The Pokédex: the Japanese page's name (unused), the search's no name group (its line for no name) and no type (for nothing).
  // The Trainer Card: its values' forms (money, hours and minutes, twice, a date, won, lost, no date, two counts), which the
  // Japanese game does not have as texts: it draws bare numbers beside units that are painted on the card (円, ひき, ねん, がつ,
  // にち, かち, まけ). Ours leave those room; the numbers' own places are not measured yet.
  added: { 616: ['{var 5}　', '{var 0}:{var 1}', '{var 0}　{var 1}', '２０{var 2}　{var 3}　{var 4}　', '　', '　', '－－－－　－－　－－　', '{var 5}　　', '{var 5}　　'], 697: [99, 99, 100] },
};

export const TEXT_BANKS: Readonly<Record<RomLanguage, TextBankChanges>> = { en: US_BANKS, de: US_BANKS, fr: US_BANKS, es: US_BANKS, it: US_BANKS, ja: JAPANESE_BANKS, ko: KOREAN_BANKS };
/** The US build's banks. */
export const US_BANK_COUNT = 724;

/** The build's own bank number per US number (null: `missing`), for a build with `ownCount` banks (`usCount`: for tests). */
export function ownBanks(changes: TextBankChanges, ownCount: number, usCount = US_BANK_COUNT): (number | null)[] {
  let own = 0;
  const extra = new Set(changes.extra);
  const banks = Array.from({ length: usCount }, (_, us) => {
    if (changes.missing[us] !== undefined) return null;
    while (extra.has(own)) own++;
    return own++;
  });
  while (extra.has(own)) own++;
  if (own !== ownCount) throw new Error(`text banks: ${ownCount} in the ROM, ${own} expected`);
  return banks;
}

/** The US number of the build's own bank (`ownBanks`). */
export function usBank(banks: readonly (number | null)[], own: number): number {
  const us = banks.indexOf(own);
  if (us < 0) throw new Error(`text banks: the ROM's bank ${own} is none of ours`);
  return us;
}

/** Every US-numbered bank's messages, from the build's own banks with `changes` applied. `counts`: the US build's messages per bank (null: not listed). */
export function usBankTexts(changes: TextBankChanges, own: readonly (readonly string[])[], counts: readonly (number | null)[]): string[][] {
  const banks = ownBanks(changes, own.length, counts.length);
  const real = (us: number): string[] => {
    const texts = own[banks[us]!]!;
    const expected = changes.shorter[us] ?? counts[us]!;
    if (expected !== null && texts.length !== expected) throw new Error(`text bank ${us} has ${texts.length} messages, expected ${expected}`);
    return [...texts, ...(changes.added[us] ?? []).map((m) => (typeof m === 'string' ? m : texts[m]!))];
  };
  return counts.map((count, us) => {
    const missing = changes.missing[us];
    if (missing === undefined) return real(us);
    if (missing === 'unused') return [];
    const texts = 'texts' in missing ? [...missing.texts] : real(missing.sameAs);
    if (count !== null && texts.length !== count) throw new Error(`text bank ${us}: ${texts.length} messages stand in for ${count}`);
    return texts;
  });
}
