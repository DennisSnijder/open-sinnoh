/**
 * No player loses a save to an update (`pnpm test:old-saves`, OPENSINNOH_NDS_ROM; docs/testing.md): the saves every public
 * beta's own code wrote (tests/old-saves.ts) load in this version with all they held, save again to the same thing, and
 * the game goes on from them: a walk, the menu, a wild battle and the nurse, and the story's next chapter.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { itemCount, newGameRecord, type GameState, type SaveEnvelope } from '@opensinnoh/contracts';
import { readPackFolder, type Button, type Id, type PackData } from '@opensinnoh/core';
import { canonicalState, CountingStubLog, createGame, gameDriver, newGameState, runReplay, type Game } from '@opensinnoh/game';
import { createBattle } from '@opensinnoh/battle';
import { CartExportError } from '@opensinnoh/cart-save';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { cartRoundTrip } from '../cart-round-trip.ts';
import { johtoPack, johtoSlice } from '../johto-rom.ts';
import { oldSaves, releases, type OldSave, type OldSaves } from '../old-saves.ts';
import { ROM, romSlice } from '../rom.ts';
import { anchoredDriver, anchoredText, chunkParent, M5A, M5B, M5C, M6 } from './checkpoints-anchors.ts';

const MINUTES = 60_000;
/** How many releases are played at once. */
const AT_ONCE = 4;
const RELEASES = ROM ? releases() : [];

