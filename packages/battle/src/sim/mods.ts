/**
 * What mods bring to the battle (docs/modding.md, "Species, moves, abilities and types"): records of their own, and the
 * fields they change of the game's. `baseRecord` tells both from the game's own data, whose battles stay as they were.
 * What the sim cannot do of it is a `BattleGap`.
 */
import { Dex, toID, type ActiveMove, type Battle, type Pokemon } from '@pkmn/sim';
import { baseRecord, nsOf, type Id } from '@opensinnoh/core';
import type { Move, PokemonType, Registries } from '@opensinnoh/contracts';

/** Something a record asks for that the battle does not do: logged as a stub, listed by `battleGaps`. */
export interface BattleGap {
  registry: 'moves' | 'abilities' | 'items' | 'types';
  id: Id;
  message: string;
}

/** The namespaces of the base games imported from a ROM: everything of theirs that battles must map to the sim. */
export const ROM_NAMESPACES = new Set(['platinum', 'heartgold']);

/** Strips the namespace and a decomp prefix: `platinum:MOVE_TACKLE` → `TACKLE`. */
export const bare = (id: Id, prefix: string) => {
  const name = id.slice(id.indexOf(':') + 1);
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
};

/** A mod changed this field of one of the game's records. */
export function changed<T extends { id: Id }>(records: ReadonlyMap<Id, T>, record: T, field: keyof T): boolean {
  const base = baseRecord(records, record.id);
  return base !== undefined && base !== record && JSON.stringify(base[field]) !== JSON.stringify(record[field]);
}

/** A mod's own record, or one of the game's that a mod changed. */
export const modded = <T extends { id: Id }>(records: ReadonlyMap<Id, T>, id: Id): boolean => baseRecord(records, id) !== records.get(id);

const BATTLE_RECORDS = ['species', 'moves', 'abilities', 'items', 'types'] as const;
const withMods = new WeakMap<Registries['moves'], boolean>();
/** Some record that battles use is not as a ROM has it, so by its name it may be a later game's. */
export function hasMods(reg: Registries): boolean {
  let found = withMods.get(reg.moves);
  if (found === undefined) {
    found = BATTLE_RECORDS.some((kind) => {
      const records = reg[kind] as ReadonlyMap<Id, { id: Id }>;
      return [...records.keys()].some((id) => !ROM_NAMESPACES.has(nsOf(id)) || modded(records, id));
    });
    withMods.set(reg.moves, found);
  }
  return found;
}

// ---------------------------------------------------------------- types

const typeNames = new WeakMap<Registries['types'], ReadonlyMap<Id, string>>();

/** Each type's name in the sim: its own by decomp name (later games' too), else, for a mod's type, one made of its id. */
export function simTypes(types: Registries['types']): ReadonlyMap<Id, string> {
  let names = typeNames.get(types);
  if (names) return names;
  const out = new Map<Id, string>();
  const taken = new Set<string>();
  for (const { id } of types.values()) {
    const known = Dex.forGen(4).types.get(toID(bare(id, 'TYPE_')));
    let name = bare(id, 'TYPE_') === 'MYSTERY' ? '???' : known.exists ? known.name : null;
    if (name === null || taken.has(name)) {
      if (ROM_NAMESPACES.has(nsOf(id))) throw new Error(`battle: type ${id} has no sim type`);
      const own = toID(id);
      name = own[0]!.toUpperCase() + own.slice(1);
    }
    taken.add(name);
    out.set(id, name);
  }
  typeNames.set(types, (names = out));
  return names;
}

const DAMAGE_TAKEN = { 20: 1, 5: 2, 0: 3 } as const;

/** The sim's type chart with the rows of the types a mod added or changed, as their records have them; undefined: none. */
export function typeChart(types: Registries['types'], gaps: BattleGap[]): Record<string, unknown> | undefined {
  const names = simTypes(types);
  const rows = [...types.values()].filter((t) => !baseRecord(types, t.id) || changed(types, t, 'matchups'));
  if (!rows.length) return undefined;
  const matchup = (attacking: PokemonType, defending: Id) => attacking.matchups.find((m) => m.type === defending);
  for (const t of rows) {
    const lifted = t.matchups.find((m) => m.foresight && !(['NORMAL', 'FIGHTING'].includes(bare(t.id, 'TYPE_')) && bare(m.type, 'TYPE_') === 'GHOST'));
    if (lifted) gaps.push({ registry: 'types', id: t.id, message: `Foresight and Scrappy lift only Normal's and Fighting's immunity to Ghost, not this one to ${lifted.type}` });
  }
  return Object.fromEntries(
    [...types.keys()].filter((id) => names.get(id) !== '???').map((id) => {
      const name = names.get(id)!;
      const damageTaken: Record<string, number> = { ...Dex.forGen(4).types.get(name).damageTaken };
      // Against a mod's own type every row is the records'.
      for (const row of baseRecord(types, id) ? rows : types.values()) {
        const m = matchup(row, id);
        damageTaken[names.get(row.id)!] = m ? DAMAGE_TAKEN[m.multiplier] : 0;
      }
      return [toID(name), { inherit: true, isNonstandard: null, damageTaken }];
    }),
  );
}

