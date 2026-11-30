import { describe, it } from 'vitest';
import type { PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createGame, loadGamePacks } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { JOHTO_ROMS, johtoFullFiles } from '../johto-rom.ts';
import { romFullFiles } from '../rom.ts';

describe.skipIf(!JOHTO_ROMS)('j1 measure', () => {
  it('measures', () => {
    const files = (f: [string, Uint8Array][]) => {
      const json = f.find(([p]) => p === PACK_DATA_PATH)![1];
      const assets = f.filter(([p]) => p !== PACK_DATA_PATH).reduce((n, [, b]) => n + b.length, 0);
      return { json, assets, count: f.length - 1 };
    };
    const plat = files(romFullFiles());
    const hg = files(johtoFullFiles());
    console.log(`platinum: JSON ${(plat.json.length / 1e6).toFixed(1)} MB, ${plat.count} assets ${(plat.assets / 1e6).toFixed(1)} MB`);
    console.log(`hgss add-on: JSON ${(hg.json.length / 1e6).toFixed(1)} MB, ${hg.count} assets ${(hg.assets / 1e6).toFixed(1)} MB`);
    const parse = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as PackData;
    const time = (f: () => unknown) => {
      const best: number[] = [];
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        f();
        best.push(performance.now() - t0);
      }
      return Math.min(...best);
    };
    const p = parse(plat.json);
    const h = parse(hg.json);
    console.log(`parse: platinum ${time(() => parse(plat.json)).toFixed(0)} ms, add-on ${time(() => parse(hg.json)).toFixed(0)} ms`);
    console.log(`loadGamePacks: platinum ${time(() => loadGamePacks([p])).toFixed(0)} ms, with the add-on ${time(() => loadGamePacks([p, h])).toFixed(0)} ms`);
    const game = (packs: PackData[]) => () => createGame({ packs, createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    console.log(`createGame: platinum ${time(game([p])).toFixed(0)} ms, with the add-on ${time(game([p, h])).toFixed(0)} ms`);
  }, 600_000);
});