const modPack = (): PackData => {
  const dir = join(import.meta.dirname, '../../packs/fogbound-valley');
  return readPackFolder((p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), 'utf8') : undefined), 'packs/fogbound-valley');
};
const PACKS: Record<OldSave['set'], () => PackData[]> = {
  platinum: () => [romSlice().pack],
  mod: () => [romSlice().pack, johtoSlice(), modPack()],
  johto: () => [romSlice().pack, johtoSlice(), johtoPack()],
};
const games = new Map<OldSave['set'], Game>();
/** One game for each set of packs: a load replaces all of its state. */
function gameOf(set: OldSave['set']): Game {
  let game = games.get(set);
  if (!game) games.set(set, (game = createGame({ packs: PACKS[set](), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' })));
  return game;
}

const plain = (state: GameState): GameState => JSON.parse(JSON.stringify(canonicalState(state))) as GameState;
const stateOf = (save: string): GameState => (JSON.parse(save) as SaveEnvelope).state;

/** Loads a save file at the minute it was written, with no time gone by. */
function load(game: Game, save: string, edit: (s: GameState) => void = () => {}, entry?: 'arrival'): void {
  const env = JSON.parse(save) as SaveEnvelope;
  const { date, hour, minute } = env.state.gameTime.now;
  edit(env.state);
  game.reset(1);
  game.setClock(date, `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  game.load(env, entry);
  game.wildBattles = 'auto';
  game.evolutions = 'auto';
}

/** Every value of `was` that `now` has differently or not at all, by path. What a save gained is no loss. */
function lost(was: unknown, now: unknown, at = ''): string[] {
  if (was === null || typeof was !== 'object') return Object.is(was, now) ? [] : [`${at}: ${JSON.stringify(was)} → ${JSON.stringify(now)}`];
  if (now === null || typeof now !== 'object') return [`${at}: gone`];
  if (Array.isArray(was) && was.length !== (now as unknown[]).length) return [`${at}: ${was.length} → ${(now as unknown[]).length}`];
  return Object.entries(was).flatMap(([k, v]) => lost(v, (now as Record<string, unknown>)[k], at ? `${at}.${k}` : k));
}

const CHALLENGE = 'platinum:FLAG_COMMUNICATION_CLUB_ACCESSIBLE' as Id;
/** What a load changes on purpose. */
function meant(path: string, was: GameState, game: Game): boolean {
  // The version of the save, and of the mods and add-ons in it.
  if (/^(schemaVersion|packs)\b/.test(path)) return true;
  // A party follower that was not out yet comes back under the player.
  if (/^partyFollower: null →/.test(path)) return true;
  // The map's own script for every field load, a continue's too, puts its people in place (Johto's Rocket Headquarters) and
  // sets the map's own variables, 0x4000 to 0x401f (the Bell Tower's roof, once the dance is over).
  if (/^(objects\.\d+\.(x|z|facing)|vars\.\w+:var\/(1638[4-9]|1639\d|1640\d|1641[0-5])): /.test(path) && game.registries.zones.get(was.player.zone)?.mapScripts.onResume) return true;
  // A Battle Frontier challenge's own save, or the Hall of Fame's, goes on at the lobby or at home, as on the DS (continueAtStart).
  return was.flags[CHALLENGE] === true && /^(flags\.platinum:FLAG_COMMUNICATION_CLUB_ACCESSIBLE|player|previousZone|weather|objects|follower|partyFollower|playerState|mapFeatures)\b/.test(path);
}

/** Lets what plays (a scene, its battles and questions) come to an end: the player can walk again, or the credits have ended the game. */
function settle(game: Game): void {
  const driver = gameDriver(game);
  for (let i = 0; i < 400; i++) {
    if (game.hasReset() || driver.until({ kind: 'idle' }, 90) !== null) return;
    if (game.inBattle()) driver.battleAuto(60_000);
    else if (game.app()) tap(game, 'b');
    else {
      driver.advanceText(3000, false);
      const v = game.scripts.view();
      if (v.yesNo || v.menu || v.panel.kind === 'choice') tap(game, 'a');
    }
  }
  const { zone, x, z } = game.state.player;
  throw new Error(`never idle: ${zone} ${x},${z}, app ${game.app()?.app}, ${JSON.stringify(game.scripts.view().message)}`);
}
function tap(game: Game, button: Button): void {
  game.press(button);
  game.tick();
  game.release(button);
  game.tick();
}

/** From where the save stands: a step in some direction (`walks`: there was one before), the menu and the Journal opened and closed. */
function walkAndMenu(game: Game, walks: boolean): void {
  settle(game);
  if (game.hasReset()) return;
  const at = () => JSON.stringify([game.state.player.zone, game.state.player.x, game.state.player.z]);
  const stood = at();
  for (const way of ['down', 'up', 'left', 'right'] as const) {
    if (at() !== stood) break;
    game.press(way);
    for (let i = 0; i < 40 && at() === stood; i++) game.tick();
    game.release(way);
    settle(game);
  }
  if (walks && at() === stood) throw new Error(`no way to walk from ${stood}`);
  if (game.hasReset()) return;
  tap(game, 'x');
  for (let i = 0; i < 60 && !game.app(); i++) game.tick();
  // The Underground has a menu of its own.
  if (!/^(start|ug)-menu$/.test(game.app()?.app ?? '')) throw new Error(`X opens ${game.app()?.app ?? 'nothing'} at ${at()}`);
  settle(game);
  // A key item's own screen, by Y: the Journal has the story behind it (journalOfOldSave).
  const journal = 'platinum:ITEM_JOURNAL' as Id;
  if (itemCount(game.state, journal) === 0) return;
  game.state.registeredItem = journal;
  tap(game, 'y');
  for (let i = 0; i < 60 && !game.app(); i++) game.tick();
  if (game.app()?.app !== 'journal') throw new Error(`the Journal opens ${game.app()?.app ?? 'nothing'} at ${at()}`);
  settle(game);
}

/** The save's own player and party, taken to a place: a wild battle in the grass of Route 201, or the nurse of Jubilife. */
const goTo = (zone: string, x: number, z: number, facing: 'up' | 'right') => (s: GameState) => {
  s.player = { zone: `platinum:MAP_HEADER_${zone}` as Id, x, z, y: 0, facing };
  s.objects = [];
  s.follower = null;
  s.partyFollower = null;
  s.playerState = 'walk';
  s.mapFeatures = null;
  s.hasPartner = false;
  s.repel = 0;
  delete s.flags[CHALLENGE];
  delete s.flags['platinum:FLAG_SAFARI_GAME_ACTIVE' as Id];
};
function wildBattle(game: Game): void {
  settle(game);
  game.wildBattles = 'battle';
  const met = game.battles.length;
  for (let i = 0; i < 400 && !game.inBattle(); i++) {
    const way = i % 2 ? 'left' : 'right';
    game.press(way);
    for (let t = 0; t < 40 && !game.inBattle(); t++) game.tick();
    game.release(way);
  }
  if (!game.inBattle()) throw new Error('no wild Pokémon came');
  if (gameDriver(game).battleAuto(60_000) === null) throw new Error('the wild battle did not end');
  settle(game);
  if (game.battles.length === met) throw new Error('the battle is not in the log');
}
function nurse(game: Game): void {
  settle(game);
  const driver = gameDriver(game);
  tap(game, 'a');
  driver.advanceText(3000, false);
  if (!game.scripts.view().yesNo) throw new Error('the nurse does not ask');
  tap(game, 'a');
  settle(game);
  for (const mon of game.state.party) if (!mon.isEgg && mon.hp !== mon.stats.hp) throw new Error(`${mon.species} is not healed`);
}

describe.skipIf(!ROM)("the releases' own saves (OPENSINNOH_NDS_ROM)", () => {
  const made = new Map<string, OldSaves>();
  beforeAll(async () => {
    const todo = RELEASES.map((r) => r.tag);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let tag = todo.shift(); tag; tag = todo.shift()) made.set(tag, await oldSaves(tag));
    }));
  }, 240 * MINUTES);

  /** Runs `check` on each save and lists what went wrong, alike faults once with their count. */
  function each(saves: OldSave[], check: (game: Game, s: OldSave) => void | string[]): void {
    const wrong = new Map<string, { first: string; count: number }>();
    for (const s of saves) {
      let found: string[];
      try {
        found = check(gameOf(s.set), s) ?? [];
      } catch (e) {
        found = [(e as Error).message];
      }
      for (const f of found) {
        const kind = f.replace(/\d+/g, '#');
        wrong.set(kind, { first: wrong.get(kind)?.first ?? `${s.set} ${s.replay} tick ${s.tick}: ${f}`, count: (wrong.get(kind)?.count ?? 0) + 1 });
      }
    }
    expect([...wrong.values()].map((w) => `${w.count}× ${w.first}`)).toEqual([]);
  }

  describe.each(RELEASES)('$tag (and $same)', ({ tag }) => {
    it('load with all they held, and save again to the same', () => {
      const { saves, stopped } = made.get(tag)!;
      console.log(`${tag}: ${saves.length} saves, v${stateOf(saves[0]!.save).schemaVersion}; ${stopped.length} replays stopped${stopped.map((s) => `\n  ${s.slice(0, 160)}`).join('')}`);
      expect(saves.filter((s) => s.end && /^cp\d/.test(s.replay)).length).toBeGreaterThan(25);
      each(saves, (game, s) => {
        load(game, s.save);
        const was = stateOf(s.save);
        const now = plain(game.snapshot().state);
        const found = lost(was, now).filter((f) => !meant(f, was, game));
        settle(game);
        if (game.hasReset()) return found;
        const again = JSON.stringify(game.save());
        load(game, again);
        return [...found, ...lost(plain(stateOf(again)), plain(game.snapshot().state)).map((f) => `saved again: ${f}`)];
      });
    }, 20 * MINUTES);

    it('go to a cartridge file and back, and into the save again, with all a cartridge holds', () => {
      // Every save of the newest release; where the replays end, of the others.
      each(made.get(tag)!.saves.filter((s) => s.end || tag === RELEASES.at(-1)!.tag), (game, s) => {
        load(game, s.save);
        const { registries, state } = game;
        try {
          const { lost, drift, update } = cartRoundTrip(state, registries, newGameState(newGameRecord(registries), registries, state.packs, 7));
          return [...lost.map((f) => `lost: ${f}`), ...drift.map((f) => `drift: ${f}`), ...update.map((f) => `update: ${f}`)];
        } catch (e) {
          // The replays of the Frontier end inside it, some without a save of its own.
          if (e instanceof CartExportError && e.code === 'challenge') return [];
          throw e;
        }
      });
    }, 20 * MINUTES);

    it('the player walks on, opens the menu, fights and is healed', () => {
      each(made.get(tag)!.saves.filter((s) => s.end), (game, s) => {
        load(game, s.save);
        walkAndMenu(game, s.walks!);
        const { party } = stateOf(s.save);
        if (!party.some((m) => !m.isEgg && m.hp > 0)) return;
        load(game, s.save, goTo('ROUTE_201', 115, 853, 'right'), 'arrival');
        wildBattle(game);
        load(game, s.save, goTo('JUBILIFE_CITY_POKECENTER_1F', 8, 6, 'up'), 'arrival');
        nurse(game);
      });
    }, 20 * MINUTES);

    it("the story's next chapter plays from each checkpoint", async () => {
      const ends = new Map(made.get(tag)!.saves.filter((s) => s.end && s.set === 'platinum').map((s) => [s.replay, s.save]));
      const wrong: string[] = [];
      for (const file of [M5A, M5B, M5C, M6].flatMap((c) => c.replays)) {
        const parent = chunkParent(file);
        const start = parent && ends.get(parent);
        if (!start) continue;
        const game = gameOf('platinum');
        // The old game's own money: what it was paid before is not what the chapter adds up.
        // And time enough for a language that says more than English.
        const text = anchoredText(file, parent).replace(/^\+\d+ assert state money \d+$/gm, '').replace(/^advance text$/gm, 'advance text 6000');
        const result = await runReplay(anchoredDriver(gameDriver(game), start), text, { registries: game.registries, seed: 1, name: file, repeat: false });
        if (!result.ok) wrong.push(`${file} from ${tag}'s ${parent}: ${result.error}`);
      }
      expect(wrong).toEqual([]);
    }, 20 * MINUTES);
  });
});