// ---------------------------------------------------------------- moves

type SimMove = Record<string, unknown> & { flags?: Record<string, number>; secondary?: object | null; secondaries?: object[] };

/** Decomp RANGE_* → Showdown targets. */
const TARGETS: Record<string, string> = {
  SINGLE_TARGET: 'normal',
  SINGLE_TARGET_SPECIAL: 'normal',
  SINGLE_TARGET_ME_FIRST: 'normal',
  ALL_ADJACENT: 'allAdjacent',
  ADJACENT_OPPONENTS: 'allAdjacentFoes',
  RANDOM_OPPONENT: 'randomNormal',
  USER: 'self',
  USER_SIDE: 'allySide',
  OPPONENT_SIDE: 'foeSide',
  FIELD: 'all',
  ALLY: 'adjacentAlly',
  USER_OR_ALLY: 'adjacentAllyOrSelf',
};

/** Decomp MOVE_FLAG_* → the sim's. TRIGGERS_KINGS_ROCK is the item's (`kingsRock`); the HIDES_* flags only change the picture. */
const FLAGS: Record<string, string> = { MAKES_CONTACT: 'contact', CAN_PROTECT: 'protect', CAN_MAGIC_COAT: 'reflectable', CAN_SNATCH: 'snatch', CAN_MIRROR_MOVE: 'mirror' };
const OTHER_FLAGS = new Set(['TRIGGERS_KINGS_ROCK', 'HIDES_HP_GAUGES', 'HIDES_SHADOWS']);
/** The sim's flags of a move itself, not of its effect (Soundproof's and Iron Fist's lists, on the DS by move). */
const MOVE_OWN_FLAGS = new Set(['sound', 'punch', 'bite', 'powder', 'slicing', 'bullet', 'pulse', 'wind', 'dance', 'distance', ...Object.values(FLAGS)]);

/** The fixture's own effect names (its moves are no ROM's). */
const STAT_EFFECTS: Record<string, [self: boolean, stat: string, stages: number]> = {
  LOWER_ATTACK: [false, 'atk', -1],
  LOWER_DEFENSE: [false, 'def', -1],
  LOWER_SPEED: [false, 'spe', -1],
  LOWER_ACCURACY: [false, 'accuracy', -1],
  RAISE_ATTACK: [true, 'atk', 1],
  RAISE_DEFENSE: [true, 'def', 1],
  RAISE_SPEED: [true, 'spe', 1],
};

/** Effects that look for their own move in the user's list. */
const OWN_MOVE_EFFECTS = new Set(['LEARN_MOVE_PERMANENT', 'COPY_MOVE_FOR_BATTLE']);

const effectOf = (m: Move) => bare(m.effect, 'BATTLE_EFFECT_');

/** The fields a record always decides: the ROM keeps power 0 or 1 for moves whose power the battle computes, which the sim's callbacks own. */
export const numbersOf = (m: Move, types: ReadonlyMap<Id, string>) => ({
  ...(m.power > 1 ? { basePower: m.power } : {}),
  accuracy: m.accuracy === 0 ? true : m.accuracy,
  pp: m.pp,
  priority: m.priority,
  type: types.get(m.type)!,
});

const categoryOf = (m: Move) => (m.category === 'physical' ? 'Physical' : m.category === 'special' ? 'Special' : 'Status');

/** The secondary effect with another chance: none at 0. */
function withChance(data: SimMove, chance: number): Partial<SimMove> {
  if (!chance) return { secondary: null, secondaries: undefined };
  return { ...(data.secondary ? { secondary: { ...data.secondary, chance } } : {}), ...(data.secondaries ? { secondaries: data.secondaries.map((s) => ({ ...s, chance })) } : {}) };
}

