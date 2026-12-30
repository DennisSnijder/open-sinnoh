/** Save boundary: strict envelope validation, pack-set match and id resolution. */
import { FRONTIER_RUN_VERSION, isBasePoketchApp, JOURNAL_EVENT, type FrontierRun, type GameState, type Labels, type Registries, type RegistryName, type SaveEnvelope } from '@opensinnoh/contracts';
import { copyPlain, nsOf, type Id, type LoadedPacks, type Pokemon } from '@opensinnoh/core';
import { putAway, putBack } from './mods-off.ts';
import { savedPacks } from './packs.ts';
import { collectRefs, UnknownFieldError, valid, validate, ValidationError, type KnownRef } from './schema.ts';
import { NewerSaveError, NotASaveError, PackMismatchError, SaveError, type UsedPokemon } from './save-errors.ts';
import { migrateState } from './save-migrations.ts';
import { GAME_STATE_SCHEMA, OLD_SAVE_SCHEMAS, SAVE_SCHEMA, SAVE_SCHEMA_VERSION } from './save-schema.ts';

/** What a save keeps and drops when it loads with other mods (`savePackChange`). */
export interface PackChange {
  /** `id@version` of the mods turned on since the save (their flags and vars start at their initial values, unless `restored`). */
  added: string[];
  /** The ids of the added mods that have back what they kept when they were turned off (`GameState.modsOff`). */
  restored: string[];
  /** `id@version` of the mods turned off (nothing in the save refers to them; what they kept is put away). */
  removed: string[];
  /** `id@old→new` of the mods at another version within their major. */
  updated: string[];
  /**
   * What the save kept of its mods and has no place for now, dropped: flags, vars and Pokétch apps (with their state) a
   * new version lacks, TV interviews naming an app that is gone, and all of a mod put away for which there is no room.
   */
  dropped: number;
  /** The ids of the mods that lose it. */
  losing: string[];
}

/** A loaded pack as the pack-set rule sees it: a mod has a `base`, an add-on is `addon`. */
type SavedPack = LoadedPacks['order'][number];

const major = (version: string) => version.slice(0, version.indexOf('.'));
/** How many places a refusal names. */
const USES_SHOWN = 3;

/** The Pokémon at these paths of the state (`state.boxes[0].slots[3].met.zone`), each once. */
function pokemonAt(state: GameState, registries: Registries, paths: readonly string[]): UsedPokemon[] {
  const found = new Map<Pokemon, UsedPokemon>();
  for (const path of paths) {
    const [, at, i, j] = /^state\.(party|boxes|daycare\.mons)\[(\d+)\](?:\.slots\[(\d+)\])?/.exec(path) ?? [];
    if (at === undefined) continue;
    const n = Number(i);
    const mon = (at === 'party' ? state.party[n] : at === 'boxes' ? state.boxes[n]!.slots[Number(j)] : state.daycare.mons[n]?.mon)!;
    const name = mon.isEgg ? null : (mon.nickname ?? registries.species.get(mon.species)?.name ?? null);
    found.set(mon, { name, in: at === 'party' ? 'party' : at === 'boxes' ? { box: n + 1, name: state.boxes[n]!.name } : 'daycare' });
  }
  return [...found.values()].slice(0, USES_SHOWN);
}

