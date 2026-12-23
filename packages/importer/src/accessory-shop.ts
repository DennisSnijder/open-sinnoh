/**
 * The Floaroma Flower Shop's accessory exchange (overlay007/accessory_shop.c sAccessoryShop_ItemLists): a row per
 * accessory {u32 accessory, u32 berry from ITEM_CHERI_BERRY, u32 berries asked}, in the list's order. Strictly checked.
 */
import type { Id } from '@opensinnoh/core';
import { ACCESSORIES, type NewGame } from '@opensinnoh/contracts';
import { Reader } from '@opensinnoh/nds';

export const ACCESSORY_SHOP_ROW = 12;
/** Decomp NUM_BERRIES. */
const BERRIES = 64;
/** The DS shows the berries asked with 3 digits. */
const MAX_COUNT = 999;

type Row = [accessory: number, berry: number, count: number];

/** Why a row is not an exchange, or null. */
function rowProblem([accessory, berry, count]: Row): string | null {
  if (accessory >= ACCESSORIES.count) return `accessory ${accessory}`;
  if (berry >= BERRIES) return `berry ${berry}`;
  if (count < 1 || count > MAX_COUNT) return `${count} berries`;
  return null;
}

function rows(bytes: Uint8Array): Row[] {
  const r = new Reader(bytes);
  return Array.from({ length: bytes.length / ACCESSORY_SHOP_ROW }, (_, i): Row => [r.u32(i * 12), r.u32(i * 12 + 4), r.u32(i * 12 + 8)]);
}

/** Whether bytes read as an exchange table (the first check of `findTable`'s search). */
export const isAccessoryShop = (bytes: Uint8Array): boolean => rows(bytes).every((row) => rowProblem(row) === null);

export function readAccessoryShop(bytes: Uint8Array, berry: (n: number) => Id): NonNullable<NewGame['accessoryShop']> {
  return rows(bytes).map((row, i) => {
    const problem = rowProblem(row);
    if (problem) throw new Error(`accessory shop row ${i}: ${problem}`);
    return { accessory: row[0], berry: berry(row[1]), count: row[2] };
  });
}
