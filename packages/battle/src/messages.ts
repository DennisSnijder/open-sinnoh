/**
 * Battle messages from the packs' texts: the battle strings bank (Platinum pl_msg 368,
 * `<ns>:BattleStrings_Text_<name>`, decomp battle_strings.gmm names), "X used Y!" from
 * TEXT_BANK_MOVES_USED_IN_BATTLE (3 per move: ally, wild, foe) and the stat names from
 * TEXT_BANK_POKEMON_STAT_NAMES. The fixture pack carries original strings under the same names.
 */
import { fillVars, parseTextMarkup, printTextMarkup, type Move, type Registries, type TextToken } from '@opensinnoh/contracts';
import { baseRecord, nsOf } from '@opensinnoh/core';
import type { Id } from '@opensinnoh/core';

/** Which side's wording a message takes: the player's (`Ally`), a wild foe's, a trainer's foe's. */
export type Who = 'Ally' | 'Wild' | 'Foe';
/** Two battlers' wordings, for the messages that name two Pokémon (`PokemonWasWrappedByPokemon_AllyFoe`). */
export type WhoPair = `${Who}${Who}`;
/** The pairs the battle strings have (decomp: no wild-on-foe or foe-on-wild). */
const PAIRS: WhoPair[] = ['AllyAlly', 'AllyWild', 'AllyFoe', 'WildAlly', 'WildWild', 'FoeAlly', 'FoeFoe'];

/**
 * The battle strings the controller prints (decomp battle_strings.gmm names), and whether each comes in
 * `_Ally`/`_Wild`/`_Foe` versions. Checked when a battle starts, so a pack missing one fails at once.
 */
