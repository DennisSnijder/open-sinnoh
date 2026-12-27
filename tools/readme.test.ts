/** tools/README.md names every tool: a new one gets its line. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('tools/README.md has every tool, and none that is gone', () => {
  const named = new Set([...readFileSync(join(import.meta.dirname, 'README.md'), 'utf8').matchAll(/^\| (.+?) \|/gm)].flatMap((row) => [...row[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)));
  const files = (dir: string) => readdirSync(join(import.meta.dirname, dir), { withFileTypes: true }).filter((f) => !/\.test\.ts$|^README\.md$|^\./.test(f.name));
  const there = files('').flatMap((f) => (f.name === 'replays' ? files('replays').map((r) => r.name) : [f.isDirectory() ? `${f.name}/` : f.name]));
  expect([...named].sort()).toEqual(there.sort());
});
