/**
 * HeartGold's Apricorn Box (pokeheartgold overlay_59, the box alone: its Apriblender comes from the Pokéathlon Dome), to look at
 * from the bag's USE and from Y: the kinds the player has, how many of each and what they are like. The DS's is a screen of
 * its own for the stylus; here it is the bag, open at a pocket named after the box (`BagView`), with HeartGold's words.
 * Kurt asks for his Apricorns in the message box (vm apricorn-ops.ts).
 */
import { bySource, nsOf, type Button, type Id } from '@opensinnoh/core';
import { gameTables, scriptGame, type BagView } from '@opensinnoh/contracts';
import { itemRecord } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';

/** The box's words (msg_0021): CLOSE, and what is inside. */
const TEXT = { bank: 21, close: 1, inside: 27 } as const;
/** The pocket the box is in, and its view open on: KEY ITEMS. */
const KEY_ITEMS = 7;
/** The bag's sounds: a step of the cursor, and leaving. */
const SE = { step: 1740, close: 1500 } as const;

export function apricornBoxScreen(ctx: MenuContext, box: Id, close: () => Step): Screen {
  const ns = nsOf(box);
  const types = gameTables(ctx.registries, scriptGame(ns)).apricorns?.types;
  const bank = bySource(ctx.registries.textBanks, TEXT.bank, ns);
  if (!types || !bank) throw new Error(`menus: ${box} without ${ns}'s Apricorns and their words`);
  const words = (n: number) => ctx.text.text(bank.messages[n]!);
  // A kind there is none of does not show.
  const held = types.flatMap((t, i) => {
    const count = ctx.state.apricorns?.box[i] ?? 0;
    return count ? [{ item: itemRecord(ctx.registries, t.item), count }] : [];
  });
  const rows = held.map(({ item, count }) => ({ item: item.id, label: item.name, count: `${ctx.text.t('bagCountX')}${count}`, registered: false }));
  let cursor = 0;
  const leave = (): Step => (menuSe(ctx, SE.close), close());
  const move = (to: number) => {
    if (to !== cursor) menuSe(ctx, SE.step);
    cursor = to;
  };
  return {
    view: (): BagView => ({
      app: 'bag',
      mode: 'apricorns',
      title: ctx.text.t('startBag'),
      pockets: [itemRecord(ctx.registries, box).name],
      pocketTypes: [KEY_ITEMS],
      pocket: 0,
      rows,
      cancel: words(TEXT.close),
      cursor,
      description: cursor < held.length ? ctx.text.text(held[cursor]!.item.description) : words(TEXT.inside),
      menu: null,
      message: null,
      quantity: null,
      yesNo: null,
    }),
    repeatEvery: 3,
    input(i: { button: Button } | { tap: string }): Step {
      if ('tap' in i) {
        if (i.tap === 'cancel' || i.tap === 'back') return leave();
        const n = tapIndex(i.tap, 'row');
        if (n !== null && n >= 0 && n < rows.length) move(n);
        return;
      }
      if (i.button === 'up' || i.button === 'down') move(moveCursor(cursor, rows.length + 1, 1, i.button));
      else if (i.button === 'b' || (i.button === 'a' && cursor === rows.length)) return leave();
      return;
    },
  };
}
