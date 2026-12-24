/**
 * A particle archive's emitters beside a scene (the egg's shards, the party's form changes), on the SPL port of the battle
 * (`@opensinnoh/battle/particles`): drawn, then updated, once a tick, as the DS's main loop does.
 */
import { baseNs, type AnimParticle, type ParticleSystem } from '@opensinnoh/contracts';
import { bySource } from '@opensinnoh/core';
import { ParticleCamera, ParticleManager, SplRandom } from '@opensinnoh/battle/particles';
import type { MenuContext } from './context.ts';

const FX = 4096;

export class SplBurst {
  /** This tick's particles, in DS px about the screen. */
  particles: AnimParticle[] = [];

  private constructor(private readonly manager: ParticleManager | null) {}

  /** Member `n` of the archive; a pack without it has no particles (logged once), and its emitters are never active. */
  static of(ctx: Pick<MenuContext, 'registries' | 'log'>, archive: NonNullable<ParticleSystem['archive']>, n: number): SplBurst {
    const system = bySource(ctx.registries.particleSystems, n, baseNs(ctx.registries), archive);
    if (!system) ctx.log.stub('menus:particles', `the pack has no ${archive} particles ${n}: the scene plays without them`);
    return new SplBurst(system ? new ParticleManager(system, new ParticleCamera(), new SplRandom(0)) : null);
  }

  /** Starts emitter `n` at (`x`, `y`) of the particles' own units. */
  emit(n: number, x = 0, y = 0): void {
    this.manager?.createEmitter(n, (e) => [x, y, 0].forEach((v, axis) => e.setPos(axis as 0 | 1 | 2, v * FX)));
  }

  get active(): boolean {
    return !!this.manager?.activeEmitters;
  }

  tick(): void {
    this.particles = [];
    this.manager?.draw(this.particles);
    this.manager?.update();
  }
}
