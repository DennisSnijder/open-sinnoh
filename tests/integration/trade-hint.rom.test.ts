/**
 * The TRAINER MEMO's line on trade evolutions by level (OPENSINNOH_NDS_ROM): on every species that evolves by trading it says
 * what `evolutionTarget` does, and it fits the DS's window, in English and in German.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, ENGLISH, evolutionTarget, GERMAN, MAX_LEVEL, type Id, type Pokemon } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, dexOf, setupPokemon, type AppHost, type StartMenuView, type SummaryView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState, ownTexts } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { ROM, romSlice } from '../rom.ts';

/** The memo's window (decomp pokemon_summary_screen window.c): 17 × 18 tiles, a line two. */
const WIDTH = 17 * 8;
const LINES = 9;

describe.skipIf(!ROM)('the memo of a Pokémon that evolves by trading (OPENSINNOH_NDS_ROM)', () => {
  // A skipped describe's body still runs.
  if (!ROM) return void it('needs a ROM', () => {});
  const { registries, loaded } = loadGamePacks([romSlice().pack]);
  const dex = dexOf(registries);
  const record = [...registries.newGame.values()][0]!;
  const words = ownTexts('platinum', record.language ?? ENGLISH);
  const EVOLVES = words.OpenSinnoh_Summary_Evolves!;
  // What stands around the items' names.
  const HOLDING = words.OpenSinnoh_Summary_EvolvesHolding!.split(/\{var 0(?: \d)?\}/);
  const traders = [...registries.species.values()].filter((s) => s.evolutions.some((e) => e.method.startsWith('TRADE')));

  const memo = (species: Id, change: (m: Pokemon) => void = () => {}, tradeEvolution = 0): string => {
    const state = newGameState(record, registries, loaded.order, 1);
    const mon = setupPokemon(state, registries, 0, species, 30);
    change(mon);
    state.party = [mon];
    const host = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS, tradeEvolution }), setOption: () => {}, save: () => {}, clock: () => DEFAULT_CLOCK } as unknown as AppHost;
    const app = createApp({ app: 'start-menu' }, { registries, state, log: { stub: () => {} }, host });
    const tap = (t: string) => app.step({ held: [], pressed: [], touch: null, tap: t });
    tap(`entry:${(app.view() as StartMenuView).entries.findIndex((e) => e.id === 'pokemon')}`);
    tap('slot:0');
    tap('menu:0');
    return (app.view() as SummaryView).memo.join('\n');
  };

  it('says that it evolves, and with which item, exactly when a level would do it', () => {
    expect(traders.length).toBeGreaterThan(10);
    for (const s of traders) {
      const items = s.evolutions.filter((e) => e.method === 'TRADE_WITH_HELD_ITEM').map((e) => e.item!);
      for (const held of [null, ...items, 'platinum:ITEM_EVERSTONE' as Id]) {
        const text = memo(s.id, (m) => void (m.heldItem = held));
        const mon = setupPokemon(newGameState(record, registries, loaded.order, 1), registries, 0, s.id, 30);
        mon.heldItem = held;
        const evolves = !!evolutionTarget(dex, mon, { kind: 'level', isNight: false, partySpecies: [], tradeSubstitute: true });
        // The line with an item can hold the one without.
        const holding = HOLDING.every((part) => text.includes(part));
        expect(text.includes(EVOLVES) && !holding, `${s.id} ${held}`).toBe(evolves);
        expect(holding, `${s.id} ${held}`).toBe(!evolves && items.length > 0);
        if (!evolves) for (const i of items) expect(text).toContain(registries.items.get(i)!.name);
      }
    }
  });

  it('says nothing with the option off, at the last level, or on a Pokémon that needs no trade', () => {
    const machoke = 'platinum:SPECIES_MACHOKE' as Id;
    expect(memo(machoke)).toContain(EVOLVES);
    expect(memo(machoke, undefined, 1)).not.toContain(EVOLVES);
    expect(memo(machoke, (m) => void (m.level = MAX_LEVEL))).not.toContain(EVOLVES);
    expect(memo('platinum:SPECIES_MACHOP' as Id)).not.toContain(EVOLVES);
  });

  it('fits the page, a hatched one too, in both languages', () => {
    const [newGame] = registries.newGame.values();
    const font = registries.fonts.get(newGame!.menuFont ?? newGame!.messageFont)!;
    const chars = [...font.chars];
    const width = (s: string) => [...s].reduce((n, c) => n + font.widths[chars.indexOf(c)]!, 0);
    const hatched = (m: Pokemon) => void (m.met = { ...m.met, date: '2026-12-29', egg: { zone: m.met.zone, date: '2026-12-28' } } as Pokemon['met']);
    for (const s of traders) expect(memo(s.id, hatched).split('\n').length, s.id).toBeLessThanOrEqual(LINES);
    const items = traders.flatMap((s) => s.evolutions).filter((e) => e.item).map((e) => registries.items.get(e.item!)!.name);
    for (const language of [ENGLISH, GERMAN]) {
      const own = ownTexts('platinum', language);
      const lines = [own.OpenSinnoh_Summary_Evolves!, ...items.flatMap((i) => [own.OpenSinnoh_Summary_EvolvesHolding!.replace(/\{var 0(?: \d)?\}/, i), `/ ${i}.`])].flatMap((x) => x.split('\n'));
      for (const l of lines) expect(width(l), l).toBeLessThanOrEqual(WIDTH);
    }
  });
});
