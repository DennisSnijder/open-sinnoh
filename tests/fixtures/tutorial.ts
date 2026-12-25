/**
 * The mod of docs/modding-tutorial.md, made as its reader makes it: what `opensinnoh new` writes, then the page's own code blocks in
 * order (` ```json title="data.json" `: the whole file; `add`: its lists go to the ends of the file's; `replace="…"`: the
 * block takes the place of that text), and pictures of the sizes it asks for.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { encodePng } from '@opensinnoh/g3d';
import { scaffold } from '../../packages/cli/src/new-command.ts';
import { CHECKOUT } from '../../packages/cli/src/workspace.ts';

const PAGE = join(import.meta.dirname, '../../docs/modding-tutorial.md');
const BLOCK = /^```(\w+) title="([^"]+)"(?: (add)| replace="([^"]+)")?\n(.*?)^```$/gms;

/** A picture of one colour with a clear border. */
function picture(width: number, height: number, [r, g, b]: readonly [number, number, number]): Uint8Array {
  const px = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (x % 32 > 3 && x % 32 < 28 && y % 32 > 3 && y % 32 < 28) px.set([r, g, b, 255], (y * width + x) * 4);
  return encodePng(width, height, px);
}

/** The page's code blocks for files, in order. */
export function tutorialBlocks(): { file: string; add: boolean; replace?: string; body: string }[] {
  return [...readFileSync(PAGE, 'utf8').matchAll(BLOCK)].map(([, , file, add, replace, body]) => ({ file: file!, add: add !== undefined, ...(replace !== undefined ? { replace } : {}), body: body! }));
}

/** Writes the page's `my-mod` to `dir`: all of it, or as it is after the blocks before the first `add` (part 2). */
export function writeTutorialMod(dir: string, part: 2 | 3 = 3): void {
  const put = (file: string, body: string | Uint8Array) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), body);
  };
  // Not built yet, as `new` would: a test process loads each script once.
  for (const [file, body] of scaffold('my-mod', 'platinum', relative(dir, CHECKOUT), 200)) put(file, body);
  const blocks = tutorialBlocks();
  for (const b of part === 3 ? blocks : blocks.slice(0, blocks.findIndex((x) => x.add))) {
    const was = () => readFileSync(join(dir, b.file), 'utf8');
    if (b.replace !== undefined) {
      if (!was().includes(b.replace)) throw new Error(`${b.file} has no ${b.replace} to replace`);
      put(b.file, was().replace(b.replace, b.body.trim()));
    } else if (b.add) {
      const [now, more] = [JSON.parse(was()) as object, JSON.parse(b.body) as object];
      const joined = Array.isArray(now) ? [...now, ...(more as unknown[])] : { ...now, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, [...((now as Record<string, unknown[]>)[k] ?? []), ...(v as unknown[])]])) };
      put(b.file, JSON.stringify(joined, null, 2));
    } else put(b.file, b.body);
  }
  if (part === 2) return;
  put('pokemon/glimlet.png', picture(160, 160, [230, 150, 40]));
  put('pokemon/glimlet-shiny.png', picture(160, 160, [80, 160, 230]));
  put('pokemon/glimlet-icon.png', picture(32, 64, [230, 150, 40]));
  put('items/lamp-oil.png', picture(32, 32, [200, 180, 60]));
}
