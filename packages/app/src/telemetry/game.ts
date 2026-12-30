/**
 * What a report says about the running game: the zone id, the mode (title, field, script, menu, battle,
 * battle-hold), whether cheats were ever on in its save, the loop's speed and whether it falls behind; breadcrumbs when the zone or mode changes.
 * Ids only, never game text. The names the player's save holds are the reports' secrets.
 */
import type { Game } from '@opensinnoh/game';
import type { LoopStats } from '../loop.ts';
import { setSavedMods } from '../mods-on.ts';
import { addContextSource, breadcrumb, setSecretsSource } from './index.ts';

export interface GameWatchDeps {
  game(): Game;
  loop: LoopStats;
  /** The title screen runs (the game does not tick). */
  title(): boolean;
  /** The loop holds the game on the battle cut-in's black screen until its art is in. */
  holding(): boolean;
}

export function gameMode(game: Game, title: boolean, holding: boolean): string {
  if (title) return 'title';
  if (game.inBattle()) return holding ? 'battle-hold' : 'battle';
  if (game.app()) return `menu:${game.app()!.app}`;
  return game.scripts.running() ? 'script' : 'field';
}

/** The fields of a state that hold a name someone gave: a Pokémon's, its trainer's, a mail's writer's (`name`, as a box's). */
const NAMES = new Set(['nickname', 'otName', 'trainerName', 'tabletName', 'name']);

/**
 * Every name in a game's state, wherever it is kept (the party, boxes, Day-Care, Hall of Fame, mail, photos, TV, what a
 * mod that is off left): reports must not contain them. `packs` names the game and its mods, which scrub.ts knows.
 */
export function gameSecrets(game: Game): string[] {
  const names = new Set<string>();
  const walk = (value: unknown, all = false): void => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, v] of Object.entries(value)) {
      if (typeof v !== 'string') walk(v, all || key === 'names');
      else if (v && (all || NAMES.has(key))) names.add(v);
    }
  };
  walk({ ...game.state, packs: null });
  return [...names];
}

/** Registers the game's context and secrets; `tick` (once a loop tick) leaves breadcrumbs on zone and mode changes. */
export function watchGame(deps: GameWatchDeps): { tick(): void } {
  const now = () => ({ zone: deps.game().state.player.zone, mode: gameMode(deps.game(), deps.title(), deps.holding()) });
  addContextSource(() => ({ ...now(), cheats: !!deps.game().state.cheats, speed: deps.loop.speed, effective: Math.round(deps.loop.effective * 100) / 100, behind: deps.loop.behind, ticks: deps.loop.ticks, dropped: deps.loop.dropped }));
  setSecretsSource(() => gameSecrets(deps.game()));
  setSavedMods(() => (deps.game().state.modsOff ?? []).map((m) => m.id));
  let last = { zone: '', mode: '' };
  return {
    tick() {
      const n = now();
      if (n.zone !== last.zone) breadcrumb('zone', n.zone);
      if (n.mode !== last.mode) breadcrumb('mode', n.mode);
      last = n;
    },
  };
}
