/** Pack boundary: core loadPacks + strict record validation, then typed registries and labels. */
import { loadPacks, nsOf, PackError, type Id, type LoadedPacks, type PackData, type RefKind, type RegistryRecord } from '@opensinnoh/core';
import { checkNumbers, REGISTRIES, SCRIPT_GAMES, type GameState, type Labels, type Registries, type RegistryName, type SpeciesSprite, type Sprite } from '@opensinnoh/contracts';
import { johtoLanguage, withOwnRecords } from './own-records.ts';
import { recordRefs, validateRecord } from './record-schemas.ts';
import { cannotPlay } from './sound.ts';

/**
 * The mod API's version: a mod's `engine` range is held against it (docs/modding.md, "What stays the same"). Raise the
 * minor when mods can use something new (a record field, a registry, a script command), so a mod can ask for it
 * (`^1.2.0`). Raising the major locks out every mod made before: tests/integration/old-mods.test.ts loads some.
 */
export const ENGINE_VERSION = '1.3.0';

export interface GamePacks {
  loaded: LoadedPacks;
  registries: Registries;
  labels: Labels;
}

const known = (name: string) => (REGISTRIES as readonly string[]).includes(name);

/** What a cosmetic pack may touch: art only, nothing game state or rules read. */
const COSMETIC_REGISTRIES: readonly RegistryName[] = ['sprites', 'followers', 'followerTalk'];

/** Two mods that cannot be on together: each puts an object with the same local id into one zone. */
export class ModClashError extends PackError {
  constructor(
    message: string,
    /** The two mods' ids. */
    readonly mods: readonly string[],
  ) {
    super(message);
  }
}

/**
 * The packs a save records and must match: cosmetic packs come and go without touching progress. A mod's name goes along,
 * so a game without it can still say which mod the save wants.
 */
export function savedPacks(order: readonly LoadedPacks['order'][number][]): GameState['packs'] {
  return order.filter((p) => !p.cosmetic).map(({ id, version, name, base }) => ({ id, version, ...(base === undefined ? {} : { name }) }));
}

/** The last result per base pack. */
const loadedPacks = new WeakMap<PackData, { packs: readonly PackData[]; game: GamePacks }>();

/** Checks and indexes the packs. They are read-only from here on: the same pack objects again give the same result. */
export function loadGamePacks(packs: readonly PackData[]): GamePacks {
  const last = packs[0] && loadedPacks.get(packs[0]);
  if (last && last.packs.length === packs.length && last.packs.every((p, i) => p === packs[i])) return last.game;
  const game = checkGamePacks(packs);
  if (packs[0]) loadedPacks.set(packs[0], { packs: [...packs], game });
  return game;
}

/** Packs whose own records are known to pass `validateRecord` (`trustPack`). */
const trusted = new WeakSet<PackData>();

/** Says that this pack's own records have all passed the checks of this very build (`recordsPassed`): they are not checked one by one again. What another pack adds to them or changes is. */
export function trustPack(pack: PackData): void {
  trusted.add(pack);
}

/** Whether all of a loaded pack's own records pass: those in the game did as it loaded, so only the ones another pack replaced or patched are looked at. */
export function recordsPassed(pack: PackData, registries: Registries): boolean {
  try {
    for (const [name, records] of Object.entries(pack.registries)) for (const r of records) if (registries[name as RegistryName].get(r.id) !== r) validateRecord(name, r);
    return true;
  } catch {
    return false;
  }
}