/**
 * The pack-set rule (docs/decisions.md, Saves): the base pack(s) as saved, exactly; a mod or an add-on may be added (its
 * flags and vars start at their initial values), updated within its major version, or removed. A removed mod's flags, vars,
 * names and Pokétch apps are put away in the save, and are back when it is added again (mods-off.ts). An updated one's that
 * the new version lacks are dropped. With either go the saved places of objects whose event is gone (a patched-in NPC), a TV
 * interview naming a lost app and a weather over the player's map, which gets its own back; a previous
 * zone they lack becomes the player's (`GameState.previousZone`, the roamers' recent zones, the journal's pages, whose
 * lines about its caves and trainers go), and the way back out of a lift and the Pokémon Center of a blackout are none of
 * a place that is gone. An add-on's places are gone too while the mod that opened them (`PackManifest.opens`) is off: the
 * add-on is still there, and a player who stands in one is refused. Anything else of that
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
  const change: PackChange = { added: [], restored: [], removed: [], updated: [], dropped: 0, losing: [] };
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
  const names = Object.fromEntries([...current, ...saved].flatMap((p) => (p.name === undefined ? [] : [[p.id, p.name]])));
  if (needed.length || extra.length) throw new PackMismatchError(message(), [...needed, ...removed.map(at)], extra, [], [], names);
  // The add-ons whose places nobody opens now. Only where the save knows a mod that is off: one that goes to an add-on's
  // places without `opens` (made before it) plays on.
  const off = [...removed, ...(state.modsOff ?? []).filter((m) => !loaded.has(m.id))];
  const closed = new Set(off.length ? current.filter((a) => a.addon && !current.some((p) => p.opens === a.id)).map((a) => a.id) : []);
  const here = registries.zones.get(state.player.zone);
  if (here && closed.has(nsOf(here.id)))
    throw new PackMismatchError(`${message()}; the player is in ${here.id}, which no mod that is on opens`, off.map(at), [], [`state.player.zone (${here.id})`], [], names, { addon: nsOf(here.id), place: here.name });
  const changed = new Set([...removed, ...updated].map((p) => p.id));
  const losing = new Set<string>();
  /** Counts what mod `id` loses. */
  const drop = (id: string, count = 1) => {
    change.dropped += count;
    losing.add(id);
  };
  /** An id of a removed or updated mod that the packs no longer have. */
  const gone = (id: Id | null): id is Id => id !== null && changed.has(nsOf(id));
  const lacks = (to: RegistryName | 'labels', id: Id) => gone(id) && (to === 'labels' ? !(labels?.has(id) ?? false) : !registries[to].has(id));
  if (changed.size || closed.size) {
    /** A place the player cannot be in any more. */
    const away = (zone: Id) => closed.has(nsOf(zone)) || lacks('zones', zone);
    // Where the player came from, when that is such a place (just out of it): the previous location (decomp
    // FieldOverworldState previous, which only get_previous_map_id and Route 206's Cycling Road gate check read, and
    // the next map change overwrites) becomes the zone the player stands in, as the clear's continue sets it; the
    // roamers' recent zones none (a roamer avoids the player's previous route, and no mod zone is a roaming route).
    // The way out of a cave goes with its zone, and the lift's or department store's: each is set again on the way in.
    if (state.escapeLocation && away(state.escapeLocation.zone)) delete state.escapeLocation;
    if (state.previousZone && away(state.previousZone)) state.previousZone = state.player.zone;
    if (state.specialLocation && away(state.specialLocation.zone)) state.specialLocation = null;
    if (state.roamers.previous !== null && away(state.roamers.previous)) state.roamers.previous = null;
    if (state.roamers.current !== null && away(state.roamers.current)) state.roamers.current = null;
    // A blackout goes to the Pokémon Center of the town the player is in now, else to the start's (home).
    if (state.blackOut && away(state.blackOut)) {
      const center = [state.player.zone, ...(here?.events.warps.map((w) => w.toZone as Id) ?? [])].find((z) => registries.zones.get(z)?.blackOut && !away(z));
      if (center) state.blackOut = center;
      else delete state.blackOut;
    }
  }
  // An object a mod patched into a base zone has no event without it (nor one a new mod took out), and its saved place
  // goes. No loss: a place is kept for the visit only, and the object stands at its event's again when the player comes back.
  if (changed.size || change.added.length)
    state.objects = state.objects.filter((o) => (registries.distortionRooms.get(o.zone)?.objects ?? registries.zones.get(o.zone)?.events.objects ?? []).some((e) => e.localId === o.localId));
  if (changed.size) {
    // What a mod that is off kept waits for it; what a new version has no record for goes.
    putAway(state, removed, drop);
    /** `of` without the entries of the registry the packs lack, each a loss of its namespace's mod. */
    const without = <T>(of: Record<string, T>, registry: RegistryName): Record<string, T> =>
      Object.fromEntries(Object.entries(of).filter(([k]) => !lacks(registry, k as Id) || (drop(nsOf(k as Id)), false)));
    state.flags = without(state.flags, 'flags');
    state.vars = without(state.vars, 'vars');
    // A mod's weather over a map of the game: the map's own.
    if (lacks('weathers', state.weather)) state.weather = registries.zones.get(state.player.zone)?.weather ?? state.weather;
    // The journal's pages: a day that began in such a zone, a cave or house of it that was left (by its map label), and
    // the last trainer beaten.
    const places = new Set([...registries.zones.values()].map((z) => z.mapPopup?.label));
    for (const page of state.journal) {
      if (lacks('zones', page.zone)) page.zone = state.player.zone;
      page.events = page.events.filter((e) => (e.type !== JOURNAL_EVENT.leftCave && e.type !== JOURNAL_EVENT.leftBuilding) || places.has(e.value));
      if (page.trainer && (lacks('trainers', page.trainer.trainer) || lacks('zones', page.trainer.zone))) page.trainer = null;
    }
    // A new version's Pokétch apps the packs lack go as its flags do (with their state; the current app moves on), and a TV
    // interview naming one. A changed mod's apps that were turned off run again: the new version may have fixed them.
    const p = state.poketch;
    const goneApps = p.apps.filter((a) => gone(a) && !registries.poketchApps.has(a));
    if (goneApps.length) {
      for (const a of goneApps) drop(nsOf(a as Id));
      const kept = p.apps.filter((a) => !goneApps.includes(a));
      if (p.current !== null && goneApps.includes(p.current)) p.current = kept[0] ?? null;
      p.apps = kept;
    }
    if (p.appState)
      for (const a of Object.keys(p.appState) as Id[])
        if (gone(a) && !registries.poketchApps.has(a)) {
          delete p.appState[a];
          drop(nsOf(a));
        }
    if (p.appsOff) for (const a of Object.keys(p.appsOff) as Id[]) if (gone(a)) delete p.appsOff[a];
    state.tv.interviews = state.tv.interviews.map((r) => {
      if (r?.data.kind !== 'poketch' || r.data.app === null || !gone(r.data.app) || registries.poketchApps.has(r.data.app)) return r;
      drop(nsOf(r.data.app));
      return null;
    });
    const uses = collectRefs(GAME_STATE_SCHEMA, state, 'state').filter((u) => u.to !== 'assets' && lacks(u.to, u.id));
    if (uses.length) {
      const inUse = [...removed, ...updated].filter((m) => uses.some((u) => nsOf(u.id) === m.id));
      throw new PackMismatchError(`${message()}; the save still uses ${inUse.map((m) => m.id).join(', ')}`, inUse.map(at), [], uses.slice(0, USES_SHOWN).map((u) => `${u.path} (${u.id})`), pokemonAt(state, registries, uses.map((u) => u.path)), names);
    }
    change.removed = removed.map(at);
  }
  for (const p of current) if (!savedVersion.has(p.id) && putBack(state, registries, p, drop)) change.restored.push(p.id);
  change.losing = [...losing];
  state.packs = savedPacks(packs);
  return change;
}

