import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import app, { isolated } from './vite.config.ts';
import { openSinnohPacksPlugin } from './packages/cli/src/plugin.ts';
import { browserArtifacts } from './tools/browser-options.ts';
import { demoPack } from './tools/demo-pack.ts';
import { testImports } from './tools/test-imports.ts';
import { noisyCanvas } from './tests/browser/noise.ts';

/** Adds the specs' own upgrade steps (tests/browser/upgrade-steps.ts) to the app's lists, for the page and the import worker. */
function testUpgrades(): Plugin {
  const added: Record<string, string> = { 'import-upgrades.ts': 'UPGRADES.push(...TEST_UPGRADES)', 'import-steps.ts': 'Object.assign(STEPS, TEST_STEPS)' };
  return {
    name: 'opensinnoh-test-upgrades',
    enforce: 'pre',
    transform(code, id) {
      const [, file] = /\/packages\/app\/src\/([^/]+)$/.exec(id.replace(/\\/g, '/')) ?? [];
      const add = file && added[file];
      return add ? `${code}\nimport { TEST_UPGRADES, TEST_STEPS } from ${JSON.stringify(fileURLToPath(new URL('tests/browser/upgrade-steps.ts', import.meta.url)))};\n${add};\n` : null;
    },
  };
}

/** The isolation headers on a 304 too, which Vite's preview leaves out: WebKit then refuses a worker it had cached. */
const isolatedAlways: Plugin = {
  name: 'opensinnoh-isolated-always',
  configurePreviewServer(server) {
    server.middlewares.use((_req, res, next) => {
      for (const [name, value] of Object.entries(isolated)) res.setHeader(name, value);
      next();
    });
  },
};

/** `OPENSINNOH_TEST_NOISE=1`: every page of the run changes what a canvas reads back, as Brave does. */
const noise: Plugin = {
  name: 'opensinnoh-test-noise',
  transformIndexHtml: () => (process.env.OPENSINNOH_TEST_NOISE === '1' ? [{ tag: 'script', children: `(${noisyCanvas})()`, injectTo: 'head-prepend' }] : []),
};

// Browser-only entries replace source URLs used by renderer probes and ROM seeding. They share the
// app's built chunks, so tests exercise the same modules; none enter the public production build.
export default mergeConfig(app, defineConfig({
  plugins: [openSinnohPacksPlugin(['packs/fixture', 'packs/demo-mod', 'packs/demo']), demoPack(), testImports(), testUpgrades(), isolatedAlways, noise],
  worker: { plugins: () => [testUpgrades()] },
  // The app sees a dev build, as under the dev server: the dev-only hooks the specs use (the debug panel,
  // the recorder, the test report DSN) stay in, and the production service worker stays out unless a spec opts in
  // with `?sw` (the offline and update specs).
  define: { 'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false', 'import.meta.env.OPENSINNOH_SW': 'true' },
  build: {
    outDir: `${browserArtifacts()}/browser-build`,
    emptyOutDir: true,
    rolldownOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        app: 'index.html',
        '__test/three': fileURLToPath(import.meta.resolve('three')),
        '__test/cards': 'packages/render/src/cards.ts',
        '__test/texels': 'packages/render/src/bake/texels.ts',
        '__test/billboard': 'packages/render/src/billboard.ts',
        '__test/ceilings': 'packages/render/src/ceilings.ts',
        '__test/store': 'packages/app/src/store.ts',
        '__test/kept-rom': 'packages/app/src/kept-rom.ts',
        '__test/pack-source': 'packages/app/src/pack-source.ts',
        '__test/renderer': 'packages/render/src/renderer.ts',
        '__test/composite': 'packages/render/src/composite.ts',
        '__test/scene-light': 'packages/render/src/enhanced/scene-light.ts',
        '__test/distortion': 'packages/render/src/distortion/index.ts',
        '__test/replay': 'tests/browser/page-replay.ts',
        '__test/contracts': 'packages/contracts/src/index.ts',
        '__test/text': 'packages/text/src/index.ts',
        '__test/tint': 'packages/app/src/tint.ts',
        '__test/world': 'packages/world/src/index.ts',
        '__test/sandbox-worker': 'packages/sandbox/src/worker-engine.ts',
      },
      output: { entryFileNames: '[name].js' },
    },
  },
}));
