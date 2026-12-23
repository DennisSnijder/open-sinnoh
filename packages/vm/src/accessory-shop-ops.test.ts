/** The Flower Shop's accessory exchange (accessory-shop-ops.ts) on the fixture pack with a synthetic table and text bank. */
import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import { ACCESSORIES, giveItem, itemCount, type NewGame, type Registries } from '@opensinnoh/contracts';
import { Driver, loadFixture, newState, replaceByNumber } from './test-support.ts';

const fixture = loadFixture();
/** The fixture has no berry; any item stands in. */
const BERRY = [...fixture.registries.items.values()].find((i) => i.pocket === 'items')!;
const FLOWER = [
  '', '', '', '', 'greet', 'thanks', 'purchase', '{var 1} {var 0} for {var 2}?', 'success', 'not enough', 'cant carry', 'come again', 'post', 'traded all', 'YES', 'NO', '{var 0}', 'Needed: {var 1}', 'In Bag: {var 2}', 'EXIT',
];
function registriesWith(accessoryShop: NewGame['accessoryShop']): Registries {
  const out = Object.fromEntries(Object.entries(fixture.registries).map(([k, m]) => [k, new Map(m as Map<Id, unknown>)])) as Record<string, Map<Id, unknown>>;
  const bank = (name: string, sourceIndex: number, texts: string[]) => {
    const messages = texts.map((_, i) => `fixture:${name}_${i}` as Id);
    messages.forEach((id, i) => out.texts!.set(id, { id, text: texts[i]! }));
    for (const [id, b] of out.textBanks!) if ((b as { sourceIndex?: number }).sourceIndex === sourceIndex) out.textBanks!.delete(id);
    out.textBanks!.set(`fixture:BANK_${name}` as Id, { id: `fixture:BANK_${name}`, sourceIndex, messages });
  };
  bank('FLOWER_SHOP', 572, FLOWER);
  bank('ACCESSORIES', 386, Array.from({ length: ACCESSORIES.count }, (_, i) => `Acc${i}`));
  bank('PLURALS', 394, Array.from({ length: 500 }, (_, i) => `Items${i}`));
  const [id, ng] = [...out.newGame!][0]!;
  out.newGame!.set(id, { ...(ng as NewGame), ...(accessoryShop ? { accessoryShop } : {}) });
  replaceByNumber(out, fixture.registries);
  return out as unknown as Registries;
}
const labels = new Map([...fixture.labels, ...Object.entries(parseIR('fixture:Run::\n  show_accessory_shop\n  end\n').labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
const GOODS = [{ accessory: 3, berry: BERRY.id, count: 1 }, { accessory: 70, berry: BERRY.id, count: 10 }];

function open(goods: NewGame['accessoryShop'], berries: number, full: number[] = []) {
  const registries = registriesWith(goods);
  const d = new Driver(registries, labels, newState());
  giveItem(d.state, registries, BERRY.id, berries);
  for (const a of full) d.state.fashionCase.accessories[a] = 9;
  d.vm.start({ label: 'fixture:Run' as Id, zone: 'fixture:TOWN', source: 'test' });
  /** Until a message is printed whole and the shop waits; gives its text. */
  const says = () => {
    d.until(() => !!d.vm.view().message?.waitingForInput || !!d.vm.view().yesNo || (!!d.vm.view().menu && d.vm.view().message?.text === 'purchase'));
    for (let i = 0; i < 4; i++) d.tick();
    return d.vm.view().message!.text;
  };
  return { d, says };
}

describe('show_accessory_shop (decomp accessory_shop.c)', () => {
  it('trades berries for an accessory and shows what each costs', () => {
    const { d, says } = open(GOODS, 12);
    expect(says()).toBe('greet');
    d.press('a');
    expect(says()).toBe('purchase');
    expect(d.vm.view().menu).toMatchObject({ entries: ['Acc3', 'Acc70', 'EXIT'], x: 136, y: 8, width: 112 });
    expect(d.vm.view().floorWindow).toMatchObject({ x: 8, y: 88, width: 112, height: 48, lines: [{ text: BERRY.name }, { text: 'Needed:   1' }, { text: 'In Bag:  12' }] });
    d.press('a');
    expect(says()).toBe(`1 ${BERRY.name} for Acc3?`);
    d.press('b');
    expect(says()).toBe('purchase');
    d.press('down');
    d.press('a');
    expect(says()).toBe(`10 Items${BERRY.sourceIndex} for Acc70?`);
    d.press('a');
    expect(says()).toBe('success');
    d.press('a');
    expect(says()).toBe('post');
    expect([itemCount(d.state, BERRY.id), d.state.fashionCase.accessories[70]]).toEqual([2, 1]);
    d.press('a');
    expect(says()).toBe('purchase');
    // The unique accessory is held now; with 2 berries the question of the berries comes first.
    d.press('a');
    says();
    d.press('a');
    expect(says()).toBe('not enough');
    giveItem(d.state, fixture.registries, BERRY.id, 10);
    d.press('a');
    says();
    d.press('a');
    says();
    d.press('a');
    expect(says()).toBe('cant carry');
    d.press('a');
    says();
    expect(d.vm.view().floorWindow).toBeDefined();
    d.press('down');
    expect(d.vm.view().floorWindow).toBeUndefined();
    d.press('a');
    expect(says()).toBe('come again');
    expect(d.vm.view().menu).toBeNull();
    d.press('a');
    d.until(() => !d.vm.running());
    expect(itemCount(d.state, BERRY.id)).toBe(12);
    expect([...d.log.keys.keys()]).toEqual([]);
  });

  it('says so when the last accessory fits no more, and sells nothing to a full case', () => {
    const last = open(GOODS, 5, [70]);
    last.d.state.fashionCase.accessories[3] = 8;
    last.says();
    for (const expected of ['purchase', '1', 'success', 'post', 'traded all', 'thanks']) {
      last.d.press('a');
      expect(last.says()).toContain(expected);
    }
    last.d.press('a');
    last.d.until(() => !last.d.vm.running());
    const full = open(GOODS, 5, [3, 70]);
    expect(full.says()).toBe('greet');
    full.d.press('a');
    expect(full.says()).toBe('thanks');
    full.d.press('a');
    full.d.until(() => !full.d.vm.running());
  });

  it('without the table the clerk does nothing, and the op is logged', () => {
    const { d } = open(undefined, 5);
    d.until(() => !d.vm.running());
    expect([...d.log.keys.keys()]).toEqual(['scripts:accessory-shop']);
  });
});
