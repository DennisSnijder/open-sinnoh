/**
 * The sim's protocol lines as the DS battle plays them: the message (decomp battle strings), animation, gauge and
 * status of each line, in the DS's order. Requests for a replacement after a faint stay with the controller (`play`).
 * Lines with no message mapped yet are logged (`stub`).
 */
import { type Battle as SimBattle, toID } from '@pkmn/sim';
import { runningNumbers, type Id, type Pokemon } from '@opensinnoh/core';
import type { Ability, Item, Move, Trainer } from '@opensinnoh/contracts';
import { aiRevealAbility, aiRevealHeldItem } from '../ai/memory.ts';
import type { AiMemory } from '../ai/view.ts';
import { PROTOCOL_STRINGS, type BattleText, type Who, type WhoPair } from '../messages.ts';
import type { SimData } from '../sim/dex.ts';
import { FLED } from '../sim/flee.ts';
import { simTypes } from '../sim/mods.ts';
import { WHY } from '../sim/reasons.ts';
import { afterHit, dsOrder, ENDS, EXP_DUE, isBlocked, isFlung, isHit, isStuck } from './ds-order.ts';
import { DISOBEY, type DISOBEY_STRINGS } from './obedience.ts';
import { SE } from './sounds.ts';
import { bare, STATUS_FROM_SIM, type BattleHost, type Side, type SimMon, type Tick } from './host.ts';

/** subscript_form_change's sounds (PlaySound 1980 and 1984). */
const SEQ_SE_DP_W100 = 1980;
const SEQ_SE_DP_W107 = 1984;

const STATUS_MESSAGES: Record<string, string> = {
  par: 'PokemonIsParalyzedItMayBeUnableToMove',
  psn: 'PokemonWasPoisoned',
  tox: 'PokemonWasBadlyPoisoned',
  brn: 'PokemonWasBurned',
  slp: 'PokemonFellAsleep',
  frz: 'PokemonWasFrozenSolid',
};
const CANT_MESSAGES: Record<string, string> = { par: 'PokemonIsParalyzedItCantMove', slp: 'PokemonIsFastAsleep', frz: 'PokemonIsFrozenSolid' };
/** Protocol lines with nothing to show. */
const QUIET = new Set(['', 't:', 'gametype', 'player', 'teamsize', 'gen', 'tier', 'start', 'turn', 'upkeep', 'debug']);

/** An item a battler used up, for the lines of what it did; `told` once a cure's message named it. */
interface UsedItem {
  battler: string;
  item: string;
  told: boolean;
  /** It cures a status and confusion together: the Lum Berry's own words. */
  both: boolean;
}
/** The lines a used item's effects come as. */
const AFTER_ITEM = new Set(['-enditem', '-curestatus', '-end', '-boost', '-start', '-activate', '-heal', '-clearnegativeboost']);
/** The Lum Berry's two cures from line `i` on. */
const curesBoth = (lines: string[][], i: number) => lines[i]?.[1] === '-curestatus' && lines[i + 1]?.[1] === '-end' && lines[i + 1]![3] === 'confusion';
/** Items whose use is told by the line after it. */
const QUIET_ITEMS = new Set(['Mental Herb', 'Micle Berry', 'Berry Juice']);
/** Healing Wish and Lunar Dance: the line before the newcomer's HP fills. */
const WISHES: Record<string, string> = { 'move: Healing Wish': 'TheHealingWishCameTrue', 'move: Lunar Dance': 'ItBecameCloakedInAMysticalMoonlight' };
/** The abilities that cure their holder of a status they keep off, or of any (Shed Skin, Hydration). */
const STATUS_ABILITIES = new Set(['Shed Skin', 'Hydration', 'Immunity', 'Insomnia', 'Limber', 'Magma Armor', 'Vital Spirit', 'Water Veil', 'Own Tempo', 'Oblivious']);
/** The two-turn moves whose user cannot be hit meanwhile (decomp MOVE_EFFECT_SEMI_INVULNERABLE). */
const OUT_OF_REACH = new Set(['fly', 'dig', 'dive', 'bounce', 'shadowforce']);
/** What an ability that stops a move says, by its sim name; slots: the holder, the ability, the move. */
const IMMUNE_MESSAGES: Record<string, string> = {
  Levitate: 'PokemonMakesGroundMovesMissByUsingAbility',
  'Wonder Guard': 'PokemonAvoidedDamageByUsingAbility',
  Soundproof: 'PokemonsAbilityBlocksMove',
  Insomnia: 'PokemonStayedAwakeBecauseOfItsAbility',
  'Vital Spirit': 'PokemonStayedAwakeBecauseOfItsAbility',
  Limber: 'PokemonsAbilityPreventsParalysis',
  Immunity: 'PokemonsAbilityPreventsPoisoning',
  'Water Veil': 'PokemonsAbilityPreventsBurns',
  'Own Tempo': 'PokemonsAbilityPreventsConfusion',
  Oblivious: 'PokemonsAbilityPreventsRomance',
  Sturdy: 'PokemonWasProtectedByAbility',
  // Water and Volt Absorb and Dry Skin at full HP (decomp subscript_ability_restores_hp): the move did nothing.
  'Water Absorb': 'PokemonsAbilityMadeMoveUseless',
  'Volt Absorb': 'PokemonsAbilityMadeMoveUseless',
  'Dry Skin': 'PokemonsAbilityMadeMoveUseless',
  // Motor Drive at top Speed (decomp subscript_absorb_and_speed_up_1_stage).
  'Motor Drive': 'PokemonsAbilityMadeMoveUseless',
  // Flash Fire already raised (decomp subscript_absorb_and_boost_fire_type_moves).
  'Flash Fire': 'PokemonsAbilityMadeMoveIneffective',
};
const LEAF_GUARD_MESSAGES: Record<string, string> = {
  slp: 'PokemonStayedAwakeBecauseOfItsAbility',
  par: 'PokemonsAbilityPreventsParalysis',
  psn: 'PokemonsAbilityPreventsPoisoning',
  tox: 'PokemonsAbilityPreventsPoisoning',
  brn: 'PokemonsAbilityPreventsBurns',
};
/** The moves that heal by the weather (BATTLE_EFFECT_RECOVER_WEATHER, effect 132). */
const WEATHER_HEALS = new Set(['moonlight', 'morningsun', 'synthesis']);
/** What a failed move says by the sim's reason, where it is not "But it failed!". */
const FAIL_MESSAGES: Record<string, string> = {
  par: 'PokemonIsAlreadyParalyzed',
  brn: 'PokemonAlreadyHasABurn',
  psn: 'PokemonIsAlreadyPoisoned',
  tox: 'PokemonIsAlreadyPoisoned',
  heal: 'PokemonsHPIsFull',
  'move: Substitute': 'PokemonAlreadyHasASubstitute',
  'move: Heal Block': 'ItFailedToAffectPokemon',
};
/** What a move that failed says whatever the reason, by its sim id; slot: its user. */
const MOVE_FAILS: Record<string, string> = { stockpile: 'PokemonCantStockpileAnyMore', spitup: 'ButItFailedToSpitUpAThing', swallow: 'ButItFailedToSwallowAThing', mirrormove: 'MirrorMoveFailed' };
/** The lines of the reasons sim/reasons.ts logs; slots: the Pokémon, its ability. */
const WHY_MESSAGES: Record<string, string> = {
  confusion: 'PokemonIsAlreadyConfused',
  leechseed: 'PokemonEvadedTheAttack',
  Rage: 'PokemonsRageIsBuilding',
  'Inner Focus': 'PokemonWontFlinchBecauseOfItsAbility',
  Oblivious: 'PokemonsAbilityPreventsRomance',
};
/** The texts with one wording for every side. */
const UNSIDED = new Set(PROTOCOL_STRINGS.plain);
/** Abilities that take a move in, with a line instead of its animation (decomp subscript_ability_restores_hp and others). */
const ABSORBED = /^ability: (Water Absorb|Volt Absorb|Dry Skin|Flash Fire|Motor Drive)$/;
/**
 * Lines that come half a wait after "X used Y!": what took the move in, or kept it off, took it over or stole it (decomp
 * subscript_blocked_by_soundproof, _lightning_rod_redirected, _snatch and those above).
 */
const soonTold = (l: string[]): boolean => l.some((x) => ABSORBED.test(x.replace('[from] ', '')) || /(ability: (Soundproof|Lightning Rod|Storm Drain)|move: Snatch)$/.test(x));
/** Half the wait after a message: before what follows a hit, and the lines whose scripts begin with it (WaitButtonABTime 15). */
const HALF_HOLD = 15;
/** The stat a `-fail|unboost` line names, by its sim key. */
const STAT_KEYS: Record<string, string> = { Attack: 'atk', accuracy: 'accuracy' };

/** The weather's start, upkeep and end lines (decomp effect scripts, subscript_weather_continues, _*_end). */
const WEATHER: Record<string, [start: string, upkeep: string, end: string, ability: string]> = {
  RainDance: ['ItStartedToRain', 'RainContinuesToFall', 'TheRainStopped', 'PokemonsAbilityMadeItRain'],
  SunnyDay: ['TheSunlightTurnedHarsh', 'TheSunlightIsStrong', 'TheSunlightFaded', 'PokemonsAbilityIntensifiedTheSunsRays'],
  Sandstorm: ['ASandstormBrewed', 'TheSandstormRages', 'TheSandstormSubsided', 'PokemonsAbilityWhippedUpASandstorm'],
  Hail: ['ItStartedToHail', 'HailContinuesToFall', 'TheHailStopped', 'PokemonsAbilityWhippedUpAHailstorm'],
};
/** The weathers' common animations, by the sim's id. */
const WEATHER_ANIMATIONS: Record<string, string> = { RainDance: 'weather_rain', SunnyDay: 'weather_sun', Sandstorm: 'weather_sandstorm', Hail: 'weather_hail', Fog: 'weather_fog' };
/** The conditions' common animations, by the sim's status. */
const STATUS_ANIMATIONS: Record<string, string> = { psn: 'poison', tox: 'poison', brn: 'burn', par: 'paralysis', slp: 'sleep', frz: 'freeze' };
/** The animations of the HP a move takes at the turn's end, by the sim's name for it (decomp subscript_bind_effect and others). */
const DAMAGE_ANIMATIONS: Record<string, string> = {
  Curse: 'damage_curse', Nightmare: 'damage_nightmare', Ingrain: 'damage_ingrain',
  'move: Bind': 'damage_bind', 'move: Wrap': 'damage_wrap', 'move: Fire Spin': 'damage_fire_spin', 'move: Magma Storm': 'damage_magma_storm',
  'move: Clamp': 'damage_clamp', 'move: Whirlpool': 'damage_whirlpool', 'move: Sand Tomb': 'damage_sand_tomb',
};
/** HP lost by itself that shows as a hit, after its message (decomp subscript_update_hp without SYSCTL_SKIP_SPRITE_BLINK). */
const TOLD_HITS = new Set(['Sandstorm', 'Hail', 'confusion', 'ability: Dry Skin', 'ability: Solar Power']);

/** Side conditions: the player's side's message and the foe's (decomp TAG_NONE_SIDE_CONSCIOUS), start and end. */
const SIDE_START: Record<string, [string, string]> = {
  Spikes: ['SpikesWereScatteredAllAroundYourTeamsFeet', 'SpikesWereScatteredAllAroundTheFeetOfTheFoesTeam'],
  'Toxic Spikes': ['PoisonSpikesWereScatteredAllAroundYourTeamsFeet', 'PoisonSpikesWereScatteredAllAroundTheEnemyTeamsFeet'],
  'Stealth Rock': ['PointedStonesFloatInTheAirAroundYourTeam', 'PointedStonesFloatInTheAirAroundYourFoesTeam'],
  Reflect: ['MoveRaisedYourTeamsDefense', 'TheFoesMoveRaisedItsTeamsDefense'],
  'Light Screen': ['MoveRaisedYourTeamsSpecialDefense', 'TheFoesMoveRaisedItsTeamsSpecialDefense'],
  Mist: ['YourTeamBecameShroudedInMist', 'TheFoesTeamBecameShroudedInMist'],
  Safeguard: ['YourTeamBecameCloakedInAMysticalVeil', 'TheFoesTeamBecameCloakedInAMysticalVeil'],
  Tailwind: ['TheTailwindBlewFromBehindYourTeam', 'TheTailwindBlewFromBehindTheFoe'],
  'Lucky Chant': ['TheLuckyChantShieldedYourTeamFromCriticalHits', 'TheLuckyChantShieldedTheFoeFromCriticalHits'],
};
const SIDE_END: Record<string, [string, string]> = {
  // A grounded Poison type absorbs them (decomp subscript_hazards_check).
  'Toxic Spikes': ['ThePoisonSpikesDisappearedFromAroundYourTeamsFeet', 'ThePoisonSpikesDisappearedFromAroundTheEnemyTeamsFeet'],
  Reflect: ['YourTeamsMoveEffectWoreOff', 'TheFoesMoveEffectWoreOff'],
  'Light Screen': ['YourTeamsMoveEffectWoreOff', 'TheFoesMoveEffectWoreOff'],
  Mist: ['YourTeamsMoveEffectWoreOff', 'TheFoesMoveEffectWoreOff'],
  Safeguard: ['YourTeamIsNoLongerProtectedBySafeguard', 'TheFoeIsNoLongerProtectedBySafeguard'],
  Tailwind: ['YourTeamsTailwindPeteredOut', 'TheFoesTailwindPeteredOut'],
  'Lucky Chant': ['YourTeamsLuckyChantWoreOff', 'TheFoesLuckyChantWoreOff'],
};
/** The charging turn's line by move (decomp subscript_show_prepared_message). */
const PREPARE: Record<string, string> = {
  Bounce: 'PokemonSprangUp', Dig: 'PokemonBurrowedItsWayUnderTheGround', Dive: 'PokemonHidUnderwater', Fly: 'PokemonFlewUpHigh', 'Solar Beam': 'PokemonAbsorbedLight',
  'Skull Bash': 'PokemonTuckedInItsHead', 'Razor Wind': 'PokemonWhippedUpAWhirlwind', 'Sky Attack': 'PokemonBecameCloakedInAHarshLight', 'Shadow Force': 'PokemonVanishedInstantly',
};

