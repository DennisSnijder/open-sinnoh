/**
 * Catching a wild Pokémon: the ball's throw, shakes and catch roll (decomp ov12_02235E94.c, BattleScript_CatchMonTask),
 * then the Pokédex entry, the nickname and where the Pokémon goes. Which item may be used, and what the other items
 * do, stay with the controller (`checkItem`, `useItem`).
 */
import { type Dex, type Id, monGender, PARTY_SIZE, type Pokemon } from '@opensinnoh/core';
import type { BattleChoice, BattlePrompt, BattleResult, BattleSetup, BattleView, Item } from '@opensinnoh/contracts';
import { apricornCatchRate, ballModifier, CAUGHT, catchShakes, safariScaled } from '../catch.ts';
import type { BattleText } from '../messages.ts';
import type { Lcrng } from '../sim/dex.ts';
import { ballColor } from './entrances.ts';
import { bare, STATUS_FROM_SIM, type BattleHost, type Side, type SimMon, type Tick } from './host.ts';
import { SE } from './sounds.ts';

/** The broken-free messages by the shakes before it (decomp BattleStrings 863–866). */
export const BROKE_FREE = ['OhNoThePokemonBrokeFree', 'AwwItAppearedToBeCaught', 'AarghAlmostHadIt', 'ShootItWasSoCloseToo'];
/**
 * The ball (DS px, ticks): its flight from the player's side to the foe, where it opens, and the spot it
 * drops to (decomp ov12_02235E94.c BallRotation: 32 px down over 10 frames). The rest follows that
 * file's sequences one step per frame; its tasks are SysTasks of the main loop, which runs at 30 Hz, so a
 * frame is a tick:
 * - the bounce (20 frames, Unk_ov12_0223ACF0): the ball's y step each frame and whether it shows its
 *   squashed cell (open animation frame 1);
 * - each shake: 14 frames still, then the rock (Unk_ov12_0223AC38, 6 frames; the third has 5 more still
 *   frames): the ball moves
 *   sideways and turns 2° per px, clockwise to the right, so it rocks on the ground; the second and third
 *   at half the swing; then 12 frames before the next (BattleScript_CatchMonTask);
 * - caught: 12 frames, the ball darkens to 10/16 while three stars fly out (the catch particle emitter,
 *   19-frame particles), "Gotcha!", then it fades out over 16 frames.
 */
const FRIEND_BALL_FRIENDSHIP = 200;
const BALL_FROM = { x: 32, y: 112 };
const BALL_AT = { x: 192, y: 48 };
const BALL_REST_Y = 80;
export const BALL_FLIGHT = 20;
const BALL_ABSORB = 10;
const BALL_DROP = 10;
/** The bounce: [y step, squashed] per frame (the steps of each bounce sum to 0). */
// prettier-ignore
const BALL_BOUNCE: [number, boolean][] = [
  [-7, true], [-5, false], [-3, false], [-2, false], [2, false], [3, false], [5, false], [7, true],
  [-5, true], [-3, false], [-2, false], [2, false], [3, false], [5, true],
  [-2, false], [-1, false], [1, false], [2, false],
  [-2, true], [2, true],
];
/** Knocked away by a trainer: where to, and the ticks (ov12_022369FC: 12 px up on the way). */
const BALL_KNOCKED_TO = { x: 60, y: 180 };
const BALL_KNOCKED = 10;
/** The bounces' sounds by frame (from 1): each touch of the ground, lower and lower. */
const BALL_BOUNCE_SOUNDS = new Map<number, number>([[1, SE.bounce[0]], [8, SE.bounce[0]], [14, SE.bounce[1]], [18, SE.bounce[2]], [20, SE.bounce[3]]]);
const BALL_SHAKE_WAIT = 14;
/** Each rock: the x step per frame. */
const BALL_SHAKES = [[-2, 0, 2, 2, 0, -2], [-1, 0, 1, 1, 0, -1], [-1, 0, 1, 1, 0, -1, 0, 0, 0, 0, 0]];
/** The rock's frame with its sound. */
const BALL_ROCK_SOUND = 4;
const BALL_SHAKE_PAUSE = 12;
const BALL_CAUGHT_WAIT = 12;
const BALL_SHADE = 10 / 16;
/** The stars' 19-frame particles, and a few frames more. */
const BALL_STARS = 22;
const BALL_FADE_OUT = 16;
/** Ticks of the fades to the caught Pokémon's scene and back (PaletteData_StartFade, 0 to 16). */
const SCENE_FADE = 16;
/** The open animation's frame 1 (the squashed ball at a bounce's touch): its tick. */
const BALL_SQUASH_TICK = 10;

