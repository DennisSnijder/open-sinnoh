/**
 * Every answer of every menu, for the Johto ROM tests: the player stands before each person and sign a player can get to, and
 * each script runs until no menu it opens has an entry left to try. Apps are closed with B.
 */
import type { Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { spawnPoint } from '../packages/cli/src/sweep.ts';
import { playAnswers, savedGame } from './johto-game.ts';
import type { johtoWalk } from './johto-walk.ts';

type Walk = ReturnType<typeof johtoWalk>;
const SIDES = [[0, 1, 'up'], [-1, 0, 'right'], [1, 0, 'left'], [0, -1, 'down']] as const;
/** No script asks more often than this. */
const RUNS = 60;

/** The menus one script opens, by what they ask: which entries were tried, and which menu came after each. */
class Menus {
  private readonly menus = new Map<string, { after: (Set<string> | undefined)[] }>();
  private last: { key: string; entry: number } | null = null;
  start() {
    this.last = null;
  }
  /** The entry to take: one not tried, else one with an untried entry further on, else none. */
  answer(key: string, entries: number): number | undefined {
    if (!this.menus.has(key)) this.menus.set(key, { after: Array.from({ length: entries }, () => undefined) });
    if (this.last) this.menus.get(this.last.key)!.after[this.last.entry]!.add(key);
    const { after } = this.menus.get(key)!;
    const fresh = after.findIndex((a) => !a);
    const entry = fresh >= 0 ? fresh : after.findIndex((a) => [...a!].some((next) => this.open(next, new Set([key]))));
    if (entry < 0) {
      this.last = null;
      return undefined;
    }
    after[entry] ??= new Set();
    this.last = { key, entry };
    return entry;
  }
  private open(key: string, seen: Set<string>): boolean {
    if (seen.has(key)) return false;
    seen.add(key);
    return this.menus.get(key)!.after.some((a) => !a || [...a].some((next) => this.open(next, seen)));
  }
  left() {
    return [...this.menus.keys()].filter((key) => this.menus.get(key)!.after.some((a) => !a)).length;
  }
  tried() {
    return [...this.menus.values()].reduce((n, m) => n + m.after.filter(Boolean).length, 0);
  }
}

export interface Answers {
  talked: number;
  answers: number;
  /** What threw, stuck, or left the player where no way leads on. */
  wrong: string[];
}

/** `reached`: the tiles a player can get to (`walk.flood`). The lifts' cabins need the floor one came from: they are left out. */
export function answerSweep(game: Game, walk: Walk, reached: Set<string>, zones: (zone: Zone) => boolean, skip: readonly string[] = []): Answers {
  const save = savedGame(game);
  const out: Answers = { talked: 0, answers: 0, wrong: [] };
  const main = game.registries.zones.get('hgss:MAP_GOLDENROD' as Id)!.matrix;
  const open = walk.zonesOf(reached);
  const tiles = new Set([...reached].map((t) => t.split('|').slice(0, 3).join('|')));
  const spaceOf = (z: Zone) => (z.matrix === main ? 'main' : z.id);
  /** Whether a walk from the player's tile gets to a tile with a warp, or into another zone. */
  const leaves = () => {
    const { zone, x, z, y } = game.state.player;
    const from = spaceOf(game.registries.zones.get(zone)!);
    const seen = new Set([`${from}|${x}|${z}|${Math.round(y)}`]);
    for (const tile of seen) {
      const [name, tx, tz] = tile.split('|') as [string, string, string];
      if (walk.space(name).warps.has(`${tx},${tz}`) || walk.space(name).zoneAt(+tx, +tz) !== zone) return true;
      for (const n of walk.next(tile, 'waterfalls')) seen.add(n);
    }
    return false;
  };
  for (const zone of game.registries.zones.values()) {
    if (!open.has(zone.id) || zone.id.endsWith('_ELEVATOR') || !zones(zone)) continue;
    const space = spaceOf(zone);
    /** Where a player stands to talk over up to one counter tile. */
    const before = (x: number, z: number) =>
      [1, 2].flatMap((d) => SIDES.map(([dx, dz, facing]) => ({ x: x + dx * d, z: z + dz * d, facing }))).find((s) => tiles.has(`${space}|${s.x}|${s.z}`));
    // In by the zone's own way first: its scene on arrival walks the player from there.
    const spawn = spawnPoint(zone, game.registries.matrices.get(zone.matrix)!, game.registries);
    const first = structuredClone(save);
    first.state.player = { zone: zone.id, x: spawn.x, z: spawn.z, y: 0, facing: 'down' };
    delete first.state.partyFollower;
    let arrived: typeof save;
    try {
      game.load(first, 'arrival');
      arrived = savedGame(game);
    } catch (e) {
      out.wrong.push(`${zone.id} on arrival: ${(e as Error).message}`);
      continue;
    }
    const stand = (s: { x: number; z: number; facing: 'up' | 'down' | 'left' | 'right' }) => {
      const there = structuredClone(arrived);
      there.state.player = { zone: zone.id, x: s.x, z: s.z, y: 0, facing: s.facing };
      // A scene on arrival may have sent the player out again.
      game.load(there, arrived.state.player.zone === zone.id ? undefined : 'arrival');
      return savedGame(game);
    };
    const things = [
      ...zone.events.objects.filter((o) => o.label && !o.trainer).map((o) => ({ label: o.label!, x: o.x, z: o.z, lastTalked: o.localId, source: 'object' as const })),
      ...zone.events.bgs.filter((b) => b.kind !== 'hidden-item').map((b) => ({ label: b.label, x: b.x, z: b.z, lastTalked: undefined, source: 'bg' as const })),
    ].filter((s) => !skip.includes(s.label));
    for (const { x, z, ...start } of things) {
      const place = before(x, z);
      if (!place) continue;
      const name = `${zone.id} ${start.label}`;
      const menus = new Menus();
      try {
        const ready = stand(place);
        if (start.source === 'object' && !game.state.objects.some((o) => o.zone === zone.id && o.localId === start.lastTalked)) continue;
        out.talked++;
        let runs = 0;
        do {
          if (runs) game.load(ready);
          game.scripts.start({ label: start.label, source: start.source, zone: zone.id, ...(start.lastTalked === undefined ? {} : { lastTalked: start.lastTalked }) });
          menus.start();
          if (!playAnswers(game, (menu, entries) => menus.answer(menu, entries), 12_000).ended) {
            out.wrong.push(`${name}: does not end (${game.scripts.view().message?.text ?? game.app()?.app ?? 'no message'})`);
            break;
          }
          const { player } = game.state;
          if ((player.x !== place.x || player.z !== place.z || player.zone !== zone.id) && !leaves()) out.wrong.push(`${name}: no way on from ${player.zone} ${player.x},${player.z}`);
        } while (menus.left() && ++runs < RUNS);
        if (menus.left()) out.wrong.push(`${name}: ${menus.left()} menus with entries left`);
      } catch (e) {
        out.wrong.push(`${name}: ${(e as Error).message} (${game.scripts.view().message?.text ?? 'no message'})`);
      }
      out.answers += menus.tried();
    }
  }
  return out;
}
