/**
 * What a battle says for the lines a player meets once a match goes beyond plain attacks: healing, statuses that do not
 * take, held items, abilities and the moves that name two Pokémon (OPENSINNOH_NDS_ROM). Each of the first cases is one turn
 * against a one-move trainer; the others take several and look at the animations too. The expected lines are looked up by
 * the bank's names.
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData, type Pokemon } from '@opensinnoh/core';
import { dexOf, type BattleChoice, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { BattleText, pages, UNEVEN, type Who, type WhoPair } from '../messages.ts';
import { romBattle, romRecords, tell, type RomMon } from './rom-battle.ts';

const P = (s: string) => `platinum:${s}` as Id;

/** species, move, and what else matters: its level (50), held item, ability, HP and status; `seed`: the battle's. */
type Mon = [species: string, move: string, extra?: { level?: number; seed?: number; item?: string; ability?: string; hp?: number; status?: Pokemon['status'] }];
/** A line by its name, its slots (`own`, `foe`: the Pokémon's names; `ITEM_`, `MOVE_`, `ABILITY_`, `stat:`, `condition:` ids) and its side. */
type Line = [name: string, vars: string[], who?: Who | WhoPair];
type Case = [title: string, own: Mon, foe: Mon, lines: Line[], not?: Line[]];

