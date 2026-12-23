import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Button, type Id } from '@opensinnoh/core';
import { baseBadgeCount, DEFAULT_DEVICE_OPTIONS, engineSequence, type AppHost, type AppModel, type NewGame, type Registries, type StartMenuView, type TrainerCardView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries, loaded } = loadGamePacks([pack]);
const record = [...registries.newGame.values()][0]!;
const id = (s: string) => `fixture:${s}` as Id;

/** The fixture as a base with HeartGold's start menu unlocks, its POKéGEAR and sixteen badges (H4). */
const GATES = { bag: id('FLAG_TALKED_TO_HELPER'), trainerCard: id('FLAG_HIDE_GUIDE'), save: id('FLAG_NEW_GAME_DONE'), options: id('FLAG_TRAINER_HIKER'), pokegear: { flag: id('FLAG_TRAINER_TWINS'), label: id('StartMenu_Text_Retire') } };
const BADGES = Array.from({ length: 16 }, (_, i) => id(`BADGE_${i}`));
const gated: Registries = { ...registries, newGame: new Map([[record.id, { ...record, startMenu: GATES, badges: BADGES } satisfies NewGame]]) };

function host(): AppHost {
  const options = { ...DEFAULT_DEVICE_OPTIONS };
  return { options: () => options, setOption: (k, v) => void (options[k] = v), save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
}
function press(app: AppModel, b: Button) {
  app.step({ held: [b], pressed: [b], touch: null });
  return app.step({ held: [], pressed: [], touch: null });
}

describe('a base with its own start menu unlocks (NewGame.startMenu, HeartGold)', () => {
  it('shows BAG, the card, SAVE, OPTIONS and POKéGEAR only once their flags are set; POKéGEAR follows BAG', () => {
    const state = newGameState(record, gated, loaded.order, 1);
    const stubs: string[] = [];
    const app = createApp({ app: 'start-menu' }, { registries: gated, state, host: host(), log: { stub: (k) => void stubs.push(k) } });
    const ids = () => (app.view() as StartMenuView).entries.map((e) => e.id);
    expect(ids()).toEqual(['exit']);
    for (const f of [GATES.bag, GATES.trainerCard, GATES.save, GATES.options, GATES.pokegear.flag]) state.flags[f] = true;
    expect(ids()).toEqual(['bag', 'pokegear', 'trainer', 'save', 'options', 'exit']);
    expect((app.view() as StartMenuView).entries[1]!.label).toBe(registries.texts.get(GATES.pokegear.label)!.text);
    // POKéGEAR opens its placeholder (logged), and B goes back to the menu.
    app.step({ held: [], pressed: [], touch: null, tap: 'entry:1' });
    expect(app.view()).toEqual({ app: 'pokegear', title: registries.texts.get(GATES.pokegear.label)!.text });
    expect(stubs).toEqual(['menus:pokegear']);
    press(app, 'b');
    expect(app.view()!.app).toBe('start-menu');
  });

  it('the trainer card shows the base’s sixteen badges in its order', () => {
    const state = newGameState(record, gated, loaded.order, 1);
    state.badges = [BADGES[0]!, BADGES[9]!];
    const app = createApp({ app: 'start-menu' }, { registries: gated, state, host: host(), log: { stub: () => {} } });
    state.flags[GATES.trainerCard] = true;
    app.step({ held: [], pressed: [], touch: null, tap: 'entry:0' });
    const card = app.view() as TrainerCardView;
    expect(card.app).toBe('trainer-card');
    expect(card.badges.map((b, i) => (b ? i : -1)).filter((i) => i >= 0)).toEqual([0, 9]);
    expect(card.badges).toHaveLength(16);
  });

  it("the card turns to an expansion's page once one of its badges is got; the base's badges stay its own", () => {
    const extra = Array.from({ length: 8 }, (_, i) => id(`EXTRA_${i}`));
    const cased: Registries = { ...gated, badgeCases: new Map([[id('CASE'), { id: id('CASE'), title: 'Elsewhere', badges: extra.map((badge, i) => ({ badge, name: `Name ${i}` })) }]]) };
    const state = newGameState(record, cased, loaded.order, 1);
    state.badges = [BADGES[0]!];
    state.flags[GATES.trainerCard] = true;
    const open = () => {
      const app = createApp({ app: 'start-menu' }, { registries: cased, state, host: host(), log: { stub: () => {} } });
      app.step({ held: [], pressed: [], touch: null, tap: 'entry:0' });
      return { app, card: () => app.view() as TrainerCardView };
    };
    const without = open();
    press(without.app, 'right');
    expect(without.card().extra).toBeUndefined();
    state.badges.push(extra[2]!);
    const { app, card } = open();
    expect(card().extra).toMatchObject({ title: 'Elsewhere', open: false });
    expect(card().extra!.badges.map((b) => b.got)).toEqual([false, false, true, false, false, false, false, false]);
    expect(card().badges.filter(Boolean)).toHaveLength(1);
    expect(card().badges).toHaveLength(16);
    press(app, 'right');
    expect(card().extra!.open).toBe(true);
    app.step({ held: [], pressed: [], touch: null, tap: 'case' });
    expect(card().extra!.open).toBe(false);
    expect(baseBadgeCount(state.badges, cased)).toBe(1);
  });

  it('without the table (Platinum, the fixture) the entries and badges are as before', () => {
    const state = newGameState(record, registries, loaded.order, 1);
    const app = createApp({ app: 'start-menu' }, { registries, state, host: host(), log: { stub: () => {} } });
    expect((app.view() as StartMenuView).entries.map((e) => e.id)).toEqual(['bag', 'trainer', 'save', 'options', 'exit']);
  });
});

describe('the engine’s own sounds (contracts engineSequence)', () => {
  const seq = [...registries.sequences.values()].find((s) => s.sourceIndex !== undefined)!;
  const other = [...registries.sequences.values()].find((s) => s.id !== seq.id)!;
  it('without a table: by sourceIndex and by name', () => {
    expect(engineSequence(registries, seq.sourceIndex!)).toBe(seq.id);
    expect(engineSequence(registries, seq.id.slice(seq.id.indexOf(':') + 1))).toBe(seq.id);
    expect(engineSequence(registries, 99999)).toBeUndefined();
  });
  it('with a table: the base’s sequence for the number, a role first, a name the table renames', () => {
    const sounds = { [String(seq.sourceIndex)]: other.id, 'start-cancel': seq.id, SEQ_PLATINUM_ONLY: other.id };
    const table: Registries = { ...registries, newGame: new Map([[record.id, { ...record, sounds }]]) };
    expect(engineSequence(table, seq.sourceIndex!)).toBe(other.id);
    expect(engineSequence(table, seq.sourceIndex!, 'start-cancel')).toBe(seq.id);
    expect(engineSequence(table, seq.sourceIndex!, 'no-such-role')).toBe(other.id);
    expect(engineSequence(table, 'SEQ_PLATINUM_ONLY')).toBe(other.id);
    // A number the table lacks plays nothing, even when a sequence has that sourceIndex.
    expect(engineSequence(table, other.sourceIndex ?? 99999)).toBeUndefined();
  });
});
