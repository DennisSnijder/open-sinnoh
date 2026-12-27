/** Keys given twice in one object of a JSON file: JSON keeps the last and drops the others without a word. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The JSON files a pack is read from (core readPackFolder). */
const FILES = ['pack.json', 'data.json', 'patches.json', 'remove.json'];

export interface RepeatedKey {
  /** Where the object holds the key: `zones[0].events.objects`. */
  path: string;
  /** The lines (from 1) it is on. */
  lines: number[];
}

/** The repeated keys of a JSON text that parses. */
export function repeatedKeys(text: string): RepeatedKey[] {
  interface Open {
    path: string;
    /** An object's keys with the lines they are on; null for a list. */
    keys: Map<string, number[]> | null;
    /** Where the next value goes: an object's key, a list's place. */
    at: string | number;
  }
  const out: RepeatedKey[] = [];
  const open: Open[] = [];
  let line = 1;
  const child = ({ path, keys, at }: Open) => (keys ? `${path}${path && '.'}${at}` : `${path}[${at}]`);
  for (const [token, isKey] of [...text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\],\n]/g)].map((m) => [m[1] ?? m[0], m[2]] as const)) {
    const top = open.at(-1);
    if (token === '\n') line++;
    else if (token === '{' || token === '[') open.push({ path: top ? child(top) : '', keys: token === '{' ? new Map() : null, at: 0 });
    else if (token === '}' || token === ']') {
      const { keys, path } = open.pop()!;
      for (const [key, lines] of keys ?? []) if (lines.length > 1) out.push({ path: `${path}${path && '.'}${key}`, lines });
    } else if (token === ',') {
      if (top && !top.keys) (top.at as number)++;
    } else if (isKey !== undefined) {
      const key = JSON.parse(token) as string;
      top!.at = key;
      top!.keys!.set(key, [...(top!.keys!.get(key) ?? []), line]);
      line += isKey.split('\n').length - 1;
    }
  }
  return out;
}

/** The repeated keys of a pack folder's files, by file. A file that does not parse has none: loading the pack names it. */
export function repeatedKeysOf(dir: string): (RepeatedKey & { file: string })[] {
  return FILES.flatMap((file) => {
    if (!existsSync(join(dir, file))) return [];
    const text = readFileSync(join(dir, file), 'utf8');
    try {
      JSON.parse(text);
    } catch {
      return [];
    }
    return repeatedKeys(text).map((k) => ({ file, ...k }));
  });
}