const CASES: Case[] = [
  ['Recover', ['CHANSEY', 'SOFTBOILED', { hp: 20 }], ['MAGIKARP', 'SPLASH'], [['PokemonRegainedHealth', ['own'], 'Ally']]],
  ['Recover at full HP', ['MAGIKARP', 'SPLASH'], ['CHANSEY', 'SOFTBOILED'], [['PokemonsHPIsFull', ['foe'], 'Foe']], [['ButItFailed', []]]],
  ['Rest', ['SNORLAX', 'REST', { hp: 20 }], ['MAGIKARP', 'SPLASH'], [['PokemonWentToSleep', ['own'], 'Ally'], ['PokemonRegainedHealth', ['own'], 'Ally']]],
  ['Rest with a status', ['SNORLAX', 'REST', { hp: 20, status: 'burn' }], ['MAGIKARP', 'SPLASH'], [['PokemonSleptAndBecameHealthy', ['own'], 'Ally'], ['PokemonRegainedHealth', ['own'], 'Ally']]],
  ['paralysis twice', ['SNORLAX', 'SPLASH', { status: 'paralysis' }], ['JOLTEON', 'THUNDER_WAVE'], [['PokemonIsAlreadyParalyzed', ['own'], 'Ally']]],
  ['Limber', ['PERSIAN', 'SPLASH', { ability: 'LIMBER' }], ['JOLTEON', 'THUNDER_WAVE'], [['PokemonsAbilityPreventsParalysis', ['own', 'ABILITY_LIMBER'], 'Ally']]],
  ['Clear Body, and Intimidate on it', ['METANG', 'SPLASH'], ['GYARADOS', 'LEER'], [['PokemonsAbilitySuppressedPokemonsAbility', ['own', 'ABILITY_CLEAR_BODY', 'foe', 'ABILITY_INTIMIDATE'], 'AllyFoe'], ['PokemonsAbilityPreventsStatLoss', ['own', 'ABILITY_CLEAR_BODY'], 'Ally']]],
  ['Hyper Cutter', ['KRABBY', 'SPLASH', { ability: 'HYPER_CUTTER' }], ['MAGIKARP', 'GROWL'], [[UNEVEN.statKept.Ally, ['own', 'ABILITY_HYPER_CUTTER', 'stat:atk']]]],
  ['a held Flame Orb', ['SNORLAX', 'SPLASH', { item: 'FLAME_ORB' }], ['MAGIKARP', 'SPLASH'], [['PokemonGotABurnFromTheItem', ['own', 'ITEM_FLAME_ORB'], 'Ally']], [['PokemonWasBurned', ['own'], 'Ally']]],
  ['a held Toxic Orb', ['SNORLAX', 'SPLASH', { item: 'TOXIC_ORB' }], ['MAGIKARP', 'SPLASH'], [['PokemonWasBadlyPoisonedByTheItem', ['own', 'ITEM_TOXIC_ORB'], 'Ally']]],
  ['Focus Sash', ['PIDGEY', 'SPLASH', { level: 5, item: 'FOCUS_SASH' }], ['JOLTEON', 'THUNDERBOLT'], [['ItsSuperEffective', []], ['PokemonHungOnUsingItsItem', ['own', 'ITEM_FOCUS_SASH'], 'Ally']]],
  ['White Herb', ['SNORLAX', 'SPLASH', { item: 'WHITE_HERB' }], ['MAGIKARP', 'GROWL'], [['PokemonRestoredItsStatusUsingItsItem', ['own', 'ITEM_WHITE_HERB'], 'Ally']]],
  ['Power Herb', ['SNORLAX', 'SOLAR_BEAM', { item: 'POWER_HERB' }], ['BLISSEY', 'SPLASH'], [['PokemonBecameFullyChargedDueToItsItem', ['own', 'ITEM_POWER_HERB'], 'Ally']]],
  ['Liechi Berry', ['SNORLAX', 'SPLASH', { hp: 30, item: 'LIECHI_BERRY' }], ['MAGIKARP', 'SPLASH'], [['TheItemRaisedPokemonsStat', ['own', 'ITEM_LIECHI_BERRY', 'stat:atk'], 'Ally']], [['PokemonsStatRose', ['own', 'stat:atk'], 'Ally']]],
  ['Persim Berry', ['SNORLAX', 'SPLASH', { item: 'PERSIM_BERRY' }], ['GOLBAT', 'CONFUSE_RAY'], [['PokemonsItemSnappedItOutOfConfusion', ['own', 'ITEM_PERSIM_BERRY'], 'Ally']]],
  ['a berry against a super-effective hit', ['GYARADOS', 'SPLASH', { item: 'WACAN_BERRY' }], ['JOLTEON', 'THUNDERBOLT', { level: 10 }], [['TheItemWeakenedMovesPower', ['ITEM_WACAN_BERRY', 'MOVE_THUNDERBOLT']]]],
  ['Thief', ['RATTATA', 'THIEF'], ['SNORLAX', 'SPLASH', { item: 'LEFTOVERS' }], [['PokemonStolePokemonsItem', ['own', 'foe', 'ITEM_LEFTOVERS'], 'AllyFoe']]],
  ['Knock Off', ['SNORLAX', 'SPLASH', { item: 'LEFTOVERS' }], ['RATTATA', 'KNOCK_OFF'], [['PokemonKnockedOffPokemonsItem', ['foe', 'own', 'ITEM_LEFTOVERS'], 'FoeAlly']]],
  ['Bug Bite', ['SNORLAX', 'SPLASH', { item: 'CHERI_BERRY' }], ['RATTATA', 'BUG_BITE'], [['PokemonStoleAndAteItsFoesItem', ['foe', 'ITEM_CHERI_BERRY'], 'Foe']]],
  ['Fling', ['SNORLAX', 'FLING', { item: 'IRON_BALL' }], ['BLISSEY', 'SPLASH'], [['PokemonFlungItsItem', ['own', 'ITEM_IRON_BALL'], 'Ally']]],
  ['Trick', ['ALAKAZAM', 'TRICK', { item: 'CHOICE_BAND' }], ['BLISSEY', 'SPLASH'], [['PokemonSwitchedItemsWithItsTarget', ['own'], 'Ally'], ['PokemonObtainedOneItem', ['foe', 'ITEM_CHOICE_BAND'], 'Foe']]],
  ['Destiny Bond', ['GENGAR', 'DESTINY_BOND', { hp: 1 }], ['SLOWBRO', 'SURF'], [['PokemonIsTryingToTakeItsFoeWithIt', ['own'], 'Ally'], ['PokemonTookPokemonDownWithIt', ['own', 'foe'], 'AllyFoe'], ['PokemonFainted', ['foe'], 'Foe']]],
  ['Grudge', ['GENGAR', 'GRUDGE', { hp: 1 }], ['SLOWBRO', 'SURF'], [['PokemonsMoveLostAllItsPPDueToTheGrudge', ['foe', 'MOVE_SURF'], 'Foe']]],
  ['Brick Break on a screen', ['SHUCKLE', 'BRICK_BREAK'], ['ELECTRODE', 'REFLECT'], [['ItShatteredTheBarrier', []]], [['TheFoesMoveEffectWoreOff', ['MOVE_REFLECT']]]],
  ['Rapid Spin', ['SHUCKLE', 'RAPID_SPIN'], ['ELECTRODE', 'SPIKES'], [['PokemonBlewAwayHazards', ['own', 'MOVE_SPIKES'], 'Ally']]],
  ['Defog on a screen', ['SHUCKLE', 'DEFOG'], ['ELECTRODE', 'LIGHT_SCREEN'], [['PokemonBlewAwayMove', ['own', 'MOVE_LIGHT_SCREEN'], 'Ally']], [['TheFoesMoveEffectWoreOff', ['MOVE_LIGHT_SCREEN']]]],
  ['Substitute without the HP', ['SNORLAX', 'SUBSTITUTE', { hp: 3 }], ['MAGIKARP', 'SPLASH'], [['ItWasTooWeakToMakeASubstitute', []]]],
  ['Snatch', ['WEAVILE', 'SNATCH'], ['SNORLAX', 'SWORDS_DANCE'], [['PokemonWaitsForATargetToMakeAMove', ['own'], 'Ally'], ['PokemonSnatchedPokemonsMove', ['own', 'foe'], 'AllyFoe']]],
  ['Mimic', ['SHUCKLE', 'MIMIC'], ['ELECTRODE', 'SWIFT'], [[UNEVEN.learned.Ally, ['own', 'MOVE_SWIFT']]]],
  ['Dream Eater', ['SNORLAX', 'SPLASH', { status: 'sleep' }], ['GENGAR', 'DREAM_EATER', { level: 10 }], [['PokemonsDreamWasEaten', ['own'], 'Ally']]],
  ['Absorb at full HP', ['TANGELA', 'ABSORB'], ['MAGIKARP', 'SPLASH'], [['PokemonHadItsEnergyDrained', ['foe'], 'Foe']]],
  ['Nightmare', ['SNORLAX', 'SPLASH', { status: 'sleep' }], ['GENGAR', 'NIGHTMARE'], [['PokemonBeganHavingANightmare', ['own'], 'Ally'], ['PokemonIsLockedInANightmare', ['own'], 'Ally']]],
  ['a one-hit KO on a higher level', ['SNORLAX', 'SPLASH', { level: 60 }], ['RHYDON', 'HORN_DRILL', { level: 20 }], [['PokemonIsUnaffected', ['own'], 'Ally']]],
  ['a one-hit KO on Sturdy', ['SHIELDON', 'SPLASH', { ability: 'STURDY' }], ['KINGLER', 'GUILLOTINE', { level: 20 }], [['PokemonWasProtectedByAbility', ['own', 'ABILITY_STURDY'], 'Ally']]],
  ['Gravity on a flying Pokémon', ['SNORLAX', 'GRAVITY'], ['PIDGEY', 'SPLASH'], [['PokemonCouldntStayAirborneBecauseOfGravity', ['foe'], 'Foe']]],
  ['Magnet Rise against a Ground move', ['MAGNEZONE', 'MAGNET_RISE'], ['SHUCKLE', 'EARTHQUAKE'], [['PokemonLevitatedOnElectromagnetism', ['own'], 'Ally'], ['PokemonEvadesGroundMovesWithAbility', ['own', 'MOVE_MAGNET_RISE'], 'Ally']], [['ItDoesntAffectPokemon', ['own'], 'Ally']]],
  ['a Ground move at a flying Pokémon', ['PIDGEOT', 'SPLASH'], ['SHUCKLE', 'EARTHQUAKE'], [['ItDoesntAffectPokemon', ['own'], 'Ally']]],
  ['Fly out of reach', ['JOLTEON', 'TACKLE'], ['NINJASK', 'FLY'], [['PokemonFlewUpHigh', ['foe'], 'Foe'], ['PokemonAvoidedTheAttack', ['foe'], 'Foe']]],
  ['a spread move that misses', ['JOLTEON', 'BLIZZARD', { seed: 2 }], ['SHUCKLE', 'SPLASH'], [['PokemonAvoidedTheAttack', ['foe'], 'Foe']]],
  ['a single move that misses', ['JOLTEON', 'ZAP_CANNON', { seed: 2 }], ['SHUCKLE', 'SPLASH'], [[UNEVEN.missed.Ally, ['own']]]],
  ['Fire Fang through Wonder Guard', ['SHEDINJA', 'SPLASH', { ability: 'WONDER_GUARD' }], ['LUXRAY', 'FIRE_FANG', { seed: 1 }], [['ItsSuperEffective', []], ['PokemonFainted', ['own'], 'Ally']]],
  ['a disliked berry', ['SNORLAX', 'SPLASH', { hp: 60, item: 'IAPAPA_BERRY' }], ['MAGIKARP', 'SPLASH'], [['PokemonRestoredItsHealthUsingItsItem', ['own', 'ITEM_IAPAPA_BERRY'], 'Ally'], ['ForPokemonTheItemWasFlavor', ['ITEM_IAPAPA_BERRY', 'own', 'flavor:Iapapa Berry'], 'Ally'], ['PokemonBecameConfused', ['own'], 'Ally']]],
  ['a berry of another flavour', ['SNORLAX', 'SPLASH', { hp: 60, item: 'FIGY_BERRY' }], ['MAGIKARP', 'SPLASH'], [['PokemonRestoredItsHealthUsingItsItem', ['own', 'ITEM_FIGY_BERRY'], 'Ally']], [['PokemonBecameConfused', ['own'], 'Ally']]],
  ['Download', ['PORYGON2', 'SPLASH', { ability: 'DOWNLOAD' }], ['MAGIKARP', 'SPLASH'], [['PokemonsAbilityRaisedItsStat', ['own', 'ABILITY_DOWNLOAD', 'stat:spa'], 'Ally']]],
];

