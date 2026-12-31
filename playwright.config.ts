import { defineConfig, devices } from '@playwright/test';
import { SOAK } from './tests/soak.ts';
import { browserExecutable } from './tools/browser.ts';
import { browserArtifacts, browserGlArgs, browserShard, machineBrowserWorkers } from './tools/browser-options.ts';

const SHARD = browserShard(process.argv) ?? process.env.OPENSINNOH_TEST_SHARD;
// Inherited by the preview build, PWA specs and timing reporter, including native --shard runs.
if (SHARD) process.env.OPENSINNOH_TEST_SHARD = SHARD;
const ARTIFACTS = browserArtifacts();
const PORT = Number(process.env.OPENSINNOH_TEST_PORT ?? (SHARD ? 4173 + Number(SHARD.split('-')[0]) : 4173));
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('OPENSINNOH_TEST_PORT must be a port (1–65535)');
// ROM specs with their own touch input or phone layout. The other ROM specs check scenes, effects and story that draw the
// same way on both, so they run on `desktop` only; OPENSINNOH_SOAK=1 runs them on the phone too.
const PHONE_ROM_SPECS = [
  'accessory-shop', 'battle-anim', 'battle-catch', 'battle-details', 'battle-portrait', 'battle-sheets', 'cart-export', 'cart-save', 'catch-lesson', 'contest-dance', 'contests', 'dex', 'fit', 'fly', 'frontier', 'game-corner',
  'heartgold-menus', 'look-questions', 'mail', 'map-edges', 'mart', 'menus', 'modern-menus', 'mods-update', 'monkey', 'mystery-gift', 'naming', 'options', 'phone', 'platinum', 'poketch', 'qol', 'safari', 'safe-area-scenes', 'scratch-off', 'seals', 'services', 'underground-base',
];
const DESKTOP_ONLY = new RegExp(`[\\\\/](?!(${PHONE_ROM_SPECS.join('|')})\\.)[^\\\\/]+\\.rom\\.spec\\.ts$`);
const LANDSCAPE_SPECS = /(safe-area-scenes|frontier)\.rom\.spec\.ts$/;
// The landing page (site/) is a separate static build on its own port; its spec sets its own viewports, so it runs once.
const SITE_PORT = Number(process.env.OPENSINNOH_SITE_PORT ?? PORT + 10);
const SITE_SPEC = /site\.spec\.ts$/;
process.env.OPENSINNOH_SITE_PORT = String(SITE_PORT); // read by site.spec.ts in the workers
// Opt-in: the same projects in Safari's engine (docs/browser-tests.md, "WebKit"). They keep their names, because the specs
// choose what to run by them; the phones report themselves as an iPhone. Needs `pnpm exec playwright install webkit`.
const WEBKIT = process.env.OPENSINNOH_TEST_WEBKIT === '1';
const IPHONE = WEBKIT ? { userAgent: devices['iPhone 14'].userAgent } : {};

export default defineConfig({
  testDir: './tests/browser',
  // With OPENSINNOH_NDS_ROM: the ROM import once per run, cached on disk across runs (tests/rom.ts).
  globalSetup: './tests/browser/setup.ts',
  // Independent fixture tests fill all workers; ROM specs with shared pages explicitly stay serial.
  fullyParallel: true,
  forbidOnly: true,
  workers: machineBrowserWorkers(),
  // Software GL on a machine shared with other runs: the 30 s default timed out phone UI tests mid-way.
  timeout: 60_000,
  reporter: [['list'], ['json', { outputFile: `${ARTIFACTS}/playwright.json` }], ['blob', { outputDir: `${ARTIFACTS}/blob-report` }], ...(process.env.OPENSINNOH_TIMING_DIR ? [['./tools/timing-playwright.ts'] as [string]] : [])],
  outputDir: `${ARTIFACTS}/playwright`,
  // English whatever the machine's language: without an imported game the app speaks the browser's (packages/app/src/strings).
  use: {
    baseURL: `http://127.0.0.1:${PORT}`, locale: 'en-US',
    ...(WEBKIT ? { browserName: 'webkit' as const } : { browserName: 'chromium' as const, launchOptions: { executablePath: browserExecutable(), args: [...browserGlArgs(process.env.OPENSINNOH_TEST_HARDWARE_GPU, process.platform), '--disable-audio-output'] } }),
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'phone', testIgnore: SOAK ? SITE_SPEC : [SITE_SPEC, DESKTOP_ONLY], use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, ...IPHONE } },
    // Menus, fit and options resize their page to the other desktop, phone and tablet sizes (tests/browser/viewports.ts).
    // Landscape phones cover the scenes with notch insets.
    { name: 'landscape', testMatch: LANDSCAPE_SPECS, use: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, ...IPHONE } },
    // The landing page as an iPhone sees it.
    ...(WEBKIT ? [{ name: 'site-webkit', testMatch: SITE_SPEC, use: { ...devices['iPhone 14'] } }] : []),
  ],
  webServer: [
    {
      command: `pnpm exec tsx tools/browser-server.ts ${PORT}`,
      timeout: 120_000,
      url: `http://127.0.0.1:${PORT}/__opensinnoh/packs.json`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec vite build --config site/vite.config.ts --logLevel warn && pnpm exec vite preview --config site/vite.config.ts --host 127.0.0.1 --port ${SITE_PORT} --strictPort`,
      timeout: 120_000,
      url: `http://127.0.0.1:${SITE_PORT}/`,
      reuseExistingServer: false,
    },
  ],
});
