# Development tools

Making mods (the `opensinnoh new`, `dev`, `check`, `eject` and `pack` commands): [modding.md](modding.md).

## Where a change goes

Four common changes, with the files in the order that works. Each ends with a test that fails without the change.

### An option

**One that only this device's app needs** (a look, a control): one entry in `SETTINGS` in `packages/app/src/ui/settings.ts`,
where the file's own comment explains the fields, and its words in `packages/app/src/strings/en.ts` and `de.ts`
(`options`). It reads and writes its value itself: `packages/app/src/menu-style.ts` is a small example. Test:
`packages/app/src/ui/settings.test.ts`.

**One that changes what the game does** follows `autoRun`:

1. `packages/contracts/src/apps.ts`: the field in `DeviceOptions` with what 0 and 1 mean, its value in
   `DEFAULT_DEVICE_OPTIONS` (always what the DS does: replays and tests run on it) and in `DEVICE_OPTION_COUNTS`. Raise
   `CONTRACTS_VERSION` and give it a line in `docs/contracts.md`.
2. `packages/app/src/ui/options-store.ts`: `OPENSINNOH_OPTIONS` and `ADDED_LATER` (without it, the options players have
   stored are thrown away), and `DEFAULT_OPTIONS` when players should start with it on.
3. The words: a key in `packages/menus/src/strings.ts` for a `Lantern_Options_…` text, the text itself in
   `packages/game/src/own-records.ts` (English and German) and `tools/fixtures/menus.ts`, then `pnpm fixtures`. The game
   lays them over the import, so no player imports again.
4. `packages/menus/src/start-menu.ts` (`optionsScreen`): the row. `packages/app/src/ui/settings.ts`: a `dsOption(...)` line
   that says on which page it stands.
5. Where the game reads it: `device.options()` in `packages/game/src/game.ts`, passed on as a function (`autoRun: () => …`)
   to the package that needs it, here `packages/world`. A package never reads the stored options itself.
6. Tests: the rule in the package that has it (`packages/world/src/world.test.ts`), the row in
   `tests/browser/options.spec.ts`. A bullet under "Quality-of-life options" in `docs/decisions.md`.

### A script command

**One of the game's**, which the engine does not do yet or does only in part:

1. Read what it does in the decompilation (`ScrCmd_…`): what it writes, and whether the script waits. Its name and operands
   are in `packages/vm/src/data/commands.json` already.
2. Write its handler in the `packages/vm/src/*-ops.ts` file of its subject. A handler returns `'continue'` where the DS
   goes on at once, `'yield'` where it goes on in the next tick, and `r.pause(...)` where it waits. A new file is added to
   the list in `packages/vm/src/runner.ts`.
3. Something it needs from the map is a method of `FieldHost` (`packages/contracts/src/field.ts`), done in
   `packages/world`.
4. Take it out of `STUBBED` in `packages/vm/src/coverage.ts` when it was there, and run
   `pnpm tsx packages/vm/tools/gen-classification.ts`.
5. Test it beside the handler (`*-ops.test.ts`: a few lines of IR on the fixture), and with a replay when the story uses it.

