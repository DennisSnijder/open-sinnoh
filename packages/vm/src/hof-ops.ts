/**
 * The Hall of Fame commands (decomp src/scrcmd.c; docs/research/hall-of-fame-credits.md §2–3): `clear_game` asks
 * for the record screen and never resumes (the game's clear task saves, plays the credits and resets),
 * `open_pc_hall_of_fame_screen` the PC's viewer, `get_league_victories` the entries ever added,
 * `check_is_hall_of_fame_corrupted` (our history is part of the save: never corrupt), and the Hall of Fame
 * machine's balls.
 */
import { baseNs } from '@opensinnoh/contracts';
import type { Handler, Runner } from './runner.ts';

export function hofHandlers(r: Runner): Record<string, Handler> {
  /** The League of the running script's game: an add-on's by its namespace, none for the base game's. */
  const ownLeague = (): { league?: string } => (r.game.ns === baseNs(r.registries) ? {} : { league: r.game.ns });
  const hallOfFame = () => {
    const { league } = ownLeague();
    return league === undefined ? r.state.hallOfFame : (r.state.leagues?.[league] ?? { total: 0 });
  };
  return {
    // Decomp ScrCmd_ClearGame → ClearGame (a field task that ends in OS_ResetSystem).
    clear_game: (_t, c) =>
      r.openApp(c, { app: 'hall-of-fame', mode: 'record' }, () => {
        throw new Error('clear_game: the script never resumes (the game resets after the credits)');
      }),
    // Decomp ScrCmd_OpenPCHallOfFameScreen: the viewer over the saved history; the script waits.
    // HeartGold's ScrCmd_HOFCredits → CallTask_GameClear: 1 after Red, who is not here, plays no record screen.
    hof_credits: (t, c, a) => {
      if (!r.tables().league || r.val(t, a[0]) !== 0) throw new Error(`hof_credits: ${r.game.ns} has no League of its own (GameTables.league), or the battle was Red's`);
      return r.openApp(c, { app: 'hall-of-fame', mode: 'record', ...ownLeague() }, () => {
        throw new Error('hof_credits: the script never resumes (the game resets after the credits)');
      });
    },
    // An add-on game's PCs show its own League's.
    open_pc_hall_of_fame_screen: (_t, c) => r.openApp(c, { app: 'hall-of-fame', mode: 'pc', ...ownLeague() }, () => {}),
    // Decomp ScrCmd_GetLeagueVictories: the newest entry's number (the total ever added); returns TRUE (yields).
    get_league_victories: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), hallOfFame().total), 'yield'),
    check_is_hall_of_fame_corrupted: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), 0), 'continue'),
    // Decomp ScrCmd_PlayHallOfFameHealingAnimation → FieldSystem_PlayHealingAnimation_HallOfFame.
    play_hall_of_fame_healing_animation: (t, c, a) => {
      r.field.healAnimation(r.val(t, a[0]), 'hall-of-fame');
      return r.pause(c, () => r.field.healAnimationDone());
    },
  };
}