/** Whether the packs have what a save's `ref` names. Assets are not looked up. */
export const knownRefs = (registries: Registries, labels: Labels): KnownRef => (to, id) => to === 'assets' || (to === 'labels' ? labels : registries[to]).has(id);

/** A mod's Pokétch app (0.54.0) the packs lack, if the state names one: the save schema checks only the base apps' ids. */
export const unknownApp = (state: GameState, registries: Registries): Id | undefined =>
  [...state.poketch.apps, ...state.tv.interviews.flatMap((r) => (r?.data.kind === 'poketch' && r.data.app !== null ? [r.data.app] : []))].find((app) => !isBasePoketchApp(app) && !registries.poketchApps.has(app));

/**
 * Validates an untrusted save against the loaded packs. Throws SaveError naming the field.
 * v1–v26 saves are migrated to v27 (`migrateStateV1` … `migrateStateV26`) after validation. `packs` is the current load order;
 * the save must fit it by the pack-set rule (`savePackChange`), and the returned state is adapted to it.
 */
export function validateSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): SaveEnvelope {
  return checkSave(input, registries, packs, labels).env;
}

/** `validateSave`, and what the pack-set rule changed (mods added, removed, updated; what was dropped). */
export function checkSave(input: unknown, registries: Registries, packs: readonly SavedPack[], labels: Labels): { env: SaveEnvelope; change: PackChange } {
  if (typeof input !== 'object' || input === null || (input as { format?: unknown }).format !== 'lantern-nds-save') throw new NotASaveError('This file is not an OpenSinnoh save.');
  const version = (input as { state?: { schemaVersion?: unknown } } | null)?.state?.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) throw new NewerSaveError('This save was made by a newer version of OpenSinnoh. Update the app, then import it again.');
  const old = typeof version === 'number' ? OLD_SAVE_SCHEMAS[version] : undefined;
  try {
    validate(old ?? SAVE_SCHEMA, input);
  } catch (e) {
    // An optional field is added without a new schema number, so an older build (a tab open since before an update) meets it here.
    if (e instanceof UnknownFieldError) throw new NewerSaveError(`invalid save: ${e.message}`);
    if (e instanceof ValidationError) throw new SaveError(`invalid save: ${e.message}`);
    throw e;
  }
  const state = (input as { state: unknown }).state;
  const env: SaveEnvelope = old ? { ...(input as SaveEnvelope), state: migrateState(version as number, state, registries) } : (input as SaveEnvelope);
  // Cosmetic packs (art only) are not part of a save's identity: one made before such a pack was added, or
  // while it was loaded, still loads. Mods may come and go by the pack-set rule (`savePackChange`), on a copy.
  const adapted = copyPlain(env.state);
  const change = savePackChange(adapted, registries, packs, labels);
  const known = knownRefs(registries, labels);
  // Paths are for the message alone: a list of every id with its path is made only when one is unknown.
  if (!valid(GAME_STATE_SCHEMA, adapted, known)) {
    const use = collectRefs(GAME_STATE_SCHEMA, adapted, 'state').find((u) => !known(u.to, u.id));
    // The pack-set rule left something that is no state any more.
    if (!use) throw new Error('checkSave: the adapted state does not fit the schema');
    throw new SaveError(`invalid save: ${use.path}: unknown ${use.to} ${use.id}`);
  }
  const app = unknownApp(adapted, registries);
  if (app) throw new SaveError(`invalid save: state.poketch: unknown Pokétch app ${app}`);
  if (adapted.frontier?.run) checkRun(adapted.frontier.run, labels);
  return { env: { ...env, state: adapted }, change };
}

