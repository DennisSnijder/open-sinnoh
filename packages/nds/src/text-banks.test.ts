/** The builds' text banks under our (the US build's) numbers, on texts of our own. */
import { describe, expect, it } from 'vitest';
import { JAPANESE_BANKS, KOREAN_BANKS, ownBanks, US_BANKS, usBank, usBankTexts, type TextBankChanges } from './text-banks.ts';

/** A build without banks 1, 3 and 4, with one of its own after bank 2; its bank 2 ends early. */
const CHANGES: TextBankChanges = { missing: { 1: { sameAs: 0 }, 3: { texts: ['x'] }, 4: 'unused' }, extra: [2], shorter: { 2: 1 }, added: { 2: [0, 'ours'] } };
const OWN = [['a', 'b'], ['c'], ['its own'], ['d']];

describe('text banks', () => {
  it('keep their numbers in the US builds', () => {
    expect(ownBanks(US_BANKS, 3, 3)).toEqual([0, 1, 2]);
    expect(usBankTexts(US_BANKS, OWN, [2, 1, 1, null])).toEqual(OWN);
  });

  it('get ours in a build that lacks some and has others', () => {
    const banks = ownBanks(CHANGES, 4, 6);
    expect(banks).toEqual([0, null, 1, null, null, 3]);
    expect([0, 1, 3].map((own) => usBank(banks, own))).toEqual([0, 2, 5]);
    expect(() => usBank(banks, 2)).toThrow(/bank 2 is none of ours/);
    expect(usBankTexts(CHANGES, OWN, [2, 2, 2, 1, 9, 1])).toEqual([['a', 'b'], ['a', 'b'], ['c', 'c', 'ours'], ['x'], [], ['d']]);
  });

  it('fail for any difference that is not declared', () => {
    expect(() => ownBanks(CHANGES, 5, 6)).toThrow(/5 in the ROM, 4 expected/);
    expect(() => usBankTexts(US_BANKS, OWN, [2, 1, 1, 2])).toThrow(/text bank 3 has 1 messages, expected 2/);
    expect(() => usBankTexts(CHANGES, OWN, [2, 3, 2, 1, 9, 1])).toThrow(/text bank 1: 2 messages stand in for 3/);
  });

  it('are 709 in the Japanese and 714 in the Korean build', () => {
    expect(ownBanks(US_BANKS, 724)).toHaveLength(724);
    expect(ownBanks(JAPANESE_BANKS, 709).filter((b) => b === null)).toHaveLength(15);
    expect(ownBanks(KOREAN_BANKS, 714).filter((b) => b === null)).toHaveLength(11);
  });
});