export const BATTLE_STRINGS: Record<string, boolean> = {
  AWildPokemonAppeared: false,
  TheFogIsDeep: false,
  PokemonBlewAwayTheDeepFogWithMove: true,
  TheDimensionsBecameDistorted: false,
  TheTwistedDimensionsReturnedToNormal: false,
  GoPokemon: false,
  WhatWillPokemonDo: false,
  GotAwaySafely: false,
  PlusStatIncrease: false,
  StatValue: false,
  PokemonMaleLevel: false,
  PokemonFemaleLevel: false,
  PokemonGenderlessLevel: false,
  // A move the move list refuses (decomp BattleSystem_CanUseMove; disabled, taunted and sealed are protocol strings).
  PokemonCantUseTheSameMoveTwiceInARowDueToTheTorment: false,
  PokemonCantUseMoveBecauseOfGravity: true,
  PokemonCantUseMoveBecauseOfMove: true,
  TheItemAllowsTheUseOfOnlyMove: false,
  TheresNoPPLeftForThisMove: false,
  // A frontier battle's RUN.
  WouldYouLikeToForfeitTheMatchAndQuitNowYesNo: false,
  PlayerForfeitedTheMatch: false,
  CantEscape: false,
  // RUN of a trapped Pokémon (decomp Battler_IsTrappedMsg).
  CantEscape2: false,
  PokemonIgnoredOrders: false,
  PokemonIgnoredOrdersWhileAsleep: false,
  PokemonBeganToNap: false,
  PokemonIsLoafingAround: false,
  PokemonWontObey: false,
  PokemonTurnedAway: false,
  PokemonPretendedNotToNotice: false,
  PokemonFledUsingItsAbility: false,
  PokemonFledUsingItsItem: false,
  TheDistortionWorldsPokemonAppeared: false,
  AWildPokemonAppearedFromTheTreeYouSlatheredWithHoney: false,
  PokemonPreventsEscapeWithAbility: true,
  // A roamer's escape.
  TheWildPokemonFled: false,
  PokemonCantEscape: true,
  ACriticalHit: false,
  ItsSuperEffective: false,
  ItsNotVeryEffective: false,
  ButItFailed: false,
  PlayerBlackedOut: false,
  PokemonGainedExpPoints: false,
  PokemonGainedABoostedExpPoints: false,
  PokemonGrewToLevel: false,
  PokemonLearnedMove: false,
  // The move-learn questions (decomp SEQ_GET_EXP_*).
  PokemonWantsToLearnMove: false,
  ButPokemonCantLearnMoreThanFourMoves2: false,
  MakeItForgetAnotherMoveYesNo: false,
  WhichMoveShouldBeForgotten2: false,
  WellThen: false,
  ShouldPokemonGiveUpOnLearningMove: false,
  PokemonDidNotLearnMove2: false,
  BattleOneTwoAndPoof: false,
  BattlePokemonForgotHowToUseMove: false,
  BattleAndDotDotDot: false,
  BattlePokemonLearnedMove: false,
  // Trainer battles, the end of a battle, the catching tutorial.
  YouAreChallengedByTr: false,
  TrSentOutPokemon: false,
  TrWithdrewPokemon: false,
  TrUsedOneItem: false,
  NoTheresNoRunningFromATrainerBattle: false,
  PlayerDefeatedTr: false,
  PlayerGotMoneyForWinning: false,
  PlayerPickedUpMoney: false,
  PlayerIsOutOfUsablePokemon: false,
  PlayerPaidOutMoneyToTheWinner: false,
  PlayerDroppedMoneyInPanic: false,
  BlackedOutDotDotDot: false,
  AllRightIGotItsHPDownTimeToThrowAPokeBall: false,
  OKTheGotIsHPDownTimeItsReadyForAPokeBall: false,
  PokemonFainted: true,
  ItDoesntAffectPokemon: true,
  PokemonIsHurtByPoison: true,
  PokemonIsHurtByItsBurn: true,
  PokemonsStatRose: true,
  PokemonsStatSharplyRose: true,
  PokemonsStatFell: true,
  PokemonsStatHarshlyFell: true,
  PokemonsStatWontGoHigher: true,
  PokemonsStatWontGoLower: true,
  PokemonIsParalyzedItMayBeUnableToMove: true,
  PokemonWasPoisoned: true,
  PokemonWasBadlyPoisoned: true,
  PokemonWasBurned: true,
  PokemonFellAsleep: true,
  PokemonWasFrozenSolid: true,
  PokemonIsParalyzedItCantMove: true,
  PokemonIsFastAsleep: true,
  PokemonIsFrozenSolid: true,
  // Bag, catching, switching.
  PlayerUsedOneItem: false,
  UsedTheItem: false,
  YourTeamBecameShroudedInAWhiteFog: false,
  PokemonIsGettingPumped: false,
  GotchaPokemonWasCaught: false,
  TheTrainerBlockedTheBall: false,
  DontBeAThief: false,
  PokemonsDataWasAddedToThePokedex: false,
  OhNoThePokemonBrokeFree: false,
  AwwItAppearedToBeCaught: false,
  AarghAlmostHadIt: false,
  ShootItWasSoCloseToo: false,
  PokemonWasTransferredToBoxInSomeonesPC: false,
  PokemonWasTransferredToBoxInBebesPC: false,
  BoxInSomeonesPCIsFullPokemonWasTransferredToOtherBoxInstead: false,
  BoxInBebesPCIsFullPokemonWasTransferredToOtherBoxInstead: false,
  UseNextPokemonYesNo: false,
  GiveANicknameToTheCaughtPokemonYesNo: false,
  PokemonSwitchOutComeBack: false,
  PokemonComeBack: false,
  PokemonGoodComeBack: false,
  PokemonOKComeBack: false,
  PokemonEnoughGetBack: false,
  YourFoesWeakGetEmPokemon: false,
  JustALittleMoreHangInTherePokemon: false,
  GoForItPokemon: false,
  YoureInChargePokemon: false,
  // The shift question.
  WillYouSwitchYourPokemon: false,
  // Doubles: two enemy trainers (decomp TAG, 2vs2), an AI partner's lead with the player's.
  YouAreChallengedByTr1AndTr2: false,
  Tr1SentOutPokemon1Tr2SentOutPokemon2: false,
  TrSentOutPokemon1GoPokemon2: false,
  PlayerBeatTr1AndTr2: false,
  // One trainer's two leads (973), the player's two (978), two wild Pokémon (967).
  TrSentOutPokemon1AndPokemon2: false,
  GoPokemon1AndPokemon2: false,
  AWildPokemonAndPokemonAppeared: false,
};

/**
 * The battle strings of the protocol lines the controller shows, by kind: plain, sided
 * (`_Ally`/`_Wild`/`_Foe`) or naming two battlers (`_AllyFoe` …, see `WhoPair`). Names and the battler order
 * of each follow the decomp subscript that prints it. Checked when a battle starts, like `BATTLE_STRINGS`.
 */
