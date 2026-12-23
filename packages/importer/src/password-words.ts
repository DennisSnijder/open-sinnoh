/**
 * The words of the PC wallpapers' passwords (decomp password_word_bank.c): one member of u32 Easy Chat words, each its
 * number across the word banks (contracts `EASY_CHAT_BANKS`). A password reads a word's place in this list.
 */
import type { Id } from '@opensinnoh/core';
import { Reader, readNarc } from '@opensinnoh/nds';

export const PASSWORD_WORDS_PATH = '/resource/eng/pms_aikotoba/pms_aikotoba.narc';

/** `words`: every Easy Chat word's text id, by number. */
export function readPasswordWords(file: Uint8Array, words: readonly Id[]): Id[] {
  const narc = readNarc(file);
  const bytes = narc[0];
  if (narc.length !== 1 || !bytes || !bytes.length || bytes.length % 4) throw new Error(`password words: ${narc.length} members, member 0 of ${bytes?.length} bytes`);
  const r = new Reader(bytes);
  const out = Array.from({ length: bytes.length / 4 }, (_, i) => {
    const word = words[r.u32(i * 4)];
    if (!word) throw new Error(`password word ${i}: no Easy Chat word ${r.u32(i * 4)}`);
    return word;
  });
  if (new Set(out).size !== out.length) throw new Error('password words: a word is listed twice');
  return out;
}
