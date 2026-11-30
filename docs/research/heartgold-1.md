# HeartGold as a second base pack

A plan for ROADMAP.md's "HeartGold/SoulSilver as a second base pack: Johto and Kanto, the Pokégear, Apricorns, its
Safari Zone and Battle Frontier, with its own checkpoint suite". It builds on `hgss-import.md` (the October study of the
ROM's filesystem, formats and follower data) and does not repeat it. Plan only: nothing here is implemented yet.

**Sources.** HGSS names and understanding from `pret/pokeheartgold` at `1bb969ba758933a0bc319bbf4017ea0a2ffda588`
(2026-11-27), local in `reference-projects/pokeheartgold`. `hgss-import.md` pinned an AI-assisted fork; pret's tree
agrees on every count this plan relies on. Names, offsets and understanding only; no code, tables or assets are copied.
**Measured** below means a read-only check on the HeartGold US 1.0 ROM (`IPKE`, revision 0, SHA-1 `4fcded0e…`), keeping
only identity and aggregate results.

## 1. Where things stand today

- **The HGSS asset pack.** `importHgssFollowers` (`importer/src/hgss/followers.ts`, `follower-talk.ts`, `player.ts`;
  `HGSS_VERSION = 'hgss-6'`) turns the player's HGSS ROM into the add-on `hgss` (`HGSS_MANIFEST`: `addon`, `cosmetic`,
  `dependencies: { platinum: '*' }`). It holds the 566 follower sets, follower talk and Ethan's and Lyra's walking and
  bike sprites, and Platinum's party follower draws them. The app takes a dropped HGSS ROM as this add-on, recognised by
  `HGSS_ROMS[sha1]` (`app/src/import-worker.ts`). Its tests read `OPENSINNOH_HGSS_ROM`.
- **The executable side is done.** `nds/src/blz.ts` decompresses the ARM9 and the overlays (Nitro backward LZ), and
  `NitroFs.arm9Code()` / `overlayCode()` return the code as it sits in RAM. `nds/src/hgss.rom.test.ts` checks the
  claims this plan relies on: the identity, the ARM9's decompressed length `0x111EF8`, 127 of 129 overlays compressed,
  each overlay decompressing to its table size, and the follower tables' SHA-1s. All of these pass today.
- **Measured for this plan.** Map headers: 540 headers of 24 bytes at decompressed ARM9 `0xF6BE0` (`hgss-import.md`
  left this unvalidated). Every header's matrix, script, init-script, text, event and encounter references are in range
  of their archives. The follow modes count 42 prevent, 320 height-restrict and 178 allow, and none is 3. The region
  bit is 0 on 341 headers and 1 on 199. The next 24 bytes are not a header. The region's SHA-1 is
  `4c0f77d192eb7132c3861ac5b83795db4585ff4d`. Archive member counts:
  - matrices 288, events 491, areas 106, land chunks 676;
  - scripts 965, text banks 829, trainers 738;
  - HG encounters 142, SS encounters 142, Headbutt 540, Safari areas 12;
  - outdoor build models 340, room build models 222.

  For comparison, Platinum has 593 headers, 1,124 script files and 724 text banks.
- **The game profile is the `NewGame` record** (`contracts/src/records.ts`; `newGameRecord()` expects exactly one).
  Platinum's own systems are optional tables in it: `greatMarsh`, `distortionWorld`, `underground`, `contests`,
  `frontier`, `villa`, `seals`, `tv`, `journal`, `gyms`, `boat`, `spearPillar`, `townMap`, `title` and more. A base
  without a table has no such system. This pattern already carries the fixture and the demo, so it is the seam for
  HeartGold too. No new "game profile" layer is needed.
- **The app keeps one imported base.** `app/src/main.ts` picks `imports.find(m => !m.addon && m.importerVersion ===
  IMPORTER_VERSION)`, and a new import deletes any older import of its kind (`main.ts:193`). `?demo` and `?packs=` are
  the other sources. Saves and per-game settings are scoped by base (`game-scope.ts`): the imported game is unscoped
  (`main`), other bases add their id (`main:demo`).