/** A move with no behaviour to borrow: a plain hit, or one of the fixture's stat effects. */
export function plainMove(m: Move, types: ReadonlyMap<Id, string>, gaps: BattleGap[]): SimMove {
  const out: SimMove = {
    name: m.name,
    category: categoryOf(m),
    basePower: m.power,
    target: TARGETS[m.target] ?? 'normal',
    flags: { protect: 1, ...(m.flags.includes('MAKES_CONTACT') ? { contact: 1 } : {}) },
    ...numbersOf(m, types),
  };
  const stat = STAT_EFFECTS[effectOf(m)];
  if (stat) {
    const [self, key, n] = stat;
    if (self) Object.assign(out, { self: { boosts: { [key]: n } }, target: 'self' });
    else out.boosts = { [key]: n };
  } else if (effectOf(m) !== 'HIT') gaps.push({ registry: 'moves', id: m.id, message: `no move of the game has the effect ${m.effect}: this one only deals damage` });
  return out;
}

export interface ModMoves {
  /** The sim's data of a mod's own move: the behaviour of the game's move with its effect (or of `later`, a sim move by name), its record's fields. */
  own(m: Move, id: string, later?: string): SimMove;
  /** The sim's data of one of the game's moves, or a later game's (`simId`), with what a mod's record says of it. */
  changed(m: Move, simId: string): SimMove;
  /** Sim moves that do as another one does → that one. */
  behaves: ReadonlyMap<string, string>;
  /** Sim moves whose record decides whether King's Rock and Razor Fang work with them. */
  kingsRock: ReadonlyMap<string, boolean>;
}

/**
 * `game`: the game's own moves by sim id. `patches`: the sim's data written over gen 4's so far (the DS's way of each
 * move), which a borrowed behaviour includes.
 */
export function modMoves(moves: Registries['moves'], game: ReadonlyMap<string, Id>, patches: (id: string) => object | undefined, types: ReadonlyMap<Id, string>, gaps: BattleGap[]): ModMoves {
  const parent = (Dex.forGen(4) as unknown as { data: { Moves: Record<string, SimMove> } }).data.Moves;
  const raw = (id: string): SimMove => {
    const patch = (patches(id) ?? {}) as SimMove & { condition?: { inherit?: true } };
    const out: SimMove = { ...parent[id], ...patch };
    delete out.inherit;
    if (patch.condition?.inherit) {
      const condition: Record<string, unknown> = { ...(parent[id]!.condition as object), ...patch.condition };
      delete condition.inherit;
      out.condition = condition;
    }
    return out;
  };
  let effects: Map<string, { id: string; move: Move }[]> | undefined;
  /** The game's own moves with this effect. */
  const withEffect = (effect: string) => {
    if (!effects) {
      effects = new Map();
      for (const [id, pack] of game) {
        const move = baseRecord(moves, pack)!;
        const same = effects.get(effectOf(move));
        if (same) same.push({ id, move });
        else effects.set(effectOf(move), [{ id, move }]);
      }
    }
    return effects.get(effect);
  };
  const behaves = new Map<string, string>();
  const kingsRock = new Map<string, boolean>();
  const gap = (m: Move, message: string) => gaps.push({ registry: 'moves', id: m.id, message });

  /** The game's move with the same effect that is most like `m`. */
  const lender = (m: Move) => {
    const like = (x: Move) => (x.target === m.target ? 8 : 0) + (x.category === m.category ? 4 : 0) + (x.type === m.type ? 2 : 0) + (x.effectChance === m.effectChance ? 1 : 0);
    return withEffect(effectOf(m))?.reduce((a, b) => (like(b.move) > like(a.move) ? b : a));
  };
  const target = (m: Move) => {
    if (!TARGETS[m.target]) gap(m, `the battle has no target ${m.target}: it is aimed at one Pokémon`);
    return TARGETS[m.target] ?? 'normal';
  };
  const recordFlags = (m: Move, id: string, base?: Move) => {
    const out: Record<string, number | undefined> = {};
    for (const [flag, sim] of Object.entries(FLAGS)) if (!base || base.flags.includes(flag) !== m.flags.includes(flag)) out[sim] = m.flags.includes(flag) ? 1 : undefined;
    const kings = m.flags.includes('TRIGGERS_KINGS_ROCK');
    if (!base || base.flags.includes('TRIGGERS_KINGS_ROCK') !== kings) kingsRock.set(id, kings);
    for (const flag of m.flags) if (!FLAGS[flag] && !OTHER_FLAGS.has(flag)) gap(m, `the battle has no move flag ${flag}`);
    return out;
  };
  const chance = (m: Move, data: SimMove, had: number): Partial<SimMove> => {
    if (m.effectChance === had) return {};
    if (data.secondary || data.secondaries) return withChance(data, m.effectChance);
    if (had) gap(m, `the chance of the effect ${m.effect} is always the game's`);
    return {};
  };

  const own = (m: Move, id: string, later?: string): SimMove => {
    const lent = later ? undefined : lender(m);
    const from = later ?? lent?.id;
    if (!from) return { ...plainMove(m, types, gaps), flags: recordFlags(m, id) as Record<string, number>, target: STAT_EFFECTS[effectOf(m)]?.[0] ? 'self' : target(m), name: id };
    if (OWN_MOVE_EFFECTS.has(effectOf(m)) && !later) gap(m, `the effect ${m.effect} works for the game's own move only: this one fails`);
    behaves.set(id, from);
    const data = raw(from);
    for (const key of ['num', 'desc', 'shortDesc', 'isNonstandard', 'gen', 'realMove']) delete data[key];
    const group = later ? [data.flags ?? {}] : withEffect(effectOf(m))!.map((x) => raw(x.id).flags ?? {});
    const shared = Object.keys(group[0]!).filter((f) => !MOVE_OWN_FLAGS.has(f) && group.every((flags) => flags[f]));
    return {
      ...data,
      ...numbersOf(m, types),
      ...(lent && lent.move.power !== m.power ? { basePower: m.power } : {}),
      ...chance(m, data, lent ? lent.move.effectChance : m.effectChance),
      name: id,
      category: categoryOf(m),
      target: lent && lent.move.target !== m.target ? target(m) : data.target,
      flags: { ...Object.fromEntries(shared.map((f) => [f, 1])), ...recordFlags(m, id) } as Record<string, number>,
    };
  };

  return {
    own,
    behaves,
    kingsRock,
    changed(m, simId) {
      const base = baseRecord(moves, m.id);
      const patch = patches(simId) as SimMove;
      if (!base) {
        // A later game's move by its name: the sim knows what it does; the record has the rest.
        const sim = raw(simId);
        const same = (t: unknown) => (t === 'any' || t === 'scripted' ? 'normal' : t);
        const secondary = Boolean(sim.secondary || sim.secondaries);
        return {
          ...patch,
          category: categoryOf(m),
          ...(same(sim.target) === target(m) ? {} : { target: target(m) }),
          flags: { ...sim.flags, ...recordFlags(m, simId) } as Record<string, number>,
          ...(secondary && m.effectChance ? withChance(sim, m.effectChance) : {}),
        };
      }
      if (effectOf(base) !== effectOf(m)) {
        if (lender(m) || effectOf(m) === 'HIT') return { ...own(m, simId), num: parent[simId]!.num, name: parent[simId]!.name };
        gap(m, `no move of the game has the effect ${m.effect}: this one does what it did`);
      }
      const sim = raw(simId);
      return {
        ...patch,
        ...(m.power !== base.power ? { basePower: m.power } : {}),
        ...(m.category !== base.category ? { category: categoryOf(m) } : {}),
        ...(m.target !== base.target ? { target: target(m) } : {}),
        flags: { ...sim.flags, ...recordFlags(m, simId, base) } as Record<string, number>,
        ...chance(m, sim, base.effectChance),
      };
    },
  };
}

