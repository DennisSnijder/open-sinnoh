/**
 * A berry's tag (decomp applications/berry_tag.c), the Bag's CHECK TAG: its picture, name and number, size, firmness,
 * description and the graph of its five flavours. Up and down read the pocket's previous and next berry (stopping at its
 * ends); B or a tap closes. It makes no sound.
 */
import type { Id } from '@opensinnoh/core';
import { newGameRecord, type BerryTagView } from '@opensinnoh/contracts';
import type { MenuContext } from './context.ts';
import type { Screen } from './stack.ts';

const FLAVORS = ['Spicy', 'Dry', 'Sweet', 'Bitter', 'Sour'];
/** BerryTag_Text_* by firmness 1–5. */
const FIRMNESS = ['VerySoft', 'Soft', 'Hard', 'VeryHard', 'SuperHard'];

/** Whether this base has berry tags for `item` (HeartGold has no berry tables). */
export const hasBerryTag = (ctx: MenuContext, item: Id): boolean => newGameRecord(ctx.registries).berries?.berries.some((b) => b.item === item) ?? false;

/** `berries` as the pocket lists them, from `index`; `moved` follows with the pocket's cursor. */
export function berryTagScreen(ctx: MenuContext, berries: readonly Id[], index: number, moved: (index: number) => void): Screen {
  const t = ctx.text;
  const table = newGameRecord(ctx.registries).berries!.berries;
  const text = (name: string, ...slots: string[]) => t.message(`BerryTag_Text_${name}`, ...slots);
  return {
    view(): BerryTagView {
      const number = table.findIndex((b) => b.item === berries[index]);
      const berry = table[number];
      if (!berry) throw new Error(`berry tag: ${berries[index]} is no berry`);
      const pad = String(number).padStart(5, '0');
      // BerryTag_PrintSize: millimetres to tenths of an inch, rounded.
      const tenths = berry.size === undefined ? null : Math.floor((Math.floor((berry.size * 1000) / 254) + 5) / 10);
      return {
        app: 'berry-tag',
        title: text('BerryTag'),
        berry: number,
        item: berry.item,
        number: String(number + 1).padStart(2, '0'),
        name: t.message(`pl_msg_00000424_${pad}`),
        description: t.message(`pl_msg_00000423_${pad}`),
        size: tenths === null ? null : { label: text('LabelSize'), value: text('Size', String(Math.floor(tenths / 10)), String(tenths % 10)) },
        firmness: berry.firmness === undefined ? null : { label: text('LabelFirm'), value: text(FIRMNESS[berry.firmness - 1]!) },
        flavors: FLAVORS.map((f, i) => ({ label: text(f), value: berry.flavors[i]! })),
        previous: index > 0,
        next: index + 1 < berries.length,
      };
    },
    input(i) {
      if ('tap' in i ? i.tap === 'back' : i.button === 'b') return 'pop';
      const by = 'tap' in i ? { up: -1, down: 1 }[i.tap] : { up: -1, down: 1 }[i.button as string];
      if (!by || !berries[index + by]) return;
      moved((index += by));
      return;
    },
  };
}
