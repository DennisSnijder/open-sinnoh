/** The coloured and double-height words of the real ROM's texts (OPENSINNOH_NDS_ROM), in whatever language it is. */
import { describe, expect, it } from 'vitest';
import { styleOf, withoutMarks } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { MenuText } from '@opensinnoh/menus';
import { markedText, spokenText } from '../../packages/text/src/index.ts';
import { ROM, romSlice } from '../rom.ts';

const slots = Array<string>(12).fill('N');
const styles = (text: string) => [...text].flatMap((c) => styleOf(c) ?? []);

describe.skipIf(!ROM)('the ROM’s coloured and double-height words', () => {
  it('every one prints, with marks that change nothing in the words', () => {
    const { texts } = loadGamePacks([romSlice().pack]).registries;
    let coloured = 0;
    let tall = 0;
    for (const { text } of texts.values()) {
      if (!/\{(color|size) /.test(text)) continue;
      const marked = markedText(text, slots);
      expect(withoutMarks(marked)).toBe(withoutMarks(markedText(text.replace(/\{(color|size) \d+\}/g, ''), slots)));
      expect(spokenText(marked)).not.toMatch(/[♈-♏₧₦]/u);
      const used = styles(marked);
      if (used.some((s) => s.color)) coloured++;
      if (used.some((s) => s.tall)) tall++;
    }
    expect(coloured).toBeGreaterThan(400);
    // 17, and 16 in Spanish.
    expect(tall).toBeGreaterThanOrEqual(16);
  }, 60_000);

  it('a pocket’s name has its picture in blue and its words in the ink', () => {
    const { registries } = loadGamePacks([romSlice().pack]);
    const t = new MenuText(registries);
    const pocket = markedText(t.pocketMarkup('medicine'));
    expect(styles(pocket)).toEqual([{ color: 2, tall: false }, { color: 0, tall: false }]);
    expect(spokenText(pocket)).toBe(withoutMarks(pocket).slice(1));
  });
});
