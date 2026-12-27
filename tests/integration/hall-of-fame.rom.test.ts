/**
 * Hall of Fame on the real ROM (OPENSINNOH_NDS_ROM; docs/research/hall-of-fame-credits.md): `sys-hall-of-fame` (a
 * constructed start before Cynthia: her battle, the Hall of Fame, clear_game's record screen, save, credits and
 * reset, CONTINUE upstairs in Twinleaf) and `sys-hof-pc` (the PC's viewer after it), headless on the run's seeds (tests/soak.ts)
 * with a save round trip. Their screenshot lines are checked here by the views they show.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import type { AppView, OutputEffect } from '@opensinnoh/contracts';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver, type Game, type ReplayResolver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { ROM, romPacks, romSlice } from '../rom.ts';
import { SEEDS } from '../soak.ts';

const dir = join(import.meta.dirname, '../rom-replays');
const resolve: ReplayResolver = (file, base) => {
  const name = join(base ? dirname(base) : '', file);
  return { name, text: readFileSync(join(dir, name), 'utf8') };
};
const read = (name: string) => readFileSync(join(dir, name), 'utf8');

/** What each screenshot line's beat shows (headless has no pixels). */
const HOF_BEATS: Record<string, (v: AppView | null) => void> = {
  'hall-of-fame-member': (v) => expect(v).toMatchObject({ app: 'hall-of-fame', mode: 'record' }),
  'hall-of-fame-group': (v) => {
    expect(v).toMatchObject({ app: 'hall-of-fame', mode: 'record', waiting: true, member: null });
    if (v?.app === 'hall-of-fame' && v.mode === 'record') expect(v.group?.party).toHaveLength(6);
  },
  'credits-scroll': (v) => {
    expect(v).toMatchObject({ app: 'credits', scene: 'morning', card: null });
    if (v?.app === 'credits') expect(v.lines.length).toBeGreaterThan(0);
  },
  'credits-final': (v) => expect(v).toMatchObject({ app: 'credits', scene: 'final', final: expect.any(String) }),
  'credits-card': (v) => expect(v).toMatchObject({ app: 'credits', scene: 'card', card: { title: 'OpenSinnoh' } }),
  'hof-pc': (v) => expect(v).toMatchObject({ app: 'hall-of-fame', mode: 'pc', selected: 0, panel: 'info' }),
  'hof-pc-moves': (v) => expect(v).toMatchObject({ app: 'hall-of-fame', mode: 'pc', panel: 'moves' }),
};

/**
 * Logged stand-ins the path may hit: the slice's lift is timed only.
 */
const STAND_INS = ['platform-lift-prop'];

describe.skipIf(!ROM)('Hall of Fame and credits (OPENSINNOH_NDS_ROM)', () => {
  let pack: PackData;
  beforeAll(() => {
    ({ pack } = romSlice());
  });
  const newGame = (seed: number) => createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });

  for (const file of ['sys-hall-of-fame.replay', 'sys-hof-pc.replay']) {
    for (const seed of SEEDS) {
      it(`${file} passes from seed ${seed} and round-trips its save`, async () => {
        const game: Game = newGame(seed);
        const seen = new Set<string>();
        // The synth's effect: the ending's reverb (SOUND_CHANNEL_CONFIG_ENDING), on from the credits' song to the reset.
        let effect: OutputEffect | null = null;
        let reverbs = 0;
        game.audioOutput = {
          send(c) {
            if (c.op === 'effect') effect = c.effect;
            else if (c.op === 'stop-all') effect = null;
            if (c.op === 'effect' && c.effect) reverbs++;
          },
        };
        const result = await runReplay(gameDriver(game), read(file), {
          registries: game.registries,
          seed,
          name: file,
          resolve,
          beforeLine: (line) => {
            if (line.action.type !== 'screenshot') return;
            const check = HOF_BEATS[line.action.name];
            if (!check) throw new Error(`no check for screenshot ${line.action.name}`);
            check(game.app());
            expect(effect).toEqual(line.action.name.startsWith('credits') ? { kind: 'reverb', volume: 15 } : null);
            seen.add(line.action.name);
          },
        });
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expect(seen.size).toBeGreaterThan(0);
        expect(reverbs).toBeGreaterThan(0);
        expect(effect).toBeNull();
        // No stub on the path but the listed stand-ins.
        expect(game.log.report().map((r) => r.key).filter((k) => !STAND_INS.includes(k))).toEqual([]);
      }, 900_000);
    }
  }
});
