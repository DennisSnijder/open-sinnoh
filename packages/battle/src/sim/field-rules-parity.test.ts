/**
 * Rules of the field the dex mod changes where the DS and the sim differ: the entry hazards' and abilities' order
 * (sim/switch-in.ts), Disable, Encore and Shed Skin (sim/lasting.ts), and the moves that ask for the terrain (sim/terrain.ts).
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { registries } from '../controller/parity-fixture.ts';
import { simData } from './dex.ts';
import { set, start } from './parity-fixture.ts';

type Sim = ReturnType<typeof start>;
/** The log's lines, without its private copies. */
const lines = (sim: Sim, from = 0) => sim.log.slice(from).filter((l, i, all) => !l.startsWith('|split|') && !all[i - 1]?.startsWith('|split|')).map((l) => l.split('|').slice(1));

describe('coming in', () => {
  it('meets Toxic Spikes, Spikes, then Stealth Rock, with no draw for the order', () => {
    const sim = start([set(['splash']), set(['splash'])]);
    for (const id of ['stealthrock', 'spikes', 'toxicspikes']) sim.p1.addSideCondition(id, sim.p2.active[0]!);
    const from = sim.log.length;
    let draws = 0;
    const { random } = sim;
    sim.random = (...a) => (draws++, random.apply(sim, a as []));
    sim.makeChoices('switch 2', 'move 1');
    const met = lines(sim, from).filter(([cmd, who]) => who?.startsWith('p1a') && (cmd === '-status' || cmd === '-damage')).map(([cmd, , hp, by]) => (cmd === '-status' ? hp : by ?? 'hit'));
    expect(met.slice(0, 3)).toEqual(['psn', '[from] Spikes', '[from] Stealth Rock']);
    expect(draws).toBe(0);
  });

  it('shows abilities kind by kind, the fastest first within a kind', () => {
    const shown = (own: [string, number], foe: [string, number]) => {
      const lead = ([ability, speed]: [string, number]) => ({ ...set(['splash'], ability), evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: speed } });
      return lines(start([lead(own)], [lead(foe)])).filter(([cmd]) => cmd === '-ability' || cmd === '-weather').map(([cmd, a, b]) => (cmd === '-weather' ? a : `${a!.slice(0, 2)} ${b}`));
    };
    // A faster Intimidate or Pressure waits for the weather, whichever side it is on.
    for (const [fast, slow] of [[252, 0], [0, 252]] as const) {
      expect(shown(['Intimidate', fast], ['Sand Stream', slow])).toEqual(['Sandstorm', 'p1 Intimidate']);
      expect(shown(['Pressure', fast], ['Intimidate', slow])).toEqual(['p2 Intimidate', 'p1 Pressure']);
    }
    expect(shown(['Intimidate', 0], ['Intimidate', 252])).toEqual(['p2 Intimidate', 'p1 Intimidate']);
    // Trace copies first, and what it copied shows with its own kind.
    expect(shown(['Trace', 0], ['Intimidate', 252])).toEqual(['p1 Intimidate', 'p2 Intimidate', 'p1 Intimidate']);
  });

  it('in a double every Pokémon meets its hazards before an ability shows', () => {
    const sim = start([set(['splash']), set(['splash']), set(['splash'], 'Pressure'), set(['splash'], 'Drizzle')], [set(['splash']), set(['splash'])], 'doubles');
    sim.p1.addSideCondition('spikes', sim.p2.active[0]!);
    for (const p of sim.p1.active) {
      p!.setStatus('psn');
      p!.hp = 1;
    }
    sim.makeChoices('move 1, move 1', 'move 1, move 1');
    const from = sim.log.length;
    sim.choose('p1', 'switch 3, switch 4');
    expect(lines(sim, from).map(([cmd]) => cmd).filter((c) => c === '-damage' || c === '-ability' || c === '-weather').slice(0, 4)).toEqual(['-damage', '-damage', '-weather', '-ability']);
  });
});

