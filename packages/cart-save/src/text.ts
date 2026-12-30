/** Gen 4 text (docs/research/cartridge-save.md): a u16 per character, 0xffff the end. */
import charmap from '@opensinnoh/importer/charmap.json' with { type: 'json' };
import type { Bytes, Writer } from './file.ts';

const END = 0xffff;
const CHARS = new Map((charmap.runs as [number, string][]).flatMap(([first, chars]) => [...chars].map((c, i) => [first + i, c] as const)));
/** The code of a character; the first, where two look the same. */
const CODES = new Map([...CHARS].reverse().map(([code, c]) => [c, code]));

/** A name of at most `max` characters; one our table lacks becomes "?". */
export function readName(b: Bytes, at: number, max: number): string {
  let out = '';
  for (let i = 0; i < max; i++) {
    const code = b.u16(at + i * 2);
    if (code === END) break;
    out += CHARS.get(code) ?? '?';
  }
  return out;
}

/** Writes a name in the room of `max` characters and its end, as the game leaves an empty one: ends throughout. False: it had a character the game's font lacks ("?" now), or was cut. */
export function writeName(w: Writer, at: number, name: string, max: number): boolean {
  const chars = [...name];
  for (let i = 0; i <= max; i++) w.w16(at + i * 2, i < max && i < chars.length ? (CODES.get(chars[i]!) ?? CODES.get('?')!) : END);
  return chars.length <= max && chars.every((c) => CODES.has(c));
}
