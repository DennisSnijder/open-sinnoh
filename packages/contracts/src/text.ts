/**
 * OpenSinnoh text markup (contracts v0.1). Message records store this; the importer converts Gen 4
 * char codes into it and the text renderer parses it. Grammar:
 *
 *   plain characters      Unicode text
 *   "\n"                  line break (Gen 4 0xE000)
 *   {clear}               wait for a key, then clear the box (0x25BC)
 *   {scroll}              wait for a key, then scroll one line (0x25BD)
 *   {var N}               string template slot N (0xFFFE 0x01xx/0x05xx/0x06xx)
 *   {var N P}             the same, then the Korean particle P that fits the letter before it (`particle`)
 *   {color N} {size N} {pause N} {wait N} {cursor_x N} {cursor_y N} {indicator N}
 *   {color N} is a letter and shadow colour of the window's palette, 0 its own ink; 100 + N and 255 keep and take back one
 *   {raw HHHH a,b,...}    any other 0xFFFE command, hex type + decimal args, passed through
 *   {{  }}                literal braces
 */
export type TextToken =
  | { kind: 'chars'; value: string }
  | { kind: 'newline' }
  | { kind: 'clear' }
  | { kind: 'scroll' }
  | { kind: 'var'; slot: number; particle?: number }
  | { kind: 'color' | 'size' | 'pause' | 'wait' | 'cursor_x' | 'cursor_y' | 'indicator'; value: number }
  | { kind: 'raw'; type: number; args: number[] };

/** The colours a window's palette has beside its own ink: `{color 1}` to `{color 6}`. */
export const TEXT_COLORS = 6;

const NUMERIC = ['color', 'size', 'pause', 'wait', 'cursor_x', 'cursor_y', 'indicator'] as const;

export function parseTextMarkup(text: string): TextToken[] {
  const out: TextToken[] = [];
  let chars = '';
  const flush = () => {
    if (chars) out.push({ kind: 'chars', value: chars });
    chars = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === '{' && text[i + 1] === '{') {
      chars += '{';
      i++;
    } else if (c === '}' && text[i + 1] === '}') {
      chars += '}';
      i++;
    } else if (c === '\n') {
      flush();
      out.push({ kind: 'newline' });
    } else if (c === '{') {
      const end = text.indexOf('}', i);
      if (end < 0) throw new Error(`text markup: unclosed "{" at ${i}`);
      flush();
      const [name, arg, more] = text.slice(i + 1, end).split(' ') as [string, string | undefined, string | undefined];
      if (name === 'clear' || name === 'scroll') out.push({ kind: name });
      else if (name === 'var') out.push({ kind: 'var', slot: num(arg, text), ...(more === undefined ? {} : { particle: num(more, text) }) });
      else if ((NUMERIC as readonly string[]).includes(name)) out.push({ kind: name as (typeof NUMERIC)[number], value: num(arg, text) });
      else if (name === 'raw') {
        const rest = text.slice(i + 5, end).trim();
        const [type, args = ''] = rest.split(' ', 2) as [string, string?];
        out.push({ kind: 'raw', type: parseInt(type, 16), args: args ? args.split(',').map((a) => num(a, text)) : [] });
      } else throw new Error(`text markup: unknown tag {${name}} in "${text}"`);
      i = end;
    } else if (c === '}') {
      throw new Error(`text markup: stray "}" in "${text}"`);
    } else chars += c;
  }
  flush();
  return out;
}

function num(s: string | undefined, text: string): number {
  if (s === undefined || !/^\d+$/.test(s.trim())) throw new Error(`text markup: bad number in "${text}"`);
  return Number(s);
}

export function printTextMarkup(tokens: readonly TextToken[]): string {
  return tokens
    .map((t) => {
      switch (t.kind) {
        case 'chars':
          return t.value.replace(/\{/g, '{{').replace(/\}/g, '}}');
        case 'newline':
          return '\n';
        case 'clear':
        case 'scroll':
          return `{${t.kind}}`;
        case 'var':
          return t.particle ? `{var ${t.slot} ${t.particle}}` : `{var ${t.slot}}`;
        case 'raw':
          return `{raw ${t.type.toString(16).toUpperCase().padStart(4, '0')}${t.args.length ? ' ' + t.args.join(',') : ''}}`;
        default:
          return `{${t.kind} ${t.value}}`;
      }
    })
    .join('');
}

