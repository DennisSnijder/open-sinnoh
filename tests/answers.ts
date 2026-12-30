/**
 * Every answer of every menu, for the ROM tests of both regions: the player stands before each person, sign and thing a player
 * can get to, and each script runs until no menu it opens has an entry left to try, and no battle a way to end. Apps are
 * closed with B.
 */
import { dexOf, type BattleOutcome, type BattleResult, type BattleSetup, type BattleView, type BgEvent, type CreateBattle, type Facing, type SaveEnvelope, type Zone } from '@opensinnoh/contracts';
import { ENGLISH, PARTY_SIZE, type Button, type Id, type PackData } from '@opensinnoh/core';
import { CountingStubLog, createGame, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { bgFacingMatches, createWorld, isSurfable } from '@opensinnoh/world';
import { spawnPoint } from '../packages/cli/src/sweep.ts';
import type { Walk } from './region-walk.ts';

const SIDES = [[0, 1, 'up'], [-1, 0, 'right'], [1, 0, 'left'], [0, -1, 'down']] as const;
/** No script asks more often than this. */
const RUNS = 200;
const PER_RUN = 4;
const INTO = 12;

/** The save, once the field is idle. A scene the arrival starts (a zone's frame script) is pressed through, out of its menus. */
export function savedGame(game: Game) {
  let held: 'a' | 'b' = 'a';
  for (let i = 0; i < 10_000 && !game.canSave(); i++) {
    if (i % 8 === 0) game.press((held = game.app() || game.scripts.view().menu ? 'b' : 'a'));
    if (i % 8 === 1) game.release(held);
    game.tick();
  }
  return game.save();
}

/** Gets out of the app that is open, at tick `beat`: B (null: a tap did). Some then ask whether to stop, and some only go on: naming, the signature, the gallery's dress-up, the Hall's types and the Factory's Pokémon to rent. */
export function leave(game: Game, app: NonNullable<ReturnType<Game['app']>>, beat: number): Button | null {
  // "Give up?" wants YES, "Continue?" wants NO.
  if ('yesNo' in app && app.yesNo) return beat % 24 ? 'a' : 'b';
  if (app.app === 'naming') return beat % 16 ? 'a' : 'start';
  if (app.app === 'hall-board') return 'a';
  if (app.app === 'gallery-dress-up') return app.phase === 'dress' ? 'start' : 'a';
  if (app.app === 'trainer-card' && app.signing) {
    if (app.signing.message) return 'a';
    game.tap('done');
  } else if (app.app === 'factory' && (app.mode === 'rent' || app.stage === 'confirm')) game.tap(app.stage === 'pick' ? `ball:${app.balls.findIndex((b) => !b.picked)}` : app.stage === 'menu' ? 'entry:1' : 'entry:0');
  else return 'b';
  return null;
}

/** The button that takes a menu's cursor on to an entry (its columns fill downwards), or A on it. */
function towards({ cursor, columns = 1, rows = 1 }: { cursor: number; columns?: number; rows?: number }, entry: number): Button {
  if (cursor === entry) return 'a';
  if (columns > 1 && Math.floor(cursor / rows) !== Math.floor(entry / rows)) return cursor < entry ? 'right' : 'left';
  return cursor < entry ? 'down' : 'up';
}

/**
 * Plays what runs until the field rests: A on messages, B out of apps, and `answers` to the menus and YES/NOs that come: a
 * list of entries in turn, or what gives the entry for a menu (B for none) and for an app (1: A goes into it first). What was asked (how many entries each had),
 * what was said, and whether it ended.
 */
export function playAnswers(game: Game, answers: readonly number[] | ((menu: string, entries: number) => number | undefined), ticks = 6000): { asked: number[]; said: string[]; ended: boolean } {
  const asked: number[] = [];
  const said: string[] = [];
  let held: Button | null = 'a';
  const release = () => void (held && game.release(held));
  let open = '';
  let answer: number | undefined;
  let moves = 0;
  /** The beat the answer was given on. */
  let given = Infinity;
  let idle = 0;
  /** How many more times A is pressed in the app that is open. */
  let into: number | null = null;
  for (let t = 0, beat = 0; t < ticks; t++, beat++) {
    // A challenge that rests saves and goes to the title screen; CONTINUE goes on from there.
    if (game.hasReset()) game.load(game.resetSave()!);
    // A frame script starts a tick after the script before it.
    idle = game.canSave() ? idle + 1 : 0;
    if (idle > 0) {
      release();
      if (idle > 4) return { asked, said, ended: true };
      game.tick();
      continue;
    }
    const { menu, yesNo, message } = game.scripts.view();
    // A line that is still typed grows; the last of it is what was said.
    if (message && message.text !== said.at(-1)) said.splice(message.text.startsWith(said.at(-1) ?? '\0') ? -1 : said.length, 1, message.text);
    // By its record where it has one: the text over a menu may still be typed.
    const now = yesNo ? `yes/no\n${message?.id ?? message?.text}` : menu ? `${menu.entries.join('|')}\n${message?.id ?? ''}` : '';
    // The same menu still up a while after its answer asks again.
    if (now !== open || (now && beat >= given + 24)) {
      open = now;
      moves = 0;
      given = Infinity;
      // A menu hears nothing in its first ticks.
      beat = -4;
      release();
      if (now) {
        const entries = yesNo ? 2 : menu!.entries.length;
        answer = typeof answers === 'function' ? answers(now, entries) : answers[asked.length];
        asked.push(entries);
      }
    }
    const app = game.app();
    if (!app) into = null;
    else if (into === null) into = typeof answers === 'function' && answers(`app ${app.app}`, 2) ? INTO : 0;
    if (beat >= 0 && beat % 8 === 0) {
      // A header cannot be stood on: `moves` ends there.
      held = app && into! > 0 ? (into!--, 'a') : app ? leave(game, app, beat) : open && answer === undefined ? 'b' : open && moves++ < (menu?.entries.length ?? 2) ? towards(yesNo ?? menu!, answer!) : 'a';
      if (!app && (held === 'a' || held === 'b') && given === Infinity) given = beat;
      if (held) game.press(held);
    }
    if (beat % 8 === 1) release();
    game.tick();
  }
  return { asked, said, ended: false };
}

/** The menus one script opens, by what they ask: which entries were tried, and which menu came after each. */
export class Menus {
  private readonly menus = new Map<string, { after: (Set<string> | undefined)[] }>();
  private last: { key: string; entry: number } | null = null;
  /** How often this run answered each menu: one that comes back for ever is left. */
  private readonly given = new Map<string, number>();
  start() {
    this.last = null;
    this.given.clear();
  }
  /** The entry to take: one not tried, else one with an untried entry further on, else none. */
  answer(key: string, entries: number): number | undefined {
    if (!this.menus.has(key)) this.menus.set(key, { after: Array.from({ length: entries }, () => undefined) });
    if (this.last) this.menus.get(this.last.key)!.after[this.last.entry]!.add(key);
    const { after } = this.menus.get(key)!;
    const given = (this.given.get(key) ?? 0) + 1;
    this.given.set(key, given);
    // B alone does not leave them all: some ask whether to stop, or want a word. So each entry in turn, and B.
    if (given > PER_RUN) return [...after.keys(), undefined][given % (entries + 1)];
    const fresh = after.findIndex((a) => !a);
    const entry = fresh >= 0 ? fresh : after.findIndex((a) => [...a!].some((next) => this.open(next, new Set([key]))));
    if (entry < 0) {
      this.last = null;
      return undefined;
    }
    after[entry] ??= new Set();
    this.last = { key, entry };
    return entry;
  }
  private open(key: string, seen: Set<string>): boolean {
    if (seen.has(key)) return false;
    seen.add(key);
    return this.menus.get(key)!.after.some((a) => !a || [...a].some((next) => this.open(next, seen)));
  }
  left() {
    return [...this.menus.keys()].filter((key) => this.menus.get(key)!.after.some((a) => !a)).length;
  }
  /** The entries of the menus it opened. */
  entries() {
    return [...this.menus.keys()].filter((key) => !/^(battle|app) /.test(key)).flatMap((key) => key.split('\n')[0]!.split('|'));
  }
  tried() {
    return [...this.menus.values()].reduce((n, m) => n + m.after.filter(Boolean).length, 0);
  }
}

/** How a battle can end, by its kind. */
const ENDS: Partial<Record<BattleSetup['kind'], readonly BattleOutcome[]>> = { static: ['won', 'lost', 'fled', 'caught'], legendary: ['won', 'lost', 'fled', 'caught'], tutorial: ['won'] };

/** Battles that are over at once, for a game whose scripts are what is tested: `ends` says how. */
export function quickBattles() {
  const by = { ends: (_setup: BattleSetup, _of: readonly BattleOutcome[]): BattleOutcome => 'won' };
  const createBattle: CreateBattle = (setup, deps) => {
    const outcome = by.ends(setup, ENDS[setup.kind] ?? ['won', 'lost']);
    const { party } = deps;
    if (outcome === 'lost') for (const mon of party) mon.hp = 0;
    let caught: BattleResult['caught'] = null;
    if (outcome === 'caught') {
      const mon = { ...structuredClone(party[0]!), species: setup.wild[0]!.species, form: setup.wild[0]!.form ?? 0 };
      caught = { mon, box: party.length < PARTY_SIZE ? null : deps.pc.free!.box };
      if (party.length < PARTY_SIZE) party.push(mon);
    }
    const result: BattleResult = { outcome, turns: 1, ballsThrown: 0, defeated: 1, party, money: deps.money, bag: deps.bag, caught, seen: [], levelled: [] };
    let ticks = 0;
    return {
      step: () => void ticks++, choose: () => {}, view: () => ({ battlers: [] }) as unknown as BattleView, prompting: () => false, waitsForButton: () => false, onScreen: () => [],
      done: () => (ticks > 2 ? result : null), ending: () => null, app: () => null, appDone: () => {},
    };
  };
  return { by, createBattle };
}

/** A game for the sweep, and its battles. */
export function quickGame(packs: PackData[]) {
  const battles = quickBattles();
  const { createBattle } = battles;
  return { battles, game: createGame({ packs, createWorld, createScriptRunner, createBattle, createApp, createPoketch, textSpeed: 2, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' }) };
}

/** The save with `party` Pokémon (its own, more than once) and money for whatever is sold. */
export function withParty(save: SaveEnvelope, party: number): SaveEnvelope {
  const { party: team } = save.state;
  const state = { ...save.state, party: Array.from({ length: party }, (_, i) => structuredClone(team[i % team.length]!)), money: 900_000, coins: 5000 };
  return { ...save, state };
}

export interface Answers {
  talked: number;
  answers: number;
  /** What was said, by the script it was said in. */
  said: Map<string, Set<string>>;
  /** What threw, stuck, said something broken, or left the player where no way leads on. */
  wrong: string[];
}
export interface AnswerOptions {
  /** The tiles a player can get to (`walk.flood`): their zones are swept. */
  reached: Set<string>;
  zones?: (zone: Zone) => boolean;
  /** One zone in `of`, from the `n`th on: the gate's share of a sweep whose whole is the soak's. */
  part?: readonly [n: number, of: number];
  /** Scripts to leave out, by label. */
  skip?: readonly string[];
  /** The game's stand-in battles: each way to end one is an answer too. Without them, trainers are left out. */
  battles?: ReturnType<typeof quickBattles>;
}

/** Words the player must never read: a slot, a value or a control code that was not filled in. `null` too, but it is German for zero. */
const BROKEN = /[{}<>]|\b(?:undefined|NaN)\b|\[object|platinum:|hgss:|johto:/;

/** The lifts' cabins need the floor one came from: they are left out. */
export function answerSweep(game: Game, walk: Walk, { reached, zones = () => true, part: [nth, of] = [0, 1], skip = [], battles }: AnswerOptions): Answers {
  const save = savedGame(game);
  const out: Answers = { talked: 0, answers: 0, said: new Map(), wrong: [] };
  const open = walk.zonesOf(reached);
  const english = dexOf(game.registries).language === ENGLISH;
  /** Each tile's height. */
  const tiles = new Map([...reached].map((t) => t.split('|')).map(([space, x, z, y]) => [`${space}|${x}|${z}`, Number(y)]));
  /** Whether a walk from the player's tile gets to a tile with a warp, or into another zone. */
  const leaves = () => {
    const { zone, x, z, y } = game.state.player;
    // Its rooms are not laid out on tiles.
    if (game.registries.distortionRooms.has(zone)) return true;
    const from = walk.spaceOf(game.registries.zones.get(zone)!);
    const seen = new Set([`${from}|${x}|${z}|${Math.round(y)}`]);
    for (const tile of seen) {
      const [name, tx, tz] = tile.split('|') as [string, string, string];
      if (walk.space(name).warps.has(`${tx},${tz}`) || walk.space(name).zoneAt(+tx, +tz) !== zone) return true;
      for (const n of walk.next(tile, 'waterfalls')) seen.add(n);
    }
    return false;
  };
  /** What the script left on the screen, or how it holds the player. */
  const left = (before: string) => {
    const problems: string[] = [];
    const view = JSON.stringify(game.scripts.view());
    if (view !== before) problems.push(`leaves on the screen ${view}`);
    const fade = game.world.fadeState();
    if (fade) problems.push(`leaves the screen ${fade.color}`);
    const { facing } = game.state.player;
    const turn = facing === 'down' ? 'up' : 'down';
    game.press(turn);
    for (let i = 0; i < 3; i++) game.tick();
    game.release(turn);
    if (game.state.player.facing === facing && !game.scripts.running()) problems.push('the player cannot turn');
    return problems;
  };
  /** What A does at each zone's furniture, by its tiles: one of each. */
  const looks = new Map<string, Map<string, { label: Id; x: number; z: number; facing: Facing }>>();
  for (const at of tiles.keys()) {
    const [space, x, z] = [at.split('|')[0]!, +at.split('|')[1]!, +at.split('|')[2]!];
    const { grid, zoneAt } = walk.space(space);
    for (const [dx, dz, facing] of SIDES) {
      const use = grid.interaction(x - dx, z - dz);
      if (!use || (use.facing !== 'any' && use.facing !== facing)) continue;
      const zone = zoneAt(x, z)!;
      const found = looks.get(zone) ?? looks.set(zone, new Map()).get(zone)!;
      if (!found.has(use.label)) found.set(use.label, { label: use.label, x: x - dx, z: z - dz, facing });
    }
  }
  for (const [i, zone] of [...game.registries.zones.values()].entries()) {
    if (i % of !== nth || !open.has(zone.id) || zone.id.endsWith('_ELEVATOR') || !zones(zone)) continue;
    const space = walk.spaceOf(zone);
    const place = (x: number, z: number, y: number, facing: Facing) => {
      const wet = isSurfable(walk.space(space).grid.behaviour(x, z));
      return { player: { zone: zone.id, x, z, y, facing }, playerState: wet ? 'surf' as const : 'walk' as const, wet };
    };
    /**
     * Where a player can stand to talk, also over a counter: next to it and on land first, and not in the mud that holds one.
     * What the walk does not get to (over bike ramps, on floors that move) is talked to from any free tile.
     */
    const before = (x: number, z: number, required: BgEvent['facing']) => {
      const { grid, zoneAt } = walk.space(space);
      const sides = SIDES.flatMap(([dx, dz, facing]) => [1, ...(grid.behaviour(x + dx, z + dz) === 'TABLE' ? [2] : [])].map((d) => ({ d, x: x + dx * d, z: z + dz * d, facing })))
        .filter((s) => !grid.behaviour(s.x, s.z).startsWith('MUD_DEEP') && bgFacingMatches(required, s.facing));
      const got = sides.filter((s) => tiles.has(`${space}|${s.x}|${s.z}`));
      return (got.length ? got : sides.filter((s) => zoneAt(s.x, s.z) !== null && !grid.blocked(s.x, s.z)))
        .map((s) => ({ d: s.d, ...place(s.x, s.z, tiles.get(`${space}|${s.x}|${s.z}`) ?? grid.heightAt(s.x * 16 + 8, s.z * 16 + 8, 0), s.facing) }))
        .sort((a, b) => a.d - b.d || Number(a.wet) - Number(b.wet));
    };
    // In by the zone's own way first: its scene on arrival walks the player from there.
    const spawn = spawnPoint(zone, game.registries.matrices.get(zone.matrix)!, game.registries);
    const first = structuredClone(save);
    Object.assign(first.state, { player: { zone: zone.id, x: spawn.x, z: spawn.z, y: 0, facing: 'down' }, playerState: 'walk' });
    delete first.state.partyFollower;
    if (battles) battles.by.ends = () => 'won';
    let arrived: typeof save;
    try {
      game.load(first, 'arrival');
      arrived = savedGame(game);
    } catch (e) {
      out.wrong.push(`${zone.id} on arrival: ${(e as Error).message}`);
      continue;
    }
    const clean = JSON.stringify(game.scripts.view());
    /** Puts the player on a tile, and lets the map fade in. */
    const stand = (at: ReturnType<typeof before>[number]) => {
      // A scene on arrival may have sent the player out again.
      const how = arrived.state.player.zone === zone.id ? undefined : 'arrival';
      game.load({ ...arrived, state: { ...arrived.state, player: at.player, playerState: at.playerState } }, how);
      for (let i = 0; i < 60 && (i === 0 || !game.canSave()); i++) game.tick();
    };
    /** Whether a script hears A. */
    const talk = () => {
      game.press('a');
      for (let i = 0; i < 4 && !game.scripts.running(); i++) game.tick();
      game.release('a');
      return game.scripts.running();
    };
    /** Where the zone's own person stands now: the nearest to the event, if two have one id. */
    const person = ({ localId, x, z }: { localId: number; x: number; z: number }) =>
      game.state.objects.filter((o) => o.zone === zone.id && !o.cloneOf && o.localId === localId).sort((a, b) => Math.abs(a.x - x) + Math.abs(a.z - z) - Math.abs(b.x - x) - Math.abs(b.z - z))[0];
    const things: { label: Id; x: number; z: number; facing: BgEvent['facing']; localId?: number }[] = [
      ...zone.events.objects.filter((o) => o.label && (battles || !o.trainer)).map((o) => ({ label: o.label!, x: person(o)?.x ?? o.x, z: person(o)?.z ?? o.z, facing: 'any' as const, localId: o.localId })),
      ...zone.events.bgs,
      ...(looks.get(zone.id)?.values() ?? []),
    ].filter((s) => !skip.includes(s.label));
    for (const { label, x, z, facing, localId } of things) {
      const name = `${zone.id} ${label} (${x},${z})`;
      const menus = new Menus();
      const said = out.said.get(label) ?? out.said.set(label, new Set()).get(label)!;
      try {
        const spots = before(x, z, facing);
        let at = spots[0];
        if (!at) continue;
        if (battles) battles.by.ends = (setup, of) => of[menus.answer(`battle ${[...setup.trainers, ...setup.wild.map((w) => w.species)].join()}`, of.length) ?? 0]!;
        // A scene on arrival turned the player away, or the story keeps the person away.
        const away = () => game.state.player.zone !== zone.id || (localId !== undefined && !person({ localId, x, z }));
        // Someone may stand in the way on one side.
        const from = spots.find((spot) => (stand(spot), !away() && talk()));
        if (!from && away()) continue;
        at = from ?? at;
        const them = localId === undefined ? { x, z } : person({ localId, x, z });
        const stood = them?.x === x && them.z === z;
        out.talked++;
        let runs = 0;
        do {
          if (runs || !from) stand(at);
          if (from && runs) talk();
          // A walker is somewhere else by now.
          if (!from) {
            game.scripts.start({ label, source: localId === undefined ? 'bg' : 'object', zone: zone.id, ...(localId === undefined ? {} : { lastTalked: localId }) });
          }
          menus.start();
          const played = playAnswers(game, (menu, entries) => menus.answer(menu, entries), 40_000);
          if (!from && stood && !runs && played.said.length + played.asked.length) out.wrong.push(`${name}: hears no A`);
          for (const line of played.said) said.add(line);
          if (!played.ended) {
            out.wrong.push(`${name}: does not end (${game.scripts.view().message?.text ?? (JSON.stringify(game.app()) ?? 'no message').slice(0, 300)})`);
            break;
          }
          const { player } = game.state;
          if ((player.x !== at.player.x || player.z !== at.player.z || player.zone !== zone.id) && !leaves()) out.wrong.push(`${name}: no way on from ${player.zone} ${player.x},${player.z}`);
          for (const problem of left(clean)) out.wrong.push(`${name}: ${problem}`);
        } while (menus.left() && ++runs < RUNS);
        if (menus.left()) out.wrong.push(`${name}: ${menus.left()} menus with entries left`);
      } catch (e) {
        out.wrong.push(`${name}: ${(e as Error).message} (${game.scripts.view().message?.text ?? 'no message'})`);
      }
      for (const line of [...said, ...menus.entries()]) if (BROKEN.test(line) || (english && /\bnull\b/.test(line)) || !line.trim()) out.wrong.push(`${name}: says ${JSON.stringify(line)}`);
      out.answers += menus.tried();
    }
  }
  return out;
}
