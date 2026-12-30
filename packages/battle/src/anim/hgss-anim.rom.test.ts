/**
 * HeartGold's move animations on the real ROM (OPENSINNOH_HGSS_ROM; skipped without it): the import holds every script
 * but the five with HeartGold's own commands, every particle file and the VM's tables, and the VM runs every script it
 * supports to its end, in singles from either side and in doubles.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { type BattleAnimation, type Registries } from '@opensinnoh/contracts';
import { loadPacks, type Id } from '@opensinnoh/core';
import { HEARTGOLD_ROM, hgssSlice } from '../../../../tests/hgss-rom.ts';
import { SOAK } from '../../../../tests/soak.ts';
import { animCoverage, animSupport, AnimVm, scriptUse } from './index.ts';

describe.skipIf(!HEARTGOLD_ROM)('HeartGold battle animations (OPENSINNOH_HGSS_ROM)', () => {
  let reg: Pick<Registries, 'battleAnimations' | 'particleSystems' | 'battleAnimData' | 'ui2d'>;
  let anims: BattleAnimation[];
  beforeAll(() => {
    const r = loadPacks([hgssSlice().pack], '1.0.0', () => {}).registries as unknown as Registries;
    reg = { battleAnimations: r.battleAnimations, particleSystems: r.particleSystems, battleAnimData: r.battleAnimData, ui2d: r.ui2d };
    anims = [...reg.battleAnimations.values()];
  }, 120_000);

  it('imports the move and common scripts but the five with HeartGold-only commands, the 486 particle files and the tables', () => {
    const moves = anims.filter((a) => a.common === undefined);
    expect(moves).toHaveLength(463);
    const left = Array.from({ length: 468 }, (_, n) => n).filter((n) => !moves.some((a) => a.sourceIndex === n));
    expect(left).toEqual([192, 224, 226, 231, 276]);
    expect(anims.filter((a) => a.common !== undefined)).toHaveLength(50);
    expect([...reg.particleSystems.values()].filter((p) => !p.archive)).toHaveLength(486);
    const data = [...reg.battleAnimData.values()];
    expect(data.map((d) => [d.id, d.backgrounds.length, d.statChange.length])).toEqual([['heartgold:battle_anim_data', 59, 4]]);
    for (const a of anims) if (a.code.length) expect(() => scriptUse(a.code), a.id).not.toThrow();
  });

  it('supports every imported move script', () => {
    const cov = animCoverage(reg);
    expect([cov.moves, cov.real, Object.fromEntries(cov.missing)]).toEqual([463, 463, {}]);
  });

  it('runs every supported script to its end from either side, and in doubles', () => {
    const stubs = new Set<string>();
    const run = (a: BattleAnimation, attacker: number, defender: number, effectChance: number, doubles: boolean) => {
      const vm = new AnimVm(a.code, {
        registries: reg,
        attacker,
        defender,
        battlers: (doubles ? [0, 1, 2, 3] : [0, 1]).map((b) => ({ species: `x:${b}` as Id, form: 0, height: b & 1 ? 4 : 10, visible: true })),
        doubles,
        effectChance,
        weather: null,
        seed: a.sourceIndex,
        log: { stub: (key: string) => stubs.add(key) } as never,
      });
      while (!vm.done) {
        vm.tick();
        vm.view();
      }
    };
    let played = 0;
    for (const a of anims) {
      if (animSupport(a, reg).length) continue;
      // The gate plays each side once, the soak every pair.
      for (const [side, chance] of SOAK ? [[0, 0], [0, 1], [1, 0], [1, 1]] as const : [[0, 0], [1, 1]] as const) expect(() => run(a, side, side ^ 1, chance, false), `${a.id} from ${side}`).not.toThrow();
      for (const [atk, def] of SOAK ? [[0, 3], [2, 1]] as const : [[0, 3]] as const)
        expect(() => run(a, atk, def, 0, true), `${a.id} ${atk} → ${def}`).not.toThrow();
      played++;
    }
    expect(played).toBeGreaterThan(490);
    // What the VM skips, as on Platinum (BG2 shakes, Dark Void's sinking), and HeartGold's background palette animation.
    expect([...stubs].sort()).toEqual(['anim:SetPokemonSpritePriority:mode', 'anim:bg-palette-anim', 'anim:shake-bg:base']);
  }, 300_000);
});
