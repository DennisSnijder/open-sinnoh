/** A save with every list as long as it may be: what a player of many hours has. A limit off by one would refuse their save. */
import { describe, expect, it } from 'vitest';
import type { GameState, MapFeatures } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { fullGame } from '../test/full-game.ts';
import { GAME_STATE_SCHEMA } from './save-schema.ts';
import { validate, type Schema } from './schema.ts';

/** The slot of a gym or the Distortion World holds one at a time. */
const SLOTS: MapFeatures[] = [
  { kind: 'veilstone-gym', initialized: true, bags: [{ x: 1, z: 1 }], stacks: [{ x: 2, z: 1 }] },
  { kind: 'distortion-world', valid: true, hiddenGhostGroups: 0, support: null, cameraAngle: [0, 0, 0], platformFlags: 0, puzzleFlags: 0, movingDir: 'up', platforms: [{ zone: 'fixture:TOWN' as Id, index: 0, x: 1, y: 1, z: 1, path: 0 }] },
];

/** Lists that grow with the game's own data or the player's things, with no limit in the schema. */
const OPEN = [
  'packs', 'boxes', 'objects', 'badges', 'bag{}', 'pokedex.seen', 'pokedex.caught', 'pokedex.forms{}', 'berryPatches', 'apricorns.picked', 'modsOff[].apps',
  'frontier.towerSave.partnerParty.sets', 'frontier.towerSave.partnerParty.pids', 'underground.vendorTalks', 'mapFeatures.bags', 'mapFeatures.stacks', 'mapFeatures.platforms',
];

/** Lists that are always empty: only a Pokémon of the party has a Ball Capsule. */
const NEVER = ['boxes[].slots[].capsule.seals', 'daycare.mons[].mon.capsule.seals'];

/** Every list of the schema with those of `value` in its place, by path without its numbers. */
function lists(s: Schema, value: unknown, path = '', out = new Map<string, unknown[][]>()): Map<string, unknown[][]> {
  const v = value as Record<string, unknown> | null | undefined;
  switch (s.t) {
    case 'opt':
    case 'nullable':
      return lists(s.of, value, path, out);
    case 'arr': {
      const found = out.get(path) ?? [];
      out.set(path, found);
      if (Array.isArray(value)) found.push(value);
      for (const x of Array.isArray(value) && value.length ? value : [undefined]) lists(s.of, x, `${path}[]`, out);
      return out;
    }
    case 'tuple':
      s.of.forEach((e, i) => lists(e, (value as unknown[] | undefined)?.[i], `${path}[]`, out));
      return out;
    case 'obj':
      for (const [k, f] of Object.entries(s.fields)) lists(f, v?.[k], path ? `${path}.${k}` : k, out);
      return out;
    case 'dict':
      for (const x of v && Object.keys(v).length ? Object.values(v) : [undefined]) lists(s.of, x, `${path}{}`, out);
      return out;
    case 'tagged':
      for (const [k, c] of Object.entries(s.cases)) lists(c, v?.[s.tag] === k ? v : undefined, path, out);
      return out;
    default:
      return out;
  }
}

describe('a save with every list full', () => {
  it('is saved and loads as it was', () => {
    const game = fullGame();
    for (const slot of [null, ...SLOTS]) {
      game.state.mapFeatures = slot;
      const saved = JSON.parse(JSON.stringify(game.save())) as { state: GameState };
      game.load(structuredClone(saved));
      expect(game.save()).toEqual(saved);
    }
  });

  // No save the player makes holds a Frontier challenge under way (`FrontierRun`): its lists are as long as a script's own.
  const saved = (path: string) => !path.startsWith('frontier.run.');

  it('has each list of the schema at its limit: one more is refused', () => {
    const { state } = fullGame();
    /** By list, whether one more of what it holds is refused. */
    const limited = new Map<string, boolean>();
    const empty = new Set<string>();
    for (const slot of SLOTS) {
      const full = JSON.parse(JSON.stringify({ ...state, mapFeatures: slot })) as GameState;
      expect(() => validate(GAME_STATE_SCHEMA, full)).not.toThrow();
      for (const [path, found] of lists(GAME_STATE_SCHEMA, full)) {
        if (!saved(path)) continue;
        const one = found.find((l) => l.length);
        if (!one) {
          empty.add(path);
          continue;
        }
        one.push(structuredClone(one.at(-1)));
        let refused = false;
        try {
          validate(GAME_STATE_SCHEMA, full);
        } catch {
          refused = true;
        }
        one.pop();
        limited.set(path, refused);
      }
    }
    // A new list joins here: fill it in `fullGame`, or say in `OPEN` that it has no limit.
    expect([...empty].filter((p) => !limited.has(p))).toEqual(NEVER);
    expect([...limited].filter(([, refused]) => !refused).map(([p]) => p).sort()).toEqual([...OPEN].sort());
  // Under a second alone; it checks a full save hundreds of times, so a busy machine needs more than the usual 5 s.
  }, 20_000);
});
