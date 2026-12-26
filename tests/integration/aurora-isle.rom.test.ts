/**
 * Aurora Isle (packs/aurora-isle), headless (OPENSINNOH_NDS_ROM): its records check clean against the imported base and
 * its text fits the DS message box; the player can reach everyone and everything, can never get stuck on the cave's ice,
 * and Halvard's boat is always there; turned on in the middle of a game, the whole quest plays on foot from the story's
 * save after Canalave's Gym (packs/aurora-isle/replays/quest.replay), after which the save opens without the mod and
 * with it again; Froslass caught, and a day on the lit island (caught.replay); a lost battle with her.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type Id, type PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { checkReferences, createGame, gameDriver, loadGamePacks, PackMismatchError, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { runReplay } from '../replay.ts';
import { romSlice } from '../rom.ts';
import { anchoredDriver, chainAnchor } from './checkpoints-anchors.ts';

const MOD = 'aurora-isle';
const own = (name: string) => `${MOD}:${name}` as Id;
const CANALAVE = 'platinum:MAP_HEADER_CANALAVE_CITY';
const ICE = 0x20;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Aurora Isle (OPENSINNOH_NDS_ROM)', () => {
  let base: PackData;
  const modDir = join(import.meta.dirname, `../../packs/${MOD}`);
  const mod = readPackFolder((p) => (existsSync(join(modDir, p)) ? readFileSync(join(modDir, p), 'utf8') : undefined), `packs/${MOD}`);
  const replay = (name: string) => readFileSync(join(modDir, `replays/${name}.replay`), 'utf8');
  beforeAll(() => {
    ({ pack: base } = romSlice());
  }, 60_000);

  const newGame = (packs: PackData[]) => createGame({ packs, createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
  const play = async (text: string, from?: string) => {
    const g = newGame([base, mod]);
    const driver = gameDriver(g);
    const result = await runReplay(from ? anchoredDriver(driver, from) : driver, text, { registries: g.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    expect(result.roundTrip).toBe('identical');
    return g;
  };
  const saved = (g: Game) => {
    for (let i = 0; i < 300 && !g.canSave(); i++) g.advance(1);
    return structuredClone(g.save());
  };
  const count = (g: Game, item: string) => Object.values(g.state.bag).flat().find((slot) => slot.item === item)?.count ?? 0;

  it('checks clean against the base, and overrides nothing', () => {
    const game = loadGamePacks([base, mod]);
    expect(game.loaded.overrides).toEqual([]);
    expect(checkReferences(game).filter((d) => `${d.location} ${d.message}`.includes(`${MOD}:`))).toEqual([]);
  });

  it('every line of its text fits the message box in the ROM font, a 7-letter name included', () => {
    const { registries } = loadGamePacks([base, mod]);
    const font = registries.fonts.get('platinum:FONT_MESSAGE' as Id)!;
    const measure = measureWith({ cellWidth: font.cellWidth, glyph: new Map([...font.chars].map((c, i) => [c, { index: i, width: font.widths[i]! }])) });
    const texts = (mod.registries.texts ?? []) as { id: Id; text: string }[];
    expect(texts.length).toBeGreaterThan(60);
    expect(texts.flatMap((t) => overflow(layoutMessage(t.text, ['WWWWWWW'], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);
  });

  it('everyone and everything can be reached from every way in, every way out too, and the ice lets no one stay on it', () => {
    const { registries } = loadGamePacks([base, mod]);
    const arrivals: Record<string, [number, number][]> = {
      ISLE: [[64, 87], [66, 64], [75, 69]],
      SUMMIT_NIGHT: [[63, 51]],
      ISLE_LIT: [[64, 87], [62, 60], [59, 81], [66, 64], [75, 69]],
      HOUSE: [[5, 8]],
      HOUSE_LIT: [[5, 8]],
      CAVE: [[15, 29], [16, 29]],
      CAVE_LIT: [[15, 29], [16, 29]],
    };
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    for (const [name, starts] of Object.entries(arrivals)) {
      const { events, matrix: id } = registries.zones.get(own(name))!;
      const matrix = registries.matrices.get(id)!;
      const tile = (x: number, z: number) => {
        const chunk = matrix.chunks[Math.floor(x / 32) + Math.floor(z / 32) * matrix.width];
        return x < 0 || z < 0 || !chunk ? 0x8000 : registries.chunks.get(chunk)!.tiles[(x % 32) + (z % 32) * 32]!;
      };
      // The quest itself takes the ice off the stairs, and Froslass is only there for the battle.
      const people = new Set(events.objects.filter((o) => o.label !== own('IceWall') && o.label !== own('Froslass')).map((o) => `${o.x},${o.z}`));
      const free = (x: number, z: number) => (tile(x, z) & 0x8000) === 0 && !people.has(`${x},${z}`);
      /** Where a step ends: on the ice, only at something solid or past its edge. */
      const step = ([x, z]: [number, number], [dx, dz]: readonly [number, number]): [number, number] => {
        while (free(x + dx, z + dz)) {
          [x, z] = [x + dx, z + dz];
          if ((tile(x, z) & 0xff) !== ICE) break;
        }
        return [x, z];
      };
      const from = (at: [number, number]) => {
        const seen = new Set([`${at}`]);
        const queue = [at];
        for (const p of queue) {
          if (events.warps.some((w) => w.x === p[0] && w.z === p[1])) continue;
          for (const d of steps) {
            const next = step(p, d);
            if (!seen.has(`${next}`)) queue.push(next);
            seen.add(`${next}`);
          }
        }
        return seen;
      };
      for (const start of starts) {
        const seen = from(start);
        const beside = (x: number, z: number) => steps.some(([dx, dz]) => seen.has(`${x + dx},${z + dz}`));
        for (const o of events.objects.filter((o) => o.label)) expect(beside(o.x, o.z), `${name}: object ${o.localId} at (${o.x}, ${o.z}) from (${start})`).toBe(true);
        for (const b of events.bgs) expect(seen.has(`${b.x},${b.z}`) || beside(b.x, b.z), `${name}: ${b.label} at (${b.x}, ${b.z}) from (${start})`).toBe(true);
        for (const w of events.warps) expect(beside(w.x, w.z), `${name}: the way out at (${w.x}, ${w.z}) from (${start})`).toBe(true);
        // From anywhere the player comes to a stop there is a way back to where they came in.
        for (const at of seen) {
          const [x, z] = at.split(',').map(Number) as [number, number];
          if ((tile(x, z) & 0xff) === ICE) expect(from([x, z]).has(`${start}`), `${name}: a way back from (${at})`).toBe(true);
        }
      }
    }
  });

  it('turned on in the middle of the story, the whole quest plays; home again, the save opens without the mod and with it', async () => {
    const anchor = await chainAnchor('cp11.replay', 1);
    expect(JSON.parse(anchor).state.player).toMatchObject({ zone: CANALAVE, x: 37, z: 719 });
    // The replay's own party is the save's here; its warp enters the city again: a map that was saved keeps
    // the people it was saved with.
    const g = await play(replay('quest').replace(/^party .*\n/gm, ''), anchor);
    expect(g.state.player).toMatchObject({ zone: CANALAVE, x: 44, z: 750 });
    expect(count(g, 'platinum:ITEM_DAWN_STONE')).toBe(1);

    // Days later the journal opens by itself, with the island and its people in it.
    const later = createGame({ packs: [base, mod], createWorld, createScriptRunner, createBattle, createApp, seed: 1 });
    later.setClock('2030-01-10', '12:00');
    later.load(saved(g));
    later.advance(30);
    expect(JSON.stringify(later.snapshot().app)).toMatch(/Aurora Isle.*BRAND/);

    const without = newGame([base]);
    expect(without.load(saved(g))).toMatchObject({ removed: [`${MOD}@${mod.manifest.version}`] });
    expect(count(without, 'platinum:ITEM_DAWN_STONE')).toBe(1);
    const again = newGame([base, mod]);
    expect(again.load(saved(without))).toMatchObject({ added: [`${MOD}@${mod.manifest.version}`], restored: [MOD], dropped: 0 });
    // The save kept what was done there: the lamp still burns.
    expect(again.state.vars[own('VAR_QUEST')]).toBe(4);
    expect(again.state.flags[own('FLAG_TOWER_DARK')]).toBe(g.state.flags[own('FLAG_TOWER_DARK')]);

    // A save of 1.0.0, which kept the night and the day of the week in vars: it goes on, and nothing is left out.
    const old = saved(g);
    old.state.packs.find((p) => p.id === MOD)!.version = '1.0.0';
    Object.assign(old.state.vars, { [own('VAR_NIGHT')]: 1, [own('VAR_TIDE')]: 3, [own('VAR_SPAR')]: 3 });
    expect(newGame([base, mod]).load(old)).toMatchObject({ updated: [`${MOD}@1.0.0→${mod.manifest.version}`], dropped: 0 });
  }, 600_000);

  it('Froslass caught, the fire by day, one battle a day with Solveig', async () => {
    const g = await play(replay('caught'));
    const froslass = g.state.party[1]!;
    expect(froslass).toMatchObject({ species: 'platinum:SPECIES_FROSLASS', level: 38 });
    // A Pokémon that was met on the island keeps the save with the mod.
    expect(() => newGame([base]).load(saved(g))).toThrow(PackMismatchError);
  }, 120_000);

  it('the lit island opens with the sky of the hour, and the tideline and Solveig are for once a day', () => {
    const g = newGame([base, mod]);
    const sky = (time: string) => {
      g.setClock('2030-01-10', time);
      g.world.warp(own('ISLE_LIT'), 63, 50, 'up');
      g.advance(120);
      return g.world.view().matrix;
    };
    expect(['19:59', '20:00', '03:59', '04:00'].map(sky)).toEqual(['MATRIX_LIT', 'MATRIX_NIGHT', 'MATRIX_NIGHT', 'MATRIX_LIT'].map(own));
    Object.assign(g.state.flags, { [own('FLAG_TODAY_TIDE')]: true, [own('FLAG_TODAY_SPAR')]: true, [own('FLAG_READ_LOG')]: true });
    g.setClock('2030-01-11', '00:00');
    g.advance(2);
    expect(['FLAG_TODAY_TIDE', 'FLAG_TODAY_SPAR', 'FLAG_READ_LOG'].map((name) => g.state.flags[own(name)] ?? false)).toEqual([false, false, true]);
  });

  it('a lost battle at the summit changes nothing, and Halvard still sails', async () => {
    const g = await play(`
set var ${MOD}:VAR_ARRIVED 1
set var ${MOD}:VAR_QUEST 2
set var ${MOD}:VAR_LAMPS 3
set flag ${MOD}:FLAG_ICE_GONE true
party 0 platinum:SPECIES_BIDOOF 5 platinum:MOVE_TACKLE
warp ${MOD}:ISLE 61 52 up
+0 wild flee
until idle
+0 press up
until message 3000
+0 release up
advance text
until battle 3000
battle auto 20000
advance text
until idle 6000
+0 assert var ${MOD}:VAR_QUEST 2
+0 assert flag ${MOD}:FLAG_TOWER_DARK true
`);
    expect(g.state.player.zone.startsWith('platinum:')).toBe(true);
  }, 120_000);
});
