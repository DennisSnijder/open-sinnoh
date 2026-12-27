# Test speed: the small gate — 2026-12-23

On an M1 Max (10 cores, 6 Vitest workers), warm caches. Other programs ran on the machine, so CPU time is the fairer
number between the later rows.

| What ran | Wall | CPU |
| --- | ---: | ---: |
| ROM `pnpm test` on `main` (ef8b9b14), 3,817 tests | 10m 13s | |
| ROM `pnpm test`, first rework (dddd6a85), 3,004 tests | 1m 7s | |
| `pnpm test:rom` (edab3eea), 777 tests; `pnpm check` runs the others | 34.9s | 200s |
| `pnpm test:rom` after the profile's first fixes (57ece972) | 23.7s | 154s |
| `pnpm test:rom` after the second (8ea324b) | 19.5–20.9s | 137s |
| ROM `pnpm test`, everything (8ea324b), 3,006 tests | 29.9s | 177s |
| `pnpm test:soak` (8ea324b), 3,811 tests: about what `main` ran every time | 2m 50s | 707s |
| `pnpm test:browser` (8ea324b), 868 tests, 4 workers | 20m 13s | |
| `pnpm test:browser` (ae5533d), 868 tests, 8 workers: [`browser-tests.md`](browser-tests.md) | 7m 14s | |

Nine workers are slower than six there (27.9–31.3s for `test:rom`): the time per file doubles.

Where the time went: late starts 1,129 s of 3,636 s summed over the files, other ROM integration 962 s, story checkpoints
700 s, proofs of the whole chain 406 s, Johto and HeartGold 220 s, the packages' ROM tests 155 s, everything without a ROM 64 s.

What the gate no longer does, and where it went, is the table in [`testing.md`](testing.md) (Test tiers). To find the
next cost: `pnpm test:rom --execArgv=--cpu-prof --execArgv=--cpu-prof-dir=<folder>`, then `node tools/cpu-top.ts <folder>`.
The largest rows are now the game's own ticks, spread thin: no function has over 6 %.

# Earlier measurements — 2026-10-18

Observed warm ROM wall time: **13m 28.0s → 11m 54.5s (-11.6%)**. Warm `pnpm check`: **14.93s → 6.12s (-59.0%)**. All original scenarios and assertions remain. Host contention changed between measurements: these wall-time differences are observed results, not isolated estimates of the code’s effect.

## Conditions and totals

Same Linux QEMU VM: 10 exposed vCPUs, about 23 GiB RAM; every measured command restricted to **CPUs 0–5 with `taskset`**, modeling six available CPUs. Node 24.18.1, pnpm 10.29.2, Vitest 5.0.4. The original default was five fork workers; final configuration uses six forks for both tiers. Workers remain reused (`isolate: false`).

Unrelated browser suites were running on the same host. The 1-minute host load was sampled each second; it includes work outside our six-CPU affinity. These are contended local measurements, not isolated benchmark estimates. Warm means both the ROM slice and prefix anchors already existed; no ROM import or anchor cache was copied into a new key. The primary baseline already includes the timing instrumentation, six cache-key fixture cases and seven concurrently added browser-runner unit cases; the speed changes were still unapplied.

| Command, warm caches | Before wall | After wall | Change | Before CPU | After CPU | Before load min–max (mean) | After load min–max (mean) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ROM `pnpm test`, final tier cache | 13m 28.0s | 11m 54.5s | -11.6% | 43m 55.0s | 42m 5.3s | 23.2–32.0 (26.7) | 15.5–34.0 (21.0) |
| ROM, runtime fix before tier-cache separation | 13m 28.0s | 12m 26.5s | -7.6% | 43m 55.0s | 40m 46.5s | 23.2–32.0 (26.7) | 19.8–32.9 (28.6) |
| `pnpm check`, median of three final repeats | 14.93s | 6.12s | -59.0% | 44.81s | 32.73s | 23.6–24.4 (24.1) | 18.3–18.6 (18.5) |

