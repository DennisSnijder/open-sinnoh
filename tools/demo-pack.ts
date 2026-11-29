/**
 * The demo (docs/deploying.md): an original base pack that a visitor without a ROM plays (the ROM page's "Play the
 * demo", the app's `?demo`). This Vite plugin ships its pack folder as static files of the build under `demo/<hash>/`,
 * in the pack folder layout (pack.json, data.json, scripts.ir, … and the asset files by their path in the pack, AssetRef
 * `<id>:<path>`), plus `files.json` (`{ "files": [...] }`: every path the folder has, so the app reads only the pack
 * files that exist and the service worker can cache all of them).
 * The hash is of every file's path and content, so a new demo is a new folder: nothing serves a stale one, and the
 * files are immutable (vercel.json). The app reads the folder from `import.meta.env.OPENSINNOH_DEMO`
 * (packages/app/src/pack-source.ts `staticSource`, which reads the pack as the dev server does); the service worker
 * (public/sw.js) caches it once played. The dev server serves the same paths from the pack folder (read on each
 * request, so edits show on reload).
 * Left out: the pack's tests (`replays/`), its TypeScript sources (`scripts/`, `*.ts`), `dev.json`, a README and dotfiles.
 * (Node loads this file as the Vite config's: it parses nothing with the engine's packages, which Node cannot strip.)
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, posix, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/** The demo's pack folder. Until packs/demo lands, the fixture stands in (same mechanism, same layout). */
export const DEMO_PACK_DIR = 'packs/fixture';
/** Where the demo's folder goes in the build. */
const OUT = 'demo';
export const FILE_LIST = 'files.json';
const TYPES: Record<string, string> = { '.json': 'application/json', '.gltf': 'model/gltf+json', '.png': 'image/png', '.ir': 'text/plain', '.bin': 'application/octet-stream', '.js': 'text/javascript' };

/** A file the game reads (`replays/`, `scripts/`, TypeScript, `dev.json`, a README and dotfiles are the author's). */
export function shipped(path: string): boolean {
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.')) || path.endsWith('.ts')) return false;
  if (parts.length === 1) return path !== FILE_LIST && path !== 'dev.json' && !/^readme/i.test(path);
  return parts[0] !== 'replays' && parts[0] !== 'scripts';
}

function filesUnder(root: string, dir = ''): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    return statSync(join(root, path)).isDirectory() ? filesUnder(root, path) : [path];
  });
}

export interface DemoBuild {
  /** `/demo/<hash>/`, as the app requests it. */
  root: string;
  /** Path in the folder → contents: the shipped files and files.json. */
  files: Map<string, string | Buffer>;
}

/** Everything the build ships for the demo in `dir`, and the folder it goes in. A mod is refused: the demo is a base game. */
export function demoBuild(dir: string): DemoBuild {
  const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as { id?: string; base?: string };
  if (manifest.base !== undefined) throw new Error(`${dir}: the demo must be a base pack, but ${manifest.id} is a mod of ${manifest.base}`);
  const paths = filesUnder(dir).filter(shipped).sort();
  const files = new Map<string, string | Buffer>(paths.map((p) => [p, readFileSync(join(dir, p))]));
  files.set(FILE_LIST, JSON.stringify({ files: paths }));
  const hash = createHash('sha1');
  for (const [path, body] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(path).update('\0').update(body).update('\0');
  return { root: `/${OUT}/${hash.digest('hex').slice(0, 12)}/`, files };
}

export function demoPack(packDir = DEMO_PACK_DIR): Plugin {
  const dir = resolve(import.meta.dirname, '..', packDir);
  let build: DemoBuild | null = null;
  const current = () => (build ??= demoBuild(dir));
  return {
    name: 'opensinnoh-demo',
    config: () => ({ define: { 'import.meta.env.OPENSINNOH_DEMO': JSON.stringify(current().root) } }),
    generateBundle() {
      const { root, files } = current();
      for (const [path, source] of files) this.emitFile({ type: 'asset', fileName: `${root.slice(1)}${path}`, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://local');
        const { root } = current();
        if (!url.pathname.startsWith(root)) return next();
        const path = decodeURIComponent(url.pathname.slice(root.length));
        try {
          if (path === FILE_LIST) {
            res.setHeader('content-type', 'application/json');
            res.end(demoBuild(dir).files.get(FILE_LIST));
            return;
          }
          const file = resolve(dir, path);
          if (!shipped(path) || !file.startsWith(dir + sep) || !existsSync(file)) {
            res.statusCode = 404;
            res.end(`the demo has no file ${posix.normalize(path)}`);
            return;
          }
          res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
          res.end(readFileSync(file));
        } catch (e) {
          res.statusCode = 500;
          res.end((e as Error).message);
        }
      });
    },
  };
}
