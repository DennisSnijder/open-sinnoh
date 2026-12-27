/**
 * The effects the DS lays over its whole output with sound capture (decomp sound.c; the Pokédex cry page's dial):
 * - reverb (NNS_SndCaptureStartReverb with 0x1000 bytes of 16-bit samples at 16 kHz): what the mixer made 64 ms ago
 *   sounds again at a volume, and is captured again itself, so it comes back ever softer;
 * - filter (Sound_Impl_FilterCallback at 22 kHz): the average of the last 1–8 samples, which dulls the high notes.
 */
import type { OutputEffect } from '@opensinnoh/contracts';

const REVERB_SECONDS = 0x1000 / 2 / 2 / 16000;
const FILTER_RATE = 22000;

export class EffectUnit {
  private on: OutputEffect | null = null;
  /** The last samples of each side, a ring: the output for the reverb, the input for the filter. */
  private readonly rings: [Float32Array, Float32Array];
  private at = 0;

  constructor(private readonly rate: number) {
    const length = Math.round(REVERB_SECONDS * rate);
    this.rings = [new Float32Array(length), new Float32Array(length)];
  }

  set(effect: OutputEffect | null): void {
    if (effect?.kind !== this.on?.kind) for (const ring of this.rings) ring.fill(0);
    this.on = effect;
  }

  get effect(): OutputEffect | null {
    return this.on;
  }

  process(left: Float32Array, right: Float32Array): void {
    const effect = this.on;
    if (!effect) return;
    const length = this.rings[0].length;
    const size = effect.kind === 'filter' ? Math.max(1, Math.round((effect.size * this.rate) / FILTER_RATE)) : 0;
    [left, right].forEach((out, side) => {
      const ring = this.rings[side]!;
      let at = this.at;
      for (let i = 0; i < out.length; i++) {
        if (effect.kind === 'reverb') out[i] = ring[at] = Math.max(-1, Math.min(1, out[i]! + (ring[at]! * effect.volume) / 127));
        else {
          ring[at] = out[i]!;
          let sum = 0;
          for (let j = 0; j < size; j++) sum += ring[(at - j + length) % length]!;
          out[i] = sum / size;
        }
        at = (at + 1) % length;
      }
    });
    this.at = (this.at + left.length) % length;
  }
}
