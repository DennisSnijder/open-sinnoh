# Performance budgets

The target is the original's 30 Hz logic and a steady 60 fps display on a mid-range 2022 phone, inside fixed memory,
storage and download budgets. The numbers live in `tools/perf-budgets.json`. `pnpm perf` (`tools/perf.ts`, checks in
`tools/perf-check.ts`) measures them. Every number is an upper bound.

## Profiles

- **desktop:** 1280×720, DPR 1.
- **phone-4×:** 390×844, DPR 3, touch, CDP CPU throttling 4×. This approximates a Pixel 6a or Galaxy A53, which run
  browser JS about 4–5× slower than an M1 Max.
- **phone-6×:** the same with 6× throttling, the pessimistic case for a warm phone. It is informational, except its
  60 Hz frame row and the dropped-tick row.

All profiles use the real GPU, not the test suite's SwiftShader. The scenes are the bedroom, Route 201, Jubilife,
Hearthome, Eterna, Canalave, Distortion World B1F, the full Pokédex and bag (standing still, then a cursor step four
times a second), a single battle, a doubles battle and the title.

## Budgets

| Budget | Number |
|---|---|
| Logic rate | 30 Hz with **0 dropped ticks** over a 10 s walk and a battle turn, every scene, phone-4× and phone-6× |
| Frame work (tick + render + UI per display frame, wall clock) | phone-4× **p95 ≤ 8 ms, p99 ≤ 12 ms**; phone-6× **p99 ≤ 16.7 ms**; desktop p99 ≤ 4 ms |
| Single tick | phone-4× p99 ≤ 4 ms, max ≤ 16 ms |
| Render resolution | Field, battle and title 3D at most **2 device px per CSS px** on coarse pointers (render scale Auto). Pixel art stays on whole device pixels. |
| JS heap | **≤ 150 MB** after a forced GC in any scene; **< 10 MB growth** over 20 zone round trips |
| Renderer memory (desktop Chromium, private footprint) | In game **≤ 450 MB**, import peak **≤ 540 MB** |
| GPU memory (estimate) | Live texture bytes ≤ 64 MB, geometry buffers ≤ 32 MB |
| Storage | Base pack in IndexedDB **≤ 130 MB**; a save ≤ 2 MB; the kept Platinum ROM about 105 MB, only where there is room |
| The `hgss` add-on (Johto) | Its PackData JSON **≤ 24 MB** (read and checked at every boot, Johto on or off) and its assets **≤ 80 MB** in IndexedDB; with it and Johto on, the boot to a ready game at most **4 s** more than Platinum's alone (tests/browser/johto.rom.spec.ts). Measured at hgss-16: 21.9 MB, 75.5 MB; at hgss-8 the boot was 2.6 s against 1.9 s (desktop, dev server); headless, its records add 78 ms of parsing and 106 ms of loading to Platinum's 92 and 128 ms |
| Quota | The import refuses to start when `navigator.storage.estimate()` leaves **< 250 MB** free. The ROM is kept only when the next import still has that after it |
| JS bundle (gzip) | ROM page before a ROM is picked **≤ 300 kB**; game JS ≤ 1.65 MB; import worker ≤ 600 kB; the opt-in error-report chunk ≤ 40 kB and the mod apps' sandbox (QuickJS, loaded for a mod that needs it) ≤ 260 kB, both counted apart from the game. Measured on 25 December 2026: 88, 1518, 535, 29 and 252 kB, so the sandbox is nearly full |
| Load | Return visit to an interactive title **≤ 3 s** at phone-4×; CONTINUE to the first field frame ≤ 2 s at phone-4×; first visit to an interactive ROM page ≤ 4 s on Lighthouse's slow-4G profile (1.6 Mbps, 150 ms RTT) |
| Import | Desktop ≤ 25 s; a reference phone ≤ 60 s (manual) |

Renderer memory is the private footprint, not RSS: RSS counts shared mappings and freed pages the OS has not reclaimed.

The audio thread has 2.7 ms per block of 128 samples (48 kHz), so no work there may grow with an archive. A wave is
decoded when a note first plays it (`packages/audio/src/wave.ts`). Decoding whole archives as they arrived took 9.4 ms
for the largest (`WAVE_ARC_BASIC`, 163 waves, which most of the music uses) and over 1 ms for some twenty others; now
reading that archive takes 0.1 ms, and the worst block of the music measured 0.5 ms (desktop, node).

## Running it

- `pnpm perf`: the ROM run on all three profiles. It needs `OPENSINNOH_NDS_ROM` and skips cleanly without it.
  `--profiles=` and `--scenes=` narrow it.