export const PROTOCOL_STRINGS: { plain: readonly string[]; sided: readonly string[]; pair: readonly string[]; species: readonly string[] } = {
  plain: [
    'ItHurtItselfInItsConfusion', 'HitXTimes', 'ButNothingHappened', 'ButThereWasNoTarget', 'ItsAOneHitKO', 'MagnitudeX', 'AllStatChangesWereEliminated',
    'ASoothingAromaWaftedThroughTheArea', 'ABellChimed', 'TheBattlersSharedTheirPain', 'AllPokemonHearingTheSongWillFaintInThreeTurns', 'GravityIntensified',
    'GravityReturnedToNormal', 'FirePowerWasWeakened', 'ElectricitysPowerWasWeakened', 'PokemonHasNoMovesLeft', 'CoinsScatteredEverywhere', 'ItSuckedUpTheLiquidOoze',
    'TheHealingWishCameTrue', 'ItBecameCloakedInAMysticalMoonlight', 'ItShatteredTheBarrier', 'ItWasTooWeakToMakeASubstitute', 'TheItemWeakenedMovesPower',
    'ButThereWasNoPPLeftForTheMove',
    // Moves that fail in their own words (decomp effect_script_0161, _0162, _0009, subscript_memento) and Nature Power's move.
    'ButItFailedToSpitUpAThing', 'ButItFailedToSwallowAThing', 'MirrorMoveFailed', 'ButItHadNoEffect', 'MoveTurnedIntoMove',
    'ItStartedToRain', 'RainContinuesToFall', 'TheRainStopped', 'TheSunlightTurnedHarsh', 'TheSunlightIsStrong', 'TheSunlightFaded',
    'ASandstormBrewed', 'TheSandstormRages', 'TheSandstormSubsided', 'ItStartedToHail', 'HailContinuesToFall', 'TheHailStopped',
    // Side conditions: the player's side's message, then the foe's (decomp TAG_NONE_SIDE_CONSCIOUS).
    'YourTeamBecameShroudedInMist', 'TheFoesTeamBecameShroudedInMist', 'YourTeamBecameCloakedInAMysticalVeil', 'TheFoesTeamBecameCloakedInAMysticalVeil',
    'YourTeamIsNoLongerProtectedBySafeguard', 'TheFoeIsNoLongerProtectedBySafeguard', 'TheTailwindBlewFromBehindYourTeam', 'TheTailwindBlewFromBehindTheFoe',
    'YourTeamsTailwindPeteredOut', 'TheFoesTailwindPeteredOut', 'TheLuckyChantShieldedYourTeamFromCriticalHits', 'TheLuckyChantShieldedTheFoeFromCriticalHits',
    'YourTeamsLuckyChantWoreOff', 'TheFoesLuckyChantWoreOff', 'SpikesWereScatteredAllAroundYourTeamsFeet', 'SpikesWereScatteredAllAroundTheFeetOfTheFoesTeam',
    'PoisonSpikesWereScatteredAllAroundYourTeamsFeet', 'PoisonSpikesWereScatteredAllAroundTheEnemyTeamsFeet', 'PointedStonesFloatInTheAirAroundYourTeam',
    'ThePoisonSpikesDisappearedFromAroundYourTeamsFeet', 'ThePoisonSpikesDisappearedFromAroundTheEnemyTeamsFeet',
    'PointedStonesFloatInTheAirAroundYourFoesTeam', 'MoveRaisedYourTeamsDefense', 'TheFoesMoveRaisedItsTeamsDefense', 'MoveRaisedYourTeamsSpecialDefense',
    'TheFoesMoveRaisedItsTeamsSpecialDefense', 'YourTeamsMoveEffectWoreOff', 'TheFoesMoveEffectWoreOff',
  ],
  sided: [
    'PokemonEvadesGroundMovesWithAbility', 'PokemonAvoidedTheAttack', 'ForPokemonTheItemWasFlavor',
    'PokemonIsConfused', 'PokemonBecameConfused', 'PokemonBecameConfusedDueToFatigue', 'PokemonSnappedOutOfConfusion', 'PokemonFlinched', 'PokemonIsHitWithRecoil',
    'PokemonHadItsEnergyDrained', 'PokemonsHealthIsSappedByLeechSeed', 'PokemonWasSeeded', 'MoveRestoredPokemonsHP', 'PokemonAbsorbedWithItsRoots', 'PokemonPlantedItsRoots',
    'PokemonSurroundedItselfWithAVeilOfWater', 'PokemonIsBuffetedByTheWeather', 'PokemonIsAfflictedByTheCurse', 'PokemonIsHurtByMove', 'PokemonWasFreedFromMove',
    'PokemonWasTrappedInAVortex', 'PokemonWasTrappedBySandTomb', 'PokemonBecameTrappedBySwirlingMagma', 'PokemonIsHurtByTheSpikes', 'PointedStonesDugIntoPokemon',
    'PokemonRestoredItsHealthUsingItsItem', 'PokemonRestoredALittleHPUsingItsItem', 'PokemonIsHurtByItsItem', 'PokemonIsHurtByItsAbility', 'PokemonRestoredHPUsingItsAbility',
    // Doubles: Follow Me; an absorbing ability at full HP (decomp subscript_ability_restores_hp).
    'PokemonBecameTheCenterOfAttention', 'PokemonsAbilityMadeMoveUseless', 'PokemonShroudedItselfWithMagicCoat',
    'PokemonProtectedItself', 'PokemonProtectedItself2', 'PokemonBracedItself', 'PokemonEnduredTheHit', 'TheSubstituteTookDamageForPokemon', 'PokemonMadeASubstitute',
    'PokemonsSubstituteFaded', 'PokemonIsProtectedBySafeguard', 'PokemonIsProtectedByMist', 'PokemonIsStoringEnergy', 'PokemonUnleashedEnergy', 'PokemonFellForTheFeint',
    'PokemonIsGettingPumped', 'PokemonFellForTheTaunt', 'PokemonsTauntWoreOff', 'PokemonReceivedAnEncore', 'PokemonsEncoreEnded', 'PokemonsMoveWasDisabled',
    'PokemonIsNoLongerDisabled', 'PokemonForesawAnAttack', 'PokemonTookTheMoveAttack', 'PokemonFellInLove', 'PokemonIsImmobilizedByLove', 'PokemonLevitatedOnElectromagnetism',
    'PokemonWasPreventedFromHealing', 'PokemonsPerishCountFellToX', 'PokemonStockpiledX', 'PokemonCausedAnUproar', 'PokemonIsMakingAnUproar', 'PokemonCalmedDown',
    'PokemonsStockpiledEffectWoreOff', 'PokemonSwitchedItsAttackAndDefense', 'PokemonWokeUp', 'PokemonThawedOut', 'PokemonsItemCuredItsParalysis', 'PokemonsItemCuredItsPoison',
    'PokemonsItemCuredItsBurn', 'PokemonsItemDefrostedIt', 'PokemonsItemWokeItUp', 'PokemonNormalizedItsStatusUsingItsItem', 'PokemonMustRecharge',
    'PokemonCantUseMoveAfterTheTaunt', 'PokemonsMoveIsDisabled', 'PokemonCantUseTheSealedMove', 'PokemonLostItsFocusAndCouldntMove', 'PokemonIsTighteningItsFocus',
    'PokemonVanishedInstantly', 'PokemonSprangUp', 'PokemonBurrowedItsWayUnderTheGround', 'PokemonHidUnderwater', 'PokemonFlewUpHigh', 'PokemonAbsorbedLight', 'PokemonTuckedInItsHead',
    'PokemonWhippedUpAWhirlwind', 'PokemonBecameCloakedInAHarshLight', 'PokemonWasDraggedOut', 'PokemonIsExertingItsAbility', 'PokemonWasAbility',
    'PokemonsAbilityRaisedItsStat', 'PokemonsAbilityMadeItShudder', 'PokemonsAbilityMadeItRain', 'PokemonsAbilityIntensifiedTheSunsRays', 'PokemonsAbilityWhippedUpASandstorm',
    'PokemonsAbilityWhippedUpAHailstorm', 'PokemonMakesGroundMovesMissByUsingAbility', 'PokemonAvoidedDamageByUsingAbility', 'PokemonsAbilityRaisedThePowerOfItsFireTypeMoves',
    'PokemonsBeatUpAttack', 'PokemonFriskedItsFoeAndFoundOneItem', 'PokemonObtainedOneItem', 'PokemonCanNoLongerEscape', 'PokemonTransformedIntoType',
    'PokemonBeganChargingPower', 'PokemonWasSubjectedToTorment', 'ItReducedThePPOfPokemonsMoveByX', 'PokemonsWishCameTrue', 'PokemonStayedAwakeBecauseOfItsAbility',
    'PokemonSwitchedAllAttackChangesWithItsTarget', 'PokemonSwitchedAllDefenseChangesWithItsTarget', 'PokemonSwitchedStatChangesWithTheTarget',
    'PokemonCutItsOwnHPAndMaximizedItsAttack', 'PokemonsAbilityWasSuppressed', 'PokemonAcquiredAbility', 'PokemonSwappedAbilitiesWithItsTarget',
    // Slow Start (decomp subscript_slow_start, _end) and Flash Fire (subscript_absorb_and_boost_fire_type_moves).
    'PokemonCantGetItGoingBecauseOfItsAbility', 'PokemonFinallyGotItsActTogether', 'PokemonsAbilityMadeMoveIneffective',
    'PokemonsAbilityBlocksMove', 'PokemonSealedTheOpponentsMoves', 'PokemonCantUseItemsAnymore', 'PokemonCanUseItemsAgain', 'PokemonsMoveWoreOff', 'PokemonWantsTheFoeToBearAGrudge',
    // Healing moves and Rest (decomp subscript_recover_hp, _rest, _dream_eater).
    'PokemonRegainedHealth', 'PokemonsHPIsFull', 'PokemonWentBackToTrainer', 'PokemonWentToSleep', 'PokemonSleptAndBecameHealthy', 'PokemonsDreamWasEaten', 'PokemonWasPreventedFromHealingDueToMove',
    // A status that cannot be given again, or that an ability or an uproar keeps off.
    'PokemonIsAlreadyAsleep', 'PokemonIsAlreadyPoisoned', 'PokemonAlreadyHasABurn', 'PokemonIsAlreadyParalyzed', 'ButTheUproarKeptPokemonAwake', 'ButPokemonCantSleepInAnUproar',
    'PokemonsAbilityPreventsParalysis', 'PokemonsAbilityPreventsPoisoning', 'PokemonsAbilityPreventsBurns', 'PokemonsAbilityPreventsConfusion', 'PokemonsAbilityPreventsRomance',
    'PokemonsAbilityPreventsStatLoss', 'PokemonWasProtectedByAbility', 'PokemonIsUnaffected', 'PokemonAlreadyHasASubstitute', 'ItFailedToAffectPokemon',
    // A status cured by an ability or a move.
    'PokemonsAbilityCuredItsStatus', 'PokemonCuredItsStatusWithItsAbility', 'PokemonWasDefrostedByMove', 'PokemonWasHealedOfParalysis',
    // Held items (decomp subscript_held_item_*, _item_skip_charge_turn, _steal_item, _exchange_items, _pluck).
    'PokemonsItemSnappedItOutOfConfusion', 'PokemonCuredItsStatusUsingItsItem', 'PokemonHungOnUsingItsItem', 'PokemonRestoredMovesPPUsingItsItem', 'PokemonRestoredItsStatusUsingItsItem',
    'PokemonBecameFullyChargedDueToItsItem', 'PokemonsBoostedTheAccuracyOfItsNextMoveUsingItsItem', 'PokemonUsedTheItemToGetPumped', 'TheItemRaisedPokemonsStat',
    'TheItemSharplyRaisedPokemonsStat', 'PokemonsItemLetItMoveFirst', 'PokemonGotABurnFromTheItem', 'PokemonWasBadlyPoisonedByTheItem', 'PokemonStoleAndAteItsFoesItem', 'PokemonFlungItsItem',
    'PokemonFoundOneItem', 'PokemonSwitchedItemsWithItsTarget',
    // Abilities and moves on their own.
    'PokemonsAbilityTookTheAttack', 'PokemonAnchorsItselfWithAbility', 'PokemonAnchoredItselfWithItsRoots', 'PokemonMaxedItsStatWithAbility', 'PokemonIsLoafingAround',
    'PokemonIsTryingToTakeItsFoeWithIt', 'PokemonsMoveLostAllItsPPDueToTheGrudge', 'PokemonWaitsForATargetToMakeAMove', 'ItBrokeThroughPokemonsProtection', 'PokemonBeganHavingANightmare',
    'PokemonIsLockedInANightmare', 'PokemonFledFromBattle', 'PokemonSketchedMove', 'PokemonBlewAwayHazards', 'PokemonBlewAwayMove', 'PokemonCouldntStayAirborneBecauseOfGravity',
    'PokemonTransformed', 'PokemonsStatusReturnedToNormal', 'PokemonsRageIsBuilding', 'PokemonLostSomeHPBecauseOfItsAbility', 'PokemonsAbilityMadeItType',
    'PokemonTwistedTheDimensions', 'PokemonRestoredTheTwistedDimensions', 'PokemonsMoveWasBouncedBackByMagicCoat', 'PokemonKeptGoingAndCrashed',
    // Moves that do nothing for a reason of their own.
    'PokemonIsAlreadyConfused', 'PokemonEvadedTheAttack', 'PokemonsStatsWontGoAnyHigher', 'PokemonsStatsWontGoAnyLower', 'PokemonCantStockpileAnyMore',
    'PokemonWasntAffected', 'PokemonsAbilityMadeItIneffective', 'PokemonWontFlinchBecauseOfItsAbility',
  ],
  pair: [
    'PokemonWasSqueezedByPokemon', 'PokemonWasWrappedByPokemon', 'PokemonClampedPokemon', 'PokemonIsInLoveWithPokemon', 'PokemonTookAimAtPokemon',
    'PokemonCutItsOwnHPAndLaidACurseOnPokemon', 'PokemonIdentifiedPokemon', 'PokemonMadePokemonDrowsy', 'PokemonsAbilityCutsPokemonsStat', 'PokemonsAbilityHurtPokemon',
    'PokemonWasHurtByPokemonsAbility', 'PokemonTracedPokemonsAbility', 'PokemonsAbilityInfatuatedPokemon', 'PokemonCopiedPokemonsStatChanges', 'PokemonCopiedPokemonsAbility',
    // Doubles: Helping Hand.
    'PokemonIsReadyToHelpPokemon',
    // A status an ability gives; an ability that keeps another's off (Intimidate) or a move from use (Damp); Bad Dreams.
    'PokemonsAbilityParalyzedPokemon', 'PokemonsAbilityBurnedPokemon', 'PokemonsAbilityPoisonedPokemon', 'PokemonsAbilityMadePokemonFallAsleep',
    'PokemonsAbilitySuppressedPokemonsAbility', 'PokemonsAbilityPreventsPokemonFromUsingMove', 'PokemonIsTormentedByPokemonsAbility',
    'PokemonTookPokemonDownWithIt', 'PokemonStolePokemonsItem', 'PokemonKnockedOffPokemonsItem', 'PokemonSnatchedPokemonsMove', 'PokemonIsHurtByPokemonsItem',
    'PokemonsItemInfatuatedPokemon', 'PokemonGotFreeOfPokemonsMove',
  ],
  // A battler, then a species name (TAG_NICKNAME_POKE): by the battler's side only (`_AllyAlly`, `_WildAlly`, `_FoeAlly`).
  species: ['PokemonTransformedIntoPokemon'],
};
/**
 * Messages of the battle party sheet (decomp battle_party.gmm, `BattleParty_Text_<name>`): what a medicine
 * did (battle_party_text.c BattlePartyText_PrintUseItemEffect). We print them in the battle's textbox.
 */