describe('lasting effects', () => {
  // The drawn turns count from this turn's end: moving first or second makes no difference.
  it.each([['disable', 4], ['encore', 4]] as const)('%s ends after the turns drawn', (move, least) => {
    for (const faster of [true, false]) {
      const sim = start([set([move, 'splash'])], [set(['tackle', 'splash'])]);
      sim.p1.active[0]!.hp = sim.p1.active[0]!.maxhp = 9999;
      sim.p1.active[0]!.storedStats.spe = 75;
      sim.p2.active[0]!.storedStats.spe = 200;
      sim.randomChance = () => true;
      sim.makeChoices('move 2', 'move 1');
      sim.p2.active[0]!.storedStats.spe = faster ? 200 : 20;
      const random = sim.random;
      sim.random = ((a?: number, b?: number) => (b === undefined ? random.call(sim, a) : a)) as typeof random;
      sim.makeChoices('move 1', 'move 1');
      let ends = 1;
      while (sim.p2.active[0]!.volatiles[move]) {
        sim.makeChoices('move 2', move === 'disable' ? 'move 2' : 'move 1');
        ends++;
      }
      expect(ends, `the target ${faster ? 'has' : 'has not'} moved`).toBe(least);
    }
  });

  it('Shed Skin cures three times in ten', () => {
    const sim = start([set(['splash'], 'Shed Skin')]);
    sim.p1.active[0]!.setStatus('par');
    const asked: number[][] = [];
    sim.randomChance = (n, d) => (asked.push([n, d]), false);
    sim.makeChoices('move 1', 'move 1');
    expect(asked).toContainEqual([3, 10]);
    expect(asked).not.toContainEqual([33, 100]);
  });
});

describe('the terrain underfoot', () => {
  const data = simData(registries, { stub() {} });
  const on = (terrain: string | null, move: string) => {
    const sim = data.createBattle('wild', 'singles', { seed: 'sodium,00000000000000000000000000000000', strictChoices: true }, { terrain: terrain ? (`fixture:TERRAIN_${terrain}` as Id) : null });
    sim.setPlayer('p1', { team: [{ ...set([move]), species: 'Mosslet' }] });
    sim.setPlayer('p2', { team: [set(['splash'])] });
    for (const p of sim.getAllPokemon()) p.hp = p.maxhp = p.baseMaxhp = 999;
    sim.p1.active[0]!.storedStats.spe = 999;
    sim.randomChance = () => true;
    sim.random = ((_: number, to?: number) => (to === undefined ? 0 : _)) as typeof sim.random;
    sim.makeChoices('move 1', 'move 1');
    return sim;
  };

  it.each([
    ['PLAIN', 'Earthquake', 'Ground'], ['SAND', 'Earthquake', 'Ground'], ['GRASS', 'Seed Bomb', 'Grass'], ['PUDDLE', 'Seed Bomb', 'Grass'], ['MOUNTAIN', 'Rock Slide', 'Rock'],
    ['CAVE', 'Rock Slide', 'Rock'], ['SNOW', 'Blizzard', 'Ice'], ['WATER', 'Hydro Pump', 'Water'], ['ICE', 'Ice Beam', 'Ice'], ['BUILDING', 'Tri Attack', 'Normal'],
    ['GREAT_MARSH', 'Mud Bomb', 'Ground'], ['BRIDGE', 'Air Slash', 'Flying'], ['CYNTHIA', 'Tri Attack', 'Normal'], [null, 'Tri Attack', 'Normal'],
  ])('%s: Nature Power becomes %s, Camouflage gives %s', (terrain, move, type) => {
    expect(lines(on(terrain, 'naturepower')).filter(([cmd, who]) => cmd === 'move' && who?.startsWith('p1a')).map((l) => l[2])).toEqual(['Nature Power', move]);
    const me = on(terrain, 'camouflage').p1.active[0]!;
    expect(me.getTypes()).toEqual([type]);
  });

  it.each([
    ['PLAIN', { accuracy: -1 }], ['GRASS', 'slp'], ['CAVE', 'flinch'], ['SNOW', 'frz'], ['ICE', 'frz'], ['WATER', { atk: -1 }], ['BUILDING', 'par'], ['GREAT_MARSH', { spe: -1 }], ['BRIDGE', { evasion: -1 }],
  ])('%s: the side effect of Secret Power', (terrain, effect) => {
    const sim = on(terrain, 'secretpower');
    const foe = sim.p2.active[0]!;
    if (effect === 'flinch') expect(sim.log.some((l) => l.startsWith('|cant|p2a') && l.endsWith('|flinch'))).toBe(true);
    else if (typeof effect === 'string') expect(sim.log.some((l) => l.startsWith('|-status|p2a') && l.includes(`|${effect}`))).toBe(true);
    else expect(foe.boosts).toMatchObject(effect);
  });
});
