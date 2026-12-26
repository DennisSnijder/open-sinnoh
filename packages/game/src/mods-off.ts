/**
 * What a mod that is off kept in the save (`GameState.modsOff`, 0.99.0): put away when the save goes on without the mod,
 * put back when it is on again within the same major. A save that never lost a mod has none of it. Part of the pack-set
 * rule (save.ts `savePackChange`), which says to the player what does not fit.
 */
import { MODS_OFF, registerPoketchApp, type GameState, type ModOff, type Registries } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';

const byId = <T>(entries: [string, T][]) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));

/** Takes `of`'s entries of namespace `ns` out of it. */
function take<T>(of: Record<string, T> | undefined, ns: string): Record<string, T> {
  const mine = Object.entries(of ?? {}).filter(([k]) => nsOf(k as Id) === ns);
  for (const [k] of mine) delete of![k];
  return byId(mine);
}

/** How many things the player has in it (what the pack-set rule counts when they go). */
const things = (m: ModOff) => [m.flags, m.vars, m.names ?? {}, m.apps ?? [], m.appState ?? {}].reduce((n, x) => n + Object.keys(x).length, 0);

/**
 * Puts the state of `mods` (off now, with the versions the save has) away. The oldest mods go for good when there are more
 * than `MODS_OFF` allows; `drop` is told whose things, and how many.
 */
export function putAway(state: GameState, mods: readonly { id: string; version: string }[], drop: (id: string, count: number) => void): void {
  const off = state.modsOff ?? [];
  for (const { id, version } of mods) {
    const p = state.poketch;
    const apps = p.apps.filter((a) => nsOf(a) === id);
    p.apps = p.apps.filter((a) => nsOf(a) !== id);
    if (p.current !== null && apps.includes(p.current)) p.current = p.apps[0] ?? null;
    take(p.appsOff, id);
    const names = take(state.names.extra, id);
    if (state.names.extra && !Object.keys(state.names.extra).length) delete state.names.extra;
    const appState = take(p.appState, id);
    const mine: ModOff = {
      id,
      version,
      date: state.gameTime.now.date,
      flags: take(state.flags, id),
      vars: take(state.vars, id),
      ...(Object.keys(names).length ? { names } : {}),
      ...(apps.length ? { apps } : {}),
      ...(Object.keys(appState).length ? { appState } : {}),
    };
    if (!things(mine)) continue;
    // Its state of another major, put away before this one was on.
    const old = off.findIndex((m) => m.id === id);
    if (old >= 0) drop(id, things(off.splice(old, 1)[0]!));
    off.push(mine);
  }
  while (off.length > MODS_OFF.mods || JSON.stringify(off).length > MODS_OFF.chars) {
    const oldest = off.shift()!;
    drop(oldest.id, things(oldest));
  }
  if (off.length) state.modsOff = off;
  else delete state.modsOff;
}

/**
 * Puts the state of `mod`, on again, back; false when the save has none of this major. What the version that is on now has
 * no record for goes (`drop`), as at an update. Flags of the day go with their day, what a map kept with the map.
 */
export function putBack(state: GameState, registries: Registries, mod: { id: string; version: string }, drop: (id: string, count: number) => void): boolean {
  const major = (v: string) => v.split('.')[0];
  const mine = state.modsOff?.find((m) => m.id === mod.id && major(m.version) === major(mod.version));
  if (!mine) return false;
  state.modsOff = state.modsOff!.filter((m) => m !== mine);
  if (!state.modsOff.length) delete state.modsOff;
  const today = mine.date === state.gameTime.now.date;
  for (const [id, v] of Object.entries(mine.flags) as [Id, boolean][]) {
    const flag = registries.flags.get(id);
    if (!flag) drop(mod.id, 1);
    else if (flag.scope === 'saved' && (today || !flag.daily)) state.flags[id] = v;
  }
  for (const [id, v] of Object.entries(mine.vars) as [Id, number][]) {
    const variable = registries.vars.get(id);
    if (!variable) drop(mod.id, 1);
    else if (variable.scope === 'saved') state.vars[id] = v;
  }
  if (mine.names) state.names.extra = { ...state.names.extra, ...mine.names };
  for (const app of mine.apps ?? []) {
    const kept = mine.appState?.[app];
    if (!registries.poketchApps.has(app)) drop(mod.id, kept === undefined ? 1 : 2);
    else {
      registerPoketchApp(state.poketch, app, registries.poketchApps);
      if (kept !== undefined) (state.poketch.appState ??= {})[app] = kept;
    }
  }
  return true;
}