ROM CPU change: -4.2%; check CPU change: -26.9%. The earlier post-runtime ROM run had contention closer to the baseline and took 746.52s wall / 2446.48s CPU (−7.6% wall, −7.2% CPU).

Final warm check repeats (wall seconds, in order): 6.00, 6.12, 7.82. Representative per-file table: `tier-check-warm-2`.

CPU is user+system time for the command and its descendants; it can exceed wall time because files run in parallel. Execution columns use Vitest durations including hooks, excluding collection/preparation; collection is shown separately. Summed file durations overlap and are not suite wall time.

The initial cold ROM baseline took 26m 12.6s (slice import 15.2s plus new anchors). It is context only, not the speedup denominator. After the harness/key changes, all 45 anchors were genuinely rebuilt via `chainAnchor` twice: initially in 148.65s wall / 335.72s CPU, then after the runtime fix in 140.12s wall / 276.35s CPU, with three seed processes. Every final save was byte-identical to its original. The first post-splitting `check` took 34.94s, dominated by typecheck at 34.3s after invalidation; its next warm run was 11.25s. The first check after the game change took 40.03s, typecheck 39.1s; the next warm check took 16.34s at load 27.2–30.3. The primary after-check figure above is the median of three final warm repeats, not the fastest run. Earlier checks were 20.03s then 14.93s; caches were not purged, so there is no clean cold-check comparison.

## What changed and what was verified

- **Field ticks:** CPU profiling of CP15 found two complete world views per field tick, both used only for their map-load count (popup and music observers). Actor previews and Distortion World geometry dominated the view cost. The observers now share one view on ticks, resets and loads, in the original order. The new regression rejects the original two-view implementation in a control run; existing popup/audio and full replay checks remain. No contract or importer-output change was needed.
- **Slice reuse:** `prepareRomCache()` already imported once, and the warm baseline did not rebuild it. `romSlice()` intentionally still returns a fresh copy for callers that mutate fixtures. The checkpoint `storyGame` previously deserialized the same ~23 MB slice for each game (279 calls in the warm baseline). It now shares one deeply frozen input pack per worker; each game still validates records and builds fresh registries and mutable state. A new ROM regression proves shared records reject mutation and game state remains independent.
- **Avoid unrelated anchor invalidation:** the old anchor key hashed every package, including app/UI/render code. It now follows the headless game's runtime workspace dependencies, package manifests, data, harness and lockfile. UI/render/`*.test.ts` edits keep these anchors warm; relevant engine, data, dependency and harness edits invalidate them. Seven original-fixture regressions exercise the key, including its actual wiring. ROM identity, importer version/source key and replay-prefix text still contribute to the anchor path.
- **Timing cache isolation:** no-ROM runs previously overwrote skipped ROM files’ learned durations with zero, damaging longest-first scheduling. Vitest now keeps separate cache directories by ROM tier. A full no-ROM run left the Platinum timing cache byte-for-byte unchanged. For the final warm comparison, only duration metadata from the preceding successful full ROM run was relocated into the new tier directory; ROM imports and anchors were not copied. The baseline likewise had a prior completed warm ROM run.
- **Parallel files:** split M5 checkpoint halves, late-start shifts, branch seeds, M1 checkpoint/shift cases, trainer seeds, system scenarios and service scenarios. All original seeds, replays, delays, repeat/determinism checks, save round trips, battle/frame checks, partners and stub allowlists remain. The wrappers choose subsets; they use the same assertion bodies.
- **Keep full prefixes where they prove something:** all three full-chain anchor proofs remain intact, twice from a new game with intermediate save checks and final anchored-state comparison. M1 checkpoint/late-start chains still run the opening. Rock Smash still runs CP4 and checks cumulative wild-battle counts. A save omits battle history and transient modes, so replacing those prefixes with an anchor would weaken their checks.
- **Collection:** move ROM byte reads/decoding into `beforeAll` in four files. No-ROM global setup lazily avoids the importer graph. With neither ROM environment variable set, `pnpm check` skips collection of `*.rom.test.ts`; the baseline audit found zero active cases in those files. Plain `rom.test.ts` keeps its original-byte rejection case. Direct `pnpm test` and ROM-file runs retain normal skip behavior. With either ROM variable set, `check` applies no additional exclusion.

