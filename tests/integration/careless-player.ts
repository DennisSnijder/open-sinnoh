/**
 * A careless player for the soak: it walks to doors, people, signs and triggers, mashes buttons (often two in one tick),
 * opens menus in the middle of things and taps in them, and keeps going on from what was saved. It plays by the seed alone,
 * so a seed that fails fails again. It throws on an exception of the game, on a softlock (nothing changes for STUCK ticks,
 * whatever it presses) and on a save that loads as another state.
 */
import { BUTTONS, Prng, type Button } from '@opensinnoh/core';
import { loadedMatrix, type Facing, type GameState, type SaveEnvelope } from '@opensinnoh/contracts';
import { canonicalSave, canonicalState, type Game } from '@opensinnoh/game';
import { blocksMovement, onWater } from '../../packages/world/src/behaviours.ts';
import { DELTA, OPPOSITE } from '../../packages/world/src/movement.ts';
import { cardChoices } from '../card-choices.ts';
import { gridOffset, MapGrid } from '../../packages/world/src/tiles.ts';

const STUCK = 4000;
const WAYS: readonly Facing[] = ['up', 'down', 'left', 'right'];
/** Names the screens give what can be tapped (AppView): `#` is a small number, `@` a point of the DS's touch screen. */
const TAPS = [
  ...['menu:#', 'row:#', 'slot:#', 'entry:#', 'pocket:#', 'move:#', 'box:#', 'yes', 'no', 'next', 'prev', 'back', 'ok', 'confirm', 'cancel', 'close', 'done', 'switch', 'party-toggle'],
  ...['judge:#', 'item:#', 'filter:#', 'capsule:#', 'word:#', 'ball:#', 'party:#', 'mon:#', 'group:#', 'form:#', 'field:#', 'answer:#', 'jump:#', 'ribbon:#', 'town:#', 'page:#', 'time:#', 'wheel:#', 'select:#:#', 'key:#:#', 'value:#:#', 'type1:#', 'order:#'],
  ...['hit:@', 'hit:@', 'hit:@', 'rub:@', 'pen:@', 'tile:@', 'pickaxe', 'hammer', 'dress-up', 'case', 'skip', 'stop', 'search', 'values', 'open', 'quit', 'flip', 'card', 'sign', 'erase', 'clear', 'del', 'up', 'down', 'header', 'rename', 'blow:on', 'blow:off', 'rub-end', 'pen-up', 'wheel-end', 'spoon-up'],
];

/** What it is up to for a while: mostly A, mostly B, or anything. */
const MOODS: Record<string, readonly Button[]> = {
  on: ['a', 'a', 'a', 'a', 'a', 'up', 'down', 'left', 'right', 'b'],
  out: ['b', 'b', 'b', 'b', 'b', 'a', 'up', 'down', 'left', 'right'],
  about: ['a', 'a', 'a', 'b', ...WAYS, ...WAYS, 'x', 'y', 'l', 'r', 'start', 'select'],
};

export class CarelessPlayer {
  private readonly rng: Prng;
  private t = 0;
  /** The buttons down, each until its tick. */
  private readonly down = new Map<Button, number>();
  /** When the player last could take a step. */
  private idleAt = 0;
  private touchUntil: number | null = null;
  private mood = MOODS.on!;
  private aims = true;
  /** The way to walk, and since when and where the step under way began. */
  private way: Facing[] = [];
  private step: { from: string; since: number } | null = null;
  private seen = { what: '', since: 0 };
  private readonly last: string[] = [];
  readonly met = { zones: new Set<string>(), apps: new Set<string>(), battles: 0, saves: 0 };

  constructor(private readonly game: Game, private readonly seed: number) {
    this.rng = new Prng(seed);
  }

  /** Plays on for `ticks`; the credits end the game, which then goes on from the save of the clear. */
  play(ticks: number): void {
    try {
      const battles = this.game.battles.length;
      for (; this.t < ticks; this.t++) {
        if (this.game.hasReset()) this.goOnFrom(this.game.resetSave()!);
        this.input();
        this.game.tick();
        this.draw();
        if (this.t % 32 === 0) this.look();
      }
      this.met.battles = this.game.battles.length - battles;
    } catch (cause) {
      const { zone, x, z } = this.game.state.player;
      throw new Error(`seed ${this.seed}, tick ${this.t}, ${zone} ${x},${z}: ${(cause as Error).message}\nlast: ${this.last.join(' ')}`, { cause });
    }
  }

