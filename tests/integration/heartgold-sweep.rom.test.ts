/**
 * The headless sweep on HeartGold (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md H1): every map header loads from the
 * slice import and steps without a throw (its level scripts run: H2), every warp's arrival tile loads and is standable.
 * The HeartGold-only ops the level scripts reach before their milestones are logged no-ops (counted, listed); a shared
 * op never is.
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner, HEARTGOLD_COMMANDS } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { badArrivals, sweepSummary, sweepZones } from '../../packages/cli/src/sweep.ts';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';

describe.skipIf(!HEARTGOLD_ROM)('HeartGold zone sweep (OPENSINNOH_HGSS_ROM)', () => {
  it('loads all 540 map headers and every warp arrival headless, with no throw', () => {
    const { pack } = hgssSlice();
    const r = sweepZones([pack], { createWorld, createScriptRunner, createApp, createBattle, createPoketch });
    console.log(sweepSummary(r));
    expect(r.zones).toMatchObject({ registry: 540, swept: 540, exempt: 0 });
    expect(r.results.filter((z) => !z.ok).map((z) => `${z.zone}: ${z.error}`)).toEqual([]);
    expect(Object.keys(r.unknownOps).filter((op) => HEARTGOLD_COMMANDS.byName.get(op)?.shared !== undefined || !HEARTGOLD_COMMANDS.byName.has(op))).toEqual([]);
    expect(badArrivals(r.results)).toEqual([]);
    expect(r.unknownMovementTypes).toEqual({});
  }, 120_000);
});
