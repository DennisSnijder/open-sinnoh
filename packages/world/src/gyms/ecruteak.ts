import type { FeatureModelView, FeaturesView } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';
import { slotOf, type FeatureHost, type MapFeature } from './feature.ts';

/**
 * HeartGold's Ecruteak Gym (pokeheartgold src/field/gymmick/ecruteak.c): a black fog hides the floor but not the
 * characters, and each of the four Mediums carries a candle, a model that goes where she goes and lights the floor around her. A
 * beaten Medium's candle goes out, and she stands without it. The saved slot (`MapFeatures` ecruteak-gym) holds the candles out.
 */

/** The Mediums' objects (obj_T27GYM0101_itako to _itako_4), in the candles' order. */
const MEDIUMS = [2, 3, 4, 5];
/** Room build model 128: a candle. */
const CANDLE = 128;
/** SPRITE_ITAKO_: a Medium without her candle. */
const DARK_MEDIUM = 'SPRITE_ITAKO_';
/** SEQ_SE_GS_ROUSOKU_KIERU, HeartGold's number. */
const SE_OUT = 2308;
/** Ticks before a candle goes out; then it shrinks to a half, a third and a quarter, and is gone. */
const WAIT = 30;
const LAST_SIZE = 4;
/** GymmickInit_Ecruteak: GX_FOGSLOPE_0x0020 from depth 0, black, every density full. */
const FOG: NonNullable<FeaturesView['fog']> = { slope: 10, offset: 0, color: [0, 0, 0], alpha: 31, densities: Array.from({ length: 32 }, () => 127) };

export class EcruteakGym implements MapFeature {
  private readonly ns: string;
  private out: { candle: number; ticks: number; size: number } | null = null;

  constructor(private readonly h: FeatureHost) {
    this.ns = nsOf(h.zone().id);
    this.dress();
  }

  private get candles() {
    return slotOf(this.h.state, 'ecruteak-gym').candles;
  }

  private medium(candle: number) {
    const a = this.h.objectById(MEDIUMS[candle]!);
    if (!a) throw new Error(`world: Ecruteak Gym without its Medium ${MEDIUMS[candle]}`);
    return a;
  }

  private dress(): void {
    this.candles.forEach((out, i) => {
      if (out) this.medium(i).sprite = `${this.ns}:${DARK_MEDIUM}` as Id;
    });
  }

  /** EcruteakGymmick_ExtinguishCandle. */
  extinguish(localId: number): void {
    const candle = MEDIUMS.indexOf(localId);
    if (candle < 0) throw new Error(`world: object ${localId} is no Medium of Ecruteak Gym`);
    this.out = { candle, ticks: 0, size: 1 };
  }

  busy(): boolean {
    return this.out !== null;
  }

  step(): void {
    const o = this.out;
    if (!o || ++o.ticks <= WAIT) return;
    if (o.ticks === WAIT + 1) this.h.sound.playNative(SE_OUT, this.ns);
    else if (o.size < LAST_SIZE) o.size++;
    else {
      this.candles[o.candle] = true;
      this.dress();
      this.out = null;
    }
  }

  view(): ReturnType<MapFeature['view']> {
    const models = this.candles.flatMap((gone, i): FeatureModelView[] => {
      if (gone) return [];
      const { cur, prev } = this.medium(i);
      const size = this.out?.candle === i ? 1 / this.out.size : 1;
      return [{ key: `ecruteak-candle-${i}`, prop: `${this.ns}:prop/room/${CANDLE}` as Id, position: [...cur], prev: [...prev], rotation: [0, 0, 0], scale: [size, size, size], light: true }];
    });
    return { effects: [], features: { models, fog: FOG, clearActors: true } };
  }
}
