/**
 * The battle controller (wild and trainer singles, the first battle, the catching
 * tutorial). The sim is the "server" that resolves a turn; this is the DS battle controller around it
 * (decomp battle_controller_player.c): intro, command selection, the turn's messages and animations in the
 * decomp's order, exp and level-up, the result. Everything runs on the 30 Hz tick as one generator (`main`),
 * so a battle is a pure function of setup, seed and choices.
 *
 * The opposing side: a wild Pokémon (a random usable move), or a trainer's party driven by the ported trainer
 * AI (`createTrainerAi` over `createAiView`): switch, item, move, and the post-KO send-out.
 *
 * Battlers are the DS ids (0 the player, 1 the first enemy, 2 and 3 their
 * partners), each with its owner's party (a `Team` per battler). The `ai-partner` topology against two trainers
 * (decomp BATTLE_TYPE_TRAINER_WITH_AI_PARTNER, 75) runs on the sim's native `multi` format: p1 the player, p2 and
 * p4 the enemy trainers, p3 the AI partner, so every owner keeps its own reserve. The partner's and the enemies'
 * commands come from the same ported trainer AI, each with its own trainer's mask. The player loses when the
 * player's own party is out, whatever the partner has left (decomp BattleControllerPlayer_CheckBattleOver).
 *
 * The other topologies (docs/research/double-battles.md §6.3). A wild double with an AI partner (decomp
 * BATTLE_TYPE_AI_PARTNER, 74) runs on `multi` too: p2 and p4 each own one wild Pokémon. Trainer doubles (one
 * trainer, 3) and two trainers against the player alone (19) run on the sim's `doubles` format: battlers 0 and 2
 * are p1's two positions (the player's party, both commanded by the player), 1 and 3 p2's. In 19 the enemy sim
 * side holds both trainers' rosters; an owner map keeps them apart (replacements from the battler's own trainer,
 * an owner with no reserve leaves its slot empty, Roar drags from the owner, Beat Up, Assist and Heal Bell scan
 * the owner's party: the proof, sim/trainer-pair.proof.test.ts). The player's commands in a double: the
 * first battler, then the second, CANCEL going back unless the first used an item (the decomp's item id > 16
 * gate); items act when chosen (decomp BattleSystem_UseBagItem at menu time), balls when the turn runs.
 *
 * The bag (medicine, battle items), switching by choice and the replacement after a faint ("Use next Pokémon?") are
 * the "bag and party" section below. The bag and party sheets are menu apps the game hosts (`app()` / `appDone`).
 *
 * Parts in their own files: the sim's protocol lines as messages and animations (controller/protocol.ts), the ball and
 * the catch (controller/catching.ts), the send-outs' ball effects (controller/send-outs.ts), the trainer AI's view
 * (controller/ai-view.ts) and the target cursor (controller/target-screen.ts).
 */
import { type Battle as SimBattle, PRNG, toID } from '@pkmn/sim';
import { battlePokerus, addExp, bagCount, medicineEffect, PARTY_SIZE, removeItem, type Bag, type Button, calcStats, copyPlain, createPokemon, createRandomPokemon, ENGLISH, leadAbility, leadPid, runningNumbers, createTrainerPokemon, expGain, expShares, expForAll, expRoom, gainEvs, isShiny, maxPp, monGender, nameLengths, nsOf, Prng, randomIvs, rollWildHeldItem, setMoveSlot, updateFriendship, type BattleCondition, type Dex, type Id, type Pokemon, type Stats, type StatusCondition } from '@opensinnoh/core';
import { dexOf, HAND_TICKS, HGSS_PLAYER_CLASSES, keepsHmMove, isWildKind, MONEY_MAX, newGameRecord, trainerCapsule, type Battle, type BattleChoice, type BattleDeps, type BattleOwner, type BattleTopology, type BattleMoveView, type BattleOutcome, type BattlePrompt, type BattleResult, type BattlerView, type BattleSetup, type BattleView, type CreateBattle, type CryMod, type AppRequest, type AppResult, type BattleAnimation, type InputFrame, type Item, type Move, type PointingHand, type Trainer, pokeBallOf } from '@opensinnoh/contracts';
import { barColor, canEscape, EXP_PIXELS, gaugeFrame, gaugeCells, gaugeTemp, HP_PIXELS, moneyPenalty, prizeMoney } from './formulas.ts';
import { CAUGHT, SAFARI_STAGE_MAX, SAFARI_STAGE_START, safariScaled } from './catch.ts';
import { BattleText, plainText, type PartyString, type Who } from './messages.ts';
import { ESCAPE_MOVE, Lcrng, PASS_MOVE, pauseEndEffects, simData, simOwners, simSet, type SimData, type SimGameType } from './sim/dex.ts';
import { FORCE_OUT, trapper } from './sim/flee.ts';
import { itemAfter } from './sim/items.ts';
import { BATTLE_TYPE, BATTLE_TYPE_AI_PARTNER, BATTLE_TYPE_TAG_DOUBLES, BATTLE_TYPE_TRAINER_DOUBLES, BATTLE_TYPE_TRAINER_WITH_AI_PARTNER, ITEM_AI_CATEGORY, NO_SLOT } from './ai/constants.ts';
import { createTrainerAi, type TrainerAi } from './ai/choose.ts';
import { aiForgetBattler, aiResetSwitches, createAiMemory } from './ai/memory.ts';
import type { AiMemory } from './ai/view.ts';
import { createAiView } from './controller/ai-view.ts';
import { BALL_FLIGHT, ballInFlight, BROKE_FREE, Catching, type CatchingHost } from './controller/catching.ts';
import { bare, STATUS_FROM_SIM, type Side, type SimMon, type Team, type Tick } from './controller/host.ts';
import { obedienceRules, obeyLevel } from './controller/obedience.ts';
import { foundItem } from './controller/found-items.ts';
import { ProtocolPlayback, type ProtocolHost } from './controller/protocol.ts';
import { ballColor, Entrances, WILD_SHADE } from './controller/entrances.ts';
import { PartyGauges } from './controller/party-gauges.ts';
import { SendOuts, type SendOutHost } from './controller/send-outs.ts';
import { FANFARE, SE, SOUND_PAN } from './controller/sounds.ts';
import { TARGET_CANCEL, targetCursor } from './controller/target-screen.ts';
import { SCENE_BACK, TerrainFlash } from './controller/terrain-flash.ts';
import { AnimVm, animSupport, commonAnimation, moveAnimation, type AnimSound } from './anim/index.ts';
import { chooseCutIn, cutInTicks } from './cut-in.ts';
import { markedText, TEXT_SPEED, TextPrinter, toPrintOps } from '@opensinnoh/text';

/** The player's trainer class by base (male, female); other namespaces name Platinum's TRAINER_CLASS_PLAYER_*. */
const PLAYER_CLASSES: Record<string, [string, string]> = { heartgold: ['TRAINERCLASS_PKMN_TRAINER_ETHAN', 'TRAINERCLASS_PKMN_TRAINER_LYRA'] };
/**
 * Ticks a printed message stays before the next (A, B, X, Y or a tap ends it: `hold`): the battle scripts'
 * WaitButtonABTime 30, but for the lines whose script gives them more, less or nothing.
 */
const MESSAGE_HOLD = 30;
/** "Player defeated {Tr}!", before the trainer comes back (subscript_battle_won). */
const DEFEATED_HOLD = 15;
/** What ends a trainer battle: the trainer's own line, the prize and Pay Day's coins (subscript_battle_won). */
const LAST_WORDS_HOLD = 60;
/** From an experience message to its gauge; no button ends it (SEQ_GET_EXP_WAIT_MESSAGE_DELAY: 30 / 4). */
const EXP_DELAY = 7;
/** Ticks a refused move's message stays before the move list comes back (decomp Task_WaitForAlertMessagePrint: 40 frames, no button ends it). */
const ALERT_HOLD = 40;
/** Decomp PAYDAY_MAX. */
const PAY_DAY_MAX = 0xffff;
/** Decomp TrainerIsGymLeaderE4OrChampion, by either game's class names. */
const LEADER_CLASS = /^TRAINER_?CLASS_(LEADER|ELITE_FOUR|CHAMPION)(_|$)/;
/** A picture all in one colour (`BattlerView.tint`). */
const FULL_TINT = 16;
/** Decomp sEffectsAlwaysShown, but for the substitute's own. */
const SHOWN_BEHIND_DOLL = /^(weather_|escape_item$)/;
/** Decomp BattleDisplay_GetAnimHideFlags: the common animations without the foes' shadows, and without the healthboxes. */
const HIDES_SHADOWS = new Set(['damage_magma_storm', 'damage_whirlpool']);
const HIDES_HEALTHBOXES = /^(weather_|damage_(nightmare|leech_seed|wrap|fire_spin|clamp|sand_tomb|magma_storm|whirlpool)$)/;
const FADE_IN = 8;
const local = (id: Id) => id.slice(id.indexOf(':') + 1);
/** Where Burmy's cloak is of sand, and where of rubbish; elsewhere of leaves. */
const SANDY = new Set(['PLAIN', 'SAND', 'MOUNTAIN', 'CAVE', 'DISTORTION_WORLD', 'GIRATINA'].map((t) => `TERRAIN_${t}`));
const TRASHY = /^TERRAIN_(BUILDING|BRIDGE|AARON|BERTHA|FLINT|LUCIAN|CYNTHIA|BATTLE_)/;
/** Both sides slide in, 8 px a frame, once the terrain's flash has gone white. */
const SLIDE_IN = 34;
const HEALTHBOX_SLIDE = 160;
const HEALTHBOX_STEP = 24;
/**
 * Ticks before the healthboxes slide in (the battle scripts' WaitTime; no button ends it): from the scene's first tick
 * for a wild Pokémon's, from the throw for the leads, from the ball for any later one.
 */
const BOX_AFTER = { wild: 122, foeLead: 112, ownLead: 96, later: 72 };
/** From the scene's first tick to "You are challenged by …!" (subscript_start_encounter's WaitTime 96). */
const CHALLENGE_AT = 96;
/** The second healthbox of a double follows this many ticks after the first (BtlCmd_HealthBoxSlideInDelay). */
const SECOND_BOX = 4;
/** The second lead of a double leaves its ball this many ticks after the first (Task_ShowEncounter, Task_ThrowTrainerBall). */
const SECOND_LEAD = 12;
const FADE_OUT = 12;
/** The player's throw (trainer back sprite animation 1): the send-out happens here, the slide-out starts here. */
const THROW_SEND_OUT = 28;
const THROW_SLIDE_FROM = 24;
const THROW_SLIDE_STEP = 8;
/**
 * The enemy trainer leaves to the right at its first send-out (Task_ThrowTrainerBall: DS px per tick), past the edge of a
 * view wider than the DS's, while its ball lies at the Pokémon's place and opens this many ticks after the throw's start.
 */
const TRAINER_SLIDE_STEP = 5;
const TRAINER_OFF = 280;
const FOE_LEAD_OPENS = 23;
/** subscript_trainer_message's WaitButtonABTime 60: one battle-script step per frame, one frame per tick. */
const TRAINER_MESSAGE_WAIT = 60;
/**
 * An enemy trainer comes back to speak (Task_SlideTrainerIn, _Out): the DS x it comes from, where it stands (whichever of
 * two it is) and past which it is gone, and its px per tick.
 */
const TRAINER_BACK = { from: 336, at: 224, gone: 296, step: 5 };
/** Where the (first) enemy trainer stands as a battle begins, alone and with a second one: its view's `dx` counts from there. */
const TRAINER_HOME = { alone: 192, pair: 216 };
/** Decomp BATTLE_STATUS_FIRST_BATTLE (battle status mask; not a battle type, so the AI never sees it). */
const BATTLE_TYPE_CATCH_TUTORIAL = 1 << 10;
/** Decomp FieldBattleDTO_InitFrontierTrainer: AI_FLAG_BASIC | AI_FLAG_EVAL_ATTACK | AI_FLAG_EXPERT. */
const FRONTIER_AI = 0b111;
/** Decomp BATTLE_TYPE_ROAMER: a roaming Pokémon (contracts `WildSpec.roamer`). */
const BATTLE_TYPE_ROAMER = 1 << 8;
/** The catching tutorial's wait before the hand goes to BAG (decomp GetCatchTutorialLowHPInput: 60 frames). */
const TUTORIAL_WAIT = 60;
/** The Poké Balls in the counterpart's bag (decomp FieldBattleDTO_NewCatchingTutorial). */
const TUTORIAL_BALLS = 20;

const STATUS_TO_SIM: Record<StatusCondition, string> = { none: '', poison: 'psn', toxic: 'tox', burn: 'brn', paralysis: 'par', sleep: 'slp', freeze: 'frz' };
const SIM_STATS = { atk: 'attack', def: 'defense', spa: 'spAttack', spd: 'spDefense', spe: 'speed' } as const;

/** Item.battlePocket bits (decomp BATTLE_POCKET_MASK_*). */
const POCKET_BALLS = 1;
const POCKET_BATTLE_ITEMS = 2;
/** decomp BATTLE_USE_CATEGORY_ESCAPING (Poké Doll, Fluffy Tail). */
const BATTLE_USE_ESCAPE = 3;
/** Battle items' stat stages (ItemPartyParam) → sim boost ids and the stat names' bank keys. */
const ITEM_STAGES = { attack: 'atk', defense: 'def', spAttack: 'spa', spDefense: 'spd', speed: 'spe', accuracy: 'accuracy' } as const;
/** The level-up window's stats in order, with their names (`BattleText.stat`). */
const LEVEL_UP_STATS = [['hp', 'maxhp'], ['attack', 'atk'], ['defense', 'def'], ['spAttack', 'spa'], ['spDefense', 'spd'], ['speed', 'spe']] as const;
/** decomp MAX_STAT_STAGE above the neutral 6: +6. */
const MAX_BOOST = 6;
/** The stat names of the trainer AI's boosts, BATTLE_STAT_ATTACK (1) to BATTLE_STAT_ACCURACY (6). */
const AI_BOOST_STATS = ['atk', 'def', 'spe', 'spa', 'spd', 'accuracy'] as const;
/** What a trainer's cure says (decomp subscript_use_status_recovery), by the status's bit in the AI's condition. */
const FOE_CURE_TEXT = ['PokemonsItemCuredItsParalysis', 'PokemonsItemDefrostedIt', 'PokemonsItemCuredItsBurn', 'PokemonsItemCuredItsPoison', 'PokemonsItemWokeItUp'] as const;
/** The flutes a battle does not use up. */
const FLUTES = new Set(['ITEM_BLUE_FLUTE', 'ITEM_RED_FLUTE', 'ITEM_YELLOW_FLUTE']);
/** BattleParty_Text_* by core `MedicineMessage`. */
const MEDICINE_TEXT: Record<string, PartyString> = {
  revived: 'ItemRevivedPokemon',
  restored: 'ItemRestoredHealth',
  pp: 'ItemRestoredPP',
  sleep: 'ItemCuredSleep',
  poison: 'ItemCuredPoisoning',
  burn: 'ItemCuredBurn',
  freeze: 'ItemCuredFreeze',
  paralysis: 'ItemCuredParalysis',
  confusion: 'ItemCuredConfusion',
  attract: 'ItemCuredInfatuation',
  multiple: 'ItemCuredMultipleStatuses',
};

/**
 * What an AI battler does this turn, decided before the turn runs (the DS's command phase); `target` a battler id.
 * `escape`: a roamer flees (decomp AI_FLAG_ROAMING_POKEMON's Escape, BATTLE_CONTROL_RUN).
 */
type FoeAction = { kind: 'move'; slot: number; target?: number } | { kind: 'switch'; slot: number } | { kind: 'item'; item: number; category: number; condition: number } | { kind: 'pass' } | { kind: 'escape' };
/** An AI's item, and how many switches come before it. */
type DueItem = { user: Side; item: Extract<FoeAction, { kind: 'item' }>; after: number };

/**
 * The sim sides: singles and multi one per DS battler (multi: p1 player, p2 enemy, p3 partner, p4 second enemy);
 * doubles p1 the player's battlers 0 and 2, p2 the enemy's 1 and 3.
 */
const SIM_SIDES = ['p1', 'p2', 'p3', 'p4'] as const;
type SimSide = (typeof SIM_SIDES)[number];
const OWNERS: BattleOwner[] = ['player', 'enemy', 'partner', 'enemy2'];
/** The sim format of each topology. */
const GAME_TYPE: Record<BattleTopology, SimGameType> = { single: 'singles', double: 'doubles', 'trainer-pair': 'doubles', 'ai-partner': 'multi' };
/** The sim's move targets that take a chosen position (sim `targetTypeChoices`). */
const CHOSEN_TARGETS = new Set(['normal', 'any', 'adjacentAlly', 'adjacentAllyOrSelf', 'adjacentFoe']);
/**
 * The DS target screen's first cursor position (decomp BattleSystem_Cursor_Battler with no saved cursor): the
 * enemy's second slot (top left), its first, the player's first, the player's second.
 */
const TARGET_CURSOR_ORDER = [3, 1, 0, 2];

export const createBattle: CreateBattle = (setup, deps) => new BattleController(setup, deps);

class BattleController implements Battle, ProtocolHost, CatchingHost, SendOutHost {
  readonly dex: Dex;
  readonly text: BattleText;
  readonly sim: SimBattle;
  readonly data: SimData;
  readonly rng: Lcrng;
  /**
   * decomp battleCtx->speedRand: one draw per battler at the start and before each turn's moves (Quick Claw's
   * roll as the AI reads it). Its own stream, so the battle's other draws stay where they were.
   */
  private readonly speedRng: Lcrng;
  private speedRand: number[] = [];
  /** decomp battleCtx->powerMul as the last move left it (the AI's damage reads it). */
  powerMul = 10;
  /** Battlers whose Pokémon took a move's damage this turn (Revenge and Avalanche double then). */
  readonly hitThisTurn = new Set<number>();
  /** decomp battleMons[THEM].timesDamaged and trainerMessageFlags (cleared when the foe's Pokémon comes in). */
  foeTimesDamaged = 0;
  private readonly foeMessageFlags = new Set<string>();
  /** decomp SYSCTL_FIRST_DAMAGE_MSG_SHOWN (once a battle). */
  private firstDamageShown = false;
  private initialFieldLog: string[] = [];
  private readonly expAlive = new WeakMap<SimMon, Set<number>>();
  /** A foe fainted in the sim's action being run. */
  private foeFell = false;
  /** The AI's items still to use this turn (`itemOrder`), and the switches done since it began. */
  private foeItems: DueItem[] = [];
  private switchesRun = 0;
  /** Whose way back is told already (`withdraw`). */
  private withdrawn: Side | null = null;
  /** The sim's turn stands still after one of its actions (`stopBetween`). */
  private stopped = false;
  /** The foes that fainted in the move being told: their experience is due at its end (`payExp`). */
  private readonly expDue: Side[] = [];
  /** The player's Pokémon seen to faint in the lines being told. */
  private readonly fallen = new Set<SimMon>();
  /** The battlers by speed at the turn's start, the fastest first (decomp monSpeedOrder). */
  private speedOrder: number[] = [0, 1, 2, 3];
  /** The player's side: the player's party, or the counterpart's starter in the catching tutorial. */
  private readonly own: Team;
  private readonly foe: Team;
  /** Every battler's team by DS id: the player's and the foe's; with an AI partner also the partner's (2) and the second enemy's (3). */
  readonly teams: Team[];
  /** The (first) enemy trainer; null in wild battles. */
  readonly trainer: Trainer | null;
  /** Each battler's trainer by DS id (null for the player and wild Pokémon). */
  private readonly trainers: (Trainer | null)[];
  private readonly topology: BattleTopology;
  /** The sim format: one battler a side (singles), one sim side per battler (multi), two a sim side (doubles). */
  private readonly format: SimGameType;
  /** Each battler's owner (the view's `owner`). */
  private readonly owners: BattleOwner[];
  /** The battler the player commands now (0, or 2 in a double the player commands alone). */
  private actor = 0;
  /** Party slots picked to come in by the player's earlier command this turn (decomp: the second menu skips them). */
  private readonly reserved = new Set<number>();
  /** decomp BATTLE_TYPE_* mask (what the AI sees). */
  private readonly battleType: number;
  /**
   * A Battle Frontier battle (BATTLE_TYPE_FRONTIER, contracts `FrontierBattle`): the frontier trainers by their battle
   * `Trainer`, with their frontier ids (messages) and parties. No experience, prize, bag or blackout; RUN forfeits.
   */
  private readonly frontier: Map<Trainer, { id: number; party: Pokemon[] }> | null;
  /** The player forfeited (decomp PrintForfeitMessage): the battle ends lost without the trainer's lines. */
  private forfeited = false;
  private readonly ai: TrainerAi | null;
  readonly memory: AiMemory;
  /** Per enemy battler, the player's party slots that faced it since it came in (decomp the exp mask). */
  private readonly participants: Set<number>[];
  private readonly protocol: ProtocolPlayback;
  private readonly catching: Catching;
  private readonly sendOuts: SendOuts;
  private readonly gauges: PartyGauges;
  private readonly entrances: Entrances;
  private readonly script: Tick;
  private tick = 0;
  /** START toggles the friendly doubles healthboxes together, including later replacements. */
  private hpNumbers = false;
  turns = 0;
  private runAttempts = 0;
  private money: number;
  /** battleCtx->prizeMoneyMul: 2 once a battler holding an Amulet Coin has been out. */
  private prizeMul = 1;
  /** The cries to come, by the ticks left. */
  private cries: { side: Side; mod: CryMod; left: number }[] = [];
  /** battleCtx->payDayCount: 5 per level of the player's Pay Day users. */
  private payDay = 0;
  /** The level-up window while it is open. */
  private levelUp: BattleView['levelUp'] | null = null;
  private buttonWait = false;
  private input: InputFrame = { held: [], pressed: [], touch: null };
  private answer: BattleChoice | null = null;
  outcome: BattleOutcome | null = null;
  private result: BattleResult | null = null;
  /** The result while the exit fades (`ending`). */
  private leaving: BattleResult | null = null;
  private logPos = 0;
  /**
   * HP a level-up added (decomp: curHP += the new max HP − the old) to a Pokémon whose later lines in the batch being
   * played were written by the sim before it (the turn's end is one action of the sim): added to the HP those lines show.
   */
  levelHp = new Map<SimMon, number>();
  // View state.
  private transition: BattleView['transition'];
  private platforms = { enemyDx: 0, playerDx: 0 };
  /** The flash the scene opens with, until it is over. */
  private terrainFlash: TerrainFlash | null;
  private playerTrainer: BattleView['trainer'];
  private enemyTrainer: BattleView['enemyTrainer'] = null;
  /** The second enemy trainer's front sprite (two enemy trainers) and the AI partner's back sprite (a 2vs2). */
  private enemyTrainer2: NonNullable<BattleView['enemyTrainer2']> | null = null;
  private partnerTrainer: NonNullable<BattleView['partnerTrainer']> | null = null;
  /** The battlers by DS id (singles: the player's and the foe's). */
  readonly battlers: Side[];
  private message: BattleView['message'] = null;
  prompt: BattlePrompt | null = null;
  /** Move selection belongs to the Pokémon, so switching and doubles keep independent cursors. */
  private readonly moveCursor = new Map<Pokemon, number>();
  /** The healthboxes on their way in or out beside the script (decomp Healthbox_Task_Scroll), each after its `wait`. */
  private readonly sliding = new Map<Side, { wait: number; out: boolean }>();
  /** Each battler's last command button (decomp SaveActionMenuCursorPos), where its card's cursor starts; until another Pokémon comes in. */
  private readonly commandCursor = new Map<number, number>();
  private fade = 0;
  /** The open bag or party sheet was cancelled (back to the commands). */
  private cancelled = false;
  private readonly bag: Bag;
  /** The catching tutorial's hand (`handPress`). */
  private hand: PointingHand | null = null;
  /** Decomp BattleSystem ballsThrown (the TV's Catch That Pokémon Show). */
  private ballsThrown = 0;
  /** The victory music has started (decomp expJinglePlayed). */
  private victoryPlayed = false;
  /** The trainer's Pokémon sent out so far (BattleResult.seen). */
  private readonly seen: Id[] = [];
  /** Foes that fainted (`BattleResult.defeated`). */
  private defeated = 0;
  /** Party slots that levelled up (decomp leveledUpMonsMask). */
  private readonly levelled = new Set<number>();
  /** Party slots the first battler sent out (decomp battleParticipantMask[0]). */
  private readonly sent = new Set<number>();
  /** decomp battleCtx->hpTemp: the foe's HP when the player's Pokémon came in (the recall message). */
  private foeHpAtSwitch = 0;
  /** The battle animation playing, and how many have played (each seeds its particles). */
  private anim: AnimVm | null = null;
  private animCount = 0;
  /**
   * A Safari battle (BATTLE_TYPE_SAFARI): the balls left, the catch stage and escape count (decomp
   * safariCatchStage, safariEscapeCount) and the player's Safari healthbox. Null in other battles.
   */
  readonly safari: { balls: number; stage: number; escape: number; healthbox: { visible: boolean; dx: number } } | null;