export interface ProtocolHost extends BattleHost {
  readonly sim: SimBattle;
  readonly data: SimData;
  readonly memory: AiMemory;
  /** The battlers by DS id. */
  readonly battlers: readonly Side[];
  /** The first enemy. */
  readonly enemy: Side;
  /** The (first) enemy trainer; null in wild battles. */
  readonly trainer: Trainer | null;
  foeTimesDamaged: number;
  powerMul: number;
  readonly hitThisTurn: Set<number>;
  readonly levelHp: ReadonlyMap<SimMon, number>;
  battlerOf(ident: string): number;
  item(id: Id): Item;
  who(side: Side): Who;
  animateMove(move: Id, user: Side, target: Side, effectChance?: number, power?: number): Tick;
  animateCommon(name: string, side: Side, other?: Side): Tick;
  /** A substitute goes up, or breaks (`up` false). */
  substitute(side: Side, up: boolean): Tick;
  /** The doll (`doll`) or the Pokémon takes the other's place. */
  swapDoll(side: Side, doll: boolean): Tick;
  gauge(side: Side, to: number): Tick;
  faint(side: Side): Tick;
  /** The experience for the foes that fainted since it was last paid. */
  payExp(): Tick;
  /** A battler's place in the turn's speed order, the fastest 0 (decomp monSpeedOrder). */
  speedRank(battler: number): number;
  /** Tells that a Pokémon goes back; `switchIn` then says it no more. */
  withdraw(side: Side): Tick;
  /** `condition`: the line's HP and condition. */
  switchIn(ident: string, dragged: boolean, condition: string): Tick;
  /** Coins to pick up after the battle. */
  payDayUsed(user: Side): void;
}

export class ProtocolPlayback {
  private readonly text: BattleText;
  /** An ability whose stat change the next -boost/-unboost line is (Intimidate, Speed Boost: one message). */
  private abilityStat: { user: Side; ability: string } | null = null;
  /** The ability whose `-activate` line announced a cure: the cure's own line follows it. */
  private abilityCure: string | null = null;
  /** The weather now (the sim's id), for its end message. */
  private weather: string | null = null;
  /** The records behind the sim names the lines last gave: a mod's move or item under the name of the one it behaves like, its ability under its `like`'s. */
  private readonly named = new Map<string, Move | Item | Ability>();
  /** The last move used (the sim id of the one it behaves like, and its own), its user (`p1a: X`) and its side. */
  private lastMove: { move: string; id: string; user: string; side: string; name: string } | null = null;
  /** The two-turn move each Pokémon charged (decomp: the attack turn's animation runs with effect chance 1). */
  private readonly charged = new WeakMap<Pokemon, Id>();
  /** The battler whose charged move ends with the lines being told: it comes back from where Fly or Dig took it. */
  private landing: Side | null = null;
  /** The battler that used Healing Wish or Lunar Dance, until the wish comes true for the one after it. */
  private wish: Side | null = null;
  /** The battlers Magnet Rise holds up: a Ground move that does nothing to one says so. */
  private readonly magnetRise = new Set<number>();
  /** A multi-hit move: its animation plays again before each later hit (decomp LoopMultiHit). */
  private hitAnims: { move: Id; user: Side; target: Side; played: boolean } | null = null;
  /** Who holds each battler trapped (Wrap, Fire Spin …), for Rapid Spin's line. */
  private readonly trappers = new Map<number, Side>();
  /** The battler whose stat arrows played last: several stats a move changes on one battler show them once. */
  private arrows: string | null = null;

  constructor(private readonly host: ProtocolHost) {
    this.text = host.text;
  }

  private say(message: string): Tick {
    return this.host.say(message);
  }

