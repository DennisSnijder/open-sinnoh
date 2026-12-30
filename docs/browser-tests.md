# Browser runner

Use Node 24, `pnpm install --frozen-lockfile`, and an installed Chromium
(`OPENSINNOH_BROWSER_EXECUTABLE` overrides discovery). Run:

```sh
OPENSINNOH_NDS_ROM="$PWD/Pokemon - Platinum Version (USA).nds" pnpm test:browser
OPENSINNOH_TEST_WORKERS=2 pnpm test:browser tests/browser/debug.spec.ts
pnpm test:browser:changed --list
```

On Windows, Chromium is found in `%LOCALAPPDATA%\ms-playwright`. Check the repo out with LF line endings
(`git config core.autocrlf false` before checking out): several specs read the replay files line by line. On many
cores, set `OPENSINNOH_TEST_WORKERS` (8 on a 24-core machine): the default starts more software-GL browsers than the
CPU can draw for, and specs time out.

Projects: `desktop` runs every spec; `phone` runs the no-ROM specs and the ROM specs with their own touch input or phone
layout (`PHONE_ROM_SPECS` in `playwright.config.ts`: add a spec there when it has either); `landscape` runs the notch
scenes and the Frontier. `OPENSINNOH_SOAK=1` runs every ROM spec on the phone too. Specs that must fit every screen
resize their page with `onEveryScreen` (`tests/browser/viewports.ts`) instead of running in a project per size.

Without `OPENSINNOH_NDS_ROM`, ROM specs skip. `tools/browser-server.ts` builds once
with `vite.browser.config.ts`, then serves static Vite preview files and fixture
pack endpoints. It already did this before the runner tuning. The browser-only
config keeps the existing `import.meta.env.DEV` test switch, debug/recorder/report
hooks, `window.openSinnohApp`, and `/__test/*.js` module entries. It adds the specs' own import upgrade steps
(`tests/browser/upgrade-steps.ts`) to the app's. The regular
`pnpm build` remains a production build without those dev-only entries.

`OPENSINNOH_TEST_WORKERS` is a positive integer override (Playwright's `--workers`
also works). The automatic default considers the process's available CPU cores
(including affinity) and memory limit: four workers per three available CPUs (four per five on macOS, which draws with
the GPU), rounded down, capped at one worker per
2 GiB after reserving 2 GiB for the OS/build, with a minimum of one worker.
Software GL uses multiple threads per browser. Divide the host's worker budget
between concurrent shard processes; each process otherwise sees the whole host.
`OPENSINNOH_TEST_PORT` overrides the preview port. `OPENSINNOH_TIMING_DIR` enables the
per-test/hook JSON timing reporter, separated by shard.

GL backend (`browserGlArgs` in `tools/browser-options.ts`, `OPENSINNOH_TEST_HARDWARE_GPU`):

- macOS draws with the GPU through ANGLE's Metal backend (`--use-angle=metal`) by default. The headless shell picks
  SwiftShader unless told otherwise, so leaving out the SwiftShader flags alone is not enough.
- Linux, Windows and CI stay on SwiftShader. `=1` there leaves the backend to the browser (untested).
- `=0` forces SwiftShader anywhere: use it to compare with CI.
- A spec that reads the canvas right after two animation frames must wait for the art it checks. On the GPU two frames
  take a few milliseconds, too short for the art to load.

## WebKit (Safari's engine)

```sh
pnpm exec playwright install webkit   # once
OPENSINNOH_TEST_WEBKIT=1 OPENSINNOH_NDS_ROM=… pnpm test:browser tests/browser/storage.spec.ts --workers=2
```

`OPENSINNOH_TEST_WEBKIT=1` runs the same projects in Playwright's WebKit instead of Chromium, under the same names, because
the specs choose what to run by them. The phone projects report themselves as an iPhone, so the iPhone-only parts show too.
`site-webkit` (the landing page) exists only with it. It is opt-in: `pnpm check`, CI and the normal suite stay Chromium.

