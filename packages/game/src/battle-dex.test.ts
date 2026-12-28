/** Who counts as seen or caught by being out in a battle (decomp BattleSystem_DexFlagSeen). A fake battle with four out. */
import { describe, expect, it } from 'vitest';
import type { Battle, BattleSetup, BattleView, CreateBattle, CreateWorld } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { createGame } from './game.ts';
import { CountingStubLog } from './stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const id = (s: string) => `fixture:${s}` as Id;
const out = (side: 'player' | 'enemy', species: string, form = 0) => ({ side, species: id(`SPECIES_${species}`), form, gender: 'female' as const, hp: 10, maxHp: 10 });

const FRONTIER = { trainers: [{ class: id('TRAINER_CLASS_CAMPER') }] } as BattleSetup['frontier'];

/** The Pokédex after a battle with these on screen. */
function dexAfter(setup: Partial<BattleSetup>, onScreen: ReturnType<Battle['onScreen']>) {
  let start!: (s: BattleSetup) => void;
  const world: CreateWorld = (deps) => {
    start = deps.battles.start;
    return createFakeWorld(deps);
  };
  const battle: CreateBattle = (_setup, deps) => {
    let ticks = 0;
    return {
      step: () => void ticks++,
      choose: () => {},
      view: () => ({ battlers: [] }) as unknown as BattleView,
      prompting: () => false,
      waitsForButton: () => false,
      onScreen: () => onScreen,
      done: () => (ticks >= 2 ? { outcome: 'won', turns: 1, ballsThrown: 0, defeated: 0, party: deps.party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled: [] } : null),
      ending: () => null,
      app: () => null,
      appDone: () => {},
    };
  };
  const game = createGame({ packs: [readPack('fixture')], createWorld: world, createScriptRunner: createFakeScriptRunner, createBattle: battle, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-10-14T00:00:00.000Z' });
  start({ kind: 'trainer', trainers: [id('TRAINER_CAMPER')], wild: [], background: null, terrain: null, time: 'day', ...setup } as BattleSetup);
  for (let i = 0; i < 10 && game.inBattle(); i++) game.tick();
  expect(game.inBattle()).toBe(false);
  return game.state.pokedex;
}

describe('the Pokédex and the battlers on screen', () => {
  const four = [out('player', 'EMBERKIT'), out('player', 'DRIPLING', 1), out('enemy', 'SKYLET'), out('enemy', 'MOSSLET')];
  const seen = (...species: string[]) => species.map((s) => id(`SPECIES_${s}`));

  it("sees the foes, and beside a partner the partner's Pokémon too, with their forms; nothing in the Frontier", () => {
    expect(dexAfter({ topology: 'double' }, four)).toMatchObject({ seen: seen('SKYLET', 'MOSSLET'), caught: [] });
    const partner = dexAfter({ topology: 'ai-partner', partner: id('TRAINER_PARTNER') }, four);
    expect(partner).toMatchObject({ seen: seen('EMBERKIT', 'DRIPLING', 'SKYLET', 'MOSSLET'), caught: [] });
    expect(partner.forms[id('SPECIES_DRIPLING')]).toEqual([{ form: 1, gender: 'female' }]);
    expect(dexAfter({ topology: 'ai-partner', partner: id('TRAINER_PARTNER'), frontier: FRONTIER }, four)).toMatchObject({ seen: [], caught: [] });
  });

  it('has the cloak a Burmy of the player’s side is sent out in, in the Frontier too; a foe’s is only seen', () => {
    const cloak = { [id('SPECIES_BURMY')]: [{ form: 2, gender: 'female' }] };
    for (const frontier of [undefined, FRONTIER]) expect(dexAfter({ frontier }, [out('player', 'BURMY', 2)])).toMatchObject({ seen: seen('BURMY'), caught: seen('BURMY'), forms: cloak });
    expect(dexAfter({}, [out('enemy', 'BURMY', 2)])).toMatchObject({ seen: seen('BURMY'), caught: [], forms: cloak });
  });
});
