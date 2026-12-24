/** Gen 4 text (docs/research/cartridge-save.md): a u16 per character, 0xffff the end. */
import charmap from '@opensinnoh/importer/charmap.json' with { type: 'json' };
import type { Bytes } from './file.ts';

const END = 0xffff;
const CHARS = new Map((charmap.runs as [number, string][]).flatMap(([first, chars]) => [...chars].map((c, i) => [first + i, c] as const)));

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
