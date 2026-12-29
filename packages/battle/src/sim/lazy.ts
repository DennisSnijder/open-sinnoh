/**
 * Tables whose entries are made when a battle first asks for them. The sim's data has about 5,000 entries, and a battle
 * reads some fifty of them, so neither its own tables (tables.ts) nor the packs' (dex.ts) are built ahead.
 */

export type Table<T = object> = Record<string, T>;

/**
 * Reads like the plain object the sim takes it for: the ids `has` knows, listed in `keys`' order, each entry made once, by
 * `make`. Listing the entries (`for in`, `Object.keys`) makes them all; `in` and `Reflect.ownKeys` make none.
 */
export function lazyTable<T>(has: (id: string) => boolean, keys: () => string[], make: (id: string) => T): Table<T> {
  const entry = (made: Table<T>, id: string | symbol) => {
    if (typeof id === 'string' && !Object.hasOwn(made, id) && has(id)) made[id] = make(id);
    return made;
  };
  return new Proxy({} as Table<T>, {
    has: (made, id) => (typeof id === 'string' && has(id)) || id in made,
    get: (made, id) => entry(made, id)[id as string],
    getOwnPropertyDescriptor: (made, id) => Reflect.getOwnPropertyDescriptor(entry(made, id), id),
    ownKeys: keys,
  });
}

type Entry = { inherit?: true; condition?: { inherit?: true } };

/** A patch over the entry it inherits from, as the sim's `loadData` joins them. */
export function joined(parent: object | undefined, patch: object): object {
  const { inherit, ...own } = patch as Entry;
  if (!inherit || !parent) return patch;
  if (own.condition?.inherit) {
    const condition: Entry['condition'] = { ...(parent as Entry).condition, ...own.condition };
    delete condition.inherit;
    own.condition = condition;
  }
  return { ...parent, ...own };
}

/** `parent` with patches over it: `keys` (all that `patch` knows) first, then the parent's other entries, which stay the parent's own objects. */
export function patchedTable(parent: Table, keys: () => Iterable<string>, patch: (id: string) => object | undefined): Table {
  let own: Set<string> | undefined;
  const patched = () => (own ??= new Set(keys()));
  return lazyTable(
    (id) => Object.hasOwn(parent, id) || patched().has(id),
    () => [...new Set([...patched(), ...(Reflect.ownKeys(parent) as string[])])],
    (id) => {
      const from = Object.hasOwn(parent, id) ? parent[id] : undefined;
      const over = patch(id);
      return over ? joined(from, over) : from!;
    },
  );
}
