/**
 * The ROM tests' cached imports (tests/rom.ts, tests/hgss-rom.ts) over HTTP, for the browser tests' server only: a spec's
 * page reads the imported files from here instead of from its own copy of all 16,000 in IndexedDB (tests/browser/seed.ts).
 *
 * `/__test-imports/<cache>/<import>/<file.v8>` is the import's size, `…/<file.v8>/<path>` one of its files (204: no such file).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import type { Plugin } from 'vite';
import { mimeOf } from '../packages/app/src/store.ts';

export const TEST_IMPORTS = '/__test-imports';
const CACHE = join(import.meta.dirname, '../.opensinnoh-cache');

export function testImports(): Plugin {
  const loaded = new Map<string, Map<string, Uint8Array>>();
  const load = (file: string) => {
    let files = loaded.get(file);
    if (!files) loaded.set(file, (files = new Map(deserialize(readFileSync(join(CACHE, file))) as [string, Uint8Array][])));
    return files;
  };
  return {
    name: 'opensinnoh-test-imports',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = new RegExp(`^${TEST_IMPORTS}/((?:tests|tests-hgss)/[\\w.+-]+/[\\w-]+\\.v8)(?:/(.+))?$`).exec(req.url ?? '');
        if (!m) return next();
        // Not kept by the browser: every context would write its own copy to disk again.
        res.setHeader('cache-control', 'no-store');
        try {
          const files = load(m[1]!);
          if (!m[2]) {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ files: files.size, bytes: [...files.values()].reduce((n, b) => n + b.byteLength, 0) }));
            return;
          }
          const path = decodeURIComponent(m[2]);
          const bytes = files.get(path);
          if (!bytes) res.statusCode = 204;
          else {
            res.setHeader('content-type', mimeOf(path));
            res.setHeader('content-length', bytes.byteLength);
          }
          res.end(bytes);
        } catch (e) {
          res.statusCode = 500;
          res.end((e as Error).message);
        }
      });
    },
  };
}
