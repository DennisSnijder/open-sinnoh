import type { Id } from '@opensinnoh/core';

interface Stack {
  item: Id;
  count: number;
}

/**
 * A list view's rows, kept from one `view()` to the next: the UI asks for the view each frame, a full pocket has hundreds
 * of rows, and a cursor step changes none. A row is made again when its item, count or `flag` is another, all of them when
 * `how` (what else they are made from) is. With no row changed the answer is the same array, which the UI sees at a glance.
 */
export function keptRows<Row>() {
  let how = '';
  const from: (Stack & { flag: boolean })[] = [];
  let kept: Row[] = [];
  return (nowHow: string, stacks: readonly Stack[], flag: (item: Id) => boolean, make: (stack: Stack, flag: boolean) => Row): Row[] => {
    const all = nowHow !== how || stacks.length !== kept.length;
    let rows: Row[] | null = all ? [] : null;
    stacks.forEach(({ item, count }, i) => {
      const old = nowHow === how ? from[i] : undefined;
      const on = flag(item);
      if (old && old.item === item && old.count === count && old.flag === on) {
        if (all) rows!.push(kept[i]!);
        return;
      }
      rows ??= [...kept];
      rows[i] = make({ item, count }, on);
      from[i] = { item, count, flag: on };
    });
    from.length = stacks.length;
    how = nowHow;
    return rows ? (kept = rows) : kept;
  };
}