describe.skipIf(!ROM)('battle lines beyond plain attacks (OPENSINNOH_NDS_ROM)', () => {
  let loaded: { reg: Registries; text: BattleText } | null = null;
  const load = () => {
    if (loaded) return loaded;
    const reg = loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries;
    return (loaded = { reg, text: new BattleText(reg) });
  };

  it.each(CASES)('%s', (_, own, foe, lines, not = []) => {
    const { reg, text } = load();
    const dex = dexOf(reg);
    const [species, move, extra = {}] = own;
    const p = createTrainerPokemon(dex, { species: P(`SPECIES_${species}`), level: extra.level ?? 50, ivs: 31, pid: 1, otId: 1, moves: [P(`MOVE_${move}`)] }, 'Lucas', P('ITEM_POKE_BALL'));
    if (extra.item) p.heldItem = P(`ITEM_${extra.item}`);
    if (extra.ability) p.ability = P(`ABILITY_${extra.ability}`);
    if (extra.hp) p.hp = extra.hp;
    if (extra.status) p.status = extra.status;
    const spare = createTrainerPokemon(dex, { species: P('SPECIES_BIDOOF'), level: 5, ivs: 31, pid: 1, otId: 1, moves: [P('MOVE_SPLASH')] }, 'Lucas', P('ITEM_POKE_BALL'));
    const base = [...reg.trainers.values()].find((t) => t.party.length && !t.items.length)!;
    const id = P('TRAINER_TEST');
    const foeMon = { ...base.party[0]!, species: P(`SPECIES_${foe[0]}`), form: 0, level: foe[2]?.level ?? 50, moves: [P(`MOVE_${foe[1]}`)], item: foe[2]?.item ? P(`ITEM_${foe[2].item}`) : undefined };
    const trainers = new Map(reg.trainers).set(id, { ...base, id, double: false, party: [foeMon, { ...foeMon, species: P('SPECIES_BIDOOF'), level: 5, moves: [P('MOVE_SPLASH')] }] } as Trainer);
    const log = new CountingStubLog(() => {});
    const b = createBattle(
      { kind: 'trainer', trainers: [id], wild: [], background: null, terrain: null, time: 'day' },
      { registries: { ...reg, trainers } as Registries, party: [p, spare], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: extra.seed ?? 5, textSpeed: 1, log },
    );
    const said: string[] = [];
    let commands = 0;
    for (let t = 0; t < 60_000 && !b.done(); t++) {
      const prompt = b.view().prompt;
      if (prompt?.kind === 'command') {
        if (commands++) break;
        b.choose({ kind: 'move', slot: 0 });
      } else if (prompt) break;
      b.step({ held: [], pressed: t % 2 ? [] : ['a'], touch: null });
      const m = b.view().message;
      if (m?.done && said.at(-1) !== m.text) said.push(m.text);
    }
    const slot = (v: string) =>
      v === 'own' ? reg.species.get(P(`SPECIES_${species}`))!.name
      : v === 'foe' ? reg.species.get(P(`SPECIES_${foe[0]}`))!.name
      : v.startsWith('stat:') ? text.stat(v.slice(5))
      : v.startsWith('flavor:') ? text.flavor(v.slice(7))
      : (reg.items.get(P(v)) ?? reg.moves.get(P(v)) ?? reg.abilities.get(P(v)))!.name;
    const expected = ([name, vars, who]: Line) => pages(text.get(name, vars.map(slot), who), []);
    // In order, each after the one before it.
    let at = 0;
    for (const line of lines) {
      for (const page of expected(line)) {
        const found = said.indexOf(page, at);
        expect(found, `${line[0]} in ${JSON.stringify(said)}`).toBeGreaterThanOrEqual(0);
        at = found + 1;
      }
    }
    for (const line of not) expect(said).not.toEqual(expect.arrayContaining(expected(line)));
    expect(log.report().filter((s) => s.key.startsWith('battle:protocol')).map((s) => s.key)).toEqual([]);
  }, 60_000);
});