  constructor(
    readonly setup: BattleSetup,
    readonly deps: BattleDeps,
  ) {
    const reg = deps.registries;
    this.dex = dexOf(reg);
    this.text = new BattleText(reg);
    this.data = simData(reg, deps.log);
    this.money = deps.money;
    this.bag = deps.bag;
    const prng = new Prng(deps.seed);
    const rng = { next: () => prng.next(), below: (n: number) => prng.below(n) };
    const ball = pokeBallOf(reg);

    // A frontier battle's trainers are its own (FieldBattleDTO_InitFrontierTrainer): a battle `Trainer` per frontier
    // trainer, the facility's AI flags (the tower's AI_FLAG_BASIC | EVAL_ATTACK | EXPERT), no items, its party as built by
    // the facility.
    const frontier = setup.frontier;
    if (frontier && (setup.kind !== 'trainer' || setup.trainers.length || setup.wild.length || setup.partner)) {
      throw new Error('battle: a frontier battle is a trainer battle with only its frontier trainers');
    }
    const frontierTrainers = new Map<Id, Trainer>();
    this.frontier = frontier ? new Map() : null;
    const frontierTrainer = (ft: NonNullable<BattleSetup['frontier']>['trainers'][number], key: string): Id => {
      const t: Trainer = { id: `frontier:${key}:${ft.id}` as Id, name: ft.name, class: ft.class, className: ft.className, gender: 'none', double: false, party: [], items: [], ai: frontier!.ai ?? FRONTIER_AI, classPrize: 0, messages: {} };
      frontierTrainers.set(t.id, t);
      this.frontier!.set(t, { id: ft.id, party: ft.party });
      return t.id;
    };
    const trainerIds = frontier ? frontier.trainers.map((ft, i) => frontierTrainer(ft, String(i))) : setup.trainers;
    // Multi with an AI partner (BATTLE_TYPE_FRONTIER_WITH_AI_PARTNER): the partner in battler 2.
    const partnerId = frontier?.partner ? frontierTrainer(frontier.partner, 'partner') : setup.partner;
    const trainerRecord = (id: Id): Trainer => {
      const t = frontierTrainers.get(id) ?? reg.trainers.get(id);
      if (!t) throw new Error(`battle: unknown trainer ${id}`);
      return t;
    };
    const party = (t: Trainer): Team => {
      const own = this.frontier?.get(t);
      if (own) return { party: own.party, sims: [], active: 0 };
      // Decomp trainer_data.c → Pokemon_SetBallSeal: a member with cbSeal n ≥ 1 carries trainer capsule n − 1.
      const capsuled = (m: Trainer['party'][number], mon: Pokemon): Pokemon => {
        if (!m.ballSeal) return mon;
        const seals = newGameRecord(reg).seals;
        if (!seals) throw new Error(`battle: ${t.id} has ball capsules but the packs have no NewGame.seals`);
        return { ...mon, capsule: trainerCapsule(seals, m.ballSeal) };
      };
      return { party: t.party.map((m) => capsuled(m, createTrainerPokemon(this.dex, m, this.trainerName(t), ball))), sims: [], active: 0 };
    };
    const wildMon = (spec: BattleSetup['wild'][number]): Pokemon => {
      const mon = spec.roamer ? this.roamerMon(spec, ball) : createRandomPokemon(this.dex, rng, {
        // A Poké Radar shiny patch (CreateWildMonShinyWithGenderOrNature): a PID shiny with the player's OT id.
        // Synchronize and Cute Charm in the lead pick one too.
        pid: leadPid(this.dex, deps.party, spec, rng, spec.shiny ? deps.player.trainerId : undefined),
        species: spec.species,
        form: spec.form ?? 0,
        level: spec.level,
        trainer: { otId: deps.player.trainerId, otName: deps.player.name, otGender: deps.player.gender },
        ball,
        met: { zone: deps.met.zone, level: spec.level, date: deps.met.date },
        // A pack's static encounter (contracts StaticEncounter): its set IVs, moves and held item, no roll for them.
        ...(spec.ivs ? { ivs: spec.ivs } : {}),
        ...(spec.moves ? { moves: spec.moves } : {}),
        heldItem: spec.heldItem ?? rollWildHeldItem(this.dex.form(spec.species, spec.form ?? 0), rng, leadAbility(deps.party) === 'COMPOUND_EYES'),
      });
      if (spec.fateful) mon.fatefulEncounter = true;
      return mon;
    };
    const wildTeam = (spec: BattleSetup['wild'][number]): Team => ({ party: [wildMon(spec)], sims: [], active: 0 });
    /** The second battler of an owner with two out: the same party (and sims), its own active slot. */
    const second = (t: Team): Team => ({ party: t.party, sims: [], active: -1 });
    this.topology = setup.topology ?? 'single';
    this.format = GAME_TYPE[this.topology];
    this.owners = OWNERS.slice();
    const reject = (what: string): never => {
      throw new Error(`battle: ${what}, not ${JSON.stringify({ kind: setup.kind, trainers: trainerIds, wild: setup.wild.length, partner: partnerId })}`);
    };
    let enemy2: Team | null = null;
    let partner: Team | null = null;
    if (this.topology === 'ai-partner' && setup.kind === 'trainer') {
      // Decomp Encounter_NewVsTrainer: two distinct enemy trainers and a partner (type 75).
      if (trainerIds.length !== 2 || trainerIds[0] === trainerIds[1] || setup.wild.length || !partnerId) reject('an ai-partner trainer battle takes two distinct enemy trainers and a partner');
      const [first, other] = trainerIds.map(trainerRecord) as [Trainer, Trainer];
      const ally = trainerRecord(partnerId!);
      this.trainer = first;
      this.trainers = [null, first, ally, other];
      this.foe = party(first);
      partner = party(ally);
      enemy2 = party(other);
      this.battleType = BATTLE_TYPE_TRAINER_WITH_AI_PARTNER;
    } else if (this.topology === 'ai-partner' && setup.kind === 'wild') {
      // Decomp WildEncounters_TryWildEncounter with a partner: the partner trainer in battler 2, two wild Pokémon
      // in battlers 1 and 3 (type 74).
      if (setup.wild.length !== 2 || trainerIds.length || !partnerId) reject('a wild ai-partner battle takes two wild Pokémon and a partner');
      const ally = trainerRecord(partnerId!);
      this.trainer = null;
      this.trainers = [null, null, ally, null];
      this.foe = wildTeam(setup.wild[0]!);
      partner = party(ally);
      enemy2 = wildTeam(setup.wild[1]!);
      this.battleType = BATTLE_TYPE_AI_PARTNER;
    } else if (this.topology === 'double') {
      // One trainer with two out (type 3): its two battlers share its party (decomp BattleSystem_GetParty by side).
      if (setup.kind !== 'trainer' || trainerIds.length !== 1 || setup.wild.length || partnerId) reject('a trainer double takes one trainer');
      const trainer = trainerRecord(trainerIds[0]!);
      this.trainer = trainer;
      this.trainers = [null, trainer, null, trainer];
      this.foe = party(trainer);
      enemy2 = second(this.foe);
      this.owners[2] = 'player';
      this.owners[3] = 'enemy';
      this.battleType = BATTLE_TYPE_TRAINER_DOUBLES;
    } else if (this.topology === 'trainer-pair') {
      // Two enemy trainers against the player alone (type 19): each enemy battler from its own trainer's party.
      if (setup.kind !== 'trainer' || trainerIds.length !== 2 || trainerIds[0] === trainerIds[1] || setup.wild.length || partnerId) reject('a trainer pair takes two distinct enemy trainers and no partner');
      const [first, other] = trainerIds.map(trainerRecord) as [Trainer, Trainer];
      this.trainer = first;
      this.trainers = [null, first, null, other];
      this.foe = party(first);
      enemy2 = party(other);
      this.owners[2] = 'player';
      this.battleType = BATTLE_TYPE_TAG_DOUBLES;
    } else if (this.topology !== 'single') {
      throw new Error(`battle: an ${this.topology} ${setup.kind} battle does not exist`);
    } else if (setup.kind === 'trainer' || setup.kind === 'first') {
      if (trainerIds.length !== 1 || setup.wild.length || partnerId) throw new Error(`battle: a single ${setup.kind} battle takes one trainer, not ${JSON.stringify(trainerIds)}`);
      const trainer = trainerRecord(trainerIds[0]!);
      if (trainer.double) throw new Error(`battle: ${trainer.id} is a double battle trainer (topology double)`);
      this.trainer = trainer;
      this.trainers = [null, trainer];
      this.foe = party(trainer);
      this.battleType = BATTLE_TYPE.TRAINER;
    } else {
      if (setup.wild.length !== 1 || trainerIds.length || partnerId) throw new Error(`battle: a single ${setup.kind} battle takes one wild Pokémon`);
      this.trainer = null;
      this.trainers = [null, null];
      this.foe = wildTeam(setup.wild[0]!);
      this.battleType = setup.kind === 'tutorial' ? BATTLE_TYPE_CATCH_TUTORIAL : setup.kind === 'safari' ? BATTLE_TYPE.SAFARI : setup.wild[0]!.roamer ? BATTLE_TYPE_ROAMER : 0;
    }
    if (setup.kind === 'safari') {
      const balls = setup.safariBalls;
      if (balls === undefined || !Number.isInteger(balls) || balls < 1) throw new Error(`battle: a Safari battle needs its Safari Balls, not ${String(balls)}`);
      if (setup.wild[0]!.roamer) throw new Error('battle: a Safari battle against a roamer does not exist');
      this.safari = { balls, stage: SAFARI_STAGE_START, escape: SAFARI_STAGE_START, healthbox: { visible: false, dx: 0 } };
    } else {
      if (setup.safariBalls !== undefined) throw new Error(`battle: only a Safari battle takes Safari Balls (${setup.kind})`);
      this.safari = null;
    }

    if (setup.kind === 'tutorial') {
      // Decomp FieldBattleDTO_NewCatchingTutorial: the counterpart's starter, level 5, random IVs, never shiny.
      const cp = setup.counterpart;
      if (!cp) throw new Error('battle: the catching tutorial needs its counterpart');
      const mon = createPokemon(this.dex, { species: cp.species, form: 0, level: 5, pid: prng.next(), ivs: randomIvs(rng), otId: 0, otName: cp.name, otGender: cp.gender, ball, heldItem: null });
      if (isShiny(mon.otId, mon.pid)) mon.pid ^= 0x10000000;
      this.own = { party: [mon], sims: [], active: 0 };
      this.bag = { [this.item(ball).pocket]: [{ item: ball, count: TUTORIAL_BALLS }] };
    } else this.own = { party: frontier ? frontier.party : deps.party, sims: [], active: 0 };
    // Decomp BattleSys_New: facing a Gym Leader, an Elite Four member or a Champion does it, won or lost.
    if ([this.trainers[1], this.trainers[3]].some((t) => t && LEADER_CLASS.test(bare(t.class)))) for (const mon of this.own.party) updateFriendship(this.dex, mon, 'beatLeader');
    if (frontier) this.battleType |= BATTLE_TYPE.FRONTIER;
    // Battler 2: the AI partner, or in the doubles format the player's second Pokémon out.
    if (this.format === 'doubles') partner = second(this.own);
    this.teams = partner && enemy2 ? [this.own, this.foe, partner, enemy2] : [this.own, this.foe];

    const simPrng = new PRNG('sodium,00000000000000000000000000000000');
    (simPrng as unknown as { rng: Lcrng }).rng = new Lcrng(prng.next());
    this.rng = new Lcrng(prng.next());
    this.speedRng = new Lcrng(prng.next());
    this.drawSpeedRand();

    // The leads: each battler's first Pokémon that can fight (the second battler of a shared party the next one).
    this.teams.forEach((team, b) => {
      const taken = this.teams.slice(0, b).filter((t) => t.party === team.party).map((t) => t.active);
      team.active = team.party.findIndex((m, i) => !m.isEgg && m.hp > 0 && !taken.includes(i));
      if (team.active >= 0) return;
      if (b === 0) throw new Error('battle: the party has no Pokémon that can fight');
      if (b === 2 && this.format === 'doubles') throw new Error('battle: a double battle needs two Pokémon that can fight (decomp: the sight check and CheckHasTwoAliveMons)');
      throw new Error(`battle: the ${this.owners[b]} has no Pokémon that can fight`);
    });
    // strictChoices: a choice the sim refuses throws (it would wait for a valid one forever otherwise).
    this.sim = this.data.createBattle(setup.kind, this.format, { prng: simPrng, strictChoices: true }, {
      weather: setup.weather,
      terrain: setup.terrain,
      frontier: !!setup.frontier,
      rules: {
        // Snapshot native HP before later moves/residuals, including KOs without HP log lines (Self-Destruct).
        // Run after the other faint callbacks, which may themselves KO a participant (e.g. Destiny Bond).
        onFaintPriority: -100,
        onFaint: (fainted: SimMon) => {
          if (!(fainted.side.n & 1)) return;
          this.foeFell = true;
          pauseEndEffects(this.sim);
          this.noteStanding(fainted);
        },
        ...(frontier ? {} : obedienceRules({ max: obeyLevel(deps.badges), traded: (sim) => this.traded(sim), rand16: () => this.rng.next16() })),
      },
    });
    if (this.format === 'doubles') {
      this.addSide('p1', [this.teams[0]!, this.teams[2]!]);
      this.addSide('p2', [this.teams[1]!, this.teams[3]!]);
      if (this.topology === 'trainer-pair') this.ownerAdapter();
    } else this.teams.forEach((team, b) => this.addSide(SIM_SIDES[b]!, [team]));
    // The sim's start (inside the last setPlayer) counts every team member as left; one that entered the battle
    // fainted is not, or the side never runs out and a lost battle asks the fainted Pokémon for a command.
    for (const side of this.sim.sides) side.pokemonLeft = (side.pokemon as SimMon[]).filter((m) => !m.fainted).length;
    if (this.format === 'multi' && !frontier) this.storyResult();
    if (this.battleType === BATTLE_TYPE_ROAMER) this.roamerEscape();
    this.stopBetween();
    // The sim ran the battle's start inside setPlayer: both send-outs, then the switch-in effects (Intimidate,
    // Pressure, weather abilities, a berry eaten at once). The intro draws the send-outs; the effects play
    // after "Go! X!" like any other lines (decomp: the switch-in effects run once both battlers are out).
    const log = this.sim.log;
    let last = log.length - 1;
    while (last >= 0 && !log[last]!.startsWith('|switch|')) last--;
    this.initialFieldLog = log.slice(0, last + 1).filter((l) => l.startsWith('|-weather|') || l.startsWith('|-fieldstart|'));
    this.logPos = last + 1;

    this.terrainFlash = TerrainFlash.of(deps, setup, (n) => this.engineSe(n));
    this.ai = this.trainers.some((t) => t) ? createTrainerAi(reg) : null;
    this.memory = createAiMemory(this.battleType, this.trainers.map((t) => (t ? t.items.map((i) => runningNumbers(this.deps.registries.items).of(i)!) : [])));

    const ns = newGameRecord(reg).id.slice(0, newGameRecord(reg).id.indexOf(':'));
    // The catching lesson is the counterpart's; only the player's own picture follows the HGSS look.
    const lesson = setup.kind === 'tutorial';
    const gender = lesson ? setup.counterpart!.gender : deps.player.gender;
    const playerClass = deps.player.hgssLook && !lesson ? (HGSS_PLAYER_CLASSES[gender] as Id) : `${ns}:${PLAYER_CLASSES[ns]?.[gender === 'male' ? 0 : 1] ?? `TRAINER_CLASS_PLAYER_${gender === 'male' ? 'MALE' : 'FEMALE'}`}` as Id;
    this.playerTrainer = reg.trainerSprites.has(playerClass) ? { class: playerClass, dx: 0, throwTick: null } : null;
    this.battlers = this.teams.map((team, b) => this.side(team.party[team.active]!, b));
    this.participants = this.teams.map((_, b) => new Set(b & 1 ? this.playerOut() : []));
    this.protocol = new ProtocolPlayback(this);
    this.catching = new Catching(this);
    this.sendOuts = new SendOuts(this);
    this.entrances = new Entrances(this);
    // decomp PartyGaugeData_New: two enemy trainers' row, and in the Frontier's battles with a partner both sides'.
    this.gauges = new PartyGauges(this, (b) => (b & 1 ? this.twoTrainers : this.format === 'multi' && frontier !== undefined));
    // The Frontier starts its battles itself, from a black screen: the cut-ins are the field's (decomp encounter.c).
    this.transition = frontier ? null : this.cutIn();
    if (frontier) this.fade = 1;
    this.script = this.main();
  }

  /**
   * Type 19's owner map on the one enemy sim side (sim/trainer-pair.proof.test.ts): each member's trainer (battler
   * 1's or 3's) for the owner-aware moves (`simOwners`); a fainted battler whose trainer has no reserve is not
   * flagged for a replacement although the other trainer has some (the slot stays empty; decomp: the replacement
   * scans the battler's own party); Roar and Whirlwind drag a member of the dragged-out battler's trainer. Baton Pass,
   * U-turn, Healing Wish and the like look for a reserve of the user's trainer only (`canSwitch`).
   */
  private ownerAdapter(): void {
    const side = this.sim.p2;
    for (const b of [1, 3]) for (const m of this.teams[b]!.sims) if (m) simOwners.set(m, b);
    const reserve = (owner: number) => (side.pokemon as SimMon[]).filter((p, i) => i >= side.active.length && !p.fainted && simOwners.get(p) === owner);
    const sim = this.sim as unknown as { checkFainted(): void; sample<T>(a: T[]): T; runEvent(e: string, p: unknown): unknown };
    const checkFainted = sim.checkFainted.bind(this.sim);
    sim.checkFainted = () => {
      checkFainted();
      for (const p of side.active as SimMon[]) if (p?.fainted && !reserve(simOwners.get(p)!).length) p.switchFlag = false;
    };
    const canSwitch = this.sim.canSwitch.bind(this.sim);
    this.sim.canSwitch = (s) => {
      if (s !== side) return canSwitch(s);
      // During a move: the one it switches (Roar's target, else the user). Before a switch request: the flagged ones.
      const { activeMove, activePokemon, activeTarget } = this.sim;
      const asked = activeMove ? [FORCE_OUT.has(activeMove.id) ? activeTarget! : activePokemon!] : side.active.filter((p) => p?.switchFlag);
      if (!asked.length) return canSwitch(s);
      return asked.reduce((n, p) => n + reserve(simOwners.get(p)!).length, 0);
    };
    const actions = this.sim.actions as unknown as { dragIn(s: unknown, pos: number): boolean; switchIn(p: SimMon, pos: number, effect: null, dragged: boolean): boolean };
    const dragIn = actions.dragIn.bind(actions);
    actions.dragIn = (s, pos) => {
      if (s !== side) return dragIn(s, pos);
      const out = side.active[pos] as SimMon | undefined;
      if (!out) throw new Error('battle: nothing to drag out');
      const pool = reserve(simOwners.get(out)!);
      if (!pool.length || !out.hp) return false;
      if (!sim.runEvent('DragOut', out)) return false;
      return actions.switchIn(sim.sample(pool), pos, null, true);
    };
  }

  /** The player's party slots out now and standing (a new foe's exp participants; decomp sideGetExpMask). */
  private playerOut(): number[] {
    return this.playerBattlers()
      .map((b) => this.teams[b]!.active)
      .filter((i) => i >= 0)
      .filter((i) => !this.own.sims[i] || this.own.sims[i]!.hp > 0);
  }

  /** The battlers the player's own party stands in: 0, and 2 in the doubles format (types 3 and 19). */
  private playerBattlers(): number[] {
    return this.format === 'doubles' ? [0, 2] : [0];
  }

  /** The player commands this battler (its party is the player's). */
  private isPlayer(b: number): boolean {
    return b === 0 || (b === 2 && this.format === 'doubles');
  }

  /** The player's first battler and the first enemy (singles: the two battlers). */
  private get player(): Side {
    return this.battlers[0]!;
  }

  /** The battler the player commands now (`actor`) and its team. */
  private get acting(): Side {
    return this.battlers[this.actor]!;
  }

  get enemy(): Side {
    return this.battlers[1]!;
  }

  /** Two battlers a side (every topology but `single`). */
  get doubles(): boolean {
    return this.topology !== 'single';
  }

  /**
   * Decomp BattleControllerPlayer_CheckBattleOver for an AI partner (74, 75; not the Frontier's, whose partner fights on alone): the battle is lost once the player's own
   * party is out, even with the partner still standing, and won once both enemy parties are out; both at once is a
   * draw (BATTLE_RESULT_WIN | LOSE). The sim's own check (the combined allied parties) never decides it. A wild
   * double (74) is won the same way: both wild Pokémon fainted.
   */
  private storyResult(): void {
    const out = (side: number) => (this.sim.sides[side]!.pokemon as SimMon[]).every((m) => m.fainted);
    const sim = this.sim as unknown as { checkWin(): boolean | undefined; win(side?: unknown): boolean };
    sim.checkWin = () => {
      const lost = out(0);
      const won = out(1) && out(3);
      if (!lost && !won) return false;
      sim.win(lost && won ? undefined : won ? this.sim.sides[0] : this.sim.sides[1]);
      return true;
    };
  }

  // ---------- public ----------

  step(input: InputFrame): void {
    if (this.result) throw new Error('battle: step after the battle ended');
    this.input = input;
    // An answer already given (the card answers between ticks) waits for the script: a key press for the same
    // prompt in this tick is not a second answer.
    if (this.prompt && !this.answer && this.setup.kind !== 'tutorial') {
      const { prompt } = this;
      const at = 'cursor' in prompt ? prompt.cursor : 0;
      // One button a tick, as in the menus: the rest are dropped once one has moved the cursor or answered.
      for (const b of input.pressed) {
        this.navigate({ ...input, pressed: [b] });
        if (this.answer || this.prompt !== prompt || ('cursor' in prompt && prompt.cursor !== at)) break;
      }
      if (this.prompt === prompt && 'cursor' in prompt && prompt.cursor !== at) this.engineSe(SE.confirm);
    }
    this.script.next();
    this.sendOuts.tick();
    if (this.terrainFlash && !this.transition && !this.terrainFlash.tick()) this.terrainFlash = null;
    this.gauges.tick();
    this.slideTick();
    this.entrances.tick();
    this.cries = this.cries.filter((c) => {
      if (c.left-- > 0) return true;
      this.cry(c.side, c.mod, true);
      return false;
    });
    this.touchedBefore = input.touch !== null;
    this.tick++;
    if (this.frontier && !this.leaving && this.frontierLost()) this.settle();
  }

  choose(choice: BattleChoice): void {
    const { prompt } = this;
    // The bag and the party, screens of their own, press their own buttons.
    const card = this.prompt && !['bag', 'party', 'pokedex', 'naming'].includes(this.prompt.kind);
    if (card && this.setup.kind === 'tutorial') throw new Error(`battle: the catching tutorial's card is not the player's (${JSON.stringify(choice)})`);
    this.take(choice);
    if (prompt?.kind === 'command') this.saveCommand(choice, prompt.canRewind === true);
    if (card) this.engineSe(SE.decide);
  }

  /** The button pressed on the command card is where its cursor starts next time (decomp SaveActionMenuCursorPos), but for CANCEL. */
  private saveCommand(choice: BattleChoice, canRewind: boolean): void {
    if (canRewind && (choice.kind === 'cancel' || choice.kind === 'run')) return;
    const button = choice.kind === 'safari' ? ['ball', 'bait', 'mud'].indexOf(choice.action) : choice.kind === 'run' ? 3 : choice.kind === 'party' || choice.kind === 'switch' ? 2 : choice.kind === 'bag' || choice.kind === 'item' ? 1 : 0;
    this.commandCursor.set(this.actor, button);
  }

  private take(choice: BattleChoice): void {
    const p = this.prompt;
    if (!p || this.answer) throw new Error(`battle: no prompt waits for ${JSON.stringify(choice)}`);
    const actor = this.actor;
    // A Safari battle's command card: Ball, Bait, Mud (`safari`) or Run; nothing else (BATTLE_TYPE_NO_MOVES).
    if (this.safari && p.kind === 'command') {
      if (choice.kind !== 'safari' && choice.kind !== 'run') throw new Error(`battle: the Safari command card takes safari ball|bait|mud or run, not ${JSON.stringify(choice)}`);
      if (choice.kind === 'safari' && !['ball', 'bait', 'mud'].includes(choice.action)) throw new Error(`battle: no Safari action ${String(choice.action)}`);
      this.answer = choice;
      return;
    }
    if (choice.kind === 'safari') throw new Error('battle: Safari Ball, Bait and Mud exist only in a Safari battle');
    // The target screen's CANCEL: back to the moves, the cursor on the move.
    if (p.kind === 'target' && choice.kind === 'cancel') {
      this.prompt = { kind: 'fight', cursor: p.slot, moves: this.moveViews(this.acting.mon, this.acting), actor: p.actor };
      return;
    }
    if (p.kind === 'learn-ask' || p.kind === 'forfeit' || choice.kind === 'answer') {
      if ((p.kind !== 'learn-ask' && p.kind !== 'forfeit') || choice.kind !== 'answer') throw new Error(`battle: the yes/no question takes answer yes|no, not ${JSON.stringify(choice)} at ${p.kind}`);
      this.answer = choice;
      return;
    }
    if (choice.kind === 'fight') {
      if (p.kind !== 'command') throw new Error('battle: Fight opens only from the command prompt');
      // Decomp PLAYER_INPUT_FIGHT with no usable move (STRUGGLING_ALL): no move list, "X has no moves left!" (`command`).
      if (this.struggling(this.actor)) {
        this.take({ kind: 'move', slot: 0 });
        return;
      }
      // Under Encore: no move list either, the encored move goes at once.
      const encored = this.encoreSlot(this.actor);
      if (encored !== null) {
        this.take({ kind: 'move', slot: encored });
        return;
      }
      // Decomp battle_subscreen.c: on the first move when there is none where the cursor was (Transform's
      // copied fewer, or a transformed Pokémon that went and came back with its own).
      const moves = this.moveViews(this.acting.mon, this.acting);
      const cursor = this.moveCursor.get(this.acting.mon) ?? 0;
      this.prompt = { kind: 'fight', cursor: cursor < moves.length ? cursor : 0, moves, actor: p.actor };
      return;
    }
    if (choice.kind === 'cancel') {
      if (p.kind !== 'command' || !p.canRewind) throw new Error('battle: nothing to go back to (CANCEL is the second battler’s, before the first used an item)');
      this.answer = choice;
      return;
    }
    if ('battler' in choice && choice.battler !== undefined && choice.battler !== actor) throw new Error(`battle: battler ${choice.battler} does not act now (battler ${actor} does)`);
    if (p.kind === 'learn') {
      if (choice.kind === 'keep' || (choice.kind === 'forget' && Number.isInteger(choice.slot) && choice.slot >= 0 && choice.slot < p.moves.length)) {
        this.answer = choice;
        return;
      }
      throw new Error(`battle: the move-learn prompt takes forget <slot> or keep, not ${JSON.stringify(choice)}`);
    }
    if (p.kind === 'nickname') {
      if (choice.kind !== 'nickname') throw new Error(`battle: the nickname question takes nickname yes|no, not ${JSON.stringify(choice)}`);
      this.answer = choice;
      return;
    }
    if (p.kind === 'naming') throw new Error('battle: the naming screen answers through appDone');
    if (p.kind === 'shift') {
      if (choice.kind === 'switch') this.checkSwitch(choice.slot);
      else if (choice.kind !== 'party' && choice.kind !== 'keep') throw new Error(`battle: "Will you switch?" takes switch <slot>, party or keep, not ${JSON.stringify(choice)}`);
      this.answer = choice;
      return;
    }
    if (p.kind === 'next') {
      if (choice.kind === 'switch') this.checkSwitch(choice.slot);
      else if (choice.kind !== 'run' && choice.kind !== 'party') throw new Error(`battle: "Use next Pokémon?" takes switch <slot>, party or run, not ${JSON.stringify(choice)}`);
      this.answer = choice;
      return;
    }
    if (p.kind === 'party' || p.kind === 'bag') {
      if (p.kind === 'party' && choice.kind !== 'switch') throw new Error(`battle: the party takes switch <slot>, not ${JSON.stringify(choice)}`);
      if (p.kind === 'bag' && choice.kind !== 'item') throw new Error(`battle: the bag takes item <item>, not ${JSON.stringify(choice)}`);
    }
    if (p.kind === 'command' && ((choice.kind === 'run' && !p.enabled[3]) || (choice.kind === 'bag' && !p.enabled[1]) || (choice.kind === 'party' && !p.enabled[2]))) {
      throw new Error(`battle: ${choice.kind} is not available in this battle`);
    }
    if (choice.kind === 'run' || choice.kind === 'bag' || choice.kind === 'party') {
      this.answer = choice;
      return;
    }
    if (choice.kind === 'item') {
      this.checkItem(choice.item, choice.target ?? null, choice.move);
      this.answer = choice;
      return;
    }
    if (choice.kind === 'switch') {
      this.checkSwitch(choice.slot);
      // The command card's switch (the card's party, or a switch answered at the command prompt): a trapped Pokémon
      // stays (decomp COMMAND_SELECTION_PARTY_SELECT_INIT passes Battler_IsTrapped to the party menu as canSwitch).
      if ((p.kind === 'command' || this.commandSheet) && this.trapped()) throw new Error(`battle: ${this.acting.view.name} can't be switched out`);
      this.answer = choice;
      return;
    }
    if (choice.kind !== 'move') throw new Error(`battle: the command prompt takes a move, run, item, switch, bag or party, not ${JSON.stringify(choice)}`);
    const moves = this.moveViews(this.acting.mon, this.acting);
    const m = moves[choice.slot];
    if (!Number.isInteger(choice.slot) || !m) throw new Error(`battle: ${this.acting.view.name} has no move in slot ${choice.slot + 1}`);
    // A move picked in the move list that can't be used now: its message, then the list again (`command`). From the
    // command prompt (replays) it is an error. With no PP left in any move, FIGHT uses Struggle.
    const refusal = this.refusal(choice.slot, moves);
    if (refusal !== null) {
      if (p.kind !== 'fight') throw new Error(`battle: ${m.name} can't be used now: ${plainText(refusal).replace(/\s+/g, ' ')}`);
      this.moveCursor.set(this.acting.mon, choice.slot);
      // The list closes at once (the card hides) while the message prints.
      this.refused = { slot: choice.slot, message: refusal };
      this.answer = choice;
      this.prompt = null;
      return;
    }
    // A move picked from the move list in a double: the DS target screen next (its cursor on the first battler in
    // the 3, 1, 0, 2 order). A move answered with its target, or from the command prompt (replays), goes at once.
    if (p.kind === 'fight' && choice.target === undefined && m.aim?.targets.length) {
      this.moveCursor.set(this.acting.mon, choice.slot);
      this.prompt = { kind: 'target', cursor: m.aim.targets[0]!, slot: choice.slot, move: m, actor };
      return;
    }
    // The encored move in a double, with no target named: a random one (decomp BattleControllerPlayer_FightCommand,
    // randomizeTarget: an opponent standing, or the ally for a move that aims only at it).
    if (this.doubles && choice.target === undefined && choice.slot === this.encoreSlot(actor)) {
      const aim = this.targets(this.acting, this.activeSim(this.teams[actor]!).moveSlots[choice.slot]);
      if (aim) choice = { ...choice, target: aim.some((b) => (b & 1) !== (actor & 1)) ? this.randomOpponent(actor) : aim[0]! };
    }
    if (choice.target !== undefined) {
      if (!this.doubles) throw new Error('battle: a single battle takes no move target');
      const selectable = this.targets(this.acting, this.activeSim(this.teams[this.actor]!).moveSlots[choice.slot]);
      if (selectable && !selectable.includes(choice.target)) throw new Error(`battle: ${m.name} can't aim at battler ${choice.target} (it may aim at ${selectable.join(', ')})`);
    }
    this.moveCursor.set(this.acting.mon, choice.slot);
    this.answer = choice;
  }