/** A ball (or the Safari bait and mud) on its way to the foe, `t` ticks after the throw. */
export function ballInFlight(item: Id, t: number): NonNullable<BattleView['ball']> {
  const k = t / BALL_FLIGHT;
  return { item, x: Math.round(BALL_FROM.x + (BALL_AT.x - BALL_FROM.x) * k), y: Math.round(BALL_FROM.y + (BALL_AT.y - BALL_FROM.y) * k - Math.sin(Math.PI * k) * 40), anim: 0, tick: t, tilt: 0, shade: 0, alpha: 1, stars: null };
}

export interface CatchingHost extends BattleHost {
  readonly setup: BattleSetup;
  readonly dex: Dex;
  readonly rng: Lcrng;
  /** The player's party. */
  readonly party: Pokemon[];
  readonly doubles: boolean;
  readonly turns: number;
  /** A Safari battle's catch stage; null in other battles. */
  readonly safari: { readonly stage: number } | null;
  prompt: BattlePrompt | null;
  /** The enemy battlers. */
  foes(): Side[];
  /** Out of the ball: grows, cries and moves. */
  comeOut(sides: Side[], how: { each: () => void; ball: Id }): Tick;
  /** The battlers, healthboxes, trainers and the message leave the scene. */
  clearScene(): void;
  /** The experience of the Pokémon just caught, with the option for it (`BattleDeps.catchExp`). */
  catchExp(caught: Side): Tick;
  /** Sim → party: HP, status, PP, the held item. */
  pull(mon: Pokemon, sim: SimMon): void;
  /** Shows the prompt with its message and waits for the answer. */
  ask(prompt: BattlePrompt, message: string): Generator<void, BattleChoice, void>;
}

export class Catching {
  private readonly text: BattleText;
  /** The ball on screen (the view's). */
  ball: BattleView['ball'] = null;
  /** The wild Pokémon a ball is thrown at (decomp: the first enemy, else the second). */
  side: Side | null = null;
  /** The caught Pokémon being named (the naming screen's answer: undefined while it is open). */
  naming: { mon: Pokemon; name: string | null | undefined } | null = null;
  /** The Pokédex entry after a new catch is open (`app()`), until `appDone`. */
  dexEntryOpen = false;
  /** The scene of the caught Pokémon alone (the view's `caught`). */
  scene: BattleView['caught'] | null = null;
  /** The Pokémon caught, and its box when the party was full (the result's). */
  caught: BattleResult['caught'] = null;

  constructor(private readonly host: CatchingHost) {
    this.text = host.text;
  }

  private say(message: string): Tick {
    return this.host.say(message);
  }

  /**
   * Decomp subscript_throw_pokeball and BattleScript_CatchMonTask: "X used one Y!", the throw, the ball
   * opens and takes the Pokémon in, it drops, shakes (CalcCatchShakes, drawn as it opens), then caught or
   * broke free.
   */
  *throwBall(rec: Item): Tick {
    // The wild Pokémon left standing: the first enemy, else the second (decomp BattleScript_CatchMonTask).
    this.side = this.host.foes().find((f) => this.host.activeSim(this.host.teams[f.id]!).hp > 0) ?? null;
    if (!this.side) throw new Error('battle: a ball thrown with no wild Pokémon standing');
    yield* this.host.print(this.text.get('PlayerUsedOneItem', [this.host.deps.player.name, rec.name]));
    const shakes = yield* this.ballThrow(rec, () => this.catchShakes(rec));
    if (shakes === CAUGHT) yield* this.caughtMon(rec);
    else yield* this.say(this.text.get(BROKE_FREE[shakes]!));
  }

