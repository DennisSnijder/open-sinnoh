/**
 * Vite plugin that serves pack folders to the app:
 *   GET /__opensinnoh/packs.json[?packs=a,b]  → { packs: PackData[] } (the named packs plus their dependencies; default all)
 *   GET /__opensinnoh/assets/<pack>/<path>    → a file inside that pack (AssetRef `<pack>:<path>`)
 *   GET /__opensinnoh/check?packs=a,b         → what `opensinnoh check` says is wrong with these packs (`problemsOf`), empty when
 *                                               nothing is: the game asks before it takes an edit, so a name that is
 *                                               not there is told at once and does not stop the game later
 * and sends the HMR custom event `opensinnoh:packs-changed` (`{ pack, file }`) when a pack file changes: the app
 * reloads the packs in place, where the player stands, at the next moment the game could be saved. The dev server
 * builds every pack's TypeScript scripts and Pokétch apps (`opensinnoh build`) when it starts, before it serves
 * packs.json, and again when a `scripts/**.ts` or `poketch/*.ts` changes (the write then sends the event). While a pack's
 * last build failed, packs.json is refused with the error (its scripts.ir is stale), and the event is sent all the same: the
 * game asks for the packs and shows the author why they did not load.
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import type { PackData } from '@opensinnoh/core';
import { hasScripts, writeScripts } from './build-command.ts';
import { checkPack } from './check.ts';
import { writePoketchApps } from './poketch-build.ts';
import { loadWorkspace } from './workspace.ts';

export const PACKS_CHANGED_EVENT = 'opensinnoh:packs-changed';
const TYPES: Record<string, string> = { '.json': 'application/json', '.gltf': 'model/gltf+json', '.png': 'image/png', '.ir': 'text/plain', '.bin': 'application/octet-stream' };

/** How many errors the game's notice names. */
const NAMED = 3;

