import { expect, it } from 'vitest';
import { wordsOf } from './pixel-font.ts';

it('breaks a line at its spaces, and after full-width ones', () => {
  expect(wordsOf('Two  words')).toEqual([{ word: 'Two', start: 0 }, { word: 'words', start: 5 }]);
  expect(wordsOf('あい　うえ　　お 1')).toEqual([{ word: 'あい　', start: 0 }, { word: 'うえ　　', start: 3 }, { word: 'お', start: 7 }, { word: '1', start: 9 }]);
  expect(wordsOf('　あ')).toEqual([{ word: '　', start: 0 }, { word: 'あ', start: 1 }]);
  expect(wordsOf('')).toEqual([]);
});