- `pnpm perf --bundle`: the built app's JS sizes. Run `pnpm build` first. It needs no ROM or browser.
- `pnpm perf --fixture`: heap growth over zone round trips on `packs/fixture`. It needs no ROM.
- `pnpm perf --lab --label=x`: the same steps on any build, to compare two: Jubilife (walking, standing, the start menu,
  the full Pokédex and bag) and a wild battle (intro, command prompt, turn), per profile and visual style, three runs. It prints frame work, the
  display interval, 2D and GL calls per frame and the browser's CPU ms per second, and judges no budget. Call counts do
  not depend on the machine's load; frame work and CPU do, so compare them only between runs on an equally quiet machine.
  `--cpu` writes self time by function instead (one run; its frames are slower).

- `tsx tools/menu-steps.ts`: what one step of the cursor costs the main thread in the start menu, the bag and an item's
  actions, script to layers, on `packs/fixture`. It needs a server (see its head) and no ROM, and judges no budget: run it
  on two builds to compare them.

The ROM run writes `test-artifacts/perf/<section>.json`, prints each budget row and exits 1 on any miss, naming the
number and the budget. It is not part of `pnpm check`: frame numbers need a quiet machine and the real GPU.

**CI.** The `budgets` job in `.github/workflows/ci.yml` (manual trigger) runs `pnpm build && pnpm perf --bundle
--fixture`. It writes the numbers to the job summary and fails over budget. Frame-time rows are never judged on CI
runners (software GL, two cores).

**On a device.** Add `?perf` to any build for a small HUD with p50/p95 frame ms, dropped ticks and the heap where the
browser reports it. Players who allow error reports also send an anonymous performance summary per session: device
class, the graphics chip's maker, the window's size (to 100 px), DPR and render ratio, the visual style and whether it is
eased, frame work and frame interval, dropped ticks and import seconds. It carries no game state and is off when reports are off.

## Automatic quality

A device that holds the enhanced field under about 38 fps, or the DS look under about 28, eases it on its own (`docs/decisions.md`
has the rules). CINEMATIC has three stages (`easeSteps`, enhanced/config.ts): the water's mirror and the blur go first, then the shading, the sun and the clouds, then every pass but the colour. SUBTLE has two (one on a phone), the DS look one. A stage that does not help leads to the next; when the last does not help either, all of the trial's are taken back.
`lantern-nds:auto-quality` keeps the answer: `eased-1`, `eased-2`, `eased` (all stages), or `off` once the player has picked a style by hand.
The browser specs and `pnpm perf` store `off`: software GL would set it off, and a measured look must stay the same look.

## What the desktop approximation misses

CPU throttling slows only the main thread, and the desktop GPU draws every frame. So these are not measured locally:
- the phone GPU filling a DPR 3 screen, the likely phone bottleneck;
- thermal throttling over a session;
- Safari on an iPhone: its memory limits and speed (the specs do run in its engine, see `docs/browser-tests.md`);
- Android's slower storage;
- the import on a phone, since the import runs in a worker.

Timers have about 0.1 ms resolution without cross-origin isolation, so sub-0.1 ms ticks read as 0.

A real-device check covers these:
1. Pick the ROM and import it, timed.
2. Install as a PWA.
3. Play 20 minutes from Twinleaf to Jubilife, with a wild and a trainer battle.
4. Read p95 frame ≤ 16.7 ms and 0 dropped ticks from the HUD in Jubilife and in a battle.
5. Rotate mid-message, background the app and return.
6. Relaunch offline to CONTINUE.
7. Export and import a save.
8. Confirm the OS did not reload the tab during the session.

## Platform notes

- iOS Safari has no page Fullscreen API and no vibration API. There is no fullscreen button or haptics row there; the
  installed app is fullscreen. Wake Lock works in an installed iOS app (16.4+), and the setting shows only where the
  API exists.
- `beforeinstallprompt` exists only in Chromium. Safari installs from its Share menu.
- Safari can delete a site's data after seven days of use without a visit; a Home Screen app is exempt. The two do not
  share storage.
- Web Audio follows an iPhone's silent switch.
- Measured in Playwright's WebKit on the Mac (27 December 2026): the import of Platinum 13 to 14 s and 730 to 790 MB in the
  page's process, against 450 to 500 MB in Chromium; a return visit is at the title in about a second. WebKit lets its heap
  grow with the machine's memory: told that it has an iPhone's 4 GB (`JSC_forceRAMSize`), it takes 600 to 680 MB. Whether an
  older iPhone allows that much is not known: the import is the first thing to try on one.
- The service worker precaches the whole build at install. A new version waits and offers "Restart to update"; it never
  swaps mid-session. A stale dynamic chunk is retried once, then the crash screen offers a reload.
- The manifest's screenshots show the ROM page only, never ROM content. `tools/manifest-screenshots.ts` regenerates
  them.
