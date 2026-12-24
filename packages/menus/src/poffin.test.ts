/** The Poffin menus on the fixture pack: the Poffin Case's GIVE (party, summary, eating, the condition's change). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, dexOf, setupPokemon, type AppHost, type AppModel, type AppRequest, type GameState, type Poffin, type PoffinCaseView, type PoffinFeedView, type SummaryView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { poffinPreference } from '@opensinnoh/services';
import type { MenuContext } from './context.ts';
import { createApp } from '../../../tests/fixtures/settled.ts';
import { printed } from './strings.ts';
import { feedScene } from './poffin-case.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries, loaded } = loadGamePacks([pack]);
const record = [...registries.newGame.values()][0]!;
const idle = { held: [], pressed: [], touch: null };

function fresh(): GameState {
  const s = newGameState(record, registries, loaded.order, 1);
  s.party.push(setupPokemon(s, registries, 0, 'fixture:SPECIES_MOSSLET' as Id, 12));
  s.poffins = [{ type: 7, flavors: [0, 32, 32, 0, 0], smoothness: 20 }];
  return s;
}
function open(s: GameState, request: AppRequest): AppModel {
  const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  return createApp(request, { registries, state: s, log: { stub: () => {} }, host });
}
const tap = (app: AppModel, t: string) => app.step({ ...idle, tap: t });
const press = (app: AppModel, button: 'a' | 'b') => app.step({ ...idle, held: [button], pressed: [button] });
function until(app: AppModel, name: string): void {
  for (let i = 0; i < 2000 && app.view().app !== name; i++) app.step(idle);
  expect(app.view().app).toBe(name);
}

describe('the eating scene (poffin_case/cutscene.c)', () => {
  /** The picture's places from its return on to the message, for a Poffin of one flavour. */
  const eats = (flavor: number) => {
    const s = fresh();
    const flavors: Poffin['flavors'] = [0, 0, 0, 0, 0];
    flavors[flavor] = 32;
    const poffin = { type: flavor, flavors, smoothness: 20 };
    const app = feedScene({ registries, state: s, text: { t: (key: string) => key, printMessage: (name: string) => printed(name) }, host: { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }) } } as unknown as MenuContext, 0, poffin, () => 'pop');
    const seen: PoffinFeedView[] = [];
    for (let v = app.view() as PoffinFeedView; !v.message; v = app.view() as PoffinFeedView) {
      seen.push(v);
      app.tick!(idle);
    }
    return { pref: poffinPreference(poffin, dexOf(registries).nature(s.party[0]!.pid)), seen };
  };

  it('the Pokémon faces right and hops three times when it likes the Poffin, or shakes itself when it does not', () => {
    const all = [0, 1, 2, 3, 4].map(eats);
    const liked = all.find((e) => e.pref === 'like')!;
    const disliked = all.find((e) => e.pref === 'dislike')!;
    const neutral = all.find((e) => e.pref === 'neutral')!;
    expect(liked.seen.length - neutral.seen.length).toBe(28);
    expect(disliked.seen.length - neutral.seen.length).toBe(33);
    expect(neutral.seen.at(-1)!.mon).toMatchObject({ mirrored: true, x: 128, y: 96, scale: 4096 });
    const hops = liked.seen.slice(-27).map((v) => v.mon.y);
    expect(hops.slice(0, 9)).toEqual([96, 86, 79, 75, 74, 75, 79, 86, 96]);
    expect([hops.slice(9, 18), hops.slice(18)]).toEqual([hops.slice(0, 9), hops.slice(0, 9)]);
    expect(disliked.seen.slice(-32, -26).map((v) => v.mon.x - 128)).toEqual([0, 2, 0, -2, 0, 0]);
  });
});

describe('the Poffin Case (poffin_case/main.c)', () => {
  it('GIVE: the party, the summary CONDITION and OK, the eating, then A feeds and the raised conditions show', () => {
    const s = fresh();
    const app = open(s, { app: 'poffin-case' });
    expect((app.view() as PoffinCaseView).app).toBe('poffin-case');
    tap(app, 'row:0');
    tap(app, 'menu:0');
    until(app, 'party');
    tap(app, 'slot:0');
    until(app, 'summary');
    const feed = app.view() as SummaryView;
    expect([feed.mode, feed.page]).toEqual(['feed', 'condition']);
    tap(app, 'ok');
    until(app, 'poffin-feed');
    until(app, 'summary');
    expect((app.view() as SummaryView).mode).toBe('condition-change');
    const before = { ...s.party[0]!.condition };
    for (let i = 0; i < 12 && app.view().app === 'summary'; i++) {
      press(app, 'a');
      for (let j = 0; j < 8; j++) app.step(idle);
    }
    until(app, 'poffin-case');
    expect(s.poffins).toEqual([]);
    const after = s.party[0]!.condition;
    expect(after.sheen).toBe(before.sheen + 20);
    expect(after.beauty + after.cute).toBeGreaterThan(before.beauty + before.cute);
  });
});