  /**
   * The battlers a move may aim at, in the DS target screen's cursor order, or null when it takes no chosen
   * target (spread, self, random: the sim picks). From the sim's move target, which the DS ranges map to
   * (decomp RANGE_SINGLE_TARGET any other battler, _ME_FIRST a foe, RANGE_ALLY the ally, RANGE_USER_OR_ALLY either);
   * only battlers standing in the field count. The target type is the move slot's, which the sim validates the
   * choice against (a move copied by Mimic has none: the sim picks).
   */
  private targets(user: Side, slot: { id?: string; target?: string } | undefined): number[] | null {
    const target = this.liveTarget(user, slot);
    if (!this.doubles || !target || !CHOSEN_TARGETS.has(target)) return null;
    const here = (b: number) => b === user.id || (b < this.battlers.length && this.activeSim(this.teams[b]!).hp > 0);
    const ok = (b: number) => {
      const foe = (b & 1) !== (user.id & 1);
      if (target === 'adjacentFoe') return foe;
      if (target === 'adjacentAlly') return b === (user.id ^ 2);
      if (target === 'adjacentAllyOrSelf') return !foe;
      return b !== user.id;
    };
    return TARGET_CURSOR_ORDER.filter((b) => here(b) && ok(b));
  }

  /**
   * What the DS target screen offers for a move (BattleMoveView.aim; decomp GetTargetSelectLayout with the presence
   * check): a chosen-target move its selectable battlers (`targets`); a spread move the battlers it hits together,
   * a self, random or special-target move the user alone (decomp RANGE_USER, _RANDOM_OPPONENT, _SINGLE_TARGET_SPECIAL:
   * the user-shaped confirmation), as a group. Null outside doubles or without a target type (a Mimic copy).
   */
  private aim(user: Side, slot: { id?: string; target?: string } | undefined): NonNullable<BattleMoveView['aim']> | null {
    const target = this.liveTarget(user, slot);
    if (!this.doubles || !target) return null;
    const chosen = this.targets(user, slot);
    if (chosen) return { targets: chosen, group: false };
    const here = (b: number) => b === user.id || (b < this.battlers.length && this.activeSim(this.teams[b]!).hp > 0);
    const foe = (b: number) => (b & 1) !== (user.id & 1);
    const hit: Record<string, (b: number) => boolean> = {
      allAdjacentFoes: foe,
      foeSide: foe,
      allAdjacent: (b) => b !== user.id,
      allySide: (b) => !foe(b),
      allyTeam: (b) => !foe(b),
      allies: (b) => !foe(b),
      all: () => true,
    };
    const ok = hit[target] ?? ((b: number) => b === user.id);
    return { targets: TARGET_CURSOR_ORDER.filter((b) => here(b) && ok(b)), group: true };
  }

  /**
   * A move slot's target as it acts now: Curse aims at its user unless the user is a Ghost type (decomp
   * BattleControllerPlayer_MustSelectTarget: RANGE_USER; the sim's getMoves does the same), whatever the slot says.
   */
  private liveTarget(user: Side, slot: { id?: string; target?: string } | undefined): string | undefined {
    if (slot?.id === 'curse' && !this.activeSim(this.teams[user.id]!).hasType('Ghost')) return 'self';
    return slot?.target;
  }

  /** The sim's target location of battler `target` for battler `user`: + the other half's position, - its own half's (multi: p3 and p4 are position 2). */
  private simTarget(user: number, target: number): number {
    const position = (target >> 1) + 1;
    return (target & 1) === (user & 1) ? -position : position;
  }

  /** A move choice for the sim: `move <n>`, and in doubles the target location when the move takes one (its first selectable battler by default). */
  private moveChoice(user: Side, simSlot: number, target: number | undefined): string {
    const sim = this.activeSim(this.teams[user.id]!);
    // Curse's executable target changes with live typing; the static move slot still says normal.
    const slot = sim.getMoves()[simSlot - 1];
    const selectable = slot && !this.locked(user.id) && !this.struggling(user.id) ? this.targets(user, slot) : null;
    if (!selectable) return `move ${simSlot}`;
    const aim = target !== undefined && selectable.includes(target) ? target : (selectable[0] ?? user.id ^ 2);
    if (target !== undefined && aim !== target) this.deps.log.stub('battle:ai-target', 'the trainer AI aimed at a battler its move cannot reach; the DS target screen default goes instead');
    return `move ${simSlot} ${this.simTarget(user.id, aim)}`;
  }

  view(): BattleView {
    return {
      kind: this.setup.kind,
      topology: this.topology,
      background: this.setup.background,
      terrain: this.setup.terrain,
      time: this.setup.time,
      tick: this.tick,
      transition: this.transition && { ...this.transition },
      platforms: { ...this.platforms },
      trainer: this.playerTrainer && { ...this.playerTrainer },
      enemyTrainer: this.enemyTrainer && { ...this.enemyTrainer },
      ...(this.doubles ? { enemyTrainer2: this.enemyTrainer2 && { ...this.enemyTrainer2 }, partnerTrainer: this.partnerTrainer && { ...this.partnerTrainer } } : {}),
      battlers: this.battlers.map(({ view: v }) => ({
        ...v,
        healthbox: { ...v.healthbox, ...(this.doubles && v.side === 'player' ? { numbers: this.hpNumbers } : {}) },
        ...(v.exp ? { exp: { ...v.exp } } : {}),
        ...(v.look ? { look: { ...v.look } } : {}),
        ...(v.tint ? { tint: { ...v.tint } } : {}),
      })),
      message: this.message && { ...this.message },
      prompt: this.prompt && copyPlain(this.prompt),
      ...(this.hand ? { hand: { ...this.hand } } : {}),
      fade: this.fade,
      ball: this.catching.ball && { ...this.catching.ball },
      ...(this.safari ? { safari: { balls: this.safari.balls, healthbox: { ...this.safari.healthbox } } } : {}),
      anim: this.anim ? this.anim.view() : null,
      ...this.sendOuts.view(),
      ...(this.terrainFlash ? { opening: this.terrainFlash.view() } : {}),
      ...this.gauges.view(),
      ...(this.levelUp ? { levelUp: this.levelUp } : {}),
      ...(this.catching.scene ? { caught: { ...this.catching.scene } } : {}),
    };
  }

  /** Decomp SEQ_CATCH_MON_SET_POKEDEX_DATA, SEQ_CATCH_MON_SKIP_POKEDEX: every sprite and healthbox goes, and the message window is empty. */
  clearScene(): void {
    for (const { view: v } of this.battlers) v.visible = v.healthbox.visible = false;
    if (this.safari) this.safari.healthbox.visible = false;
    this.playerTrainer = this.partnerTrainer = null;
    this.message = null;
  }

  prompting(): boolean {
    // The tutorial answers its own.
    return this.prompt !== null && this.setup.kind !== 'tutorial';
  }

  waitsForButton(): boolean {
    return this.buttonWait;
  }

  onScreen(): ReturnType<Battle['onScreen']> {
    // One up in the air or underground is still there.
    return this.battlers.filter(({ view: v }) => v.visible || v.healthbox.visible).map(({ view: v }) => v);
  }

  done(): BattleResult | null {
    return this.result;
  }

  ending(): BattleResult | null {
    return this.leaving;
  }

  app(): AppRequest | null {
    const p = this.prompt;
    if (p?.kind === 'naming' && this.catching.naming) {
      const m = this.catching.naming.mon;
      return { app: 'naming', kind: 'pokemon', initial: this.deps.registries.species.get(m.species)!.name, maxLength: nameLengths(this.dex.language).pokemon, gender: this.deps.player.gender, pokemon: { species: m.species, form: m.form, gender: monGender(this.dex, m) } };
    }
    if (p?.kind === 'pokedex') {
      const { species, form, shiny, gender } = this.catching.scene!.mon!;
      return { app: 'pokedex-entry', species, form, shiny, gender };
    }
    // A sheet answered directly (`choose`: replays, the card) is closed: its answer waits for the next step.
    if ((p?.kind !== 'bag' && p?.kind !== 'party' && p?.kind !== 'learn') || this.answer || this.cancelled) return null;
    // The sheets show the battle's own party: HP, status and PP as the sim has them now.
    this.own.sims.forEach((sm, i) => sm && this.pullSim(this.own, i));
    const party = copyPlain(this.party);
    if (p.kind === 'learn') return { app: 'summary-teach', slot: p.slot, move: p.move.move, party };
    // An empty battler (`emptySlot`) has no slot: one past the party (the DS's 6).
    const out = this.teams[this.actor]!.active;
    const active = out < 0 ? party.length : out;
    if (p.kind === 'party') {
      // A double the player commands alone: the other battler's Pokémon is in battle, and the first command's pick
      // already chosen (decomp partnerPokemonPartySlot, doubleBattleFirstSelectedPartySlot).
      const other = this.playerBattlers().find((b) => b !== this.actor);
      const selected = [...this.reserved][0];
      return {
        app: 'party-select',
        mode: 'battle',
        party,
        active,
        forced: p.forced,
        ...(this.commandSheet && this.trapped() ? { trapped: true as const } : {}),
        ...(other !== undefined && this.teams[other]!.active >= 0 ? { inBattle: this.teams[other]!.active } : {}),
        ...(selected !== undefined ? { selected } : {}),
      };
    }
    const noEffect = Object.values(this.bag)
      .flat()
      .map((s) => this.item(s.item))
      .filter((rec) => {
        if (rec.battlePocket & POCKET_BALLS) return this.wildUnseen();
        return rec.battlePocket & POCKET_BATTLE_ITEMS && (rec.battleUse === BATTLE_USE_ESCAPE ? this.trainer : !this.battleItemWorks(rec));
      })
      .map((rec) => rec.id);
    const conditions = this.playerBattlers().flatMap((b) => {
      const slot = this.teams[b]!.active;
      const has = this.conditions(slot);
      return has.length ? [{ slot, has }] : [];
    });
    return { app: 'bag-select', mode: 'battle', party, active, bag: copyPlain(this.bag), noRoomForBall: this.noRoomForBall(), noEffect, ...(this.twoWild() ? { twoWild: true } : {}), ...(this.setup.kind === 'tutorial' ? { lesson: true as const } : {}), ...(conditions.length ? { conditions } : {}) };
  }

  appDone(result: AppResult): void {
    const p = this.prompt;
    if (result.app === 'pokedex-entry' && p?.kind === 'pokedex') {
      this.catching.closeDexEntry();
      return;
    }
    if (result.app === 'naming' && p?.kind === 'naming' && this.catching.naming) {
      this.catching.naming.name = result.name;
      return;
    }
    if (result.app === 'bag-select' && p?.kind === 'bag') {
      if (result.item === null) this.cancelled = true;
      else if (this.twoWild() && this.item(result.item).battlePocket & POCKET_BALLS) {
        // The bag refuses a ball with two wild Pokémon out (decomp BattleBag_Text_CantUseBallTwoPokemon); a bag that
        // does not know `twoWild` yet returns it: back to the commands.
        this.deps.log.stub('battle:bag-two-wild', 'the bag returned a ball with two wild Pokémon out (its refusal is the bag’s): back to the commands');
        this.cancelled = true;
      } else this.choose({ kind: 'item', item: result.item, ...(result.target === null ? {} : { target: result.target }), ...(result.move === undefined ? {} : { move: result.move }) });
    } else if (result.app === 'party-select' && p?.kind === 'party') {
      if (result.slot !== null && this.doubles && this.inBattle(result.slot)) {
        // The party sheet knows one slot in battle (`active`); in a double the other battler's is refused here too.
        this.deps.log.stub('battle:party-in-battle', 'the party returned a Pokémon already in battle (the other battler): picked again');
        if (!p.forced) this.cancelled = true;
      } else if (result.slot !== null) this.choose({ kind: 'switch', slot: result.slot });
      else if (p.forced) throw new Error('battle: the party after a faint cannot be cancelled');
      else this.cancelled = true;
    } else if (result.app === 'summary-teach' && p?.kind === 'learn') this.choose(result.forget === null ? { kind: 'keep' } : { kind: 'forget', slot: result.forget });
    else throw new Error(`battle: ${result.app} result while the prompt is ${p?.kind ?? 'none'}`);
    // The sheet's last tick is not the battle's (`Game.step`): what follows it stands in that tick already, or the scene
    // would show for a frame with neither the sheet nor the card.
    this.input = { held: [], pressed: [], touch: null };
    this.script.next();
  }

  // ---------- the timeline ----------

  private *main(): Tick {
    yield* this.intro();
    for (;;) {
      this.turns++;
      aiResetSwitches(this.memory);
      yield* this.trainerMessage();
      if (this.setup.kind === 'tutorial') yield* this.tutorialTurn();
      else if (this.safari) yield* this.safariTurn();
      else if (this.format === 'doubles') yield* this.doublesTurn();
      // The player's Pokémon are out: the partner of a Frontier battle fights on.
      else if (this.activeSim(this.own).hp === 0) yield* this.simTurn(this.aiActions());
      else {
        // A Pokémon locked into its move (Uproar, Outrage, Bide, a recharge or a charged second turn) gets no
        // command: the DS skips its selection and the move goes on.
        const choice = this.locked(0) ? ({ kind: 'move', slot: 0 } as const) : yield* this.command();
        yield* this.turn(choice);
      }
      if (this.outcome) break;
    }
    yield* this.end();
    yield* this.exit();
  }

  /** The enemy battlers (1, and 3 in doubles). */
  foes(): Side[] {
    return this.battlers.filter((b) => b.id & 1);
  }

  /** Two enemy trainers (decomp TAG or 2vs2 against trainers: types 19 and 75). */
  private get twoTrainers(): boolean {
    return this.trainer !== null && (this.topology === 'trainer-pair' || this.topology === 'ai-partner');
  }

  private cutIn(): NonNullable<BattleView['transition']> {
    const { registries: reg } = this.deps;
    const cutIn = chooseCutIn({
      trainerClass: this.trainer && local(this.trainer.class),
      species: this.trainer ? null : local(this.setup.wild[0]!.species),
      terrain: this.setup.terrain && local(this.setup.terrain),
      doubles: this.doubles,
      higher: this.enemy.view.level > this.player.view.level,
      art: reg.ui2d.has(`${nsOf(newGameRecord(reg).id)}:ui2d/cut_in/ball` as Id),
    });
    return { cutIn, tick: 0, ...(this.trainer ? { foe: this.trainerName(this.trainer) } : {}) };
  }

  private *intro(): Tick {
    // The encounter cut-in over the field, a tick a DS frame (cut-in.ts).
    for (let tick = 0; this.transition && tick < cutInTicks(this.transition.cutIn); tick++) {
      this.transition = { ...this.transition, tick };
      yield;
    }
    // The scene fades in while both sides slide into place: the wild Pokémon, or the trainer.
    this.transition = null;
    this.fade = 1;
    const sprites = this.deps.registries.trainerSprites;
    const trainerClass = this.trainer && sprites.has(this.trainer.class) ? this.trainer.class : null;
    // Doubles (decomp battle_script.c trainer emission): the second enemy trainer of a pair, and the AI partner
    // beside the player (its back picture, when the ROM has one for its class).
    const second = this.twoTrainers ? this.trainers[3]! : null;
    const secondClass = second && sprites.has(second.class) ? second.class : null;
    const partner = this.format === 'multi' ? this.trainers[2]! : null;
    if (partner && sprites.get(partner.class)?.back) this.partnerTrainer = { class: partner.class, dx: 0, throwTick: null };
    const foes = this.foes();
    if (!this.trainer) for (const f of foes) Object.assign(f.view, { visible: true, tint: WILD_SHADE });
    // The view's tick at the slide's last step, from which the enemy trainers' pictures move.
    const introAt = this.tick + SCENE_BACK + SLIDE_IN;
    if (!this.trainer) this.slideBoxes(foes, BOX_AFTER.wild);
    if (this.setup.giratina) yield* this.giratinaEntrance();
    else for (let t = 0; t < SCENE_BACK + SLIDE_IN; t++) {
      this.slide(t);
      if (this.trainer) this.enemyTrainer = trainerClass ? { class: trainerClass, dx: this.platforms.enemyDx, introAt } : null;
      else for (const f of foes) f.view.dx = this.platforms.enemyDx;
      if (secondClass) this.enemyTrainer2 = { class: secondClass, dx: this.platforms.enemyDx, introAt };
      if (this.partnerTrainer) this.partnerTrainer.dx = this.platforms.playerDx;
      this.fade = Math.max(0, 1 - t / FADE_IN);
      yield;
    }
    // Task_SetEncounter / Task_SetGiratinaEncounter: a wild Pokémon cries and moves once it is in place, and a shiny one
    // sparkles after that.
    if (!this.trainer) {
      for (const f of foes) this.enter(f, WILD_SHADE);
      while (this.entrances.playing(foes)) yield;
      yield* this.shinySparkle(foes);
      while (this.boxesMoving(foes)) yield;
    } else for (let t = SCENE_BACK + SLIDE_IN; t < CHALLENGE_AT; t++) yield;
    if (this.twoTrainers) {
      // Decomp LoadEncounterMessage / LoadLeadMonMessage for two enemy trainers (TAG or 2vs2): "You are challenged
      // by {Tr1} and {Tr2}!", then both leads with one message.
      const [first, second] = [this.trainers[1]!, this.trainers[3]!];
      yield* this.challenge(this.text.get('YouAreChallengedByTr1AndTr2', [...this.trainerVars(first), ...this.trainerVars(second)]));
      yield* this.foeSendOut(foes, true);
    } else if (this.trainer) {
      // Decomp: "You are challenged by …!", then the trainer leaves to the right as it sends out its lead (a
      // double trainer: both, "{Tr} sent out X and Y!").
      yield* this.challenge(this.text.get('YouAreChallengedByTr', this.trainerVars()));
      yield* this.foeSendOut(foes, true);
    } else if (this.safari) {
      // Decomp subscript_start_encounter's Safari branch: "A wild X appeared!", the Safari healthbox slides in (no
      // send-out: the trainer stays), a short wait.
      yield* this.print(this.text.get('AWildPokemonAppeared', [this.enemy.view.name]));
      const box = this.safari.healthbox;
      box.visible = true;
      box.dx = HEALTHBOX_SLIDE;
      while (box.dx !== 0) {
        box.dx = Math.max(0, box.dx - HEALTHBOX_STEP);
        yield;
      }
      yield* this.hold(7);
      this.foeHpAtSwitch = this.enemy.mon.hp;
      return;
    } else {
      // Two wild Pokémon (74): "A wild X and Y appeared!".
      const appeared = this.setup.giratina ? 'TheDistortionWorldsPokemonAppeared' : this.setup.honeyTree ? 'AWildPokemonAppearedFromTheTreeYouSlatheredWithHoney' : foes.length === 2 ? 'AWildPokemonAndPokemonAppeared' : 'AWildPokemonAppeared';
      yield* this.say(this.text.get(appeared, foes.map((f) => f.view.name)));
    }
    this.foeHpAtSwitch = this.enemy.mon.hp;
    if (this.format === 'multi') {
      // 2vs2: "{class} {partner} sent out X! Go! Y!" (the partner's lead, then the player's).
      const partner = this.battlers[2]!;
      yield* this.sendOut([partner, this.player], true, this.text.get('TrSentOutPokemon1GoPokemon2', [...this.trainerVars(this.trainers[2]!), partner.view.name, this.player.view.name]));
    } else if (this.format === 'doubles') {
      // The player's two leads: "Go! X and Y!".
      const [a, b] = [this.player, this.battlers[2]!];
      yield* this.sendOut([a, b], true, this.text.get('GoPokemon1AndPokemon2', [a.view.name, b.view.name]));
    } else yield* this.sendOut([this.player], true, this.text.get('GoPokemon', [this.player.view.name]));
    yield* this.play();
  }

  /** "You are challenged by …!" while both sides' Poké Balls come in; each row leaves with its side's send-out (start_encounter). */
  private *challenge(message: string): Tick {
    this.gauges.show(1, 'start');
    this.gauges.show(0, 'start');
    yield* this.print(message);
    yield* this.gauges.rest();
    yield* this.hold();
  }

  /**
   * A replacement is announced (subscript_switch_pokemon, _replace_fainted): the side's Poké Balls come in, its line prints,
   * they go. After Healing Wish and Lunar Dance only the line (subscript_healing_wish, _lunar_dance).
   */
  private *announce(side: Side, message: string): Tick {
    if (this.protocol.wished(side)) {
      yield* this.print(message);
      return;
    }
    this.gauges.show(side.id, 'switch');
    yield* this.gauges.rest();
    yield* this.print(message);
    this.gauges.hide(side.id);
    yield* this.gauges.rest();
  }

  /** The platforms and the player's trainer `t` ticks into the slide (Task_SetTrainerEncounter: hold 28 frames, then 8 px each). */
  private slide(t: number): void {
    const left = 272 - 8 * Math.max(0, t + 1 - SCENE_BACK);
    this.platforms = { enemyDx: 0 - left, playerDx: left };
    if (this.playerTrainer) this.playerTrainer.dx = left;
  }

  /** Task_SetGiratinaEncounter: as the slide, but from 136 px above. */
  private *giratinaEntrance(): Tick {
    const foe = this.enemy.view;
    foe.dx = 0;
    foe.dy = -136;
    for (let t = 0; t < SCENE_BACK + SLIDE_IN; t++) {
      this.slide(t);
      foe.dy = this.platforms.enemyDx / 2;
      this.fade = Math.max(0, 1 - t / FADE_IN);
      yield;
    }
  }

  /** A Pokémon in its place comes to life under `tint` (as `Entrances.start`), and cries. */
  private enter(side: Side, tint: NonNullable<BattlerView['tint']>, every?: number): void {
    this.entrances.start(side, tint, every);
    this.cryIn(side);
  }

