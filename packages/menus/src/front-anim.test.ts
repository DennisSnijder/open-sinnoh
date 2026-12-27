/**
 * Where a menu scene sets a Pokémon's picture moving, and what waits for it: the evolution (evolution.c), the hatching
 * (egg_hatch/main.c), the trade (trade_sequence), the Hall of Fame (hall_of_fame.c) and the summary (pokemon_summary_screen). The fixture's Pokémon with a
 * script that slides them 9 px right in 3 ticks after 1, two pictures of 5 ticks each and a cry 4 ticks in.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type AppModel, type AppRequest, type BattleAnimData, type EvolutionView, type HallOfFameRecordView, type HatchView, type PokemonEntranceView, type Registries, type SummaryView, type TradeView } from '@opensinnoh/contracts';
import { f, mon, newState, registries as fixture } from '../../world/src/testing.ts';
import { FrontAnim } from './front-anim.ts';
import { createApp } from './index.ts';

const SLIDE = [29, 24, 0, 35, 9, 3, 24, 0];
const front = { frames: [{ frame: 1, ticks: 4, dx: 0, dy: 0 }, { frame: 0, ticks: 4, dx: 0, dy: 0 }], animation: 0, startDelay: 1, cryDelay: 4 };
const data: BattleAnimData = { id: f('battle_anim'), positions: [], axes: [], backgrounds: [], statChange: [], pokemonAnims: [SLIDE] };
const pictures = [...fixture.pokemonSprites.values()][0]!;
const registries: Registries = {
  ...fixture,
  battleAnimData: new Map([[data.id, data]]),
  pokemonSprites: new Map([...fixture.species.keys(), f('SPECIES_EGG')].map((id) => [id, { ...pictures, id, front: id === f('SPECIES_EGG') ? { frames: [], animation: 0, startDelay: 0, cryDelay: 0 } : front }])),
};
/** The table's ten ticks outlast the slide; the first of them is the one it starts in. */
const LENGTH = 10;