It is Safari's engine in a desktop shell, not Safari: no memory limit, no eviction, no real touch, no Home Screen app and no
sound interruptions. Those need the iOS Simulator or a phone (docs/performance.md).

What Playwright's WebKit cannot do, and `tests/browser/engine.ts` stands in for:

- No DevTools protocol. `finger` holds and moves a mouse where Chromium gets a real touch, and `screenOf` resizes the page
  without changing its pixel ratio. A two-finger pinch cannot be made: those checks run in Chromium only.
- `fileChooser(page)`, not `page.waitForEvent('filechooser')`: it does not report the dialog of `showPicker()`.
- A page closed by Playwright gets no `pagehide`.
- Its contexts are private windows, which have no private file storage: a spec that keeps a ROM takes `test` from
  `tests/browser/kept.ts`, whose context has a profile on disk, and runs with `--workers=1`: all profiles share that
  storage (`~/Library/WebKit/org.webkit.Playwright`; a run that is killed can leave its ROM there).

Safari's own habit: `tabKey(page)`, not `'Tab'`, goes to the next control (its Tab stops at text fields alone).

## Writing a spec that is quick

Most of a spec's time is waiting for the page. These keep what is tested the same and drop the wait:

- `seedRomImport(page)`: the page reads the import's files from the test server as it needs them
  (`served-import.ts`, `tools/test-imports.ts`). `{ stored: true }` writes all 16,000 to IndexedDB, for specs about
  storage or without a network.
- `runReplay` from `tests/browser/replay.ts` runs the replay in the page (`page-replay.ts`). What a spec adds to the driver
  still runs in the spec, one round trip a call: name the lines `beforeLine` acts on in `beforeLineAt`.
- `fastTitle(page)` and `fastOpening(page)` (`intro.ts`) run the title, and a new game's opening message, 8 times
  faster: the same ticks in the same order. `inRealTime` is for a tap on something that moves.
- `fastForward(page, f)` runs a scene the spec only waits for at the app's own 8x.
- `fakeImportWorker` (`fake-import.ts`) for specs about the page around an import. platinum.rom and storage.rom each
  keep a real one.
- A page kept between specs must stop drawing when no spec uses it (`restReplayPage` in `rom-context.ts`).

## Changed specs

`pnpm test:browser:changed [Playwright options]` compares the working tree with
`git merge-base main HEAD`, including branch commits, staged/unstaged edits, and
untracked, non-ignored files. Renames include the old and new paths. A missing
`main` ref is an error: fetch/create it first. Selection is a union; directly
changed `tests/browser/**/*.spec.ts` files (including subfolders) always run in all configured projects.
Deleted specs cannot run. Documentation and `*.test.ts` unit-test-only changes
do not start a browser.

The mapping in `tools/browser-changes.ts` is deliberately conservative. Spec
names below are relative to `tests/browser/`; `*` is a filename wildcard.

- `packages/app/src/debug/`: `debug.spec.ts` (the panel mounts only with `?debug=1`).
- `site/` (the landing page; it does not ship in the app): `site.spec.ts`.
- `tools/film/` (`pnpm film`): `film.spec.ts`.

The title, starter, battle, telemetry and audio code is not mapped: every ROM spec that loads a save goes
through the title, and story and system specs play battles, so those changes run the full suite.

Every other runtime path runs the **full suite**, including shared core,
contracts, game, VM, world, render, importers, menus/services, common app/UI code,
fixtures/packs, browser helpers, configs, tooling and dependencies. A missing
mapped spec also falls back to full. Add a narrow mapping only when its affected
specs are understood; update this doc and the selection tests with it.

## Shards and reports