  /**
   * The ball's flight, the Pokémon taken in, the drop and bounce, the shakes (`shakes` is drawn as the ball
   * opens), then the caught stars, or the ball opening again with the Pokémon back out. Returns the shakes
   * (CAUGHT when caught; the ball stays on screen for the caller).
   */
  *ballThrow(rec: Item, rollShakes: () => number): Generator<void, number, void> {
    // Where the ball opens: the target's spot (doubles: the enemy slot's, docs/research/double-battles.md §4).
    const target = this.side!;
    const at = this.host.doubles ? (target.id === 1 ? { x: 216, y: 48 } : { x: 176, y: 40 }) : BALL_AT;
    const restY = at.y + BALL_REST_Y - BALL_AT.y;
    const ball = (x: number, y: number, anim: 0 | 1, tick: number, tilt = 0) => {
      this.ball = { item: rec.id, x: Math.round(x), y: Math.round(y), anim, tick, tilt, shade: 0, alpha: 1, stars: null };
    };
    this.host.engineSe(SE.throw);
    for (let t = 1; t <= BALL_FLIGHT; t++) {
      const k = t / BALL_FLIGHT;
      ball(BALL_FROM.x + (at.x - BALL_FROM.x) * k, BALL_FROM.y + (at.y - BALL_FROM.y) * k - Math.sin(Math.PI * k) * 40, 0, t);
      yield;
    }
    this.host.engineSe(SE.ballHit, target);
    const foe = target.view;
    const color = ballColor(rec.sourceIndex ?? 0);
    for (let t = 1; t <= BALL_ABSORB; t++) {
      foe.tint = { color, amount: t };
      ball(at.x, at.y, 1, t);
      foe.scale = 1 - t / BALL_ABSORB;
      yield;
    }
    foe.visible = false;
    delete foe.tint;
    foe.scale = 1;
    const shakes = rollShakes();
    for (let t = 1; t <= BALL_DROP; t++) {
      ball(at.x, at.y + ((restY - at.y) * t) / BALL_DROP, 0, 0);
      yield;
    }
    let y = restY;
    for (const [t, [dy, squash]] of BALL_BOUNCE.entries()) {
      y += dy;
      const sound = BALL_BOUNCE_SOUNDS.get(t + 1);
      if (sound) this.host.engineSe(sound, target);
      ball(at.x, y, squash ? 1 : 0, squash ? BALL_SQUASH_TICK : 0);
      yield;
    }
    for (let s = 0; s < Math.min(shakes, 3); s++) {
      for (let t = 0; t < BALL_SHAKE_WAIT; t++) {
        ball(at.x, restY, 0, 0);
        yield;
      }
      let dx = 0;
      for (const [t, step] of BALL_SHAKES[s]!.entries()) {
        dx += step;
        if (t === BALL_ROCK_SOUND) this.host.engineSe(SE.ballRock, target);
        ball(at.x + dx, restY, 0, 0, (dx * 2) / 360);
        yield;
      }
      for (let t = 0; t < BALL_SHAKE_PAUSE; t++) {
        ball(at.x, restY, 0, 0);
        yield;
      }
    }
    if (shakes === CAUGHT) {
      for (let t = 0; t < BALL_CAUGHT_WAIT; t++) yield;
      this.host.engineSe(SE.caught, target);
      for (let t = 0; t < BALL_STARS; t++) {
        this.ball = { ...this.ball!, shade: BALL_SHADE, stars: t };
        yield;
      }
      this.ball = { ...this.ball!, stars: null };
      return CAUGHT;
    }
    // Broke free: the ball opens and the Pokémon comes back out (decomp Task_ShowPokemon).
    let open = 0;
    const show = () => {
      if (++open <= 8) ball(at.x, restY, 1, open);
      else this.ball = null;
    };
    yield* this.host.comeOut([target], { each: show, ball: rec.id });
    return shakes;
  }

  /** The caught ball brightens again and fades out. */
  *ballFadeOut(): Tick {
    for (let t = 1; t <= BALL_FADE_OUT; t++) {
      this.ball = { ...this.ball!, shade: 0, alpha: 1 - t / BALL_FADE_OUT };
      yield;
    }
  }

