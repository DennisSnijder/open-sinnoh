# Tools

What each file here is for. Run the ones without a `pnpm` name as `pnpm tsx tools/<file>`. "ROM" means it needs
`OPENSINNOH_NDS_ROM` or a path to one; what such a tool writes comes from the game and goes to a git-ignored folder. The
top of each file says what it takes. The mod commands (`pnpm opensinnoh …`) are in `packages/cli`: `pnpm opensinnoh --help`.

## Checks and tests

| Tool | What it does |
|---|---|
| `check.ts` | `pnpm check`: lint, types, unit tests and pack replays, side by side |
| `browser.ts` | Finds the installed Chromium and starts it; used by the browser tests and tools |
| `browser-server.ts` | Builds the app and serves it to the browser tests |
| `browser-options.ts` | How many workers, shards and which graphics flags a browser run gets |
| `browser-changed.ts`, `browser-changes.ts` | `pnpm test:browser:changed`: the browser specs that your changes touch |
| `browser-profile.ts` | Compares the times of two browser runs, from their JSON reports |
| `test-imports.ts` | Serves the ROM tests' cached import to the browser tests |
| `flaky.ts` | `pnpm flaky`: runs one test many times and counts how it fails ([development.md](../docs/development.md#flaky-tests)) |
| `timing-vitest.ts`, `timing-playwright.ts`, `timing-summary.ts` | Record how long each test takes (`OPENSINNOH_TIMING_DIR`), and print the slowest |
| `cpu-top.ts` | Sums `.cpuprofile` files: which functions a test run spends its time in |
| `battle-sim.ts` | The build's battle simulator, its gen 4 data worked out ahead (used by `vite.config.ts`) |
| `battle-soak.ts` | Plays hundreds of seeded Battle Frontier battles and groups what goes wrong. ROM |
| `battle-chunk-check.ts` | Plays a battle with the built battle bundle, whose simulator's data `battle-sim.ts` writes out |
| `check-counts.ts` | After going live: whether the sites' `/counts` reaches PostHog with the visitor's address ([deploying.md](../docs/deploying.md)). Sends real events |
| `sweep-browser.ts` | `pnpm sweep:browser`: draws every zone of an imported pack in the browser. ROM |

## Speed and size

| Tool | What it does |
|---|---|
| `perf.ts`, `perf-check.ts`, `perf-budgets.json` | `pnpm perf`: measures the game against its budgets ([performance.md](../docs/performance.md)) |
| `map-bench/` | `run.ts` measures what loading maps and walking into them costs the main thread, on the repository's own maps and a made-up city; `--check` compares two builds' meshes and pictures |
| `menu-steps.ts` | Measures what one step of the cursor costs in the start menu, the bag and an item's actions ([performance.md](../docs/performance.md)) |
| `bundle-size.ts` | Prints the size of each built script, after `pnpm build` |

## Looking at the game

| Tool | What it does |
|---|---|
| `film/` | `pnpm film <replay>`: a picture of every tick of a moment, on one sheet ([testing.md](../docs/testing.md)) |
| `model-viewer/` | `pnpm viewer`: shows a map piece from your ROM; `pnpm viewer:check` tests it, `pnpm import-assets` writes the models and textures to files. ROM |
| `ui2d-dump.ts` | `pnpm ui2d-dump`: writes all menu and battle pictures as PNG files. ROM |
| `dev-checkpoints.ts` | The dev server's list of story checkpoints for the Developer tools overlay |

## Writing replays (`replays/`, all ROM)

| Tool | What it does |
|---|---|
| `local-server.ts` | The HTTP server `session.ts` answers on: this machine's command line only |
| `session.ts` | Keeps a game open so that a story replay is written leg by leg |
| `explore.ts` | Plays a replay once and says where it ended |
| `map.ts`, `path.ts` | Print a zone's tiles as text; find the walk to a tile, as replay lines |
| `dw-search.ts` | The same for the Distortion World, with its walls and ceilings |
| `trainer.ts` | Prints trainers' parties, to plan levels |
| `anchor.ts` | Makes the save at the end of a replay, from which the next one starts |
| `retime.ts` | Turns a recorded replay's fixed waits into waits for what happens |

## Original content

| Tool | What it does |
|---|---|
| `fixtures/` | `pnpm fixtures`: makes `packs/fixture`, the small test game |
| `demo/` | `pnpm demo`: makes `packs/demo`, the short adventure that needs no ROM |
| `demo-pack.ts` | Puts the demo in the dev server and the browser tests' build |
| `brand-assets.ts` | `pnpm brand:assets`: icons, link cards and the README's wordmark |
| `splash.ts` | The start screen in `index.html`, filled in when the app is built |
| `manifest-screenshots.ts` | The pictures of the browser's install dialog |

## The importer

| Tool | What it does |
|---|---|
| `import-local.ts` | `pnpm import-local`: imports a Platinum ROM into a folder to look at (`pnpm opensinnoh import` does the same for mods). ROM |
| `hash-imports.ts` | One hash of everything an import writes, to compare before and after a change. ROM |
| `names/` | `pnpm names`, `pnpm names:hgss`: the tables of readable ids, from a checkout of the decompilation |
| `cp-path-ops.ts` | Lists the script commands that the story uses (`packages/vm/src/cp-path.ts`). ROM |
| `words.ts` | `pnpm words [de\|fr\|es\|it]`: OpenSinnoh's own words that a language does not have yet (docs/translating.md) |
| `relocate.ts`, `relocate-scan.ts`, `relocate-pins.ts` | `pnpm relocate`: finds the places the importer reads in another build of the ROM. ROM |

The generators of the script command tables are in `packages/vm/tools/` and `packages/script/tools/`.

## Git

| Tool | What it does |
|---|---|
| `merge-main.ts` | `pnpm merge:main`: merges main and settles the version numbers |
| `clean-worktrees.ts` | `pnpm clean:worktrees`: removes merged worktrees ([development.md](../docs/development.md#cleaning-up-git-worktrees)) |
| `maintenance/` | The work behind `clean-worktrees.ts` and `flaky.ts` |
