# Starter choice (the briefcase scene)

Sources: decomp `src/choose_starter/choose_starter_app.c` (launched by `ScrCmd_StartChooseStarterScene`,
`res/field/scripts/scripts_route_201.s` `Route201_Briefcase`), `res/text/unk_0360.json`. 30 Hz frames.

## 1. What the DS shows

**Screens.** Main engine only: BG0 is 3D, BG1 the message window, BG3 three name windows (their EN text
is blank padding: entries 4–6 are `garbage`), OBJ the cursor. The backdrop is `0x08C3` (dark green). The
scene fades in from black (6 frames) and out to black (6 frames).

**3D** (all from `graphic/ev_pokeselect.narc`, edge marking dark grey, toon shading, one white light
pointing into the screen, `(0, 0, −1)`):
- the grass floor `pmsel_bg` (member 9) at (0, −28, 40), scaled 3.5 × 1 × 3.5, turned 180°;
- the closed briefcase `psel_all` (member 1) with its opening clip (member 0, 41 frames);
- once that clip ends: the open briefcase `psel_trunk` (member 8) and the three balls `psel_mb_a/b/c`
  (members 3/5/7, each with a 73-frame wobble clip 2/4/6) at (−44, −4, 32), (0, −4, 62), (38, −4, 26).
  The selected ball loops its clip; the others rest at frame 0.

**Camera.** Target 0, distance 300, pitch −30°, FOV index 22° (the half angle, as on the title). After the
briefcase opens it moves over 6 frames to pitch −50°, distance 200, target z 36 (integer linear steps).

**Sequence.** Fade in → 36 frames (bag sound) → opening clip → camera move → 6 frames → the
briefcase intro line (entry 0, waits for A) → the choose prompt (entry 7) → the cursor shows. Left/right move it (no wrap); A confirms.

**Cursor.** A white pointing hand (members 10–13: NCGR, NCLR, NCER, NANR; one 32×32 cell, origin at its
centre) at (78, 55), (130, 82), (172, 50) per ball, bobbing `sin` over 32 frames × 8 px.

**Pop-up.** On A: a 128×128 software sprite (member 14, scanned 4bpp, palette 15: a white disc ~96 px
wide) and the Pokémon's front sprite both move from (cursor x, cursor y + 48) to the screen centre
(128, 96) and scale 0.4 → 1 over 6 frames; then the cry.

**Confirm.** The message window (tiles (4, 19), 23×4, the options' message frame, text colours from
palette 16) shows entry 1–3 for the slot: the species' category and name wrapped in a `{COLOR n}` … `{COLOR 0}`
pair, a line break, then the take-it question (`COLOR n`: palette colours 1 + 2n / 2 + 2n: red, blue,
green), and a YES/NO menu at
tiles (23, 12). YES ends the app; NO shrinks the pop-up back (−2 frames a step) and returns to choosing.
The DS shows no type; the name sits in the message with the species' category.

## 2. ROM files

| Asset | `graphic/ev_pokeselect.narc` | Format |
|---|---|---|
| Closed briefcase + opening clip | 1, 0 | NSBMD, NSBCA |
| Balls + wobble clips | 3/5/7, 2/4/6 | NSBMD, NSBCA |
| Open briefcase, floor | 8, 9 | NSBMD |
| Cursor | 10–13 | NCGR, NCLR, NCER, NANR |
| Pop-up disc | 14, 15 | scanned NCGR, NCLR |
| Message / name-window colours | 16, 17 | NCLR |
| Texts | pl_msg bank 360 | entries 0–3, 7 |

## 3. Our version (one screen)

- **Import** (`packages/importer/src/choose-starter.ts`): six glTF models `MODEL_CHOOSE_STARTER_*` (the
  g3d path, clips kept), and `ui2d` sheets `choose_starter/cursor`, `preview_window` and `text_colors`
  (palette 16 as a 16×1 image). Pokémon pictures are the existing `pokemonSprites`. The view finds these by
  id in the base pack's namespace; the fixture has original versions (a crate, lanterns, a pointer).
- **The VM runs the scene** (`packages/vm/src/starter-scene.ts`, `start_choose_starter_scene`), tick by tick, so replays,
  tests and the screen go through the same steps: `fade-in` 6, `closed` 38, `opening` 41 (the case's sound,
  `SEQ_SE_DP_BAG_030`), `camera` 14 (7 moving, 7 at rest), `talk` (entry 0 at the player's text speed, waits for A; then
  entry 7), `choose`, `preview` 7, `ask` (the cry, entry 1–3 at once, YES/NO), `return` 4 after NO or B, `fade-out` 6.
  `ScriptView.starterScene` has the step, its frame, the cursor and the question. `panel` is a `choice` only in
  `choose`, so `until choice` finds it, and `until yesno` the question. Moves, picks and answers play
  `SEQ_SE_CONFIRM`; a move against the end is silent. Up and down move the hand too (not on the DS).
- **Touch** (the DS has none here): a tap on a ball picks it up at once, one on YES or NO answers, and one anywhere is A
  while a line prints or waits. They reach the VM as panel touches on its choice rects, so recordings hold plain input.
- **The view** (`packages/app/src/starter/`) draws the tick's picture. The game holds on black until the scene's art is in,
  so the case never opens unseen. A base without the art (`ui2d/choose_starter/cursor`) shows the lines, the choice panel
  and the YES/NO box over the field.
- **Composition**: the floor fills the view (the backdrop takes the floor texture's edge colour); the DS view stands in the
  middle on every screen, with room for the open lid (its rim is 54 px above the DS view). The disc comes to rest in front
  of the lid, 1.5 times the DS's size, clear of the balls (the DS's covers them). The windows are the player's message
  frame and the standard window, at the DS's places (the message 6 px higher, so all fits 720 px at 3×). The Pokémon's
  types are tags over the message window; the DS shows none. The 3D draws at DS-pixel size; every scale is whole in device
  pixels.
- **Asks follow the species, not the slot**: the ask is the bank entry (1–3) naming the species now in the
  slot; if none does (a mod's own species), it is "NAME!" and the slot entry's question line.
- **Reduced motion**: open at once, final camera, no bob, pop or wobble. The ticks are the same.
- HeartGold's `choose_starter` is a plain choice window (`Runner.chooseStarter`), not this scene.

Left: edge marking and toon shading.
