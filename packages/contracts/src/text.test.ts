import { expect, it } from 'vitest';
import { fillVars, parseTextMarkup, printTextMarkup } from './text.ts';

it('parses and prints opensinnoh text markup', () => {
  const src = 'Hi, {var 0}!\nWait{pause 15}{clear}{color 1}x{{y}}{raw 0200 3}';
  const tokens = parseTextMarkup(src);
  expect(tokens.map((t) => t.kind)).toEqual(['chars', 'var', 'chars', 'newline', 'chars', 'pause', 'clear', 'color', 'chars', 'raw']);
  expect(printTextMarkup(tokens)).toBe(src);
  expect(() => parseTextMarkup('{bogus 1}')).toThrow(/unknown tag/);
  expect(() => parseTextMarkup('oops}')).toThrow(/stray/);
});

it('puts the Korean particle that fits behind a name', () => {
  const fill = (markup: string, ...slots: string[]) => printTextMarkup(fillVars(parseTextMarkup(markup), (n) => parseTextMarkup(slots[n]!)));
  expect(printTextMarkup(parseTextMarkup('{var 0 1} {var 1}'))).toBe('{var 0 1} {var 1}');
  const all = (name: string) => [1, 2, 3, 4, 6, 7].map((k) => fill(`{var 0 ${k}}`, name).slice(name.length)).join(' ') + ` ${fill('{var 0 5}로', name).slice(name.length)}`;
  expect(all('팽도리')).toBe('는 를 가 와  야 로');
  expect(all('빛나')).toBe('는 를 가 와  야 로');
  expect(all('용식')).toBe('은 을 이 과 이 아 으로');
  expect(all('이상해풀')).toBe('은 을 이 과 이 아 로'); // ㄹ: 로, not 으로
  expect(all('10')).toBe('은 을 이 과 이 아 으로'); // 십 is read 영 by the game: the last digit alone
  expect(all('Lv')).toBe('는 를 가 와  야 로'); // Latin letters count as vowels
  // The name keeps its colour, the particle is in the window's ink; codes at a name's end are no letters.
  expect(fill('{color 1}{var 0 18}{color 0} 받았다', '돌')).toBe('{color 1}돌{color 0}을{color 0} 받았다');
  expect(fill('{var 0 1}', '돌{color 0}')).toBe('돌{color 0}은');
  expect(() => fill('{var 0 8}', '돌')).toThrow(/no particle/);
});