export const PARTY_STRINGS = [
  'ItemRestoredHealth',
  'ItemCuredPoisoning',
  'ItemCuredParalysis',
  'ItemCuredBurn',
  'ItemCuredFreeze',
  'ItemRestoredPP',
  'ItemRevivedPokemon',
  'ItemCuredMultipleStatuses',
  'ItemCuredConfusion',
  'ItemCuredInfatuation',
  'ItemCuredSleep',
] as const;
export type PartyString = (typeof PARTY_STRINGS)[number];
/** Sided messages whose three versions have names of their own in the bank. */
export const UNEVEN = {
  missed: { Ally: 'PokemonsAttackMissed_Ally', Wild: 'PokemonsAttackMissed_Wild', Foe: 'TheAttackOfPokemonMissed_Foe' },
  // Magnet Rise's end.
  electromagnetism: { Ally: 'PokemonsElectromagnetismWoreOff_Ally', Wild: 'PokemonsElectromagnetismWoreOff_Wild', Foe: 'TheElectromagnetismOfPokemonsWoreOff_Foe' },
  // Mimic in battle; Forewarn; Keen Eye and Hyper Cutter.
  learned: { Ally: 'PokemonLearnedMove2_Ally', Wild: 'PokemonLearnedMove_Wild', Foe: 'PokemonLearnedMove_Foe' },
  forewarn: { Ally: 'PokemonsAbilityAlertedItToMove_Ally', Wild: 'PokemonsForewarnAlertedItToMove_Wild', Foe: 'PokemonsForewarnAlertedItToMove_Foe' },
  // Waking up to an uproar.
  uproarWoke: { Ally: 'TheUproarWokeUpThePokemon_Ally', Wild: 'TheUproarWokeUpPokemon_Wild', Foe: 'TheUproarWokeUpPokemon_Foe' },
  statKept: { Ally: 'PokemonsAbilityPreventsBufferStatLoss', Wild: '00705', Foe: '00706' },
} as const satisfies Record<string, Record<Who, string>>;

