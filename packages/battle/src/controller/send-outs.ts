/**
 * The balls opening at a send-out: the sound and each battler's effect (anim/send-out.ts), which plays on beside
 * the battle's script until its particles are gone.
 */
import { bySource, type Id } from '@opensinnoh/core';
import { baseNs, newGameRecord, type BattleDeps, type BattleView, type Item, type ParticleSystem } from '@opensinnoh/contracts';
import { SendOutEffect } from '../anim/send-out.ts';
import { SplRandom } from '../anim/spl.ts';
import type { Side } from './host.ts';

/**
 * The ball opening at a send-out (decomp SEQ_SE_DP_SLOT01_sseq_1: the second sequence on SEQ_SE_DP_SLOT01.sseq, which
 * in the US ROM's SDAT is 1798 SEQ_SE_DP_BOWA2; 1744 SEQ_SE_DP_SLOT01 is the first).
 */
const SE_BALL_OPEN = 1798;

export interface SendOutHost {
  readonly deps: BattleDeps;
  readonly doubles: boolean;
  engineSe(n: number): void;
  item(id: Id): Item;
}

export class SendOuts {
  /** The send-out effects by battler (a capsule's seals or the ball's burst), on their own particle stream. */
  private readonly effects = new Map<number, SendOutEffect>();
  private rng: SplRandom | null = null;

  constructor(private readonly host: SendOutHost) {}

  /** One tick of the effects running; a finished one goes. */
  tick(): void {
    for (const [battler, fx] of this.effects) {
      fx.tick();
      if (!fx.active) this.effects.delete(battler);
    }
  }

  /** The view's `sendOut`: absent while no effect runs. */
  view(): Pick<BattleView, 'sendOut'> {
    return this.effects.size ? { sendOut: [...this.effects.values()].flatMap((fx) => fx.particles) } : {};
  }

  /**
   * The frame the ball opens (decomp Task_ShowEncounter, Task_ShowPokemon): the ball-open sound and the send-out
   * effect (ov12_022363B4): a capsule's seals, else the ball's default burst. Packs without the seal tables have
   * neither effect (a capsule then cannot have reached the battle: the trainer build and the party need them).
   */
  open(sides: Side[]): void {
    const reg = this.host.deps.registries;
    const tables = newGameRecord(reg).seals;
    const data = [...reg.battleAnimData.values()][0];
    for (const side of sides) {
      this.host.engineSe(SE_BALL_OPEN);
      if (!tables || !data) {
        if (side.mon.capsule) throw new Error('battle: a Pokémon with a ball capsule, but the packs have no seal tables or battle animation data');
        continue;
      }
      const source = side.mon.capsule ? { capsule: side.mon.capsule } : { ball: this.host.item(side.mon.ball).sourceIndex ?? 0 };
      this.rng ??= new SplRandom((this.host.deps.seed ^ 0x5eed0b11) >>> 0);
      // BattleAnimUtil_GetBattlerType: solo player 0 and enemy 1 in singles, battler + 2 in doubles.
      const type = this.host.doubles ? side.id + 2 : side.id;
      this.effects.set(side.id, new SendOutEffect(tables, data.positions, type, source, (member) => this.ballParticles(member), this.rng));
    }
  }

  /** A `ball_particle.narc` system record. */
  private ballParticles(member: number): ParticleSystem {
    const p = bySource(this.host.deps.registries.particleSystems, member, baseNs(this.host.deps.registries), 'ball');
    if (p) return p;
    throw new Error(`battle: no ball_particle system ${member} in the packs`);
  }

  /** The Pokémon's cry and animation wait while its capsule's seals play (decomp: every seal system finished). */
  sealsPlaying(sides: Side[]): boolean {
    return sides.some((s) => {
      const fx = this.effects.get(s.id);
      return fx !== undefined && fx.holds && fx.active;
    });
  }
}
