import { type Id, isId, isPackId } from './ids.ts';
import { applyPatch, PatchError, type JsonValue, type PatchOp } from './json-patch.ts';
import type { ScriptIR, Command } from './ir.ts';
import { satisfies } from './versions.ts';

/** Game-agnostic pack model. Registry names and record schemas are supplied by the game layer. */
export interface PackManifest {
  id: string;
  name: string;
  version: string;
  engine: string;
  base?: string;
  dependencies: Record<string, string>;
  loadAfter: string[];
  /**
   * Changes only how the game looks (the game layer limits which registries it may touch). Saves ignore
   * it, so it can be added or removed without losing progress.
   */
  cosmetic?: boolean;
  /**
   * An add-on (0.56.0): a pack the player adds beside the base game (the HeartGold/SoulSilver asset pack, imported from
   * their own ROM) that mods may depend on. It has no `base`; a mod's dependencies other than its base must be add-ons.
   */
  addon?: boolean;
  /**
   * The add-on whose places this mod lets the player into (0.135.0; one of its `dependencies`), as Johto opens `hgss`. The
   * add-on stays loaded without the mod: this says that the player cannot stay in its places then (game `savePackChange`).
   */
  opens?: string;
  /** Who made it, as the mod list shows it (0.52.0). */
  author?: string;
  /** One or two sentences on what it adds, shown in the mod list (0.52.0). */
  description?: string;
}

export interface RegistryRecord {
  id: Id;
  [key: string]: JsonValue;
}

export interface RecordPatch {
  registry: string;
  id: Id;
  operations: PatchOp[];
}

export interface PackData {
  manifest: PackManifest;
  registries: Record<string, RegistryRecord[]>;
  scripts: ScriptIR;
  patches: RecordPatch[];
  remove: { registry: string; id: Id }[];
  provenance: 'original' | 'rom-derived';
}

export type LabelBinding = { kind: 'ir'; commands: Command[] };

export interface LabelOverride {
  label: Id;
  previousPack: string;
  pack: string;
}

export interface LoadedPacks {
  /** `base`: the base pack a mod is for (absent for base packs and add-ons); `addon`: an add-on; `opens`, `name`: the manifest's. */
  order: { id: string; version: string; name: string; cosmetic?: true; addon?: true; base?: string; opens?: string }[];
  registries: Record<string, Map<Id, RegistryRecord>>;
  labels: Map<Id, { pack: string; binding: LabelBinding }>;
  overrides: LabelOverride[];
}

/** Validates a record of a registry (throw on error). Supplied by the game layer. */
export type RecordValidator = (registry: string, record: RegistryRecord) => void;

export class PackError extends Error {}

export function validateManifest(m: unknown, where: string): PackManifest {
  const fail = (msg: string): never => {
    throw new PackError(`${where}: ${msg}`);
  };
  if (typeof m !== 'object' || m === null) return fail('manifest must be an object');
  const o = m as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['id', 'name', 'version', 'engine', 'base', 'dependencies', 'loadAfter', 'cosmetic', 'addon', 'opens', 'author', 'description'].includes(k)) fail(`unknown field "${k}"`);
  if (typeof o.id !== 'string' || !isPackId(o.id)) fail('id must match /^[a-z][a-z0-9-]*$/');
  if (typeof o.name !== 'string') fail('name must be a string');
  if (typeof o.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(o.version)) fail('version must be x.y.z');
  if (typeof o.engine !== 'string') fail('engine must be a semver range');
  if (o.base !== undefined && typeof o.base !== 'string') fail('base must be a pack id');
  const deps = o.dependencies ?? {};
  if (typeof deps !== 'object' || deps === null || Object.values(deps).some((v) => typeof v !== 'string')) fail('dependencies must map pack ids to ranges');
  const loadAfter = o.loadAfter ?? [];
  if (!Array.isArray(loadAfter) || loadAfter.some((v) => typeof v !== 'string')) fail('loadAfter must be a list of pack ids');
  if (o.cosmetic !== undefined && typeof o.cosmetic !== 'boolean') fail('cosmetic must be a boolean');
  if (o.addon !== undefined && typeof o.addon !== 'boolean') fail('addon must be a boolean');
  if (o.addon === true && o.base !== undefined) fail('an add-on has no base (it stands beside the base game, as mods depend on it)');
  if (o.opens !== undefined && (typeof o.opens !== 'string' || o.opens === o.base || !(o.opens in (deps as object)))) fail('opens must be an add-on of its dependencies');
  for (const k of ['author', 'description']) {
    const v = o[k];
    if (v !== undefined && (typeof v !== 'string' || !v.trim())) fail(`${k} must be a non-empty string`);
  }
  return {
    id: o.id as string,
    name: o.name as string,
    version: o.version as string,
    engine: o.engine as string,
    ...(o.base !== undefined ? { base: o.base as string } : {}),
    dependencies: deps as Record<string, string>,
    loadAfter: loadAfter as string[],
    ...(o.cosmetic === true ? { cosmetic: true } : {}),
    ...(o.addon === true ? { addon: true } : {}),
    ...(o.opens !== undefined ? { opens: o.opens as string } : {}),
    ...(o.author !== undefined ? { author: o.author as string } : {}),
    ...(o.description !== undefined ? { description: o.description as string } : {}),
  };
}