  /**
   * "{class} {name} sent out X!" (one trainer's two: "… sent out X and Y!"; two trainers: both in one message): the
   * trainer slides off (first send-out), the foes appear, their healthboxes slide in.
   */
  private *foeSendOut(sides: Side[], first: boolean): Tick {
    const vars = (s: Side) => [...this.trainerVars(this.trainers[s.id]!), s.view.name];
    let message: string;
    if (sides.length === 1) message = this.text.get('TrSentOutPokemon', vars(sides[0]!));
    else if (this.trainers[sides[0]!.id] === this.trainers[sides[1]!.id]) message = this.text.get('TrSentOutPokemon1AndPokemon2', [...vars(sides[0]!), sides[1]!.view.name]);
    else message = this.text.get('Tr1SentOutPokemon1Tr2SentOutPokemon2', [...vars(sides[0]!), ...vars(sides[1]!)]);
    if (first) {
      this.startMessage(message);
      this.gauges.hide(1);
      this.slideBoxes(sides, BOX_AFTER.foeLead);
    } else yield* this.announce(sides[0]!, message);
    // Two enemy trainers leave together, each from its own spot.
    const leaving = first ? [this.enemyTrainer, this.enemyTrainer2].filter((t) => t !== null) : [];
    const slideOff = () => {
      for (const t of leaving) t.dx = Math.min(TRAINER_OFF, t.dx + TRAINER_SLIDE_STEP);
    };
    for (let t = 0; first && t < FOE_LEAD_OPENS; t++) {
      if (t > 0) slideOff();
      this.printStep();
      yield;
    }
    for (const s of sides) this.revealFoe(s);
    if (!first) this.slideBoxes(sides, BOX_AFTER.later);
    yield* this.comeOut(sides, { each: slideOff, apart: first ? SECOND_LEAD : 0 });
    while (leaving.some((t) => t.dx < TRAINER_OFF)) {
      slideOff();
      this.printStep();
      yield;
    }
    this.enemyTrainer = null;
    this.enemyTrainer2 = null;
    yield* this.sentOut(sides);
  }

  /** A send-out is over once its healthboxes stand and its line is printed: the next line follows at once. */
  private *sentOut(sides: Side[]): Tick {
    while (this.boxesMoving(sides)) {
      this.printStep();
      yield;
    }
    yield* this.printed();
  }

  /**
   * Out of the ball (decomp Task_ShowEncounter, Task_ShowPokemon): the Pokémon grow in their ball's colour, cry and
   * move at full size as it lifts (at half the pace while the ball's burst or the capsule's seals still play), and with
   * both over a shiny one sparkles. `ball`: a ball thrown at it instead of its own; `each` runs every tick beside it;
   * `apart`: ticks between the two of a double.
   */
  *comeOut(sides: Side[], { each = () => {}, ball, apart = 0 }: { each?: () => void; ball?: Id; apart?: number } = {}): Tick {
    const tint = (side: Side) => ({ color: this.colorOf(ball ?? side.mon.ball), amount: FULL_TINT });
    const step = () => {
      each();
      this.printStep();
    };
    const last = apart * (sides.length - 1) + 8;
    for (let t = 0; t <= last; t++) {
      for (const [i, side] of sides.entries()) {
        const out = t - apart * i;
        if (out === 0) {
          Object.assign(side.view, { visible: true, dx: 0, dy: 0, clip: 0, tint: tint(side) });
          this.sendOuts.open([side], ball);
        }
        if (out >= 0 && out < 8) side.view.scale = (out + 1) / 8;
        else if (out === 8) this.enter(side, tint(side), this.sendOuts.playing([side]) ? 2 : 1);
      }
      if (t === last) break;
      step();
      yield;
    }
    while (this.entrances.playing(sides) || this.sendOuts.playing(sides)) {
      step();
      yield;
    }
    yield* this.shinySparkle(sides);
    // One Baton Pass handed over (`leaves` in protocol.ts).
    for (const side of sides) if (side.substitute) yield* this.swapDoll(side, true);
  }

  private colorOf(ball: Id): number {
    return ballColor(this.item(ball).sourceIndex ?? 0);
  }

  /**
   * The shiny sparkle (decomp Task_SetEncounter, Task_ShowEncounter, Task_ShowPokemon): once a shiny Pokémon is in
   * place, and after its capsule's seals, common animation 11 (`shiny`: particle file 27 and SEQ_SE_DP_REAPOKE) plays
   * on it. BattleDisplay_PlayMoveAnimation does not ask BattleSystem_AreAnimationsOn: it plays with the battle scene off.
   * Two sparkles at once (doubles) play one after the other here, the message printing on.
   */
  private *shinySparkle(sides: Side[]): Tick {
    for (const side of sides) {
      if (!isShiny(side.mon.otId, side.mon.pid)) continue;
      yield* this.common('shiny', side, side, () => this.printStep());
    }
  }

  /** "Go! X!" (or a send-out line): the throw (when the trainer is on screen), the send-out flash, the healthboxes. */
  private *sendOut(sides: Side[], throwing: boolean, message: string): Tick {
    if (throwing) {
      this.startMessage(message);
      // A wild battle's throw waits for the line, a trainer battle's goes beside it (subscript_start_encounter).
      if (!this.trainer) yield* this.printed();
      this.gauges.hide(0);
      this.slideBoxes(sides, BOX_AFTER.ownLead);
    } else yield* this.announce(sides[0]!, message);
    // The trainers on screen throw: the player alone (one throw sends out both of a double), or in a 2vs2 the AI
    // partner beside the player, each its own ball (decomp: the paired release is skipped for 2vs2).
    const throwers = [this.playerTrainer, this.partnerTrainer].filter((t) => t !== null);
    if (throwing && throwers.length) {
      for (let t = 0; t < THROW_SEND_OUT; t++) {
        for (const trainer of throwers) {
          trainer.throwTick = t;
          if (t >= THROW_SLIDE_FROM) trainer.dx -= THROW_SLIDE_STEP;
        }
        this.printStep();
        yield;
      }
    }
    const slideOff = () => {
      for (const trainer of throwers) {
        if (trainer.dx <= -160) continue;
        trainer.dx -= THROW_SLIDE_STEP;
        trainer.throwTick = (trainer.throwTick ?? 0) + 1;
      }
    };
    if (!throwing) this.slideBoxes(sides, BOX_AFTER.later);
    yield* this.comeOut(sides, { each: slideOff, apart: throwing && this.format === 'doubles' ? SECOND_LEAD : 0 });
    while (throwers.some((t) => t.dx > -160)) {
      slideOff();
      this.printStep();
      yield;
    }
    this.playerTrainer = null;
    this.partnerTrainer = null;
    for (const side of sides) this.onSwitchIn(side.id);
    yield* this.sentOut(sides);
  }

  private slideBoxes(sides: Side[], wait = 0, out = false): void {
    for (const [i, side] of sides.entries()) this.sliding.set(side, { wait: wait + i * SECOND_BOX, out });
  }

  private boxesMoving(sides: Side[]): boolean {
    return sides.some((side) => this.sliding.has(side));
  }

  private slideTick(): void {
    for (const [side, slide] of this.sliding) {
      if (slide.wait-- > 0) continue;
      const box = side.view.healthbox;
      const off = side.id & 1 ? -HEALTHBOX_SLIDE : HEALTHBOX_SLIDE;
      if (!slide.out && !box.visible) Object.assign(box, { visible: true, dx: off });
      const left = (slide.out ? off : 0) - box.dx;
      box.dx += Math.sign(left) * Math.min(HEALTHBOX_STEP, Math.abs(left));
      if (Math.abs(left) > HEALTHBOX_STEP) continue;
      if (slide.out) box.visible = false;
      this.sliding.delete(side);
    }
  }

  /** Shows the prompt with its message and waits for `choose` (or the cursor's A). */
  *ask(prompt: BattlePrompt, message: string): Generator<void, BattleChoice, void> {
    // A question's buttons come in as soon as it is printed (decomp Task_PlayerShowYesNoMenu).
    if (prompt.kind !== 'command') yield* this.print(message);
    this.show(prompt, message);
    while (!this.answer) yield;
    const answer = this.answer;
    this.answer = null;
    this.prompt = null;
    return answer;
  }

  /** Shows a card; the command card comes in with its whole line (decomp Task_PlayerSetCommandSelection prints it at text speed 0). */
  private show(prompt: BattlePrompt, message: string): void {
    this.answer = null;
    this.prompt = prompt;
    if (prompt.kind !== 'command') return;
    this.startMessage(message, TEXT_SPEED.instant);
    this.engineSe(SE.cardIn);
  }

  /** The command card may go back to the first battler's (CANCEL; see `doublesTurn`). */
  private canRewind = false;

  /** The party sheet open is the command card's (POKéMON), where a trapped Pokémon can't be switched out. */
  private commandSheet = false;

  /**
   * Decomp Battler_IsTrapped for the acting battler: Mean Look, Block, Spider Web, a binding move, Ingrain, a foe's
   * Shadow Tag, Arena Trap or Magnet Pull (Shed Shell frees it). The sim's own trap state, which it keeps by the same
   * rules (true, or 'hidden' while the foe's trapping ability is not revealed: the DS checks the ability itself).
   */
  private trapped(): boolean {
    return !!this.activeSim(this.teams[this.actor]!).trapped;
  }

  /** Why the acting battler can't run from a wild battle (`trapper`), or null. */
  private runRefusal(): string | null {
    const by = trapper(this.activeSim(this.teams[this.acting.id]!));
    if (by === null) return null;
    if (by === 'bound') return this.text.get('CantEscape2');
    const holder = this.battlers[this.battlerOfSim(by)]!;
    return this.text.get('PokemonPreventsEscapeWithAbility', [holder.view.name, this.protocol.abilityName(by.getAbility().name)], this.who(holder));
  }

  /** A move the move list refused (`choose`): its slot and message, until `command` shows it. */
  private refused: { slot: number; message: string } | null = null;

  /**
   * Decomp BattleSystem_CanUseMove: the message for the acting battler's move in `slot` when it can't be picked now
   * (disabled or encored, tormented, taunted, sealed, gravity, Heal Block, a Choice item, then no PP), or null.
   * The reason is the sim's (the move slot's `disabledSource`).
   */
  private refusal(slot: number, moves: BattleMoveView[]): string | null {
    // No move can be used: any pick struggles (decomp: FIGHT goes to "has no moves left!" without the list).
    if (this.struggling(this.actor)) return null;
    const name = this.acting.view.name;
    const move = moves[slot]!.name;
    if (this.moveDisabled(slot)) {
      const sim = this.activeSim(this.teams[this.actor]!);
      const source = sim.moveSlots[slot]!.disabledSource;
      const who = this.who(this.acting);
      if (source === 'Disable' || source === 'Encore') return this.text.get('PokemonsMoveIsDisabled', [name, move], who);
      if (source === 'Torment') return this.text.get('PokemonCantUseTheSameMoveTwiceInARowDueToTheTorment', [name]);
      if (source === 'Taunt') return this.text.get('PokemonCantUseMoveAfterTheTaunt', [name, move], who);
      if (source === 'Imprison') return this.text.get('PokemonCantUseTheSealedMove', [name, move], who);
      if (source === 'Gravity') return this.text.get('PokemonCantUseMoveBecauseOfGravity', [name, move], who);
      if (source === 'Heal Block') return this.text.get('PokemonCantUseMoveBecauseOfMove', [name, this.protocol.moveName('Heal Block'), move], who);
      const lock = sim.volatiles['choicelock'] as { move?: string } | undefined;
      // The item held now: Trick may have changed one Choice item for another, and the lock stays (the sim names the first).
      const held = sim.getItem();
      if (lock?.move && held.isChoice) return this.text.get('TheItemAllowsTheUseOfOnlyMove', [this.protocol.itemName(held.name), this.protocol.moveName(lock.move)]);
      throw new Error(`battle: ${move} is disabled by ${source || 'nothing the sim names'}, which has no message`);
    }
    if (moves[slot]!.pp === 0 && moves.some((x) => x.pp > 0)) return this.text.get('TheresNoPPLeftForThisMove');
    return null;
  }

  /** The message of a refused command: 40 ticks once printed, no button skips them (decomp Task_WaitForAlertMessagePrint). */
  private *alert(message: string): Tick {
    yield* this.print(message);
    for (let t = 0; t < ALERT_HOLD; t++) yield;
  }

  /**
   * After the move list refused a move (`refused`): its message (`alert`), then the move list again
   * on that move, over the commands' line (decomp COMMAND_SELECTION_ALERT_MESSAGE_WAIT, back to MOVE_SELECT_INIT:
   * Task_PlayerShowMoveSelectMenu prints "What will X do?" again). The next answer, or null
   * when B went back to the commands.
   */
  private *refusals(choice: BattleChoice): Generator<void, BattleChoice | null, void> {
    while (this.refused) {
      const { slot, message } = this.refused;
      this.refused = null;
      yield* this.alert(message);
      this.answer = null;
      this.startMessage(this.commandLine(), TEXT_SPEED.instant);
      this.prompt = { kind: 'fight', cursor: slot, moves: this.moveViews(this.acting.mon, this.acting), actor: this.actor };
      // B (the keys, the card's back button) opens the command prompt instead.
      while (!this.answer && (this.prompt as BattlePrompt | null)?.kind !== 'command') yield;
      const answer = this.answer as BattleChoice | null;
      this.answer = null;
      this.prompt = null;
      if (!answer) return null;
      choice = answer;
    }
    return choice;
  }

  private commandLine(): string {
    return this.text.get('WhatWillPokemonDo', [this.acting.view.name]);
  }

  /**
   * The command card for the acting battler; BAG and POKéMON open their sheet, whose pick is the turn's choice
   * (cancel: back to the card). Run in a trainer battle, or of a trapped Pokémon, is refused at once and the card
   * comes back (decomp: no turn passes). In a double the player commands alone, CANCEL may go back to the first battler (`cancel`).
   */
  private *command(canRewind = false): Generator<void, BattleChoice, void> {
    this.canRewind = canRewind;
    for (;;) {
      const choice = yield* this.refusals(yield* this.ask(this.commandPrompt(), this.commandLine()));
      if (!choice) continue;
      // Decomp COMMAND_SELECTION_STRUGGLE_MESSAGE.
      if (choice.kind === 'move' && this.struggling(this.actor)) yield* this.alert(this.text.get('PokemonHasNoMovesLeft', [this.acting.view.name]));
      if (choice.kind === 'run' && this.frontier) {
        // Decomp COMMAND_SELECTION_RUN_SELECT_INIT with BATTLE_TYPE_FRONTIER: "Would you like to forfeit the match and
        // quit now?" (YES ends the battle, NO back to the commands).
        const answer = yield* this.ask({ kind: 'forfeit', cursor: 0 }, this.text.get('WouldYouLikeToForfeitTheMatchAndQuitNowYesNo'));
        if (answer.kind === 'answer' && answer.yes) return choice;
        continue;
      }
      if (choice.kind === 'run') {
        const refusal = this.trainer ? this.text.get('NoTheresNoRunningFromATrainerBattle') : this.runRefusal();
        if (refusal === null) return choice;
        yield* this.alert(refusal);
        continue;
      }
      if (choice.kind !== 'bag' && choice.kind !== 'party') return choice;
      this.commandSheet = choice.kind === 'party';
      const picked = yield* this.sheet(choice.kind === 'bag' ? { kind: 'bag' } : { kind: 'party', forced: false });
      this.commandSheet = false;
      if (picked) return picked;
    }
  }

  /** The item a battler holds now: its record learns of one swapped or stolen only after the battle. */
  private itemNow(battler: number): Id | null {
    const team = this.teams[battler]!;
    const { item } = this.activeSim(team);
    return item ? this.data.packItem(item) : null;
  }

  /**
   * Whether the player's active Pokémon always gets away: by its ability or item in the battle (Battler_Ability,
   * Battler_HeldItemEffect), so a swapped, copied or knocked-off one counts as it is now.
   */
  private surelyEscapes(): 'item' | 'ability' | null {
    const { mon } = this.player;
    const sim = this.activeSim(this.teams[this.player.id]!);
    if (!sim.ignoringItem() && this.dex.holdEffect(this.itemNow(this.player.id)).holdEffect === 'FLEE') return 'item';
    const ability = sim.ability === toID(this.data.ability(mon.ability)) ? this.actsAs(mon) : sim.ability === 'runaway' ? 'ABILITY_RUN_AWAY' : null;
    return !sim.ignoringAbility() && ability === 'ABILITY_RUN_AWAY' ? 'ability' : null;
  }

  /** Decomp Battler_CanEscape for the active Pokémon (against battler 1, `battler ^ 1`); counts the attempt. */
  private escapes(): boolean {
    const speed = (side: Side) => this.activeSim(this.teams[side.id]!).storedStats.spe;
    const sure = this.surelyEscapes();
    const escaped = canEscape({
      speed: speed(this.player),
      foeSpeed: speed(this.enemy),
      attempts: this.runAttempts,
      smokeBall: sure === 'item',
      runAway: sure === 'ability',
      rand16: () => this.rng.next16(),
    });
    this.runAttempts++;
    return escaped;
  }

  /** The player gets away (decomp subscript_escape). */
  private *runAway(): Tick {
    const { mon, view } = this.player;
    const sim = this.activeSim(this.teams[this.player.id]!);
    const sure = this.surelyEscapes();
    this.engineSe(SE.escape, this.player);
    if (sure === 'ability') yield* this.say(this.text.get('PokemonFledUsingItsAbility', [view.name, sim.ability === 'runaway' ? this.protocol.abilityName('Run Away') : this.deps.registries.abilities.get(mon.ability!)!.name]));
    else if (sure === 'item') yield* this.say(this.text.get('PokemonFledUsingItsItem', [view.name, this.item(this.itemNow(this.player.id)!).name]));
    else yield* this.say(this.text.get('GotAwaySafely'));
    this.naturalCure();
    this.outcome = 'fled';
  }

  /** The player's one command (singles, and battler 0 beside an AI partner) and the turn it starts. */
  private *turn(choice: BattleChoice): Tick {
    const own = (a: FoeAction, foes = this.aiActions()) => {
      foes[0] = a;
      return foes;
    };
    if (choice.kind === 'run' && this.frontier) {
      yield* this.forfeit();
      return;
    }
    if (choice.kind === 'run') {
      if (this.escapes()) {
        yield* this.runAway();
        return;
      }
      yield* this.say(this.text.get('CantEscape'));
      // With an AI partner (2vs2) the failed escape ends the player's action only; the partner keeps its own.
      yield* this.simTurn(own({ kind: 'pass' }));
    } else if (choice.kind === 'move') yield* this.simTurn(own({ kind: 'move', slot: choice.slot, ...(choice.target === undefined ? {} : { target: choice.target }) }));
    else if (choice.kind === 'item') {
      // The foe decides first (the command phase), then items act before moves.
      const foes = this.aiActions();
      yield* this.useItem(choice.item, choice.target ?? null, choice.move);
      if (this.outcome) return;
      yield* this.simTurn(own({ kind: 'pass' }, foes));
    } else if (choice.kind === 'switch') yield* this.simTurn(own({ kind: 'switch', slot: choice.slot }));
    else throw new Error(`battle: ${choice.kind} at the command prompt`);
  }

  /**
   * A turn of a double the player commands alone (types 3 and 19; decomp BattleControllerPlayer_CommandSelectionInput):
   * the first battler's command, then the second's. CANCEL goes back to the first unless the first used an item
   * with an id above 16 (decomp BattleSystem_IsSlot2WaitingForPartner: the ROM's ids 1–16 are the balls): such an item
   * acts as it is chosen, so the second command sees its effect (decomp BattleSystem_UseBagItem in the party menu);
   * one at or below 16 (a ball, here knocked away by the trainer) when the turn runs. A switch reserves its Pokémon
   * for the second command. Then the AI battlers decide and the turn runs.
   */
  private *doublesTurn(): Tick {
    const actors = this.playerBattlers().filter((b) => this.activeSim(this.teams[b]!).hp > 0);
    const chosen: (BattleChoice | null)[] = [null, null, null, null];
    this.reserved.clear();
    let committed = false;
    for (let i = 0; i < actors.length; ) {
      const b = actors[i]!;
      this.actor = b;
      if (this.locked(b)) {
        chosen[b] = { kind: 'move', slot: 0 };
        i++;
        continue;
      }
      const before = i > 0 ? actors[i - 1]! : null;
      const choice = yield* this.command(before !== null && !committed && !this.locked(before));
      if (choice.kind === 'cancel') {
        i--;
        const undone = chosen[actors[i]!];
        if (undone?.kind === 'switch') this.reserved.delete(undone.slot);
        chosen[actors[i]!] = null;
        continue;
      }
      if (choice.kind === 'run') {
        // Decomp COMMAND_SELECTION_RUN_SELECT: a forfeit ends the turn for both battlers.
        this.canRewind = false;
        this.actor = 0;
        this.reserved.clear();
        yield* this.forfeit();
        return;
      }
      if (choice.kind === 'switch') this.reserved.add(choice.slot);
      if (choice.kind === 'item' && this.commits(choice.item)) {
        yield* this.useItem(choice.item, choice.target ?? null, choice.move);
        committed = true;
      }
      chosen[b] = choice;
      i++;
    }
    this.canRewind = false;
    const actions = this.aiActions();
    for (const b of actors) {
      if (this.outcome) break;
      const c = chosen[b]!;
      this.actor = b;
      if (c.kind === 'item') {
        if (!this.commits(c.item)) yield* this.useItem(c.item, c.target ?? null, c.move);
        actions[b] = { kind: 'pass' };
      } else if (c.kind === 'move') actions[b] = { kind: 'move', slot: c.slot, ...(c.target === undefined ? {} : { target: c.target }) };
      else if (c.kind === 'switch') actions[b] = { kind: 'switch', slot: c.slot };
      else throw new Error(`battle: ${c.kind} at the command prompt`);
    }
    this.actor = 0;
    this.reserved.clear();
    if (this.outcome) return;
    yield* this.simTurn(actions);
  }

  /** The decomp's commit gate on the first command's item: an id above 16 (`Item.sourceIndex`; the ROM's balls are 1–16). */
  private commits(item: Id): boolean {
    return (this.item(item).sourceIndex ?? 0) > 16;
  }

  /**
   * The catching tutorial: the counterpart commands, a hand pressing its buttons for the player to see (decomp
   * GetCatchTutorialInput). The first turn it presses FIGHT and the first move; from then on (CatchingTutorialLowHP is
   * set once a move is picked) it says its HP line, waits and presses BAG, and in the bag the ball (the menus' lesson
   * bag), which always catches (BATTLE_TYPE_CATCH_TUTORIAL is in ALWAYS_CATCH). Its moves always hit and never crit. The
   * AI's CATCH_TUTORIAL "escape at 20% HP" routine is not used by the DS for this: the ball comes on the second turn
   * whatever the HP.
   */
  private *tutorialTurn(): Tick {
    if (this.turns === 1) {
      this.show(this.commandPrompt(), this.commandLine());
      yield* this.handPress('fight');
      this.prompt = { kind: 'fight', cursor: 0, moves: this.moveViews(this.player.mon, this.player), actor: 0 };
      yield* this.handPress('move');
      this.prompt = null;
      const actions = this.aiActions();
      actions[0] = { kind: 'move', slot: 0 };
      yield* this.simTurn(actions);
      return;
    }
    const gender = this.setup.counterpart!.gender === 'male' ? 0 : 1;
    // The one line of the card's that the player's text speed prints (decomp BattleSystem_GetCatchingTutorialLowHP).
    yield* this.print(this.text.get(gender ? 'OKTheGotIsHPDownTimeItsReadyForAPokeBall' : 'AllRightIGotItsHPDownTimeToThrowAPokeBall'));
    this.prompt = { ...this.commandPrompt(), cursor: 1 };
    this.engineSe(SE.cardIn);
    for (let t = 0; t < TUTORIAL_WAIT; t++) yield;
    yield* this.handPress('bag');
    const picked = yield* this.sheet({ kind: 'bag' });
    if (picked?.kind !== 'item') throw new Error(`battle: the catching tutorial's bag gave ${JSON.stringify(picked)}`);
    const ball = this.item(picked.item);
    yield* this.print(this.text.get('PlayerUsedOneItem', [this.setup.counterpart!.name, ball.name]));
    // The capture sequence of any ball (decomp BattleScript_CatchMonTask): ALWAYS_CATCH, so three shakes and caught.
    this.catching.side = this.enemy;
    yield* this.catching.ballThrow(ball, () => CAUGHT);
    this.enemy.view.healthbox.visible = false;
    this.victory();
    yield* this.say(this.text.get('GotchaPokemonWasCaught', [this.enemy.view.name]));
    yield* this.catching.ballFadeOut();
    this.catching.ball = null;
    this.outcome = 'caught';
  }

  /** The catching tutorial's hand comes to a button of the card and presses it; over once it leaves. */
  private *handPress(on: string): Tick {
    this.hand = { on, from: this.tick };
    for (let t = 1; t < HAND_TICKS.gone; t++) {
      if (t === HAND_TICKS.press) this.engineSe(SE.decide);
      yield;
    }
    this.hand = null;
  }

  /**
   * A Safari battle's turn (decomp BATTLE_TYPE_SAFARI): the wild Pokémon decides first whether it will flee
   * (Task_SafariPokemonSetCommandSelection: rand % 255 ≤ its flee rate scaled by the escape count), the player picks
   * Ball, Bait, Mud or Run and always acts first (CalcTurnOrder), then the wild Pokémon flees or watches.
   */
  private *safariTurn(): Tick {
    const s = this.safari!;
    const foe = this.enemy;
    const rate = safariScaled(this.dex.form(foe.mon.species, foe.mon.form).safariFleeRate, s.escape);
    const flees = this.rng.next16() % 255 <= rate;
    const choice = yield* this.ask(this.commandPrompt(), this.text.get('WhatWillPlayerThrow', [this.deps.player.name]));
    if (choice.kind === 'run') {
      // Battler_CanEscape: BATTLE_TYPE_NO_EXPERIENCE always gets away (no ability or held item counts in Safari).
      yield* this.say(this.text.get('GotAwaySafely'));
      this.outcome = 'fled';
      return;
    }
    if (choice.kind !== 'safari') throw new Error(`battle: ${choice.kind} at the Safari command prompt`);
    if (choice.action === 'ball') yield* this.safariBall();
    else yield* this.safariThrow(choice.action);
    if (this.outcome) return;
    if (flees) {
      // subscript_enemy_escape.
      this.engineSe(SE.escape, foe);
      yield* this.say(this.text.get('TheWildPokemonFled', [foe.view.name]));
      this.outcome = 'enemy-fled';
    } else yield* this.say(this.text.get('PokemonIsWatchingCarefully', [foe.view.name]));
  }

  /** The pack's Safari Ball (decomp ITEM_SAFARI_BALL: the ball the Safari command throws). */
  private safariBallItem(): Item {
    return this.packItem('ITEM_SAFARI_BALL');
  }

  /** The game pack's own item of that name. */
  private packItem(name: string): Item {
    return this.item(`${newGameRecord(this.deps.registries).id.split(':')[0]!}:${name}` as Id);
  }