  /** Plays the sim's log lines, in DS order; stops where a roamer fled. */
  *play(log: string[][]): Tick {
    const lines = dsOrder(this.borrowed(log), (ident) => this.host.speedRank(this.host.battlerOf(ident)));
    /** The item a battler just used up, while the lines of what it did follow (a berry's boost or heal names no source). */
    let used: UsedItem | null = null;
    /** The battler Rest just put to sleep, until its heal. */
    let resting = '';
    /** The battler already hit when its berry weakened the move: the bar falls next. */
    let struck = '';
    /** A spread move whose first targets take it in: its animation plays at the first one it hits, after their lines. */
    let waiting: { at: number; user: Side } | null = null;
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i]!;
      const [, cmd = '', a = '', b = '', c = ''] = parts;
      const from = parts.find((x) => x.startsWith('[from]'))?.slice(7).trim();
      this.readNames(parts);
      if (cmd === '-ability' || from?.startsWith('ability: ')) this.showAbility(parts, cmd === '-ability' ? b : from!.slice(9));
      if (ENDS.has(cmd) && this.landing) yield* this.land(this.landing);
      if (cmd === 'turn') this.lastMove = this.wish = null;
      if (waiting && !this.absorbed(parts) && !isBlocked(parts) && !(i > 0 && this.absorbed(lines[i - 1]!) && cmd === '-boost')) {
        const { at, user } = waiting;
        waiting = null;
        yield* this.moveAnimation(lines, at, user);
      }
      if (QUIET.has(cmd)) continue;
      // Intimidate cuts each foe in turn, each with its own message (decomp subscript_intimidate): it lasts over the
      // run of -unboost lines that follows it.
      if (cmd !== '-boost' && cmd !== '-unboost') this.arrows = null;
      if (this.abilityStat?.ability === 'Intimidate' && cmd !== '-unboost' && cmd !== '-fail') this.abilityStat = null;
      if (used && !(cmd === '-message' || (a === used.battler && AFTER_ITEM.has(cmd)))) used = null;
      // A berry that Bug Bite or Fling fed to it cures as its own would (decomp TryPluck, BattleSystem_FlingItem).
      if ((cmd === '-curestatus' || (cmd === '-end' && b === 'confusion')) && from?.startsWith('item: ')) used ??= { battler: a, item: from.slice(6), told: false, both: curesBoth(lines, i) };
      switch (cmd) {
        case 'move': {
          this.abilityStat = null;
          resting = '';
          if (b === 'OpenSinnoh Pass') break;
          const before = this.lastMove;
          this.updatePowerMul(a, parts);
          const user = this.sideOf(a);
          if (['healingwish', 'lunardance'].includes(this.lastMove!.move)) this.wish = user;
          if (this.charged.has(user.mon)) this.landing = user;
          // Magic Coat and Nature Power tell of the move they use themselves (decomp subscript_magic_coat, effect_script_0173).
          const bounced = from?.endsWith('Magic Coat') ? this.sideOf(before!.user) : null;
          const turned = from === 'move: Nature Power';
          if (bounced) yield* this.say(this.text.get('PokemonsMoveWasBouncedBackByMagicCoat', [bounced.view.name, this.lastMove!.name], this.host.who(bounced)));
          else if (turned) yield* this.say(this.text.get('MoveTurnedIntoMove', [before!.name, this.lastMove!.name]));
          else yield* this.host.print(this.text.moveUsed(this.packMove(parts, b), this.host.who(user), user.view.name));
          let held = !!bounced || turned;
          if (lines[i + 1]?.[1] === 'move' && lines[i + 1]!.some((x) => /^\[from\] .*Magic Coat$/.test(x))) {
            yield* this.host.hold(HALF_HOLD);
            break;
          }
          const at = i;
          // What Fling throws is told before the hit, or before what stops it (decomp effect_script_0233).
          if (isFlung(lines[i + 1])) {
            const [, , thrower = ''] = lines[++i]!;
            aiRevealHeldItem(this.host.memory, this.host.battlerOf(thrower), 0);
            yield* this.itemLine(lines[i]!, 'move: Fling');
            held = true;
          }
          // A spread move's first targets it does nothing to are told before its animation, which plays at the first hit.
          // So is Magnitude's number.
          const first = this.reaches(lines, at) && !parts.some((x) => x.startsWith('[spread]'));
          while (lines[i + 1] && ((!first && (isBlocked(lines[i + 1]!) || isStuck(lines[i + 1]!))) || lines[i + 1]![3] === 'move: Magnitude')) {
            if (!held) yield* this.host.hold(soonTold(lines[i + 1]!) || this.lastMove!.move === 'captivate' ? HALF_HOLD : undefined);
            held = true;
            yield* this.blockedLine(lines[++i]!);
          }
          if (lines[i + 1] && this.absorbed(lines[i + 1]!)) {
            if (!held) yield* this.host.hold(HALF_HOLD);
            waiting = { at, user };
            break;
          }
          // The animation follows "X used Y!" at once, and with the battle scene off the hit does (decomp
          // subscript_attack_message_and_animation); a move that comes to nothing is held.
          const animated = yield* this.moveAnimation(lines, at, user);
          if (!animated && !held) yield* this.host.hold(lines[i + 1] && soonTold(lines[i + 1]!) ? HALF_HOLD : undefined);
          break;
        }
        case '-prepare':
          // In the sun Solar Beam is told as any other move (decomp effect_script_0151): the sim still names the charge.
          if (lines[i + 1]?.[1] === '-anim') i++;
          else yield* this.effectLine(parts, from, used);
          break;
        // Power Herb: the attack at once, with its own animation (decomp subscript_item_skip_charge_turn).
        case '-anim': {
          const user = this.sideOf(a);
          const move = this.charged.get(user.mon);
          if (!move) break;
          this.charged.delete(user.mon);
          this.landing = user;
          yield* this.host.animateMove(move, user, this.sideOf(c), 1);
          break;
        }
        case '-damage':
        case '-heal': {
          const target = this.sideOf(a);
          if (cmd === '-damage' && !from) {
            this.host.hitThisTurn.add(this.host.battlerOf(a));
            // decomp battleMons[].timesDamaged (the trainer's first-damage line).
            if (target === this.host.enemy) this.host.foeTimesDamaged++;
            yield* this.nextHit(target);
            if (struck !== a) yield* this.hit(target, lines, i);
            struck = '';
          }
          const hp = this.lineHp(target, b);
          if (from && !parts.includes('[silent]')) {
            // What Leech Seed takes reaches the seeder before its message (decomp subscript_leech_seed_effect).
            const next = lines[i + 1];
            const sapped = from === 'Leech Seed' && next?.[1] === '-heal' && next.includes('[silent]') ? next : null;
            if (sapped) i++;
            yield* this.sourcedHp(cmd, target, from, parts, hp, sapped);
            break;
          }
          // The moves that heal by the weather play it after their own animation (decomp SYSCTL_RECOVER_HP_VISUAL).
          if (cmd === '-heal' && !from && WEATHER_HEALS.has(this.lastMove?.move ?? '')) yield* this.host.animateCommon('restore_hp', target);
          yield* this.host.gauge(target, hp);
          if (!from) {
            // Half a wait before the first of them, but for a critical hit (decomp subscript_critical_hit, _move_followup_message).
            let waited = false;
            while (lines[i + 1]?.[2] === a && afterHit(lines[i + 1]!) !== null) {
              if (!waited && lines[i + 1]![1] !== '-crit') {
                yield* this.host.hold(HALF_HOLD);
                waited = true;
              }
              yield* this.afterHitLine(lines[++i]!);
            }
            // A healing move (decomp subscript_recover_hp), and Rest's heal, which the sim logs as silent.
            if (cmd === '-heal' && (!parts.includes('[silent]') || resting === a)) yield* this.say(this.text.get('PokemonRegainedHealth', [target.view.name], this.host.who(target)));
            if (cmd === '-damage') yield* this.drainedNothing(lines, i, target);
          }
          break;
        }
        case '-crit':
        case '-supereffective':
        case '-resisted':
          yield* this.afterHitLine(parts);
          break;
        case '-immune':
        case '-miss':
        case WHY:
          yield* this.blockedLine(parts);
          break;
        case '-fail':
          yield* this.failLine(parts, from);
          break;
        case '-boost':
        case '-unboost': {
          const target = this.sideOf(a);
          // The change's own stages choose the words, also where the end was nearer (decomp BtlCmd_ChangeStatStage).
          const n = Number(parts.find((x) => x.startsWith('[stages] '))?.slice(9) ?? c);
          if (this.abilityStat) {
            // decomp subscript_intimidate / Speed Boost: one message names the ability and the stat.
            const { user, ability } = this.abilityStat;
            if (ability !== 'Intimidate') this.abilityStat = null;
            yield* this.host.animateCommon(cmd === '-boost' ? 'stat_boost' : 'stat_drop', target);
            if (cmd === '-unboost') yield* this.say(this.text.get('PokemonsAbilityCutsPokemonsStat', [user.view.name, this.abilityName(ability), target.view.name, this.text.stat(b)], this.pair(user, target)));
            else yield* this.say(this.text.get('PokemonsAbilityRaisedItsStat', [target.view.name, this.abilityName(ability), this.text.stat(b)], this.host.who(target)));
            break;
          }
          if (n === 0) {
            yield* this.blockedLine(parts);
            break;
          }
          const up = cmd === '-boost';
          const berry = used?.item ?? (from?.startsWith('item: ') ? from.slice(6) : null);
          if (up && berry) {
            // decomp subscript_held_item_raise_stat, _sharply_raise_stat.
            yield* this.host.animateCommon('held_item_use', target);
            if (n > 1) yield* this.host.animateCommon('stat_boost', target);
            yield* this.say(this.text.get(n === 1 ? 'TheItemRaisedPokemonsStat' : 'TheItemSharplyRaisedPokemonsStat', [target.view.name, this.itemName(berry), this.text.stat(b)], this.host.who(target)));
            break;
          }
          const name = n === 1 ? (up ? 'PokemonsStatRose' : 'PokemonsStatFell') : up ? 'PokemonsStatSharplyRose' : 'PokemonsStatHarshlyFell';
          // The stat change's arrows before its message (decomp subscript_update_stat_stage).
          if (this.arrows !== a) {
            yield* this.host.animateCommon(up ? 'stat_boost' : 'stat_drop', target);
            this.arrows = a;
          }
          yield* this.say(this.text.get(name, [target.view.name, this.text.stat(b)], this.host.who(target)));
          break;
        }
        case '-start': {
          if (b !== 'Substitute') {
            yield* this.effectLine(parts, from, used);
            break;
          }
          // The doll, then what it costs without a hit, then its message (decomp subscript_try_substitute).
          const user = this.sideOf(a);
          // It slips out of Bind and the like, untold.
          if (lines[i + 1]![1] === '-end') i++;
          yield* this.host.substitute(user, true);
          yield* this.host.gauge(user, this.lineHp(user, lines[++i]![3]!));
          yield* this.say(this.text.get('PokemonMadeASubstitute', [user.view.name], this.host.who(user)));
          break;
        }
        case '-status': {
          const target = this.sideOf(a);
          // The condition's animation, then its message (decomp subscript_poison, _burn, _paralyze …).
          if (from?.startsWith('item: ')) yield* this.host.animateCommon('held_item_use', target);
          const common = STATUS_ANIMATIONS[b];
          if (common) yield* this.host.animateCommon(common, target);
          const healthy = target.view.status === 'none';
          target.view.status = STATUS_FROM_SIM[b] ?? 'none';
          if (from === 'move: Rest') resting = a;
          yield* this.statusLine(target, b, from, healthy, parts);
          break;
        }
        case '-formechange':
          yield* this.formChange(this.sideOf(a), b);
          break;
        case '-curestatus': {
          const target = this.sideOf(a);
          target.view.status = 'none';
          yield* this.cureStatus(target, b, from, parts, used?.both);
          if (used) used.told = true;
          break;
        }
        case '-ability': {
          // Decomp BattleAI_SetAbility: an announced ability is known to the AI.
          aiRevealAbility(this.host.memory, this.host.battlerOf(a), this.abilityNumber(this.sideOf(a).mon));
          yield* this.abilityLine(this.sideOf(a), b, c, from, parts);
          break;
        }
        case '-item':
        case '-enditem': {
          // Gen 4 Frisk names no target (a random foe's item: the sim's gen4 mod logs `-item||<item>`): only its line.
          if (cmd === '-item' && from === 'ability: Frisk' && a === '') {
            yield* this.host.hold(HALF_HOLD);
            yield* this.say(this.text.get('PokemonFriskedItsFoeAndFoundOneItem', [this.ofSide(parts).view.name, this.itemName(b)], this.host.who(this.ofSide(parts))));
            break;
          }
          const target = this.sideOf(a);
          aiRevealHeldItem(this.host.memory, this.host.battlerOf(a), cmd === '-item' ? runningNumbers(this.host.deps.registries.items).of(this.itemRecord(b).id)! : 0);
          if (cmd === '-enditem' && !from) used = { battler: a, item: b, told: false, both: curesBoth(lines, i + 1) };
          // The hit shows, then its berry weakens it, then the bar falls (decomp subscript_update_hp).
          if (parts.includes('[weaken]')) {
            yield* this.hit(target, lines, i);
            struck = a;
          }
          if (cmd === '-enditem' && b === 'Focus Sash' && !from) yield* this.afterHitLine(parts);
          else yield* this.itemLine(parts, from);
          break;
        }
        case 'cant': {
          const target = this.sideOf(a);
          // Damp's holder keeps the user of the move from it.
          const mover = b === 'ability: Damp' ? this.ofSide(parts) : target;
          if (this.charged.delete(mover.mon)) this.landing = mover;
          yield* this.cantLine(target, b, c, parts);
          // Then the condition's animation (decomp subscript_fully_paralyzed, _sleeping, _frozen).
          const common = ({ par: 'paralysis', slp: 'sleep', frz: 'freeze' } as Record<string, string>)[b];
          if (common) yield* this.host.animateCommon(common, target);
          break;
        }
        case 'faint':
          yield* this.host.faint(this.sideOf(a));
          break;
        case EXP_DUE:
          yield* this.host.payExp();
          break;
        case 'switch':
          // Pursuit on a Pokémon switching out (decomp: powerMul 20 for the hit before the switch).
          if (this.lastMove?.move === 'pursuit' && this.lastMove.side !== a.slice(0, 2)) this.host.powerMul = 20;
          if (this.lastMove?.move !== 'batonpass') this.leaves(this.sideOf(a));
          yield* this.host.switchIn(a, false, c);
          break;
        case 'drag':
          // Roar, Whirlwind (decomp subscript_force_target_to_switch_or_flee): the next one comes out, then the line.
          this.leaves(this.sideOf(a));
          yield* this.host.switchIn(a, true, c);
          yield* this.say(this.text.get('PokemonWasDraggedOut', [this.sideOf(a).view.name], this.host.who(this.sideOf(a))));
          break;
        case 'win':
          // Multi names both allies ("player & partner").
          this.host.outcome = a === 'player' || a.startsWith('player & ') ? 'won' : 'lost';
          // Decomp: a won trainer battle's result check plays the victory music by class.
          if (this.host.outcome === 'won' && this.host.trainer) this.host.victory();
          break;
        case 'tie':
          this.host.outcome = 'draw';
          break;
        case DISOBEY:
          yield* this.host.hold(HALF_HOLD);
          yield* this.say(this.text.get(b as (typeof DISOBEY_STRINGS)[number], [this.sideOf(a).view.name]));
          break;
        case '-opensinnohescape': {
          const roamer = this.sideOf(a);
          // Decomp subscript_enemy_escape / subscript_enemy_escape_failed (its "can't escape" is the _Ally line).
          if (b === 'fled') {
            this.host.engineSe(SE.escape, roamer);
            yield* this.say(this.text.get('TheWildPokemonFled', [roamer.view.name]));
            this.host.outcome = 'fled';
            return;
          }
          yield* this.say(this.text.get('PokemonCantEscape', [roamer.view.name], 'Ally'));
          break;
        }
        case FLED: {
          // Decomp subscript_teleport says so; what Roar or Whirlwind drove off is only gone.
          const gone = this.sideOf(a);
          if (toID(b) !== 'teleport') gone.view.visible = false;
          else yield* this.say(this.text.get('PokemonFledFromBattle', [gone.view.name], this.host.who(gone)));
          this.host.outcome = 'fled';
          return;
        }
        default: {
          // The recall or "withdrew" line comes before Pursuit's strike, the way back after it (decomp subscript_switch_pokemon).
          if (cmd === '-activate' && b === 'move: Pursuit' && this.sideOf(a).view.visible) yield* this.host.withdraw(this.sideOf(a));
          // Brick Break's screens fall right after its line: one message for both (decomp subscript_break_screens).
          if (cmd === '-sideend' && !from && this.lastMove?.move === 'brickbreak') {
            let k = i - 1;
            while (lines[k]?.[1] === '-sideend' || lines[k]?.[1] === 'debug') k--;
            if (lines[k]?.[1] === 'move') {
              if (lines[i - 1]?.[1] !== '-sideend') yield* this.say(this.text.get('ItShatteredTheBarrier'));
              break;
            }
          }
          // What Defog blows away the sim ends twice: the condition's own end, then the line that names Defog.
          if (cmd === '-sideend' && !from && lines[i + 1]?.includes('[from] move: Defog')) break;
          if (cmd === '-activate' && b === 'move: Destiny Bond') {
            const user = this.sideOf(this.lastMove!.user);
            yield* this.say(this.text.get('PokemonTookPokemonDownWithIt', [this.sideOf(a).view.name, user.view.name], this.pair(this.sideOf(a), user)));
            yield* this.host.gauge(user, 0);
          } else if (cmd === '-activate' && b === 'item: Focus Band') yield* this.afterHitLine(parts);
          else if (isHit(parts)) yield* this.hitSubstitute(this.sideOf(a), cmd === '-end', lines, i);
          else if (cmd === '-end' && (b === 'move: Future Sight' || b === 'move: Doom Desire')) {
            // It lands at the turn's end, when perhaps no move was used: a miss is not the last move's (decomp
            // subscript_future_sight_damage).
            const target = this.sideOf(a);
            const move = b.slice('move: '.length);
            yield* this.say(this.text.get('PokemonTookTheMoveAttack', [target.view.name, this.moveName(move)], this.host.who(target)));
            if (lines[i + 1]?.[1] === '-miss') {
              i++;
              yield* this.say(this.text.get('ButItFailed'));
              // The second half of its animation, by the one who foresaw it.
            } else yield* this.host.animateMove(this.packMove(parts, move).id, this.opposite(target), target, 1);
          } else yield* this.effectLine(parts, from, used);
        }
      }
    }
  }

  /**
   * decomp BattleContext_SetupLoop resets powerMul to 10 for every move; BtlCmd_CalcRevengePowerMul sets 20
   * when the user took the target's damage first this turn.
   */
  private updatePowerMul(user: string, parts: string[]): void {
    const side = user.slice(0, 2);
    const move = this.packMove(parts, parts[3]!);
    this.lastMove = { move: toID(parts[3]), id: this.host.data.move(move.id), user, side, name: move.name };
    this.host.powerMul = bare(move.effect) === 'BATTLE_EFFECT_DOUBLE_POWER_IF_HIT' && this.host.hitThisTurn.has(this.host.battlerOf(user)) ? 20 : 10;
  }

  /**
   * The sim's lines with a mod's moves and items under the names of those they behave like, so they are told the same way;
   * `[own] <name's id> <own sim id>` keeps whose line it is.
   */
  private borrowed(log: string[][]): string[][] {
    const { behaves } = this.host.data;
    if (!behaves.size) return log;
    return log.map((line) => {
      const own: string[] = [];
      const out = line.map((part, i) => {
        const [, prefix = '', name = ''] = /^((?:\[from\] )?(?:move: |item: )?)(.*)$/.exec(part) ?? [];
        const like = i > 1 ? behaves.get(toID(name)) : undefined;
        // A nickname or a message is no name of the sim's.
        if (!like || line[1] === '-message' || name !== this.simName(toID(name))) return part;
        own.push(`[own] ${toID(like)} ${toID(name)}`);
        return prefix + like;
      });
      return [...out, ...own];
    });
  }

  private simName(id: string): string {
    const { moves, items } = this.host.sim.dex;
    return (moves.get(id).exists ? moves.get(id) : items.get(id)).name;
  }

  /** Takes in whose names a line gives (`named`). */
  private readNames(parts: string[]): void {
    for (const part of parts) {
      const ability = /^(?:\[from\] )?ability: (.+)$/.exec(part)?.[1] ?? (parts[1] === '-ability' && part === parts[3] ? part : null);
      if (ability) this.nameAbility(parts, ability);
    }
    if (!this.host.data.behaves.size) return;
    for (const part of parts.slice(2)) if (!part.startsWith('[own] ')) this.named.delete(toID(part.replace(/^(\[from\] )?(move: |item: )?/, '')));
    for (const part of parts) {
      const [tag, like = '', own = ''] = part.split(' ');
      if (tag === '[own]') this.named.set(like, this.host.sim.dex.moves.get(own).exists ? this.host.data.packMove(own) : this.host.item(this.host.data.packItem(own)));
    }
  }

  /** The pack move a line's sim name stands for. */
  private packMove(parts: string[], simName: string): Move {
    const own = parts.find((x) => x.startsWith(`[own] ${toID(simName)} `))?.split(' ')[2];
    return this.host.data.packMove(own ?? simName);
  }

  /** Whether a Pokémon is where its charged move (Fly, Dig …) takes it. */
  private outOfReach(mon: Pokemon): boolean {
    const move = this.charged.get(mon);
    if (!move) return false;
    const id = this.host.data.move(move);
    return OUT_OF_REACH.has(toID(this.host.data.behaves.get(id) ?? id));
  }

  // ---------- protocol lines → the decomp's battle strings ----------

  private stub(parts: string[], why = 'protocol line not shown yet'): void {
    this.host.deps.log.stub(`battle:protocol:${parts.slice(1).join('|').replace(/p[1-4][ab]?: [^|]*/g, 'P').replace(/\|\d+(\/\d+)?( \w+)?(?=\||$)/g, '')}`, why);
  }

  /**
   * A line names an ability (decomp BattleMessage_AbilityTag): the battler it names, the line's subject or its
   * `[of]`, whichever has it, shows it from now until it leaves (BattlerView.ability).
   */
  private showAbility(parts: string[], simName: string): void {
    for (const side of this.holders(parts, simName)) side.view.ability = side.mon.ability!;
  }

  /** The battlers a line names whose own ability is `simName`, a mod's that is `like` it included. */
  private holders(parts: string[], simName: string): Side[] {
    return [parts[2] ?? '', parts.find((x) => x.startsWith('[of] '))?.slice(5) ?? '']
      .filter((ident) => /^p[1-4][ab]?: /.test(ident))
      .map((ident) => this.sideOf(ident))
      .filter((side) => side.mon.ability && toID(this.host.data.ability(side.mon.ability)) === toID(simName));
  }

  /** The ability a line tells of has its holder's name for it from now on. */
  private nameAbility(parts: string[], simName: string): void {
    const holder = this.holders(parts, simName)[0]?.mon.ability;
    const own = holder && this.host.deps.registries.abilities.get(holder);
    if (own && own.like) this.named.set(toID(simName), own);
    else this.named.delete(toID(simName));
  }

  /** The battler a `[of] p1a: X` part names. */
  private ofSide(parts: string[]): Side {
    const of = parts.find((x) => x.startsWith('[of] '));
    if (!of) throw new Error(`battle: no [of] in ${parts.join('|')}`);
    return this.sideOf(of.slice(5));
  }

  private pair(first: Side, second: Side): WhoPair {
    return `${this.host.who(first)}${this.host.who(second)}`;
  }

  /** A pack record's name by its sim name (protocol lines name abilities, items and moves the sim's way). */
  private recordName(kind: 'abilities' | 'types', prefix: string, simName: string): string {
    const id = toID(simName);
    if (kind === 'types') {
      const names = simTypes(this.host.deps.registries.types);
      return [...this.host.deps.registries.types.values()].find((t) => names.get(t.id) === simName)!.name;
    }
    const named = this.named.get(id);
    if (named) return named.name;
    const rec = [...this.host.deps.registries[kind].values()].find((r) => toID(bare(r.id).replace(prefix, '')) === id);
    if (!rec) throw new Error(`battle: no pack ${kind} record for the sim's ${simName}`);
    return rec.name;
  }

  abilityName(simName: string): string {
    return this.recordName('abilities', 'ABILITY_', simName.replace(/^ability: /, ''));
  }

  private itemRecord(simName: string): Item {
    const id = toID(simName.replace(/^item: /, ''));
    return (this.named.get(id) as Item | undefined) ?? this.host.item(this.host.data.packItem(id));
  }

  itemName(simName: string): string {
    return this.itemRecord(simName).name;
  }

  moveName(simName: string): string {
    const name = simName.replace(/^move: /, '');
    return (this.named.get(toID(name)) ?? this.host.data.packMove(name)).name;
  }

  /** The side a `p1: player` / `p2: enemy` side id names: the player's (true; multi: p1 or p3) or the foe's. */
  private ownSide(sideId: string): boolean {
    return (this.host.battlerOf(sideId) & 1) === 0;
  }

  /**
   * A draining move's line when its user gained nothing: the sim logs no heal at full HP or under Heal Block, where the
   * DS says the same line, or why not (decomp subscript_drain_half_damage_dealt, _dream_eater).
   */
  private *drainedNothing(lines: string[][], at: number, target: Side): Tick {
    const last = this.lastMove;
    if (!last || !this.host.sim.dex.moves.get(last.id).drain) return;
    let start = at;
    while (start >= 0 && lines[start]![1] !== 'move') start--;
    // A blank line ends the turn's moves: later hits (Future Sight's) are not this move's.
    if (start < 0 || lines.slice(start, at).some((l) => l[1] === '')) return;
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((l) => l[1] === 'move' || l[1] === '');
    if ((end < 0 ? rest : rest.slice(0, end)).some((l) => l.includes('[from] drain') || l.includes('[from] ability: Liquid Ooze'))) return;
    const user = this.sideOf(last.user);
    if (this.host.activeSim(this.host.teams[user.id]!).volatiles['healblock']) yield* this.say(this.text.get('PokemonWasPreventedFromHealingDueToMove', [user.view.name, this.moveName('Heal Block')], this.host.who(user)));
    else yield* this.say(this.text.get(last.move === 'dreameater' ? 'PokemonsDreamWasEaten' : 'PokemonHadItsEnergyDrained', [target.view.name], this.host.who(target)));
  }

  /**
   * HP lost or gained from something other than a move's hit: the bar moves to `hp` where the effect's subscript has it
   * among its animation and its message (the bar, then the message, where nothing is said here).
   */
  private *sourcedHp(cmd: string, target: Side, from: string, parts: string[], hp: number, sapped: string[] | null): Tick {
    const bar = () => this.host.gauge(target, hp);
    const say = (name: string, vars: string[], who: Who | WhoPair = this.host.who(target)) => this.say(this.text.get(name, vars, who));
    const name = target.view.name;
    // Poison and burn: the message, then the condition's animation (decomp subscript_poison_damage, _burn_damage).
    if (from === 'psn' || from === 'tox') {
      yield* say('PokemonIsHurtByPoison', [name]);
      yield* this.host.animateCommon('poison', target);
      yield* bar();
      return;
    }
    if (from === 'brn') {
      yield* say('PokemonIsHurtByItsBurn', [name]);
      yield* this.host.animateCommon('burn', target);
      yield* bar();
      return;
    }
    if (WISHES[from] || from === 'move: Wish') {
      if (WISHES[from]) this.wish = null;
      if (WISHES[from]) yield* this.say(this.text.get(WISHES[from]));
      else yield* say('PokemonsWishCameTrue', [parts.find((x) => x.startsWith('[wisher] '))!.slice(9)]);
      if (parts.includes('[blocked]')) return yield* say('PokemonWasPreventedFromHealingDueToMove', [name, this.moveName('Heal Block')]);
      if (parts.includes('[full]')) return yield* say('PokemonsHPIsFull', [name]);
      yield* this.host.animateCommon('restore_hp', target);
      yield* bar();
      yield* say('PokemonRegainedHealth', [name]);
      return;
    }
    if (from === 'Aqua Ring') {
      yield* say('MoveRestoredPokemonsHP', [name, this.moveName('Aqua Ring')]);
      yield* this.host.animateCommon('restore_hp', target);
      yield* bar();
      return;
    }
    if (TOLD_HITS.has(from) && cmd === '-damage') {
      if (from === 'confusion') yield* this.say(this.text.get('ItHurtItselfInItsConfusion'));
      else if (from.startsWith('ability: ')) yield* say(from === 'ability: Solar Power' ? 'PokemonLostSomeHPBecauseOfItsAbility' : 'PokemonIsHurtByItsAbility', [name, this.abilityName(from)]);
      else yield* say('PokemonIsBuffetedByTheWeather', [this.moveName(from), name]);
      yield* this.hit(target);
      yield* bar();
      return;
    }
    // Jump Kick and Hi Jump Kick that did not land (decomp subscript_crash_on_miss).
    if (from === 'crash') {
      yield* say('PokemonKeptGoingAndCrashed', [name]);
      yield* bar();
      return;
    }
    if (from === 'ability: Bad Dreams') {
      const owner = this.ofSide(parts);
      yield* say('PokemonIsTormentedByPokemonsAbility', [owner.view.name, this.abilityName(from), name], this.pair(target, owner));
      yield* bar();
      return;
    }
    const animation = DAMAGE_ANIMATIONS[from];
    if (animation) {
      yield* this.host.animateCommon(animation, target);
      if (from === 'Nightmare') yield* say('PokemonIsLockedInANightmare', [name]);
      else if (from === 'Curse') yield* say('PokemonIsAfflictedByTheCurse', [name]);
      else if (from === 'Ingrain') yield* say('PokemonAbsorbedWithItsRoots', [name]);
      else yield* say('PokemonIsHurtByMove', [name, this.moveName(from)]);
      yield* bar();
      return;
    }
    if (from === 'Leech Seed') yield* this.host.animateCommon('damage_leech_seed', this.ofSide(parts), target);
    // The item shows on its holder; Life Orb's cost has no animation either (subscript_lose_hp_from_item).
    else if (from.startsWith('item: ') && from !== 'item: Life Orb') yield* this.host.animateCommon('held_item_use', parts.some((x) => x.startsWith('[of] ')) ? this.ofSide(parts) : target);
    yield* bar();
    if (sapped) yield* this.host.gauge(this.sideOf(sapped[2]!), this.lineHp(this.sideOf(sapped[2]!), sapped[3]!));
    if (from === 'Recoil' || from === 'recoil') yield* say('PokemonIsHitWithRecoil', [name]);
    else if (from === 'drain' && this.lastMove?.move === 'dreameater') yield* say('PokemonsDreamWasEaten', [this.ofSide(parts).view.name], this.host.who(this.ofSide(parts)));
    else if (from === 'drain') yield* say('PokemonHadItsEnergyDrained', [this.ofSide(parts).view.name], this.host.who(this.ofSide(parts)));
    else if (from === 'Leech Seed') yield* say('PokemonsHealthIsSappedByLeechSeed', [name]);
    else if (from === 'Spikes') yield* say('PokemonIsHurtByTheSpikes', [name]);
    else if (from === 'Stealth Rock') yield* say('PointedStonesDugIntoPokemon', [name]);
    else if (from.startsWith('item: ')) {
      const item = from.slice(6);
      // decomp: Life Orb's cost has no message (subscript_lose_hp_from_item); Leftovers, Black Sludge and Shell Bell "a little HP".
      if (item === 'Life Orb') return;
      const owner = parts.some((x) => x.startsWith('[of] ')) ? this.ofSide(parts) : target;
      // Jaboca and Rowap Berries hurt the one who struck their holder.
      if (cmd === '-damage' && owner !== target) yield* say('PokemonIsHurtByPokemonsItem', [name, owner.view.name, this.itemName(item)], this.pair(target, owner));
      else if (cmd === '-damage') yield* say('PokemonIsHurtByItsItem', [name, this.itemName(item)]);
      else if (item === 'Leftovers' || item === 'Black Sludge' || item === 'Shell Bell') yield* say('PokemonRestoredALittleHPUsingItsItem', [name, this.itemName(item)]);
      else yield* say('PokemonRestoredItsHealthUsingItsItem', [name, this.itemName(item)]);
    } else if (from.startsWith('ability: ')) {
      const ability = from.slice(9);
      if (ability === 'Rough Skin') {
        const owner = this.ofSide(parts);
        yield* say('PokemonsAbilityHurtPokemon', [owner.view.name, this.abilityName(ability), name], this.pair(owner, target));
      } else if (ability === 'Liquid Ooze') yield* this.say(this.text.get('ItSuckedUpTheLiquidOoze'));
      else if (ability === 'Aftermath') {
        const owner = this.ofSide(parts);
        yield* say('PokemonWasHurtByPokemonsAbility', [owner.view.name, this.abilityName(ability), name], this.pair(target, owner));
      } else if (cmd === '-heal') yield* say('PokemonRestoredHPUsingItsAbility', [name, this.abilityName(ability)]);
      else this.stub(parts);
    } else this.stub(parts);
  }

  /**
   * Forecast's and Flower Gift's form change (decomp subscript_form_change): its sound, the picture's mosaic up to
   * intensity 8 a step every other frame (SetMosaic 8, 1), the new form, the second sound, the mosaic back, then
   * "{0} transformed!". The sim names the forme; its place among the species' other formes is the decomp form.
   */
  private *formChange(target: Side, simForme: string): Tick {
    const forme = this.host.sim.dex.species.get(simForme);
    const form = forme.forme ? this.host.sim.dex.species.get(forme.baseSpecies).otherFormes!.indexOf(forme.name) + 1 : 0;
    if (form < 0 || !this.host.deps.registries.pokemonSprites.get(target.view.species)?.forms[form]) throw new Error(`battle: ${target.view.species} has no form for ${simForme}`);
    const mosaic = function* (view: Side['view'], to: number): Tick {
      for (let intensity = (view.mosaic ?? 0) / 2; intensity !== to; ) {
        yield;
        yield;
        intensity += intensity < to ? 1 : -1;
        view.mosaic = intensity * 2;
      }
    };
    if (target.view.substitute) yield* this.host.swapDoll(target, false);
    this.host.engineSe(SEQ_SE_DP_W100, target);
    yield* mosaic(target.view, 8);
    target.view.form = form;
    this.host.engineSe(SEQ_SE_DP_W107, target);
    yield* mosaic(target.view, 0);
    delete target.view.mosaic;
    yield* this.say(this.text.get('PokemonTransformed', [target.view.name], this.host.who(target)));
    if (target.substitute) yield* this.host.swapDoll(target, true);
  }

  /** A replacement for `side` comes in by its Healing Wish or Lunar Dance, whose own script sends it out. */
  wished(side: Side): boolean {
    return this.wish === side;
  }

  /** Back from where nothing could hit it, once its move is over or was lost (decomp subscript_vanish_off), behind its substitute again. */
  private *land(side: Side): Tick {
    this.landing = null;
    if (!side.view.healthbox.visible) return;
    side.view.visible = true;
    if (side.substitute && !side.view.substitute) yield* this.host.swapDoll(side, true);
  }

  /** What a Pokémon leaves behind as it goes back, unless it passes it on with Baton Pass. */
  private leaves(side: Side): void {
    this.magnetRise.delete(side.id);
    this.trappers.delete(side.id);
    side.substitute = false;
  }

  /** A status cured: on waking or thawing, or by a held berry (decomp subscript_wake_up, _thaw_out, _held_item_*_restore). */
  private *cureStatus(target: Side, status: string, from: string | undefined, parts: string[], both = false): Tick {
    const name = target.view.name;
    // An ability's cure is announced by the `-activate` line before it.
    if (this.abilityCure) {
      const message = this.abilityCure === 'Shed Skin' || this.abilityCure === 'Hydration' ? 'PokemonsAbilityCuredItsStatus' : 'PokemonCuredItsStatusWithItsAbility';
      yield* this.say(this.text.get(message, [name, this.abilityName(this.abilityCure), this.text.condition(status)], this.host.who(target)));
      this.abilityCure = null;
      return;
    }
    if (from?.startsWith('item: ')) {
      const item = from.slice(6);
      const message = both ? 'PokemonNormalizedItsStatusUsingItsItem' : ({ par: 'PokemonsItemCuredItsParalysis', psn: 'PokemonsItemCuredItsPoison', tox: 'PokemonsItemCuredItsPoison', brn: 'PokemonsItemCuredItsBurn', frz: 'PokemonsItemDefrostedIt', slp: 'PokemonsItemWokeItUp' } as Record<string, string>)[status];
      if (!message) throw new Error(`battle: ${item} cured an unknown status ${status}`);
      yield* this.host.animateCommon('held_item_use', target);
      yield* this.say(this.text.get(message, [name, this.itemName(item)], this.host.who(target)));
    } else if (from === 'move: Uproar' && !this.host.activeSim(this.host.teams[target.id]!).hasAbility('soundproof')) {
      yield* this.say(this.text.uneven('uproarWoke', [name], this.host.who(target)));
    } else if (parts.includes('[msg]') && this.lastMove?.move === 'refresh') {
      // decomp subscript_recover_psn_prz_brn (Refresh, BATTLE_EFFECT_HEAL_STATUS).
      yield* this.say(this.text.get('PokemonsStatusReturnedToNormal', [name], this.host.who(target)));
    } else if (parts.includes('[msg]') && status === 'slp') yield* this.say(this.text.get('PokemonWokeUp', [name], this.host.who(target)));
    else if (parts.includes('[msg]') && status === 'frz') yield* this.say(this.text.get('PokemonThawedOut', [name], this.host.who(target)));
    else if (from?.startsWith('move: ') && status === 'frz') yield* this.say(this.text.get('PokemonWasDefrostedByMove', [name, this.moveName(from)], this.host.who(target)));
    else if (status === 'par' && this.lastMove?.move === 'smellingsalts') yield* this.say(this.text.get('PokemonWasHealedOfParalysis', [name], this.host.who(target)));
    // Psycho Shift hands the user's status over without a word for the cure (decomp subscript_give_target_own_status).
    else if (!parts.includes('[silent]') && this.lastMove?.move !== 'psychoshift') this.stub(parts);
  }

  /** A status given: by a move, or by an ability or a held orb that names itself (decomp subscript_poison, _burn, _rest …). */
  private *statusLine(target: Side, status: string, from: string | undefined, healthy: boolean, parts: string[]): Tick {
    const name = target.view.name;
    if (from?.startsWith('ability: ')) {
      const owner = this.ofSide(parts);
      const message = ({ par: 'PokemonsAbilityParalyzedPokemon', brn: 'PokemonsAbilityBurnedPokemon', psn: 'PokemonsAbilityPoisonedPokemon', tox: 'PokemonsAbilityPoisonedPokemon', slp: 'PokemonsAbilityMadePokemonFallAsleep' } as Record<string, string>)[status];
      if (!message) throw new Error(`battle: ${from} gave the status ${status}`);
      yield* this.say(this.text.get(message, [owner.view.name, this.abilityName(from), name], this.pair(owner, target)));
    } else if (from?.startsWith('item: ')) yield* this.say(this.text.get(status === 'brn' ? 'PokemonGotABurnFromTheItem' : 'PokemonWasBadlyPoisonedByTheItem', [name, this.itemName(from)], this.host.who(target)));
    else if (from === 'move: Rest') yield* this.say(this.text.get(healthy ? 'PokemonWentToSleep' : 'PokemonSleptAndBecameHealthy', [name], this.host.who(target)));
    else if (STATUS_MESSAGES[status]) yield* this.say(this.text.get(STATUS_MESSAGES[status], [name], this.host.who(target)));
    else this.host.deps.log.stub(`battle:protocol:-status:${status}`, 'no message yet');
  }

  /** Why a move failed, where the DS has more to say than "But it failed!". */
  private *failLine(parts: string[], from: string | undefined): Tick {
    const [, , a = '', reason = '', stat = ''] = parts;
    const target = a ? this.sideOf(a) : null;
    const status = FAIL_MESSAGES[reason];
    const own = reason ? undefined : MOVE_FAILS[this.lastMove?.move ?? ''];
    if (own) yield* this.say(this.text.get(own, [target!.view.name], UNSIDED.has(own) ? undefined : this.host.who(target!)));
    else if (!target || (!status && reason !== 'unboost' && reason !== 'slp')) yield* this.say(this.text.get('ButItFailed'));
    else if (reason === 'unboost') {
      const ability = from!.slice(9);
      const vars = [target.view.name, this.abilityName(ability)];
      const cause = this.abilityStat;
      if (cause) yield* this.say(this.text.get('PokemonsAbilitySuppressedPokemonsAbility', [...vars, cause.user.view.name, this.abilityName(cause.ability)], this.pair(target, cause.user)));
      else if (STAT_KEYS[stat]) yield* this.say(this.text.uneven('statKept', [...vars, this.text.stat(STAT_KEYS[stat])], this.host.who(target)));
      else yield* this.say(this.text.get('PokemonsAbilityPreventsStatLoss', vars, this.host.who(target)));
    } else if (reason === 'slp') {
      const uproar = parts.includes('[from] Uproar') ? (parts.includes('[msg]') ? 'ButPokemonCantSleepInAnUproar' : 'ButTheUproarKeptPokemonAwake') : 'PokemonIsAlreadyAsleep';
      yield* this.say(this.text.get(uproar, [target.view.name], this.host.who(target)));
    } else if (parts.includes('[weak]')) yield* this.say(this.text.get('ItWasTooWeakToMakeASubstitute'));
    else yield* this.say(this.text.get(status!, [target.view.name], this.host.who(target)));
  }

  /** A held item gained, lost or used (decomp: the item's subscript). What a berry does is told by the lines after it. */
  private *itemLine(parts: string[], from: string | undefined): Tick {
    const [, cmd = '', a = '', b = ''] = parts;
    const t = this.sideOf(a);
    const n = t.view.name;
    const sided = (side: Side, name: string, vars: string[]) => this.say(this.text.get(name, vars, this.host.who(side)));
    if (parts.includes('[silent]')) return;
    if (cmd === '-item') {
      if (from === 'ability: Frisk') yield* sided(this.ofSide(parts), 'PokemonFriskedItsFoeAndFoundOneItem', [this.ofSide(parts).view.name, this.itemName(b)]);
      else if (from === 'move: Trick' || from === 'move: Switcheroo') yield* sided(t, 'PokemonObtainedOneItem', [n, this.itemName(b)]);
      else if (from === 'move: Recycle') yield* sided(t, 'PokemonFoundOneItem', [n, this.itemName(b)]);
      else if (from === 'move: Thief' || from === 'move: Covet') yield* this.say(this.text.get('PokemonStolePokemonsItem', [n, this.ofSide(parts).view.name, this.itemName(b)], this.pair(t, this.ofSide(parts))));
      else this.stub(parts, 'held item line not shown yet');
      return;
    }
    if (!from && (parts.includes('[weaken]') || b === 'White Herb' || b === 'Power Herb' || (b === 'Micle Berry' && parts.includes('[eat]')))) yield* this.host.animateCommon('held_item_use', t);
    if (from === 'move: Knock Off') yield* this.say(this.text.get('PokemonKnockedOffPokemonsItem', [this.ofSide(parts).view.name, n, this.itemName(b)], this.pair(this.ofSide(parts), t)));
    else if (from === 'stealeat') yield* sided(this.ofSide(parts), 'PokemonStoleAndAteItsFoesItem', [this.ofSide(parts).view.name, this.itemName(b)]);
    else if (from === 'move: Fling') yield* sided(t, 'PokemonFlungItsItem', [n, this.itemName(b)]);
    else if (parts.includes('[weaken]')) yield* this.say(this.text.get('TheItemWeakenedMovesPower', [this.itemName(b), this.lastMove!.name]));
    else if (b === 'White Herb') yield* sided(t, 'PokemonRestoredItsStatusUsingItsItem', [n, this.itemName(b)]);
    else if (b === 'Power Herb') yield* sided(t, 'PokemonBecameFullyChargedDueToItsItem', [n, this.itemName(b)]);
    // Told when it is eaten; the sim logs it again when the boosted move comes.
    else if (b === 'Micle Berry' && parts.includes('[eat]')) yield* sided(t, 'PokemonsBoostedTheAccuracyOfItsNextMoveUsingItsItem', [n, this.itemName(b)]);
    else if (!parts.includes('[eat]') && !QUIET_ITEMS.has(b) && from !== 'move: Natural Gift') this.stub(parts, 'held item line not shown yet');
  }

  /** An ability announced (decomp: its switch-in or trigger subscript). */
  private *abilityLine(side: Side, ability: string, extra: string, from: string | undefined, parts: string[]): Tick {
    const name = side.view.name;
    if (from === 'ability: Trace') {
      const of = this.ofSide(parts);
      yield* this.host.hold(HALF_HOLD);
      yield* this.say(this.text.get('PokemonTracedPokemonsAbility', [name, of.view.name, this.abilityName(ability)], this.pair(side, of)));
    } else if (from === 'move: Role Play') {
      const of = this.ofSide(parts);
      yield* this.say(this.text.get('PokemonCopiedPokemonsAbility', [name, of.view.name, this.abilityName(ability)], this.pair(side, of)));
    } else if (from === 'move: Worry Seed' || from === 'move: Skill Swap') yield* this.say(this.text.get(from === 'move: Worry Seed' ? 'PokemonAcquiredAbility' : 'PokemonSwappedAbilitiesWithItsTarget', [name, this.abilityName(ability)], this.host.who(side)));
    // An ability that changes a stat (Intimidate, Speed Boost, Download, Steadfast, Motor Drive): the change's line tells it.
    else if (extra === 'boost') {
      if (ability === 'Intimidate') yield* this.host.hold(HALF_HOLD);
      this.abilityStat = { user: side, ability };
    }
    else if (ability === 'Pressure') yield* this.say(this.text.get('PokemonIsExertingItsAbility', [name, this.abilityName(ability)], this.host.who(side)));
    else if (ability === 'Mold Breaker') yield* this.say(this.text.get('PokemonWasAbility', [name, this.abilityName(ability)], this.host.who(side)));
    else if (ability === 'Anticipation') yield* this.say(this.text.get('PokemonsAbilityMadeItShudder', [this.abilityName(ability), name], this.host.who(side)));
    else this.stub(parts, 'ability announcement not shown yet');
  }

  /** A battler that cannot move this turn (decomp: the check's subscript). */
  private *cantLine(target: Side, reason: string, move: string, parts: string[]): Tick {
    const name = target.view.name;
    const say = (message: string, vars: string[]) => this.say(this.text.get(message, vars, this.host.who(target)));
    const status = CANT_MESSAGES[reason];
    if (status) yield* say(status, [name]);
    else if (reason === 'flinch') yield* say('PokemonFlinched', [name]);
    else if (reason === 'recharge') yield* say('PokemonMustRecharge', [name]);
    else if (reason === 'Attract') yield* say('PokemonIsImmobilizedByLove', [name]);
    else if (reason === 'move: Taunt') yield* say('PokemonCantUseMoveAfterTheTaunt', [name, this.moveName(move)]);
    else if (reason === 'Disable') yield* say('PokemonsMoveIsDisabled', [name, this.moveName(move)]);
    else if (reason === 'move: Imprison') yield* say('PokemonCantUseTheSealedMove', [name, this.moveName(move)]);
    else if (reason === 'Focus Punch') yield* say('PokemonLostItsFocusAndCouldntMove', [name]);
    else if (reason === 'ability: Truant') yield* say('PokemonIsLoafingAround', [name]);
    else if (reason === 'move: Gravity') yield* say('PokemonCantUseMoveBecauseOfGravity', [name, this.moveName(move)]);
    else if (reason === 'move: Heal Block') yield* say('PokemonCantUseMoveBecauseOfMove', [name, this.moveName(reason), this.moveName(move)]);
    else if (reason === 'nopp') yield* this.say(this.text.get('ButThereWasNoPPLeftForTheMove'));
    else if (reason === 'ability: Damp') {
      // The line is about Damp's holder, `[of]` the one it keeps from the move.
      const user = this.ofSide(parts);
      yield* this.say(this.text.get('PokemonsAbilityPreventsPokemonFromUsingMove', [name, this.abilityName(reason), user.view.name, this.moveName(move)], this.pair(target, user)));
    }
    else this.stub(['', 'cant', 'P', reason]);
  }

  /** Every other protocol line: the decomp's message for it, or a logged stub. */
  private *effectLine(parts: string[], from: string | undefined, used: UsedItem | null): Tick {
    const [, cmd = '', a = '', b = '', c = ''] = parts;
    const silent = parts.includes('[silent]');
    const effect = (x: string) => x.replace(/^(move|ability|item): /, '');
    const plain = (name: string, vars: string[] = []) => this.say(this.text.get(name, vars));
    const sided = (side: Side, name: string, vars: string[]) => this.say(this.text.get(name, vars, this.host.who(side)));
    const user = () => this.sideOf(this.lastMove!.user);
    switch (cmd) {
      case '-activate': {
        const t = this.sideOf(a);
        const e = effect(b);
        if (`move: ${e}` in DAMAGE_ANIMATIONS) this.trappers.set(t.id, this.ofSide(parts));
        if (e === 'Leppa Berry' || e === 'Quick Claw') yield* this.host.animateCommon('held_item_use', t);
        if (e === 'confusion') {
          yield* sided(t, 'PokemonIsConfused', [t.view.name]);
          yield* this.host.animateCommon('confusion', t);
        } else if (e === 'Protect' || e === 'Detect') yield* sided(t, 'PokemonProtectedItself', [t.view.name]);
        else if (e === 'Bind' || e === 'Wrap') {
          const src = this.ofSide(parts);
          yield* this.say(this.text.get(e === 'Bind' ? 'PokemonWasSqueezedByPokemon' : 'PokemonWasWrappedByPokemon', [t.view.name, src.view.name], this.pair(t, src)));
        } else if (e === 'Clamp') {
          const src = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonClampedPokemon', [t.view.name, src.view.name], this.pair(src, t)));
        } else if (e === 'Fire Spin' || e === 'Whirlpool') yield* sided(t, 'PokemonWasTrappedInAVortex', [t.view.name]);
        else if (e === 'Sand Tomb') yield* sided(t, 'PokemonWasTrappedBySandTomb', [t.view.name]);
        else if (e === 'Magma Storm') yield* sided(t, 'PokemonBecameTrappedBySwirlingMagma', [t.view.name]);
        else if (e === 'Attract') {
          const of = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonIsInLoveWithPokemon', [t.view.name, of.view.name], this.pair(t, of)));
          yield* this.host.animateCommon('infatuation', t);
        } else if (e === 'Safeguard') yield* sided(t, 'PokemonIsProtectedBySafeguard', [t.view.name]);
        else if (e === 'Mist') yield* sided(t, 'PokemonIsProtectedByMist', [t.view.name]);
        else if (e === 'Bide') yield* sided(t, 'PokemonIsStoringEnergy', [t.view.name]);
        else if (e === 'Lock-On' || e === 'Mind Reader') {
          const of = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonTookAimAtPokemon', [t.view.name, of.view.name], this.pair(t, of)));
        } else if (e === 'Magnitude') yield* plain('MagnitudeX', [c]);
        else if (e === 'Beat Up') yield* sided(t, 'PokemonsBeatUpAttack', [parts.find((x) => x.startsWith('[of] '))!.slice(5)]);
        else if (e === 'Endure') yield* sided(t, 'PokemonEnduredTheHit', [t.view.name]);
        else if (e === 'Feint') yield* sided(t, 'PokemonFellForTheFeint', [t.view.name]);
        else if (e === 'Struggle') yield* plain('PokemonHasNoMovesLeft', [t.view.name]);
        else if (e === 'trapped') yield* sided(t, 'PokemonCanNoLongerEscape', [t.view.name]);
        else if (e === 'Spite') yield* sided(t, 'ItReducedThePPOfPokemonsMoveByX', [t.view.name, this.moveName(c), parts[5] ?? '']);
        else if (e === 'Heal Bell') yield* plain('ABellChimed');
        else if (e === 'Forewarn') yield* this.say(this.text.uneven('forewarn', [t.view.name, this.abilityName(e), this.moveName(c)], this.host.who(t)));
        else if (e === 'Mimic') yield* this.say(this.text.uneven('learned', [t.view.name, this.moveName(c)], this.host.who(t)));
        else if (e === 'Sketch') yield* sided(t, 'PokemonSketchedMove', [t.view.name, this.moveName(c)]);
        else if (e === 'Skill Swap') yield* sided(t, 'PokemonSwappedAbilitiesWithItsTarget', [t.view.name]);
        else if (e === 'Lightning Rod' || e === 'Storm Drain') yield* sided(t, 'PokemonsAbilityTookTheAttack', [t.view.name, this.abilityName(e)]);
        else if (e === 'Sticky Hold') yield* sided(t, 'PokemonsAbilityMadeMoveIneffective', [t.view.name, this.abilityName(e), this.lastMove!.name]);
        else if (e === 'Suction Cups') yield* sided(t, 'PokemonAnchorsItselfWithAbility', [t.view.name, this.abilityName(e)]);
        else if (e === 'Ingrain') yield* sided(t, 'PokemonAnchoredItselfWithItsRoots', [t.view.name]);
        // The cure's own line follows (`cureStatus`, or the end of the confusion or infatuation).
        else if (b.startsWith('ability: ') && STATUS_ABILITIES.has(e)) this.abilityCure = e;
        else if (e === 'Leppa Berry') yield* sided(t, 'PokemonRestoredMovesPPUsingItsItem', [t.view.name, this.itemName(e), this.moveName(c)]);
        else if (e === 'Quick Claw') yield* sided(t, 'PokemonsItemLetItMoveFirst', [t.view.name, this.itemName(e)]);
        else if (e === 'Grudge') yield* sided(t, 'PokemonsMoveLostAllItsPPDueToTheGrudge', [t.view.name, this.moveName(c)]);
        else if (e === 'Snatch') yield* this.say(this.text.get('PokemonSnatchedPokemonsMove', [t.view.name, this.ofSide(parts).view.name], this.pair(t, this.ofSide(parts))));
        else if (e === 'Trick') yield* sided(t, 'PokemonSwitchedItemsWithItsTarget', [t.view.name]);
        else if (parts.includes('[broken]')) yield* sided(t, 'ItBrokeThroughPokemonsProtection', [t.view.name]);
        // The Flying types and Levitate's were told with Gravity's own line.
        else if (e === 'Gravity') {
          if (!this.flies(t)) yield* sided(t, 'PokemonCouldntStayAirborneBecauseOfGravity', [t.view.name]);
        }
        // Pursuit on a leaving Pokémon: only its own "used" line.
        else if (e !== 'Pursuit') this.stub(parts);
        return;
      }
      case '-start': {
        const t = this.sideOf(a);
        const e = effect(b);
        const n = t.view.name;
        if (silent) return;
        if (e === 'Magnet Rise') this.magnetRise.add(t.id);
        // Decomp subscript_held_item_dislike_flavor.
        // Thrash, Petal Dance and Outrage may end in the turn a berry was eaten.
        if (e === 'confusion' && used && !parts.includes('[fatigue]')) yield* sided(t, 'ForPokemonTheItemWasFlavor', [this.itemName(used.item), n, this.text.flavor(used.item)]);
        if (e === 'confusion') yield* this.host.animateCommon('confusion', t);
        else if (e === 'Focus Energy' && used) yield* this.host.animateCommon('held_item_use', t);
        else if (e === 'Attract' && from?.startsWith('item: ')) yield* this.host.animateCommon('held_item_use', this.ofSide(parts));
        if (e === 'confusion') yield* sided(t, parts.includes('[fatigue]') ? 'PokemonBecameConfusedDueToFatigue' : 'PokemonBecameConfused', [n]);
        else if (e === 'Focus Energy' && used) yield* sided(t, 'PokemonUsedTheItemToGetPumped', [n, this.itemName(used.item)]);
        else if (e === 'Focus Energy') yield* sided(t, 'PokemonIsGettingPumped', [n]);
        else if (e === 'Nightmare') yield* sided(t, 'PokemonBeganHavingANightmare', [n]);
        else if (e === 'Mimic') yield* this.say(this.text.uneven('learned', [n, this.moveName(c)], this.host.who(t)));
        else if (e === 'Foresight' || e === 'Miracle Eye') yield* this.say(this.text.get('PokemonIdentifiedPokemon', [user().view.name, n], this.pair(user(), t)));
        else if (e === 'Taunt') yield* sided(t, 'PokemonFellForTheTaunt', [n]);
        else if (e === 'Encore') yield* sided(t, 'PokemonReceivedAnEncore', [n]);
        else if (e === 'Disable') yield* sided(t, 'PokemonsMoveWasDisabled', [n, this.moveName(c)]);
        else if (e === 'Leech Seed') yield* sided(t, 'PokemonWasSeeded', [n]);
        else if (e === 'Aqua Ring') yield* sided(t, 'PokemonSurroundedItselfWithAVeilOfWater', [n]);
        else if (e === 'Ingrain') yield* sided(t, 'PokemonPlantedItsRoots', [n]);
        else if (e === 'Future Sight' || e === 'Doom Desire') yield* sided(t, 'PokemonForesawAnAttack', [n]);
        else if (e === 'Curse' && parts.some((x) => x.startsWith('[of] '))) {
          const of = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonCutItsOwnHPAndLaidACurseOnPokemon', [of.view.name, n], this.pair(of, t)));
        } else if (e === 'Yawn') {
          const of = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonMadePokemonDrowsy', [of.view.name, n], this.pair(of, t)));
        } else if (e === 'Attract' && !from) yield* sided(t, 'PokemonFellInLove', [n]);
        else if (e === 'Magnet Rise') yield* sided(t, 'PokemonLevitatedOnElectromagnetism', [n]);
        else if (e === 'Heal Block') yield* sided(t, 'PokemonWasPreventedFromHealing', [n]);
        else if (/^perish\d$/.test(e)) yield* sided(t, 'PokemonsPerishCountFellToX', [n, e.slice(6)]);
        else if (/^stockpile\d$/.test(e)) yield* sided(t, 'PokemonStockpiledX', [n, e.slice(9)]);
        else if (e === 'Uproar') yield* sided(t, parts.includes('[upkeep]') ? 'PokemonIsMakingAnUproar' : 'PokemonCausedAnUproar', [n]);
        else if (e === 'Bide') yield* sided(t, 'PokemonIsStoringEnergy', [n]);
        else if (e === 'Power Trick') yield* sided(t, 'PokemonSwitchedItsAttackAndDefense', [n]);
        else if (e === 'Attract' && from?.startsWith('ability: ')) {
          const owner = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonsAbilityInfatuatedPokemon', [owner.view.name, this.abilityName(from), n], this.pair(owner, t)));
        } else if (e === 'Attract' && from?.startsWith('item: ')) {
          const holder = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonsItemInfatuatedPokemon', [holder.view.name, this.itemName(from), n], this.pair(holder, t)));
        } else if (e === 'typechange' && from === 'ability: Color Change') yield* sided(t, 'PokemonsAbilityMadeItType', [n, this.abilityName(from), this.recordName('types', 'TYPE_', c)]);
        else if (e === 'typechange') yield* sided(t, 'PokemonTransformedIntoType', [n, this.recordName('types', 'TYPE_', c)]);
        else if (e === 'Charge') yield* sided(t, 'PokemonBeganChargingPower', [n]);
        else if (e === 'Torment') yield* sided(t, 'PokemonWasSubjectedToTorment', [n]);
        else if (e === 'Imprison') yield* sided(t, 'PokemonSealedTheOpponentsMoves', [n]);
        else if (e === 'Embargo') yield* sided(t, 'PokemonCantUseItemsAnymore', [n]);
        else if (e === 'Mud Sport') yield* plain('ElectricitysPowerWasWeakened');
        else if (e === 'Water Sport') yield* plain('FirePowerWasWeakened');
        // Decomp subscript_slow_start (on entry) and subscript_absorb_and_boost_fire_type_moves (Flash Fire's first absorb).
        else if (e === 'Slow Start') yield* sided(t, 'PokemonCantGetItGoingBecauseOfItsAbility', [n, this.abilityName(e)]);
        else if (e === 'Flash Fire') yield* sided(t, 'PokemonsAbilityRaisedThePowerOfItsFireTypeMoves', [n, this.abilityName(e)]);
        else this.stub(parts);
        return;
      }
      case '-end': {
        const t = this.sideOf(a);
        const e = effect(b);
        const n = t.view.name;
        if (silent) return;
        if ((e === 'confusion' && used && !used.told) || (e === 'Attract' && from?.startsWith('item: '))) yield* this.host.animateCommon('held_item_use', t);
        if (this.abilityCure) {
          yield* sided(t, 'PokemonCuredItsStatusWithItsAbility', [n, this.abilityName(this.abilityCure), this.text.condition(e.toLowerCase())]);
          this.abilityCure = null;
        } else if (e === 'confusion' && used) {
          // With a status, both cures are told at once.
          if (!used.told) yield* sided(t, 'PokemonsItemSnappedItOutOfConfusion', [n, this.itemName(used.item)]);
        } else if (e === 'confusion') yield* sided(t, 'PokemonSnappedOutOfConfusion', [n]);
        else if (e === 'Attract' && from?.startsWith('item: ')) yield* sided(t, 'PokemonCuredItsStatusUsingItsItem', [n, this.itemName(from), this.text.condition('attract')]);
        else if (from === 'move: Rapid Spin' && parts.includes('[partiallytrapped]')) {
          const trapper = this.trappers.get(t.id);
          if (!trapper) throw new Error(`battle: nobody trapped ${a}`);
          yield* this.say(this.text.get('PokemonGotFreeOfPokemonsMove', [n, trapper.view.name, this.moveName(e)], this.pair(t, trapper)));
        } else if (from === 'move: Rapid Spin') yield* sided(this.ofSide(parts), 'PokemonBlewAwayHazards', [this.ofSide(parts).view.name, this.moveName(e)]);
        else if (parts.includes('[partiallytrapped]')) yield* sided(t, 'PokemonWasFreedFromMove', [n, this.moveName(e)]);
        else if (e === 'Disable') yield* sided(t, 'PokemonIsNoLongerDisabled', [n]);
        else if (e === 'Encore') yield* sided(t, 'PokemonsEncoreEnded', [n]);
        else if (e === 'Taunt') yield* sided(t, 'PokemonsTauntWoreOff', [n, this.moveName('Taunt')]);
        else if (e === 'Bide') yield* sided(t, 'PokemonUnleashedEnergy', [n]);
        else if (e === 'Uproar') yield* sided(t, 'PokemonCalmedDown', [n]);
        else if (e === 'Stockpile') yield* sided(t, 'PokemonsStockpiledEffectWoreOff', [n]);
        else if (e === 'Power Trick') yield* sided(t, 'PokemonSwitchedItsAttackAndDefense', [n]);
        else if (e === 'Embargo') yield* sided(t, 'PokemonCanUseItemsAgain', [n]);
        else if (e === 'Heal Block') yield* sided(t, 'PokemonsMoveWoreOff', [n, this.moveName('Heal Block')]);
        else if (e === 'Magnet Rise') {
          this.magnetRise.delete(t.id);
          yield* this.say(this.text.uneven('electromagnetism', [n], this.host.who(t)));
        }
        // Decomp subscript_slow_start_end: the fifth turn's end.
        else if (e === 'Slow Start') yield* sided(t, 'PokemonFinallyGotItsActTogether', [n]);
        else this.stub(parts);
        return;
      }
      case '-singleturn': {
        const t = this.sideOf(a);
        const e = effect(b);
        if (e === 'Protect' || e === 'Detect') yield* sided(t, 'PokemonProtectedItself2', [t.view.name]);
        else if (e === 'Endure') yield* sided(t, 'PokemonBracedItself', [t.view.name]);
        else if (e === 'Follow Me') yield* sided(t, 'PokemonBecameTheCenterOfAttention', [t.view.name]);
        else if (e === 'Magic Coat') yield* sided(t, 'PokemonShroudedItselfWithMagicCoat', [t.view.name]);
        else if (e === 'Helping Hand') {
          // The helped battler, [of] the helper: "{helper} is ready to help {ally}!".
          const helper = this.ofSide(parts);
          yield* this.say(this.text.get('PokemonIsReadyToHelpPokemon', [helper.view.name, t.view.name], this.pair(helper, t)));
        }
        else if (e === 'Snatch') yield* sided(t, 'PokemonWaitsForATargetToMakeAMove', [t.view.name]);
        else if (e === 'Focus Punch') {
          const { id } = this.packMove(parts, e);
          yield* this.host.animateMove(id, t, t);
          yield* sided(t, 'PokemonIsTighteningItsFocus', [t.view.name]);
        }
        // Roost: the DS says nothing for the landing (the heal line follows).
        else if (e !== 'Roost') this.stub(parts);
        return;
      }
      case '-sidestart':
      case '-sideend': {
        if (from === 'move: Rapid Spin' || from === 'move: Defog') {
          yield* sided(user(), from === 'move: Defog' ? 'PokemonBlewAwayMove' : 'PokemonBlewAwayHazards', [user().view.name, this.moveName(effect(b))]);
          return;
        }
        const pair = (cmd === '-sidestart' ? SIDE_START : SIDE_END)[effect(b)];
        if (!pair) {
          this.stub(parts);
          return;
        }
        const message = this.ownSide(a) ? pair[0] : pair[1];
        yield* plain(message, message.includes('MoveEffectWoreOff') || message.includes('MoveRaised') ? [this.moveName(effect(b))] : []);
        return;
      }
      case '-weather': {
        if (a === 'none') {
          const w = this.weather && WEATHER[this.weather];
          this.weather = null;
          if (w) yield* plain(w[2]);
          return;
        }
        const w = WEATHER[a];
        if (!w && a !== 'Fog') {
          this.stub(parts);
          return;
        }
        this.weather = a;
        // Its animation, by the player's battler: after the line of every turn's end, before the one of an ability or of
        // the place's own weather (decomp subscript_weather_continues, _drizzle, _overworld_rain …); a move has its own.
        const falls = () => this.host.animateCommon(WEATHER_ANIMATIONS[a]!, this.host.battlers[0]!);
        if (parts.includes('[upkeep]')) {
          yield* plain(w ? w[1] : 'TheFogIsDeep');
          yield* falls();
          return;
        }
        if (from || !this.lastMove) yield* falls();
        if (!w) yield* plain('TheFogIsDeep');
        else if (from?.startsWith('ability: ')) {
          const of = this.ofSide(parts);
          yield* sided(of, w[3], [of.view.name, this.abilityName(from)]);
        } else yield* plain(w[0]);
        return;
      }
      case '-fieldstart':
      case '-fieldend':
        // By the move, its user's line; the place's own, and its end, the field's.
        if (effect(a) === 'Trick Room' && this.lastMove?.move === 'trickroom') yield* sided(user(), cmd === '-fieldstart' ? 'PokemonTwistedTheDimensions' : 'PokemonRestoredTheTwistedDimensions', [user().view.name]);
        else if (effect(a) === 'Trick Room') yield* plain(cmd === '-fieldstart' ? 'TheDimensionsBecameDistorted' : 'TheTwistedDimensionsReturnedToNormal');
        else if (effect(a) === 'Gravity') {
          this.magnetRise.clear();
          yield* plain(cmd === '-fieldstart' ? 'GravityIntensified' : 'GravityReturnedToNormal');
          // Decomp subscript_gravity_start: everyone in the air comes down, the fastest first.
          const flying = cmd === '-fieldstart' ? this.host.battlers.filter((x) => x.view.visible && this.flies(x)) : [];
          const speed = (x: Side) => this.host.activeSim(this.host.teams[x.id]!).getActionSpeed();
          for (const x of flying.sort((x, y) => speed(y) - speed(x))) yield* sided(x, 'PokemonCouldntStayAirborneBecauseOfGravity', [x.view.name]);
        }
        else this.stub(parts);
        return;
      case '-message':
        if (a === 'opensinnoh-defog') {
          const user = this.sideOf(b);
          yield* sided(user, 'PokemonBlewAwayTheDeepFogWithMove', [user.view.name, this.moveName(c)]);
        } else if (a === 'Custap Berry activated.' && used) {
          const user = this.sideOf(used.battler);
          yield* this.host.animateCommon('held_item_use', user);
          yield* sided(user, 'PokemonsItemLetItMoveFirst', [user.view.name, this.itemName(used.item)]);
        } else this.stub(parts);
        return;
      case '-fieldactivate':
        if (effect(a) === 'Perish Song') yield* plain('AllPokemonHearingTheSongWillFaintInThreeTurns');
        else if (effect(a) === 'Pay Day') {
          this.host.payDayUsed(this.sideOf(this.lastMove!.user));
          yield* plain('CoinsScatteredEverywhere');
        }
        else this.stub(parts);
        return;
      case '-copyboost': {
        // Psych Up: the user copies the target's stages.
        const t = this.sideOf(a);
        const of = this.sideOf(b);
        yield* this.say(this.text.get('PokemonCopiedPokemonsStatChanges', [t.view.name, of.view.name], this.pair(t, of)));
        return;
      }
      case '-setboost':
        if (from === 'move: Belly Drum') {
          yield* this.host.animateCommon('stat_boost', this.sideOf(a));
          yield* sided(this.sideOf(a), 'PokemonCutItsOwnHPAndMaximizedItsAttack', [this.sideOf(a).view.name]);
        } else if (from === 'ability: Anger Point') {
          yield* this.host.animateCommon('stat_boost', this.sideOf(a));
          yield* sided(this.sideOf(a), 'PokemonMaxedItsStatWithAbility', [this.sideOf(a).view.name, this.abilityName(from), this.text.stat(b)]);
        } else this.stub(parts);
        return;
      case '-transform': {
        // Decomp subscript_transform_into_target: BtlCmd_Transform copies the target's species, form and shininess (its
        // look, when it is itself transformed) and its gender, which the sprite keeps until the battler leaves.
        const t = this.sideOf(a);
        const of = this.sideOf(b);
        const look = of.view.look ?? { species: of.view.species, form: of.view.form, shiny: of.view.shiny, gender: of.view.gender };
        t.view.look = { ...look, gender: of.view.gender };
        const species = this.host.deps.registries.species.get(look.species)!.name;
        yield* this.say(this.text.get('PokemonTransformedIntoPokemon', [t.view.name, species], `${this.host.who(t)}Ally`));
        return;
      }
      case '-endability':
        yield* sided(this.sideOf(a), 'PokemonsAbilityWasSuppressed', [this.sideOf(a).view.name]);
        return;
      case '-swapboost': {
        const t = this.sideOf(a);
        const message = from === 'move: Power Swap' ? 'PokemonSwitchedAllAttackChangesWithItsTarget' : from === 'move: Guard Swap' ? 'PokemonSwitchedAllDefenseChangesWithItsTarget' : from === 'move: Heart Swap' ? 'PokemonSwitchedStatChangesWithTheTarget' : null;
        if (message) yield* sided(t, message, [t.view.name]);
        else this.stub(parts);
        return;
      }
      case '-hitcount':
        yield* plain('HitXTimes', [b]);
        return;
      case '-nothing':
        yield* this.host.hold(HALF_HOLD);
        yield* plain('ButNothingHappened');
        return;
      case '-notarget':
        yield* plain('ButThereWasNoTarget');
        return;
      case '-ohko':
        yield* this.host.hold(HALF_HOLD);
        yield* plain('ItsAOneHitKO');
        return;
      case '-clearallboost':
        yield* plain('AllStatChangesWereEliminated');
        return;
      case '-cureteam':
        if (from === 'move: Aromatherapy') yield* plain('ASoothingAromaWaftedThroughTheArea');
        else if (from === 'move: Heal Bell') yield* plain('ABellChimed');
        else this.stub(parts);
        for (const x of this.host.battlers) if ((x.id & 1) === (this.sideOf(a).id & 1)) x.view.status = 'none';
        return;
      case '-sethp': {
        yield* this.host.gauge(this.sideOf(a), this.lineHp(this.sideOf(a), b));
        if (!silent) yield* plain('TheBattlersSharedTheirPain');
        return;
      }
      case '-prepare': {
        const t = this.sideOf(a);
        const message = PREPARE[b];
        if (message) yield* sided(t, message, [t.view.name]);
        else this.stub(parts);
        if (this.outOfReach(t.mon)) t.view.visible = false;
        return;
      }
      case '-singlemove':
        // Rage's flag has no message (decomp subscript_set_rage_flag); Grudge's has.
        if (effect(b) === 'Grudge') yield* sided(this.sideOf(a), 'PokemonWantsTheFoeToBearAGrudge', [this.sideOf(a).view.name]);
        else if (effect(b) === 'Destiny Bond') yield* sided(this.sideOf(a), 'PokemonIsTryingToTakeItsFoeWithIt', [this.sideOf(a).view.name]);
        else if (effect(b) !== 'Rage') this.stub(parts);
        return;
      // White Herb's own line has told it.
      case '-clearnegativeboost':
        return;
      // The recharge turn's own line ("must recharge") comes with `cant`; hints are the sim's notes.
      case '-mustrecharge':
      case '-hint':
        return;
      default:
        this.stub(parts);
    }
  }

  /** Whether a battler is off the ground by its type or Levitate. */
  private flies(side: Side): boolean {
    const sim = this.host.activeSim(this.host.teams[side.id]!);
    return !sim.volatiles['ingrain'] && (sim.hasType('Flying') || sim.hasAbility('levitate'));
  }

  /** Why a move does nothing to a target (`isBlocked`), or what is told before its animation. */
  private *blockedLine(parts: string[]): Tick {
    this.readNames(parts);
    const [, cmd = '', a = ''] = parts;
    const from = parts.find((x) => x.startsWith('[from]'))?.slice(7).trim();
    const target = this.sideOf(a);
    const last = this.lastMove?.move;
    const ability = (name: string, message: string) => {
      this.showAbility(parts, name);
      this.nameAbility(parts, name);
      return this.say(this.text.get(message, [target.view.name, this.abilityName(name), this.lastMove!.name], this.host.who(target)));
    };
    if (cmd === '-activate') yield* this.effectLine(parts, from, null);
    // A stat at its end already, or both of a move's.
    else if (cmd === '-boost' || cmd === '-unboost') {
      const up = cmd === '-boost';
      if (parts[3] === 'stats') yield* this.say(this.text.get(up ? 'PokemonsStatsWontGoAnyHigher' : 'PokemonsStatsWontGoAnyLower', [target.view.name], this.host.who(target)));
      else yield* this.say(this.text.get(up ? 'PokemonsStatWontGoHigher' : 'PokemonsStatWontGoLower', [target.view.name, this.text.stat(parts[3]!)], this.host.who(target)));
    } else if (cmd === WHY) {
      const why = parts[3]!;
      if (why === 'memento') yield* this.say(this.text.get('ButItHadNoEffect'));
      else if (why === 'Oblivious' && last === 'captivate') yield* ability(why, 'PokemonsAbilityMadeMoveIneffective');
      else if (why === 'Oblivious' || why === 'Inner Focus') yield* ability(why, WHY_MESSAGES[why]!);
      else yield* this.say(this.text.get(WHY_MESSAGES[why]!, [target.view.name], this.host.who(target)));
    } else if (cmd === '-miss' && last === 'leechseed') {
      // Leech Seed's own words for a miss (decomp subscript_leech_seed_start).
      const missed = this.sideOf(parts[3]!);
      if (missed.substitute) yield* this.say(this.text.get('ButItFailed'));
      else yield* this.say(this.text.get('PokemonEvadedTheAttack', [missed.view.name], this.host.who(missed)));
    } else if (cmd === '-miss') {
      // Decomp subscript_missed: a move at several Pokémon, or one out of reach (Fly, Dig …), was avoided by its target.
      const missed = this.sideOf(parts[3]!);
      const reach = this.host.sim.dex.moves.get(this.lastMove!.id).target;
      if (reach === 'allAdjacentFoes' || reach === 'allAdjacent' || this.outOfReach(missed.mon)) yield* this.say(this.text.get('PokemonAvoidedTheAttack', [missed.view.name], this.host.who(missed)));
      else yield* this.say(this.text.uneven('missed', [target.view.name], this.host.who(target)));
    }
    else if (from?.startsWith('ability: ')) {
      const name = from.slice(9);
      // Leaf Guard keeps off what the move gives, worded as the status' own ability would. Yawn has one line for all.
      const message = last === 'yawn' && name !== 'Soundproof' ? 'PokemonsAbilityMadeItIneffective' : (IMMUNE_MESSAGES[name] ?? (name === 'Leaf Guard' ? LEAF_GUARD_MESSAGES[this.host.sim.dex.moves.get(this.lastMove!.id).status ?? ''] : undefined));
      if (message) yield* ability(name, message);
      else {
        this.showAbility(parts, name);
        this.host.deps.log.stub(`battle:protocol:-immune:${name}`, 'no message yet');
      }
    }
    // The moves that say themselves why they do nothing to a target (decomp effect_script_0265, subscript_infatuate, subscript_exchange_items, effect_script_0008).
    else if (last === 'captivate' && from === 'Oblivious') yield* ability('Oblivious', 'PokemonsAbilityMadeMoveIneffective');
    else if (last === 'captivate') yield* this.say(this.text.get('ItFailedToAffectPokemon', [target.view.name], this.host.who(target)));
    else if (last === 'trick' || last === 'switcheroo') yield* ability('Sticky Hold', 'PokemonsAbilityMadeMoveIneffective');
    else if (last === 'attract') yield* this.say(this.text.get('ButItFailed'));
    else if (last === 'dreameater' && (target.view.status !== 'sleep' || target.substitute)) yield* this.say(this.text.get('PokemonWasntAffected', [target.view.name], this.host.who(target)));
    else if (this.magnetRise.has(target.id) && this.host.sim.dex.moves.get(this.lastMove!.id).type === 'Ground') {
      const magnetRise = this.moveName('Magnet Rise');
      yield* this.say(this.text.get('PokemonEvadesGroundMovesWithAbility', [target.view.name, magnetRise], this.host.who(target)));
    }
    // A one-hit KO move on a higher level.
    else if (parts.includes('[ohko]')) yield* this.say(this.text.get('PokemonIsUnaffected', [target.view.name], this.host.who(target)));
    else yield* this.say(this.text.get('ItDoesntAffectPokemon', [target.view.name], this.host.who(target)));
  }

  /** What is told right after the hit it belongs to (`afterHit`). */
  private *afterHitLine(parts: string[]): Tick {
    this.readNames(parts);
    const [, cmd = '', a = '', b = ''] = parts;
    if (cmd === '-crit') yield* this.say(this.text.get('ACriticalHit'));
    else if (cmd === '-supereffective') yield* this.say(this.text.get('ItsSuperEffective'));
    else if (cmd === '-resisted') yield* this.say(this.text.get('ItsNotVeryEffective'));
    else if (b === 'move: Endure') yield* this.effectLine(parts, undefined, null);
    else {
      yield* this.host.animateCommon('held_item_use', this.sideOf(a));
      yield* this.say(this.text.get('PokemonHungOnUsingItsItem', [this.sideOf(a).view.name, this.itemName(b)], this.host.who(this.sideOf(a))));
    }
  }

  /**
   * What a move does, of its lines after `at`: its first line on someone it reaches. Where there is none and a line says
   * why, the DS tells that instead of the animation.
   */
  private reaches(lines: string[][], at: number): string[] | undefined {
    const user = lines[at]![2];
    for (let k = at + 1; k < lines.length && !ENDS.has(lines[k]![1]!); k++) {
      const l = lines[k]!;
      // Motor Drive's raise follows its own line.
      if (this.absorbed(l)) k += l[1] === '-ability' ? 1 : 0;
      else if (!isStuck(l) && ((isHit(l) && l[2] !== user) || l[1]!.endsWith('boost') || ['-start', '-status', '-sideend'].includes(l[1]!) || (l[1] === WHY && l[3] === 'memento'))) return l;
    }
    return undefined;
  }

  /** An ability takes the move in instead of being hit by it. */
  private absorbed(l: string[]): boolean {
    return (l[1] === '-heal' && l.some((x) => x.startsWith('[from] ') && ABSORBED.test(x.slice(7)))) || (l[1] === '-start' && ABSORBED.test(l[3] ?? '')) || (l[1] === '-ability' && l[3] === 'Motor Drive' && l[4] === 'boost');
  }

  /**
   * A move's animation after its "X used Y!" (decomp subscript_attack_message_and_animation): not when it
   * missed, failed or was blocked (for every target of a spread move), nor on a hidden charge line. A two-turn move animates its charge turn
   * (effect chance 0) and its attack turn (1, decomp subscript_charge_move_cleanup). A multi-hit move plays
   * it again before each later hit (`hitAnims`). False when the move shows none; true with the battle scene off too.
   */
  private *moveAnimation(lines: string[][], at: number, user: Side): Generator<void, boolean, void> {
    const line = lines[at]!;
    const move = this.packMove(line, line[3] ?? '').id;
    const targetIdent = line[4] ?? '';
    const rest: string[][] = [];
    for (let k = at + 1; k < lines.length && !ENDS.has(lines[k]![1]!); k++) rest.push(lines[k]!);
    const prepare = rest.findIndex((l) => l[1] === '-prepare');
    // Solar Beam in the sun names its charge and attacks at once.
    const atOnce = prepare >= 0 && rest[prepare + 1]?.[1] === '-anim';
    const prepares = prepare >= 0 && !atOnce;
    const effectChance = atOnce || (!prepares && this.charged.get(user.mon) === move) ? 1 : 0;
    if (prepares) this.charged.set(user.mon, move);
    else this.charged.delete(user.mon);
    // Substitute shows its doll with its own line.
    if (rest.some((l) => l[1] === '-start' && l[3] === 'Substitute')) return true;
    // Memento into a substitute plays all the same (decomp subscript_memento).
    const wasted = rest.find((l) => l[1] === WHY && l[3] === 'memento');
    if (line.includes('[still]') && prepare < 0 && !wasted) return false;
    if (line.some((x) => x.startsWith('[miss]') || x === '[notarget]')) return false;
    const nothing = (l: string[]) => isBlocked(l) || isStuck(l) || this.absorbed(l) || l[1] === '-fail' || l[1] === '-notarget';
    // A spread move that reaches one of its targets still plays, at that one.
    const spares = rest.some(nothing);
    const reached = spares ? this.reaches(lines, at) : undefined;
    if (spares && !reached) return false;
    // The defender: the move's (first) target; a spread move's animation reaches the defender's partner itself
    // (decomp: one animation, BATTLER_ROLE_DEFENDER_PARTNER). A move at the user's ally is friendly fire.
    const aim = wasted ?? (line.some((x) => x.startsWith('[spread]')) ? reached : undefined);
    const target = aim ? this.sideOf(aim[2]!) : targetIdent ? this.sideOf(targetIdent) : this.opposite(user);
    const hits = rest.filter(isHit).length;
    this.hitAnims = hits > 1 ? { move, user, target, played: false } : null;
    // Magnitude's power is rolled per use (the sim reports the magnitude: 4–10).
    const magnitude = rest.find((l) => l[1] === '-activate' && l[3] === 'move: Magnitude');
    const power = magnitude ? [10, 30, 50, 70, 90, 110, 150][Number(magnitude[4]) - 4] : undefined;
    yield* this.host.animateMove(move, user, target, effectChance, power);
    return true;
  }

  /** A substitute takes a hit, and may break (decomp subscript_hit_substitute). */
  private *hitSubstitute(target: Side, breaks: boolean, lines: string[][], at: number): Tick {
    const who = this.host.who(target);
    yield* this.nextHit(target);
    yield* this.hit(target, lines, at);
    yield* this.say(this.text.get('TheSubstituteTookDamageForPokemon', [target.view.name], who));
    if (!breaks) return;
    yield* this.host.substitute(target, false);
    yield* this.say(this.text.get('PokemonsSubstituteFaded', [target.view.name], who));
  }

  /** The later hits of a multi-hit move each play the move's animation first (decomp LoopMultiHit). */
  private *nextHit(target: Side): Tick {
    const h = this.hitAnims;
    if (h?.target !== target) return;
    if (h.played) yield* this.host.animateMove(h.move, h.user, h.target);
    h.played = true;
  }

  /**
   * The DS's generic hit: its sound by how effective the move was (told after the hits: `at` is the hit's line), and
   * the target blinks (Task_FlickerBattler: gone and back three times, 3 frames each; the move animations play separately).
   */
  private *hit(target: Side, lines: string[][] = [], at = 0): Tick {
    let sound: number = SE.hit;
    for (let k = at + 1; k < lines.length && !ENDS.has(lines[k]![1]!); k++) {
      const [, cmd = '', who = ''] = lines[k]!;
      if ((cmd === '-supereffective' || cmd === '-resisted') && this.sideOf(who) === target) sound = cmd === '-resisted' ? SE.hitWeak : SE.hitStrong;
    }
    this.host.engineSe(sound, target);
    for (let t = 0; t < 17; t++) {
      target.view.visible = t % 6 >= 3;
      yield;
    }
    target.view.visible = true;
  }

  /** The battler a protocol ident (`p1a: X`, multi `p3b: X`) names. */
  private sideOf(ident: string): Side {
    const b = this.host.battlers[this.host.battlerOf(ident)];
    if (!b) throw new Error(`battle: unknown battler ${ident}`);
    return b;
  }

  /** The first battler on the other side still standing (the default target of an animation), else its first. */
  private opposite(side: Side): Side {
    const others = this.host.battlers.filter((b) => (b.id & 1) !== (side.id & 1));
    return others.find((b) => b.view.visible) ?? others[0]!;
  }

  /** The decomp number of a Pokémon's ability, as the AI's memory keeps it (0: none; a mod's: its `like`'s). */
  private abilityNumber(mon: Pokemon): number {
    if (!mon.ability) return 0;
    const rec = this.host.deps.registries.abilities.get(mon.ability);
    if (!rec) throw new Error(`battle: unknown ability ${mon.ability}`);
    return runningNumbers(this.host.deps.registries.abilities).of(rec.like ?? rec.id)!;
  }

  private parseHp(s: string): number {
    const m = /^(\d+)(?:\/\d+)?/.exec(s);
    if (!m) throw new Error(`battle: cannot read HP "${s}"`);
    return Number(m[1]);
  }

  /** A protocol line's HP for a side, with what a level-up earlier in the batch added (a faint stays 0). */
  private lineHp(side: Side, s: string): number {
    const hp = this.parseHp(s);
    return hp ? hp + (this.host.levelHp.get(this.host.activeSim(this.host.teams[side.id]!)) ?? 0) : 0;
  }
}