const three = (name: string, first: number) => ['Ally', 'Wild', 'Foe'].map((w, i): [string, number] => [`${name}_${w}`, first + i]);
/**
 * Strings that `heartgold-13`, the HeartGold import players have, holds without their names (packages/importer's
 * hgss-names.json lists the ones known when it was made): their places in its bank 197, the same as in Platinum's 368.
 * The next change of HeartGold's import names them all, and this list goes.
 */
const heartgoldPlaces = () => new Map<string, number>([
  ['ButItFailedToSpitUpAThing', 814], ['ButItFailedToSwallowAThing', 815], ['MirrorMoveFailed', 798], ['ButItHadNoEffect', 607], ['MoveTurnedIntoMove', 490],
  ...three('PokemonTransformed', 721), ...three('PokemonsStatusReturnedToNormal', 491), ...three('PokemonsRageIsBuilding', 363),
  ...three('PokemonLostSomeHPBecauseOfItsAbility', 1096), ...three('PokemonsAbilityMadeItType', 641), ...three('PokemonTwistedTheDimensions', 1070),
  ...three('PokemonRestoredTheTwistedDimensions', 1073), ...three('PokemonsMoveWasBouncedBackByMagicCoat', 574), ...three('PokemonKeptGoingAndCrashed', 268),
  ...three('PokemonIsAlreadyConfused', 159), ...three('PokemonEvadedTheAttack', 293), ...three('PokemonsStatsWontGoAnyHigher', 768),
  ...three('PokemonsStatsWontGoAnyLower', 771), ...three('PokemonCantStockpileAnyMore', 320), ...three('PokemonWasntAffected', 60),
  ...three('PokemonsAbilityMadeItIneffective', 734), ...three('PokemonWontFlinchBecauseOfItsAbility', 737),
  ...three('PokemonFledFromBattle', 469), ...three('PokemonSketchedMove', 385),
  ...Object.values(UNEVEN.uproarWoke).map((name, i): [string, number] => [name, 305 + i]),
  ...PAIRS.map((w, i): [string, number] => [`PokemonGotFreeOfPokemonsMove_${w}`, 459 + i]),
]);