  /**
   * BattleControllerPlayer_SafariBallCommand and subscript_throw_safari_ball: one ball less, "{player} used one Safari
   * Ball!", the capture with the catch rate scaled by the catch stage; out of balls without a catch, the announcer
   * ends the game (BATTLE_RESULT_PLAYER_FLED).
   */
  private *safariBall(): Tick {
    const s = this.safari!;
    const rec = this.safariBallItem();
    s.balls--;
    this.catching.side = this.enemy;
    yield* this.print(this.text.get('PlayerUsedOneItem', [this.deps.player.name, rec.name]));
    this.ballsThrown++;
    const shakes = yield* this.catching.ballThrow(rec, () => this.catching.catchShakes(rec));
    if (shakes === CAUGHT) {
      yield* this.catching.caughtMon(rec);
      return;
    }
    yield* this.say(this.text.get(BROKE_FREE[shakes]!));
    if (s.balls > 0) return;
    this.engineSe(SE.chime);
    yield* this.say(this.text.get('YoureOutOfSafariBallsGameOver'));
    this.outcome = 'fled';
  }

  /**
   * BattleControllerPlayer_SafariBaitCommand / SafariRockCommand and their subscripts: the draw (rand % 10), the
   * stages, the throw, the wild Pokémon's reaction animations and message. Bait raises the catch stage, and the escape
   * count unless the draw is 0 ("busy eating"); Mud lowers the escape count, and the catch stage unless the draw is
   * 0 ("beside itself with anger").
   */
  private *safariThrow(what: 'bait' | 'mud'): Tick {
    const s = this.safari!;
    const foe = this.enemy;
    const temp = this.rng.next16() % 10;
    if (what === 'bait') {
      if (s.stage < SAFARI_STAGE_MAX) s.stage++;
      if (temp !== 0 && s.escape < SAFARI_STAGE_MAX) s.escape++;
    } else {
      if (s.escape) s.escape--;
      if (temp !== 0 && s.stage) s.stage--;
    }
    const player = this.deps.player.name;
    yield* this.say(this.text.get(what === 'bait' ? 'PlayerThrewSomeBaitAtThePokemon' : 'PlayerThrewMudAtThePokemon', [player, foe.view.name]));
    // ThrowPokeball BTLSCR_THROW_SAFARI_BAIT / _ROCK: the trainer throws, the bait or mud flies to the Pokémon.
    this.engineSe(SE.throw);
    const item = this.safariBallItem().id;
    for (let t = 1; t <= BALL_FLIGHT; t++) {
      if (this.playerTrainer) this.playerTrainer.throwTick = t - 1;
      this.catching.ball = { ...ballInFlight(item, t), throw: what };
      yield;
    }
    this.catching.ball = null;
    if (this.playerTrainer) this.playerTrainer.throwTick = null;
    for (const anim of what === 'bait' ? ['happy', 'eating'] : ['angry']) yield* this.animateCommon(anim, foe);
    const message = what === 'bait' ? (temp === 0 ? 'PokemonIsBusyEating' : 'PokemonIsEating') : temp === 0 ? 'PokemonIsBesideItselfWithAnger' : 'PokemonIsAngry';
    yield* this.say(this.text.get(message, [foe.view.name]));
  }

  /**
   * The AI battlers' commands by battler id (null for the player's and for an empty slot), in the DS's order:
   * battler 1, then the partner 2, then 3 (decomp: command selection walks the battlers in numeric order).
   */
  private aiActions(): (FoeAction | null)[] {
    return this.battlers.map((b) => (this.isPlayer(b.id) || this.activeSim(this.teams[b.id]!).hp === 0 ? null : this.foeAction(b.id)));
  }

  /** An AI battler's command (decomp: the trainer AI, or the wild Pokémon, picks during command selection). */
  private foeAction(battler: number): FoeAction {
    const sim = this.activeSim(this.teams[battler]!);
    // Locked into its move: no AI (decomp: the command phase skips a battler that cannot choose).
    if (this.locked(battler)) return { kind: 'move', slot: 0 };
    const trainer = this.trainers[battler];
    if (this.battleType === BATTLE_TYPE_ROAMER && !this.roamerTrapped()) return { kind: 'escape' };
    if (!trainer) {
      // Decomp wild AI: a uniformly random usable move; in a double its target a random opponent standing
      // (Task_TrainerShowMoveSelectMenu: BattleSystem_Defender with the random flag). Usable by the move slots' own
      // flags, not the request's: the request hides a move the player's Imprison seals (the DS knows it).
      const usable = sim.moveSlots.map((m, i) => ({ m, i })).filter(({ m }) => !m.disabled && m.pp > 0);
      const slot = usable.length ? usable[this.rng.next16() % usable.length]!.i : 0;
      if (!this.doubles) return { kind: 'move', slot };
      const target = sim.moveSlots[slot]?.target;
      if (!target || !CHOSEN_TARGETS.has(target)) return { kind: 'move', slot };
      return { kind: 'move', slot, target: this.randomOpponent(battler) };
    }
    if (!sim.moveSlots.length) throw new Error(`battle: battler ${battler} has no moves`);
    const view = this.aiView();
    const ai = { battler, ai: trainer.ai };
    // The first battle skips the command AI (decomp Task_TrainerShowMoveSelectMenu: TrainerAI_Main alone).
    const decision = this.setup.kind === 'first' ? this.ai!.chooseMove(view, ai, this.aiRng) : this.ai!.chooseAction(view, ai, this.aiRng);
    const { action } = decision;
    if (action.kind === 'escape' || action.kind === 'safari') throw new Error(`battle: the trainer AI chose ${action.kind} in a trainer battle`);
    return action;
  }

  /** Decomp BattleSystem_RandomOpponent: one draw between the opponents' second and first battler, the other if it is down. */
  private randomOpponent(battler: number): number {
    const opponents = [(battler ^ 1) | 2, (battler ^ 1) & 1];
    const r = this.rng.next16() & 1;
    const standing = (b: number) => this.activeSim(this.teams[b]!).hp > 0;
    return standing(opponents[r]!) ? opponents[r]! : opponents[r ^ 1]!;
  }

  /** The AI's draws come from the battle's stream (BattleSystem_RandNext), as 16-bit values. */
  private readonly aiRng = { next: () => this.rng.next16() };

  private aiView() {
    return createAiView(this.deps.registries, {
      battleType: this.battleType,
      totalTurns: this.turns - 1,
      memory: this.memory,
      rng: this.aiRng,
      sim: this.sim,
      sides: this.teams,
      battlerOf: (p) => this.battlerOfSim(p as SimMon),
      packMove: (id) => this.data.packMove(id),
      packItem: (id) => this.data.packItem(id),
      speedRand: this.speedRand,
      powerMul: this.powerMul,
    });
  }

  /**
   * One turn: the items before any switch (`itemOrder`), then the sim's turn, which stops for the items after one
   * (`stopBetween`), with every battler's move slot and target, switch, or the hidden pass move (a turn spent outside
   * the sim), one choice per sim side (doubles: its two positions' joined).
   */
  private *simTurn(actions: (FoeAction | null)[]): Tick {
    const speed = (b: number) => this.activeSim(this.teams[b]!).getActionSpeed();
    this.foeItems = this.itemOrder(actions, speed);
    this.switchesRun = 0;
    yield* this.dueItems();
    const passed: SimMon[] = [];
    const bySide = new Map<SimSide, string[]>();
    for (const [b, a] of actions.entries()) {
      if (!a) continue;
      const sim = this.activeSim(this.teams[b]!);
      let choice: string;
      if (a.kind === 'move') choice = this.struggling(b) ? this.struggleChoice(b) : this.locked(b) ? 'move 1' : this.moveChoice(this.battlers[b]!, a.slot + 1, a.target);
      else if (a.kind === 'switch') choice = `switch ${this.simIndex(b, a.slot)}`;
      else {
        this.addPass(sim, a.kind === 'escape');
        choice = `move ${sim.moveSlots.length}`;
      }
      passed.push(sim);
      const side = this.simSideOf(b);
      bySide.set(side, [...(bySide.get(side) ?? []), choice]);
    }
    this.speedOrder = this.battlers.map((b) => b.id).sort((a, b) => speed(b) - speed(a));
    for (const [side, choices] of bySide) this.sim.choose(side, choices.join(', '));
    for (const p of passed) this.removePass(p);
    // decomp PRE_MOVE_ACTION_STATE_SPEED_RNG.
    this.drawSpeedRand();
    this.hitThisTurn.clear();
    yield* this.play();
  }