- **Followers are already HGSS-shaped.** `world/src/party-follower.ts` implements HGSS's FollowMon movement. `Zone.follow`
  (`allow | height-restrict | prevent`) is the HGSS header field; Platinum fills it from a policy (`importer/src/followers.ts`).
  The story partner (`GameState.follower`) is separate and generic.
- **The German port is the wrong precedent for most of this.** `layout.ts`, `pnpm relocate` and a paths table move the
  same game's 186 pinned tables. HeartGold is a different game, with other archives, headers, opcodes and ids. The parts
  that do carry over: a per-build pin descriptor (offset, count, SHA-1), identity by whole-ROM SHA-1, and "same records,
  other ROM".

## 2. The engine's Platinum assumptions

The engine reads few literal `platinum:` ids: about 55 lines outside tests, half of them doc comments. The assumptions
sit in decomp names and numbers (`FLAG_GAME_COMPLETED = 2404`, `MAP_HEADER_POKEMON_LEAGUE = 172`), in Platinum-only
systems, and in the single-base plumbing. The classes:

- **(a)** shared as is;
- **(b)** parameterised per base, a value from the base's records instead of a constant;
- **(c)** Platinum only, where HeartGold needs its own code.

| Area | Where | Class |
|---|---|---|
| NitroFS, NARC, LZ/BLZ, messages, SDAT, g3d codecs | `nds`, `g3d`, `audio` | a |
| Runner, IR, labels, waits, ref operands, the TypeScript builder | `vm/src/runner.ts`, `packages/script` | a (the builder's op table is b) |
| Field: movement, collision, terrain, warps, NPC movement, trainer sight, weather, field effects | `world` | a, once the importer fills the same records |
| Party follower, follower talk runner, story partner | `world/src/party-follower.ts`, `GameState.follower` | a |
| Clock periods (HGSS `sTimeOfDayByHour` matches `core/src/clock.ts`) | `core/src/clock.ts` | a |
| Battle mechanics on `@pkmn/sim` gen 4, controller, catch/exp/money | `battle` | a; `ROM_NAMESPACE = 'platinum'` (`battle/src/sim/dex.ts:31`) is b |
| Pack loading, save pack-set rule, scoping | `core/src/packs.ts`, `game/src/save.ts`, `app/src/game-scope.ts` | a |
| Script command table, movement actions, script files and ranges | `vm/src/data/commands.json` (840 ops), `decode/decode.ts` (`platinum:` fallbacks) | b: a table per base |
| Badges (8, `platinum:BADGE_ID_*`), game version 12, native vars, pocket names | `vm/src/ops.ts:19`, `m1b-ops.ts:45`, `runner.ts:62,76` | b |
| Story constants: respawn, Pokémon League, Vs. Seeker and Safari flags, legendary music | `game/src/clear-game.ts`, `field-items.ts`, `field-moves.ts`, `battle-music.ts`, `world/src/world.ts:93`, `mapchange.ts`, `core/src/field-systems.ts` | b |
| Pokédex (Sinnoh order, bank 697), Town Map grid, diplomas | `menus/src/pokedex.ts`, `town-map.ts`, `diploma.ts` | b |
| Start menu entries | `menus/src/start-menu.ts` | a, plus a Pokégear entry |
| Save state: `poketch`, `poffins`, `sealCase`, `fashionCase`, `contestPhotos`, `journal`, `tv`, `DW_*` are required | `game/src/save.ts` (schema 24), `contracts/src/state.ts` | b: empty for HGSS (decision 6) |
| Title, Rowan's intro, the briefcase starter scene | `app/src/title/`, `menus/src/rowan-intro.ts`, `app/src/starter/` | c |
| Pokétch (25 apps), Underground, contests, Distortion World, Villa, Poffins, seals, TV, Great Marsh, Sinnoh gym scenes, ships | `menus/src/poketch/`, `vm/src/*-ops.ts` (about 20 files), `world/src/distortion/`, `world/src/gyms/`, `render/src/distortion/`, `gyms/`, contracts (3,563 lines) | c: unused by HGSS |
| Frontier VM (204 commands) and facility logic | `vm/src/frontier/`, `frontier-commands.json` | b: HGSS has the same five facilities and its own 208-command VM |
| Importer orchestration, the 186 pinned tables, `names.json` | `importer/src/platinum.ts` and friends | c: an HGSS importer beside it, reusing the format readers that `hgss-import.md` §2 marks the same |
| ROM recognition, one base import, the add-on picker | `nds/src/supported-roms.ts`, `app/src/main.ts`, `rom-check.ts`, `import-worker.ts` | b |

## 3. Script commands

- **Platinum:** 840 opcodes (0–839, `commands.json`). The ROM's scripts reach 720 of them (`remaining-ops.md`). The
  frontier VM has 204.
- **HGSS:** 853 opcodes (0–852, `src/data/fieldmap/script_cmd_table.h`; `asm/macros/script.inc` gives operand layouts).
  About 335 are named only by number (`ScrCmd_596`), but every handler is decompiled C, so each one can be read. The
  field scripts use about 690 distinct commands (78,000 command lines over 965 files). The frontier VM has 208 entries
  (`gFrontierCommandTable`, overlay 80), still in assembly.
- **Overlap** (rough: an in-order alignment of the two tables by name and operand layout; both grew from Diamond and
  Pearl's table). About 640 HGSS opcodes line up with a Platinum command of the same operand layout, and about 240 of
  those also share a name. Of the 690 the scripts use, about 480 have a Platinum counterpart and about 200 do not.
  The numbers differ almost everywhere:
  - they agree through the flag commands (about `0x20`);
  - then HGSS runs one or two ahead (`message` 44 → `NPCMsg` 45);
  - from the 200s it trails Platinum by 15 to 100 (gives and takes, buffers, party queries).

  So no Platinum opcode number may be used for HGSS bytes, but most handlers can be shared by meaning.
- **HGSS only:**
  - followers: 601–604, the unnamed 596–610 block, 698, `FollowMonInteract` 711, 727, 783;
  - Pokégear and phone: 142–149, 430–431, 460–461, 613–614;
  - radio: 779;
  - Apricorns: 623–626, Kurt's 736 and 738;
  - Pokéathlon: athlete points 122–124, 611, 744–745;
  - Bug-Catching Contest: 785–790;
  - Safari Zone: 447, 791–792;
  - Johto and Kanto gym gimmicks: 314–331 (Violet's elevator, Azalea's spinners, Ecruteak's candles, Cianwood's winch,
    Vermilion's cans, Blackthorn, Fuchsia, Viridian);
  - the legendary cut-scenes: 755–769, 774;
  - Headbutt 754, Whirlpool 182, the Ruins of Alph 713–714 and 816, the soundplate 726, photos 615–618, the touch
    menu 746–747, Voltorb Flip (`CasinoGame` 780).
- **Platinum only:** the Pokétch, Underground, contests, the Distortion World, the Villa, Poffins, seals and TV
  commands, about 200 of Platinum's table.

## 4. Decisions to make up front (recommendation first)

1. **One base pack per edition: `heartgold` now, `soulsilver` once a ROM can be measured.** One importer
   (`importHgss(rom, edition)`) and one engine path serve both editions. The pack id, namespace, version value,
   encounter archive (HG `/a/0/3/7`, SS `/a/1/3/6`), title and edition branches differ. The reasons:
   - A save, a replay and a checkpoint belong to one edition. The scripts branch on the game version (the tower
     legendary, version exclusives), so a shared id would need an edition field threaded through saves and the
     pack-set rule.
   - SoulSilver's tables are unmeasured, so a shared pack could not be tested.
   - `heartgold:MAP_NEW_BARK` reads plainly.

   The id `hgss` is the asset pack's, so it is not free for a base. The cost: a mod for both editions is two packs,
   until a mod asks for more.
2. **The app keeps one import per base and asks which game to play** when more than one is imported (Platinum,
   HeartGold, the demo). The answer goes in a new device key, `lantern-nds:game`, and `?game=heartgold` sets it for
   dev and tests.
   - `main.ts`'s replacement rule becomes "replace the older import of the same base".
   - `SUPPORTED_ROMS` gains `base: 'platinum' | 'heartgold'`.
   - A dropped HeartGold ROM becomes the `heartgold` base. Options › DATA's "add the HGSS assets" still makes the
     add-on from the same file.
   - The imported Platinum stays unscoped. HeartGold is scoped like the demo (`main:heartgold`,
     `lantern-nds:mods:heartgold`), so no stored name changes.
   - The importer gets its own version constant beside `IMPORTER_VERSION` (`HEARTGOLD_VERSION = 'heartgold-1'`), and
     AGENTS.md's bump rule names both.
3. **The `hgss` asset pack stays a Platinum add-on, and the `heartgold` base imports its own art.** The base owns its
   followers, Ethan, Lyra and the follower talk in its own namespace (`heartgold:SPRITE_FOLLOWER_*`) through the same
   readers (`hgss/followers.ts`'s functions, called with the base's namespace). The add-on never loads on a
   HeartGold game, which would only duplicate the art. Its `dependencies: { platinum: '*' }` already says so.
   Mods that depend on `hgss` stay Platinum mods. One file then makes two imports, with the follower art stored twice (H1 measures how much).
   That is cheaper than a base that depends on an add-on, or an add-on that is sometimes a base.
4. **The follower system is shared.** The movement, the selection by species, form and gender, the shiny palette and
   the talk runner are the same code. HeartGold reads `Zone.follow` from its headers instead of Platinum's policy, and
   gets the full talk rules (its map sections, Shiny Leaves, Pokéathlon stats) that the Platinum add-on only subsets.
5. **One IR vocabulary, one decode table per base.**
   - A generated `vm/src/data/hgss-commands.json` holds names and operand layouts from `script.inc`, names only, made
     by the `gen-commands` tool pointed at pokeheartgold.
   - A checked alias list maps an HGSS opcode to an existing IR op where both handlers do the same thing
     (`NPCMsg` → `message`). Each entry is checked by reading both handlers.
   - Every other op gets its own name: the macro snake-cased, or `hg_cmd_NNN` when unnamed, so it cannot collide with
     Platinum's `scr_cmd_NNN`. The generator fails on a name that would mean two things.
   - Handlers are shared by IR name. Coverage and `classify` run per base. The TypeScript builder takes the op table of
     the mod's base.
6. **Platinum-only state stays in `GameState`, empty for HeartGold.** A HeartGold save carries an empty Pokétch,
   journal, TV and so on, as a new Platinum game does. Fields become optional only where an empty value cannot be
   built without Platinum records. No save schema bump unless that happens.
7. **Menus are drawn in Modern first.** The menus are headless models and replays never see their drawing, so the
   HeartGold party, bag, summary, PC and Pokédex start on the Modern drawings (OpenSinnoh's own, no ROM layout).
   Their Original drawings from HGSS art follow in H4. This keeps the ROM UI descriptors off the critical path.

## 5. Milestones

Build order, smallest playable first. Each lands on its own; sizes are rough working days. ROM tests read
`OPENSINNOH_HGSS_ROM`, the same variable as the add-on's, and skip without it. They share one import:
`hgssSlice()` in a new `tests/hgss-rom.ts`, cached like `romSlice()` and keyed by ROM SHA-1, `HEARTGOLD_VERSION`
and the importer's sources. Browser specs seed it with `seedHgssImport(page)`. The checkpoint suite is
`tests/hgss-replays/hg-cpN.replay`, chained from a new game like Platinum's cp1–24, and it never reuses a Platinum
flag or replay.

### H1. New Bark Town (large, ~10 days)

The HeartGold ROM is recognised and imported as base `heartgold`. The player walks around New Bark Town and its
houses: map, collision, NPCs standing and walking, day and night music. No story and no scripts.

- **nds:** HeartGold US 1.0 joins `SUPPORTED_ROMS` with `base: 'heartgold'`. SoulSilver stays add-on-only, and as a
  base it is refused in plain words.
- **Names:** `tools/names` gets a pokeheartgold mode that writes `importer/data/hgss-names.json`, names only. It covers
  `MAP_*` (540), flags, vars, species, items, text ids (`msg_0542_T20_00000`: numbered, not semantic), script labels
  (`scr_seq_T20_000`), SEQ names and movement actions. About half of the 2,246 flags are unnamed.
- **Importer** (`importer/src/hgss/base.ts`):
  - pins in the `TABLES` style: map headers (above), overlay 1's object resource table (sprite → model, through the
    `0xFFFF` sentinel) and the area light mapping;
  - adapters for the changed formats (`hgss-import.md` §2): the 24-byte header (day and night music, follow mode,
    region, map section, camera, weather), the land wrapper's soundplate prefix, the area record (prop set, texture set,
    animation file, building kind, light kind) with separate room and outdoor models and animation lists, and NPC
    sprites from the mmodel archive through an HGSS sequence adapter (`assets/poses.ts` assumes Platinum sequences);
  - shared readers: matrices, events, BDHC, textures, text and SDAT (`/data/sound/gs_sound_data.sdat`);
  - every zone is imported in full; the slice converts only New Bark's chunks;
  - a `NewGame` record that starts outdoors in New Bark with Ethan's sprite, message font and pockets, and no
    Platinum tables.
- **App:** decision 2 (one import per base, the game choice, `main:heartgold`).
- **World and VM:** objects keep their script ids. Talking to an NPC logs once that HeartGold scripts are not decoded
  yet and is counted, never silent.
- **Risks:**
  - The soundplate payload's meaning is unknown: keep it raw and ignore it, and say so in the import report.
  - Light kinds are mapped rather than indexed.
  - HGSS map props have animation dispatch that Platinum's prop animations may not cover (bike slopes).
  - The object resource table is unvalidated.
- **Done when:**
  - Unit tests with our own writers: the header bitfields, the soundplate prefix (empty, set, truncated), the area
    kinds and light mapping.
  - `heartgold.rom.test.ts`: all 540 zones import and every matrix, chunk, model, texture and sprite reference resolves.
  - A replay walks out of the player's house, into Elm's lab and back, and is blocked by a fence.
  - A headless sweep loads every zone.
  - `heartgold.rom.spec.ts`: import, choose HeartGold, walk, save, reload, CONTINUE, on desktop and phone. A Platinum
    save on the same device is untouched.

### H2. Scripts and the new game (large, ~12 days)

The title, Oak's intro and New Bark's story, up to the starter and the first step onto Route 29.

- **VM:** decision 5. `decode.ts` takes a command table and a namespace. HGSS movement actions, standard-script and
  script-id ranges (`std_script.h`), and the hidden-item, trainer-approach and field-move script ids are per base.
  `opensinnoh coverage --base heartgold` runs.
- **Ops on the path:**
  - messages, menus, movement, flags and vars, and the gender-switched message box;
  - `PlaceStarterBallsInElmsLab`, `SetStarterChoice`, `NameRival`;
  - the Pokégear given by Mom: the registration ops are real, the app opens in H5;
  - phone-call triggers, logged until H5.
- **Screens:** the HGSS title (its own importer, as Platinum's `importer/src/title/`) and Oak's intro (naming, gender),
  as new headless models beside `rowan-intro.ts`. The starter choice is the lab's scripted one, not the briefcase.
- **Risks:**
  - About 245 of the commands the scripts use are numbered only, so each needs its handler read before it is
    classified.
  - A wrong operand layout desyncs a file, so the decoder must end every file cleanly, as Platinum's does.
  - Text control codes and the 9-bit packed strings.
- **Done when:**
  - All 965 script files decode with no unknown op.
  - Coverage lists every reached op.
  - `hg-cp1` (new game → starter → Route 29) passes on seeds 1–3 with a save round trip, with no stub on its path
    outside a short allowlist.
  - A browser spec plays the intro on desktop and phone.

**H2 as built (the story to the starter).** The importer resolves every event's script id to its label (objects and
their trainers, background and coordinate events, the level scripts, the facing tile's behaviours, the new game's init
script); hidden items and the facing-tile field moves wait for their tables. The path from the bedroom to Route 29 runs
on shared handlers plus HeartGold's own (vm `hgss-ops.ts`): the gender message box, the touch screen's YES/NO as the
YES/NO window, Elm's starter choice as a choice window (Chikorita, Cyndaquil, Totodile at level 5) with the balls on his
table as props, `SetStarterChoice`, the friend's sprite, the party species buffers, the Pokégear's cards and phone book
(`GameState.pokegear`; the app opens in H5), and the following Pokémon's scene commands (ours stays drawn only). The
new game starts from Oak's intro's result: hg-cp1 begins in the bedroom. `NameRival` is not on this path (the rival is
named after Mr. Pokémon), and no phone call rings on it. `hg-cp1` passes on seeds 1–3, twice and with a save round trip
(heartgold-cp1.rom.test.ts), and in the app on desktop and phone (heartgold-story.rom.spec.ts).

**H2: the hg-cp1 stub allowlist.** No script command is a stub on the path. Three engine logs remain:
- `audio:sequence-missing`: HeartGold's sequences carry no source index (the engine's own sounds use Platinum's
  numbers), so the scripts' sounds, fanfares and music changes are silent until the audio lane maps them.
- `game-records:none`: HeartGold's game stats (game_stats.c, another numbering) are not read; no records or trainer score.
- `duplicate-local-id`: New Bark's Elm (object 5, no hide flag) stands off to the east from the map's load, and the west
  exit's scene adds him again (ShowPerson), as on the DS; the world gives the id to the one the script adds.

### H3. Battles (large, ~10 days)

- **Data:** personal data, learnsets, evolutions and moves through the shared readers. Items (HGSS pockets and ids).
  The 738 trainers, with the gender and ability override byte. The 196-byte encounters: morning, day and night grass,
  Surf, Rock Smash and rods; the radio and swarm slots are read now and used in H5. Battle music and backgrounds from
  the header.
- **Battle:** `ROM_NAMESPACE` becomes the base's namespace. The battle scene from HGSS's battle graphics. Battle
  messages. HGSS's trainer AI (`trainer_ai.c`; the same bytecode family, its own constants). Money from the badge count
  (16 badges). Standard balls; the Apricorn balls come in H6.
- **Risks:** battle animations live in overlay 7, still about 800 functions of assembly. The animation-script and
  particle formats look like Platinum's but are unproven. Until they are, a move with no imported animation plays none
  and is counted.
- **Done when:**
  - `hg-cp2`: Lyra's catching demonstration, wild battles on Routes 29–31, Mr. Pokémon's egg and the first rival
    battle, with a blackout case.
  - Battle controller tests on an HGSS trainer with the override byte.
  - A ROM test that every trainer party and encounter slot resolves.

### H4. Menus and services (medium, ~10 days)

- **Menus:** the start menu with the Pokégear entry, the party, summary, bag (HGSS pockets), Bill's PC, the Johto
  Pokédex (regional order from the base), the trainer card (16 badges), naming, marts, the Pokémon Center and the Day
  Care. They are on Modern first (decision 7), then the Original drawings from HGSS's art through new `ui2d`
  descriptors (`hgss-import.md` §2 names the archives).
- **Done when:** a replay heals, buys, moves a Pokémon to the PC and uses an item. A browser spec opens each menu on
  desktop and phone in both drawings.

### H5. The Pokégear (medium, ~10 days)

- **The device card:** it takes the Pokétch's place on the DS bottom-screen card. The `NewGame` record names the base's
  device.
- **Apps:**
  - the map (Johto and Kanto, Fly from it);
  - the phone: contacts from `pmtel_book`, scripted calls (`SetPhoneCall`, `RunPhoneCall`), random calls on the
    seeded stream, rematches (HGSS's in place of the Vs. Seeker), gifts, Mom's savings;
  - the radio: stations by region and time, the Pokémon March and Lullaby changing encounter rates, the Hoenn and
    Sinnoh sounds swapping encounter slots, and Unown's station;
  - the configure screen.
- **Contracts:** `PokegearState`, phone contact and radio show records. A minor bump.
- **Risks:** phone call timing is driven by steps and time, so it must be deterministic in replays. The radio shows'
  text assembly.
- **Done when:**
  - Elm's first scripted call.
  - A registered trainer's rematch call.
  - The March doubling encounters, as a statistical test on the seeded stream.
  - Fly from the map.
  - A browser spec of the card.

### H6. Johto, first half: to the fourth badge, with Apricorns (large, ~15 days)

- **Field moves:** Cut, Headbutt trees (`/a/2/5/2`), Rock Smash finds, Strength, Surf and Flash.
- **The story to Ecruteak:** Sprout Tower, the Slowpoke Well, the Ilex Forest shrine, and the Burned Tower with the beasts set roaming.
- **Gyms:** Violet (the elevator), Azalea (spinners and switches), Goldenrod and Ecruteak (candles and the hidden
  floor), with their ops from 314–331.
- **Apricorns:** trees (refreshed daily on the clock), Kurt and the seven Apricorn balls with their catch formulas, as
  `battle/src/catch.ts` already does Platinum's balls.
- **The Bug-Catching Contest**, a scripted session with its own encounter table.
- **Follower talk** with the full rules.
- **Done when:** `hg-cp3` to `hg-cp6`, one per badge, and a catch test per Apricorn ball.

### H7. Johto, second half: the League (large, ~15 days)

Cianwood (the winch), Olivine, Mahogany and the Lake of Rage, the Radio Tower, Blackthorn, Whirlpool, Waterfall and
Rock Climb. The Bell Tower legendary cut-scenes (755–769). Victory Road, the Elite Four, Lance, the Hall of
Fame and the credits.

- **Done when:** `hg-cp7` to `hg-cp12`, ending after the credits and the reset.

### H8. Kanto and Red (large, ~15 days)

The S.S. Aqua, Kanto's eight gyms (Vermilion's cans, Fuchsia's invisible walls, Viridian), the Power Plant, Snorlax,
the Kanto roamer, Mt. Silver and Red.

- **Done when:** `hg-cp13` to `hg-cp22`, through Red, and a roamer test.

### H9. The Safari Zone and the Battle Frontier (large, ~15 days)

- **The Safari Zone** (Route 48): its 12 area types (`/a/2/3/0`), the player's block layout, objects that change the
  slots over days, the Safari Ball and HGSS's Safari Game, as Platinum's `safari-ops.ts` does the Great Marsh.
- **The Battle Frontier:** Tower, Factory, Hall, Castle and Arcade, the same five as Platinum's. The facility rules and
  scenes reuse `vm/src/frontier/` with an HGSS 208-command table.
- **Risks:** HGSS's frontier VM and most of overlay 80 are still assembly. Read its handlers before trusting the
  Platinum match.
- **Done when:** a Safari replay with a layout change, a catch and the timer; a replay per facility (a won set), as
  Platinum's frontier replays.

### Later, not in this plan

- SoulSilver: measure its tables, the SS archive and the edition branches, and run the suite on an SS ROM.
- The Pokéathlon: not on the roadmap item; overlay 96 is about 1,400 functions of assembly.
- Voltorb Flip, the photo album, GB Sounds, the Ruins of Alph puzzles beyond their scripted parts, and the
  Pokéwalker (an infrared device, out of scope like wireless).
- Mods on HeartGold: `opensinnoh new --base heartgold`, eject.

## 6. Decompilation state, for sizing

pret/pokeheartgold has about 10,600 C functions and 18,500 still in assembly (a rough count of function starts). In C:
every field script handler, the battle engine and controller, the trainer AI, the Pokégear, phone and radio, the
Safari Zone, Apricorn trees and follower talk. Mostly assembly:

- the Pokéathlon (overlay 96, about 1,400 functions);
- battle animations (overlay 7, about 800);
- the PC box (overlay 14, about 700);
- the Frontier (overlay 80, about 700);
- much of the field overlay 1 (about 1,300).

Where the plan touches those (H3 animations, H4 PC, H9 Frontier), budget time to read assembly.
