/** Save boundary: strict envelope validation, pack-set match and id resolution. */
import { isBasePoketchApp, JOURNAL_EVENT, type GameState, type Labels, type Registries, type RegistryName, type SaveEnvelope } from '@opensinnoh/contracts';
import { copyPlain, nsOf, type Id } from '@opensinnoh/core';
import { collectRefs, validate, ValidationError } from './schema.ts';
import { NewerSaveError, NotASaveError, PackMismatchError, SaveError } from './save-errors.ts';
import { migrateState } from './save-migrations.ts';
import { GAME_STATE_SCHEMA, OLD_SAVE_SCHEMAS, SAVE_SCHEMA, SAVE_SCHEMA_VERSION } from './save-schema.ts';

/** What a save keeps and drops when it loads with other mods (`savePackChange`). */
export interface PackChange {
  /** `id@version` of the mods turned on since the save (their flags and vars start at their initial values). */
  added: string[];
  /** `id@version` of the mods turned off (nothing in the save refers to them). */
  removed: string[];
  /** `id@old→new` of the mods at another version within their major. */
  updated: string[];
  /** The removed mods' flags and vars the save had set, dropped. */
  dropped: number;
}

/** A loaded pack as the pack-set rule sees it (core `LoadedPacks.order`): a mod has a `base`, an add-on is `addon`. */
type SavedPack = { id: string; version: string; cosmetic?: true; base?: string; addon?: true };

const major = (version: string) => version.slice(0, version.indexOf('.'));
/** How many places a refusal names. */
const USES_SHOWN = 3;

/**
 * The pack-set rule (docs/decisions.md, Saves): the base pack(s) as saved, exactly; a mod or an add-on may be added (its
 * flags and vars start at their initial values), updated within its major version, or removed. A removed or updated mod's namespace is
 * adapted to what the packs have now: its flags and vars they lack are dropped, saved objects whose event is gone (a
 * patched-in NPC) with them, its Pokétch apps they lack (with their state) and a TV interview naming one, and a previous
 * zone they lack becomes the player's (`GameState.previousZone`, the roamers' recent zones, the journal's pages, whose
 * lines about its caves and trainers go). Anything else of that
 * namespace the save still names and the packs lack (the player standing in its zone, a Pokémon or item of it) refuses
 * the change: a removed mod stays on, an updated one keeps its old version. Edits `state` (packs, flags, vars, objects,
 * apps) to the new set and says what changed; throws `PackMismatchError` otherwise. Cosmetic packs are not part of a
 * save's identity. `state` is a current-schema state.
 */
