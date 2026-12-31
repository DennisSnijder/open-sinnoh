# Development and testing

## Setup

- The ROM is never in git. Keep your own dump of Pokémon Platinum (US, rev0, SHA-1 `ce81046e…`) outside version
  control, for example as `./Pokemon - Platinum Version (USA).nds` (gitignored). ROM tests read its path from
  `OPENSINNOH_NDS_ROM`, the HeartGold and Johto tests also HeartGold's (US, rev 0) from `OPENSINNOH_HGSS_ROM`. Johto's also run with any other
  supported HeartGold or SoulSilver there, one ROM at a time (the tests of HeartGold as a game skip). They skip
  without it, and Vitest's first line names what it skips.
- `reference-projects/pokeplatinum` is an optional, gitignored local checkout of
  [pret/pokeplatinum](https://github.com/pret/pokeplatinum). It has no licence: use it for names, offsets and
  understanding only, and copy no code or assets.
- `pnpm dev` serves the fixture pack and the demo mod (`?packs=fixture`). Without parameters the app asks for the
  ROM. `?time=hh:mm` or `?clock=yyyy-mm-ddThh:mm` sets the clock; `?debug=1` opens the developer tools in dev builds.

## Packages

- `core`: game-agnostic packs, patches, IR, replays, PRNG.
- `contracts`: the cross-package types (`docs/contracts.md` has the changelog).
- `nds`: ROM containers. `importer`: ROM to the `platinum` pack. `g3d`: NSBMD/NSBTX to glTF.
- `vm`: the field script decoder and interpreter. `script`: mods' scripts in TypeScript, built to what it runs.
- `sandbox`: a mod's own code, kept from the page.
- `battle`: `@pkmn/sim` gen 4 behind our controller, and the ROM trainer AI.
- `menus` and `services`: headless menu models and service rules (marts, PC, Pokédex, daycare…).
- `audio`: the SDAT sequencer and DS synth. `text`: font and message box.
- `world`: the field simulation. `render`: three.js.
- `game`: composition, saves and replays. `cart-save`: a cartridge's save into ours and back.
- `cli`: `opensinnoh dev|new|build|check|test|eject|pack|import|coverage|sweep`.
- `ui`: OpenSinnoh UI, the design system for our own screens and the website (`docs/design-system.md`).
- `app`: the web app.

Packs: `packs/fixture` (original content, built by `pnpm fixtures`) and the others README's layout lists.

## Test tiers

- **Fast, while working:** `pnpm test:changed` (tests touched by the diff against `main`; all of them for a pack or a ROM
  replay, which tests read as files), or `pnpm vitest run <file>`.
  Run only the browser specs a change touches: `pnpm test:browser tests/browser/<spec>`.
- **Full:** `pnpm check` (lint, typecheck, unit tests and pack replays, in parallel), then the ROM tests:
  `OPENSINNOH_NDS_ROM="$PWD/Pokemon - Platinum Version (USA).nds" OPENSINNOH_HGSS_ROM="/path/to/heartgold.nds" pnpm test:rom`,
  then `pnpm test:browser` with both.
  `test:rom` runs only the files that read a ROM (`*rom.test.ts`), as `check` ran the others.
  ROM `pnpm test` runs both kinds in one go.
- **What stands on the maps shows:** ROM `pnpm test:visible` (`tests/browser/visible.rom.spec.ts`, part of `test:browser` too) goes past every
  character, object, prop and effect of every Platinum zone and fails on one that a floor or a wall hides. Run it after a change to depths,
  materials or what the importer makes of a map; what the DS hides too is in its list, with the reason. It takes about a minute and a half and leaves pictures of what it found in `test-artifacts/visible`.
- **Soak, for what the gate no longer repeats:** ROM `pnpm test:soak`. Run it after a change to the PRNG, the tick
  order, saves, the replay runner or the battle controller, and before a release. It takes about four minutes.
- **The releases' saves:** ROM `pnpm test:old-saves`, before a release and after a change to saves, the importer's ids or what
  a load repairs. Every public beta that saves in its own way is taken out of git, plays its own replays (the story, the systems,
  and with HeartGold's ROM its Johto and a mod) and saves on the way (`tests/old-saves.ts`, kept in `.opensinnoh-cache/old-saves`).
  Each save must load here with all it held, save again to the same, and be played on from. Making them takes a minute or two for each
  release, once; then only a new release's are made, and the test takes about ten minutes. `OPENSINNOH_OLD_SAVES=v0.9.0-beta,v0.18.0-beta` tests those tags, `=all` every tag.

What each run plays (`tests/soak.ts`, `tests/replay.ts`, `PHONE_ROM_SPECS` in `playwright.config.ts`):

| | Gate | Soak adds |
|---|---|---|
| ROM replays | once, on seed 1, with the save round trip | seeds 2 and 3, and a second identical run on each |
| Story, and Johto's replays | each from its saved start | seeds 2 and 3, starts 1, 2, 5 and 15 ticks late, and the whole story from a new game twice |
| Battles over the ROM's trainers | a sample | three to six times as many |
| A careless player (`careless-player.ts`) | – | random play from sixteen checkpoints and ten desks, two buttons in one tick too, on from every save it makes (a challenge's too) and past the credits: an exception, a softlock or a save that loads as another state fails. `OPENSINNOH_CARELESS_SEED=1000` plays other seeds, `OPENSINNOH_CARELESS_TICKS` longer |
| Random presses (`random-*.rom.test.ts`, `menu-monkey.rom.test.ts`) | every kind of battle (also with every box full, and with an empty bag, no PP and the bench fainted), some seventy moments of the replays (contests, the Frontier, the Underground, the Distortion World, a lift, the Champion, the credits, side games, the map) and the menus, once each. A battle may not say a line with a hole in it, or hand back a Pokémon that cannot be | the moments on forty seeds, the menus on three, forty battles of each kind, and that each choice a battle refuses was made |
| Random presses in the page (`tests/browser/monkey.rom.spec.ts`) | four short runs of keys, taps, swipes, turning, resizing and leaving, under a minute: a page or console error, a screen that no longer answers, lost focus or two dialogs at once fails | the title, the intro, the field, the menus, OPTIONS, photo mode, battles and the PC, desktop and phone, on two seeds each (`OPENSINNOH_TEST_WEBKIT=1` in Safari's engine); `OPENSINNOH_MONKEY_RUNS`, `_FROM` and `_PRESSES` set more |
| Imported data | one shared copy per worker | the same, frozen, so a test that writes to it fails |
| ROM browser specs | desktop; the phone too for specs with their own touch input or phone layout | `OPENSINNOH_SOAK=1 pnpm test:browser`: every spec on the phone too, the frame-time measurements, and the first battle at 1x |

Rules:
- ROM tests use original fixtures when no ROM is present. Every other test uses `packs/fixture` or bytes from our own
  writers. No test fixture is cut from a ROM.
- ROM tests import `runReplay` from `tests/replay.ts` (browser specs from `tests/browser/replay.ts`) and take their seeds
  from `tests/soak.ts`.
- ROM tests share one import: `romSlice()` in `tests/rom.ts`, one read-only copy per worker (copy what a test
  changes). It is made once per run and cached in
  `.opensinnoh-cache/tests`, keyed by the ROM's SHA-1, `IMPORTER_VERSION` and the importer's sources. Browser specs
  that need the imported game but do not test the import call `seedRomImport(page)` (`tests/browser/seed.ts`),
  which serves the files from that cache.
  Call `importPlatinum` directly only to test the importer.
- Vitest runs files in parallel and the tests in a file in order, so spread long ROM work over files.
- Any change to what the importer writes bumps `IMPORTER_VERSION` in `packages/app/src/importer.ts`, or browsers keep
  a stale cached import. A small one can have an upgrade step, tested against the old importer
  ([development.md](development.md#a-change-of-what-the-importer-writes)).
- Look at screenshots. A test can pass on a black screen.
- ROM tests and specs hold on every supported ROM: name the words they expect by text or record id, or take them
  from the app's string tables for the game's language (`tests/browser/words.ts`), never as English literals.

Browser runner details (workers, sharding, changed-spec selection) are in `docs/browser-tests.md`. Measured suite
timings are in `docs/test-speed.md`. Performance budgets are in `docs/performance.md`.

Browser specs draw with the GPU (ANGLE's Metal backend) on macOS and with SwiftShader (software GL) elsewhere;
`OPENSINNOH_TEST_HARDWARE_GPU=0` forces SwiftShader, `=1` the GPU (`docs/browser-tests.md`).

## Replays

A replay is a text file of timed inputs, waits and asserts, played by the headless game and by the app in a browser.
The grammar is documented at the top of `packages/core/src/replay.ts`. Ticks are 30 Hz.

- Replays wait on the game (`until idle|message|yesno|menu|printed|battle|app|state …`, `advance text`) instead of counting
  ticks, so they survive timing changes. `tools/replays/retime.ts` re-times a recording.
- Setup lines (`set flag`, `give item`, `party`, `warp`, `date`, …) run only before the first timed line and are
  echoed in the output.
- `assert state <path> <json>` checks any `GameState` value and the battle log. ROM replays name texts by id, never
  by their words: `assert text <text id> <page>|last`, `advance to <text id> <page>|last` (A until that page: the
  languages split a text into different numbers of pages), `assert state <path> <record id>` (a nickname from a
  text bank), `assert state <path> typed:<text>` (what `tap type:<text>` entered: full-width letters in Japanese; five
  letters fit every language), `tap word:<text id>` (an Easy Chat word, wherever the language sorts it).
- A conversation is answered with `advance message` (one box, however many pages) or `advance text` (until a choice
  or idle), never with a counted chain of A presses: each language splits the same text into its own pages. ROM
  tests compare with the text records (`texts.get(id)`), not with English words.
- Randomness that only some paths use (encounters, wandering NPCs, daily rolls) has its own saved PRNG stream, so
  adding an NPC or an encounter check moves no other roll.
- `battle auto` picks the highest-damage legal move, and learns a stronger move over the weakest one that is no HM's
  and not the only attack of its type. Story replays use it for grinding, and explicit moves elsewhere.
- The dev build's replay recorder writes replay lines from play.

## Filming a moment

`pnpm film <replay>` plays a replay, takes a picture on every game tick between two marks and lays them side by side, to
judge a transition or find a frame that flashes. It needs no running app and writes to `test-artifacts/film/<replay>`
(gitignored: with the ROM the pictures show its content).

The marks are two ordinary lines in the replay, `+0 screenshot film-start` and `+0 screenshot film-end`. Setup lines (`party`,
`warp`) get to most places at once; `--from cp4` starts at a story checkpoint instead. A replay inside a pack's folder plays that
pack and needs no ROM, any other needs `OPENSINNOH_NDS_ROM`.

```sh
pnpm film packs/fixture/replays/film-door.replay                          # no ROM: a door in the fixture pack
pnpm film tools/film/replays/menu.replay --view desktop --view phone      # the start menu and the bag, on two screens
pnpm film tools/film/replays/wild-battle.replay --video --compare main    # against main, and as an mp4
```

- Each view gets `frames/`, `sheet.png` (identical frames in a row are one, with a count) and `film.json`. The summary printed
  names page and console errors, and single frames that are unlike both neighbours or fully black or white. A door's one
  black tick is named too: the list says where to look, not what is wrong.
- The film steps the page's clock itself and waits for what a tick loads, so a slow computer gives the same frames, and
  filming twice gives identical files. Frames of two computers, or of two GL backends, are not comparable.
- `--compare <ref>` films the same replay on that commit in a temporary worktree and marks the frames that differ. It pairs
  them by their number from the first mark. Commits from before 23 December 2026 lack the replay runner it needs.
- `pnpm film --help` lists the other options: tablet and sideways views, `--look`, `--angled`, `--menus`, `--shot`, `--port`, `--out`.

## Story checkpoints

`tests/rom-replays/cp*.replay` chain from a new game. Each checkpoint replay starts with `from <previous>`.

| CP | Scope | Ends at |
|---|---|---|
| 1 | New game → Route 201 starter and rival battle → Lake Verity | starter in the party |
| 2 | Sandgem lab, Pokédex, Journal, Parcel | Route 202 |
| 3 | Jubilife, Trainers' School, the Pokétch | Pokétch with four apps |
| 4 | Route 203, Oreburgh Gate, Roark | Coal Badge |
| 5 | Jubilife tag battle → Floaroma Meadow, Works Key → Valley Windworks, Mars | Looker leaves the Windworks |
| 6 | Eterna Forest with Cheryl → Gardenia → Galactic Eterna Building, Jupiter | Forest Badge, Rad Rickshaw back |
| 7 | Togepi Egg, Bicycle, Explorer Kit → Cycling Road → Hearthome, Fantina | Relic Badge |
| 8 | Barry at the Route 209 gate → Solaceon → Maylene → Veilstone tag battle, warehouse | HM02, Pastoria state 1 |
| 9 | Barry in Pastoria → Wake → the bomb | Fen Badge, Pastoria state 5 |
| 10 | Grunt chase → SecretPotion → Celestic grunt and Cyrus → Surf | Route 218 blockade hidden |
| 11 | Barry in Canalave → Iron Island → Byron → library explosion | Mine Badge, Canalave state 5 |
| 12 | Saturn at Valor Cavern → Mars at Verity | Lake Acuity state 1 |
| 13 | Route 217, HM08 → Candice → Acuity scene | Icicle Badge |
| 14 | Storage Key → Galactic HQ → Cyrus → Saturn → the release | Mt. Coronet 2F state 1 |
| 15 | Mt. Coronet → Spear Pillar → Distortion World → Cyrus → Giratina → Rowan's lab | lab state 3 |
| 16 | Vista Lighthouse → Volkner → Jasmine, HM07 | Beacon Badge |
| 17 | Route 223 → Victory Road → Barry | before the Elite Four |
| 18 | Aaron, Bertha, Flint, Lucian | before the Champion |
| 19 | Cynthia → Hall of Fame → credits → reset | CONTINUE in Twinleaf |
| 20 | Snowpoint ship → Fight Area tag battle | Fight Area state 2 |
| 21 | The dex sweep (`cp21a`–`f`): 210 Sinnoh species seen → National Dex, Poké Radar | Fight Area blockade hidden |
| 22 | Route 225 → Survival Area → Stark Mountain: Mars, Jupiter, Buck, Charon arrested | Stark Mountain cleared |
| 23 | Battleground Buck → Heatran → Routes 228–230 → Snowpoint Temple to B5F (`cp23a`, `cp23b`) | Snowpoint state 1 |
| 24 | Elite Four and Cynthia rematches → Hall of Fame entry 2 → credits | `hallOfFame.total` 2 |

Exact flags, vars and trainer ids per checkpoint are in `docs/research/story-cp5-19.md` and
`docs/research/story-cp20-24.md`. The team is raised once in the chain before CP15 and again before the CP24
rematches (a fixed set team), because levelling that far in play would take hours of ticks. `docs/decisions.md` has
the details.

**Every checkpoint passes:**
- headless with a save round trip, on seed 1; in the soak twice on seeds 1–3 and started +1, +2, +5 and +15 ticks late;
- with every scripted battle asserted in the battle log by trainer id, result and topology (gym leaders set their
  trainers' flags in bulk, so flags alone prove nothing);
- with no `party` setup lines inside the chain apart from the set-team steps: the team is caught and levelled in
  play, HM users included;
- in the browser, from the previous chunk's save, with one checked beat per checkpoint.

**Chain anchors.** The save each replay starts from is kept under `.opensinnoh-cache/story`, by the text of the replays
before it, the seed, the ROM and `IMPORTER_VERSION` (`tests/integration/anchor-key.ts`). It outlives engine changes: the
replay before it plays in the same run and must still pass. If its end moved, it replaces the save and the run fails: run
the tests again, so the next replay is played from the new save. With the same
engine its end must equal the stored save. Only a new save schema, pack version or replay text plays the way there
again. The soak plays the whole chain from a new game and checks the saves against it, so an anchor cannot hide
nondeterminism or a gap in the save. Browser specs load anchors through `tests/browser/story-seed.ts`.
`tools/replays/explore.ts` plays a replay from an anchor and prints where it stopped.

**Branches and systems.**
- `m5-*` and `m6-*` replays branch from a checkpoint anchor (other starters, losses, legendary outcomes). Their only
  setup lines are named in the replay's header: a warp off the chain, a clock, or a dev-only event grant.
- `sys-*` replays test one system and may construct their state with setup lines.
- `svc-*` replays test a service (marts, the PC, the daycare…).

## Coverage and sweeps

- `opensinnoh coverage [--zones <regex>]` classifies every field script op the ROM uses as real or a logged stub.
  Roots are each zone's map scripts and events; branches, calls and common scripts are followed. An unknown op fails.
  It runs per base: `opensinnoh import <heartgold.nds> --base heartgold --output .opensinnoh-cache/heartgold`, then
  `opensinnoh coverage .opensinnoh-cache/heartgold --base heartgold` lists HeartGold's reached ops, shared with Platinum
  (classified as Platinum's) and HeartGold-only (logged no-ops until they have handlers).
- `tools/cp-path-ops.ts` regenerates `packages/vm/src/cp-path.ts`: the ops each story chunk reaches. The story path
  has no stub except a short allowlist (journal, TV and shared link ops).
- A stub returns the decomp's "nothing happened" value, logs once and is counted. Where a branch depends on a stub's
  value, the stub cites the decomp.
- The headless zone sweep (part of ROM `pnpm test`) loads all 567 playable zones: every warp arrival is standable,
  every object spawns, every init script runs, no unknown op, movement type or walkable tile behaviour is hit.
- The answer sweeps (`tests/integration/{sinnoh,johto}-answers.rom.test.ts`, on `tests/answers.ts`) talk to every person,
  sign and object at several places in the story and give every answer of every menu, with five and with six Pokémon.
  Battles end at once, each outcome counting as an answer. The gate takes a share of the zones, the soak all of them.
  Sinnoh's also goes in for every challenge of the Battle Frontier and the contests, asks at the desks to the wireless
  rooms and rides the lifts (in the gate too), and goes on from every save a script makes on the way.
- `pnpm sweep:browser` (opt-in, about 27 minutes) renders every zone and records frame times. Run it from a separate
  checkout: Vite HMR breaks it when files change underneath.

## Saves

Each `GameState` version has a migration and an id-only fixture test. Every replay above survives a save round trip.
Fixture-pack saves written by earlier releases' own code (`packages/game/test/saves/release-*.json`, one per save version)
load with every value kept.
