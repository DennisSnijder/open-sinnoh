/** A save of the demo made in this process, for specs that start from one. */
import { readFileSync } from 'node:fs';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { readPackFolder } from '@opensinnoh/core';
import { CountingStubLog, createGame } from '@opensinnoh/game';
import { loadEngine } from '../../packages/cli/src/engine.ts';
import { DEMO_PACK_DIR } from '../../tools/demo-pack.ts';

const read = (path: string) => {
  try {
    return readFileSync(`${DEMO_PACK_DIR}/${path}`, 'utf8');
  } catch {
    return undefined;
  }
};
export const DEMO = readPackFolder(read, 'the demo');

/** A new game of the demo played to its first idle moment, as a save. */
export async function newSave(): Promise<SaveEnvelope> {
  const engine = await loadEngine();
  const g = createGame({ packs: [DEMO], ...engine, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-12-24T14:05:00.000Z' });
  for (let i = 0; i < 9000 && (i < 1500 || !g.canSave()); i++) g.step({ held: i % 20 < 2 ? ['a'] : [], pressed: i % 20 ? [] : ['a'], touch: null });
  return g.save();
}