/** Every battle string name as stored (`Name` or `Name_Ally`, …). */
export function battleStringNames(): string[] {
  return [
    ...Object.entries(BATTLE_STRINGS).flatMap(([name, sided]) => (sided ? ['Ally', 'Wild', 'Foe'].map((w) => `${name}_${w}`) : [name])),
    ...Object.values(UNEVEN).flatMap((v) => Object.values(v)),
    ...PROTOCOL_STRINGS.plain,
    ...PROTOCOL_STRINGS.sided.flatMap((name) => ['Ally', 'Wild', 'Foe'].map((w) => `${name}_${w}`)),
    ...PROTOCOL_STRINGS.pair.flatMap((name) => PAIRS.map((w) => `${name}_${w}`)),
    ...PROTOCOL_STRINGS.species.flatMap((name) => ['Ally', 'Wild', 'Foe'].map((w) => `${name}_${w}Ally`)),
  ];
}

/** Stat names bank order: HP, Attack, Defense, Speed, Sp. Atk, Sp. Def, accuracy, evasiveness, max. HP. */
const STAT_INDEX: Record<string, number> = { atk: 1, def: 2, spe: 3, spa: 4, spd: 5, accuracy: 6, evasion: 7, maxhp: 8 };

/** Condition names bank order (decomp TEXT_BANK_STATUS_CONDITION_NAMES): sleep, poison, burn, paralysis, frozen, confusion, infatuation. */
const CONDITION_INDEX: Record<string, number> = { slp: 0, psn: 1, tox: 1, brn: 2, par: 3, frz: 4, confusion: 5, attract: 6 };

