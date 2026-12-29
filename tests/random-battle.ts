/**
 * Random presses in battles on the real game: the cases of tests/battle-soak.ts and the battles it has not (Safari, the
 * catching lesson, scripted ones), played as the app plays them: buttons, taps in the bag, the party, the summary and the
 * naming screen, and clicks on the battle's card. Whatever is pressed, no battle throws and each can be left.
 */
import { DEFAULT_CLOCK, Prng, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, dexOf, giveItem, setupPokemon, type AppHost, type BattleSetup, type InputFrame } from '@opensinnoh/contracts';
import { CountingStubLog, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createBattle } from '../packages/battle/src/controller.ts';
import { soakCase, type SoakFacility, type SoakWorld } from './battle-soak.ts';
import { cardChoices } from './card-choices.ts';

export const OTHER_BATTLES = ['safari', 'lesson', 'static', 'full-boxes'] as const;
export type RandomBattle = SoakFacility | (typeof OTHER_BATTLES)[number];

const BUTTONS: Button[] = ['a', 'a', 'a', 'a', 'a', 'b', 'up', 'down', 'left', 'right', 'x', 'y', 'l', 'r', 'start', 'select'];
const TAPS = ['back', 'cancel', 'next', 'prev', 'ok', 'yes', 'no', 'close', ...[0, 1, 2, 3, 4, 5].flatMap((n) => ['slot', 'menu', 'row', 'pocket', 'move', 'page'].map((k) => `${k}:${n}`))];
/** A battle takes some thousand ticks; these are far more than any needs. */
const LIMIT = 600_000;
const P = (s: string) => `platinum:${s}` as Id;

export interface RandomBattleResult {
  outcome: string;
  presses: number;
  ticks: number;
}

export function playRandomBattle(w: SoakWorld, kind: RandomBattle, seed: number): RandomBattleResult {
  const rng = new Prng(seed);
  const pick = <T,>(of: readonly T[]): T => of[rng.below(of.length)]!;
  // Most play on, some run or give up as soon as they can.
  const stays = seed % 4 > 0;
  const other = (OTHER_BATTLES as readonly string[]).includes(kind);
  const c = soakCase(w, other ? 'any-wild' : (kind as SoakFacility), seed);
  const registries = c.reg ?? w.reg;
  const state = newGameState(w.record, w.reg, w.order, seed);
  const setup: BattleSetup = structuredClone(c.setup);
  if (kind === 'safari') Object.assign(setup, { kind: 'safari', safariBalls: 1 + rng.below(30), wild: [{ species: setup.wild[0]!.species, level: 25 }] });
  if (kind === 'static') Object.assign(setup, { kind: 'static', wild: [{ species: setup.wild[0]!.species, level: 50 }] });
  if (kind === 'lesson') Object.assign(setup, { kind: 'tutorial', wild: [{ species: P('SPECIES_BIDOOF'), level: 2 }], counterpart: { name: 'Dawn', gender: 'female', species: P('SPECIES_PIPLUP') } });
  const party = structuredClone(c.party);
  const bag = setup.frontier ? c.bag : state.bag;
  if (!setup.frontier) {
    // Every item a battle's bag shows; a level away from the next moves; some full parties.
    for (const item of registries.items.values()) if (item.battlePocket) giveItem(state, registries, item.id, 1 + rng.below(20));
    const dex = dexOf(registries);
    for (const m of party) if (rng.below(2) && m.level < 100 && !m.isEgg) m.exp = dex.expTable(dex.form(m.species, m.form).growthRate)[m.level + 1]! - 1;
    while (kind === 'full-boxes' && party.length < 6) party.push(setupPokemon(state, registries, party.length, P('SPECIES_BIDOOF'), 5));
  }
  state.party = party;
  const log = new CountingStubLog(() => {});
  const free = kind === 'full-boxes' ? null : { box: 0, name: 'BOX 1' };
  const last: string[] = [];
  let presses = 0;
  let ticks = 0;
  const note = (what: string) => {
    presses++;
    last.push(`${ticks}:${what}`);
    if (last.length > 40) last.shift();
  };
  const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  try {
    const battle = createBattle(setup, {
      registries, party: structuredClone(party), bag: structuredClone(bag), pc: { current: { box: 0, name: 'BOX 1' }, free, metBebe: seed % 2 === 0 }, met: { zone: null, date: null },
      player: { name: 'Lucas', gender: 'male', trainerId: state.trainerId, rival: 'Barry' }, money: 1000, badges: rng.below(9), caught: [], seed: rng.next() >>> 0, textSpeed: 1, log,
      options: { scene: rng.below(4) === 0, style: pick(['shift', 'set'] as const) },
    });
    let app: ReturnType<typeof createApp> | null = null;
    while (!battle.done()) {
      if (++ticks > LIMIT) throw new Error(`the battle has not ended after ${LIMIT} ticks: ${JSON.stringify(battle.view().prompt)}`);
      let frame: InputFrame = { held: [], pressed: [], touch: null };
      if (rng.below(3) === 0) {
        const prompt = stays && !app ? battle.view().prompt : null;
        const leaves = prompt?.kind === 'forfeit' || prompt?.kind === 'next' || (prompt?.kind === 'command' && prompt.cursor === 3);
        const pressed: Button[] = leaves ? [pick(['b', 'up', 'right'])] : [pick(BUTTONS), ...(rng.below(4) ? [] : [pick(BUTTONS)])];
        const tap = app && rng.below(4) === 0 ? pick(TAPS) : undefined;
        frame = { held: pressed, pressed, touch: rng.below(8) ? null : { x: rng.below(256), y: rng.below(192) }, ...(tap ? { tap } : {}) };
        note(tap ?? pressed.join('+'));
      }
      if (app) {
        const result = app.step(frame);
        if (result) {
          app = null;
          battle.appDone(result);
        } else app.view();
        continue;
      }
      if (rng.below(12) === 0) {
        const choices = cardChoices(battle.view()).filter((x) => !stays || (x.kind !== 'run' && !(x.kind === 'answer' && x.yes)));
        if (choices.length) {
          const choice = pick(choices);
          note(JSON.stringify(choice));
          battle.choose(choice);
        }
      }
      battle.step(frame);
      const request = battle.done() ? null : battle.app();
      if (request) app = createApp(request, { registries, state, log, host });
      else battle.view();
    }
    return { outcome: battle.done()!.outcome, presses, ticks };
  } catch (e) {
    throw new Error(`${kind}, seed ${seed}, tick ${ticks}: ${(e as Error).message}\nlast: ${last.join(' ')}\n${c.label}`, { cause: e });
  }
}
