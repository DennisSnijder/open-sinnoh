/** The game's dev server for a film, and what a plain dev server lacks: the browser-test build's modules and the test import's files. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import type { BrowserContext } from '@playwright/test';
import { createServer } from 'vite';
import { REPO_ROOT } from '../../packages/cli/src/browser.ts';
import { openSinnohPacksPlugin } from '../../packages/cli/src/plugin.ts';

const HOST = '127.0.0.1';
const PACKS = '/__opensinnoh/packs.json';

/** The server on `port` when one runs there (`pnpm dev --port <n>` in this checkout), else a new one, on a free port by default. */
export async function openServer(packDirs: string[], port?: number): Promise<{ url: string; close(): Promise<void> }> {
  if (port !== undefined) {
    const url = `http://${HOST}:${port}`;
    const running = await fetch(url + PACKS).catch(() => null);
    if (running && !running.ok) throw new Error(`--port ${port}: what runs there is not OpenSinnoh's dev server (${PACKS}: ${running.status})`);
    if (running) return { url, close: async () => {} };
  }
  // Nothing reloads the page while it is filmed.
  const server = await createServer({ root: REPO_ROOT, plugins: [openSinnohPacksPlugin(packDirs)], server: { host: HOST, port: port ?? 0, strictPort: port !== undefined, hmr: false, watch: null }, logLevel: 'error' });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('vite: no server port');
  return { url: `http://${HOST}:${address.port}`, close: () => server.close() };
}

/** The modules tests/browser/seed.ts and replay.ts load by their name in the browser-test build (vite.browser.config.ts). */
const MODULES: Record<string, string> = { 'store.js': '/packages/app/src/store.ts', 'replay.js': '/tests/browser/page-replay.ts' };
const imports = new Map<string, Map<string, Uint8Array>>();

export async function serveTestFiles(context: BrowserContext): Promise<void> {
  await context.route('**/__test/*.js', (route) => {
    const module = MODULES[new URL(route.request().url()).pathname.slice('/__test/'.length)];
    return module ? route.fulfill({ contentType: 'text/javascript', body: `export * from '${module}';` }) : route.fulfill({ status: 404 });
  });
  // As tools/test-imports.ts answers on the browser tests' server.
  await context.route('**/__test-imports/**', (route) => {
    const [, file, path] = /^\/__test-imports\/((?:tests|tests-hgss)\/[\w.+-]+\/[\w-]+\.v8)(?:\/(.+))?$/.exec(new URL(route.request().url()).pathname)!;
    let files = imports.get(file!);
    if (!files) imports.set(file!, (files = new Map(deserialize(readFileSync(join(REPO_ROOT, '.opensinnoh-cache', file!))) as [string, Uint8Array][])));
    if (!path) return route.fulfill({ json: { files: files.size, bytes: [...files.values()].reduce((n, b) => n + b.byteLength, 0) } });
    const bytes = files.get(decodeURIComponent(path));
    return bytes ? route.fulfill({ headers: { 'content-length': String(bytes.byteLength) }, body: Buffer.from(bytes) }) : route.fulfill({ status: 204 });
  });
}