  /**
   * A ball thrown in a trainer battle (decomp BattleScript_CatchMonTask with BATTLE_TYPE_TRAINER): the trainer
   * knocks it away and it flies back past the player, "The Trainer blocked the Ball!", "Don't be a thief!". The ball stays in the bag
   * (BattleController_UseBagItem removes balls only outside trainer battles); the turn is spent.
   */
  *blockedBall(rec: Item): Tick {
    yield* this.host.print(this.text.get('PlayerUsedOneItem', [this.host.deps.player.name, rec.name]));
    this.host.engineSe(SE.throw);
    for (let t = 1; t <= BALL_FLIGHT; t++) {
      this.ball = ballInFlight(rec.id, t);
      yield;
    }
    this.host.engineSe(SE.bounce[0], this.host.foes()[0]);
    for (let t = 1; t <= BALL_KNOCKED; t++) {
      const k = t / BALL_KNOCKED;
      this.ball = { ...ballInFlight(rec.id, 0), x: Math.round(BALL_AT.x + (BALL_KNOCKED_TO.x - BALL_AT.x) * k), y: Math.round(BALL_AT.y + (BALL_KNOCKED_TO.y - BALL_AT.y) * k - Math.sin(Math.PI * k) * 12) };
      yield;
    }
    this.ball = null;
    yield* this.say(this.text.get('TheTrainerBlockedTheBall'));
    yield* this.say(this.text.get('DontBeAThief'));
  }

  /** The species a Pokémon stands as: a transformed one is what it copied (BtlCmd_Transform copies the battler's species and types). */
  private standsAs(foe: Pokemon, sim: SimMon): Pokemon {
    if (!sim.transformed) return foe;
    for (const t of this.host.teams) for (const [i, s] of t.sims.entries()) if (s && !s.transformed && s.species.id === sim.species.id) return t.party[i]!;
    return foe;
  }

  /** The catch inputs at the moment the ball opens (decomp BattleScript_CalcCatchShakes; rolls are the battle's u16 draws). */
  catchShakes(rec: Item): number {
    const team = this.host.teams[this.side!.id]!;
    const foe = this.side!.mon;
    const seen = this.standsAs(foe, team.sims[0]!);
    const stats = this.host.dex.form(seen.species, seen.form);
    const ballMod = ballModifier(bare(rec.id), {
      // Battler_MonType: Color Change and the like count.
      types: team.sims[0]!.types.map((t) => `TYPE_${t.toUpperCase()}`),
      level: foe.level,
      terrain: this.host.setup.terrain && bare(this.host.setup.terrain),
      time: this.host.setup.time,
      caughtBefore: this.host.deps.caught.includes(seen.species),
      turns: this.host.turns - 1,
    });
    // Decomp: a Safari Ball scales the catch rate by the catch stage (sSafariCatchRate).
    const catchRate = this.host.safari && bare(rec.id) === 'ITEM_SAFARI_BALL' ? safariScaled(stats.catchRate, this.host.safari.stage) : stats.catchRate;
    const own = this.host.teams[0]!;
    const thrower = own.party[own.active]!;
    const rate = apricornCatchRate(bare(rec.id), catchRate, {
      target: { species: bare(seen.species), gender: monGender(this.host.dex, foe), level: foe.level, speed: stats.baseStats.speed, weight: Math.round(team.sims[0]!.getWeight() * 10) },
      own: { species: bare(thrower.species), gender: monGender(this.host.dex, thrower), level: thrower.level },
      fishing: this.host.setup.fishing === true,
    });
    return catchShakes({ ...(this.host.deps.cheats?.catch && { alwaysCatch: true }), catchRate: rate, ball: bare(rec.id), ballMod, maxHp: team.sims[0]!.maxhp, hp: team.sims[0]!.hp, status: STATUS_FROM_SIM[team.sims[0]!.status] ?? 'none', rand16: () => this.host.rng.next16() });
  }

  /** The scene fades to black, the Pokémon with it. */
  private *toBlack(): Tick {
    const mon = this.scene?.mon ?? null;
    for (let t = 1; t <= SCENE_FADE; t++) {
      this.scene = { mon, black: t / SCENE_FADE, lit: false };
      yield;
    }
  }