const idle = { held: [] as Button[], pressed: [] as Button[], touch: null };
function open(request: AppRequest, reg = registries) {
  const state = newState();
  state.party = [mon('SPECIES_MOSSLET', 10), mon('SPECIES_DRIPLING', 10)];
  const cries: { tick: number; species: Id }[] = [];
  const music: string[] = [];
  let tick = 0;
  const sound = { playCry: (species: Id) => void cries.push({ tick, species }), cryPlaying: () => false, waitFanfare: () => false, playSe: () => {}, replaceBgm: (s: Id) => void music.push(s), playCutsceneBgm: (s: Id | null) => void music.push(`alone ${s}`), playEffectiveForZone: (zone: Id) => void music.push(`field ${zone}`), playFanfare: () => {}, stopBgm: () => void music.push('stop') } as unknown as NonNullable<AppHost['sound']>;
  const host: AppHost = { sound, options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  const app = createApp(request, { registries: reg, state, host, log: { stub: () => {} } });
  const step = (frame: Partial<Parameters<AppModel['step']>[0]> = {}) => {
    tick++;
    return app.step({ ...idle, ...frame });
  };
  return { app, state, step, cries, music, tick: () => tick };
}
/** The ticks `entrance` showed in the next `n`, and where it was. */
function moves(g: ReturnType<typeof open>, n: number, entrance: () => PokemonEntranceView | undefined) {
  const out: { tick: number; dx: number; frame: number }[] = [];
  for (let i = 0; i < n; i++) {
    g.step();
    const e = entrance();
    if (e) out.push({ tick: g.tick(), dx: e.dx, frame: e.frame });
  }
  return out;
}

describe('FrontAnim', () => {
  const ctx = (reg: Registries, stubs: string[] = []) => ({ registries: reg, log: { stub: (key: string) => void stubs.push(key) }, host: {} });
  it('moves by script and table, or by the table alone', () => {
    const play = (a: FrontAnim) => {
      const out = [];
      for (; !a.done; a.tick()) out.push([a.view!.frame, a.view!.dx]);
      expect(a.view).toBeUndefined();
      return out;
    };
    const m = { species: f('SPECIES_MOSSLET'), form: 0 };
    expect(play(new FrontAnim(ctx(registries), m))).toEqual([[1, 0], [1, 0], [1, 3], [1, 6], [1, 9], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
    expect(play(new FrontAnim(ctx(registries), m, { flip: true })).slice(2, 5)).toEqual([[1, -3], [1, -6], [1, -9]]);
    expect(play(new FrontAnim(ctx(registries), m, { framesOnly: true })).every(([, dx]) => dx === 0)).toBe(true);
  });
  it('says so when the packs have no scripts, and plays the pictures', () => {
    const stubs: string[] = [];
    const a = new FrontAnim(ctx(fixture, stubs), { species: f('SPECIES_MOSSLET'), form: 0 });
    expect(stubs).toEqual(['menus:pokemon-anims']);
    expect(a.done).toBe(false);
  });
});

describe('the scenes that move a Pokémon', () => {
  it('evolution: with the first message and once evolved, and each waits for its end', () => {
    const evolution = { app: 'evolution', slot: 0, target: f('SPECIES_DRIPLING'), method: 'LEVEL', source: 'level' } as const;
    const g = open(evolution);
    const sprite = (i: 0 | 1) => (g.app.view() as EvolutionView).sprites[i]!;
    const old = moves(g, 60, () => sprite(0).entrance);
    expect(old).toHaveLength(LENGTH - 1);
    expect(old.map((e) => e.dx).slice(0, 5)).toEqual([0, 3, 6, 9, 0]);
    expect(g.cries).toEqual([{ tick: old[0]!.tick + 3, species: f('SPECIES_MOSSLET') }]);
    for (let i = 0; i < 2000 && !sprite(1).entrance; i++) g.step();
    expect(sprite(1)).toMatchObject({ species: f('SPECIES_DRIPLING'), scale: 256, entrance: { frame: 1 } });
    // Nothing is written before it has come to rest.
    while (sprite(1).entrance) {
      expect(g.state.party[0]!.species).toBe(f('SPECIES_MOSSLET'));
      g.step();
    }
    g.step();
    expect(g.state.party[0]!.species).toBe(f('SPECIES_DRIPLING'));
  });

  it("the scenes' music: alone from the bag, with the field's back as it ends; over the paused field's after a battle; an egg's alone", () => {
    const play = (request: AppRequest, keys: Button[] = []) => {
      const g = open(request);
      for (let i = 0; i < 3000; i++) if (g.step({ pressed: i % 20 ? [] : keys })) return g.music;
      throw new Error(`${request.app} never ended`);
    };
    const evolution = (source: 'item' | 'level' | 'battle') => play({ app: 'evolution', slot: 0, target: f('SPECIES_DRIPLING'), method: 'LEVEL', source }, ['a']);
    const zone = newState().player.zone;
    // The fixture has no evolution song: only the scenes' own calls show.
    expect(evolution('item')).toEqual(['alone null', `field ${zone}`]);
    expect(evolution('level')).toEqual(['alone null', `field ${zone}`]);
    expect(evolution('battle')).toEqual([]);
    // The game brings the field's back as these close (game.ts).
    expect(play({ app: 'hatch', slot: 0 }, ['b'])).toEqual(['alone null']);
  });

  it('hatching: the cry at once, YES and NO only when it is still', () => {
    const g = open({ app: 'hatch', slot: 0 });
    const view = () => g.app.view() as HatchView;
    for (let i = 0; i < 400 && !view().mon.entrance; i++) g.step();
    expect(view()).toMatchObject({ white: 0, message: { text: expect.any(String) } });
    expect(g.cries).toEqual([{ tick: g.tick(), species: f('SPECIES_MOSSLET') }]);
    const from = g.tick();
    for (; view().mon.entrance; g.step()) expect(view().yesNo).toBeNull();
    expect(g.tick() - from).toBe(LENGTH - 1);
    // The question is said first.
    for (let i = 0; i < 400 && !view().yesNo; i++) g.step();
    expect(view()).toMatchObject({ yesNo: { cursor: 0 }, message: { waiting: false } });
    expect(view().message!.page).toBeUndefined();
  });

  it('trade: both change their two pictures with their cry, and no script moves them', () => {
    const g = open({ app: 'trade', sent: mon('SPECIES_MOSSLET', 10), received: mon('SPECIES_DRIPLING', 10), otName: 'Pell', background: 'day' });
    const view = () => g.app.view() as TradeView;
    const seen: { phase: string; tick: number; which: string }[] = [];
    for (let i = 0; i < 2000 && !g.step(); i++)
      for (const which of ['sent', 'received'] as const) {
        const e = view()[which].entrance;
        if (!e) continue;
        expect(e.dx).toBe(0);
        seen.push({ phase: view().phase, tick: view().tick, which });
      }
    expect(seen.filter((s) => s.which === 'sent')).toHaveLength(LENGTH - 1);
    expect(seen.find((s) => s.which === 'sent')).toEqual({ phase: 'send', tick: 89, which: 'sent' });
    expect(seen.find((s) => s.which === 'received')).toEqual({ phase: 'receive', tick: 86, which: 'received' });
    expect(g.cries.map((c) => c.species)).toEqual([f('SPECIES_MOSSLET'), f('SPECIES_DRIPLING')]);
  });

  it('trade: the received Pokémon faces the sent one in the wormhole, but for the species never mirrored', () => {
    const mirrored = (regs: typeof registries) => (open({ app: 'trade', sent: mon('SPECIES_MOSSLET', 10), received: mon('SPECIES_DRIPLING', 10), otName: 'Pell', background: 'day' }, regs).app.view() as TradeView).received.mirrored;
    expect(mirrored(registries)).toBe(true);
    const id = f('SPECIES_DRIPLING');
    expect(mirrored({ ...registries, species: new Map([...registries.species, [id, { ...registries.species.get(id)!, flipSprite: true }]]) } as typeof registries)).toBe(false);
  });

  it('the Hall of Fame: the two pictures alone with the cry at once, and the text goes only after both', () => {
    // A table that outlasts the text's three parts.
    const long = { ...front, frames: [{ frame: 1, ticks: 39, dx: 5, dy: 0 }, { frame: 0, ticks: 9, dx: 0, dy: 0 }, { frame: 1, ticks: 19, dx: 0, dy: 0 }] };
    const texts = new Map(fixture.texts);
    for (const n of ['Welcome', 'PokemonInfoMale', 'PokemonInfoFemale', 'PokemonInfoGenderless', 'OT', 'MetAt', 'HatchedAt', 'ObtainedInLinkTrade', 'ObtainedInFatefulEncounter', 'LeagueChampionCongratulations', 'PlayerInfo']) texts.set(f(`HallOfFame_Text_${n}`), { id: f(`HallOfFame_Text_${n}`), text: n });
    const run = (table: typeof front) => {
      const g = open({ app: 'hall-of-fame', mode: 'record' }, { ...registries, texts, pokemonSprites: new Map([...registries.pokemonSprites].map(([id, p]) => [id, { ...p, front: table }])) });
      const member = () => (g.app.view() as HallOfFameRecordView).member;
      const pictures: number[] = [];
      let leaves = 0;
      for (let i = 0; i < 400 && !leaves; i++) {
        g.step();
        const m = member();
        if (g.cries.length) pictures.push(m!.picture);
        else expect(m?.picture ?? 0).toBe(0);
        if (pictures.length && m!.frame!.y < 32) leaves = g.tick() - g.cries[0]!.tick;
      }
      return { cries: g.cries, runs: pictures.join('').match(/(.)\1*/g)!.map((r) => [Number(r[0]), r.length]), leaves };
    };
    const a = run(long);
    expect(a.cries).toEqual([{ tick: expect.any(Number), species: f('SPECIES_MOSSLET') }]);
    expect(a.runs.slice(0, 3)).toEqual([[1, 40], [0, 10], [1, 20]]);
    // 27 ticks of moving more than the text's own 43: it leaves that much later.
    expect(a.leaves - run(front).leaves).toBe(70 + 1 - 44);
  });
});

describe('the summary', () => {
  const summary = (g: ReturnType<typeof open>) => g.app.view() as SummaryView;
  const toSummary = (reg = registries) => {
    const g = open({ app: 'start-menu' }, reg);
    for (const tap of ['entry:0', 'slot:0', 'menu:0']) g.step({ tap });
    expect(g.app.view().app).toBe('summary');
    return g;
  };
  it('moves the Pokémon, mirrored, with its cry when it opens and on each other one, not on a page', () => {
    const g = toSummary();
    expect(summary(g).mon).toMatchObject({ mirrored: true, entrance: { frame: 1 } });
    expect(moves(g, 30, () => summary(g).mon.entrance).map((e) => e.dx).slice(0, 5)).toEqual([0, -3, -6, -9, 0]);
    expect(g.cries.map((c) => c.species)).toEqual([f('SPECIES_MOSSLET')]);
    g.step({ pressed: ['right'], held: ['right'] });
    expect(moves(g, 5, () => summary(g).mon.entrance)).toEqual([]);
    g.step({ pressed: ['down'], held: ['down'] });
    expect(moves(g, 30, () => summary(g).mon.entrance)).toHaveLength(LENGTH - 1);
    expect(g.cries.map((c) => c.species)).toEqual([f('SPECIES_MOSSLET'), f('SPECIES_DRIPLING')]);
  });

  it('leaves alone a species whose pictures are never turned round', () => {
    const species = new Map([...fixture.species].map(([id, s]) => [id, { ...s, flipSprite: true as const }]));
    const g = toSummary({ ...registries, species });
    expect(summary(g).mon.mirrored).toBe(false);
    expect(moves(g, 30, () => summary(g).mon.entrance).map((e) => e.dx).slice(0, 5)).toEqual([0, 3, 6, 9, 0]);
  });

  it('an Egg moves by its script alone, without a cry', () => {
    const g = open({ app: 'start-menu' });
    g.state.party[0]!.isEgg = true;
    for (const tap of ['entry:0', 'slot:0', 'menu:0']) g.step({ tap });
    expect(moves(g, 30, () => summary(g).mon.entrance)).toEqual([3, 6, 9].map((dx, i) => ({ tick: 4 + i, dx: -dx, frame: 0 })));
    expect(g.cries).toEqual([]);
  });
});
