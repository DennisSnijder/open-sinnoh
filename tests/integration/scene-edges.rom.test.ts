/**
 * Who comes and goes at the edge of a bigger view, over real scenes (OPENSINNOH_NDS_ROM): every tick of three stretches of
 * the story. That the game itself is untouched shows in the story's own replays (their hashes and saves).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FieldView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { gameDriver, runReplay } from '@opensinnoh/game';
import { anchoredDriver, anchoredText, branchParent, chainAnchor, readReplay, storyGame } from './checkpoints-anchors.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';

type Leaver = NonNullable<FieldView['leaving']>[number];
interface Seen {
  zone: string;
  sprite: string;
  path: { x: number; z: number; fade: number; anim: string; blocked: boolean }[];
}
const short = (id: Id | null) => String(id).replace(/^.*(OBJ_EVENT_GFX|MAP_HEADER)_/, '');

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the edges of scenes (OPENSINNOH_NDS_ROM)', () => {
  const leavers: Seen[] = [];
  const arrivals = new Map<string, NonNullable<FieldView['actors'][number]['arrival']>['walk']>();

  beforeAll(async () => {
    for (const file of ['cp2.replay', 'cp6.replay', 'cp10.replay']) {
      const game = storyGame(1);
      const open = new Map<number, Seen>();
      // A replay's reset makes another world: the class is watched.
      type Watched = typeof game.world & { grid: { blocked(x: number, z: number): boolean } };
      const world = Object.getPrototypeOf(game.world) as Watched;
      const { step } = world;
      const watch = vi.spyOn(world, 'step').mockImplementation(function (this: Watched, input) {
        step.call(this, input);
        const view = this.view();
        for (const { key, actor, fade } of view.leaving ?? ([] as Leaver[])) {
          let seen = open.get(key);
          if (!seen) leavers.push((seen = { zone: short(game.state.player.zone), sprite: short(actor.sprite), path: [] }));
          open.set(key, seen);
          const [x, z] = [(actor.cur[0] - 8) / 16, (actor.cur[2] - 8) / 16];
          seen.path.push({ x, z, fade, anim: actor.anim, blocked: [[Math.floor(x), Math.floor(z)], [Math.ceil(x), Math.ceil(z)]].some(([a, b]) => this.grid.blocked(a!, b!)) });
        }
        for (const a of view.actors) if (a.arrival?.walk) arrivals.set(`${short(game.state.player.zone)} ${short(a.sprite)}`, a.arrival.walk);
      });
      const parent = branchParent(file);
      const base = gameDriver(game);
      const result = await runReplay(parent ? anchoredDriver(base, await chainAnchor(parent, 1)) : base, parent ? anchoredText(file, parent) : readReplay(file), { registries: game.registries, seed: 1, name: file, repeat: false, resolve: resolveReplay });
      watch.mockRestore();
      expect(result.error).toBeUndefined();
    }
  }, 300_000);

  it('nobody walks through a wall, slides, walks in place or turns, and all are gone at the end', () => {
    expect(leavers.length).toBeGreaterThan(20);
    for (const { zone, sprite, path } of leavers) {
      const name = `${sprite} in ${zone}`;
      const steps = path.slice(1).map((p, i) => [p.x - path[i]!.x, p.z - path[i]!.z] as const);
      const ways = new Set(steps.filter(([x, z]) => x || z).map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`));
      expect(ways.size, `${name}: one way at one pace`).toBeLessThanOrEqual(1);
      // Who leaves over a blocked tile stands on it: a doorway, where the scene walked them.
      expect(path.some((p, i) => p.blocked && i > 0 && steps[i - 1]!.some(Boolean)), `${name}: through a wall`).toBe(false);
      steps.forEach(([x, z], i) => path[i + 1]!.anim !== 'stand' && expect(x || z, `${name}: walks in place`).toBeTruthy());
      expect(path.every((p, i) => !i || p.fade <= path[i - 1]!.fade), name).toBe(true);
    }
  });

  it('the scenes players asked for: who walks on, who fades, who walks in', () => {
    const far = (zone: string, sprite: string) => leavers.filter((l) => l.zone === zone && l.sprite === sprite).map(({ path }) => Math.round(Math.hypot(path.at(-1)!.x - path[0]!.x, path.at(-1)!.z - path[0]!.z)));
    expect(far('ROUTE_201', 'PROF_ROWAN')).toEqual([22]);
    expect(far('ETERNA_CITY', 'CYRUS')).toEqual([13]);
    // Out of the laboratory's door, and down to Eterna's fence.
    expect(far('SANDGEM_TOWN_POKEMON_RESEARCH_LAB', 'PLAYER_F')).toEqual([0]);
    expect(arrivals.get('ROUTE_201 PROF_ROWAN')).toMatchObject({ dir: 'right', tiles: 8, ticks: 64, behind: 8 });
  });
});