/** A dependency of a mod on an add-on that the packs do not meet: the add-on is missing (`have` null) or at a version outside `range`. */
export interface AddonNeed {
  id: string;
  range: string;
  have: string | null;
}

/**
 * The add-ons a mod depends on (its dependencies other than its base) that `packs` lack or have at a version outside the
 * range. A dependency that `packs` hold but that is no add-on is not one (loading the mod refuses it).
 */
export function unmetAddons(mod: PackManifest, packs: readonly PackManifest[]): AddonNeed[] {
  const out: AddonNeed[] = [];
  for (const [id, range] of Object.entries(mod.dependencies)) {
    if (id === mod.base) continue;
    const have = packs.find((p) => p.id === id);
    if (have && !have.addon) continue;
    if (!have || !satisfies(have.version, range)) out.push({ id, range, have: have?.version ?? null });
  }
  return out;
}

/** Dependency order: base and dependencies are required, loadAfter is honoured when present. Stable for independent packs. */
export function resolvePackOrder(packs: readonly PackData[], engineVersion: string): PackData[] {
  const byId = new Map<string, PackData>();
  for (const p of packs) {
    if (byId.has(p.manifest.id)) throw new PackError(`duplicate pack id ${p.manifest.id}`);
    byId.set(p.manifest.id, p);
  }
  const out: PackData[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (p: PackData, chain: string[]): void => {
    const m = p.manifest;
    if (state.get(m.id) === 'done') return;
    if (state.get(m.id) === 'visiting') throw new PackError(`dependency cycle: ${[...chain, m.id].join(' -> ')}`);
    state.set(m.id, 'visiting');
    if (!satisfies(engineVersion, m.engine)) throw new PackError(`${m.id} needs engine ${m.engine}, have ${engineVersion}`);
    const required = { ...m.dependencies, ...(m.base && !(m.base in m.dependencies) ? { [m.base]: '*' } : {}) };
    for (const [dep, range] of Object.entries(required)) {
      const d = byId.get(dep);
      if (!d) throw new PackError(`${m.id} requires missing pack ${dep}`);
      // A mod builds on its base game and add-ons only: mods come and go one by one, so none may need another.
      if (m.base !== undefined && d.manifest.base !== undefined) throw new PackError(`${m.id} requires the mod ${dep}: a mod may depend only on its base game and add-ons, not on another mod`);
      if (m.base !== undefined && dep !== m.base && !d.manifest.addon) throw new PackError(`${m.id} requires ${dep}, which is not an add-on: a mod may depend only on its base game and add-ons (packs marked "addon": true)`);
      if (!satisfies(d.manifest.version, range)) throw new PackError(`${m.id} requires ${dep} ${range}, have ${d.manifest.version}`);
      visit(d, [...chain, m.id]);
    }
    for (const after of m.loadAfter) {
      const d = byId.get(after);
      if (d) visit(d, [...chain, m.id]);
    }
    state.set(m.id, 'done');
    out.push(p);
  };
  for (const p of packs) visit(p, []);
  return out;
}

/** The places in a record a patch writes; `end`: it only adds to the end of the list there. A place in a list that moves the others is the list. */
function placesWritten(operations: readonly PatchOp[]): { path: string; end: boolean }[] {
  return operations.flatMap((o) => {
    if (o.op === 'test') return [];
    return (o.op === 'move' ? [o.from, o.path] : [o.path]).map((path) => {
      const list = o.op === 'replace' ? null : /^(.*)\/(?:-|\d+)$/.exec(path);
      return { path: list ? list[1]! : path, end: o.op !== 'replace' && path.endsWith('/-') };
    });
  });
}

/**
 * What two mods both change: how many records of each registry (`scripts`: script labels) come out differently with the
 * other one last, which then wins. Both write the same place in them, or one replaces the whole record. Two mods that
 * write other places of one record, or both add to the end of one list (a person each on one map), both have their way.
 */
export function bothChange(a: PackData, b: PackData): Record<string, number> {
  /** What a pack writes, by record: its places, or null for all of it. */
  const written = (p: PackData) => {
    const out = new Map<string, ReturnType<typeof placesWritten> | null>();
    for (const r of p.patches) out.set(`${r.registry} ${r.id}`, [...(out.get(`${r.registry} ${r.id}`) ?? []), ...placesWritten(r.operations)]);
    for (const [name, records] of Object.entries(p.registries)) for (const r of records) out.set(`${name} ${r.id}`, null);
    for (const label of Object.keys(p.scripts.labels)) out.set(`scripts ${label}`, null);
    return out;
  };
  const holds = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);
  type Place = ReturnType<typeof placesWritten>[number];
  const differ = (x: Place, y: Place) => (!x.end && holds(x.path, y.path)) || (!y.end && holds(y.path, x.path));
  const of = written(b);
  const counts: Record<string, number> = {};
  for (const [key, mine] of written(a)) {
    const theirs = of.get(key);
    if (theirs === undefined) continue;
    if (mine && theirs && !mine.some((x) => theirs.some((y) => differ(x, y)))) continue;
    const name = key.slice(0, key.indexOf(' '));
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

/** Per registry map: the records mods touched, as the base game and its add-ons have them (undefined: a mod's own). */
const beforeMods = new WeakMap<ReadonlyMap<Id, { id: Id }>, Map<Id, RegistryRecord | undefined>>();

/** The record as the base game and its add-ons have it, before any mod: undefined for a mod's own record. */
export function baseRecord<T extends { id: Id }>(records: ReadonlyMap<Id, T>, id: Id): T | undefined {
  const touched = beforeMods.get(records);
  return touched?.has(id) ? (touched.get(id) as T | undefined) : records.get(id);
}

/**
 * Applies packs in order: add/replace records (later packs win), remove, patch, bind labels.
 * Disabling a pack = loading again without it; nothing is reverse-patched.
 */
export function loadPacks(
  packs: readonly PackData[],
  engineVersion: string,
  validate: RecordValidator,
): LoadedPacks {
  const ordered = resolvePackOrder(packs, engineVersion);
  const registries: Record<string, Map<Id, RegistryRecord>> = {};
  const labels = new Map<Id, { pack: string; binding: LabelBinding }>();
  const overrides: LabelOverride[] = [];
  const reg = (name: string) => (registries[name] ??= new Map());
  const touch = (name: string, id: Id) => {
    const records = reg(name);
    let touched = beforeMods.get(records);
    if (!touched) beforeMods.set(records, (touched = new Map()));
    if (!touched.has(id)) touched.set(id, records.get(id));
  };
  const bind = (pack: string, label: Id, binding: LabelBinding) => {
    const prev = labels.get(label);
    if (prev) overrides.push({ label, previousPack: prev.pack, pack });
    labels.set(label, { pack, binding });
  };

  for (const p of ordered) {
    const pid = p.manifest.id;
    // A mod (a pack on a base) adds records and labels only in its own namespace, so its flags, vars and
    // records never clash with the base game's or another mod's; it may replace, patch or override any.
    const foreign = (id: Id) => p.manifest.base !== undefined && !id.startsWith(`${pid}:`);
    for (const [name, records] of Object.entries(p.registries)) {
      const seen = new Set<Id>();
      for (const r of records) {
        if (!isId(r.id)) throw new PackError(`${pid}: ${name} record has invalid id "${r.id}"`);
        if (seen.has(r.id)) throw new PackError(`${pid}: duplicate ${name} record ${r.id}`);
        if (foreign(r.id) && !reg(name).has(r.id)) throw new PackError(`${pid}: new ${name} record ${r.id} is outside the mod's namespace (${pid}:…)`);
        seen.add(r.id);
        if (p.manifest.base !== undefined) touch(name, r.id);
        reg(name).set(r.id, r);
      }
    }
    for (const { registry, id } of p.remove) {
      // Saves name the base game's records (a flag set, a Pokémon caught): a mod that removed one could not be added to them.
      if (foreign(id)) throw new PackError(`${pid}: cannot remove ${registry} record ${id}: a mod removes only its own records (patch the others instead)`);
      if (!reg(registry).delete(id)) throw new PackError(`${pid}: cannot remove missing ${registry} record ${id}`);
    }
    for (const patch of p.patches) {
      const current = reg(patch.registry).get(patch.id);
      if (!current) throw new PackError(`${pid}: cannot patch missing ${patch.registry} record ${patch.id}`);
      let next: RegistryRecord;
      try {
        next = applyPatch(current, patch.operations) as RegistryRecord;
      } catch (e) {
        if (e instanceof PatchError) throw new PackError(`${pid}: patch of ${patch.registry} ${patch.id}: ${e.message}`);
        throw e;
      }
      if (next.id !== patch.id) throw new PackError(`${pid}: patch may not change id of ${patch.id}`);
      if (p.manifest.base !== undefined) touch(patch.registry, patch.id);
      reg(patch.registry).set(patch.id, next);
    }
    for (const [label, commands] of Object.entries(p.scripts.labels)) {
      if (foreign(label as Id) && !labels.has(label as Id)) throw new PackError(`${pid}: new label ${label} is outside the mod's namespace (${pid}:…)`);
      bind(pid, label as Id, { kind: 'ir', commands });
    }
  }

  for (const [name, records] of Object.entries(registries)) {
    for (const r of records.values()) {
      try {
        validate(name, r);
      } catch (e) {
        throw new PackError(`${name} ${r.id}: ${(e as Error).message}`);
      }
    }
  }
  return { order: ordered.map((p) => ({ id: p.manifest.id, version: p.manifest.version, name: p.manifest.name, ...(p.manifest.cosmetic ? { cosmetic: true as const } : {}), ...(p.manifest.addon ? { addon: true as const } : {}), ...(p.manifest.base !== undefined ? { base: p.manifest.base } : {}), ...(p.manifest.opens !== undefined ? { opens: p.manifest.opens } : {}) })), registries, labels, overrides };
}