function checkGamePacks(given: readonly PackData[]): GamePacks {
  const johto = johtoLanguage(given);
  const packs = given.map((p) => withOwnRecords(p, johto));
  for (const p of packs) {
    const where = p.manifest.id;
    for (const name of Object.keys(p.registries)) if (!known(name)) throw new PackError(`${where}: unknown registry "${name}"`);
    for (const r of [...p.patches, ...p.remove]) if (!known(r.registry)) throw new PackError(`${where}: unknown registry "${r.registry}" (record ${r.id})`);
    if (p.manifest.cosmetic) {
      const touched = [...Object.keys(p.registries), ...p.patches.map((r) => r.registry), ...p.remove.map((r) => r.registry)];
      const bad = touched.find((name) => !(COSMETIC_REGISTRIES as readonly string[]).includes(name));
      if (bad) throw new PackError(`${where}: a cosmetic pack may only touch ${COSMETIC_REGISTRIES.join(', ')}, not "${bad}"`);
      if (Object.keys(p.scripts.labels).length > 0) throw new PackError(`${where}: a cosmetic pack may not bind script labels`);
    }
  }
  // By the record, not its id: one that another pack replaced or patched is another object, and so are our own.
  const passed = new Set<RegistryRecord>(given.filter((p) => trusted.has(p)).flatMap((p) => Object.values(p.registries).flat()));
  const loaded = loadPacks(packs, ENGINE_VERSION, (name, r) => passed.has(r) || validateRecord(name, r));
  const registries = Object.fromEntries(REGISTRIES.map((name) => [name, loaded.registries[name] ?? new Map()])) as unknown as Registries;
  const labels: Labels = new Map([...loaded.labels].map(([label, { pack, binding }]) => [label, { pack, commands: binding.commands }]));
  resolveSpeciesSprites(registries);
  try {
    checkNumbers(registries);
  } catch (e) {
    throw new PackError((e as Error).message);
  }
  for (const { id, like } of registries.abilities.values()) {
    if (like !== undefined && registries.abilities.get(like)?.like !== undefined) throw new PackError(`abilities ${id}: like names ${like}, which has a like of its own: name that ability itself`);
  }
  const ordered = loaded.order.map((o) => packs.find((p) => p.manifest.id === o.id)!);
  checkObjectIds(ordered, registries);
  checkRecords(ordered, registries, labels);
  return { loaded, registries, labels };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The badges of the games whose packs are loaded: those a save can hold (contracts SCRIPT_GAMES). */
const badgesOf = (packs: readonly string[]): Set<Id> => new Set(packs.flatMap((id) => SCRIPT_GAMES[id]?.badges ?? []));

/**
 * What would only show in play (0.94.0): an item whose script is missing or hidden behind a use of the game's, an arena's
 * platforms, a badge no game has, a moment (0.95.0) with no such script or var. The message names the pack that last touched the record. A name in a pack that is not
 * loaded (an add-on the player can still add) is the reference check's.
 */
function checkRecords(ordered: readonly PackData[], registries: Registries, labels: Labels): void {
  const refuse = (registry: RegistryName, id: Id, why: string): never => {
    const from = [...ordered].reverse().find((p) => p.registries[registry]?.some((r) => r.id === id) || p.patches.some((r) => r.registry === registry && r.id === id))!;
    throw new PackError(`${from.manifest.id}: ${registry} ${id}: ${why}`);
  };
  const loaded = ordered.map((p) => p.manifest.id);
  const missing = (records: ReadonlyMap<Id, unknown>, id: Id) => !records.has(id) && loaded.includes(nsOf(id));
  for (const { id, useLabel, useConsumes, fieldUse } of registries.items.values()) {
    if (useConsumes && !useLabel) refuse('items', id, 'useConsumes needs a useLabel: it takes the item when its script starts');
    if (useLabel && fieldUse !== 0) refuse('items', id, `useLabel replaces the game's use of the item: fieldUse must be 0, not ${fieldUse}`);
    if (useLabel && missing(labels, useLabel)) refuse('items', id, `useLabel: there is no script ${useLabel}`);
  }
  for (const { id, terrain } of registries.battleBackgrounds.values()) {
    if (terrain && missing(registries.battleTerrains, terrain)) refuse('battleBackgrounds', id, `terrain: there are no battleTerrains ${terrain}`);
  }
  // A moment comes by itself, so a name it lacks is refused whatever pack it is of: nothing would show it before that.
  for (const { id, on, label, when } of registries.moments.values()) {
    if (!labels.has(label)) refuse('moments', id, `label: there is no script ${label}`);
    if (on === 'step' && !when) refuse('moments', id, 'a step moment needs a when: without one its script runs at every step, and no wild Pokémon ever appears');
    if (!when) continue;
    const scope = registries.vars.get(when.var)?.scope;
    if (!scope) refuse('moments', id, `when: there is no var ${when.var}`);
    if (scope === 'temp') refuse('moments', id, `when: ${when.var} is a temp var, which only lives while a script runs`);
  }
  const badges = badgesOf(loaded);
  for (const rules of registries.levelRules.values()) {
    const bad = rules.badges.find((b) => !badges.has(b) && !SCRIPT_GAMES[nsOf(b)]?.badges.includes(b));
    if (bad) refuse('levelRules', rules.id, `badges: there is no badge ${bad}; the badges are ${[...badges].join(', ')}`);
  }
}

/** The local ids of the objects `pack` puts into the zone: in a zone record of its own, or by a patch. */
export function objectsOf(pack: PackData, zone: Id): Set<number> {
  const ids = new Set<number>();
  const add = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(add);
    else if (isRecord(v) && typeof v.localId === 'number') ids.add(v.localId);
  };
  for (const z of pack.registries.zones ?? []) if (z.id === zone) add((z as { events?: { objects?: unknown } }).events?.objects);
  for (const p of pack.patches) if (p.registry === 'zones' && p.id === zone) for (const op of p.operations) if (op.op === 'add' || op.op === 'replace') add(op.value);
  return ids;
}

