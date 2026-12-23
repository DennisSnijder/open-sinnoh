/**
 * Where a run's CPU time goes, over every .cpuprofile in a folder:
 *   pnpm test --execArgv=--cpu-prof --execArgv=--cpu-prof-dir=<folder> && node tools/cpu-top.ts <folder> [rows] [name…]
 * `self` is time in the function itself, `total` with what it calls; each name adds who calls that function, by its time. Paths and names only, no data of the run.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Profile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[];
  samples: number[];
  timeDeltas: number[];
}

const [dir, rows = '40', ...asked] = process.argv.slice(2);
if (!dir) throw new Error('usage: node tools/cpu-top.ts <folder with .cpuprofile files> [rows] [name…]');
const root = join(import.meta.dirname, '..');
const self = new Map<string, number>();
const total = new Map<string, number>();
const callers = new Map(asked.map((name) => [name, new Map<string, number>()]));
const add = (map: Map<string, number>, key: string, us: number) => map.set(key, (map.get(key) ?? 0) + us);
let busy = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith('.cpuprofile'))) {
  const profile = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Profile;
  const names = new Map<number, string>();
  const parents = new Map<number, number>();
  const time = new Map<number, number>();
  for (const { id, callFrame, children } of profile.nodes) {
    const path = callFrame.url.startsWith('file:') ? relative(root, fileURLToPath(callFrame.url)) : callFrame.url;
    names.set(id, `${callFrame.functionName || '(anonymous)'} ${path.replace(/^.*node_modules\//, '')}:${callFrame.lineNumber + 1}`);
    for (const child of children ?? []) parents.set(child, id);
  }
  profile.samples.forEach((id, i) => time.set(id, (time.get(id) ?? 0) + profile.timeDeltas[i]!));
  for (const [id, us] of time) {
    const name = names.get(id)!;
    if (name.startsWith('(idle)') || name.startsWith('(root)')) continue;
    busy += us;
    add(self, name, us);
    const seen = new Set<string>();
    const counted = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parents.get(at)) {
      seen.add(names.get(at)!);
      const fn = names.get(at)!.split(' ')[0]!;
      const by = callers.get(fn);
      if (!by || counted.has(fn)) continue;
      counted.add(fn);
      add(by, names.get(parents.get(at) ?? at)!, us);
    }
    for (const caller of seen) add(total, caller, us);
  }
}

console.log(`busy ${(busy / 1e6).toFixed(1)} s`);
for (const [title, map] of [['self', self], ['total', total], ...[...callers].map(([name, by]) => [`callers of ${name}`, by] as const)] as const) {
  console.log(`\n${title}`);
  for (const [name, us] of [...map].sort((a, b) => b[1] - a[1]).slice(0, Number(rows))) console.log(`${(us / 1e6).toFixed(2).padStart(8)} s ${((us / busy) * 100).toFixed(1).padStart(5)} %  ${name}`);
}