**One of our own, for mods** (`opensinnoh_…`): its name, operands and one line of text in `ENGINE_COMMANDS` and its handler in
`engineHandlers`, both in `packages/vm/src/engine-ops.ts`; then `pnpm tsx packages/script/tools/gen-ops.ts`, which gives
the script builder its method. It is part of the mod API: raise the minor of `ENGINE_VERSION`
(`packages/game/src/packs.ts`), and add it to the table in [modding.md](modding.md#engine-owned-ops). A command that is
released stays as it is.

### A menu screen

A screen is two halves: what it is and does (`packages/menus`, with no browser, so replays play it), and how it looks
(`packages/app/src/ui`). The move reminder is a whole one of modest size.

1. `packages/contracts/src/apps.ts`: the view, everything the drawing needs as plain data (`MoveReminderView`), in the
   `AppView` union; and, when a script or the field opens it, its `AppRequest` and `AppResult`. Raise `CONTRACTS_VERSION`.
2. `packages/menus/src/move-reminder.ts`: a function that returns a `Screen` (`stack.ts`): `view()`, and `input()` for a
   button or a tap. Its words are message names of the game, listed in `context.ts` so that a pack without them is told at
   once.
3. Who opens it: another screen (`{ push: … }`), or `createApp` in `packages/menus/src/index.ts` for a request. A script
   command opens it with `r.openApp(...)` (`packages/vm/src/side-ops.ts`).
4. `packages/app/src/ui/move-reminder.ts` and its `.css`: the drawing, and its `case` in `drawApp` in `apps.ts`. A screen
   of the DS is drawn from the game's own pictures (`packages/importer/src/ui2d` imports them). A screen of our own
   follows the [design system](design-system.md).
5. Tests: the screen without a browser (`packages/menus/src/*.test.ts`), and a browser spec that opens it on a wide and a
   phone view, by keys and by touch.

### A change of what the importer writes

1. The importer (`packages/importer`), and one up on `IMPORTER_VERSION` in `packages/app/src/importer.ts`. That alone is
   correct: at the next start the stored import is converted again from the kept ROM, or the page asks for the file. (HeartGold's:
   `HGSS_VERSION` for the add-on, in the same way.)
2. Spare the players that with an **upgrade step** when the change is small: a field added, records dropped or put right,
   one asset replaced. The entry goes in `UPGRADES` in `packages/app/src/import-upgrades.ts` (`from` the old version, `to` the
   new one, `rom`: whether it reads the ROM), and what it does in `STEPS` in `packages/app/src/import-steps.ts`, under the
   old version:

   ```ts
   'platinum-900': ({ pack, put }, rom) => {
     for (const zone of pack.registries.zones!) delete (zone as { old?: unknown }).old;
     put('fonts/new.png', newFont(new NitroFs(rom!)));
   },
   ```

   It changes `pack` in place, and `read`s, `put`s and `remove`s assets. With `rom: true` it gets the kept ROM, to be read
   with the importer's own functions; it then helps only the players whose ROM is kept, so take what you need from the
   stored records when it is there. It has to leave exactly what the new importer writes: a new field in the same place
   among the others, a new record at the same place in its list.
3. Run its test with the ROM of each language (US, European, German, French, Spanish, Italian):
   `OPENSINNOH_NDS_ROM=… pnpm vitest run tests/integration/import-upgrades.rom.test.ts`. It needs no new code: for every step
   in the list it takes the old importer out of git, imports with it, upgrades, and compares every byte with a fresh import.
   What the old importer made is kept in `.opensinnoh-cache/old-imports`.

**When not to write one.** The steps are a chain, one version to the next, so a bump without a step ends it: delete the steps
before it. That is right for a change that remakes many pictures or records (all that a step puts is in memory at once), one
that repeats much of the importer, and a version that no player has had. A step that players have had is not edited
afterwards: a mistake in it is the next version's change. `pnpm merge:main` can raise the version past the step's `to`: make
the step end where the version now is (a unit test says so). HeartGold's imports go through the same list, but the
test above is Platinum's: a first step for them needs its own.

## Developer tools overlay

On the dev server, add `?debug=1` (or `&debug=1` after other URL options) to show the plain **Developer
tools** overlay. It can warp to a map/tile, read/set/clear flags and vars, give items and Pokémon (PC
overflow), and freeze the clock. Mutations require an idle field. Reset flag/clear var restores the registry
default. Script-local temporary vars cannot be edited through GameState. A clock override lasts until a new
game/reset.

The checkpoint selector lists each story chunk's chain anchor (seeds 1–3), looked up in this checkout's ROM
test cache under the same key the ROM checkpoint tests use (`tests/integration/anchor-key.ts`). Loading one
the cache does not hold fails with the file it expected; run the ROM checkpoint tests to make it, then refresh
the selector. Loading replaces the current session state and freezes its saved clock; the normal save
validator rejects incompatible packs. Nothing is replayed or generated by the overlay. These caches are local,
ROM-derived and gitignored. The overlay and its CSS are excluded from production bundles; the cache endpoint
exists only on the dev server.

## Flaky tests

```sh
pnpm flaky packages/core/src/clock.test.ts --runs 20
pnpm flaky tests/browser/app-shell.spec.ts --runs 10 --cpu-load 2 -- --project desktop
pnpm flaky 'test title' --runner playwright --runs 10
pnpm flaky path/to/file.test.ts --grep 'test title' --runs 20
```

`flaky` selects Playwright for `.spec.ts` paths and Vitest for `.test.ts` paths or bare test names;
`--runner` overrides this. It starts a fresh runner for each iteration (10 by default), disables retries, and
reports the share of iterations that passed and the first failure for each distinct error, with its test and
occurrence count. A skipped-only or empty selection fails. Runner options follow `--`; use `--grep` to select
a title within a file. Playwright runs one worker by default. `--cpu-load N` adds N busy CPU worker threads to
emulate contention; these stop when the command exits or is interrupted. ROM tests still require
`OPENSINNOH_NDS_ROM`.

## Cleaning up git worktrees

```sh
pnpm clean:worktrees                         # dry run: lists what would be removed
pnpm clean:worktrees --apply                 # removes the merged worktrees it lists
pnpm clean:worktrees --stale-days 30 --apply # also unmerged branches idle for 30 days
```

`clean:worktrees` is a dry run unless `--apply` is given. It only considers registered git worktrees under
`.claude/worktrees/`; the main checkout and anything elsewhere are never touched. A worktree qualifies when
its HEAD is merged into local `main` (or `--base <ref>`), or, only with `--stale-days N`, when it is on an
unmerged branch with no file changes for N days. It is kept when it is locked, dirty or untracked, the current
worktree, reached through a symlink, holding a `.nds` file, on an unmerged detached HEAD, or written to (files
or `.opensinnoh-cache`) in the last 24 hours, since a test run may be using it. Removal is
`git worktree remove` without `--force`; branch refs are always kept. A missing checkout has only its own
registration removed. The plan is rechecked just before removal. Fetch first if you need the latest `main`.

## Other tools

[tools/README.md](../tools/README.md) has a line for every tool.
