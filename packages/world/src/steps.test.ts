/** What a step or a turn in place does on the field (decomp FieldInput_Process, Field_ProcessStep). */
import { describe, expect, it } from 'vitest';
import type { Button } from '@opensinnoh/core';
import type { Facing, GameState, Registries } from '@opensinnoh/contracts';
import { audioTrace, withFieldSounds } from '../../../tests/fixtures/audio.ts';
import { f, mon, newState, registries, setup } from './testing.ts';

const POISON = 1552;

/** One tile and back, `steps` times, from a free tile of the room; what each step's tick did. */
function walk(edit: (s: GameState) => void, steps: number, regs: Registries = withFieldSounds(registries)) {
  const state = newState('ROOM', 13, 17, 'left');
  edit(state);
  const g = setup(state, { regs });
  const sounds = audioTrace(g.audio, regs, () => g.state.tick);
  const wobbles: number[] = [];
  const tick = (held: Button[]) => {
    g.tick(held);
    wobbles.push(g.world.view().wobble ?? 0);
  };
  for (let i = 0; i < steps; i++) {
    const dir = i % 2 ? 'right' : 'left';
    const x = g.state.player.x;
    for (let t = 0; t < 20 && g.state.player.x === x; t++) tick([dir]);
    for (let t = 0; t < 16; t++) tick([]);
  }
  return { ...g, wobbles, heard: sounds.filter((s) => s.op === 'start').map((s) => s.source) };
}

describe('poison on the field (Field_UpdatePoison)', () => {
  const poisoned = (hp: number) => (s: GameState) => void (s.party = [{ ...mon('SPECIES_MOSSLET', 20), status: 'poison', hp }, mon('SPECIES_SKYLET', 5)]);

  it('every fourth step costs a poisoned Pokémon 1 HP, with its sound and the wobble of the field', () => {
    const three = walk(poisoned(20), 3);
    expect(three.state.party[0]!.hp).toBe(20);
    expect(three.state.poisonSteps).toBe(3);
    expect(three.heard).toEqual([]);
    const g = walk(poisoned(20), 8);
    expect(g.state.party.map((m) => m.hp)).toEqual([18, mon('SPECIES_SKYLET', 5).hp]);
    expect(g.state.poisonSteps).toBe(0);
    expect(g.heard).toEqual([POISON, POISON]);
    expect(g.wobbles.filter(Boolean)).toEqual([1, 2, 3, 2, 1, 1, 2, 3, 2, 1]);
    expect(g.scripts.starts).toEqual([]);
  });

  it('its last HP stays, and the script that cures it starts', () => {
    const g = walk(poisoned(2), 4);
    expect(g.state.party[0]!.hp).toBe(1);
    expect(g.scripts.starts.map((s) => s.label)).toEqual([f('Common_PoisonFainted')]);
  });

  it('a healthy party has no effect, and a base without the script no field poison', () => {
    const well = walk((s) => void (s.party = [mon('SPECIES_MOSSLET', 20)]), 4);
    expect([well.heard, well.wobbles.some(Boolean)]).toEqual([[], false]);
    const newGame = new Map([...registries.newGame].map(([id, ng]) => [id, { ...ng, poisonFainted: undefined }]));
    expect(walk(poisoned(20), 8, { ...withFieldSounds(registries), newGame } as Registries).state.party[0]!.hp).toBe(20);
  });
});