The normalized ROM scenario inventory expands each old four-delay loop before comparison: 1,993 before, 1,996 after, **zero missing**, three added regressions. Raw ROM tests: 1,843 passed / 6 skipped before; 1,990 passed / 6 skipped after. The extra 144 reported cases expose existing delay iterations as separate tests, not new coverage. Files: 263 → 328. The assertion-expression AST audit of the five moved/refactored helpers was identical. No existing test was deleted or classified as redundant.

No-ROM `check` retains all 1,318 originally active cases and adds the key-wiring and field-view regressions: 1,320 passed / 28 skipped. An unfiltered no-ROM `pnpm test` also passed exactly those same 1,320 active cases (676 skipped), proving the collection filter removed no active check coverage. Lint and typecheck passed alongside the pack replays. Importer output and `IMPORTER_VERSION` are unchanged.

## Worker experiments

Original no-ROM suite, same six-CPU affinity, two orders reversed to reduce order bias. All runs passed 1,318 active cases. Times are external wall seconds; shared load makes small differences uncertain.

| Pool | Workers | First | Second | Median |
| --- | ---: | ---: | ---: | ---: |
| forks | 3 | 16.78 | 20.63 | 18.70 |
| forks | 4 | 17.18 | 13.52 | 15.35 |
| forks | 5 | 16.33 | 17.54 | 16.94 |
| forks | 6 | 10.84 | 15.67 | 13.26 |
| threads | 5 | 22.84 | 17.04 | 19.94 |
| threads | 6 | 17.88 | 22.78 | 20.33 |

Six forks won both unit comparisons with five. A full ROM experiment with six forks passed all cases but took 14m 23.3s and 3,037.61 CPU seconds, worse than the baseline. Five forks also passed every case but took 17m 9.5s and 2,972.86 CPU seconds. Six is retained after the runtime fix. These experiments differed in contention and Vitest's learned scheduling data, so they do not isolate a universal worker-count effect. Isolated CP4 and CP15 A/Bs in raw/frozen/frozen/raw order showed no frozen-pack CPU regression; all four runs of each replay had identical ticks, assertions and final state. CP15 before the world-view fix used 24.20–25.37 CPU seconds (27.67–35.31s wall); after, 20.55–20.62 CPU seconds (24.80–28.66s wall), with identical work and final state. These focused runs were also contended; the full-suite timings remain the primary comparison.

## Twenty slowest baseline files and why

M5 story games also paid for repeated pack deserialization, and every field tick built two full world views; the specific serial work is listed below. All paths in this table are under `tests/integration/` and end in `.rom.test.ts`. For a split file, **after total sums every replacement part**; longest part is the largest single file. This avoids claiming a quarter of the work as the whole improvement. Seconds, rounded to two decimals.