/** What a turn shows: a move's animation as `*MOVE battler`, "X used Y!" as `used`, or a line. */
type Told = string | Line;
type Turns = { wild?: true; double?: true; seed?: number; turns: BattleChoice[]; told: Told[]; foe: RomMon | RomMon[]; own: RomMon | RomMon[] };
const m = (slot = 0, target?: number): BattleChoice => ({ kind: 'move', slot, ...(target === undefined ? {} : { target }) });
const times = (n: number, ...choices: BattleChoice[]): BattleChoice[] => Array.from({ length: n }, () => choices).flat();
const leave: BattleChoice = { kind: 'switch', slot: 1 };
const used = (who: 'own' | 'foe' | 'ally', move: string): Line => ['used', [who, move]];
const FOE: RomMon = { species: 'SHUCKLE' };

/** `told`: what the last turn (with no turns, the opening) shows from its first entry on, nothing in between. */
const TURNS: Record<string, Turns> = {
  'confusion twice': { own: { species: 'JOLTEON', moves: ['CONFUSE_RAY'] }, foe: FOE, turns: [m(), m()], told: [used('own', 'CONFUSE_RAY'), ['PokemonIsAlreadyConfused', ['foe'], 'Foe']] },
  'confusion twice, in the wild': { wild: true, own: { species: 'JOLTEON', moves: ['CONFUSE_RAY'] }, foe: FOE, turns: [m(), m()], told: [used('own', 'CONFUSE_RAY'), ['PokemonIsAlreadyConfused', ['foe'], 'Wild']] },
  'confusion twice, on the player': { own: { species: 'SHUCKLE' }, foe: { species: 'JOLTEON', moves: ['CONFUSE_RAY'] }, turns: [m(), m()], told: [used('foe', 'CONFUSE_RAY'), ['PokemonIsAlreadyConfused', ['own'], 'Ally']] },
  'Leech Seed twice': { own: { species: 'JOLTEON', moves: ['LEECH_SEED'] }, foe: FOE, turns: [m(), m()], told: [used('own', 'LEECH_SEED'), ['PokemonEvadedTheAttack', ['foe'], 'Foe']] },
  'Leech Seed that misses': { wild: true, own: { species: 'JOLTEON', moves: ['SPLASH', 'LEECH_SEED'] }, foe: { species: 'SHUCKLE', moves: ['DOUBLE_TEAM'] }, turns: [...times(4, m()), m(1)], told: [used('own', 'LEECH_SEED'), ['PokemonEvadedTheAttack', ['foe'], 'Wild']] },
  'Bulk Up with nothing left to raise': { own: { species: 'JOLTEON', moves: ['BULK_UP'] }, foe: FOE, turns: times(7, m()), told: [used('own', 'BULK_UP'), ['PokemonsStatsWontGoAnyHigher', ['own'], 'Ally'], used('foe', 'SPLASH')] },
  'Bulk Up with Attack at its top': { own: { species: 'JOLTEON', moves: ['BULK_UP', 'SWORDS_DANCE'] }, foe: FOE, turns: [...times(3, m(1)), m()], told: [used('own', 'BULK_UP'), '*BULK_UP 0', ['PokemonsStatRose', ['own', 'stat:def'], 'Ally'], used('foe', 'SPLASH')] },
  'Tickle with nothing left to lower': { own: { species: 'JOLTEON', moves: ['TICKLE'] }, foe: FOE, turns: times(7, m()), told: [used('own', 'TICKLE'), ['PokemonsStatsWontGoAnyLower', ['foe'], 'Foe'], used('foe', 'SPLASH')] },
  'one stat at its top': { own: { species: 'JOLTEON', moves: ['SWORDS_DANCE'] }, foe: FOE, turns: times(4, m()), told: [used('own', 'SWORDS_DANCE'), ['PokemonsStatWontGoHigher', ['own', 'stat:atk'], 'Ally']] },
  'Swagger at the top of Attack': { own: { species: 'SHUCKLE', moves: ['SPLASH', 'SWAGGER'] }, foe: { species: 'JOLTEON', moves: ['SWORDS_DANCE'] }, turns: [...times(3, m()), m(1)], told: [used('own', 'SWAGGER'), '*SWAGGER 0', ['PokemonBecameConfused', ['foe'], 'Foe']] },
  'a fourth Stockpile': { own: { species: 'JOLTEON', moves: ['STOCKPILE'] }, foe: FOE, turns: times(4, m()), told: [used('own', 'STOCKPILE'), ['PokemonCantStockpileAnyMore', ['own'], 'Ally']] },
  'Spit Up of nothing': { own: { species: 'JOLTEON', moves: ['SPIT_UP'] }, foe: FOE, turns: [m()], told: [used('own', 'SPIT_UP'), ['ButItFailedToSpitUpAThing', []]] },
  'Swallow of nothing': { own: { species: 'JOLTEON', moves: ['SWALLOW'] }, foe: FOE, turns: [m()], told: [used('own', 'SWALLOW'), ['ButItFailedToSwallowAThing', []]] },
  'Spit Up': { own: { species: 'JOLTEON', moves: ['STOCKPILE', 'SPIT_UP'] }, foe: FOE, turns: [m(), m(1)], told: [used('own', 'SPIT_UP'), '*SPIT_UP 0', ['ItsNotVeryEffective', []], ['PokemonsStockpiledEffectWoreOff', ['own'], 'Ally'], used('foe', 'SPLASH')] },
  'Swallow at full HP': { own: { species: 'JOLTEON', moves: ['STOCKPILE', 'SWALLOW'] }, foe: FOE, turns: [m(), m(1)], told: [used('own', 'SWALLOW'), ['PokemonsHPIsFull', ['own'], 'Ally'], ['PokemonsStockpiledEffectWoreOff', ['own'], 'Ally'], used('foe', 'SPLASH')] },
  'Dream Eater on one awake': { own: { species: 'GENGAR', moves: ['DREAM_EATER'] }, foe: FOE, turns: [m()], told: [used('own', 'DREAM_EATER'), ['PokemonWasntAffected', ['foe'], 'Foe']] },
  'Mirror Move of nothing': { own: { species: 'JOLTEON', moves: ['MIRROR_MOVE'] }, foe: FOE, turns: [m()], told: [used('own', 'MIRROR_MOVE'), ['MirrorMoveFailed', []]] },
  'Attract without a gender': { own: { species: 'JOLTEON', moves: ['ATTRACT'] }, foe: { species: 'MAGNEZONE' }, turns: [m()], told: [used('own', 'ATTRACT'), ['ButItFailed', []]] },
  'Captivate without a gender': { own: { species: 'JOLTEON', moves: ['CAPTIVATE'] }, foe: { species: 'MAGNEZONE' }, turns: [m()], told: [used('own', 'CAPTIVATE'), ['ItFailedToAffectPokemon', ['foe'], 'Foe']] },
  'Oblivious against Attract': { own: { species: 'SLOWBRO', ability: 'OBLIVIOUS' }, foe: { species: 'JOLTEON', moves: ['ATTRACT'] }, turns: [m()], told: [used('foe', 'ATTRACT'), ['PokemonsAbilityPreventsRomance', ['own', 'ABILITY_OBLIVIOUS'], 'Ally']] },
  'Oblivious against Captivate': { own: { species: 'SLOWBRO', ability: 'OBLIVIOUS' }, foe: { species: 'JOLTEON', moves: ['CAPTIVATE'] }, turns: [m()], told: [used('foe', 'CAPTIVATE'), ['PokemonsAbilityMadeMoveIneffective', ['own', 'ABILITY_OBLIVIOUS', 'MOVE_CAPTIVATE'], 'Ally']] },
  'Memento into a substitute': { own: { species: 'SHUCKLE', moves: ['MEMENTO'] }, foe: { species: 'ELECTRODE', moves: ['SUBSTITUTE'] }, turns: [m()], told: [used('own', 'MEMENTO'), '*MEMENTO 0', ['ButItHadNoEffect', []]] },
  'High Jump Kick at a Ghost': { own: { species: 'HITMONLEE', moves: ['HI_JUMP_KICK'] }, foe: { species: 'GENGAR' }, turns: [m()], told: [used('own', 'HI_JUMP_KICK'), ['ItDoesntAffectPokemon', ['foe'], 'Foe'], ['PokemonKeptGoingAndCrashed', ['own'], 'Ally']] },
  'Jump Kick into Protect, in the wild': { wild: true, own: { species: 'HITMONLEE', moves: ['JUMP_KICK'] }, foe: { species: 'SHUCKLE', moves: ['PROTECT'] }, turns: [m()], told: [used('own', 'JUMP_KICK'), ['PokemonProtectedItself', ['foe'], 'Wild'], ['PokemonKeptGoingAndCrashed', ['own'], 'Ally']] },
  'Trick Room': { own: { species: 'JOLTEON', moves: ['TRICK_ROOM'] }, foe: FOE, turns: [m()], told: [used('own', 'TRICK_ROOM'), '*TRICK_ROOM 0', ['PokemonTwistedTheDimensions', ['own'], 'Ally']] },
  'Trick Room again': { own: { species: 'JOLTEON', moves: ['TRICK_ROOM'] }, foe: FOE, turns: [m(), m()], told: [used('own', 'TRICK_ROOM'), '*TRICK_ROOM 0', ['PokemonRestoredTheTwistedDimensions', ['own'], 'Ally']] },
  'Magic Coat': { own: { species: 'JOLTEON', moves: ['MAGIC_COAT'] }, foe: { species: 'SHUCKLE', moves: ['THUNDER_WAVE'] }, turns: [m()], told: [used('foe', 'THUNDER_WAVE'), ['PokemonsMoveWasBouncedBackByMagicCoat', ['foe', 'MOVE_THUNDER_WAVE'], 'Foe'], '*THUNDER_WAVE 0', ['PokemonIsParalyzedItMayBeUnableToMove', ['foe'], 'Foe']] },
  'Nature Power': { own: { species: 'JOLTEON', moves: ['NATURE_POWER'] }, foe: FOE, turns: [m()], told: [used('own', 'NATURE_POWER'), '*NATURE_POWER 0', ['MoveTurnedIntoMove', ['MOVE_NATURE_POWER', 'MOVE_TRI_ATTACK']], '*TRI_ATTACK 0'] },
  'Rapid Spin': { wild: true, own: { species: 'SHUCKLE', moves: ['SPLASH', 'RAPID_SPIN'] }, foe: { species: 'JOLTEON', moves: ['WRAP'] }, turns: [m(1)], told: [used('own', 'RAPID_SPIN'), '*RAPID_SPIN 0', ['PokemonGotFreeOfPokemonsMove', ['own', 'foe', 'MOVE_WRAP'], 'AllyWild']] },
  'Rapid Spin from the partner': { double: true, own: [{ species: 'SHUCKLE', moves: ['SPLASH', 'RAPID_SPIN'] }, { species: 'JOLTEON', moves: ['WRAP'] }], foe: [FOE, FOE], turns: [m(1, 1), m(0, 0)], told: [used('own', 'RAPID_SPIN'), '*RAPID_SPIN 0', ['ItsNotVeryEffective', []], ['PokemonGotFreeOfPokemonsMove', ['own', 'ally', 'MOVE_WRAP'], 'AllyAlly']] },
  'Rage': { own: { species: 'JOLTEON', moves: ['RAGE'] }, foe: { species: 'SHUCKLE', moves: ['TACKLE'] }, turns: [m()], told: ['*TACKLE 1', ['PokemonsRageIsBuilding', ['own'], 'Ally']] },
  'Solar Power': { own: { species: 'CHARIZARD', ability: 'SOLAR_POWER' }, foe: { species: 'SHUCKLE', moves: ['SUNNY_DAY'] }, turns: [m()], told: [['PokemonLostSomeHPBecauseOfItsAbility', ['own', 'ABILITY_SOLAR_POWER'], 'Ally']] },
  'Color Change': { own: { species: 'KECLEON', ability: 'COLOR_CHANGE' }, foe: { species: 'JOLTEON', moves: ['THUNDERBOLT'] }, turns: [m()], told: ['*THUNDERBOLT 1', ['PokemonsAbilityMadeItType', ['own', 'ABILITY_COLOR_CHANGE', 'type:ELECTRIC'], 'Ally']] },
  'Damp': { own: { species: 'QUAGSIRE', ability: 'DAMP' }, foe: { species: 'ELECTRODE', moves: ['SELFDESTRUCT'] }, turns: [m()], told: [used('foe', 'SELFDESTRUCT'), ['PokemonsAbilityPreventsPokemonFromUsingMove', ['own', 'ABILITY_DAMP', 'foe', 'MOVE_SELFDESTRUCT'], 'AllyFoe']] },
  'Trick': { own: { species: 'ALAKAZAM', moves: ['TRICK'], item: 'CHOICE_BAND' }, foe: { species: 'SHUCKLE', item: 'LEFTOVERS' }, turns: [m()], told: [used('own', 'TRICK'), '*TRICK 0', ['PokemonSwitchedItemsWithItsTarget', ['own'], 'Ally'], ['PokemonObtainedOneItem', ['own', 'ITEM_LEFTOVERS'], 'Ally'], ['PokemonObtainedOneItem', ['foe', 'ITEM_CHOICE_BAND'], 'Foe']] },
  'Trick against Sticky Hold': { own: { species: 'ALAKAZAM', moves: ['TRICK'], item: 'CHOICE_BAND' }, foe: { species: 'SHELLOS' }, turns: [m()], told: [used('own', 'TRICK'), ['PokemonsAbilityMadeMoveIneffective', ['foe', 'ABILITY_STICKY_HOLD', 'MOVE_TRICK'], 'Foe']] },
  'a foe’s Trick against Sticky Hold': { own: { species: 'MUK', ability: 'STICKY_HOLD' }, foe: { species: 'ALAKAZAM', moves: ['TRICK'], item: 'CHOICE_BAND' }, turns: [m()], told: [used('foe', 'TRICK'), ['ButItFailed', []]] },
  ...Object.fromEntries(['MOONLIGHT', 'MORNING_SUN', 'SYNTHESIS'].map((move) => [`${move} at full HP`, { own: { species: 'JOLTEON', moves: [move] }, foe: FOE, turns: [m()], told: [used('own', move), ['PokemonsHPIsFull', ['own'], 'Ally'], used('foe', 'SPLASH')] } satisfies Turns])),
  'a Wish at full HP': { own: { species: 'JOLTEON', moves: ['WISH', 'SPLASH'] }, foe: FOE, turns: [m(), m(1)], told: [['PokemonsWishCameTrue', ['own'], 'Ally'], ['PokemonsHPIsFull', ['own'], 'Ally']] },
  'a Wish under Heal Block': { own: { species: 'JOLTEON', hp: 20, moves: ['WISH', 'SPLASH'] }, foe: { species: 'SHUCKLE', moves: ['HEAL_BLOCK'] }, turns: [m(), m(1)], told: [['PokemonsWishCameTrue', ['own'], 'Ally'], ['PokemonWasPreventedFromHealingDueToMove', ['own', 'MOVE_HEAL_BLOCK'], 'Ally']] },
  'a Wish that heals': { own: { species: 'JOLTEON', hp: 20, moves: ['WISH', 'SPLASH'] }, foe: FOE, turns: [m(), m(1)], told: [['PokemonsWishCameTrue', ['own'], 'Ally'], ['PokemonRegainedHealth', ['own'], 'Ally']] },
  'Fling': { own: { species: 'JOLTEON', moves: ['FLING'], item: 'FLAME_ORB' }, foe: FOE, turns: [m()], told: [used('own', 'FLING'), ['PokemonFlungItsItem', ['own', 'ITEM_FLAME_ORB'], 'Ally'], '*FLING 0', ['PokemonWasBurned', ['foe'], 'Foe']] },
  'Fling into Protect': { own: { species: 'SHUCKLE', moves: ['FLING'], item: 'NUGGET' }, foe: { species: 'NINJASK', moves: ['PROTECT'] }, turns: [m()], told: [used('own', 'FLING'), ['PokemonFlungItsItem', ['own', 'ITEM_NUGGET'], 'Ally'], ['PokemonProtectedItself', ['foe'], 'Foe']] },
  'a Lum Berry for one status': { own: { species: 'SHUCKLE', item: 'LUM_BERRY' }, foe: { species: 'JOLTEON', moves: ['THUNDER_WAVE'] }, turns: [m()], told: [['PokemonsItemCuredItsParalysis', ['own', 'ITEM_LUM_BERRY'], 'Ally']] },
  'a Lum Berry for confusion': { own: { species: 'SHUCKLE', item: 'LUM_BERRY' }, foe: { species: 'JOLTEON', moves: ['CONFUSE_RAY'] }, turns: [m()], told: [['PokemonsItemSnappedItOutOfConfusion', ['own', 'ITEM_LUM_BERRY'], 'Ally'], used('own', 'SPLASH')] },
  'two stages with one left': { own: { species: 'JOLTEON', moves: ['HOWL', 'SWORDS_DANCE'] }, foe: FOE, turns: [m(), m(1), m(1), m(1)], told: [used('own', 'SWORDS_DANCE'), '*SWORDS_DANCE 0', ['PokemonsStatSharplyRose', ['own', 'stat:atk'], 'Ally']] },
  'two stages down with one left': { own: { species: 'JOLTEON', moves: ['LEER', 'SCREECH'] }, foe: FOE, seed: 1, turns: [m(), m(1), m(1), m(1)], told: [['PokemonsStatHarshlyFell', ['foe', 'stat:def'], 'Foe']] },
  ...Object.fromEntries(([['THUNDER_WAVE', 'PokemonsAbilityPreventsParalysis'], ['TOXIC', 'PokemonsAbilityPreventsPoisoning'], ['WILL_O_WISP', 'PokemonsAbilityPreventsBurns'], ['SPORE', 'PokemonStayedAwakeBecauseOfItsAbility']] as const).map(([move, text]) => [`${move} on Leaf Guard in the sun`, { own: { species: 'LEAFEON', moves: ['SUNNY_DAY', 'SPLASH'], ability: 'LEAF_GUARD' }, foe: { species: 'SHUCKLE', moves: [move] }, seed: 2, turns: [m()], told: [used('foe', move), [text, ['own', 'ABILITY_LEAF_GUARD'], 'Ally']] } satisfies Turns])),
  'an uproar wakes a sleeper at its own turn': { own: { species: 'SHUCKLE', status: 'sleep' }, foe: { species: 'JOLTEON', moves: ['UPROAR'] }, turns: [m()], told: [['PokemonCausedAnUproar', ['foe'], 'Foe'], [UNEVEN.uproarWoke.Ally, ['own']], used('own', 'SPLASH')] },
  'an uproar wakes one that has slept its turn away': { own: { species: 'JOLTEON', status: 'sleep' }, foe: { species: 'SNORLAX', moves: ['UPROAR'] }, turns: [m()], told: [['PokemonCausedAnUproar', ['foe'], 'Foe'], [UNEVEN.uproarWoke.Ally, ['own']], ['PokemonIsMakingAnUproar', ['foe'], 'Foe']] },
  'Pursuit': { own: [{ species: 'SNORLAX' }, { species: 'BIDOOF' }], foe: { species: 'JOLTEON', moves: ['PURSUIT'] }, turns: [leave], told: [['PokemonSwitchOutComeBack', ['own']], used('foe', 'PURSUIT'), '*PURSUIT 1', ['GoPokemon', ['ally']]] },
  'Pursuit of a trainer\'s': { own: { species: 'SHEDINJA', ability: 'WONDER_GUARD', moves: ['PURSUIT'] }, foe: [{ species: 'SHUCKLE', moves: ['TACKLE'] }, { species: 'MAGMAR', moves: ['FLAMETHROWER'] }], turns: [m()], told: [['TrWithdrewPokemon', ['class', 'trainer', 'foe']], used('own', 'PURSUIT'), '*PURSUIT 0', ['TrSentOutPokemon', ['class', 'trainer', 'foe2']]] },
  'Pursuit that fells': { own: [{ species: 'JOLTEON', hp: 3 }, { species: 'SNORLAX' }], foe: { species: 'SNORLAX', moves: ['PURSUIT'] }, turns: [leave], told: [['PokemonSwitchOutComeBack', ['own']], used('foe', 'PURSUIT'), '*PURSUIT 1', ['PokemonFainted', ['own'], 'Ally'], ['GoPokemon', ['ally']]] },
  'Safeguard': { own: { species: 'SHUCKLE', moves: ['THUNDER_WAVE'] }, foe: { species: 'NINJASK', moves: ['SAFEGUARD'] }, turns: [m()], told: [used('own', 'THUNDER_WAVE'), ['PokemonIsProtectedBySafeguard', ['foe'], 'Foe']] },
  'Swagger into Safeguard': { own: { species: 'SHUCKLE', moves: ['SWAGGER'] }, foe: { species: 'NINJASK', moves: ['SAFEGUARD'] }, turns: [m()], told: [used('own', 'SWAGGER'), '*SWAGGER 0', ['PokemonsStatSharplyRose', ['foe', 'stat:atk'], 'Foe'], ['PokemonIsProtectedBySafeguard', ['foe'], 'Foe']] },
  'Mist': { own: { species: 'SHUCKLE', moves: ['GROWL'] }, foe: { species: 'NINJASK', moves: ['MIST'] }, turns: [m()], told: [used('own', 'GROWL'), ['PokemonIsProtectedByMist', ['foe'], 'Foe']] },
  'Suction Cups against Roar': { own: { species: 'JOLTEON', moves: ['ROAR'] }, foe: [{ species: 'LILEEP' }, FOE], turns: [m()], told: [used('own', 'ROAR'), ['PokemonAnchorsItselfWithAbility', ['foe', 'ABILITY_SUCTION_CUPS'], 'Foe']] },
  'Motor Drive': { own: { species: 'ELECTIVIRE', ability: 'MOTOR_DRIVE' }, foe: { species: 'JOLTEON', moves: ['THUNDERBOLT'] }, turns: [m()], told: [used('foe', 'THUNDERBOLT'), ['PokemonsAbilityRaisedItsStat', ['own', 'ABILITY_MOTOR_DRIVE', 'stat:spe'], 'Ally']] },
  'a spread move that one target absorbs': { double: true, own: [{ species: 'JOLTEON', moves: ['SURF'] }, { species: 'VAPOREON', ability: 'WATER_ABSORB', hp: 60 }], foe: [FOE, FOE], turns: [m(), m()], told: [used('own', 'SURF'), ['PokemonRestoredHPUsingItsAbility', ['ally', 'ABILITY_WATER_ABSORB'], 'Ally'], '*SURF 0'] },
  'Yawn on Vital Spirit': { own: { species: 'VIGOROTH', ability: 'VITAL_SPIRIT' }, foe: { species: 'JOLTEON', moves: ['YAWN'] }, turns: [m()], told: [used('foe', 'YAWN'), ['PokemonsAbilityMadeItIneffective', ['own', 'ABILITY_VITAL_SPIRIT'], 'Ally']] },
  'Fake Out on Inner Focus': { own: { species: 'LUCARIO', ability: 'INNER_FOCUS' }, foe: { species: 'JOLTEON', moves: ['FAKE_OUT'] }, turns: [m()], told: ['*FAKE_OUT 1', ['ItsNotVeryEffective', []], ['PokemonWontFlinchBecauseOfItsAbility', ['own', 'ABILITY_INNER_FOCUS'], 'Ally']] },
  'Forewarn of a move without power': { own: { species: 'DROWZEE', ability: 'FOREWARN' }, foe: { species: 'SHUCKLE', moves: ['GROWL'] }, turns: [], told: [['PokemonsAbilityAlertedItToMove', ['own', 'ABILITY_FOREWARN', 'MOVE_GROWL'], 'Ally']] },
};