export function savePackChange(state: GameState, registries: Registries, packs: readonly SavedPack[], labels?: Labels): PackChange {
  const cosmetic = new Set(packs.filter((p) => p.cosmetic).map((p) => p.id));
  const current = packs.filter((p) => !p.cosmetic);
  const saved = state.packs.filter((p) => !cosmetic.has(p.id));
  const savedVersion = new Map(saved.map((p) => [p.id, p.version]));
  const loaded = new Set(current.map((p) => p.id));
  const at = (p: { id: string; version: string }) => `${p.id}@${p.version}`;
  const change: PackChange = { added: [], removed: [], updated: [], dropped: 0 };
  const needed: string[] = [];
  const extra: string[] = [];
  const updated: { id: string; version: string }[] = [];
  // Mods and add-ons come and go (docs/research/johto-expansion.md decision 1); a base game is the save's.
  const optional = (p: SavedPack) => p.base !== undefined || p.addon === true;
  for (const p of current) {
    const v = savedVersion.get(p.id);
    if (v === undefined) {
      if (!optional(p)) extra.push(at(p));
      else change.added.push(at(p));
    } else if (v !== p.version) {
      if (!optional(p) || major(v) !== major(p.version)) {
        needed.push(`${p.id}@${v}`);
        extra.push(at(p));
      } else {
        change.updated.push(`${p.id}@${v}→${p.version}`);
        updated.push({ id: p.id, version: v });
      }
    }
  }
  const removed = saved.filter((p) => !loaded.has(p.id));
  const message = () => `save was made with packs [${saved.map(at).join(', ')}], but [${current.map(at).join(', ')}] are loaded`;
  if (needed.length || extra.length) throw new PackMismatchError(message(), [...needed, ...removed.map(at)], extra);
  const changed = new Set([...removed, ...updated].map((p) => p.id));
  if (changed.size) {
    /** An id of a removed or updated mod that the packs no longer have. */
    const gone = (id: Id | null): id is Id => id !== null && changed.has(nsOf(id));
    const lacks = (to: RegistryName | 'labels', id: Id) => gone(id) && (to === 'labels' ? !(labels?.has(id) ?? false) : !registries[to].has(id));
    const flags = Object.fromEntries(Object.entries(state.flags).filter(([k]) => !lacks('flags', k as Id)));
    const vars = Object.fromEntries(Object.entries(state.vars).filter(([k]) => !lacks('vars', k as Id)));
    const names = Object.entries(state.names.extra ?? {}).filter(([k]) => !removed.some((m) => m.id === nsOf(k as Id)));
    if (names.length) state.names.extra = Object.fromEntries(names);
    else delete state.names.extra;
    change.dropped = Object.keys(state.flags).length - Object.keys(flags).length + Object.keys(state.vars).length - Object.keys(vars).length;
    state.flags = flags;
    state.vars = vars;
    // An object a mod patched into a base zone has no event without it: its saved place goes too.
    state.objects = state.objects.filter((o) => (registries.distortionRooms.get(o.zone)?.objects ?? registries.zones.get(o.zone)?.events.objects ?? []).some((e) => e.localId === o.localId));
    // Where the player came from, when that is a mod's zone the packs lack (just out of it): the previous location (decomp
    // FieldOverworldState previous, which only get_previous_map_id and Route 206's Cycling Road gate check read, and
    // the next map change overwrites) becomes the zone the player stands in, as the clear's continue sets it; the
    // roamers' recent zones none (a roamer avoids the player's previous route, and no mod zone is a roaming route).
    if (lacks('zones', state.previousZone as Id)) state.previousZone = state.player.zone;
    if (state.roamers.previous !== null && lacks('zones', state.roamers.previous)) state.roamers.previous = null;
    if (state.roamers.current !== null && lacks('zones', state.roamers.current)) state.roamers.current = null;
    // The journal's pages: a day that began in such a zone, a cave or house of it that was left (by its map label), and
    // the last trainer beaten.
    const places = new Set([...registries.zones.values()].map((z) => z.mapPopup?.label));
    for (const page of state.journal) {
      if (lacks('zones', page.zone)) page.zone = state.player.zone;
      page.events = page.events.filter((e) => (e.type !== JOURNAL_EVENT.leftCave && e.type !== JOURNAL_EVENT.leftBuilding) || places.has(e.value));
      if (page.trainer && (lacks('trainers', page.trainer.trainer) || lacks('zones', page.trainer.zone))) page.trainer = null;
    }
    // Its Pokétch apps the packs lack go as its flags do (with their state; the current app moves on), and a TV
    // interview naming one. A changed mod's apps that were turned off run again: the new version may have fixed them.
    const p = state.poketch;
    const goneApps = p.apps.filter((a) => gone(a) && !registries.poketchApps.has(a));
    if (goneApps.length) {
      const kept = p.apps.filter((a) => !goneApps.includes(a));
      if (p.current !== null && goneApps.includes(p.current)) p.current = kept[0] ?? null;
      p.apps = kept;
    }
    if (p.appState) for (const a of Object.keys(p.appState) as Id[]) if (gone(a) && !registries.poketchApps.has(a)) delete p.appState[a];
    if (p.appsOff) for (const a of Object.keys(p.appsOff) as Id[]) if (gone(a)) delete p.appsOff[a];
    state.tv.interviews = state.tv.interviews.map((r) => (r?.data.kind === 'poketch' && r.data.app !== null && gone(r.data.app) && !registries.poketchApps.has(r.data.app) ? null : r));
    const uses = collectRefs(GAME_STATE_SCHEMA, state, 'state').filter((u) => u.to !== 'assets' && lacks(u.to, u.id));
    if (uses.length) {
      const inUse = [...removed, ...updated].filter((m) => uses.some((u) => nsOf(u.id) === m.id));
      throw new PackMismatchError(`${message()}; the save still uses ${inUse.map((m) => m.id).join(', ')}`, inUse.map(at), [], uses.slice(0, USES_SHOWN).map((u) => `${u.path} (${u.id})`));
    }
    change.removed = removed.map(at);
  }
  if (change.added.length || change.removed.length || change.updated.length) state.packs = current.map(({ id, version }) => ({ id, version }));
  return change;
}

