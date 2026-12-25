/**
 * The mod of docs/modding-tutorial.md, made as its reader makes it: what `opensinnoh new` writes, then the page's own code blocks in
 * order (` ```json title="data.json" `: the whole file; `add`: its lists go to the ends of the file's; `replace="…"`: the
 * block takes the place of that text), and pictures of the sizes it asks for.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { encodePng } from '@opensinnoh/g3d';
import { Seq } from '../../packages/audio/src/writer.ts';
import { scaffold } from '../../packages/cli/src/new-command.ts';
import { CHECKOUT } from '../../packages/cli/src/workspace.ts';

const DOCS = join(import.meta.dirname, '../../docs');
const BLOCK = /^```(\w+) title="([^"]+)"(?: (add)| replace="([^"]+)")?\n(.*?)^```$/gms;

function put(dir: string, file: string, body: string | Uint8Array): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), body);
}

/** A picture of one colour with a clear border. */
function picture(width: number, height: number, [r, g, b]: readonly [number, number, number]): Uint8Array {
  const px = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (x % 32 > 3 && x % 32 < 28 && y % 32 > 3 && y % 32 < 28) px.set([r, g, b, 255], (y * width + x) * 4);
  return encodePng(width, height, px);
}

type Block = { file: string; add: boolean; replace?: string; body: string };

/** The code blocks of a page of docs/ that are files, in order. */
function blocksOf(page: string): Block[] {
  return [...readFileSync(join(DOCS, page), 'utf8').matchAll(BLOCK)].map(([, , file, add, replace, body]) => ({ file: file!, add: add !== undefined, ...(replace !== undefined ? { replace } : {}), body: body! }));
}

/** Writes `blocks` over the mod in `dir`, as their reader does. */
function apply(dir: string, blocks: Block[]): void {
  for (const b of blocks) {
    const at = join(dir, b.file);
    const was = () => readFileSync(at, 'utf8');
    if (b.replace !== undefined) {
      if (!was().includes(b.replace)) throw new Error(`${b.file} has no ${b.replace} to replace`);
      put(dir, b.file, was().replace(b.replace, b.body.trim()));
    } else if (b.add) {
      const [now, more] = [JSON.parse(was()) as object, JSON.parse(b.body) as object];
      const joined = Array.isArray(now) ? [...now, ...(more as unknown[])] : { ...now, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, [...((now as Record<string, unknown[]>)[k] ?? []), ...(v as unknown[])]])) };
      put(dir, b.file, JSON.stringify(joined, null, 2));
    } else put(dir, b.file, b.body);
  }
}

/** Adds the marked examples of docs/modding.md to the finished mod in `dir`, with the tune and the window they name. */
export function addGuideExamples(dir: string): void {
  apply(dir, blocksOf('modding.md'));
  put(dir, 'sound/club.sseq', new Seq().noteWait(false).program(0).volume(100).label('loop').note(60, 100, 44).wait(48).note(67, 100, 44).wait(48).jump('loop').build());
  put(dir, 'ui/window.png', picture(24, 24, [90, 60, 120]));
}

/** Writes the tutorial's `my-mod` to `dir`: all of it, or as it is after the blocks before the first `add` (part 2). */
export function writeTutorialMod(dir: string, part: 2 | 3 = 3): void {
  // Not built yet, as `new` would: a test process loads each script once.
  for (const [file, body] of scaffold('my-mod', 'platinum', relative(dir, CHECKOUT), 200)) put(dir, file, body);
  const blocks = blocksOf('modding-tutorial.md');
  apply(dir, part === 3 ? blocks : blocks.slice(0, blocks.findIndex((x) => x.add)));
  if (part === 2) return;
  put(dir, 'pokemon/glimlet.png', picture(160, 160, [230, 150, 40]));
  put(dir, 'pokemon/glimlet-shiny.png', picture(160, 160, [80, 160, 230]));
  put(dir, 'pokemon/glimlet-icon.png', picture(32, 64, [230, 150, 40]));
  put(dir, 'items/lamp-oil.png', picture(32, 32, [200, 180, 60]));
}