describe.skipIf(!ROM)('battle lines over several turns, and the animations between them (OPENSINNOH_NDS_ROM)', () => {
  it.each(Object.entries(TURNS))('%s', (_, c) => {
    const { reg, text } = romRecords();
    const own = [c.own].flat();
    const foe = [c.foe].flat();
    const log = new CountingStubLog(() => {});
    const b = romBattle(own, foe, { ...(c.wild ? { wild: true } : {}), ...(c.double ? { double: true } : {}), deps: { log, seed: c.seed ?? 5 } });
    const shown: string[] = [];
    const host = b as unknown as { playAnim: (record: unknown, label: string, user: { id: number }, ...rest: unknown[]) => Generator<void> };
    const playAnim = host.playAnim.bind(b);
    host.playAnim = function* (record, label, user, ...rest) {
      if (label.includes('MOVE_')) shown.push(`*${label.replace('platinum:MOVE_', '')} ${user.id}`);
      yield* playAnim(record, label, user, ...rest);
    };
    // A message stays while the animation after it plays.
    let last = '';
    const watch = () => {
      const now = b.view().message;
      if (now?.done && last !== now.text) shown.push((last = now.text));
    };
    tell(b, undefined, watch);
    for (const choice of c.turns) {
      if (b.view().battlers.length < 4 || b.view().prompt?.kind !== 'command' || (b.view().prompt as { battler?: number }).battler !== 2) shown.length = 0;
      tell(b, choice, watch);
    }
    const names: Record<string, RomMon | undefined> = { own: own[0], ally: own[1], foe: foe[0], foe2: foe[1] };
    const [trainerClass, trainer] = c.wild ? [] : (b as unknown as { trainerVars: (t: unknown) => string[]; trainers: Record<number, unknown> }).trainerVars((b as unknown as { trainers: Record<number, unknown> }).trainers[1]);
    const slot = (v: string) =>
      names[v] ? reg.species.get(P(`SPECIES_${names[v].species}`))!.name
      : v === 'class' ? trainerClass!
      : v === 'trainer' ? trainer!
      : v.startsWith('stat:') ? text.stat(v.slice(5))
      : v.startsWith('type:') ? reg.types.get(P(`TYPE_${v.slice(5)}`))!.name
      : (reg.items.get(P(v)) ?? reg.moves.get(P(v)) ?? reg.abilities.get(P(v)))!.name;
    const expected = c.told.flatMap((line) => {
      if (typeof line === 'string') return [line];
      const [name, vars, who] = line;
      if (name === 'used') return pages(text.moveUsed(reg.moves.get(P(`MOVE_${vars[1]}`))!, vars[0] !== 'foe' ? 'Ally' : c.wild ? 'Wild' : 'Foe', slot(vars[0]!)), []);
      return pages(text.get(name, vars.map(slot), who), []);
    });
    const at = shown.indexOf(expected[0]!);
    expect(shown.slice(Math.max(at, 0), Math.max(at, 0) + expected.length)).toEqual(expected);
    expect(log.report().filter((s) => s.key.startsWith('battle:protocol')).map((s) => s.key)).toEqual([]);
  }, 60_000);
});
