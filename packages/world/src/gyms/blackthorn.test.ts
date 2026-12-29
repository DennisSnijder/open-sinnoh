import type { GameState } from '@opensinnoh/contracts';
import { describe, expect, it } from 'vitest';
import type { FeatureHost } from './feature.ts';
import { BlackthornGym, initMapFeatures } from './index.ts';

/** Blackthorn Gym's gondolas (pokeheartgold gymmick 6) over a lake of lava, with `rocks` in it. */
function gym(at: [number, number], rocks: [number, number][] = []) {
  const state = { mapFeatures: null } as unknown as GameState;
  initMapFeatures(state, null as never, 'blackthorn-gym');
  const slot = state.mapFeatures as Extract<GameState['mapFeatures'], { kind: 'blackthorn-gym' }>;
  const hero = { x: at[0], z: at[1] };
  const ride: [number, number][] = [];
  const sounds: string[] = [];
  const g = new BlackthornGym({
    state,
    zone: () => ({ id: 'hgss:MAP_BLACKTHORN_GYM' }),
    hero: () => hero,
    behaviour: () => 'MAGMA',
    blocked: (x: number, z: number) => rocks.some((r) => r[0] === x && r[1] === z),
    carryPlayer: (x: number, z: number) => ride.push([x, z]),
    placePlayer: (x: number, z: number) => Object.assign(hero, { x, z }),
    sound: { playNative: (n: number) => sounds.push(`play ${n}`), stopNative: (n: number) => sounds.push(`stop ${n}`) },
  } as unknown as FeatureHost);
  const run = () => {
    let ticks = 0;
    for (; g.busy(); ticks++) g.step();
    return ticks;
  };
  return { g, slot, hero, ride, sounds, run, rotation: (i: number) => g.view().features!.models[i]!.rotation[1] };
}

describe('Blackthorn Gym (HeartGold)', () => {
  it('the lava is a wall but for the decks', () => {
    const { g } = gym([13, 81]);
    expect([g.collides(13, 75), g.collides(12, 74), g.collides(14, 79), g.collides(15, 75), g.collides(13, 80), g.collides(13, 73)]).toEqual([false, false, false, true, true, true]);
    // The second hall's stands a quarter turned: its deck runs west.
    expect([g.collides(5, 58), g.collides(10, 57), g.collides(9, 62)]).toEqual([false, false, true]);
  });

  it('a step beside the middle drives it that way, with the player on it', () => {
    const { g, slot, hero, ride, sounds, run } = gym([14, 75]);
    expect(g.stepped()).toBe(true);
    expect(run()).toBe(10);
    expect(slot.gondolas[0]).toEqual({ x: 18, z: 75, turn: 0 });
    expect(hero).toEqual({ x: 19, z: 75 });
    expect([ride[0], ride.at(-1)]).toEqual([[8, 0], [80, 0]]);
    expect(sounds).toEqual(['play 2306', 'stop 2306']);
    // The large one runs four tiles, along its own turn: its left is north.
    const large = gym([9, 57]);
    large.g.stepped();
    large.run();
    expect(large.slot.gondolas[1]).toEqual({ x: 9, z: 54, turn: 1 });
  });

  it('what meets the rock goes back to where it began', () => {
    const { g, slot, hero, ride, sounds, run } = gym([14, 75], [[18, 79]]);
    g.stepped();
    expect(run()).toBe(8);
    expect(slot.gondolas[0]).toEqual({ x: 13, z: 75, turn: 0 });
    expect(hero).toEqual({ x: 14, z: 75 });
    expect(ride.at(-1)).toEqual([0, 0]);
    expect(sounds).toEqual(['play 2306', 'play 2324', 'stop 2306']);
  });

  it('a step onto the middle turns it a quarter clockwise', () => {
    const { g, slot, hero, run, rotation } = gym([13, 75]);
    g.stepped();
    g.step();
    expect(rotation(0)).toBeCloseTo(-90 / 16);
    expect(run()).toBe(15);
    expect(slot.gondolas[0]).toEqual({ x: 13, z: 75, turn: 1 });
    expect(hero).toEqual({ x: 13, z: 75 });
    expect(rotation(0)).toBe(-90);
  });

  it('with rock in its sweep it turns as far as it can and back; with rock beside it, not at all', () => {
    // x − 4, z + 1: met at 0x12 of the 64 parts.
    const swept = gym([13, 75], [[9, 76]]);
    swept.g.stepped();
    const angles: number[] = [];
    while (swept.g.busy()) {
      swept.g.step();
      angles.push(swept.rotation(0));
    }
    expect(Math.min(...angles)).toBeCloseTo((-90 * 0x12) / 64);
    expect(swept.slot.gondolas[0]!.turn).toBe(0);
    expect(swept.sounds).toEqual(['play 2324', 'stop 2306']);
    const beside = gym([13, 75], [[10, 75]]);
    expect(beside.g.stepped()).toBe(true);
    expect(beside.g.busy()).toBe(false);
  });

  it('a step elsewhere on the deck does nothing', () => {
    const { g } = gym([13, 77]);
    expect(g.stepped()).toBe(false);
    expect(g.carries()).toBe(true);
  });
});