/**
 * The Korean game's particles by the number its texts name them with (a `{var}` command's second argument, 0 in every other
 * language): the form behind a letter with a final consonant, and behind any other. 5 and 6 are the vowel of 으로 and 이다 alone;
 * the rest stands in the text.
 */
const PARTICLES = [['', ''], ['은', '는'], ['을', '를'], ['이', '가'], ['과', '와'], ['으', ''], ['이', ''], ['아', '야']] as const;
export const PARTICLE = { topic: 1, object: 2, subject: 3, with: 4, by: 5, is: 6, vocative: 7 } as const;
/** Added to a particle's number: it is printed in the window's own ink, not in the name's colour. */
const PARTICLE_PLAIN = 16;
const RIEUL = 8;
/** The final consonants of 영 일 이 삼 사 오 육 칠 팔 구 (their numbers in Unicode's syllables). */
const DIGIT_FINALS = [21, RIEUL, 0, 16, 0, 0, 1, RIEUL, RIEUL, 0];

/**
 * The particle `kind` behind a text that ends in `last` (measured in the Korean ROM's own routine, tests/integration/particles.rom.test.ts):
 * syllables and digits by how they are read, every other character as if it ended in a vowel. 으로 is 로 behind ㄹ too.
 */
export function particle(last: string | undefined, kind: number): string {
  const forms = PARTICLES[kind];
  if (!forms) throw new Error(`text: no particle ${kind}`);
  const final = last === undefined ? 0 : last >= '가' && last <= '힣' ? (last.charCodeAt(0) - 0xac00) % 28 : last >= '0' && last <= '9' ? DIGIT_FINALS[Number(last)]! : 0;
  return forms[final === 0 || (kind === PARTICLE.by && final === RIEUL) ? 1 : 0];
}

/** Puts what `slot` gives in each `{var}`'s place, with its particle. */
export function fillVars(tokens: readonly TextToken[], slot: (n: number) => readonly TextToken[]): TextToken[] {
  const out: TextToken[] = [];
  let last: string | undefined;
  const put = (t: TextToken) => {
    out.push(t);
    if (t.kind === 'chars') last = t.value.at(-1) ?? last;
    else if (t.kind === 'newline' || t.kind === 'clear' || t.kind === 'scroll') last = undefined;
  };
  for (const t of tokens) {
    if (t.kind !== 'var') {
      put(t);
      continue;
    }
    slot(t.slot).forEach(put);
    if (!t.particle) continue;
    const value = particle(last, t.particle % PARTICLE_PLAIN);
    if (t.particle >= PARTICLE_PLAIN) put({ kind: 'color', value: 0 });
    if (value) put({ kind: 'chars', value });
  }
  return out;
}

/**
 * Plain text keeps a {cursor_x N} as one private-use character: the next glyph is drawn N px from the window's left
 * edge (decomp CHAR_CONTROL_CURSOR_X). The drawing and the width functions read it (packages/text); no font has a glyph for it.
 */
const COLUMN_MARKS = 0xf0000;
export const columnMark = (x: number): string => String.fromCodePoint(COLUMN_MARKS + x);
/** The column a mark holds; undefined for any other character. */
export function columnOf(c: string): number | undefined {
  const x = c.codePointAt(0)! - COLUMN_MARKS;
  return x >= 0 && x <= 0xffff ? x : undefined;
}
/** How characters are printed: the colour a {color N} picks (0 is the window's own ink), and at twice the height ({size 200}). */
export interface TextStyle {
  color: number;
  tall: boolean;
}
/**
 * Plain text keeps a change of style as one private-use character too, in front of the first letter it holds for. It is part
 * of that letter's print op, so the printer's pace is the DS's; a line is styled without what stands before it.
 */
const STYLE_MARKS = 0x100000;
export const styleMark = (s: TextStyle): string => String.fromCodePoint(STYLE_MARKS + s.color * 2 + Number(s.tall));
/** The style a mark starts; undefined for any other character. */
export function styleOf(c: string): TextStyle | undefined {
  const n = c.codePointAt(0)! - STYLE_MARKS;
  return n >= 0 ? { color: n >> 1, tall: (n & 1) === 1 } : undefined;
}
/** Text as its characters alone: without its marks, a space in a column's place. */
export const withoutMarks = (s: string): string => s.replace(/[\u{f0000}-\u{fffff}]/gu, ' ').replace(/[\u{100000}-\u{10ffff}]/gu, '');
