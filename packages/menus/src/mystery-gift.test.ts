/** Mystery Gift's way out on the fixture pack, with texts of our own (the ROM's sounds and cards: tests/integration/mystery-gift.rom.test.ts). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPackFolder, type Button, type Id } from '@opensinnoh/core';
import { MYSTERY_GIFTS, type Registries } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createMysteryGift } from './index.ts';
import { DISCARD_TICKS, MYSTERY_GIFT_MESSAGES } from './mystery-gift.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const { registries: fixture, loaded } = loadGamePacks([readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture')]);
const texts = new Map([...fixture.texts, ...MYSTERY_GIFT_MESSAGES.map((name) => [`fixture:${name}` as Id, { id: `fixture:${name}`, text: name }] as const)]);
const kind = [...fixture.species.values()][0]!;
const darkrai = 'fixture:SPECIES_GIFT' as Id;
const species = new Map(fixture.species).set(darkrai, { ...kind, id: darkrai, sourceIndex: MYSTERY_GIFTS.darkrai.species });
const registries = { ...fixture, texts, species } as unknown as Registries;

describe('the save after Mystery Gift', () => {
  const visit = (...buttons: Button[]) => {
    const gift = 'darkrai';
    const state = newGameState([...fixture.newGame.values()][0]!, registries, loaded.order, 1);
    state.mysteryGift = { unlocked: true, received: [gift], cards: [{ gift, received: '2009-03-22' }, null, null], deliveries: Array(8).fill(null) };
    const app = createMysteryGift({ registries, state, date: () => '2009-03-22', host: {}, log: { stub: () => {} } });
    let result = null;
    for (const b of buttons) {
      result = app.step({ held: [b], pressed: [b], touch: null });
      for (let i = 0; i < DISCARD_TICKS + 60 && !result; i++) result = app.step({ held: [], pressed: [], touch: null });
    }
    return { state, result };
  };

  it('is written when a card was trashed, and not when they were only looked at', () => {
    // CHECK CARD, its list, back out, EXIT by B.
    expect(visit('down', 'a', 'a', 'b', 'b', 'b').result).toEqual({ app: 'mystery-gift', changed: false });
    // The list's TRASH, YES (the question is on NO) to throwing it away; without cards the menu is back.
    const trashed = visit('down', 'a', 'a', 'down', 'a', 'up', 'a', 'b');
    expect(trashed.state.mysteryGift!.cards).toEqual([null, null, null]);
    expect(trashed.result).toEqual({ app: 'mystery-gift', changed: true });
  });
});
