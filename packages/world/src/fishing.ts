/** Fishing task semantics: pret/pokeplatinum 1dc13dc overlay005/fishing.c (SysTask GoFish),
 * overlay006/wild_encounters.c GetRodEncounterSlot / TryFishingEncounter. One update = one 30 Hz tick.
 * Ability encounter-rate doubling is a native no-op bug (ModifyEncounterRateWithFieldParams). */
import type { EncounterTable, Facing, InputFrame, Vec3 } from '@opensinnoh/contracts';
import { FEEBAS_LEVELS, Prng, type Id, type PrngState } from '@opensinnoh/core';
import { leadScares, typeSlot, waterLevel, type EncounterLead, type WildRoll } from './encounters.ts';

/**
 * WildEncounters_TryFishingEncounter: the rate test, then on a Feebas zone a 50% gate and the facing tile
 * among the day's four (every slot becomes Feebas at 10–20), then the rod slot and GetWildMonLevel, which
 * swaps an inverted level range. The lead's ability picks the slot and the level and may scare the Pokémon off, as on
 * land (Repel does not count here).
 */
export function fishingRoll(
  table: EncounterTable,
  rod: 0 | 1 | 2,
  random: PrngState,
  feebas?: { species: Id; facing: () => boolean },
  lead?: EncounterLead,
): { roll: WildRoll | null; random: PrngState } {
  const rng = Prng.from(random);
  const water = [table.oldRod, table.goodRod, table.superRod][rod]!;
  const done = (roll: WildRoll | null) => ({ roll, random: rng.save() });
  if (water.rate === 0) return done(null);
  if (water.slots.length !== 5) throw new Error(`fishing ${table.id}: expected five rod slots`);
  if (rng.below(100) >= water.rate) return done(null);
  const isFeebas = !!feebas && rng.below(2) !== 0 && feebas.facing();
  const forced = isFeebas ? null : typeSlot(water.slots.map((s) => s.species), lead, true, rng);
  const r = forced === null ? rng.below(100) : 0;
  const limits = rod === 0 ? [60, 90, 95, 99, 100] : [40, 80, 95, 99, 100];
  const slot = isFeebas ? { species: feebas.species, minLevel: FEEBAS_LEVELS.min, maxLevel: FEEBAS_LEVELS.max } : water.slots[forced ?? limits.findIndex((n) => r < n)]!;
  const level = waterLevel(slot, lead, rng);
  return done(lead && leadScares(lead, level, rng) ? null : { species: slot.species, level });
}

/** FishingTask_CastRod's frames. */
const CAST_TICKS = 34;

/** The rod sprite's last frame (16 a facing): the line in the water. */
const ROD_OUT = 15;

/** ov5_021EC374: the sprite's shift for the rod's frame, by facing (world units): the pictures with the rod out reach past the middle. */
export function rodOffset(facing: Facing, frame: number): Vec3 {
  const out = frame >= 8;
  if (facing === 'up') return [0, 0, 0];
  if (facing === 'down') return [0, 0, out ? 6 : 0];
  const x = out ? -5 : 1;
  return [facing === 'left' ? x : -x, 0, 0];
}

export class FishingTask {
  phase: 'prepare' | 'cast' | 'wait' | 'bite' | 'missed' | 'reel' | 'message' | 'put-away' | 'done' = 'prepare';
  private ticks = CAST_TICKS;
  private caught = false;
  /** What the player does with the rod (decomp MAP_OBJ_UNK_A0_01 to 03, and 00 as 03), and for how many ticks. */
  private rodMove: 'cast' | 'bite' | 'reel' = 'cast';
  private rodTicks = 0;
  constructor(
    readonly rod: 0 | 1 | 2,
    private roll: WildRoll | null,
    private next: () => number,
    private notice: (name: string) => void,
    /** FishingTask_FishGotAway: its game record and TV segment. */
    private gotAway: () => void,
    /** The line leaves the rod (FishingTask_CastRod's 10th frame): its sound. */
    private cast: () => void,
  ) {}
  /**
   * The rod sprite's frame, 0 to 15 (ov5_021EC1D8 to ov5_021EC324): the cast plays them, a bite tugs five frames back and
   * out every 40 ticks, reeling in plays them back. Null while the rod is away.
   */
  rodFrame(): number | null {
    if (this.phase === 'prepare' || this.phase === 'put-away' || this.phase === 'done') return null;
    const t = this.rodTicks;
    if (this.rodMove === 'cast') return Math.min(ROD_OUT, t);
    if (this.rodMove === 'reel') return Math.max(0, ROD_OUT - 1 - t);
    const tug = t % 40;
    return tug < 5 ? ROD_OUT - 1 - tug : Math.min(ROD_OUT, tug + 6);
  }
  private move(rod: 'bite' | 'reel'): void {
    if (this.rodMove === rod) return;
    this.rodMove = rod;
    this.rodTicks = 0;
  }
  /** TRUE while task owns input. Messages are driven by the shared script notice, with fresh presses. */
  step(input: InputFrame, messageRunning: boolean): boolean {
    if (this.phase !== 'prepare') this.rodTicks++;
    const a = input.pressed.includes('a');
    const say = (name: string) => { this.phase = 'message'; this.move('reel'); this.notice(`CommonStrings_Text_${name}`); };
    switch (this.phase) {
      case 'prepare':
        // FishingTask_Start chains to PreparePlayerAvatar, which yields before CastRod.
        this.phase = 'cast';
        break;
      case 'cast':
        if (--this.ticks === CAST_TICKS - 10) this.cast();
        if (this.ticks > 0) break;
        this.phase = 'wait';
        this.ticks = this.roll ? (this.next() % 4 + 1) * 30 : 120;
        // GoFish chains actions returning TRUE in the same tick (SetFishWait -> WaitForFish).
        this.ticks--;
        if (a) say('ReeledItInTooQuickly');
        break;
      case 'wait':
        if (a) say('ReeledItInTooQuickly');
        else if (--this.ticks <= 0) {
          if (!this.roll) say('NotEvenANibble');
          else { this.phase = 'bite'; this.move('bite'); this.ticks = [45, 30, 15][this.rod]! - 1; }
        }
        break;
      case 'bite':
        if (a) { this.caught = true; this.phase = 'reel'; this.move('reel'); this.ticks = 16; }
        else if (--this.ticks <= 0) this.phase = 'missed';
        break;
      case 'missed':
        say('ThePokemonGotAway');
        this.gotAway();
        break;
      case 'reel':
        if (--this.ticks === 0) say('LandedAPokemon');
        break;
      case 'message':
        if (!messageRunning) { this.phase = 'put-away'; this.ticks = 3; }
        break;
      case 'put-away':
        if (--this.ticks === 0) this.phase = 'done';
        break;
      case 'done': return false;
    }
    return true;
  }
  result(): WildRoll | null { return this.caught ? this.roll : null; }
}