| Baseline file | Before | After total | Longest part | Parts | Why |
| --- | ---: | ---: | ---: | ---: | --- |
| `checkpoints-m5c-anchor` | 236.89 | 223.07 | 223.07 | 1 | Full CP1–19 chain twice, reload saves checked against the chunk’s anchors, plus the anchored end-state comparison. Kept intact. |
| `checkpoints-m5a-late-1` | 187.52 | 188.92 | 56.68 | 4 | CP5–8 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5b-anchor` | 184.91 | 151.88 | 151.88 | 1 | Full CP1–13 chain twice, reload saves checked against the chunk’s anchors, plus the anchored end-state comparison. Kept intact. |
| `checkpoints-m5a-late-3` | 182.33 | 168.99 | 50.30 | 4 | CP5–8 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5b-late-2` | 174.40 | 168.94 | 51.38 | 4 | CP9–13 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5a-late-2` | 166.85 | 150.84 | 42.60 | 4 | CP5–8 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5c-late-1` | 166.60 | 148.91 | 43.63 | 4 | CP14–19 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5c-late-2` | 163.73 | 147.13 | 39.66 | 4 | CP14–19 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5c-late-3` | 158.99 | 151.95 | 47.43 | 4 | CP14–19 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5b-late-3` | 151.20 | 156.29 | 56.32 | 4 | CP9–13 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `checkpoints-m5b-late-1` | 143.85 | 138.00 | 44.20 | 4 | CP9–13 on one seed at all four shifts; walking, battles and grinding ran serially. Each shift now has its own file. |
| `sys-replays` | 127.99 | 176.44 | 60.64 | 5 | 24 system scenarios plus the pending-feature guard; Rock Smash replays CP4 and checks cumulative wild-battle counts. Split independent systems. |
| `checkpoints-m5a-anchor` | 113.07 | 71.14 | 71.14 | 1 | Full CP1–8 chain twice, reload saves checked against the chunk’s anchors, plus the anchored end-state comparison. Kept intact. |
| `m2a` | 86.50 | 100.16 | 39.64 | 3 | Nine trainer scenarios on three seeds, twice each; several replay the opening/CP2 prefix and inspect every battle/blackout frame. Split by seed. |
| `checkpoints-m5b-3` | 81.62 | 96.09 | 49.06 | 2 | CP9–13 twice on one seed, with save round trips; serial checkpoints and repeated pack deserialization. Split into two parts. |
| `checkpoints-m5c-3` | 77.21 | 60.56 | 33.70 | 2 | CP14–19 twice on one seed, with save round trips; serial checkpoints and repeated pack deserialization. Split into two parts. |
| `checkpoints-m5a-1` | 74.40 | 79.43 | 48.49 | 2 | CP5–8 twice on one seed, with save round trips; serial checkpoints and repeated pack deserialization. Split into two parts. |
| `checkpoints-m5b-1` | 71.17 | 70.31 | 47.24 | 2 | CP9–13 twice on one seed, with save round trips; serial checkpoints and repeated pack deserialization. Split into two parts. |
| `checkpoints-m5c-2` | 70.97 | 68.57 | 44.86 | 2 | CP14–19 twice on one seed, with save round trips; serial checkpoints and repeated pack deserialization. Split into two parts. |
| `checkpoints-late-3` | 70.78 | 71.99 | 21.23 | 4 | Entire opening→CP4 chain at four shifts on one seed, including seeded wild grinding; each shift now has its own file. |

Some split families have higher summed durations: systems 127.99s → 176.44s, trainer scenarios 86.50s → 100.16s. Their largest individual files fell to 60.64s and 39.64s respectively. Extra files repeat per-file setup and distribute work across workers; contention and JIT warmup also affect these sums. The measurements do not isolate those costs. The table retains the regressions rather than treating every split as a CPU win.

## Reproduce

Use the same Node version, machine and CPU affinity, with the ROM present locally. Run the exact command once to prime caches, then measure a second run. Keep the load trace and external wall/CPU totals beside the reporter JSON. Do not compare a cold first run with a warm second run as an implementation speedup.

```sh
mkdir -p .opensinnoh-cache/timing/rom
OPENSINNOH_TIMING_DIR="$PWD/.opensinnoh-cache/timing/rom" \
  OPENSINNOH_NDS_ROM="$PWD/Pokemon - Platinum Version (USA).nds" \
  /usr/bin/time -v taskset -c 0-5 pnpm test

mkdir -p .opensinnoh-cache/timing/check
OPENSINNOH_TIMING_DIR="$PWD/.opensinnoh-cache/timing/check" \
  /usr/bin/time -v taskset -c 0-5 pnpm check
```

Sample `/proc/loadavg` or `os.getloadavg()` every second while each command runs. The opt-in reporter writes `vitest.json`: file execution/collection/setup/preparation durations and test results. Worker probes use `pnpm test --pool=forks --maxWorkers=5` (or `threads` / other worker counts). The measurement process reads actual completed exit codes; all totals above include launcher/global setup time.

Local raw reports and load traces live in ignored `.opensinnoh-cache/test-speed/`: `before-rom-warm-2`, `final-rom-tier-warm`, `before-check-warm`, `tier-check-warm-*`, `pool-*`, and `comparison.json`. ROM-derived data and full test logs remain untracked.
