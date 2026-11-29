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
