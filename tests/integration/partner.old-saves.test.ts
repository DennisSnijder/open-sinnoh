/**
 * The saves v0.35.0-beta's own code made after a battle lost beside a walking partner (`pnpm test:old-saves`,
 * OPENSINNOH_NDS_ROM): nobody walks along any more when they load here, and nothing else of them changes. Those it made in the
 * middle of a walk keep the partner.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { runInOldTree } from '../old-tree.ts';
import { p, settle, walkGame, WALKS } from '../partner-walks.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const RUN = String.raw`
import { writeFileSync } from 'node:fs';
const [rom, out] = process.argv.slice(2);
process.env.OPENSINNOH_NDS_ROM = rom;
const own = await import('./tests/rom.ts');
await own.prepareRomCache();
const saves = [];
for (const walk of WALKS) for (const kind of ['wild', 'trainer']) {
  const game = walkGame([own.romSlice().pack]);
  meet(game, walk);
  const midway = JSON.stringify(game.save());
  loseBattle(game, walk, kind);
  settle(game);
  saves.push({ name: walk.name + ', ' + kind, midway, lost: JSON.stringify(game.save()) });
}
writeFileSync(out, JSON.stringify(saves));
`;

describe.skipIf(!ROM)("v0.35.0-beta's saves of a walk with a partner (OPENSINNOH_NDS_ROM)", () => {
  it('a walk lost to a blackout is over, one under way goes on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'partner-saves-'));
    try {
      const walks = readFileSync(join(import.meta.dirname, '../partner-walks.ts'), 'utf8');
      await runInOldTree('v0.35.0-beta', [], `${walks}\n${RUN}`, [resolve(ROM!), join(dir, 'saves.json')]);
      const saves = JSON.parse(readFileSync(join(dir, 'saves.json'), 'utf8')) as { name: string; midway: string; lost: string }[];
      expect(saves).toHaveLength(WALKS.length * 2);
      const game = walkGame(romPacks(romSlice().pack));
      const load = (save: string) => {
        const { state } = JSON.parse(save) as SaveEnvelope;
        const { date, hour, minute } = state.gameTime.now;
        game.setClock(date, `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
        game.load(JSON.parse(save));
        return { was: state, now: JSON.parse(JSON.stringify(game.snapshot().state)) as typeof state };
      };
      for (const { name, midway, lost } of saves) {
        const over = load(lost);
        expect(over.was, name).toMatchObject({ hasPartner: true, follower: null });
        const { [p('VAR_PARTNER_TRAINER_ID')]: trainer, ...vars } = over.was.vars;
        expect(trainer, name).toBeGreaterThan(0);
        expect(over.now, name).toEqual({ ...over.was, hasPartner: false, vars });
        const on = load(midway);
        expect(on.now, name).toEqual(on.was);
        expect(on.now.hasPartner, name).toBe(true);
        settle(game);
        expect(game.state.follower, name).not.toBeNull();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 600_000);
});
