/**
 * Which game a stored name belongs to: the save slots and the settings that belong to one game (the mods that are on,
 * the new game's names, whether its intro was seen) are kept per base pack. The imported game (and the dev packs) keep
 * the names they always had (`main`, `lantern-nds:mods`, …: players' stored data uses them); any other base pack's
 * names carry its id (`main:demo`, `lantern-nds:mods:demo`), so the demo never reads or writes the imported game's.
 * The device's own settings (options, controls, theme, the setup's answers) are shared by every game.
 */
export type GameScope = string | null;

/** `name` for this game: as it is for the imported game (null), else with the base pack's id after a colon. */
export const scoped = (name: string, scope: GameScope): string => (scope === null ? name : `${name}:${scope}`);

/** An imported base game: Platinum (unscoped, its stored names unchanged) or HeartGold (scoped `heartgold`). */
export type ImportedGame = 'platinum' | 'heartgold';
/** The scope of an imported game's saves and game settings. */
export const importedScope = (game: ImportedGame): GameScope => (game === 'platinum' ? null : game);

/** The device's choice of game when more than one is imported (a new key; `?game=` overrides it for dev and tests). */
const GAME_KEY = 'lantern-nds:game';
const GAMES: readonly ImportedGame[] = ['platinum', 'heartgold'];
const isGame = (v: string | null): v is ImportedGame => v !== null && (GAMES as readonly string[]).includes(v);

/** The game this device last chose, or null (none chosen, or the storage refused). */
export function storedGame(): ImportedGame | null {
  try {
    const v = localStorage.getItem(GAME_KEY);
    return isGame(v) ? v : null;
  } catch {
    return null;
  }
}

/** Keeps the choice for the next visit; a refused storage only means the choice is asked again. */
export function storeGame(game: ImportedGame): void {
  try {
    localStorage.setItem(GAME_KEY, game);
  } catch {
    // Blocked storage: the next visit asks again.
  }
}

/** `?game=`: an imported game, or a loud error for anything else. */
export function gameParam(value: string | null): ImportedGame | null {
  if (value === null) return null;
  if (!isGame(value)) throw new Error(`?game=${value}: expected ${GAMES.join(' or ')}`);
  return value;
}