  /**
   * The AI's items this turn, in order. Decomp CalcTurnOrder: items and switches go first, battler by battler, except
   * that battlers with the same command go by speed.
   */
  private itemOrder(actions: (FoeAction | null)[], speed: (b: number) => number): DueItem[] {
    const kind = (b: number) => actions[b]?.kind;
    const order = this.battlers.map((b) => b.id).filter((b) => kind(b) === 'item' || kind(b) === 'switch');
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const [a, b] = [order[i]!, order[j]!];
        if (kind(a) === kind(b) && speed(b) > speed(a)) [order[i], order[j]] = [b, a];
      }
    }
    return order.flatMap((b, i) => {
      const item = actions[b]!;
      return item.kind === 'item' ? [{ user: this.battlers[b]!, item, after: order.slice(0, i).filter((x) => kind(x) === 'switch').length }] : [];
    });
  }

  /** The AI's items whose turn has come: the switches before them are done. */
  private *dueItems(): Tick {
    while (this.itemDue()) {
      const { user, item } = this.foeItems.shift()!;
      yield* this.foeItem(user, item.item, item.category, item.condition);
    }
  }

  private itemDue(): boolean {
    return this.foeItems.length > 0 && this.foeItems[0]!.after <= this.switchesRun;
  }

  /** The sim's 1-based team position of battler `b`'s party slot (the sim reorders its team on switches). */
  private simIndex(b: number, slot: number): number {
    const sim = this.teams[b]!.sims[slot];
    const at = (this.sim[this.simSideOf(b)]!.pokemon as SimMon[]).indexOf(sim!);
    if (!sim || at < 0) throw new Error(`battle: battler ${b}'s party slot ${slot} is not in the battle`);
    return at + 1;
  }

  /**
   * No move can be used (decomp BattleSystem_CheckInvalidMoves STRUGGLING_ALL: none with PP, or every one with PP
   * refused by Disable, Encore, Taunt, Torment, Imprison, Gravity, Heal Block or a Choice item): any move choice
   * struggles. The battler still gets its command (the bag, the party, run); FIGHT struggles. From the sim's own move
   * list, not the request's: the request hides a foe's Imprison until its move is revealed (the DS knows it).
   */
  private struggling(b: number): boolean {
    return !this.locked(b) && this.activeSim(this.teams[b]!).getMoves().length === 0;
  }

  /**
   * A battler that must struggle answers the request's move 1, which the sim turns into Struggle. The request may still
   * offer its moves (a hidden Imprison): in doubles the sim then checks that move's target first, so it gets one. The
   * moves as the sim checks them now, not the request it sent at the last turn's end: that one still has the slot
   * added for a turn spent on an item (`addPass`).
   */
  private struggleChoice(b: number): string {
    const first = this.activeSim(this.teams[b]!).getMoveRequestData().moves[0]!;
    const targets = first.id === 'struggle' ? null : this.targets(this.battlers[b]!, first);
    return targets ? `move 1 ${this.simTarget(b, targets[0] ?? b ^ 2)}` : 'move 1';
  }

  /**
   * The move slot battler `b` is encored into (decomp moveEffectsData.encoredMoveSlot), or null: FIGHT then acts on it
   * without the move list (`choose`). The sim's Encore volatile names the move; no PP left in it (the sim ends the
   * Encore) or no usable move at all (Struggle comes first, decomp STRUGGLING_ALL) is none.
   */
  private encoreSlot(b: number): number | null {
    if (this.struggling(b)) return null;
    const sim = this.activeSim(this.teams[b]!);
    const move = (sim.volatiles['encore'] as { move?: string } | undefined)?.move;
    if (!move) return null;
    const slot = sim.moveSlots.findIndex((m) => m.id === move);
    return slot >= 0 && sim.moveSlots[slot]!.pp > 0 ? slot : null;
  }

  /** The sim refuses the acting battler's move in `slot` this turn (Disable, Encore, Taunt, Torment, Imprison, a Choice item). */
  private moveDisabled(slot: number): boolean {
    const sim = this.activeSim(this.teams[this.actor]!);
    if (this.locked(this.actor) || this.struggling(this.actor)) return false;
    // The move slot's own flag: the request hides some (Imprison by a foe whose move is not revealed: 'hidden').
    return !!sim.moveSlots[slot]?.disabled;
  }

  /**
   * The battler's Pokémon must use one move: a move it is locked into (Outrage, Uproar, Rollout, Bide, a recharge, a
   * charged second turn), with or without PP left in it. The sim's own lock, not the request's single move: a Pokémon
   * may know only one. Struggle is not a lock: a battler with no usable move still chooses its command.
   */
  private locked(b: number): boolean {
    return this.activeSim(this.teams[b]!).getLockedMove() !== null;
  }

  /** The sim side of battler `b`: one per battler, or in doubles p1 for 0 and 2, p2 for 1 and 3. */
  private simSideOf(b: number): SimSide {
    return this.format === 'doubles' ? (b & 1 ? 'p2' : 'p1') : SIM_SIDES[b]!;
  }

  /** Battler `b`'s active position on its sim side (doubles: 0 or 1). */
  private simPos(b: number): number {
    return this.format === 'doubles' ? b >> 1 : 0;
  }

  /** The battler a sim Pokémon in the field stands for. */
  private battlerOfSim(p: SimMon): number {
    return this.format === 'doubles' ? p.side.n + 2 * p.position : p.side.n;
  }

  private drawSpeedRand(): void {
    this.speedRand = [0, 1, 2, 3].map(() => this.speedRng.next16());
  }

  /** One of the player's own Pokémon with another original trainer (decomp BattleSystem_TrainerIsOT). */
  private traded(sim: SimMon): boolean {
    const mon = this.own.party[this.own.sims.indexOf(sim)];
    const me = this.deps.player;
    return !!mon && (mon.otId !== me.trainerId || mon.otName !== me.name || mon.otGender !== me.gender);
  }

  /** The pass move (no action), or a roamer's escape (`roamerEscape`), as one more move slot for this turn. */
  private addPass(sim: SimMon, escape = false): void {
    const pass = { move: escape ? 'OpenSinnoh Escape' : 'OpenSinnoh Pass', id: escape ? ESCAPE_MOVE : PASS_MOVE, pp: 1, maxpp: 1, target: 'self', disabled: false, disabledSource: '', used: false };
    sim.baseMoveSlots.push(pass as never);
    sim.moveSlots.push(pass as never);
  }

  private removePass(sim: SimMon): void {
    sim.baseMoveSlots = sim.baseMoveSlots.filter((m) => m.id !== PASS_MOVE && m.id !== ESCAPE_MOVE);
    sim.moveSlots = sim.moveSlots.filter((m) => m.id !== PASS_MOVE && m.id !== ESCAPE_MOVE);
  }

  /** A roamer with its saved PID, IVs, HP and status, holding nothing (decomp AddRoamerToEnemyParty). */
  private roamerMon(spec: BattleSetup['wild'][number], ball: Id): Pokemon {
    const r = spec.roamer!;
    const player = this.deps.player;
    const mon = createPokemon(this.dex, { species: spec.species, form: spec.form ?? 0, level: spec.level, pid: r.pid, ivs: r.ivs, otId: player.trainerId, otName: player.name, otGender: player.gender, ball, met: { zone: this.deps.met.zone, level: spec.level, date: this.deps.met.date }, heldItem: null });
    mon.hp = r.hp;
    mon.status = r.status;
    return mon;
  }

  /**
   * Decomp RoamingPokemon_Main (the trainer AI script under AI_FLAG_ROAMING_POKEMON): the roamer stays when it is
   * bound or under Mean Look, when the player's Pokémon has Shadow Tag, or Arena Trap unless the roamer levitates.
   */
  private roamerTrapped(): boolean {
    const roamer = this.activeSim(this.foe);
    const foe = this.activeSim(this.own);
    if (roamer.volatiles['partiallytrapped'] || roamer.volatiles['trapped']) return true;
    if (foe.ability === 'shadowtag') return true;
    return roamer.ability !== 'levitate' && foe.ability === 'arenatrap';
  }

  /**
   * A roamer's escape (decomp BattleControllerPlayer_FleeCommand for the enemy): it acts after the player's command
   * whatever its speed (CalcTurnOrder: Run is no Fight), as the lowest-priority move slot, but runs here, not as a
   * move, so sleep or paralysis do not stop it. Bound or under Mean Look by then it cannot escape
   * (subscript_enemy_escape_failed) and the turn goes on; else it flees (subscript_enemy_escape) and the turn ends
   * at once, without the end-of-turn effects (FIGHT_END).
   */
  private roamerEscape(): void {
    type Action = { choice: string; move?: { id: string }; pokemon?: SimMon };
    const sim = this.sim as unknown as { runAction(a: Action): unknown; add(...parts: unknown[]): void; queue: { clear(): void } };
    const run = sim.runAction.bind(this.sim);
    sim.runAction = (action) => {
      const mon = action.pokemon;
      if (action.choice !== 'move' || action.move?.id !== ESCAPE_MOVE || !mon || mon.fainted || !mon.isActive) return run(action);
      const trapped = !!(mon.volatiles['partiallytrapped'] || mon.volatiles['trapped']);
      sim.add('-opensinnohescape', mon, trapped ? 'failed' : 'fled');
      if (!trapped) sim.queue.clear();
      return undefined;
    };
  }

  /**
   * The sim's turn stops after an action that felled a foe while more is to come, so that the experience is paid, and a
   * level gained counts, before the next action (decomp MoveEnd, AnyExpPayout) or the turn's next end effect
   * (`pauseEndEffects`), and after a switch that a trainer's item waits for (`itemOrder`); `play` lets it go on. An
   * action that ends the battle or asks for a Pokémon stops the sim by itself.
   */
  private stopBetween(): void {
    const sim = this.sim as unknown as { runAction(a: { choice: string }): unknown; requestState: string; ended: boolean; queue: { list: unknown[] } };
    const run = sim.runAction.bind(this.sim);
    sim.runAction = (action) => {
      this.foeFell = false;
      const result = run(action);
      if (action.choice === 'runSwitch') this.switchesRun++;
      if ((this.foeFell || this.itemDue()) && !sim.ended && !sim.requestState && sim.queue.list.length) {
        this.stopped = true;
        // Any request ends the sim's turn loop; `turnLoop` clears it when it goes on.
        sim.requestState = 'move';
      }
      return result;
    };
  }

  /**
   * A trainer item (decomp subscript_use_potion and friends): "{class} {name} used one X!", then its effect
   * on the active Pokémon. The AI already took the item from its list.
   */
  private *foeItem(user: Side, itemNumber: number, category: number, condition: number): Tick {
    const item = runningNumbers(this.deps.registries.items).records.get(itemNumber);
    if (!item) throw new Error(`battle: the trainer AI used item ${itemNumber}, which no pack has`);
    const sim = this.activeSim(this.teams[user.id]!);
    const cure = () => {
      // With the sleep goes Nightmare (decomp BattleSystem_UseBagItem).
      sim.clearStatus();
      user.view.status = 'none';
    };
    if (category === ITEM_AI_CATEGORY.FULL_RESTORE) {
      cure();
      sim.removeVolatile('confusion');
    }
    // Its script begins with WaitButtonABTime 15.
    yield* this.hold(15);
    this.engineSe(SE.item, user);
    yield* this.say(this.text.get('TrUsedOneItem', [...this.trainerVars(this.trainers[user.id]!), item.name]));
    const told = (name: string, ...more: string[]) => this.say(this.text.get(name, [user.view.name, item.name, ...more], this.who(user)));
    switch (category) {
      case ITEM_AI_CATEGORY.FULL_RESTORE:
      case ITEM_AI_CATEGORY.RECOVER_HP: {
        // Decomp BattleSystem_UseBagItem: 255 restores everything; otherwise the item's points, up to the max.
        const restore = item.partyUse?.hp ?? 0;
        const amount = category === ITEM_AI_CATEGORY.FULL_RESTORE || restore === 255 ? sim.maxhp : restore;
        sim.hp = Math.min(sim.maxhp, sim.hp + amount);
        yield* this.gauge(user, sim.hp);
        break;
      }
      case ITEM_AI_CATEGORY.RECOVER_STATUS: {
        // The bits of what it cured: confusion, then the statuses in FOE_CURE_TEXT's order.
        const confusion = condition & 1;
        const status = condition >> 1;
        if (item.partyUse!.flags.includes('healConfusion')) sim.removeVolatile('confusion');
        if (status) cure();
        yield* told(confusion ? (status ? 'PokemonNormalizedItsStatusUsingItsItem' : 'PokemonsItemSnappedItOutOfConfusion') : FOE_CURE_TEXT[31 - Math.clz32(status & -status)]!);
        break;
      }
      case ITEM_AI_CATEGORY.STAT_BOOSTER:
        for (const [k, id] of Object.entries(ITEM_STAGES)) if (item.partyUse!.stages[k as keyof typeof ITEM_STAGES] && sim.boosts[id] < MAX_BOOST) sim.boosts[id]++;
        // Said at the maximum too.
        yield* told('TheItemRaisedPokemonsStat', this.text.stat(AI_BOOST_STATS[condition - 1]!));
        break;
      case ITEM_AI_CATEGORY.GUARD_SPEC:
        sim.side.addSideCondition('mist', sim);
        yield* this.say(this.text.get('TheFoesTeamBecameShroudedInMist'));
        break;
      default:
        // ITEM_AI_CATEGORY_MAX: a healing item was picked and the list went on to one it cannot use (no trainer of the
        // ROM has such a list; the DS runs whatever script number was left over).
        this.deps.log.stub(`battle:trainer-item:${category}`, `trainer item ${item.id}: the AI had no use for it`);
    }
    // The sim's own lines for these (the end of the confusion, Mist's start) are not told again.
    this.logPos = this.sim.log.length;
  }

  /** Plays the sim log written since the last call, in DS order, then answers the sim's requests for replacements. */
  private *play(): Tick {
    const lines = [...this.initialFieldLog.splice(0), ...this.sim.log.slice(this.logPos)].map((l) => l.split('|'));
    this.logPos = this.sim.log.length;
    this.levelHp.clear();
    this.fallen.clear();
    yield* this.protocol.play(lines);
    if (this.outcome) return;
    if (this.stopped) {
      this.stopped = false;
      yield* this.dueItems();
      this.sim.turnLoop();
      yield* this.play();
      return;
    }
    // The sim asks for replacements once a battler fainted, each from its own owner's party (multi: one sim side
    // per owner; doubles: a shared party, or type 19's owner map). The AI battlers' come first (decomp: the trainer's
    // AI picks, BattleAI_PostKOSwitchIn): the enemies, then the partner; then the player's, the first battler first.
    const groups: [SimSide, number[]][] =
      this.format === 'doubles'
        ? [['p2', [1, 3]], ['p1', [0, 2]]]
        : [1, 3, 2, 0].filter((b) => b < this.battlers.length).map((b) => [SIM_SIDES[b]!, [b]]);
    for (const [side, bs] of groups) {
      if (this.sim[side]!.requestState !== 'switch') continue;
      const flag = (b: number) => (this.sim[side]!.active[this.simPos(b)] as SimMon | undefined)?.switchFlag;
      const flagged = (b: number) => !!flag(b);
      for (const b of bs) {
        const flagged = flag(b);
        const by = typeof flagged === 'string' ? toID(this.data.behaves.get(flagged) ?? flagged) : flagged;
        if (typeof by === 'string' && this.battlers[b]!.view.visible) yield* this.leave(this.battlers[b]!, by);
      }
      const picks: string[] = [];
      if (this.isPlayer(bs[0]!) && this.format !== 'doubles') {
        // The player picks the replacement for a fainted Pokémon ("Use next Pokémon?", the party).
        const slot = yield* this.replacement(!this.activeSim(this.teams[0]!).hp && !this.protocol.wished(this.player));
        if (slot === null) return;
        picks.push(`switch ${this.simIndex(0, slot)}`);
      } else if (this.isPlayer(bs[0]!)) {
        // Both of the player's battlers may need one; a slot with no Pokémon left to send stays empty (decomp:
        // the first slot first, the second skips the first's pick).
        this.reserved.clear();
        for (const b of bs) {
          if (!flagged(b) || !this.own.party.some((_, i) => this.canSendOut(i))) {
            picks.push('pass');
            continue;
          }
          this.actor = b;
          let slot: number | null = null;
          while (slot === null) {
            const picked = yield* this.sheet({ kind: 'party', forced: true, actor: b });
            if (picked?.kind === 'switch') slot = picked.slot;
          }
          this.reserved.add(slot);
          picks.push(`switch ${this.simIndex(b, slot)}`);
        }
        this.actor = 0;
        this.reserved.clear();
      } else {
        // The AI's picks. The DS replaces the first slot first and the second after it (ReplaceFainted), so the
        // second's choice sees the first's Pokémon in the field: here the first's pick is kept off the second's
        // through aiSwitchedPartySlot, and with nothing else left the second slot stays empty (a shared party in 3).
        const saved = bs.map((b) => this.memory.switchedSlot[b]!);
        const picked: SimMon[] = [];
        // A fainted battler's switch chosen at the command phase is gone by now: the DS clears it after every action
        // (BattleContext_Init), so a commanded switch that ran, or never ran because its battler fainted first,
        // does not stand in for the post-KO choice.
        for (const b of bs) if (flagged(b)) this.memory.switchedSlot[b] = NO_SLOT;
        for (const b of bs) {
          const team = this.teams[b]!;
          if (!flagged(b) || !team.sims.some((m) => !!m && m.hp > 0 && !m.isActive && !picked.includes(m))) {
            picks.push('pass');
            continue;
          }
          const slot = this.ai!.chooseSwitchIn(this.aiView(), b, this.aiRng);
          const next = team.sims[slot];
          if (!next || next.hp <= 0 || next.isActive || picked.includes(next)) throw new Error(`battle: the trainer AI sent out battler ${b}'s party slot ${slot}, which cannot come in`);
          if (b === 1 && !this.activeSim(team).hp && !this.protocol.wished(this.enemy) && this.sim.p1.requestState !== 'switch') yield* this.shiftOffer(team.party[slot]!);
          this.memory.switchedSlot[b] = slot;
          picked.push(next);
          picks.push(`switch ${this.simIndex(b, slot)}`);
        }
        bs.forEach((b, i) => (this.memory.switchedSlot[b] = saved[i]!));
      }
      this.sim.choose(side, picks.join(', '));
      // The sim went on (every side it asked has answered: a mid-turn switch for U-turn or Baton Pass, then the rest of
      // the turn): its new lines first, then any new request (a faint replacement after that turn, where a Pokémon
      // dragged in by Roar is already out). The other side's request state read before is stale.
      if (this.sim.log.length > this.logPos) {
        yield* this.play();
        return;
      }
    }
    if (this.sim.log.length > this.logPos) yield* this.play();
  }

  /**
   * A move's animation, if the battle scene is on (decomp BattleSystem_AreAnimationsOn). A user behind its substitute
   * comes out for it, and the doll takes its place again when it is still in sight (decomp Task_SetMoveAnimation).
   */
  *animateMove(move: Id, user: Side, target: Side, effectChance = 0, power?: number): Tick {
    if (this.deps.options?.scene === false) return;
    if (user.view.substitute && user.view.visible) yield* this.swapDoll(user, false);
    const { flags } = this.deps.registries.moves.get(move)!;
    yield* this.playAnim(moveAnimation(this.deps.registries, move), move, user, target, {
      effectChance,
      ...(power !== undefined ? { power } : {}),
      hideShadows: flags.includes('HIDES_SHADOWS'),
      hideHealthboxes: !flags.includes('HIDES_HP_GAUGES'),
    });
    if (user.substitute && user.view.visible) yield* this.swapDoll(user, true);
  }

  /**
   * A common animation on one battler, or by it on `other`, if the battle scene is on (decomp BtlCmd_PlayBattleAnimation).
   * Behind a substitute or out of sight only a few show (decomp BattleSystem_ShouldShowStatusEffect).
   */
  *animateCommon(name: string, side: Side, other = side): Tick {
    if (this.deps.options?.scene === false) return;
    if (!SHOWN_BEHIND_DOLL.test(name) && [side, other].some((s) => s.substitute || !s.view.visible)) return;
    yield* this.common(name, side, other);
  }

  /** A common animation whatever the options. */
  private common(name: string, side: Side, other = side, each?: () => void): Tick {
    return this.playAnim(commonAnimation(this.deps.registries, name), name, side, other, {
      hideShadows: HIDES_SHADOWS.has(name),
      hideHealthboxes: HIDES_HEALTHBOXES.test(name),
      ...(each ? { each } : {}),
    });
  }

  /** A substitute goes up in its Pokémon's place (decomp subscript_try_substitute), or breaks (subscript_hit_substitute). */
  *substitute(side: Side, up: boolean): Tick {
    side.substitute = up;
    yield* this.common(up ? 'substitute_in' : 'substitute_out', side);
    this.showDoll(side, up);
    if (!up) yield* this.common('sub_in', side);
  }

  /** The doll and its Pokémon change places, off to their side. */
  *swapDoll(side: Side, doll: boolean): Tick {
    yield* this.common('sub_out', side);
    this.showDoll(side, doll);
    yield* this.common('sub_in', side);
  }

  private showDoll({ view }: Side, doll: boolean): void {
    if (doll) view.substitute = true;
    else delete view.substitute;
  }

  /**
   * Plays a battle animation on the animation VM, one tick per DS frame, and waits for its end: the battle
   * takes the animation's real time. A script the VM cannot fully run plays the generic hit instead (logged).
   * Whoever it leaves hidden stays so (Fly, U-turn, Whirlwind's target). `each` runs every tick beside it.
   */
  private *playAnim(
    record: BattleAnimation | null,
    label: string,
    user: Side,
    target: Side,
    { each, effectChance = 0, ...how }: { effectChance?: number; power?: number; hideShadows?: boolean; hideHealthboxes?: boolean; each?: () => void },
  ): Tick {
    if (!record) {
      this.deps.log.stub(`anim:${label}`, 'no animation script in the packs: the generic hit plays');
      return;
    }
    // Friendly fire (decomp JumpIfFriendlyFire: the attacker and the defender on one side) takes the script's other arm.
    const friendlyFire = (user.id & 1) === (target.id & 1);
    const missing = animSupport(record, this.deps.registries, friendlyFire);
    if (missing.length) {
      this.deps.log.stub(`anim:${label}`, `the animation needs ${missing.join(', ')}: the generic hit plays`);
      return;
    }
    // Every battler by its DS id; in doubles an empty slot (nobody out, a battler that fainted) is none.
    const battler = (s: Side) => {
      if (this.doubles && !s.view.visible && s !== user && s !== target) return null;
      // A transformed battler's picture is its target's (BattlerView.look).
      const look = s.view.look ?? s.mon;
      const sprites = this.deps.registries.pokemonSprites.get(look.species);
      const form = sprites?.forms[look.form] ?? sprites?.forms[0];
      const face = s.id & 1 ? form?.front : form?.back;
      return { species: look.species, form: look.form, height: face?.yOffset ?? 0, visible: s.view.visible, substitute: s.view.substitute === true };
    };
    const weather = ({ raindance: 'rain', sandstorm: 'sandstorm', sunnyday: 'sun', hail: 'hail' } as const)[this.sim.field.weather as 'raindance'] ?? null;
    const vm = new AnimVm(record.code, {
      registries: this.deps.registries,
      attacker: user.id,
      defender: target.id,
      battlers: this.battlers.map(battler),
      doubles: this.doubles,
      effectChance,
      ...how,
      weather,
      seed: (this.deps.seed + Math.imul(++this.animCount, 0x9e3779b1)) >>> 0,
      log: this.deps.log,
      ...(this.animSound ? { sound: this.animSound } : {}),
    });
    this.anim = vm;
    while (!vm.done) {
      vm.tick();
      each?.();
      yield;
    }
    this.anim = null;
    for (const { id, view } of this.battlers) if (view.visible || view.healthbox.visible) view.visible = !vm.sprite(id).hide;
  }

  /** One of the battle's own sounds, by Platinum's sequence number (BattleDeps.sound `engineSe`, else `se`), from a battler's side. */
  engineSe(n: number, side?: Side): void {
    const s = this.deps.sound;
    if (s?.engineSe) s.engineSe(n, side ? this.pan(side) : 0);
    else s?.se?.(n);
  }

  /** The game's sound for animations (BattleDeps.sound), when it has the animation calls. */
  private get animSound(): AnimSound | null {
    const s = this.deps.sound;
    if (!s?.se || !s.stopSe || !s.sePlaying || !s.cry || !s.cryPlaying || !s.stopCries) return null;
    return { se: s.se, stopSe: s.stopSe, sePlaying: s.sePlaying, cry: s.cry, cryPlaying: s.cryPlaying, stopCries: s.stopCries };
  }

  *gauge(side: Side, to: number): Tick {
    const max = side.view.maxHp;
    const from = side.view.hp;
    while (side.view.hp !== to || side.hpTemp !== gaugeTemp(max, to, HP_PIXELS)) {
      const r = gaugeFrame(max, from, to, HP_PIXELS, side.hpTemp);
      side.hpTemp = r.temp;
      side.view.hp = r.shown;
      yield;
    }
  }

  private pan(side: Side): number {
    return side.id & 1 ? SOUND_PAN : -SOUND_PAN;
  }

  /** A battler's cry as it is now (decomp PlayCryWithParams), from its own side; `beside`: with another one's, as Pokémon come in. */
  private cry(side: Side, mod: CryMod, beside = false): void {
    const { species, form } = side.view.look ?? side.mon;
    this.deps.sound?.cry?.(species, form, mod, this.pan(side), 127, beside);
  }

  /**
   * A Pokémon that came in cries, its picture's `cryDelay` ticks later (decomp Species_PlayDelayedCry), worse for wear
   * at half its HP or with a condition (Battler_CryModulation).
   */
  cryIn(side: Side): void {
    const pictures = this.deps.registries.pokemonSprites.get(side.mon.species);
    const delay = (side.id & 1 ? pictures?.front : pictures?.back)?.cryDelay ?? 0;
    const { hp, maxHp, status } = side.view;
    this.cries.push({ side, mod: status !== 'none' || barColor(gaugeCells(maxHp, hp, HP_PIXELS / 8).pixels) !== 'green' ? 'pinch' : 'normal', left: delay });
  }

  /** decomp Task_PlayFaintingSequence: the cry to its end, the fall's sound, a hovering foe comes down, then the picture sinks. */
  *faint(side: Side): Tick {
    if (side.view.substitute) yield* this.swapDoll(side, false);
    this.cry(side, 'faint');
    while (this.deps.sound?.cryPlaying?.()) yield;
    this.engineSe(SE.faint, side);
    const hover = side.id & 1 ? Math.max(0, this.deps.registries.pokemonSprites.get(side.view.species)?.yOffset ?? 0) : 0;
    while (side.view.dy < hover) {
      side.view.dy = Math.min(hover, side.view.dy + 8);
      yield;
    }
    for (let k = 8; k <= 80; k += 8) {
      side.view.dy = hover + k;
      side.view.clip = k;
      yield;
    }
    side.view.visible = false;
    // Its healthbox slides out beside the line (subscript_faint_mon).
    this.slideBoxes([side], 0, true);
    yield* this.say(this.text.get('PokemonFainted', [side.view.name], this.who(side)));
    if (side.id & 1) {
      this.defeated++;
      this.expDue.push(side);
    } else {
      this.fallen.add(this.activeSim(this.teams[side.id]!));
      if (this.isPlayer(side.id)) {
        // Decomp BattleScript_UpdateFriendship: worse against a foe 30 levels above (a double's higher one).
        const above = Math.max(...this.foes().map((f) => f.view.level)) - side.view.level;
        updateFriendship(this.dex, side.mon, above >= 30 ? 'faintFarBelow' : 'faint');
      }
    }
  }

  /** Decomp subscript_pay_day: the player's side only (an AI partner's too). */
  payDayUsed(user: Side): void {
    if (!(user.id & 1)) this.payDay += 5 * user.view.level;
  }

  /**
   * The experience of the foes that fainted, once the move is over (decomp MoveEnd, AnyExpPayout: by battler): from each
   * foe's participants (the player's party only, never the partner's). Whoever fell to recoil meanwhile gets none.
   */
  *payExp(): Tick {
    for (const side of this.expDue.splice(0).sort((a, b) => a.id - b.id)) yield* this.grantExp(side);
  }

  /**
   * `BattleDeps.catchExp` (not the DS's): the Pokémon just caught pays what it would have paid beaten, to those that
   * stand now. Not in the Safari Game, where no Pokémon fought it.
   */
  *catchExp(caught: Side): Tick {
    if (!this.deps.catchExp || this.safari) return;
    this.noteStanding(this.activeSim(this.teams[caught.id]!));
    yield* this.grantExp(caught);
  }

  /** Who of the player's stands as a foe leaves the battle: no other gains from it. */
  private noteStanding(foe: SimMon): void {
    this.expAlive.set(foe, new Set(this.own.sims.flatMap((sm, i) => (sm && sm.hp > 0 ? [i] : []))));
  }

  speedRank(battler: number): number {
    return this.speedOrder.indexOf(battler);
  }

  /** The player's Pokémon `index` came in: it takes part against every foe out now (decomp the exp masks). */
  private joinFoes(index: number): void {
    for (const [b, set] of this.participants.entries()) if (b & 1) set.add(index);
  }

  /** Foe `side` came in: its exp participants start over with the player's Pokémon out (sideGetExpMask). */
  private newFoe(side: Side): void {
    const set = this.participants[side.id]!;
    set.clear();
    for (const i of this.playerOut()) set.add(i);
  }

  /** A switch-in; `dragged`: forced out by Roar or Whirlwind (no recall or withdraw line, the new one just appears). */
  *switchIn(ident: string, dragged: boolean, condition: string): Tick {
    const b = this.battlerOf(ident);
    const own = this.isPlayer(b);
    const ours = (b & 1) === 0;
    const team = this.teams[b]!;
    const sim = this.sim[this.simSideOf(b)]!.active[this.simPos(b)] as SimMon;
    const index = team.sims.indexOf(sim);
    if (index < 0) throw new Error('battle: switched in an unknown Pokémon');
    const side = this.battlers[b]!;
    this.comesInWith(team.party[index]!, sim, condition);
    if (dragged) {
      side.view.visible = false;
      side.view.healthbox.visible = false;
      team.active = index;
      this.gauges.cameIn(b);
      Object.assign(side, this.side(team.party[index]!, b));
      if (own) this.joinFoes(index);
      else if (!ours) {
        this.newFoe(side);
        this.revealFoe(side);
        this.foeTimesDamaged = 0;
        this.foeMessageFlags.clear();
      }
      this.slideBoxes([side], BOX_AFTER.later);
      yield* this.comeOut([side]);
      yield* this.sentOut([side]);
      if (ours) this.onSwitchIn(b);
      return;
    }
    if (side.view.visible) {
      if (this.withdrawn !== side) yield* this.recall(side);
      yield* this.intoBall(side);
    }
    this.withdrawn = null;
    team.active = index;
    this.gauges.cameIn(b);
    Object.assign(side, this.side(team.party[index]!, b));
    if (ours) {
      if (own) this.joinFoes(index);
      yield* this.sendOut([side], false, this.sendOutMessage(side));
      this.foeHpAtSwitch = this.enemy.view.hp;
    } else {
      // Decomp: the exp participants start over with the new foe (sideGetExpMask), keeping the one out.
      this.newFoe(side);
      // decomp BattleSystem_InitBattleMon clears timesDamaged and trainerMessageFlags.
      this.foeTimesDamaged = 0;
      this.foeMessageFlags.clear();
      yield* this.foeSendOut([side], false);
    }
  }

  /** The HP and condition a Pokémon comes in with, off its line: the sim may have played on, and its record may be older. */
  private comesInWith(mon: Pokemon, sim: SimMon, condition: string): void {
    const [, hp, status = ''] = /^(\d+)\/\d+(?: (\w+))?$/.exec(condition) ?? [];
    if (hp === undefined) throw new Error(`battle: cannot read the condition "${condition}"`);
    mon.hp = Number(hp) + (this.levelHp.get(sim) ?? 0);
    mon.status = STATUS_FROM_SIM[status]!;
  }

  /**
   * A battler came in: the AI forgets what it knew (decomp BattleAI_ClearKnown*), its card's cursor is on FIGHT again
   * (BattlerData_ClearSavedCursorPosition), Amulet Coin doubles the prize.
   */
  private onSwitchIn(battler: number): void {
    if (battler === 0) this.sent.add(this.teams[0]!.active);
    aiForgetBattler(this.memory, battler);
    this.commandCursor.delete(battler);
    // The sim has played the turn: what was knocked off since still counted as it came in.
    const held = itemAfter(this.activeSim(this.teams[battler]!));
    if (held && this.dex.holdEffect(this.data.packItem(held)).holdEffect === 'MONEY_UP') this.prizeMul = 2;
  }

  private revealFoe(side: Side): void {
    this.onSwitchIn(side.id);
    const species = side.mon.species;
    if (!this.seen.includes(species)) this.seen.push(species);
  }

  /** The victory music, once (the game picks it: BattleDeps.sound). */
  victory(): void {
    if (this.victoryPlayed) return;
    this.victoryPlayed = true;
    this.deps.sound?.victory();
  }

  /**
   * Decomp BtlCmd_CalcExpGain / the get-exp task: the foe's exp split between the Pokémon that fought it
   * and Exp. Share holders, the boosts (Lucky Egg, trainer battle, outsider), EVs, then level-ups with their
   * moves, one Pokémon at a time. `BattleDeps.expAll` and `levelCap` are OpenSinnoh's options.
   */
  private *grantExp(defeated: Side): Tick {
    // BATTLE_TYPE_NO_EXPERIENCE includes the tutorial's type and BATTLE_TYPE_FRONTIER.
    if (this.setup.kind === 'tutorial' || this.frontier) return;
    const party = this.own.party;
    const foe = defeated.mon;
    const foeData = this.dex.form(foe.species, foe.form);
    // Progression is played after simulation; eligibility was captured at the native faint event.
    const alive = this.expAlive.get(this.activeSim(this.teams[defeated.id]!));
    if (!alive) throw new Error('battle: foe faint has no EXP eligibility snapshot');
    this.own.sims.forEach((s, i) => s && this.pullSim(this.own, i));
    const standing = (i: number) => alive.has(i) && !this.fallen.has(this.own.sims[i]!);
    const fought = [...this.participants[defeated.id]!].filter(standing);
    const { expAll, levelCap: cap } = this.deps;
    /** Who gains a share without having to fight: the Exp. Share's holders, or everyone else (`BattleDeps.expAll`). */
    const sharers = party.map((_, i) => i).filter((i) => standing(i) && (expAll ? !fought.includes(i) : this.dex.holdEffect(party[i]!.heldItem).holdEffect === 'EXP_SHARE'));
    if (!fought.length && !sharers.length) return;
    // Decomp SEQ_GET_EXP_START: the wild victory music once the foe has fainted and someone gains from it; with two
    // wild Pokémon, once both have.
    if (!this.trainer && this.foes().every((f) => this.activeSim(this.teams[f.id]!).hp === 0)) this.victory();
    const { gained, shared } = expAll ? expForAll(foeData.baseExp, foe.level) : expShares(foeData.baseExp, foe.level, fought.length, sharers.length);
    const inOrder = (at: number[]) => party.map((_, i) => i).filter((i) => at.includes(i));
    let told = false;
    for (const i of expAll ? [...inOrder(fought), ...inOrder(sharers)] : inOrder([...fought, ...sharers])) {
      const mon = party[i]!;
      if (mon.level >= 100) continue;
      const room = expRoom(this.dex, mon, cap);
      if (!room) {
        // At the level cap only the effort values still count.
        gainEvs(this.dex, mon, foeData.evYield);
        continue;
      }
      const player = this.deps.player;
      const outsider = mon.otId !== player.trainerId || mon.otName !== player.name || mon.otGender !== player.gender;
      const base = (fought.includes(i) ? gained : 0) + (sharers.includes(i) ? shared : 0);
      const exp = Math.min(room, (this.deps.cheats?.exp ?? 1) * expGain(base, { luckyEgg: this.dex.holdEffect(mon.heldItem).holdEffect === 'EXP_UP', trainerBattle: (this.battleType & BATTLE_TYPE.TRAINER) !== 0, outsider: outsider ? (mon.language ?? ENGLISH) === (player.language ?? this.dex.language) ? 'same-language' : 'other-language' : false }));
      gainEvs(this.dex, mon, foeData.evYield);
      const name = this.nameOf(mon);
      // With Exp. for all one line tells of everyone who only watched.
      const watched = expAll && !fought.includes(i);
      if (!watched || !told) {
        yield* this.print(watched ? this.text.teamExp() : this.text.get(outsider ? 'PokemonGainedABoostedExpPoints' : 'PokemonGainedExpPoints', [name, String(exp)]));
        for (let t = 0; t < EXP_DELAY; t++) yield;
      }
      told ||= !!watched;
      const before = { level: mon.level, maxHp: mon.stats.hp };
      let stats = mon.stats;
      const levels = addExp(this.dex, mon, exp);
      if (levels.length) this.levelled.add(i);
      // A foe that falls at the turn's end (poison, weather): the sim has done the rest of it already, so the HP pulled is
      // the end's. The lines left show HP without the level-up's gain, so it is added to them (lineHp).
      const sim = this.own.sims[i]!;
      if (mon.hp && mon.stats.hp !== before.maxHp) this.levelHp.set(sim, (this.levelHp.get(sim) ?? 0) + mon.stats.hp - before.maxHp);
      // The gauges of the battler showing it (doubles: either of the player's).
      const onScreen = this.playerBattlers().map((b) => this.battlers[b]!).find((x) => this.teams[x.id]!.active === i) ?? null;
      const table = this.dex.expTable(this.dex.form(mon.species, mon.form).growthRate);
      let level = before.level;
      for (const up of [...levels, null]) {
        if (onScreen) yield* this.expGauge(onScreen, level, up ? table[up.level]! : mon.exp, table);
        if (!up) break;
        level = up.level;
        updateFriendship(this.dex, mon, 'levelUp');
        const old = stats;
        stats = calcStats(this.dex.form(mon.species, mon.form).baseStats, level, mon.ivs, mon.evs, this.dex.nature(mon.pid));
        if (onScreen) {
          this.engineSe(SE.levelUp);
          // Decomp: curHP += the new max HP − the old, from the HP shown now (the sim's is the end of the turn's).
          onScreen.view.level = level;
          const hp = onScreen.view.hp ? onScreen.view.hp + stats.hp - onScreen.view.maxHp : 0;
          onScreen.view.maxHp = stats.hp;
          onScreen.view.hp = hp;
          onScreen.hpTemp = gaugeTemp(stats.hp, hp, HP_PIXELS);
          onScreen.view.exp = { into: 0, span: (table[level + 1] ?? table[level]!) - table[level]! };
          onScreen.expTemp = 0;
        }
        if (onScreen) {
          const { healthbox } = onScreen.view;
          let t = 0;
          // The healthbox flashes: 5 ticks up, 5 down (decomp Healthbox_StartLevelUpFlash).
          yield* this.common('level_up', onScreen, onScreen, () => (healthbox.flash = 2 * Math.max(0, 5 - Math.abs(++t - 5))));
          delete healthbox.flash;
        }
        yield* this.print(this.text.get('PokemonGrewToLevel', [name, String(level)]));
        yield* this.levelUpWindow(mon, level, old, stats, onScreen === null);
        for (const learned of up.moves) {
          const move = this.move(learned.move);
          if (learned.result === 'learned') yield* this.print(this.text.get('PokemonLearnedMove', [name, move.name]));
          else if (learned.result === 'full') yield* this.learnPrompt(i, move);
        }
      }
      // Without a level nothing of the battler's changes (decomp: ReloadPokemon only at SEQ_GET_EXP_WAIT_LEVEL_UP_EFFECT and a new move).
      if (levels.length) this.pushSim(this.own, i, false);
    }
  }

  /** The window with what a level-up gave, then the new totals, each until a button (decomp SEQ_GET_EXP_LEVEL_UP_SUMMARY_*). */
  private *levelUpWindow(mon: Pokemon, level: number, old: Stats, now: Stats, benched: boolean): Tick {
    const gender = { male: 'PokemonMaleLevel', female: 'PokemonFemaleLevel', none: 'PokemonGenderlessLevel' } as const;
    const shown = benched ? { species: mon.species, form: mon.form, text: markedText(this.text.get(gender[monGender(this.dex, mon) ?? 'none'], [this.nameOf(mon), String(level)])) } : null;
    const values = [
      (s: keyof Stats) => this.text.get('PlusStatIncrease', [String(now[s] - old[s])]),
      (s: keyof Stats) => this.text.get('StatValue', [String(now[s])]),
    ];
    for (const value of values) {
      this.levelUp = { stats: LEVEL_UP_STATS.map(([stat, name]) => ({ name: this.text.stat(name), value: value(stat) })), mon: shown };
      // The tick it opens on is no wait yet: a replay's A is up for a tick between its two presses.
      yield;
      this.buttonWait = true;
      while (!this.buttonPressed()) yield;
      this.buttonWait = false;
      this.engineSe(SE.confirm);
    }
    this.levelUp = null;
  }

  private *expGauge(shown: Side, level: number, toExp: number, table: number[]): Tick {
    const base = table[level]!;
    const span = (table[level + 1] ?? base) - base;
    if (!span) return;
    const view = shown.view;
    const to = Math.min(span, toExp - base);
    const from = view.exp!.into;
    // Its sound plays while it fills, 8 ticks at least (decomp Task_UpdateExpGauge).
    this.engineSe(SE.exp);
    let ticks = 0;
    for (; view.exp!.into !== to; ticks++) {
      const r = gaugeFrame(span, from, to, EXP_PIXELS, shown.expTemp);
      shown.expTemp = r.temp;
      view.exp = { into: r.shown, span };
      yield;
    }
    for (; ticks < 8; ticks++) yield;
    this.deps.sound?.stopEngineSe?.(SE.exp);
  }

  /**
   * A level-up move with four known (decomp battle_script.c SEQ_GET_EXP_WANTS_TO_LEARN_MOVE_PRINT …): "X wants to
   * learn the move Y.", "But X can't learn more than four moves.", "Make it forget another move?" YES: "Which move
   * should be forgotten?" and the forget screen; a pick: "1, 2, and… … Poof!", "X forgot how to use Z.", "And…",
   * "X learned Y!". NO, or cancelling the forget screen: "Well, then…" and "Should this Pokémon give up on learning
   * this new move?" YES: "X did not learn Y."; NO: it starts over. Each line follows the one before it at once.
   * The moves are the party Pokémon's own, not what Transform or Mimic lent it (battle_party.c reads the party), and an
   * HM's stays: "HM moves can't be forgotten now.", then the moves again (CheckSelectedMoveIsHM); `BattleDeps.forgetHms` lets it go.
   */
  private *learnPrompt(index: number, move: Move): Tick {
    const mon = this.own.party[index]!;
    const name = this.nameOf(mon);
    for (;;) {
      yield* this.print(this.text.get('PokemonWantsToLearnMove', [name, move.name]));
      yield* this.print(this.text.get('ButPokemonCantLearnMoreThanFourMoves2', [name]));
      const forget = yield* this.ask({ kind: 'learn-ask', cursor: 0, ask: 'forget' }, this.text.get('MakeItForgetAnotherMoveYesNo'));
      if (forget.kind === 'answer' && forget.yes) {
        const which = () => this.ask({ kind: 'learn', slot: index, move: this.moveView(move, move.pp, move.pp), moves: mon.moves.map((_, i) => this.partyMoveView(mon, i)) }, this.text.get('WhichMoveShouldBeForgotten2'));
        let pick = yield* which();
        while (pick.kind === 'forget' && keepsHmMove(this.deps.registries, { bag: this.bag }, mon.moves[pick.slot]!, this.deps.forgetHms ?? false)) {
          yield* this.alert(this.text.hmMove());
          pick = yield* which();
        }
        if (pick.kind === 'forget') {
          const old = this.move(mon.moves[pick.slot]!);
          yield* this.print(this.text.get('BattleOneTwoAndPoof'));
          yield* this.print(this.text.get('BattlePokemonForgotHowToUseMove', [name, old.name]));
          yield* this.print(this.text.get('BattleAndDotDotDot'));
          setMoveSlot(this.dex, mon, pick.slot, move.id);
          yield* this.print(this.text.get('BattlePokemonLearnedMove', [name, move.name]));
          return;
        }
      }
      yield* this.print(this.text.get('WellThen'));
      const giveUp = yield* this.ask({ kind: 'learn-ask', cursor: 0, ask: 'give-up' }, this.text.get('ShouldPokemonGiveUpOnLearningMove', [name, move.name]));
      if (giveUp.kind === 'answer' && giveUp.yes) {
        yield* this.print(this.text.get('PokemonDidNotLearnMove2', [name, move.name]));
        return;
      }
    }
  }

  /**
   * The end-of-battle subscripts (decomp subscript_battle_won / subscript_battle_lost): a trainer win shows
   * the trainer again with its defeat line and pays the prize; a loss pays the penalty and blacks out. Two enemy
   * trainers: "Player beat {Tr1} and {Tr2}!", each slides in for its own defeat line at the same place, and the prize is both
   * trainers' (decomp BtlCmd_PayPrizeMoney for TAG and TRAINER_WITH_AI_PARTNER).
   */
  private *end(): Tick {
    const player = this.deps.player.name;
    if (this.outcome === 'won' || this.outcome === 'caught') this.naturalCure();
    if (this.frontier) {
      if (!this.leaving) this.settle();
      yield* this.frontierEnd();
      return;
    }
    if (this.outcome === 'won' && this.trainer) {
      const beaten = this.twoTrainers ? [this.trainers[1]!, this.trainers[3]!] : [this.trainer];
      yield* this.say(this.twoTrainers ? this.text.get('PlayerBeatTr1AndTr2', [...this.trainerVars(beaten[0]), ...this.trainerVars(beaten[1])]) : this.text.get('PlayerDefeatedTr', this.trainerVars()), DEFEATED_HOLD);
      let prize = 0;
      for (const [i, trainer] of beaten.entries()) {
        if (i > 0) yield* this.trainerLeaves();
        yield* this.trainerReturns(trainer);
        // A double trainer (3) has two defeat lines, its two members' (decomp TRMSG_DOUBLE_BATTLE_DEFEAT_1, _2).
        const lines = this.topology === 'double' ? ['doubleBattleDefeat1', 'doubleBattleDefeat2'] : ['defeat'];
        for (const key of lines) {
          const defeat = trainer.messages[key];
          if (defeat) {
            const text = this.deps.registries.texts.get(defeat);
            if (!text) throw new Error(`battle: missing text ${defeat}`);
            yield* this.say(this.text.markup(text.text, [player]), i + 1 < beaten.length ? MESSAGE_HOLD : LAST_WORDS_HOLD);
          } else this.deps.log.stub(`battle:trainer-defeat-text:${trainer.id}`, `the trainer has no ${key} message`);
        }
        // Decomp BattleScript_CalcPrizeMoney: a double trainer pays twice; two trainers each their own.
        prize += prizeMoney(trainer.party.map((m) => m.level), trainer.classPrize, this.prizeMul) * (this.topology === 'double' ? 2 : 1);
      }
      this.money = Math.min(MONEY_MAX, this.money + prize);
      yield* this.say(this.text.get('PlayerGotMoneyForWinning', [player, String(prize)]), LAST_WORDS_HOLD);
    }
    if (this.outcome === 'won') yield* this.spoils();
    else if (this.outcome === 'lost' || this.outcome === 'draw') {
      // Decomp BattleSystem_HandleResult: a draw is a loss in all but the result the scripts read.
      yield* this.say(this.text.get('PlayerIsOutOfUsablePokemon', [player]));
      const penalty = moneyPenalty(this.own.party.map((m) => m.level), this.deps.badges, this.money);
      this.money -= penalty;
      if (penalty) yield* this.say(this.text.get(this.trainer ? 'PlayerPaidOutMoneyToTheWinner' : 'PlayerDroppedMoneyInPanic', [player, String(penalty)]));
      yield* this.say(this.text.get('BlackedOutDotDotDot'));
      yield* this.say(this.text.get('PlayerBlackedOut', [player]));
    }
  }

  /** Decomp TryRestoreStatusOnSwitch: a Pokémon with Natural Cure still out when the battle is won, or the player runs, leaves it healthy. */
  private naturalCure(): void {
    for (const sim of this.own.sims) if (sim?.isActive && sim.hp > 0 && sim.ability === 'naturalcure') sim.status = '' as never;
  }

  /** Decomp GenerateEndOfBattleItem and AddPayDayMoney, after a win (not in the Frontier): what Pickup and Honey Gather found, silently, then Pay Day's coins. */
  private *spoils(): Tick {
    this.own.party.forEach((mon, i) => {
      const sim = this.own.sims[i];
      if (sim) this.pullSim(this.own, i);
      if (mon.isEgg || mon.heldItem) return;
      const found = foundItem(this.actsAs(mon), mon.level, () => this.rng.next16());
      if (!found) return;
      mon.heldItem = this.packItem(found).id;
      if (sim) sim.item = toID(this.data.item(mon.heldItem));
    });
    const coins = Math.min(PAY_DAY_MAX, this.payDay * this.prizeMul);
    if (!coins) return;
    this.money = Math.min(MONEY_MAX, this.money + coins);
    yield* this.say(this.text.get('PlayerPickedUpMoney', [this.deps.player.name, String(coins)]), LAST_WORDS_HOLD);
  }

  /** Decomp PrintForfeitMessage: "{player} forfeited the match." and the battle ends lost. */
  private *forfeit(): Tick {
    this.forfeited = true;
    yield* this.say(this.text.get('PlayerForfeitedTheMatch', [this.deps.player.name]));
    this.outcome = 'lost';
  }

  /**
   * The frontier's end (subscript_battle_won / _lost with BATTLE_TYPE_FRONTIER): a win shows "Player defeated {Tr}!"
   * (two trainers: both) and each trainer's defeat line (FRONTIER_TRAINER_MESSAGES 3t + 2), no prize; a loss recalls
   * the foes, slides the trainer in for its win line (3t + 1), no money and no blackout; a forfeit has said its line.
   */
  private *frontierEnd(): Tick {
    if (this.forfeited || (this.outcome !== 'won' && this.outcome !== 'lost' && this.outcome !== 'draw')) return;
    const beaten = this.twoTrainers ? [this.trainers[1]!, this.trainers[3]!] : [this.trainer!];
    const won = this.outcome === 'won';
    if (won) yield* this.say(this.twoTrainers ? this.text.get('PlayerBeatTr1AndTr2', [...this.trainerVars(beaten[0]), ...this.trainerVars(beaten[1])]) : this.text.get('PlayerDefeatedTr', this.trainerVars()), DEFEATED_HOLD);
    else for (const f of this.foes()) f.view.visible = false;
    for (const [i, trainer] of beaten.entries()) {
      if (i > 0) yield* this.trainerLeaves();
      yield* this.trainerReturns(trainer);
      const last = i + 1 === beaten.length;
      // A lone trainer's words after its win wait twice, each ended by a button of its own (subscript_battle_lost).
      const twice = !won && !this.twoTrainers;
      yield* this.say(this.frontierMessage(trainer, won ? 2 : 1), last && !twice ? LAST_WORDS_HOLD : MESSAGE_HOLD);
      if (twice) {
        yield;
        yield* this.hold(MESSAGE_HOLD);
      }
    }
  }

  /** An enemy trainer slides in to speak; nothing without a picture of its class. */
  private *trainerReturns(trainer: Trainer): Tick {
    if (!this.deps.registries.trainerSprites.has(trainer.class)) return;
    const home = this.twoTrainers ? TRAINER_HOME.pair : TRAINER_HOME.alone;
    const t = (this.enemyTrainer = { class: trainer.class, dx: TRAINER_BACK.from - home });
    while (t.dx > TRAINER_BACK.at - home) {
      t.dx = Math.max(TRAINER_BACK.at - home, t.dx - TRAINER_BACK.step);
      yield;
    }
  }

  /** The one that spoke slides out. */
  private *trainerLeaves(): Tick {
    const t = this.enemyTrainer;
    if (!t) return;
    const home = this.twoTrainers ? TRAINER_HOME.pair : TRAINER_HOME.alone;
    while (t.dx < TRAINER_BACK.gone - home) {
      t.dx += TRAINER_BACK.step;
      yield;
    }
    this.enemyTrainer = null;
  }

  /** A frontier trainer's line (TEXT_BANK_FRONTIER_TRAINER_MESSAGES 3t + kind: 1 its win, 2 its defeat). */
  private frontierMessage(trainer: Trainer, kind: 1 | 2): string {
    const f = this.frontier!.get(trainer);
    if (!f) throw new Error(`battle: ${trainer.id} is not a frontier trainer`);
    const tables = newGameRecord(this.deps.registries).frontier;
    const bank = tables && this.deps.registries.textBanks.get(tables.trainerMessages);
    const id = bank?.messages[f.id * 3 + kind];
    const text = id && this.deps.registries.texts.get(id);
    if (!text) throw new Error(`battle: no frontier message ${f.id * 3 + kind}`);
    return this.text.markup(text.text, [this.deps.player.name]);
  }

  /** Decomp BattleSystem_SetBurmyForm: a Burmy that fought wears what the battle's place is made of. */
  private burmyCloaks(party: Pokemon[]): void {
    const terrain = this.setup.terrain && local(this.setup.terrain);
    if (!terrain) return;
    for (const i of this.sent) if (local(party[i]!.species) === 'SPECIES_BURMY') party[i]!.form = SANDY.has(terrain) ? 1 : TRASHY.test(terrain) ? 2 : 0;
  }

  /** A Frontier battle the player has lost or drawn, known before it is seen: closing the game then does not take it back. */
  private frontierLost(): boolean {
    return this.forfeited || (this.sim.ended && !this.sim.winner?.startsWith('player'));
  }

  private *exit(): Tick {
    if (!this.leaving) this.settle();
    for (let t = 1; t <= FADE_OUT; t++) {
      this.fade = t / FADE_OUT;
      yield;
    }
    this.result = this.leaving;
    for (;;) yield;
  }

  /** What the battle comes to (`ending`). */
  private settle(): void {
    this.own.sims.forEach((s, i) => s && this.pullSim(this.own, i));
    // A frontier battle's enemy party comes back too (the Arcade's SWAP_MONS keeps its Pokémon's held items from it).
    if (this.frontier) this.foe.sims.forEach((s, i) => s && this.pullSim(this.foe, i));
    // The tutorial's party and bag are the counterpart's: the player's come back untouched.
    const [party, bag] = this.setup.kind === 'tutorial' ? [this.deps.party, this.deps.bag] : [this.own.party, this.bag];
    if (this.setup.kind !== 'tutorial' && !this.frontier) this.burmyCloaks(party);
    // BattleControllerPlayer_EndFight, on the player's own party.
    if (this.setup.kind !== 'tutorial' && !this.frontier) battlePokerus(party, () => this.rng.next16());
    const levelled = this.setup.kind === 'tutorial' ? [] : [...this.levelled].sort((a, b) => a - b);
    // A roamer's HP and status go back to the field (decomp RoamerAfterBattle_UpdateRoamers reads the enemy party).
    const roamer = this.battleType === BATTLE_TYPE_ROAMER ? this.roamerAfter() : {};
    // Known before it was seen: the foes that fall in its last turn are counted from the sim.
    const defeated = this.outcome ? this.defeated : [...new Set(this.teams.filter((_, at) => at & 1))].flatMap((t) => t.sims).filter((s) => s?.hp === 0).length;
    const outcome = this.outcome ?? (this.sim.ended && !this.sim.winner && !this.forfeited ? 'draw' : 'lost');
    this.leaving = { outcome, turns: this.turns, ballsThrown: this.ballsThrown, defeated, party, money: this.money, bag, caught: this.catching.caught, seen: this.seen, levelled, ...roamer, ...(this.safari ? { safariBalls: this.safari.balls } : {}), ...(this.frontier ? { enemyParty: this.foe.party } : {}) };
  }

  // ---------- bag and party ----------

  /** Waits on the bag or party sheet (the game hosts it): the pick, or null when it was cancelled. */
  private *sheet(prompt: Extract<BattlePrompt, { kind: 'bag' | 'party' }>): Generator<void, BattleChoice | null, void> {
    this.answer = null;
    this.cancelled = false;
    this.prompt = prompt;
    while (!this.answer && !this.cancelled) yield;
    const answer = this.answer;
    this.answer = null;
    this.cancelled = false;
    this.prompt = null;
    return answer;
  }

  /**
   * Decomp subscript_replace_fainted: in a wild battle "Use next Pokémon?" (NO tries to run: away, or "Can't
   * escape!" and the party), then the party, which cannot be cancelled. Null when the player got away.
   */
  private *replacement(fainted: boolean): Generator<void, number | null, void> {
    if (fainted && isWildKind(this.setup.kind)) {
      const answer = yield* this.ask({ kind: 'next', cursor: 0 }, this.text.get('UseNextPokemonYesNo'));
      if (answer.kind === 'switch') return answer.slot;
      if (answer.kind === 'run') {
        if (this.escapes()) {
          yield* this.runAway();
          return null;
        }
        yield* this.say(this.text.get('CantEscape'));
      }
    }
    for (;;) {
      const picked = yield* this.sheet({ kind: 'party', forced: true });
      if (picked?.kind === 'switch') return picked.slot;
    }
  }

  /**
   * Decomp subscript_replace_fainted in SHIFT style (BattleControllerPlayer_ReplaceFainted): the trainer's next
   * Pokémon is announced and the player may switch first (YES: the party, which can be cancelled), before the
   * foe's send-out. Not in SET style, nor in doubles or the Frontier (BATTLE_TYPE_FORCED_SET_MODE), nor when the player has no other Pokémon
   * that can fight (BattleSystem_AnyReplacementMons).
   */
  private *shiftOffer(next: Pokemon): Tick {
    if ((this.deps.options?.style ?? 'shift') !== 'shift' || this.doubles || this.frontier) return;
    if (!this.own.party.some((_, i) => this.canSendOut(i))) return;
    const answer = yield* this.ask({ kind: 'shift', cursor: 0 }, this.text.get('WillYouSwitchYourPokemon', [...this.trainerVars(), this.nameOf(next), this.deps.player.name]));
    const pick = answer.kind === 'party' ? yield* this.sheet({ kind: 'party', forced: false }) : answer;
    // The sim has no shift: the player's Pokémon is switched in directly, its lines played with the foe's send-out.
    if (pick?.kind === 'switch') this.sim.actions.switchIn(this.simMon(pick.slot) as never, 0);
  }

  /**
   * Decomp BattleSystem_CheckTrainerMessage, before each turn's commands in trainer singles (after the intro and
   * at every turn's end): the first line that applies and that the trainer has, each once (the first damage once
   * a battle; the others once per Pokémon sent out), then subscript_trainer_message: the trainer slides in, says
   * it (A/B or 60 frames), slides out. Never in doubles (the routine returns at once for them).
   */
  private *trainerMessage(): Tick {
    const t = this.trainer;
    if (!t || this.doubles) return;
    const foe = this.activeSim(this.foe);
    const alive = this.foe.sims.filter((x) => x && x.hp > 0).length;
    const half = foe.hp <= Math.floor(foe.maxhp / 2);
    const flags = this.foeMessageFlags;
    let key: string | null = null;
    if (this.foeTimesDamaged === 1 && !this.firstDamageShown && t.messages.firstDamage) {
      this.firstDamageShown = true;
      key = 'firstDamage';
    } else if (!flags.has('half') && half && t.messages.activeBattlerHalfHp) key = 'activeBattlerHalfHp';
    else if (!flags.has('last') && alive === 1 && t.messages.lastBattler) key = 'lastBattler';
    else if (!flags.has('lastHalf') && alive === 1 && half && t.messages.lastBattlerHalfHp) key = 'lastBattlerHalfHp';
    if (!key) return;
    flags.add({ activeBattlerHalfHp: 'half', lastBattler: 'last', lastBattlerHalfHp: 'lastHalf' }[key] ?? key);
    const text = this.deps.registries.texts.get(t.messages[key]!);
    if (!text) throw new Error(`battle: missing trainer text ${t.messages[key]}`);
    yield* this.trainerReturns(t);
    yield* this.say(this.text.markup(text.text, [this.deps.player.name]), TRAINER_MESSAGE_WAIT);
    yield* this.trainerLeaves();
  }

  /** The line of a Pokémon that goes back, ahead of its `switchIn`: Pursuit strikes in between. */
  *withdraw(side: Side): Tick {
    yield* this.recall(side);
    this.withdrawn = side;
  }

  /**
   * What is said as a Pokémon goes back. The AI's trainer withdraws it; the player's side (decomp LoadRecallMessage)
   * goes by the share of the foe's HP lost since it came in, in doubles always "come back".
   */
  private *recall(side: Side): Tick {
    if (side.id & 1) {
      yield* this.print(this.text.get('TrWithdrewPokemon', [...this.trainerVars(this.trainers[side.id]!), side.view.name]));
      return;
    }
    const hpTemp = this.foeHpAtSwitch;
    const percent = hpTemp ? Math.floor(((hpTemp - this.enemy.view.hp) * 100) / hpTemp) : 0;
    const name = this.doubles ? 'PokemonComeBack' : percent === 0 ? 'PokemonSwitchOutComeBack' : percent < 25 ? 'PokemonComeBack' : percent < 50 ? 'PokemonGoodComeBack' : percent < 75 ? 'PokemonOKComeBack' : 'PokemonEnoughGetBack';
    yield* this.print(this.text.get(name, [side.view.name]));
  }

  /** A Pokémon goes back into its ball (decomp Task_ReturnPokemon), then its healthbox slides out. */
  private *intoBall(side: Side): Tick {
    const { view } = side;
    if (view.substitute) yield* this.swapDoll(side, false);
    this.engineSe(SE.ballOpen, side);
    const color = this.colorOf(side.mon.ball);
    for (let amount = 0; amount <= FULL_TINT; amount++) {
      view.tint = { color, amount };
      yield;
    }
    for (let t = 7; t >= 0; t--) {
      view.scale = t / 8;
      yield;
    }
    delete view.tint;
    view.scale = 1;
    yield* this.gone(side);
  }

  /**
   * A Pokémon leaves by its own move, before the next one is chosen: U-turn tells it and plays the animation's way
   * back (decomp subscript_attack_then_switch_out), Baton Pass has played its own (subscript_baton_pass).
   */
  private *leave(side: Side, by: string): Tick {
    if (by === 'uturn') {
      const trainer = this.isPlayer(side.id) ? this.deps.player.name : this.trainerName(this.trainers[side.id]!);
      yield* this.say(this.text.get('PokemonWentBackToTrainer', [side.view.name, trainer], this.who(side)));
      yield* this.moveShow('U-turn', side, this.battlers[side.id ^ 1]!, 1);
    }
    yield* this.gone(side);
  }

  /** The place is empty: the healthbox slides out. */
  private *gone(side: Side): Tick {
    side.view.visible = false;
    this.slideBoxes([side], 0, true);
    while (this.boxesMoving([side])) yield;
  }

  /** Decomp LoadSendOutMessage: in singles by the foe's HP ×1000 (a fainted foe counts as full), in doubles always "Go!". */
  private sendOutMessage(side: Side): string {
    const foe = this.enemy.view;
    const permille = foe.hp === 0 ? 1000 : Math.floor((foe.hp * 1000) / foe.maxHp);
    const name = this.doubles ? 'GoPokemon' : permille < 100 ? 'YourFoesWeakGetEmPokemon' : permille < 325 ? 'JustALittleMoreHangInTherePokemon' : permille < 550 ? 'GoForItPokemon' : permille < 775 ? 'YoureInChargePokemon' : 'GoPokemon';
    return this.text.get(name, [side.view.name]);
  }

  /** Decomp battle_party.c's refusals: a Pokémon that is in battle, fainted or an Egg cannot go in. */
  private checkSwitch(slot: number): void {
    const mon = Number.isInteger(slot) ? this.party[slot] : undefined;
    if (!mon) throw new Error(`battle: no Pokémon in party slot ${slot + 1}`);
    if (mon.isEgg) throw new Error('battle: an Egg can’t battle');
    if (this.inBattle(slot)) throw new Error(`battle: ${this.nameOf(mon)} is already in battle`);
    // Doubles: the first battler's pick this turn (decomp: passed to the second's party menu).
    if (this.reserved.has(slot)) throw new Error(`battle: ${this.nameOf(mon)} is already coming in`);
    if (this.simMon(slot).hp === 0) throw new Error(`battle: ${this.nameOf(mon)} has no energy left to battle`);
  }

  /** The decomp name of the ability a Pokémon has, or that its mod's ability is `like`: what the DS's own checks outside a move ask. */
  private actsAs(mon: Pokemon): string | null {
    return mon.ability && bare(this.deps.registries.abilities.get(mon.ability)?.like ?? mon.ability);
  }

  item(id: Id): Item {
    const rec = this.deps.registries.items.get(id);
    if (!rec) throw new Error(`battle: unknown item ${id}`);
    return rec;
  }

  /** Decomp battle_bag.c TryUseItem's refusals: the party and every box full means no ball. */
  private noRoomForBall(): boolean {
    return this.party.length >= PARTY_SIZE && this.deps.pc.free === null;
  }

  /** The bag's and the battle party's refusals (decomp TryUseItem, Pokemon_CheckItemEffects, BattleSystem_UseBagItem). */
  private checkItem(id: Id, target: number | null, move: number | undefined): void {
    const rec = this.item(id);
    if (bagCount(this.bag, id) < 1) throw new Error(`battle: no ${rec.name} in the bag`);
    if (!rec.battlePocket) throw new Error(`battle: ${rec.name} can't be used in battle`);
    if (rec.battlePocket & POCKET_BALLS) {
      if (this.noRoomForBall()) throw new Error('battle: there is no room left in the PC');
      if (this.twoWild()) throw new Error('battle: a ball cannot be used while two wild Pokémon stand (decomp BattleBag_Text_CantUseBallTwoPokemon)');
      if (this.wildUnseen()) throw new Error('battle: a ball cannot be used while the wild Pokémon is out of sight (decomp BattleBag_Text_CantUseBallPokemonHidden)');
      return;
    }
    if (rec.battleUse === BATTLE_USE_ESCAPE) {
      if (this.trainer) throw new Error(`battle: ${rec.name} does not end a trainer battle`);
      return;
    }
    if (rec.battlePocket & POCKET_BATTLE_ITEMS) {
      if (!this.battleItemWorks(rec)) throw new Error(`battle: ${rec.name} won't do any good`);
      return;
    }
    const mon = target === null ? undefined : this.party[target];
    if (!mon) throw new Error(`battle: ${rec.name} needs a party Pokémon (item <item> <slot>)`);
    if (!rec.partyUse) throw new Error(`battle: ${rec.name} has no use on a Pokémon`);
    const one = rec.partyUse.flags.includes('ppRestore');
    if (one && (move === undefined || !Number.isInteger(move) || !mon.moves[move])) throw new Error(`battle: ${rec.name} restores one move's PP: which move of ${this.nameOf(mon)} (item <item> <slot> <move>)?`);
    if (!one && move !== undefined) throw new Error(`battle: ${rec.name} takes no move`);
    if (this.own.sims[target!]) this.pullSim(this.own, target!);
    if (!medicineEffect(this.dex, mon, rec.partyUse, move, this.conditions(target!))) throw new Error(`battle: ${rec.name} won't have any effect on ${this.nameOf(mon)}`);
  }

  /** The confusion and infatuation of a party slot in battle, which items cure (decomp BattleSystem_UseBagItem). */
  private conditions(slot: number): BattleCondition[] {
    if (slot < 0 || !this.inBattle(slot)) return [];
    const { volatiles } = this.simMon(slot);
    return (['confusion', 'attract'] as const).filter((c) => volatiles[c]);
  }

  /** Two wild Pokémon stand (type 74): the bag refuses balls until one is down (decomp BattleBag_Text_CantUseBallTwoPokemon). */
  private twoWild(): boolean {
    return !this.trainer && this.foes().filter((f) => this.activeSim(this.teams[f.id]!).hp > 0).length > 1;
  }

  /**
   * The wild Pokémon is where Fly or Dig takes it, or behind its Substitute: the bag refuses balls (decomp
   * BattleController_EmitShowBagMenu, which looks at plain wild battles only, so not at a roamer).
   */
  private wildUnseen(): boolean {
    if (this.trainer || this.battleType === BATTLE_TYPE_ROAMER) return false;
    return this.foes().some((f) => {
      const mon = this.activeSim(this.teams[f.id]!);
      return mon.hp > 0 && (mon.isSemiInvulnerable() || !!mon.volatiles['substitute']);
    });
  }

  /** Decomp BattleSystem_UseBagItem for the battle items pocket: a stage below +6, Guard Spec. without Mist, Dire Hit without Focus Energy. */
  private battleItemWorks(rec: Item): boolean {
    const use = rec.partyUse;
    if (!use) return false;
    const sim = this.simMon(this.active);
    const stage = Object.entries(use.stages).some(([k, v]) => v && k in ITEM_STAGES && sim.boosts[ITEM_STAGES[k as keyof typeof ITEM_STAGES]] < MAX_BOOST);
    const crit = !!use.stages.crit && !sim.volatiles['focusenergy'];
    const mist = use.flags.includes('guardSpec') && !this.sim.p1.sideConditions['mist'];
    return stage || crit || mist;
  }

  /** The item choice's effect before the foe moves (decomp: items act before moves); one is taken from the bag, but for a flute (decomp battle_party.c UseBagItem). */
  private *useItem(id: Id, target: number | null, move: number | undefined): Tick {
    const rec = this.item(id);
    if (rec.battlePocket & POCKET_BALLS && this.trainer) {
      yield* this.catching.blockedBall(rec);
      return;
    }
    if (!FLUTES.has(bare(id)) && !removeItem(this.bag, id, 1)) throw new Error(`battle: no ${rec.name} in the bag`);
    if (rec.battlePocket & POCKET_BALLS) {
      this.ballsThrown++;
      yield* this.catching.throwBall(rec);
    } else if (rec.battleUse === BATTLE_USE_ESCAPE) {
      // Decomp subscript_escape_item.
      yield* this.print(this.text.get('UsedTheItem', [rec.name]));
      yield* this.animateCommon('escape_item', this.player);
      this.engineSe(SE.escape, this.player);
      yield* this.say(this.text.get('GotAwaySafely'));
      this.outcome = 'fled';
    } else if (rec.battlePocket & POCKET_BATTLE_ITEMS) yield* this.battleItem(rec);
    else yield* this.medicine(rec, target!, move);
  }

  /** Decomp friendship from an item (ItemPartyParam friendship low/med/high by the 100/200 tiers), when it had an effect. */
  private itemFriendship(mon: Pokemon, rec: Item): void {
    const use = rec.partyUse!;
    const tier = mon.friendship < 100 ? 0 : mon.friendship < 200 ? 1 : 2;
    const flag = ['giveFriendshipLow', 'giveFriendshipMed', 'giveFriendshipHigh'][tier]!;
    if (use.flags.includes(flag)) mon.friendship = Math.max(0, Math.min(255, mon.friendship + use.friendship[tier]!));
  }

  /** A medicine on a party Pokémon: the party and the sim change, the gauge moves if it is in battle, the battle party's message. */
  private *medicine(rec: Item, slot: number, move: number | undefined): Tick {
    const mon = this.party[slot]!;
    if (this.own.sims[slot]) this.pullSim(this.own, slot);
    const effect = medicineEffect(this.dex, mon, rec.partyUse!, move, this.conditions(slot));
    if (!effect) throw new Error(`battle: ${rec.name} has no effect on ${this.nameOf(mon)}`);
    mon.hp = effect.hp;
    mon.status = effect.status;
    mon.pp = effect.pp;
    this.itemFriendship(mon, rec);
    const sim = this.simMon(slot);
    if (effect.message === 'revived') {
      sim.fainted = false;
      sim.faintQueued = false;
      sim.side.pokemonLeft++;
      const b = this.playerBattlers().find((x) => this.teams[x]!.active === slot);
      if (b !== undefined) this.emptySlot(b, sim);
    }
    sim.hp = effect.hp;
    const status = STATUS_TO_SIM[effect.status];
    if (sim.status !== status) {
      sim.status = status as never;
      sim.statusState = this.sim.initEffectState({ id: status, target: sim } as never);
    }
    if (status === '') sim.removeVolatile('nightmare');
    for (const c of effect.cured) sim.removeVolatile(c);
    // The sim's own lines for these are not told.
    this.logPos = this.sim.log.length;
    sim.baseMoveSlots.forEach((m, i) => {
      if (effect.pp[i] !== undefined) m.pp = effect.pp[i]!;
    });
    const shown = this.playerBattlers().map((b) => this.battlers[b]!).find((x) => this.teams[x.id]!.active === slot);
    if (!shown || !(effect.hp !== shown.view.hp || effect.status !== shown.view.status || effect.cured.length)) this.engineSe(SE.item, shown);
    else {
      yield* this.usedItem(rec, shown);
      yield* this.animateCommon('restore_hp', shown);
      shown.view.status = effect.status;
      yield* this.gauge(shown, effect.hp);
    }
    yield* this.say(this.text.party(MEDICINE_TEXT[effect.message]!, [this.nameOf(mon), String(effect.amount)]));
  }

  /**
   * A double's fainted battler whose Pokémon is revived, with nobody left to take its place: the DS keeps the battler
   * empty (it has no party slot) until the turn's end, where it is replaced (decomp BattleControllerPlayer_ReplaceFainted).
   * The sim has it still in its position, so a fainted stand-in takes that, and the revived one goes to the bench.
   */
  private emptySlot(b: number, revived: SimMon): void {
    const side = this.sim[this.simSideOf(b)]!;
    const empty = side.addPokemon(revived.set) as SimMon | null;
    if (!empty) throw new Error('battle: the side has no room for an empty battler');
    side.pokemonLeft--;
    Object.assign(empty, { hp: 0, fainted: true, isActive: true });
    revived.isActive = false;
    [revived.position, empty.position] = [empty.position, revived.position];
    side.active[empty.position] = empty;
    side.pokemon[empty.position] = empty;
    side.pokemon[revived.position] = revived;
    Object.assign(this.teams[b]!, { active: -1, empty });
  }

  /** "Used the X!" for a Pokémon in battle, then the item's animation, or its sound with the battle scene off (decomp Task_TrainerShowBagMenu). */
  private *usedItem(rec: Item, on: Side, animated = true): Tick {
    yield* this.say(this.text.get('UsedTheItem', [rec.name]));
    if (this.deps.options?.scene === false) this.engineSe(SE.item, on);
    else if (animated) yield* this.animateCommon('bag_item_use', on);
  }

  /** A move's animation by itself, on its user. */
  private moveShow(name: string, on: Side, target = on, effectChance = 0): Tick {
    const { id } = this.data.packMove(name);
    return this.animateMove(id, on, target, effectChance);
  }

  /** X items, Guard Spec. and Dire Hit on the active Pokémon (decomp BattleSystem_UseBagItem; Gen 4: +1 stage). */
  private *battleItem(rec: Item): Tick {
    const use = rec.partyUse!;
    const sim = this.simMon(this.active);
    const name = this.acting.view.name;
    yield* this.usedItem(rec, this.acting, !use.flags.includes('guardSpec'));
    if (use.flags.includes('guardSpec')) yield* this.moveShow('Mist', this.acting);
    else if (use.stages.crit) yield* this.moveShow('Focus Energy', this.acting);
    else yield* this.animateCommon('stat_boost', this.acting);
    for (const [k, v] of Object.entries(use.stages)) {
      if (!v || !(k in ITEM_STAGES)) continue;
      const id = ITEM_STAGES[k as keyof typeof ITEM_STAGES];
      if (sim.boosts[id] >= MAX_BOOST) continue;
      sim.boosts[id]++;
      yield* this.say(this.text.get('PokemonsStatRose', [name, this.text.stat(id)], 'Ally'));
    }
    if (use.stages.crit && !sim.volatiles['focusenergy']) {
      sim.addVolatile('focusenergy', sim);
      yield* this.say(this.text.get('PokemonIsGettingPumped', [name]));
    }
    if (use.flags.includes('guardSpec') && !this.sim.p1.sideConditions['mist']) {
      // Decomp: SIDE_CONDITION_MIST for 5 turns (the sim's Mist lasts 5 as well).
      this.sim.p1.addSideCondition('mist', sim);
      yield* this.say(this.text.get('YourTeamBecameShroudedInAWhiteFog'));
    }
    // The sim's own lines for these (side start, volatile start) are not shown again.
    this.logPos = this.sim.log.length;
    this.itemFriendship(this.party[this.active]!, rec);
  }

  // ---------- messages ----------

  private printer: TextPrinter | null = null;
  /** The touch screen was touched last tick (a touch this tick is a new one when it was not). */
  private touchedBefore = false;

  /**
   * Decomp BattleMessage_Print: a text printer at the battle's text speed with the battle's render flags
   * (BattleSys_SetRenderControlFlags): A/B speed-up, auto-scroll at {clear}/{scroll}; outside the catching
   * tutorial a fresh A/B or touch ends that wait early and touch speeds up printing too. Link and recorded
   * battles (fixed FAST speed, no early end) do not exist here. The commands' line has its own speed (`show`).
   */
  private startMessage(message: string, speed = this.deps.textSpeed): void {
    const tutorial = this.setup.kind === 'tutorial';
    this.printer = new TextPrinter(toPrintOps(message), { speed, canSpeedUp: true, speedUpOnTouch: !tutorial, autoScroll: { skip: !tutorial }, callback: (cue) => this.textCue(cue) });
    this.message = { text: this.printer.text(), done: this.printer.done };
  }

  /**
   * The battle's texts carry their own sounds as `{wait n}` codes (decomp BattleMessage_Callback, given to every printer of
   * the message window): the level-up, learned-move and capture fanfares, "Poof!"'s sound, and the waits for a sound
   * effect or a fanfare to end. True holds the text.
   */
  private textCue(cue: number): boolean {
    const s = this.deps.sound;
    if (cue === 1) return s?.sePlaying?.() ?? false;
    if (cue === 2) return s?.waitFanfare?.() ?? false;
    if (cue === 3) s?.fanfare?.(FANFARE.caught);
    else if (cue === 4) this.engineSe(SE.bounce[0]);
    else if (cue === 5) s?.fanfare?.(FANFARE.levelUp);
    return false;
  }

  /** One tick of printing: the print task runs twice a DS frame (main.c). */
  private printStep(): void {
    const p = this.printer;
    if (!p || p.done) return;
    const has = (b: Button) => this.input.pressed.includes(b);
    const input = {
      pressed: has('a') || has('b'),
      held: this.input.held.includes('a') || this.input.held.includes('b'),
      touchPressed: this.touchPressed(),
      touchHeld: this.input.touch !== null,
    };
    // A sound for each press that ends a {clear}/{scroll} wait early; the auto-scroll's own end is silent.
    for (let i = 0; i < 2; i++) if (p.subStep(input)) this.engineSe(SE.confirm);
    // The view's `done`: the text so far is all printed (the printer finished, or waits at a {clear}/{scroll}).
    this.message = { text: p.text(), done: p.done || p.waiting };
  }

  /** gSystem.touchPressed: the screen touched this tick and not the one before. */
  private touchPressed(): boolean {
    return this.input.touch !== null && !this.touchedBefore;
  }

  /**
   * The wait after a message (decomp BtlCmd_WaitButtonABTime): `frames` ticks; outside link battles a fresh A, B, X or Y
   * press or a tap on the touch screen ends it, read from its first tick on (the caller has yielded since the message ended).
   */
  *hold(frames = MESSAGE_HOLD): Tick {
    for (let t = 0; t < frames && !this.buttonPressed(); t++) yield;
  }

  *print(message: string): Tick {
    this.startMessage(message);
    yield* this.printed();
  }

  /** Until the message is printed. */
  private *printed(): Tick {
    while (!this.printer!.done) {
      this.printStep();
      yield;
    }
  }

  private buttonPressed(): boolean {
    const p = this.input.pressed;
    return p.includes('a') || p.includes('b') || p.includes('x') || p.includes('y') || this.touchPressed();
  }

  /** Prints the message and holds it. */
  *say(message: string, frames = MESSAGE_HOLD): Tick {
    yield* this.print(message);
    yield* this.hold(frames);
  }

  // ---------- prompt input (d-pad cursor; touch and replays use `choose`) ----------

  private navigate(input: InputFrame): void {
    const p = this.prompt!;
    const press = (b: string) => input.pressed.includes(b as never);
    if (p.kind === 'command' && this.doubles && press('start')) {
      this.hpNumbers = !this.hpNumbers;
    }
    if (p.kind === 'target') {
      if (press('b')) return this.choose({ kind: 'cancel' });
      const aim = p.move.aim!;
      p.cursor = targetCursor(p.cursor, aim, (d) => press(d));
      if (!press('a')) return;
      if (p.cursor === TARGET_CANCEL) this.choose({ kind: 'cancel' });
      else this.choose(aim.group ? { kind: 'move', slot: p.slot } : { kind: 'move', slot: p.slot, target: p.cursor });
      return;
    }
    if (p.kind === 'learn-ask' || p.kind === 'forfeit') {
      // YES / NO; B is NO.
      if (press('left')) p.cursor = 0;
      else if (press('right')) p.cursor = 1;
      else if (press('up') || press('down')) p.cursor = p.cursor ? 0 : 1;
      if (press('b')) this.choose({ kind: 'answer', yes: false });
      else if (press('a')) this.choose({ kind: 'answer', yes: p.cursor === 0 });
      return;
    }
    if (p.kind === 'command') {
      // DS layout: Fight on top; Bag, Run, Pokémon below, left to right.
      const row = [1, 3, 2];
      if (press('up')) p.cursor = 0;
      else if (press('down') && p.cursor === 0) p.cursor = 3;
      else if (press('left') || press('right')) {
        const at = row.indexOf(p.cursor);
        if (at >= 0) p.cursor = row[Math.max(0, Math.min(2, at + (press('left') ? -1 : 1)))]!;
      }
      // B on the second battler's card: back to the first (CANCEL).
      if (press('b') && p.canRewind) {
        this.choose({ kind: 'cancel' });
        return;
      }
      if (!press('a')) return;
      if (!p.enabled[p.cursor]) return;
      // Safari (decomp PLAYER_INPUT_SAFARI_*): Ball, Bait, Mud and Run on the same buttons.
      if (this.safari) {
        this.choose(p.cursor === 3 ? { kind: 'run' } : { kind: 'safari', action: (['ball', 'bait', 'mud'] as const)[p.cursor]! });
        return;
      }
      if (p.cursor === 0) this.choose({ kind: 'fight' });
      // The second battler's RUN button is CANCEL while it can go back (decomp hasCancelButton).
      else this.choose({ kind: p.cursor === 1 ? 'bag' : p.cursor === 2 ? 'party' : p.canRewind ? 'cancel' : 'run' });
      return;
    }
    if (p.kind === 'nickname') {
      // YES / NO; B is NO.
      if (press('left')) p.cursor = 0;
      else if (press('right')) p.cursor = 1;
      else if (press('up') || press('down')) p.cursor = p.cursor ? 0 : 1;
      if (press('b')) this.choose({ kind: 'nickname', give: false });
      else if (press('a')) this.choose({ kind: 'nickname', give: p.cursor === 0 });
      return;
    }
    if (p.kind === 'naming') return;
    if (p.kind === 'shift') {
      // YES / NO; B is NO.
      if (press('left')) p.cursor = 0;
      else if (press('right')) p.cursor = 1;
      else if (press('up') || press('down')) p.cursor = p.cursor ? 0 : 1;
      if (press('b')) this.choose({ kind: 'keep' });
      else if (press('a')) this.choose({ kind: p.cursor === 0 ? 'party' : 'keep' });
      return;
    }
    if (p.kind === 'next') {
      // YES / NO; B is NO.
      if (press('left')) p.cursor = 0;
      else if (press('right')) p.cursor = 1;
      else if (press('up') || press('down')) p.cursor = p.cursor ? 0 : 1;
      if (press('b')) this.choose({ kind: 'run' });
      else if (press('a')) this.choose({ kind: p.cursor === 0 ? 'party' : 'run' });
      return;
    }
    if (p.kind === 'fight') {
      const n = p.moves.length;
      if (press('b')) {
        this.engineSe(SE.decide);
        this.prompt = this.commandPrompt();
        return;
      }
      let c = p.cursor;
      if (press('left') && c % 2) c--;
      if (press('right') && c % 2 === 0) c++;
      if (press('up') && c >= 2) c -= 2;
      if (press('down') && c < 2) c += 2;
      if (c < n) p.cursor = c;
      // A move that can't be used now is refused with its message (`choose`).
      if (press('a')) this.choose({ kind: 'move', slot: p.cursor });
    }
  }

  // ---------- helpers ----------

  /** A trainer's class name and name (decomp TAG_TRCLASS_TRNAME); a rival takes the rival's name (Trainer_Encounter). */
  private trainerVars(t: Trainer = this.trainer!): [string, string] {
    const cls = this.deps.registries.texts.get(t.className);
    if (!cls) throw new Error(`battle: missing text ${t.className}`);
    return [plainText(cls.text), this.trainerName(t)];
  }

  private trainerName(t: Trainer): string {
    return bare(t.class).endsWith('TRAINER_CLASS_RIVAL') ? this.deps.player.rival : t.name;
  }

  /**
   * A sim side's team: the leads of its battlers (`teams`, in position order) first, then each party's other
   * Pokémon in party order (eggs never battle). Teams sharing a party share its sims. Type 19: both trainers'
   * leads, then the first trainer's reserve, then the second's (up to 12 members).
   */
  private addSide(player: SimSide, teams: Team[]): void {
    const order: [Team, number][] = teams.map((t) => [t, t.active]);
    for (const t of teams) {
      if (teams.find((x) => x.party === t.party) !== t) continue;
      for (const [i, m] of t.party.entries()) if (!m.isEgg && !order.some(([x, k]) => x.party === t.party && k === i)) order.push([t, i]);
    }
    this.sim.setPlayer(player, { name: OWNERS[SIM_SIDES.indexOf(player)]!, team: order.map(([t, i]) => simSet(this.data, this.dex, t.party[i]!, this.nameOf(t.party[i]!))) });
    const shared = new Map<Pokemon[], (SimMon | null)[]>();
    for (const t of teams) {
      if (!shared.has(t.party)) shared.set(t.party, t.party.map(() => null));
      t.sims = shared.get(t.party)!;
    }
    order.forEach(([t, index], k) => {
      t.sims[index] = this.sim[player]!.pokemon[k] as SimMon;
      this.pushSim(t, index, true);
    });
  }

  activeSim(team: Team): SimMon {
    const s = team.active < 0 ? team.empty : team.sims[team.active];
    if (!s) throw new Error('battle: no active Pokémon');
    return s;
  }

  private side(mon: Pokemon, battler: number): Side {
    const side = battler & 1 ? 'enemy' : 'player';
    const level = mon.level;
    const table = this.dex.expTable(this.dex.form(mon.species, mon.form).growthRate);
    const base = table[level]!;
    const span = level >= 100 ? 0 : table[level + 1]! - base;
    const view: BattlerView = {
      battler,
      owner: this.owners[battler]!,
      position: battler >> 1 ? 1 : 0,
      side,
      species: mon.species,
      form: mon.form,
      shiny: isShiny(mon.otId, mon.pid),
      gender: monGender(this.dex, mon),
      name: this.nameOf(mon),
      level,
      hp: mon.hp,
      maxHp: mon.stats.hp,
      status: mon.status,
      ...(side === 'player' ? { exp: { into: span ? mon.exp - base : 0, span } } : { caught: this.deps.caught.includes(mon.species) }),
      visible: false,
      dx: 0,
      dy: 0,
      scale: 1,
      clip: 0,
      healthbox: { visible: false, dx: 0 },
    };
    return { id: battler, mon, view, hpTemp: gaugeTemp(mon.stats.hp, mon.hp, HP_PIXELS), expTemp: view.exp ? gaugeTemp(span, view.exp.into, EXP_PIXELS) : 0 };
  }

  /** The DS battler id of a protocol ident or side id (p1 → 0 … p4 → 3: one sim side per battler; doubles by position). */
  battlerOf(ident: string): number {
    const b = SIM_SIDES.indexOf(ident.slice(0, 2) as SimSide);
    if (b < 0) throw new Error(`battle: unknown battler ${ident}`);
    // Doubles: `p1a`/`p2a` the first positions (0, 1), `p1b`/`p2b` the second (2, 3); a bare side id its side.
    return this.format === 'doubles' && ident[2] === 'b' ? b + 2 : b;
  }

  who(side: Side): Who {
    return (side.id & 1) === 0 ? 'Ally' : this.trainer ? 'Foe' : 'Wild';
  }

  private nameOf(mon: Pokemon): string {
    return mon.nickname ?? this.deps.registries.species.get(mon.species)!.name;
  }

  private move(id: Id): Move {
    const m = this.deps.registries.moves.get(id);
    if (!m) throw new Error(`battle: unknown move ${id}`);
    return m;
  }

  private moveView(m: Move, pp: number, max: number): BattleMoveView {
    return { move: m.id, name: m.name, type: m.type, category: m.category, power: m.power, pp, maxPp: max };
  }

  /** A move of the party Pokémon's own. */
  private partyMoveView(mon: Pokemon, slot: number): BattleMoveView {
    const m = this.move(mon.moves[slot]!);
    return this.moveView(m, mon.pp[slot]!, maxPp(m.pp, mon.ppUps[slot] ?? 0));
  }

  /** Fight, Bag, Pokémon, Run; the first battle has Fight only (decomp subscreen layouts 5/6). */
  private commandPrompt(): Extract<BattlePrompt, { kind: 'command' }> {
    const all = this.setup.kind !== 'first';
    // The frontier's touch screen has no BAG (decomp BattleSubscreen with BATTLE_TYPE_FRONTIER).
    const encore = this.safari ? null : this.encoreSlot(this.actor);
    return {
      kind: 'command',
      cursor: this.commandCursor.get(this.actor) ?? 0,
      enabled: [true, all && !this.frontier, all, all],
      moves: this.safari ? [] : this.moveViews(this.acting.mon, this.acting),
      actor: this.actor,
      ...(this.canRewind ? { canRewind: true } : {}),
      ...(encore !== null ? { encore } : {}),
    };
  }

  /**
   * The lead's moves with their PP as the sim has them now; in doubles, for the acting battler, each move's `aim`. In
   * battle they are the battler's own (decomp battleMons[].moves): after Transform the target's, at 5 PP each, and a
   * move Mimic copied in Mimic's slot, until it leaves the field.
   */
  private moveViews(mon: Pokemon, user?: Side): BattleMoveView[] {
    const index = this.own.party.indexOf(mon);
    const sim = index >= 0 ? this.own.sims[index] : null;
    if (!sim) return mon.moves.map((_, i) => this.partyMoveView(mon, i));
    return sim.moveSlots
      .filter((slot) => slot.id !== PASS_MOVE && slot.id !== ESCAPE_MOVE)
      .map((slot, i) => {
        // A base slot is the party move's (its PP Ups count), or the one it has just sketched; a copied one (Transform,
        // Mimic) is the sim's own.
        const base = slot === sim.baseMoveSlots[i];
        const m = base && slot.id === this.data.move(mon.moves[i]!) ? this.move(mon.moves[i]!) : this.data.packMove(slot.id);
        const view = this.moveView(m, slot.pp, base ? maxPp(m.pp, mon.ppUps[i] ?? 0) : slot.maxpp);
        const aim = user && this.aim(user, slot);
        return aim ? { ...view, aim } : view;
      });
  }

  /** Our stats are authoritative (pack data, our rules): written over the sim's own. */
  private applyStats(sim: SimMon, mon: Pokemon): void {
    const stats = { atk: mon.stats.attack, def: mon.stats.defense, spa: mon.stats.spAttack, spd: mon.stats.spDefense, spe: mon.stats.speed };
    sim.level = mon.level;
    sim.set.level = mon.level;
    sim.baseStoredStats = { ...stats, hp: mon.stats.hp } as never;
    for (const k of Object.keys(SIM_STATS) as (keyof typeof SIM_STATS)[]) sim.storedStats[k] = stats[k];
    sim.speed = stats.spe;
    sim.maxhp = sim.baseMaxhp = mon.stats.hp;
  }

  /**
   * Party → sim: level, stats, HP, moves and PP; at the start of the battle with the status, later after a level-up
   * (decomp BattleSystem_ReloadPokemon: the stats are its own again even while Transformed; the moves Transform and Mimic
   * copied stay).
   */
  private pushSim(team: Team, index: number, start: boolean): void {
    const mon = team.party[index]!;
    const sim = team.sims[index]!;
    this.applyStats(sim, mon);
    sim.hp = mon.hp;
    if (!start) sim.updateSpeed();
    if (start) {
      if (mon.hp === 0) sim.fainted = true;
      const status = STATUS_TO_SIM[mon.status];
      sim.status = status as never;
      const turns = status === 'slp' ? this.sleepTurns(team, index) : 0;
      sim.statusState = this.sim.initEffectState({ id: status, target: sim, ...(status === 'slp' ? { startTime: turns, time: turns } : {}) } as never);
    }
    sim.baseMoveSlots = mon.moves.map((id, i) => {
      const m = this.sim.dex.moves.get(this.data.move(id));
      const pp = { pp: mon.pp[i]!, maxpp: maxPp(this.move(id).pp, mon.ppUps[i] ?? 0) };
      const known = start ? undefined : sim.baseMoveSlots[i];
      return known?.id === m.id ? Object.assign(known, pp) : ({ move: m.name, id: m.id, ...pp, target: m.target, disabled: false, disabledSource: '', used: false } as never);
    });
    if (start || !sim.transformed) sim.moveSlots = sim.baseMoveSlots.map((slot, i) => (!start && sim.moveSlots[i]?.virtual ? sim.moveSlots[i] : slot));
    // Transform's copies take their maximum PP from these, by slot (decomp: BattleMon.ppUps is not copied).
    sim.ppUps = mon.moves.map((_, i) => mon.ppUps[i] ?? 0);
  }

  /** The player's side as the bag code reads it. */
  get party(): Pokemon[] {
    return this.own.party;
  }

  /** The acting battler's party slot (singles: the player's Pokémon out). */
  private get active(): number {
    return this.teams[this.actor]!.active;
  }

  /** A party slot one of the player's battlers has out. */
  private inBattle(slot: number): boolean {
    return this.playerBattlers().some((b) => this.teams[b]!.active === slot);
  }

  /** A party slot that can come in now: not out, not picked by the other battler's command, able to fight. */
  private canSendOut(slot: number): boolean {
    const mon = this.party[slot];
    return !!mon && !mon.isEgg && !this.inBattle(slot) && !this.reserved.has(slot) && this.simMon(slot).hp > 0;
  }

  private simMon(index: number): SimMon {
    const s = this.own.sims[index];
    if (!s) throw new Error(`battle: party slot ${index} is not in the battle`);
    return s;
  }

  private roamerAfter(): Pick<BattleResult, 'roamer'> {
    const sim = this.foe.sims[0];
    if (!sim) throw new Error('battle: the roamer is not in the battle');
    return { roamer: { hp: sim.hp, status: STATUS_FROM_SIM[sim.status] ?? 'none' } };
  }

  /**
   * A sleeping Pokémon's turns at the start: a frontier battle's own (contracts `FrontierBattle.sleep`: the Arcade's
   * sleep effect, 2–5), else 3.
   */
  private sleepTurns(team: Team, index: number): number {
    const sleep = this.setup.frontier?.sleep;
    const turns = sleep && (team === this.own ? sleep.player : team === this.foe ? sleep.enemy : null)?.[index];
    return turns || 3;
  }

  /** Sim → party: HP, status, PP, the held item. */
  private pullSim(team: Team, index: number): void {
    this.pull(team.party[index]!, team.sims[index]!);
  }

  /**
   * The held item follows the battle (decomp BtlIOCmd_UpdatePartyMon): an eaten berry or a used-up item is
   * gone, a stolen or tricked one stays. A knocked-off item is not written back (knockedOffItemsMask), so
   * the Pokémon has it again after the battle. A sketched
   * move takes Sketch's place (BtlCmd_TrySketch updates the party too).
   */
  pull(mon: Pokemon, sim: SimMon): void {
    const held = itemAfter(sim);
    mon.heldItem = held ? this.data.packItem(held) : null;
    mon.hp = sim.hp;
    mon.status = STATUS_FROM_SIM[sim.status] ?? 'none';
    mon.moves.forEach((id, i) => {
      const slot = sim.baseMoveSlots[i];
      if (!slot) return;
      const sketched = slot.id !== 'sketch' && this.data.move(id) === 'sketch';
      if (sketched) setMoveSlot(this.dex, mon, i, this.data.packMove(slot.id).id);
      if (sketched || slot.id === this.data.move(id)) mon.pp[i] = slot.pp;
    });
  }
}