/** The errors of `opensinnoh check` on a pack folder, in one line for the game's notice; empty when there are none. The pack is built already. */
export function problemsOf(dir: string, dependencies: Record<string, string> = {}): string {
  const errors = checkPack(dir, dependencies).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.location}: ${d.message}`);
  const more = errors.length - NAMED;
  return errors.slice(0, NAMED).join('; ') + (more > 0 ? `; and ${more} more (pnpm opensinnoh check lists them)` : '');
}

export function openSinnohPacksPlugin(packDirs: readonly string[], dependencies: Record<string, string> = {}): Plugin {
  const workspaces = () => packDirs.map((d) => loadWorkspace(d, dependencies));
  // Folders by pack id, resolved once: a workspace load parses every pack (~100 ms for Platinum), too slow
  // per asset request (each model is several). packs.json still re-reads, so pack edits show on reload.
  let packFolders: Map<string, string> | null = null;
  const dirs = () => (packFolders ??= new Map(workspaces().flatMap((w) => [...w.dirs])));

  const packsFor = (ids: string[] | null): PackData[] => {
    const all = new Map<string, PackData>();
    for (const w of workspaces()) for (const p of w.packs) all.set(p.manifest.id, p);
    if (!ids) return [...all.values()];
    const out = new Map<string, PackData>();
    const add = (id: string) => {
      const p = all.get(id);
      if (!p) throw new Error(`unknown pack ${id} (served: ${[...all.keys()].join(', ')})`);
      if (out.has(id)) return;
      for (const dep of [...Object.keys(p.manifest.dependencies), ...(p.manifest.base ? [p.manifest.base] : [])]) add(dep);
      out.set(id, p);
    };
    ids.forEach(add);
    return [...out.values()];
  };

  /** The dev server's script builds: the startup build of every pack with scripts, then the failed ones' errors. */
  interface Builds {
    /** Until the startup build is done (started by the first packs.json request or the server's listening). */
    startup(): Promise<void> | null;
    broken: Map<string, string>;
  }

  const serve = (server: Pick<ViteDevServer, 'middlewares'>, builds?: Builds) => {
    server.middlewares.use((req, res, next) => {
      const url = new URL(req.url ?? '/', 'http://local');
      try {
        if (url.pathname === '/__opensinnoh/packs.json') {
          const respond = () => {
            if (builds?.broken.size) {
              res.statusCode = 500;
              res.end([...builds.broken.values()].join('\n'));
              return;
            }
            const ids = url.searchParams.get('packs');
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ packs: packsFor(ids ? ids.split(',') : null) }));
          };
          const pending = builds?.startup();
          if (pending) pending.then(respond, next);
          else respond();
          return;
        }
        if (url.pathname === '/__opensinnoh/check') {
          const ids = (url.searchParams.get('packs') ?? '').split(',');
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(ids.flatMap((id) => (dirs().has(id) ? [problemsOf(dirs().get(id)!, dependencies)] : [])).filter(Boolean).join('; '));
          return;
        }
        const m = /^\/__opensinnoh\/assets\/([a-z][a-z0-9-]*)\/(.+)$/.exec(url.pathname);
        if (m) {
          const dir = dirs().get(m[1]!);
          const file = dir && resolve(dir, decodeURIComponent(m[2]!));
          if (!dir || !file || !file.startsWith(dir + sep) || !existsSync(file)) {
            res.statusCode = 404;
            res.end(`no asset ${m[1]}:${m[2]}`);
            return;
          }
          res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
          res.end(readFileSync(file));
          return;
        }
      } catch (e) {
        res.statusCode = 500;
        res.end((e as Error).message);
        return;
      }
      next();
    });
  };

  return {
    name: 'opensinnoh-packs',
    configurePreviewServer: serve,
    // A pack's files are this plugin's (the app reloads them in place): Vite neither reloads the page for them nor logs
    // one (a script's module is in the server's graph, loaded there to build it).
    hotUpdate({ file }) {
      if ([...dirs().values()].some((d) => file.startsWith(d + sep))) return [];
    },
    configureServer(server) {
      const broken = new Map<string, string>();
      // Loaded through Vite so edited modules and their imports are fresh. An error is logged and kept until the
      // pack builds again (packs.json is refused meanwhile); the old IR stays on disk.
      const changed = (pack: string, file: string) => server.ws.send({ type: 'custom', event: PACKS_CHANGED_EVENT, data: { pack, file } });
      /** `edited`: the pack and the script whose change asked for the build. */
      const build = (dir: string, verb: string, edited?: { pack: string; file: string }) => {
        server.moduleGraph.invalidateAll();
        return writeScripts(dir, (f) => server.ssrLoadModule(f)).then(
          (r) => {
            const mended = broken.delete(dir);
            server.config.logger.info(`opensinnoh: ${verb} ${r.file} (${r.labels} labels)`);
            // The file is as it was before the mistake: nothing is written that would send the event.
            if (edited && mended && !r.changed) changed(edited.pack, edited.file);
          },
          (e: Error) => {
            const message = `opensinnoh: build ${dir}: ${e.message}`;
            broken.set(dir, message);
            server.config.logger.error(message);
            if (edited) changed(edited.pack, edited.file);
          },
        );
      };
      // The Pokétch apps' `.js` (poketch-build.ts): a broken one is kept like a broken script build. Writing a `.js`
      // sends the event (the watcher sees the write).
      const buildApps = (dir: string, edited?: { pack: string; file: string }) => {
        try {
          const written = writePoketchApps(dir);
          for (const js of written) server.config.logger.info(`opensinnoh: built ${js}`);
          if (broken.delete(`${dir} poketch`) && edited && !written.length) changed(edited.pack, edited.file);
        } catch (e) {
          const message = `opensinnoh: build ${dir}: ${(e as Error).message}`;
          broken.set(`${dir} poketch`, message);
          server.config.logger.error(message);
          if (edited) changed(edited.pack, edited.file);
        }
      };
      let startup: Promise<void> | null | undefined;
      const start = () => {
        if (startup === undefined) {
          for (const dir of dirs().values()) buildApps(dir);
          const withScripts = [...dirs().values()].filter(hasScripts);
          // One at a time: each build invalidates the module graph.
          startup = withScripts.length ? withScripts.reduce((p, dir) => p.then(() => build(dir, 'built')), Promise.resolve()).then(() => void (startup = null)) : null;
        }
        return startup;
      };
      server.httpServer?.once('listening', () => void start());
      for (const dir of dirs().values()) server.watcher.add(dir);
      const onFile = (file: string) => {
        const [pack, dir] = [...dirs()].find(([, d]) => file.startsWith(d + sep)) ?? [];
        if (!pack || !dir) return;
        if (file.startsWith(join(dir, 'poketch') + sep) && file.endsWith('.ts')) return buildApps(dir, { pack, file });
        if (!(file.startsWith(join(dir, 'scripts') + sep) && file.endsWith('.ts'))) return changed(pack, file);
        return build(dir, 'rebuilt', { pack, file });
      };
      for (const event of ['change', 'add', 'unlink'] as const) server.watcher.on(event, onFile);
      serve(server, { startup: start, broken });
    },
  };
}