  private one<T>(of: readonly T[]): T {
    return of[this.rng.below(of.length)]!;
  }
  private chance(oneIn: number): boolean {
    return this.rng.below(oneIn) === 0;
  }
  private note(what: string): void {
    this.last.push(`${this.t}:${what}`);
    if (this.last.length > 30) this.last.shift();
  }

  private press(button: Button, ticks = 1): void {
    if (!this.down.has(button)) this.game.press(button);
    this.down.set(button, this.t + ticks);
    this.note(button);
  }
  /** A click on the battle's card. */
  private card(): void {
    const choices = cardChoices(this.game.battle!.view());
    if (!choices.length) return;
    const choice = this.one(choices);
    this.note(JSON.stringify(choice));
    this.game.battleChoose(choice);
  }
  private letGo(all = true): void {
    for (const [button, until] of this.down) {
      if (!all && until > this.t) continue;
      this.game.release(button);
      this.down.delete(button);
    }
  }

  private input(): void {
    const { game } = this;
    this.letGo(false);
    if (this.touchUntil !== null && this.t >= this.touchUntil) {
      game.untouch();
      this.touchUntil = null;
    }
    game.takeQuitRequest();
    if (this.chance(400)) {
      this.mood = MOODS[this.one(Object.keys(MOODS))]!;
      this.aims = !this.chance(4);
      this.way = [];
    }
    if (this.chance(500)) this.goOnFromSave();
    const asked = game.app() !== null || game.inBattle() || game.scripts.running() || game.blackOutScreen() !== null;
    if (asked) this.way = [];
    this.idleAt = game.world.idle() ? this.t : this.idleAt;
    // Stuck in the mud, or on a slope: any key.
    if (!asked && this.aims && this.t - this.idleAt < 60 && !this.chance(100)) this.walk();
    else if (this.t % 3 === 0) this.mash(asked ? 1 : 1 + this.rng.below(12));
  }