/**
 * Validates an untrusted save against the loaded packs. Throws SaveError naming the field.
 * v1–v26 saves are migrated to v27 (`migrateStateV1` … `migrateStateV26`) after validation. `packs` is the current load order;
 * the save must fit it by the pack-set rule (`savePackChange`), and the returned state is adapted to it.
 */
export function validateSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): SaveEnvelope {
  return checkSave(input, registries, packs, labels).env;
}

/** `validateSave`, and what the pack-set rule changed (mods added, removed, updated; flags and vars dropped). */
export function checkSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): { env: SaveEnvelope; change: PackChange } {
  if (typeof input !== 'object' || input === null || (input as { format?: unknown }).format !== 'lantern-nds-save') throw new NotASaveError('This file is not an OpenSinnoh save.');
  const version = (input as { state?: { schemaVersion?: unknown } } | null)?.state?.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) throw new NewerSaveError('This save was made by a newer version of OpenSinnoh. Update the app, then import it again.');
  const old = typeof version === 'number' ? OLD_SAVE_SCHEMAS[version] : undefined;
  try {
    validate(old ?? SAVE_SCHEMA, input);
  } catch (e) {
    if (e instanceof ValidationError) throw new SaveError(`invalid save: ${e.message}`);
    throw e;
  }
  const state = (input as { state: unknown }).state;
  const env: SaveEnvelope = old ? { ...(input as SaveEnvelope), state: migrateState(version as number, state, registries) } : (input as SaveEnvelope);
  // Cosmetic packs (art only) are not part of a save's identity: one made before such a pack was added, or
  // while it was loaded, still loads. Mods may come and go by the pack-set rule (`savePackChange`), on a copy.
  const adapted = copyPlain(env.state);
  const change = savePackChange(adapted, registries, packs, labels);
  for (const use of collectRefs(GAME_STATE_SCHEMA, adapted, 'state')) {
    if (use.to === 'assets') continue;
    if (use.to === 'labels' ? !labels.has(use.id) : !registries[use.to].has(use.id)) throw new SaveError(`invalid save: ${use.path}: unknown ${use.to} ${use.id}`);
  }
  // Mod Pokétch apps (0.54.0): the save schema checks only the base apps' ids.
  for (const app of [...adapted.poketch.apps, ...adapted.tv.interviews.flatMap((r) => (r?.data.kind === 'poketch' && r.data.app !== null ? [r.data.app] : []))]) {
    if (!isBasePoketchApp(app) && !registries.poketchApps.has(app)) throw new SaveError(`invalid save: state.poketch: unknown Pokétch app ${app}`);
  }
  return { env: { ...env, state: adapted }, change };
}

export function cloneState(state: GameState): GameState {
  return copyPlain(state);
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** A copy with flags and vars sorted by id, so equal states serialize to equal bytes (the bag keeps its order). */
export function canonicalState(state: GameState): GameState {
  const out = cloneState(state);
  out.flags = sorted(out.flags);
  out.vars = sorted(out.vars);
  return out;
}