  /** The entry closed: its Pokémon stands lit on the black from now on, before the battle's next step. */
  closeDexEntry(): void {
    this.dexEntryOpen = false;
    this.scene!.lit = true;
  }

  /** The scene comes out of black, but for a Pokémon already lit. */
  private *fromBlack(): Tick {
    const scene = this.scene!;
    for (let t = 1; t <= SCENE_FADE; t++) {
      scene.black = 1 - t / SCENE_FADE;
      yield;
    }
  }

  /**
   * Caught (decomp SEQ_CATCH_MON_*): "Gotcha!", the experience (an option, not the DS's), the Pokédex line and entry for
   * a new species, then, with only the caught Pokémon left on the scene, the nickname and the party or the PC.
   */
  *caughtMon(rec: Item): Tick {
    const foe = this.side!;
    const team = this.host.teams[foe.id]!;
    foe.view.healthbox.visible = false;
    // Decomp SEQ_CATCH_MON_PRINT_POKEMON_WAS_CAUGHT plays the wild victory music with "Gotcha!".
    this.host.victory();
    yield* this.say(this.text.get('GotchaPokemonWasCaught', [foe.view.name]));
    yield* this.ballFadeOut();
    yield* this.host.catchExp(foe);
    const mon = team.party[0]!;
    this.host.pull(mon, team.sims[0]!);
    mon.ball = rec.id;
    // HeartGold's Friend Ball (FRIENDSHIP_TIER_HI_MIN).
    if (bare(rec.id) === 'ITEM_FRIEND_BALL') mon.friendship = FRIEND_BALL_FRIENDSHIP;
    const fresh = !this.host.deps.caught.includes(mon.species);
    if (fresh) yield* this.say(this.text.get('PokemonsDataWasAddedToThePokedex', [foe.view.name]));
    yield* this.toBlack();
    this.host.clearScene();
    this.ball = null;
    const { shiny, gender } = foe.view;
    this.scene = { mon: { species: mon.species, form: mon.form, shiny, gender }, black: 1, lit: false };
    // Decomp SEQ_CATCH_MON_SET_POKEDEX_DATA: the entry screen (the game hosts it: `app()`), until it closes.
    if (fresh && this.host.deps.registries.species.get(mon.species)!.dex) {
      this.dexEntryOpen = true;
      this.host.prompt = { kind: 'pokedex' };
      while (this.dexEntryOpen) yield;
      this.host.prompt = null;
    } else if (fresh) this.host.deps.log.stub(`battle:pokedex-entry:${mon.species}`, 'the species has no Pokédex record: no entry to show');
    yield* this.fromBlack();
    // "Give a nickname to the caught X?"; YES opens the naming screen (the game hosts it).
    const nick = yield* this.host.ask({ kind: 'nickname', cursor: 0 }, this.text.get('GiveANicknameToTheCaughtPokemonYesNo', [foe.view.name]));
    if (nick.kind === 'nickname' && nick.give) {
      yield* this.toBlack();
      this.naming = { mon, name: undefined };
      this.host.prompt = { kind: 'naming' };
      while (this.naming.name === undefined) yield;
      if (this.naming.name !== null) mon.nickname = this.naming.name;
      this.naming = null;
      this.host.prompt = null;
    }
    if (this.host.party.length < PARTY_SIZE) {
      this.host.party.push(mon);
      this.caught = { mon, box: null };
    } else {
      const { current, free, metBebe } = this.host.deps.pc;
      if (!free) throw new Error('battle: a ball was thrown with the party and the PC full');
      const pc = metBebe ? 'Bebes' : 'Someones';
      // After the naming screen, which on the DS says this itself.
      if (this.scene.black) {
        this.host.clearScene();
        yield* this.fromBlack();
      }
      if (free.box === current.box) yield* this.say(this.text.get(`PokemonWasTransferredToBoxIn${pc}PC`, [foe.view.name, free.name]));
      else yield* this.say(this.text.get(`BoxIn${pc}PCIsFullPokemonWasTransferredToOtherBoxInstead`, [foe.view.name, current.name, free.name]));
      this.caught = { mon, box: free.box };
    }
    this.host.outcome = 'caught';
  }
}
