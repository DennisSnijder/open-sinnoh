/**
 * What a battle says for the lines a player meets once a match goes beyond plain attacks: healing, statuses that do not
 * take, held items, abilities and the moves that name two Pokémon (OPENSINNOH_NDS_ROM). Each case is one turn against a
 * one-move trainer; the expected lines are looked up by the bank's names.
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { BattleText, pages, UNEVEN, type Who, type WhoPair } from '../messages.ts';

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
  ['a one-hit KO on Sturdy', ['SHIELDON', 'SPLASH', { ability: 'STURDY', seed: 1 }], ['KINGLER', 'GUILLOTINE'], [['PokemonWasProtectedByAbility', ['own', 'ABILITY_STURDY'], 'Ally']]],
  ['Gravity on a flying Pokémon', ['SNORLAX', 'GRAVITY'], ['PIDGEY', 'SPLASH'], [['PokemonCouldntStayAirborneBecauseOfGravity', ['foe'], 'Foe']]],
  ['Magnet Rise against a Ground move', ['MAGNEZONE', 'MAGNET_RISE'], ['SHUCKLE', 'EARTHQUAKE'], [['PokemonLevitatedOnElectromagnetism', ['own'], 'Ally'], ['PokemonEvadesGroundMovesWithAbility', ['own', 'MOVE_MAGNET_RISE'], 'Ally']], [['ItDoesntAffectPokemon', ['own'], 'Ally']]],
  ['a Ground move at a flying Pokémon', ['PIDGEOT', 'SPLASH'], ['SHUCKLE', 'EARTHQUAKE'], [['ItDoesntAffectPokemon', ['own'], 'Ally']]],
  ['Fly out of reach', ['JOLTEON', 'TACKLE'], ['NINJASK', 'FLY'], [['PokemonFlewUpHigh', ['foe'], 'Foe'], ['PokemonAvoidedTheAttack', ['foe'], 'Foe']]],
  ['a spread move that misses', ['JOLTEON', 'BLIZZARD', { seed: 2 }], ['SHUCKLE', 'SPLASH'], [['PokemonAvoidedTheAttack', ['foe'], 'Foe']]],
  ['a single move that misses', ['JOLTEON', 'ZAP_CANNON', { seed: 2 }], ['SHUCKLE', 'SPLASH'], [[UNEVEN.missed.Ally, ['own']]]],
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