Native [Playwright sharding and blob report merging](https://playwright.dev/docs/test-sharding)
work through the normal command:

```sh
# Run in separate terminals/checkouts or on separate hosts.
OPENSINNOH_NDS_ROM="/private/Platinum.nds" OPENSINNOH_TEST_WORKERS=2 pnpm test:browser --shard=1/2
OPENSINNOH_NDS_ROM="/private/Platinum.nds" OPENSINNOH_TEST_WORKERS=2 pnpm test:browser --shard=2/2
```

Each process builds once into `test-artifacts/shard-i-of-n/browser-build`, uses
port `4173 + i` unless overridden, and owns its `playwright/`, `playwright.json`
and `blob-report/` in that shard directory. This also isolates the PWA spec that
temporarily edits its served service worker. `test:browser:shard` remains an
alias. Explicitly serial spec groups remain serial within a shard.

On a second host, check out the **same commit**, use the same lockfile and
Playwright/Chromium versions, install dependencies, and provide that host's own
ROM copy through `OPENSINNOH_NDS_ROM`. Keep ROM availability and all test filters
(projects/grep/changed diff) identical between shards; otherwise their test sets
differ. Each host prepares its own ignored ROM import cache. Never commit the
ROM, import cache, screenshots or reports containing ROM content.

After all shards finish, collect only their blob ZIPs into a fresh directory on
one host. Copy the second host's ZIP with `scp` or your artifact transport. Keep
reports from different runs/commits separate. For example, once both shard
directories have been collected locally:

```sh
blob_dir=$(mktemp -d "$PWD/test-artifacts/merge-XXXXXX")
cp test-artifacts/shard-1-of-2/blob-report/*.zip "$blob_dir/"
cp test-artifacts/shard-2-of-2/blob-report/*.zip "$blob_dir/"
pnpm test:browser:merge "$blob_dir"
pnpm exec playwright show-report playwright-report
```

The merge writes `playwright-report/index.html` and
`test-artifacts/playwright-merged.json`; it needs neither a ROM nor a browser.
Merge failed shards too so their failures are visible. The shard exit codes are
the test gate; report generation is not a substitute for checking them.

## Measurements

2026-12-23, the same M1 Max, warm caches, full ROM suite (868 tests):

| | Workers | Wall | Test-seconds |
| --- | ---: | ---: | ---: |
| fewer projects per spec (8ea324b) | 4 | 20m 13s | |
| title and intro on a faster clock (43305cf) | 8 | 18m 50s | |
| import read from the test server (49e106d) | 6 | 11m 5s | 3,622 |
| replays in the page (ae5533d) | 6 | 7m 49s | 2,466 |
| the same | 8 | 7m 14s | 2,984 |

- Seeding a context fell from 7.8 s to 0.1 s (median): it was mostly files the spec never read.
- 34 story replays fell from 429 s to 76 s. One made 6,300 calls from Node into the page, more time than its ticks.
- The kept replay page drew at 120 frames a second while no spec used it, about a quarter of a core per worker.
- The two ae5533d runs each had 769 passes and the same 2 failures (a stand-in import in storage.rom, fixed since).
- The default on macOS is now 8 workers on this machine (it was 13).

2026-11-16, Apple M1 Max (10 cores, 32 GB), Playwright 1.64.0, headless shell 1234, ROM import cache warm. Other
agents ran browser specs alongside: the 1-minute load average is given for each run.

- Full ROM suite: SwiftShader at 3 workers, about **1.2 h** (main `b024c23a`, 11,650 test-seconds), then Metal at 4
  workers **2,338 s (39 min)**: 7,347 test-seconds, 963 passed, 5 failed (load average 33, one spike to 290). Two of
  the five failed because two specs closed the shared ROM context (fixed below); two were load flakes that passed on
  rerun.
- Metal against SwiftShader, same 3 workers: fit, battle-anim and first-battle on every project took 823 s → 319 s
  (175/175 passed on both). enhanced-visuals took 49 s for both projects on Metal, against 307 s for desktop alone on
  SwiftShader. Its logged pixel measurements match within 0.003, and frame time drops from 69–175 ms to 2–5 ms.
  first-battle plays in real time and does not change.
- Workers on Metal, 271 tests: 3 / 6 / 8 workers took 626 / 637 / 680 s (load 29 / 115 / 65). Each extra worker
  repeats setup: Playwright starts a new worker for each project it switches to (69 workers at 8), and in parallel mode
  it runs a file's `beforeAll` before each test, because every test is its own group. The CPU-bound story replays stop
  gaining past about 4 workers. (With the replays in the page they do: see above.)
- fit.rom used to play 8 of the svc replays that menus.rom plays, on the same 9 projects. menus.rom now runs fit's checks
  at those beats, and fit.rom keeps the other 6 (72 fewer replay runs). fit, menus and battle-anim keep one ready
  `/?replay` page per worker (`replayPage`): on the 271-test sample their `beforeAll` time fell from 364 s to 269 s.
- "Target page, context or browser has been closed" at 4 or more workers came from stairs-angled.rom and quit.rom
  closing the worker's shared ROM context (`romContext`). Any spec that ran after them in that worker failed. They now
  close their pages.

2026-10-18, source baseline `9b6fa1e`: QEMU x86-64 VM, 10 vCPUs, 23 GiB RAM,
Node 24.18.1, Playwright 1.64.0, Chrome headless shell 151.0.7922.34 with
SwiftShader. All benchmark processes and their children were pinned to CPUs 0–5
with `taskset`; this is a six-CPU affinity limit on a ten-vCPU host, not a claim
of a separate physical six-core machine. Other suites were running browser and
ROM tests. Sample start/end one-minute load averages were roughly 32–46.

The fixed sample was `debug.spec.ts ui-gallery.spec.ts zoom.spec.ts
overhead.rom.spec.ts --project=desktop --project=phone`, with Platinum enabled
and its import cache warm. Each passing run had 11 passes and the same 5 existing
project skips. Wall times include a new static build, setup and report writing:

- Original config, 3 workers: **147.27 s**, passed.
- 2 workers: **187.55 s**, passed.
- 4 workers: **140.80 s**, failed (desktop zoom's existing 120 s timeout).
- 6 workers: **129.21 s**, passed; automatic-default trial **131.74 s**, failed (desktop zoom's existing 120 s timeout).
- 8 workers: **128.74 s**, passed; repeat **134.01 s**, passed; final automatic default **131.44 s**, passed (about 11% below the original 3-worker sample).

Eight workers passed all three trials; six timed out on its repeat. The default
therefore allows modest CPU oversubscription (8 workers on 6 available CPUs),
capped by the RAM budget. Failed runs are not counted as speed gains.

Reproduce a candidate (use a free port if 4173 is taken):

```sh
taskset -c 0-5 env OPENSINNOH_TEST_WORKERS=8 OPENSINNOH_TEST_PORT=4273 \
  OPENSINNOH_NDS_ROM="$PWD/Pokemon - Platinum Version (USA).nds" \
  pnpm test:browser debug.spec.ts ui-gallery.spec.ts zoom.spec.ts overhead.rom.spec.ts \
  --project=desktop --project=phone
```

The unchanged full ROM browser run was interrupted at **267.18 s** after 10
passes and three failures: fixture app-shell timed out, audio reported zero
active channels, and the first battle animation timed out. Three tests were
interrupted and 721 did not run. That failed, interrupted run is **not** a
full-suite timing baseline. No full-suite speedup is claimed from the sample.

Runner validation: `pnpm check` passed (1,318 tests passed, 531 ROM tests skipped).
Full `OPENSINNOH_NDS_ROM=… pnpm test` passed (1,843 passed, 6 skipped; 610 s wall time).
The ROM-enabled inventory split all 737 browser tests into disjoint shards of
374 and 363. Two concurrent smoke shards passed three debug/PWA tests and merged
into HTML and JSON with three passes, no skips or failures, and separate timing files.

Keep the same spec set, ROM/cache state, CPU affinity and browser executable for
before/after timings; include build and setup in wall time and record shared
load. Do not compare a ROM-skipping run with a ROM-enabled run.

## A browser that hides canvases

Brave, and add-ons against fingerprinting, change single colour steps in what a page reads back from a canvas. `OPENSINNOH_TEST_NOISE=1`
does the same to every page of a run (`tests/browser/noise.ts`); a spec that compares exact colours itself fails with it.
