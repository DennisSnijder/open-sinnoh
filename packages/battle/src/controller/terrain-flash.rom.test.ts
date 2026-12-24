/** The start of a battle on the ROM's scenes (OPENSINNOH_NDS_ROM; decomp SysTask_SetupUI). */
import { describe, expect, it } from 'vitest';
import type { BattleView } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { idle } from './idle.ts';
import { P, romBattle, romRecords } from './rom-battle.ts';

describe.skipIf(!ROM)('the terrain’s flash', () => {
  it('two waves of particles on every terrain, over before the first command; both sides come in as the white goes', () => {
    for (const terrain of romRecords().reg.battleTerrains.keys()) {
      const b = romBattle([{ species: 'EEVEE' }], [{ species: 'EEVEE' }], { wild: true, setup: { background: P('BACKGROUND_PLAIN'), terrain } });
      const views: BattleView[] = [];
      while (!b.prompting()) {
        b.step(idle(b));
        if (!b.view().transition) views.push(b.view());
      }
      expect(views[0]!.opening!.textures).toHaveLength(2);
      const sheets = new Set(views.flatMap((v) => v.opening?.particles ?? []).map((p) => p.textures));
      expect([...sheets].sort(), terrain).toEqual([...views[0]!.opening!.textures].sort());
      expect(views.at(-1)!.opening).toBeUndefined();
      const moving = views.findIndex((v) => v.platforms.enemyDx > -272);
      expect(views[moving]!.opening).toMatchObject({ color: 0x7fff, amount: 14 });
    }
  });
});
