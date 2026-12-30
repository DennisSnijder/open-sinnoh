/**
 * OpenSinnoh's own words are one table per language and place, each in a file of its own (docs/translating.md), all of the
 * English one's shape. A language whose words are still being translated has a `Partly` table: what it lacks is said in
 * English (`orEnglish`, the only fallback there is), and `untranslated` lists it. A finished one has the whole type.
 */

/** Any part of a table: a message with slots and a list are whole or not there. */
export type Partly<T> = T extends ((...args: never[]) => unknown) | readonly unknown[] ? T : T extends object ? { readonly [K in keyof T]?: Partly<T[K]> } : T;

const isTable = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `words`, in English where it has none. */
export function orEnglish<T extends object>(english: T, words: Partly<NoInfer<T>>): T {
  const own = words as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(english).map(([key, en]) => {
      const mine = own[key];
      return [key, mine === undefined ? en : isTable(en) ? orEnglish(en, mine as object) : mine];
    }),
  ) as T;
}

/** The entries `words` has no translation for, by their path (a list counts once). */
export function untranslated<T extends object>(english: T, words: Partly<NoInfer<T>>, path = ''): string[] {
  const own = words as Record<string, unknown>;
  return Object.entries(english).flatMap(([key, en]) => {
    const [at, mine] = [path ? `${path}.${key}` : key, own[key]];
    if (isTable(en)) return untranslated(en, (mine ?? {}) as object, at);
    return mine === undefined ? [at] : [];
  });
}
