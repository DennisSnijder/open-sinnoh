/** Names in the Japanese and Korean games (naming.ts `nameEntry`, `typedChars`), on keyboards of the test's own. */
import { describe, expect, it } from 'vitest';
import type { Font, NewGame, Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { allowTestGiftCodes, giftForCode } from './mystery-gift.ts';
import { nameEntry, typedChars, type NameEntry } from './naming.ts';

const game = (rows: string[], chars = '') =>
  ({
    newGame: new Map([['t:NEW' as Id, { messageFont: 't:FONT', keyboard: [[...rows, ...Array<string>(5 - rows.length).fill(' '.repeat(13))]] } as unknown as NewGame]]),
    fonts: new Map([['t:FONT' as Id, { chars } as Font]]),
  }) as unknown as Registries;
const japanese = game(['あかさたなはまやらわゃ゛゜', 'アカサタナハマヤラワ－　。', 'ＡＢＣＤＥＦＧＨＩＪＫＬＭ', 'ａｂｃｄｅｆｇｈｉｊｋｌｍ', '０１２３４５６７８９．，　']);
/** A font with the syllables a test needs; 갸 is missing. */
const korean = game(['ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍ', 'ㅎㄲㄸㅃㅆㅉㅏㅐㅑㅓㅔㅕㅗ', 'ㅛㅜㅠㅡㅣabcdefgh'], '가각갂갃간갅갆갈갉값갑갔과괘괴구궈궤귀그긔나낙사삭하한흐흘가아안않자하달닭기고관광마까싸');

const enter = (e: NameEntry, keys: string) => [...keys].map((c) => e.enter(c));
const typing = (registries: Registries, keys: string, length = 5) => {
  const e = nameEntry(registries, length, '');
  enter(e, keys);
  return e;
};

describe('Japanese names', () => {
  it('the mark keys change the last kana and change it back', () => {
    for (const [keys, name] of [['か゛', 'が'], ['か゛゛', 'か'], ['は゛', 'ば'], ['は゜', 'ぱ'], ['は゛゜', 'ぱ'], ['は゜゛', 'ば'], ['は゜゜', 'は'], ['ハ゜', 'パ'], ['っ゛', 'づ'], ['つ゛゛', 'つ']])
      expect(typing(japanese, keys!).text(), keys).toBe(name);
  });

  it('a mark key does nothing to another character, or to no name, and works on a full one', () => {
    const e = nameEntry(japanese, 2, '');
    expect(enter(e, '゛あ゛゜か゜')).toEqual([false, true, false, false, true, false]);
    expect(e.enter('゛')).toBe(true);
    expect([e.text(), e.full()]).toEqual(['あが', true]);
    expect(e.enter('あ')).toBe(false);
  });

  it('R goes through the forms of the last character', () => {
    const forms = (c: string) => {
      const e = typing(japanese, c);
      return [0, 1, 2].map(() => (e.nextForm(), e.text())).join('');
    };
    expect(['は', 'つ', 'か', 'ヤ', 'Ａ'].map(forms)).toEqual(['ばぱは', 'づっつ', 'がかが', 'ャヤャ', 'ａＡａ']);
    expect(typing(japanese, 'ん').nextForm()).toBe(false);
    expect(nameEntry(japanese, 5, '').nextForm()).toBe(false);
  });

  it('typed text: marked kana, Latin letters, digits and spaces as the font has them, half-width kana whole, no kanji', () => {
    const typed = (s: string) => typedChars(s, japanese).join('');
    expect(typed('がぱゃ')).toBe('がぱゃ');
    expect(typed('か\u3099')).toBe('が');
    expect(typed('Abc 09.')).toBe('Ａｂｃ　０９．');
    expect(typed('ﾊﾟﾜｰ')).toBe('パワ－');
    expect(typed('゛漢あ字')).toBe('あ');
  });

  it('a gift code in full-width letters is the same code', () => {
    allowTestGiftCodes();
    expect(giftForCode('ｔｅｓｔＤＡＲＫ')).toBe('darkrai');
    allowTestGiftCodes(false);
  });
});

describe('Korean names', () => {
  it('puts letters together into syllables, double vowels and finals too', () => {
    for (const [keys, name] of [['ㄱㅏ', '가'], ['ㄱㅏㄱ', '각'], ['ㄱㅏㄱㅅ', '갃'], ['ㄱㅗㅏ', '과'], ['ㄱㅗㅏㄴ', '관'], ['ㄱㅡㅣ', '긔'], ['ㄱㅏㅆ', '갔'], ['ㅎㅏㄴ', '한']])
      expect(typing(korean, keys!).text(), keys).toBe(name);
  });

  it('what does not go together is a character of its own', () => {
    for (const [keys, name] of [['ㄱㄱㅏ', 'ㄱ가'], ['ㅏㄱ', 'ㅏㄱ'], ['ㅏㅣ', 'ㅏㅣ'], ['ㄱㅏㄸ', '가ㄸ'], ['ㄱㅏㅣ', '가ㅣ'], ['ㄱㅏㄱㄱ', '각ㄱ'], ['ㄱㅑ', 'ㄱㅑ'], ['ㄱaㅏ', 'ㄱaㅏ']])
      expect(typing(korean, keys!).text(), keys).toBe(name);
  });

  it('a vowel takes the final before it along, of a double one the second part', () => {
    expect(typing(korean, 'ㄱㅏㄱㅏ').text()).toBe('가가');
    expect(typing(korean, 'ㄱㅏㄱㅅㅏ').text()).toBe('각사');
    expect(typing(korean, 'ㄱㅏㄲㅏ').text()).toBe('가까');
    expect(typing(korean, 'ㄱㅏㄴㅏㄱㅏ').text()).toBe('가나가');
    // 갸 is not in the font: the vowel stands alone.
    expect(typing(korean, 'ㄱㅏㄱㅑ').text()).toBe('각ㅑ');
  });

  it('Backspace takes the letters back one at a time, then whole characters', () => {
    const e = typing(korean, 'ㄴㅏㄱㅏㄱㅅ');
    const back = () => (e.erase(), e.text());
    expect([e.text(), back(), back(), back(), back(), back()]).toEqual(['나갃', '나각', '나가', '나ㄱ', '나', '']);
    expect(e.erase()).toBe(false);
  });

  it('a full name still takes letters in its last syllable, but no vowel that needs a place', () => {
    const e = typing(korean, 'ㄴㅏㄱㅏ', 2);
    expect([e.full(), e.composing()]).toEqual([true, true]);
    expect(enter(e, 'ㄱㅏㅅㄱa')).toEqual([true, false, true, false, false]);
    expect(e.text()).toBe('나갃');
    e.settle();
    expect(e.composing()).toBe(false);
    expect([e.erase(), e.text()]).toEqual([true, '나']);
  });

  it('a syllable that is done takes no more letters', () => {
    const e = typing(korean, 'ㄱㅏ');
    e.settle();
    e.enter('ㄱ');
    expect(e.text()).toBe('가ㄱ');
    expect(typing(korean, '가ㄱ').text()).toBe('가ㄱ');
  });

  it('typed text: the syllables of the font and single letters', () => {
    expect(typedChars('가갸ㄱㄳabZ', korean).join('')).toBe('가ㄱab');
    expect(typedChars('\u1100\u1161', korean).join('')).toBe('가');
  });
});
