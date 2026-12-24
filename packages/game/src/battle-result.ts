/**
 * What a field battle leaves in the game's state: the party, bag and money, the Pokédex and the PC, the records, the
 * journal and the TV. What the field then does (its return, the blackout, evolutions, music) is the game's (game.ts).
 */
import { DAY_PERIODS, dayPeriod, heal, monGender, type Id } from '@opensinnoh/core';
import { dexOf, isWildKind, journalMon, journalTrainer, markCaught, markSeen, storeInBox, tvCatch, type BattleResult, type BattleSetup, type GameState, type Registries } from '@opensinnoh/contracts';
import { scoreBattle, scoreCatch } from '@opensinnoh/services';

/** What the journal asks of the field and the battle. */
export interface BattleField {
  /** Counts a wild Pokémon defeated since the last map change (decomp wildMonDefeated), this one included. */
  countDefeat(): number;
  /** The foe on screen as the battle ends. */
  foe(): { species: Id; gender?: string } | undefined;
}

/**
 * Decomp encounter.c's journal entries at a field battle's end: a won wild battle (wild, roamer, AI partner, Safari)
 * from the fifth since the last map change (wildMonDefeated, reset by FieldMapChange_UpdateGameData: any map load
 * here) writes the defeated line, a capture the caught line (the battle's time of day: the clock's period at the
 * end, inferred); a won trainer or tag battle the trainer entry. The count is not saved: a load (a new world) starts
 * it again, as the DS's field system does.
 */
function journalBattle(state: GameState, registries: Registries, setup: BattleSetup, result: BattleResult, field: BattleField): void {
  if (isWildKind(setup.kind)) {
    const period = DAY_PERIODS.indexOf(dayPeriod(state.gameTime.now.hour));
    const genderOf = (g: string | undefined) => (g === 'male' ? 0 : g === 'female' ? 1 : 2);
    if (result.outcome === 'won') {
      if (field.countDefeat() >= 5) {
        const foe = field.foe();
        if (foe) journalMon(registries, state, 'defeated', foe.species, genderOf(foe.gender), period);
      }
    } else if (result.outcome === 'caught' && result.caught) {
      journalMon(registries, state, 'caught', result.caught.mon.species, genderOf(monGender(dexOf(registries), result.caught.mon)), period);
    }
  } else if ((setup.kind === 'trainer' || setup.kind === 'first') && result.outcome === 'won' && setup.trainers[0]) {
    journalTrainer(registries, state, setup.trainers[0], state.player.zone);
  }
}

/** Writes a field battle's result into the state (not a frontier battle's: it played on copies). */
export function applyBattleResult(state: GameState, registries: Registries, setup: BattleSetup, result: BattleResult, field: BattleField): void {
  state.party = result.party;
  state.bag = result.bag;
  for (const species of result.seen) markSeen(state, species, null);
  if (result.caught) {
    // Decomp BattleSystem_TryIncrementTrainerScoreCaughtSpecies: a species new to the Pokédex.
    scoreCatch(state, registries, result.caught.mon.species);
    markCaught(state, registries, result.caught.mon);
    if (result.caught.box !== null) storeInBox(state, registries, result.caught.box, result.caught.mon);
  }
  state.money = result.money;
  // Decomp encounter.c FieldTask_Encounter / FieldTask_WildEncounter: a battle the player did not lose, with a
  // partner walking along (the has-partner flag), heals the party (Party_HealAllMembers).
  if (result.outcome !== 'lost' && result.outcome !== 'draw' && state.hasPartner) for (const mon of state.party) heal(dexOf(registries), mon);
  // Decomp encounter.c UpdateGameRecords: only after a battle the player did not lose (CheckPlayerWonEncounter).
  if (result.outcome !== 'lost' && result.outcome !== 'draw') scoreBattle(state, registries, setup.kind, result.outcome, result.caught?.mon.species ?? null);
  journalBattle(state, registries, setup, result, field);
  // Decomp encounter.c: after a wild, roamer or AI-partner battle (not the Safari Game's or the tutorial's), the
  // Catch That Pokémon Show (FieldSystem_SaveTVSegment_CatchThatPokemonShow).
  if (setup.kind === 'wild' || setup.kind === 'static' || setup.kind === 'legendary') {
    const m = result.caught?.mon;
    tvCatch(state, result.outcome, result.ballsThrown, m ? { species: m.species, ball: m.ball, nickname: m.nickname } : null);
  }
}