/** The packs' texts that were found whole: looking for all 400 takes a while, so once will do. */
const whole = new WeakSet<Registries['texts']>();

export class BattleText {
  private readonly ns: string;
  private places: Map<string, number> | undefined;

  constructor(private readonly reg: Registries) {
    const record = [...reg.newGame.keys()][0];
    if (!record) throw new Error('battle: no newGame record (its namespace names the battle texts)');
    this.ns = nsOf(record);
    if (whole.has(reg.texts)) return;
    const missing = battleStringNames().filter((n) => !reg.texts.has(this.stringId(n)));
    if (missing.length) throw new Error(`battle: the packs lack battle texts ${missing.map((n) => `${this.ns}:BattleStrings_Text_${n}`).join(', ')}`);
    const party = PARTY_STRINGS.filter((n) => !reg.texts.has(`${this.ns}:BattleParty_Text_${n}` as Id));
    if (party.length) throw new Error(`battle: the packs lack battle party texts ${party.map((n) => `${this.ns}:BattleParty_Text_${n}`).join(', ')}`);
    this.bank('TEXT_BANK_MOVES_USED_IN_BATTLE');
    this.bank('TEXT_BANK_POKEMON_STAT_NAMES');
    this.bank('TEXT_BANK_STATUS_CONDITION_NAMES');
    this.bank('TEXT_BANK_FLAVOR_NAMES');
    whole.add(reg.texts);
  }

  /** One of the `UNEVEN` messages in the side's wording. */
  uneven(kind: keyof typeof UNEVEN, vars: readonly string[], who: Who): string {
    return this.get(UNEVEN[kind][who], vars);
  }

  /** A battle string's text id. */
  private stringId(name: string): Id {
    const id = `${this.ns}:BattleStrings_Text_${name}` as Id;
    if (this.ns !== 'heartgold' || this.reg.texts.has(id)) return id;
    const place = (this.places ??= heartgoldPlaces()).get(name);
    return place ? (`heartgold:msg_0197_${String(place).padStart(5, '0')}` as Id) : id;
  }

  private text(id: Id): string {
    const t = this.reg.texts.get(id);
    if (!t) throw new Error(`battle: missing text ${id}`);
    return t.text;
  }

  private bank(name: string): Id[] {
    const b = this.reg.textBanks.get(`${this.ns}:${name}` as Id);
    if (!b) throw new Error(`battle: missing text bank ${this.ns}:${name}`);
    return b.messages;
  }

  /** A battle string (`AWildPokemonAppeared`, or a sided one by its stem and `who`) with its slots filled. */
  get(name: string, vars: readonly string[] = [], who?: Who | WhoPair): string {
    return fill(this.text(this.stringId(who ? `${name}_${who}` : name)), vars);
  }