/** Runs a step in which the sim asks for a move by its id (Earthquake hits a digger, Explosion halves Defense) with the id of the one a mod's move behaves like. */
export function asLender<T>(behaves: ReadonlyMap<string, string>, move: { id?: string }, run: () => T): T {
  const { id } = move;
  const like = id && behaves.get(id);
  if (!like) return run();
  move.id = like;
  try {
    return run();
  } finally {
    move.id = id;
  }
}

/** The conditions that keep a Pokémon on one move by its id (Rollout, Uproar, Bide): on the mod's move that borrowed them. */
export function lentLocks(behaves: ReadonlyMap<string, string>): Record<string, { condition: object }> {
  const locking = [...new Set(behaves.values())].filter((id) => typeof (Dex.forGen(4).moves.get(id).condition as { onLockMove?: unknown } | undefined)?.onLockMove === 'string');
  return Object.fromEntries(locking.map((id) => [id, { condition: { onLockMove: (p: Pokemon) => [p.lastMove?.id ?? '', ...p.moves].find((x) => x === id || behaves.get(x) === id) ?? id } }]));
}

/** King's Rock and Razor Fang by the records of the moves mods touched; the sim lists the game's own by id. */
export function kingsRockItems(kingsRock: ReadonlyMap<string, boolean>): Record<string, unknown> {
  if (!kingsRock.size) return {};
  return Object.fromEntries(['kingsrock', 'razorfang'].map((id) => {
    const parent = (Dex.forGen(4).items.get(id) as unknown as { onModifyMove: (this: Battle, move: ActiveMove) => void }).onModifyMove;
    return [id, {
      inherit: true,
      onModifyMove(this: Battle, move: ActiveMove) {
        const works = kingsRock.get(move.id);
        if (works === undefined) parent.call(this, move);
        else if (works) (move.secondaries ??= []).push({ chance: 10, volatileStatus: 'flinch' });
      },
    }];
  }));
}