/**
 * A zone's objects have distinct local ids (scripts, hide flags and saved places name an object by it). Two packs that
 * put an object with the same id into a zone (two mods patching one in, a mod reusing a base object's id) are refused,
 * naming both; duplicates of the base game's own data alone are its import's business and pass.
 */
function checkObjectIds(ordered: readonly PackData[], registries: Registries): void {
  for (const zone of registries.zones.values()) {
    const seen = new Set<number>();
    for (const { localId } of zone.events.objects) {
      if (!seen.has(localId)) {
        seen.add(localId);
        continue;
      }
      const from = ordered.filter((p) => objectsOf(p, zone.id).has(localId));
      if (!from.some((p) => p.manifest.base !== undefined)) continue;
      const names = from.map((p) => p.manifest.id);
      const message = `zones ${zone.id}: two objects have localId ${localId} (${names.length > 1 ? `from ${names.join(' and ')}` : `both from ${names[0]}`}): each object of a zone needs a localId of its own`;
      const mods = from.filter((p) => p.manifest.base !== undefined).map((p) => p.manifest.id);
      throw mods.length > 1 ? new ModClashError(message, mods) : new PackError(message);
    }
  }
}

/**
 * A pack's species sprites (contracts `SpeciesSprite`) become the species' following-Pokémon set when a loaded pack has
 * one (the HGSS add-on: form 0, any gender), else their fallback, kept under their own id. The chosen record must be a
 * drawable sprite, not another species sprite.
 */
function resolveSpeciesSprites(registries: Registries): void {
  const sprites = registries.sprites as Map<Id, Sprite | SpeciesSprite>;
  const follower = new Map<Id, Id>();
  for (const f of registries.followers.values()) if (f.form === 0 && f.gender === undefined && !follower.has(f.species)) follower.set(f.species, f.sprite);
  const loaded = new Map(sprites);
  for (const record of loaded.values()) {
    if (!('species' in record)) continue;
    const to = follower.get(record.species) ?? record.fallback;
    const target = loaded.get(to);
    if (!target) throw new PackError(`sprites ${record.id}: unknown sprite ${to}`);
    if ('species' in target) throw new PackError(`sprites ${record.id}: ${to} is a species sprite too`);
    // Its own id and source index (an object gfx id scripts may store), the chosen record's drawing.
    const drawn: Sprite = { ...target, id: record.id };
    if (record.sourceIndex !== undefined) drawn.sourceIndex = record.sourceIndex;
    else delete drawn.sourceIndex;
    sprites.set(record.id, drawn);
  }
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  location: string;
  message: string;
}

/** IR ref kinds → registries (`label` → labels). */
export const REF_KIND_TARGET: Record<RefKind, RegistryName | 'labels'> = {
  var: 'vars',
  flag: 'flags',
  label: 'labels',
  text: 'texts',
  movement: 'movements',
  species: 'species',
  item: 'items',
  map: 'zones',
  trainer: 'trainers',
  encounter: 'staticEncounters',
  poketchApp: 'poketchApps',
  weather: 'weathers',
  sequence: 'sequences',
  mart: 'marts',
};

/**
 * Static reference check (used by `opensinnoh check`): every record ref and IR `kind(id)` arg resolves,
 * assets exist (when `assetExists` is given), exactly one newGame record; unreachable labels warn.
 */