  /** Any text's markup with its slots filled (trainer lines from the field banks). */
  markup(markup: string, vars: readonly string[]): string {
    return fill(markup, vars);
  }

  /** A battle party message (`BattleParty_Text_<name>`). */
  party(name: PartyString, vars: readonly string[] = []): string {
    return fill(this.text(`${this.ns}:BattleParty_Text_${name}` as Id), vars);
  }

  /** "The rest of your team gained Exp. Points, too!" (OpenSinnoh's own line, for `BattleDeps.expAll`). */
  teamExp(): string {
    return fill(this.text(`${this.ns}:OpenSinnoh_Battle_TeamExp` as Id), []);
  }

  /** "HM moves can't be forgotten now." (decomp BattleParty_Text_HMMovesCantBeForgotten; HeartGold's import names the summary's, the same words). */
  hmMove(): string {
    return this.text(`${this.ns}:PokemonSummary_Text_HmMovesCantBeForgotten` as Id);
  }

  /** "X used Y!": the ROM has the whole line for each of its moves; a mod's own or renamed one takes another's, with its name. */
  moveUsed(move: Move, who: Who, user: string): string {
    const bank = this.bank('TEXT_BANK_MOVES_USED_IN_BATTLE');
    const line = (m: Move) => (m.sourceIndex === undefined ? undefined : bank[m.sourceIndex * 3 + { Ally: 0, Wild: 1, Foe: 2 }[who]]);
    const base = baseRecord(this.reg.moves, move.id);
    const id = base?.name === move.name ? line(move) : undefined;
    if (id) return fill(this.text(id), [user]);
    for (const m of this.reg.moves.values()) {
      const other = line(m);
      const name = baseRecord(this.reg.moves, m.id)?.name;
      const at = other && name ? this.text(other).lastIndexOf(name) : -1;
      if (at >= 0) return fill(this.text(other!), [user]).replace(name!, () => move.name);
    }
    throw new Error(`battle: no "used" message for ${move.id}`);
  }

  stat(stat: string): string {
    const i = STAT_INDEX[stat];
    const id = i === undefined ? undefined : this.bank('TEXT_BANK_POKEMON_STAT_NAMES')[i];
    if (!id) throw new Error(`battle: no stat name for ${stat}`);
    return plainText(this.text(id));
  }

  /** A condition's name in "cured its … status", by its sim id. */
  condition(status: string): string {
    const i = CONDITION_INDEX[status];
    const id = i === undefined ? undefined : this.bank('TEXT_BANK_STATUS_CONDITION_NAMES')[i];
    if (!id) throw new Error(`battle: no condition name for ${status}`);
    return plainText(this.text(id));
  }

  /** What a disliked berry was ("too spicy"), by its sim name (decomp HOLD_EFFECT_HP_PCT_RESTORE_SPICY … _SOUR). */
  flavor(berry: string): string {
    const id = this.bank('TEXT_BANK_FLAVOR_NAMES')[['Figy Berry', 'Wiki Berry', 'Mago Berry', 'Aguav Berry', 'Iapapa Berry'].indexOf(berry)];
    if (!id) throw new Error(`battle: ${berry} confuses nobody`);
    return plainText(this.text(id));
  }
}

/**
 * A message as the battle prints it: the markup with its template slots filled with plain text (escaped);
 * {clear}, {scroll} and the other commands stay for the text printer.
 */
export function fill(markup: string, vars: readonly string[]): string {
  return printTextMarkup(filled(markup, vars));
}

const filled = (markup: string, vars: readonly string[]): TextToken[] =>
  fillVars(parseTextMarkup(markup), (n) => {
    const v = vars[n];
    if (v === undefined) throw new Error(`battle: text slot ${n} not set in "${markup}"`);
    return [{ kind: 'chars', value: v }];
  });

/** A name's markup (a stat or trainer class name) as plain text: its characters and line breaks. */
export function plainText(markup: string): string {
  return pages(markup, [])[0] ?? '';
}

/**
 * Markup → the pages the textbox shows once each is printed (two lines each, joined by \n): `{clear}` starts
 * a new page, `{scroll}` one that keeps the last line. Template slots are filled; other commands are dropped.
 */
export function pages(markup: string, vars: readonly string[]): string[] {
  const out: string[] = [];
  let lines = [''];
  const flush = (keep: boolean) => {
    if (lines.some((l) => l)) out.push(lines.join('\n'));
    lines = keep ? [lines[lines.length - 1]!, ''] : [''];
  };
  for (const t of filled(markup, vars)) {
    if (t.kind === 'chars') lines[lines.length - 1] += t.value;
    else if (t.kind === 'newline') lines.push('');
    else if (t.kind === 'clear') flush(false);
    else if (t.kind === 'scroll') flush(true);
  }
  flush(false);
  return out;
}