  private mash(ticks: number): void {
    this.press(this.one(this.mood), ticks);
    // Two fingers in one tick.
    if (this.chance(3)) this.press(this.one(BUTTONS), ticks);
    if (this.game.app()) {
      if (!this.chance(5)) return;
      const id = this.one(TAPS).replace(/#/g, () => String(this.rng.below(6))).replace('@', () => `${this.rng.below(256)},${this.rng.below(192)}`);
      this.game.tap(id);
      this.note(id);
    } else if (this.game.battle && this.chance(8)) this.card();
    else if (this.chance(8)) {
      const [x, y] = [this.rng.below(256), this.rng.below(192)];
      this.game.touch(x, y);
      this.touchUntil = this.t + ticks;
      this.note(`touch:${x},${y}`);
    }
  }

  /** One held step after the other along the way; at its end, A. */
  private walk(): void {
    const { player } = this.game.state;
    const at = `${player.zone} ${player.x},${player.z}`;
    if (this.step) {
      if (at !== this.step.from) this.way.shift();
      else if (this.t - this.step.since < 24) return;
      else this.way = [];
      this.step = null;
    }
    if (!this.game.world.idle()) return;
    if (!this.way.length) {
      this.letGo();
      this.press('a');
      this.way = this.wayTo();
      return;
    }
    const next = this.way[0]!;
    for (const w of WAYS) if (w !== next && this.down.has(w)) this.down.set(w, this.t);
    this.press(next, 24);
    this.step = { from: at, since: this.t };
  }

  /** The way to one of the zone's doors, people, signs or triggers, the last step against it. */
  private wayTo(): Facing[] {
    const { registries, state, clock } = { registries: this.game.registries, state: this.game.state, clock: this.game.clock() };
    const zone = registries.zones.get(state.player.zone)!;
    const { warps, coords, bgs } = zone.events;
    const goal = this.one([warps, warps, state.objects, state.objects, coords, bgs].filter((l) => l.length).map((l) => this.one<{ x: number; z: number }>(l)).concat(state.player));
    const matrix = loadedMatrix(registries.matrices, registries.matrices.get(zone.matrix)!, (v) => state.vars[v] ?? registries.vars.get(v)!.initial, clock.hour * 3600 + clock.minute * 60);
    const grid = new MapGrid(registries, matrix, gridOffset(registries, zone.id));
    const key = (x: number, z: number) => `${x},${z}`;
    const taken = new Set(state.objects.map((o) => key(o.x, o.z)));
    const from = new Map<string, { back: string; way: Facing }>();
    const start = key(state.player.x, state.player.z);
    const queue = [{ x: state.player.x, z: state.player.z }];
    for (let i = 0; i < queue.length && i < 3000; i++) {
      const { x, z } = queue[i]!;
      for (const way of WAYS) {
        const [nx, nz] = [x + DELTA[way][0], z + DELTA[way][1]];
        const k = key(nx, nz);
        if (from.has(k) || k === start) continue;
        const reached = nx === goal.x && nz === goal.z;
        const b = grid.behaviour(nx, nz);
        if (!reached && (grid.blocked(nx, nz) || taken.has(k) || blocksMovement(grid.behaviour(x, z), way) || blocksMovement(b, OPPOSITE[way]) || (state.playerState !== 'surf' && onWater(b, false)))) continue;
        from.set(k, { back: key(x, z), way });
        if (reached) {
          const steps: Facing[] = [];
          for (let at = k; at !== start; at = from.get(at)!.back) steps.unshift(from.get(at)!.way);
          // Mats and stairs are pushed on.
          return (warps as unknown[]).includes(goal) ? [...steps, this.one(WAYS)] : steps;
        }
        queue.push({ x: nx, z: nz });
      }
    }
    // No way there: anywhere.
    const way = this.one(WAYS);
    return Array.from({ length: 1 + this.rng.below(6) }, () => way);
  }

  /** Goes on from the moment the app would keep (Game.moment): a save, or a place between two steps. */
  private goOnFromSave(): void {
    const saved = this.game.moment();
    if (!saved) return;
    const json = JSON.stringify(canonicalSave(saved));
    this.goOnFrom(JSON.parse(json));
    this.met.saves++;
    // A challenge's own save comes back at its lobby (decomp FieldTask_LoadSavedGameMap), which is another state.
    if (saved.state.flags['platinum:FLAG_COMMUNICATION_CLUB_ACCESSIBLE']) return;
    const before = kept((JSON.parse(json) as SaveEnvelope).state);
    const after = kept(JSON.parse(JSON.stringify(canonicalState(this.game.snapshot().state))) as GameState);
    // The Pokémon that walks along comes and goes a tick after the party says so; a load has that done.
    if (!before.partyFollower || !after.partyFollower) before.partyFollower = after.partyFollower = null;
    // Off a wall or the ceiling of the Distortion World the player's height stays as the jump left it until the next load (as on the DS).
    if (this.game.registries.distortionRooms.has(after.player.zone) && after.mapFeatures && 'support' in after.mapFeatures && after.mapFeatures.support === null) before.player.y = after.player.y;
    // A map with a resume script runs it on a load (decomp INIT_SCRIPT_ON_RESUME): it may show or hide someone.
    const resumed = this.game.registries.zones.get(after.player.zone)!.mapScripts.onResume !== undefined;
    // The first load of a day starts a new page of the journal.
    const newDay = JSON.stringify(before.journal[0]?.date) !== JSON.stringify(this.game.clock().date);
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof GameState>) {
      if (resumed && (part === 'flags' || part === 'vars' || part === 'objects')) continue;
      if (newDay && part === 'journal') continue;
      const [a, b] = [JSON.stringify(before[part]), JSON.stringify(after[part])];
      if (a !== b) throw new Error(`the save loads as another state: ${part}\n${a}\n${b}`);
    }
    if (this.chance(2)) this.game.onContinue();
  }

  private goOnFrom(save: SaveEnvelope): void {
    this.note('load');
    this.letGo();
    this.way = [];
    this.step = null;
    this.game.load(save);
  }

  /** What the app draws of it at every tick. */
  private draw(): void {
    const { game } = this;
    if (game.app()) return;
    if (game.battle) game.battle.view();
    else {
      game.scripts.view();
      game.world.view();
      game.poketch();
      game.mapPopup();
      game.blackOutScreen();
    }
  }

  private look(): void {
    const { game } = this;
    const app = game.app();
    this.met.zones.add(game.state.player.zone);
    if (app) this.met.apps.add(app.app);
    const what = JSON.stringify([game.state.player, game.scripts.view(), app, game.battle?.view()]);
    if (what !== this.seen.what) this.seen = { what, since: this.t };
    else if (this.t - this.seen.since > STUCK) throw new Error(`softlock: nothing has changed for ${STUCK} ticks: ${what.slice(0, 600)}`);
  }
}

/** The state without a map's own scratch variables, which its scripts write again on a load. */
function kept(state: GameState): GameState {
  for (const v of Object.keys(state.vars)) if (v.includes(':VAR_MAP_LOCAL_')) delete state.vars[v as keyof typeof state.vars];
  return state;
}
