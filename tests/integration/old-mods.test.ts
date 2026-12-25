/**
 * Mods as they were when the mod API was 1.0.0 (tests/fixtures/old-mods, whose records and scripts never change): docs/modding.md promises they
 * go on working for as long as `ENGINE_VERSION` is 1.x. (Their replays follow the game's own scenes and may be updated.) A change that breaks one needs an alias or a new major version.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPack } from '../../packages/cli/src/check.ts';
import { loadEngine } from '../../packages/cli/src/engine.ts';
import { testPack } from '../../packages/cli/src/test-command.ts';
import { PACKS_DIR } from '../../packages/game/test/packs.ts';

const OLD = join(import.meta.dirname, '../fixtures/old-mods');

describe('mods made for the mod API 1.0.0', () => {
  it('one that adds people, texts and a map event, and swaps the starters, checks clean and plays as it did', async () => {
    const dir = join(OLD, 'demo-mod');
    const dependencies = { fixture: join(PACKS_DIR, 'fixture') };
    expect(checkPack(dir, dependencies)).toMatchObject({ ok: true, diagnostics: [] });
    const r = await testPack({ packDir: dir, dependencies, engine: loadEngine, output: join(import.meta.dirname, '../../test-artifacts/old-mods') });
    expect(r.results.filter((x) => !x.ok)).toEqual([]);
    expect(r.results).toHaveLength(5);
  });
});
