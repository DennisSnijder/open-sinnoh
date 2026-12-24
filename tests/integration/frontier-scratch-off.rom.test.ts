/**
 * The Battle Frontier's Scratch-Off Cards on the ROM (OPENSINNOH_NDS_ROM): the imported prizes against the decomp's
 * (sAvailableItems), the attendant's replay (frontier-replays.ts), and a session played to a payout: each card's cells
 * read from the app's view, a winning three scratched with the stylus, and the script's prizes in the bag.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { SCRATCH_OFF, itemCount, type NewGame, type ScratchOffView } from '@opensinnoh/contracts';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createApp } from '@opensinnoh/menus';
import { SCRATCH_CELL_BOXES, scratchWin } from '@opensinnoh/services';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { frontierReplay } from './frontier-replays.ts';

const item = (n: string) => `platinum:ITEM_${n}` as Id;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Battle Frontier: Scratch-Off Cards (OPENSINNOH_NDS_ROM)', () => {
  it('imports the prizes: sAvailableItems and the Nugget', () => {
    const t = (romSlice().pack.registries.newGame as unknown as NewGame[])[0]!.scratchOff!;
    const berries = ['POMEG', 'KELPSY', 'QUALOT', 'HONDEW', 'GREPA', 'TAMATO', 'OCCA', 'PASSHO', 'WACAN', 'RINDO', 'YACHE', 'CHOPLE', 'KEBIA', 'SHUCA', 'COBA', 'PAYAPA', 'TANGA', 'CHARTI', 'KASIB', 'HABAN', 'COLBUR', 'BABIRI', 'CHILAN'];
    expect(t).toEqual({ berries: berries.map((b) => item(`${b}_BERRY`)), nugget: item('NUGGET') });
  });

  frontierReplay('sys-scratch-off');

  it('a session played to a win on every card: the prizes reach the bag through GetScratchOffCardsWonItem', async () => {
    const { pack } = romSlice();
    const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed: 4, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
    // The replay up to the app (its first lines), then the session by hand.
    const prefix = readReplay('sys-scratch-off.replay').split('\n');
    const open = prefix.findIndex((l) => l.startsWith('until app scratch-off'));
    const r = await runReplay(gameDriver(game), prefix.slice(0, open + 1).join('\n'), { name: 'sys-scratch-off.replay', resolve: resolveReplay, registries: game.registries, seed: 4, repeat: false });
    expect(r.error).toBeUndefined();
    const view = () => game.snapshot().app as ScratchOffView;
    const until = (phase: ScratchOffView['phase'], max = 600) => {
      for (let i = 0; i < max && view()?.phase !== phase; i++) game.advance(1);
      expect(view()?.phase).toBe(phase);
    };
    const tap = (id: string) => {
      game.tap(id);
      game.advance(1);
    };
    for (const card of [3, 3, 0]) {
      until('pick');
      tap(`card:${card}`);
    }
    const won: { item: Id; count: number }[] = [];
    for (let card = 0; card < SCRATCH_OFF.cards; card++) {
      until('scratch');
      const v = view();
      // A winning three: three of one Pokémon, or two and a Ditto.
      const value = [0, 1, 2, 3].find((x) => v.cells.filter((c) => c === x).length === 3)!;
      const cells = v.cells.flatMap((c, i) => (c === value ? [i] : [])).slice(0, 3);
      expect(scratchWin(cells.map((c) => v.cells[c]!))).toBe(value);
      won.push({ item: v.items[value]!.item, count: v.items[value]!.item === item('NUGGET') ? 1 : 3 });
      for (const c of cells) {
        const b = SCRATCH_CELL_BOXES[c]!;
        for (let y = b.top + 2; y <= b.bottom - 2 && view().phase === 'scratch' && !view().revealed.includes(c); y += 4) {
          for (let x = b.left + 2; x <= b.right - 2; x += 6) tap(`scratch:${x},${y}`);
          tap('scratch-up');
        }
      }
      expect(view().phase).toBe('win');
      expect(view().win?.value).toBe(value);
    }
    for (let i = 0; i < 600 && game.snapshot().app; i++) game.advance(1);
    expect(game.snapshot().app).toBeNull();
    const before = new Map(won.map((w) => [w.item, itemCount(game.snapshot().state, w.item)]));
    expect([...before.values()].every((n) => n === 0)).toBe(true);
    const d = gameDriver(game);
    await d.advanceText(3000);
    await d.until({ kind: 'idle' }, 3000);
    const state = game.snapshot().state;
    const totals = new Map<Id, number>();
    for (const w of won) totals.set(w.item, (totals.get(w.item) ?? 0) + w.count);
    for (const [id, n] of totals) expect(itemCount(state, id), id).toBe(n);
    expect(state.frontier?.bp).toBe(4);
  }, 600_000);
});
