/**
 * The place that is kept while the game is played is read a little each tick (packages/game/src/save-moment.ts). On the
 * packs' own replays, with battles, menus and scripts between: what is written at the end is the game as it was at the
 * moment the reading began.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalSave, CountingStubLog, createGame, gameDriver, runReplay, type Game, type SaveMoment } from '@opensinnoh/game';
import { loadEngine } from '../../packages/cli/src/engine.ts';
import { PACKS_DIR, readPack } from '../../packages/game/test/packs.ts';

const REPLAYS = [
  ...['adventure', 'guardian-caught', 'village-night'].map((name) => ({ packs: ['demo'], name })),
  ...readdirSync(join(PACKS_DIR, 'fixture/replays')).map((file) => ({ packs: ['fixture'], name: file.replace('.replay', '') })),
];

describe('a place kept during play', () => {
  it.for(REPLAYS)('is one moment of the game: $packs $name', async ({ packs, name }) => {
    /** The save as it was when `now` was asked for, which a moment does as it begins. */
    let then = '';
    const game: Game = createGame({
      packs: packs.map(readPack),
      ...(await loadEngine()),
      seed: 1,
      log: new CountingStubLog(() => {}),
      now: () => {
        then = JSON.stringify(canonicalSave({ format: 'lantern-nds-save', version: 1, savedAt: 'now', state: structuredClone(game.state) }));
        return 'now';
      },
    });
    let moment: SaveMoment | null = null;
    let expected = '';
    let asked = 0;
    let compared = 0;
    const tick = game.tick;
    game.tick = () => {
      tick();
      if (moment) {
        if (!moment.read()) return;
        expect(moment.text()).toBe(expected);
        compared++;
        moment = null;
      }
      // The one that is only kept, and the one that is written, by turns.
      moment = game.readMoment(asked++ % 2 === 0);
      expected = then;
    };
    const result = await runReplay(gameDriver(game), readFileSync(join(PACKS_DIR, packs[0]!, 'replays', `${name}.replay`), 'utf8'), { registries: game.registries, repeat: false });
    expect(result.error).toBeUndefined();
    expect(compared).toBeGreaterThan(0);
  });
});