export function checkReferences(game: GamePacks, assetExists?: (ref: Id) => boolean): Diagnostic[] {
  const out: Diagnostic[] = [];
  const has = (to: RegistryName | 'labels', target: Id) => (to === 'labels' ? game.labels.has(target) : game.registries[to].has(target));
  const roots = new Set<Id>();
  for (const name of REGISTRIES) {
    for (const record of game.registries[name].values()) {
      for (const use of recordRefs(name, record as never)) {
        const location = `${name} ${record.id}${use.path ? ' ' + use.path : ''}`;
        if (use.to === 'assets') {
          if (assetExists && !assetExists(use.id)) out.push({ severity: 'error', location, message: `missing asset ${use.id}` });
          continue;
        }
        if (use.to === 'labels') roots.add(use.id);
        if (!has(use.to, use.id)) out.push({ severity: 'error', location, message: `unknown ${use.to} ${use.id}` });
      }
    }
  }
  const calls = new Map<Id, Id[]>();
  for (const [label, { commands }] of game.labels) {
    const targets: Id[] = [];
    commands.forEach((c, i) => {
      for (const a of c.args) {
        if (!('id' in a)) continue;
        const to = REF_KIND_TARGET[a.kind];
        if (to === 'labels') targets.push(a.id);
        if (!has(to, a.id)) out.push({ severity: 'error', location: `label ${label} #${i} ${c.op}`, message: `unknown ${to} ${a.id}` });
        const wrong = a.kind === 'sequence' && cannotPlay(game.registries, c.op, a.id);
        if (wrong) out.push({ severity: 'error', location: `label ${label} #${i} ${c.op}`, message: wrong });
      }
    });
    calls.set(label, targets);
  }
  const reached = new Set<Id>();
  const queue = [...roots];
  while (queue.length) {
    const l = queue.pop()!;
    if (reached.has(l)) continue;
    reached.add(l);
    queue.push(...(calls.get(l) ?? []));
  }
  for (const label of game.labels.keys()) {
    if (!reached.has(label)) out.push({ severity: 'warning', location: `label ${label}`, message: 'unreachable: no record or reachable label refers to it' });
  }
  // A badge of a game that is not loaded (`checkRecords` refuses one no game has).
  const loaded = game.loaded.order.map((p) => p.id);
  const badges = badgesOf(loaded);
  const ruled = new Map<string, Id>();
  for (const rules of game.registries.levelRules.values()) {
    const location = `levelRules ${rules.id} ns`;
    // The name last, with its colon: an add-on that can still be added is looked for there (the installer).
    if (!loaded.includes(rules.ns)) out.push({ severity: 'error', location, message: `there are no trainers and no wild Pokémon with ids that start with ${rules.ns}:` });
    const first = ruled.get(rules.ns);
    if (first) out.push({ severity: 'error', location, message: `"${rules.ns}" has the rules ${first} already, and only those count` });
    else ruled.set(rules.ns, rules.id);
    for (const b of rules.badges) if (!badges.has(b)) out.push({ severity: 'error', location: `levelRules ${rules.id} badges`, message: `unknown badge ${b}` });
  }
  // A static encounter's form is one its species has: form 0, a form with its own data, or one its pictures have.
  for (const e of game.registries.staticEncounters.values()) {
    const form = e.form ?? 0;
    const species = game.registries.species.get(e.species);
    if (!form || !species) continue;
    const pictures = game.registries.pokemonSprites.get(e.species)?.forms.length ?? 1;
    if (!species.forms?.some((f) => f.form === form) && form >= pictures) out.push({ severity: 'error', location: `staticEncounters ${e.id} form`, message: `${e.species} has no form ${form}` });
  }
  // A trainer object that looks for the player, of a trainer with no number in the base game (a mod's): its own approach.
  for (const zone of game.registries.zones.values()) {
    for (const o of zone.events.objects) {
      const trainer = o.trainer && o.trainerType !== 0 ? game.registries.trainers.get(o.trainer.id) : undefined;
      if (trainer && trainer.sourceIndex === undefined && !trainer.approach) {
        out.push({ severity: 'error', location: `zones ${zone.id} object ${o.localId}`, message: `${trainer.id} spots the player (trainerType ${o.trainerType}) but has no approach script` });
      }
    }
  }
  // The view blends from one camera to the other, which two projections cannot.
  for (const zone of game.registries.zones.values()) {
    const own = game.registries.cameras.get(zone.camera);
    zone.cameraRegions?.forEach((r, i) => {
      const to = game.registries.cameras.get(r.camera);
      if (own && to && own.projection !== to.projection) out.push({ severity: 'error', location: `zones ${zone.id} cameraRegions[${i}]`, message: `${to.id} is ${to.projection}, the zone's own camera ${own.id} ${own.projection}: give both the same projection` });
    });
  }
  // A weather by the clock names the weathers of the day themselves: `weatherAt` looks one step on.
  for (const w of game.registries.weathers.values()) {
    w.schedule?.forEach((s, i) => {
      const step = game.registries.weathers.get(s.weather);
      if (step?.schedule || step?.yearly) out.push({ severity: 'error', location: `weathers ${w.id} schedule[${i}]`, message: `${s.weather} is ${step.schedule ? 'a weather by the clock' : 'a weather of the year'} itself: name the weather it should be` });
    });
  }
  const newGames = game.registries.newGame.size;
  if (newGames !== 1) out.push({ severity: 'error', location: 'newGame', message: `expected exactly one newGame record, found ${newGames}` });
  const pockets = new Set([...game.registries.newGame.values()].flatMap((n) => n.pockets.map((p) => p.name)));
  for (const item of game.registries.items.values()) {
    if (!pockets.has(item.pocket)) out.push({ severity: 'error', location: `items ${item.id}`, message: `pocket "${item.pocket}" is not a newGame pocket` });
  }
  return out;
}
