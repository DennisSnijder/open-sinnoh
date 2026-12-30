/** The Floaroma Flower Shop's accessory exchange in the real game (OPENSINNOH_NDS_ROM): the table, and a trade with the clerk's own script. */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { giveItem, itemCount } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the Flower Shop (OPENSINNOH_NDS_ROM)', () => {
  it('trades berries for accessories', async () => {
    const slice = romSlice();
    expect(slice.report.unknowns['unmeasured-table']).toBeUndefined();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: romPacks(slice.pack), createWorld, createScriptRunner, createBattle, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    const goods = [...game.registries.newGame.values()][0]!.accessoryShop!;
    expect(goods).toHaveLength(22);
    expect(new Set(goods.map((g) => g.accessory)).size).toBe(22);
    expect(goods.every((g) => game.registries.items.get(g.berry)!.pocket === 'berries')).toBe(true);
    const costly = goods.findIndex((g) => g.count > 1);
    const [cheap, dear] = [goods[0]!, goods[costly]!];
    expect([cheap.count, costly]).toEqual([1, 8]);
    const replay = await runReplay(gameDriver(game), 'warp platinum:MAP_HEADER_FLOWER_SHOP 5 6 up\nuntil idle 600\n', { registries: game.registries, seed: 1, name: 'flower-shop', repeat: false });
    expect(replay.error).toBeUndefined();
    giveItem(game.state, game.registries, cheap.berry, 2);
    giveItem(game.state, game.registries, dear.berry, dear.count);
    const press = (b?: Button) => {
      game.step({ held: b ? [b] : [], pressed: b ? [b] : [], touch: null });
      game.step({ held: [], pressed: [], touch: null });
    };
    const view = () => game.scripts.view();
    const seen = new Set<string>();
    /** Presses A through the messages (and the YES) until `done`. */
    const until = (done: () => boolean) => {
      for (let i = 0; i < 400 && !done(); i++) {
        const v = view();
        const wait = v.message?.waitingForInput || v.yesNo;
        if (wait) seen.add(v.message!.text);
        press(wait ? 'a' : undefined);
      }
      expect(done()).toBe(true);
    };
    const have = (g: (typeof goods)[number]) => [game.state.fashionCase.accessories[g.accessory], itemCount(game.state, g.berry)];
    const purchase = game.registries.texts.get('platinum:FlowerShop_Text_Purchase' as Id)!.text;
    const shop = (name: string, n: number) => game.registries.texts.get(`platinum:FlowerShop_Text_${name}` as Id)!.text.replace(/\{var \d\}/, String(n).padStart(3)).trim();
    const listOpen = () => !!view().menu && view().message?.text === purchase;
    game.scripts.start({ label: 'platinum:FlowerShop_Beauty' as Id, zone: game.state.player.zone, source: 'test' });
    until(listOpen);
    expect(view().menu!.entries).toHaveLength(23);
    expect(view().floorWindow!.lines.map((l) => l.text.trim())).toEqual([game.registries.items.get(cheap.berry)!.name, shop('NeededBerries', 1), shop('BerriesInBag', 2)]);
    for (let i = 0; i < 4; i++) press();
    press('a');
    until(() => have(cheap)[0] === 1);
    until(listOpen);
    for (let i = 0; i < costly; i++) press('down');
    expect(view().menu!.cursor).toBe(costly);
    press('a');
    until(() => have(dear)[0] === 1);
    expect([have(cheap), have(dear)]).toEqual([[1, 1], [1, 0]]);
    until(listOpen);
    press('b');
    until(() => !game.scripts.running());
    expect(seen.size).toBeGreaterThanOrEqual(6);
    expect([...seen].every((s) => s.length > 0 && !s.includes('{'))).toBe(true);
    expect([...log.counts.keys()].filter((k) => k.includes('accessory'))).toEqual([]);
  });
});