/** A kept Frontier challenge goes on in the middle of its scripts: they, and what it is made of, must be as they were. */
function checkRun({ version, script, scene }: FrontierRun, labels: Labels): void {
  if (version !== FRONTIER_RUN_VERSION) throw new SaveError(`invalid save: state.frontier.run: a challenge kept by another version (${version}, not ${FRONTIER_RUN_VERSION})`);
  for (const { at, back } of [...(script?.contexts ?? []), ...(scene ? [scene.context] : [])])
    for (const { label, pc, op } of [at, ...back]) if (!labels.has(label) || (labels.get(label)!.commands[pc]?.op ?? '') !== op) throw new SaveError(`invalid save: state.frontier.run: ${label}[${pc}] is not ${op} any more`);
}

export function cloneState(state: GameState): GameState {
  return copyPlain(state);
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const inOrder = (state: GameState): GameState => ({ ...state, flags: sorted(state.flags), vars: sorted(state.vars) });

/** A copy with flags and vars sorted by id, so equal states serialize to equal bytes (the bag keeps its order). */
export function canonicalState(state: GameState): GameState {
  return inOrder(cloneState(state));
}

/** A save as it is written: its flags and vars sorted by id. It shares the rest with `save`. */
export function canonicalSave(save: SaveEnvelope): SaveEnvelope {
  return { ...save, state: inOrder(save.state) };
}