describe('a turn in place (PLAYER_MOVE_STATE_END)', () => {
  const inGrass = (facing: Facing) => {
    const s = newState('ROUTE_W', 5, 6, facing);
    s.party = [mon('SPECIES_MOSSLET', 5)];
    return setup(s);
  };
  it('in grass rolls for a wild Pokémon, as a step does; standing still and bumping do not', () => {
    const g = inGrass('left');
    g.tick(['right']);
    g.hold([], 10);
    expect(g.state.player).toMatchObject({ x: 5, z: 6, facing: 'right' });
    expect(g.state.encounterRng).not.toEqual({ seed: 2 });
    const still = inGrass('left');
    still.hold([], 20);
    expect(still.state.encounterRng).toEqual({ seed: 2 });
  });
  it('counts no step', () => {
    const s = newState('ROOM', 13, 17, 'left');
    const g = setup(s);
    g.tick(['up']);
    g.hold([], 10);
    expect(g.state.player).toMatchObject({ x: 13, z: 17, facing: 'up' });
    expect(g.state.poisonSteps).toBe(0);
  });
});

describe('signs (Field_CheckSign)', () => {
  /** The room with a wall sign north of (13,15): the event asks for no direction. */
  const regs = (sourceType: number): Registries => {
    const zone = registries.zones.get(f('ROOM'))!;
    const sign = { label: f('Room_TV'), kind: 'sign' as const, sourceType, x: 13, z: 15, y: 0, facing: 'any' as const };
    return { ...registries, zones: new Map([...registries.zones, [zone.id, { ...zone, events: { ...zone.events, bgs: [sign] } }]]) } as Registries;
  };
  it('a wall sign is read by walking up to it, by turning to it and by pushing it, without A', () => {
    const walked = setup(newState('ROOM', 13, 17, 'up'), { regs: regs(1) });
    walked.hold(['up'], 8);
    walked.hold([], 8);
    expect(walked.state.player.z).toBe(16);
    expect(walked.scripts.starts.map((s) => s.label)).toEqual([f('Room_TV')]);
    const turned = setup(newState('ROOM', 13, 16, 'left'), { regs: regs(1) });
    turned.tick(['up']);
    turned.hold([], 8);
    expect(turned.scripts.starts.map((s) => s.label)).toEqual([f('Room_TV')]);
    const pushed = setup(newState('ROOM', 13, 16, 'up'), { regs: regs(1) });
    pushed.hold([], 8);
    expect(pushed.scripts.starts).toEqual([]);
    pushed.tick(['up']);
    expect(pushed.scripts.starts).toHaveLength(1);
  });
  it('any other background event waits for A, and a sign is read from the south only', () => {
    const other = setup(newState('ROOM', 13, 17, 'up'), { regs: regs(0) });
    other.hold(['up'], 12);
    expect(other.scripts.starts).toEqual([]);
    const side = setup(newState('ROOM', 14, 15, 'left'), { regs: regs(1) });
    side.hold(['left'], 4);
    expect(side.scripts.starts).toEqual([]);
  });
});

describe('the sounds of the ground (PlayerAvatar_PlayWalkSE)', () => {
  const heard = (x: number, z: number, facing: Facing, ticks = 8) => {
    const regs = withFieldSounds(registries);
    const s = newState('TERRAIN', x, z, facing);
    const g = setup(s, { regs });
    const sounds = audioTrace(g.audio, regs, () => g.state.tick);
    g.hold([facing as 'up'], ticks);
    return sounds.map((e) => e.source);
  };
  it('snow, a puddle, shallow water and mud sound as a step leaves them; plain ground is silent', () => {
    expect(heard(13, 7, 'left', 2)).toEqual([1353]);
    expect(heard(12, 2, 'down', 2)).toEqual([1601]);
    expect(heard(13, 2, 'down', 2)).toEqual([1602]);
    expect(heard(12, 9, 'left', 2)).toEqual([1621]);
    expect(heard(11, 9, 'left', 2)).toEqual([]);
  });
  it('getting on the bicycle rings its bell', () => {
    const regs = withFieldSounds(registries);
    const g = setup(newState(), { regs });
    const sounds = audioTrace(g.audio, regs, () => g.state.tick);
    g.world.setPlayerState('cycle');
    g.world.setPlayerState('walk');
    expect(sounds.map((e) => e.source)).toEqual([1560]);
  });
});
