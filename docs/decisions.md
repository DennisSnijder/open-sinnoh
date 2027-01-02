# Design decisions

Design decisions and the reasons for them, by topic. Each bullet states the current decision; history is
kept only where it explains a non-obvious why. Names in `code` are our own; names in CamelCase or
SCREAMING_CASE without a path are the pret pokeplatinum decompilation's (the decomp). The contract
changelog lives in [`docs/contracts.md`](contracts.md); scope and the core rules are in
[`docs/scope.md`](scope.md).

## Principles and rules

- **Platinum first.** The full Platinum experience is the product. HeartGold/SoulSilver content, mods and expansion
  packs are optional extras on top of a Platinum save, for players who want more after the story. HeartGold as a
  second standalone game was paused after its fourth milestone (it stays behind `?heartgold`, unextended); its
  readers feed the Johto expansion (docs/research/johto-expansion.md).
- **Bring your own ROM.** The engine reimplements Platinum's systems and reads the player's own ROM
  to import it. We never ship or commit a ROM, anything extracted or derived from one, or screenshots of
  ROM content. ROM-derived output stays in local caches and ignored test artifacts.
- **The one exception:** the landing page (`site/shots/`, the site's link card) shows a small, curated set
  of gameplay screenshots and clips captured from OpenSinnoh, compressed for the web. No extracted asset files,
  audio or ROM data.
- **Supported ROMs** are pinned by whole-file SHA-1: Platinum US rev0
  (`ce81046eda7d232513069519cb2085349896dec7`, `packages/nds/src/supported-roms.ts`) and rev1 (every file and the arm9 the same; only
  overlay 94, which we do not read, differs), European English rev10
  (`6b1bd310a0f7293b0d6b260cc6684183146270cc`) and German rev0 (`5d009a175c77d4387cde26d34efb71aee825a938`); HeartGold US 1.0 as the `heartgold` base game (`SupportedRom.base`), and HeartGold and SoulSilver rev0 in English (US), German, Spanish and Italian as the `hgss` add-on (`HGSS_ROMS`). Anything else is refused with a clear message. We hash the file as given, with no
  normalisation (the tail fill changes the hash). The European and German dumps we measured lack the 168-byte signature in the
  header (0x378 on), which the US dump has; whole dumps (`8d15cd44…`, `d40f19ac…`, as the DS Pokémon hacking guide lists them) are
  the same builds and supported too; so for the French, Spanish and Italian rev0, whose hashes are in the README. Each table is still checked by its own SHA-1, so another difference would stop the import.
- **References.** `reference-projects/` is a local, gitignored checkout of pret/pokeplatinum. It has no
  licence, so it is used for names, offsets and understanding only; no code or assets are copied. Code is
  read closely only from permissively licensed tools (apicula, NitroPaint, nitrogfx, VGMTrans) and copied
  from none. GBATEK is the hardware reference. Research notes describe comparisons in words; browser
  checks measure our own renders.
- **ROM tables are located by offset and checked by SHA-1.** Source code holds names, char codes and the
  decomp's `#define` constants, never ROM-derived values. An unexpected table, pointer or enum value fails
  the import.
- **Prove first, harden second.** Keep it simple: no speculative abstraction, no defensive code for
  impossible states, no silent fallbacks. Validate strictly only at boundaries (ROM, packs, saves, user
  input) and fail loudly on internal invariants.
- **Unimplemented script commands log once and are counted in coverage.** They never crash and never
  pass silently. Stubs fall back by name bucket (0 in destination vars, empty text buffers, no wait).
- **Faithful by default; departures are labelled.** Where we change DS behaviour (a quality-of-life option,
  a readability tweak) the code names it as not DS, and replays run the DS behaviour.
- **One screen.** No split DS screens anywhere, the title included. The DS bottom screen's content is a
  card or overlay on one composed screen, shown only while it has content.
- **Licence:** MIT.
- **Naming.** The project is OpenSinnoh. Packages are `@opensinnoh/*`, environment variables
  `OPENSINNOH_*`, the local cache `.opensinnoh-cache/`. Names already stored in players' browsers and
  files keep their pre-rename strings, so stored imports and exported saves keep working without a
  re-import: the localStorage keys `lantern-nds:*`, the IndexedDB databases `lantern-nds` (imports) and
  `lantern-nds-saves` (saves), the save format id `lantern-nds-save`, glTF `extras.lantern`, and the
  `Lantern_*` engine text ids in imported packs.

## Architecture and packages

- **Packages:** `nds` (NitroFS, LZ10, BLZ), `g3d` (NSBMD/BCA/BTA/BTP to glTF), `importer`, `contracts`,
  `core`, `vm`, `world`, `game`, `battle`, `menus`, `services`, `text`, `audio`, `render`, `ui`, `app`,
  `cli`, `sandbox`, `script`. Packages depend on `@opensinnoh/contracts` and `@opensinnoh/core`; where one needs
  more it declares the package it uses and imports it by name, never by its files, and never in a circle (`tools/packages.test.ts`).
- **Simulation tick = 30 Hz.** The decomp's main loop runs once per two vblanks; only the print task runs
  twice. Every timing ported from a SysTask counts one decomp frame per tick. Rendering interpolates at
  display rate. We swept for code that ran two decomp frames a tick (gauges, cut-ins, fades, evolution,
  the catch, key repeat) and fixed it.
- **Determinism.** The game is a pure function of seed, inputs and the clock option. Saved RNG streams:
  the main stream (`GameState.rng`), `encounterRng`, `fieldRng`, and per-object wander streams seeded
  from (game seed, zone, local id). The DS uses one global LCRNG; separate streams keep systems from
  shifting each other's draws, and keep old replays stable when a system becomes real. Draw counts and
  distributions follow the decomp; cartridge-exact interleaving does not.
- **State is plain JSON.** VM and world state serialize; saves are canonical (flags, vars and items
  sorted by id) so the save round trip is byte-identical.
- **The world owns movement, fades and the camera; the VM owns the message box, YES/NO, menus and the
  touch panel** (`ScriptView`). The renderer only draws `FieldView`; it never changes game state.
- **Menus are headless models** (`packages/menus`). The DOM draws their `AppView` only; taps send element
  ids (`InputFrame.tap`), so the browser runs exactly what headless replays run. A script op that opens
  an app yields until it returns. While an app is open the field and VM do not step.
- **Sound never gates state or timing.** Waits use lengths measured at import, never the audio clock.
- **Presentation is drawn only.** Bobbing platforms, weather fades, ghost props and similar effects run
  on render state, so replays and saves do not change with them.
- **The battle engine is a lazy chunk**; the game does not tick while it loads, replays preload it. A failed load is
  tried again at the next battle. That works in Chromium only: WebKit remembers a failed import until the page goes, so
  there (and after a deploy, whose old files are gone) the screen asks for a reload, with the last idle moment written
  to the suspend slot whatever the suspend option says.
- **A lost WebGL context holds the game** until the browser gives it back (the field comes back whole); after five
  seconds on screen without it the reload screen asks, with the place kept the same way.

## Contracts and versioning

- **`packages/contracts`** is the one cross-package surface (records, views, hosts); `packages/core` holds
  the game-agnostic pieces (IDs, PRNG, JSON Patch, semver, script IR, replay grammar, pack loader).
  `CONTRACTS_VERSION` is semver: a minor bump for new or changed shapes, a patch for additive or
  documentation changes. Each bump gets a line in `docs/contracts.md`.
- **`IMPORTER_VERSION`** (`platinum-N`) bumps on any change to importer output, or browsers keep a stale
  cached import. The HGSS asset pack has its own version (`hgss-N`; `hgss-followers-N` before the rename).
- **The save schema** has its own version with migrations from every earlier version (tests per step).
  An added optional field or union member needs no migration; a bump still lets an older build refuse a
  newer save cleanly.
- **Parallel branches** merge with `pnpm merge:main`: it resolves both-sides version bumps (one past the
  larger) and leaves every other conflict to git. A script, not a
  git merge driver: drivers need per-clone config, and git never runs one when both sides bumped to the
  same value.

## Importer and pack format

- **IDs** are `namespace:NAME`, decomp constant names unchanged (`platinum:MAP_HEADER_TWINLEAF_TOWN`,
  `platinum:FLAG_*`). Records without a decomp name use `platinum:<kind>/<index>`. Script labels are the
  `ScriptEntry` name, else `platinum:<file>/<n>`.
- **Numbers belong to a namespace** (Johto J1, docs/research/johto-expansion.md decision 2). A record's `sourceIndex` is
  its game's number, unique per registry and namespace. The loader refuses a duplicate (contracts `checkNumbers`).
  Every lookup by number names the namespace it means (core `bySource`): a script's game, the record's own game (a
  zone's sprite vars, a matrix's tile behaviours, a trainer's defeated flag), or the base game (the engine's systems,
  its sounds, the menus, the journal). Species, moves, abilities, items, types, natures and growth rates share one
  numbering (`bySharedSource`), unique across namespaces. Field effects, battle animations and props are not looked
  up by number, and the loader does not check them: their numbers repeat by design. A record's own number checked
  against a game's constant counts only in that game (`hasNumber`: Platinum's boulder sprite, the fog that Defog clears).
- **Other builds of Platinum** (German first, then French, Spanish and Italian) are the same importer with a per-build layout: each pinned table's
  offset, SHA-1 and, where it differs, row count (`packages/importer/src/layouts/`, generated by `pnpm relocate`,
  the pins it can't prove placed by hand in `tools/relocate-pins.ts` with a reason), and the paths of the files the
  build keeps in its own language folder (`/resource/ger/`, `fra`, `spa`, `ita`: the same files in each, NitroFs `paths`). No other code branches on the build.
  The European English build needs neither: its tables are in their US places (an empty layout); only its Game Corner
  differs (no playable slot machines, as in every European build), which the slot replays already skip on.
  The text ids hold because every bank has the same messages. Our own texts in the game's screens (the modern options,
  the objectives) are in each language too, chosen by the pack's `NewGame.language` (decomp `LANGUAGE_*`), which is also
  the language new Pokémon get.
- **Japanese and Korean Platinum** are builds too, with fewer text banks: the US numbers stay the names of all text, and one
  map per language (`packages/nds/src/text-banks.ts`) says which banks a build lacks, which it has more, which are shorter
  and which words we add for ours, checked against the ROM at every import. A bank the map does not declare is an error. A message slot that no script filled prints as nothing, as on the DS (the Japanese and Korean games have a few);
  it is logged, and the US replays allow no log.
- **Korean particles** (은/는, 이/가, 을/를 …) are part of the slot in the ROM's text, so the importer keeps them (`{var 0 2}`)
  and `fillVars` picks the form from the letter before it, by the rule of the ROM's own routine (0x0200C4F0): a final consonant
  or none, ㄹ counted as none for 으로. Everything that fills a slot goes through it; `tests/integration/particles.rom.test.ts`
  runs the ROM's routine over every letter.
- **Japanese screens** follow the Japanese game where it differs: a second font for all but messages (`NewGame.menuFont`; Korean has
  one too, the western games have the same font twice), full-width digits wherever the engine puts a number into a text (only the five-digit
  trainer ids of the link screens are half-width there), the Trainer Card's places between its painted units (overlay 71), the
  Pokédex's units after the player's bare height and weight (overlay 21), Easy Chat's kana table (overlay 20), and the windows that stand
  elsewhere (berry tag, summary's info page, scratch-off prizes, Poffin Case, Castle items). OpenSinnoh's words are kana with full-width spaces where the ROM's font draws them, which has no kanji, and normal Japanese elsewhere.
- **Packs:** `pack.json` manifest, `PackData` registries, `RecordPatch` (RFC 6902 JSON Patch), load order
  base, then add-ons, then mods; later packs win. Records are strictly validated on every load; dangling
  references are reported by `opensinnoh check`, not by `createGame`.
- **Models are glTF 2.0** (JSON + PNG). DS material state (polygon alpha, cull, fog flag, lit vs vertex
  colour, polygon ID) goes under `extras.lantern`. Three.js loads it natively, Blender exports it, and
  modders need no custom tooling. Texture animations (frame swap, SRT scroll, pattern) are our own JSON
  next to the model.
- **Characters are not models:** a sprite set is a PNG atlas plus frame and animation JSON, drawn on one
  billboard quad. Shaped billboards (a non-square quad, such as the Galactic HQ doors) are model objects.
- **Everything is PNG plus a record; no runtime palettes.** Shiny sprites are a second atlas;
  backgrounds are rendered per time of day. Platinum's Pokémon pictures are decrypted with the LCRNG
  (front to back, unlike D/P).
- **Texture sets per DS set index;** materials bind by name to the area's set, as on the DS. A name the
  set lacks draws untextured and logs once. A chunk from a neighbouring area (land and props) binds from its own area's
  set when the loaded set lacks the name (our wider view sees chunks the DS never shows).
- **Build models with a material/shape list draw untransformed** (`build_model_matshp.dat`), which is how
  Twinleaf houses hide their own door.
- **Records stay procedural for sound:** SSEQ bytecode and SWAR files as assets, banks as JSON, lengths
  measured at import. Nothing is pre-rendered.
- **Format findings:** interiors use an orthographic camera; rev0 overlays and arm9 are uncompressed;
  land chunks carry no textures; fonts are Game Freak's 2bpp NFGR, not NFTR; the ROM's 2D NARCs use LZ10
  only.
- **Kept ROM oddities** show in the import report rather than being fixed (warps to `MAP_HEADER_DYNAMIC`,
  a bg event past its file's entries, build models in no area's prop list, which the DS draws as a dummy
  box and we drop).
- **Import in a worker.** The worker gets the `File`, hashes it once, then reads ranges (`RomSource`), so
  the ROM buffer is not live for the whole run; the pack JSON is encoded in pieces. It writes IndexedDB
  itself; the meta row is written last, so an interrupted import never counts.
- **The import gives memory back itself.** The browser's garbage collector runs a few times in an import, so buffers nobody
  reads any more pile up. `release` (nds) empties them (`ArrayBuffer.transfer(0)`; `structuredClone` with a transfer list
  does not free them in Chromium): the pieces read for the SHA-1, the encoders' scratch, the ROM's ranges before saving,
  each asset once stored. A range asked for again is not read again, and the pack's JSON is made last.
- **Platinum's assets are stored during the import** (`ImportOptions.save`), not held to its end: Safari lets its heap grow
  to two or three times what is alive, so a megabyte let go is worth more than one there. The meta row is still last, and
  over the same import already stored nothing is written early, so a killed one leaves the old one whole. HeartGold and the
  Johto add-on still hold theirs. With the above, the peak went from 580 to 490 MB (Chromium).
- **fflate is patched** (`patches/`): it made new tables, 200 KB, for each of the import's 12,500 pictures, 2.6 GB in all.
  A call that compresses all of its data now uses the last one's, cleared. The bytes are the same.
- **Import integrity:** at boot each import's file count and pack data are checked against its meta row. A partial base import returns to the ROM page and keeps the saves; a file lost later
  throws `ImportIncompleteError`; the next start repairs it from the kept ROM, or asks for the file. An import needs 250 MB free
  (checked with `estimate()` before the ROM is read); a quota error removes the partial pack.
- **The Platinum ROM is kept on the device** (`kept-rom.ts`, `convert-again.ts`), so an update with a new importer converts it
  again by itself: updates come often, and the file may be on another device. One file in the browser's private file storage
  (OPFS), apart from the imports' database, without the cartridge's empty end (about 105 of 128 MB). Read through a sync
  access handle: as a `File`, Safari took 250 MB more at the peak. Its SHA-1 is checked before every conversion, and a
  damaged copy is deleted. It is a convenience: with too little room for it and the next conversion after it, or in a
  browser that refuses, the import counts all the same and an update asks for the file; and it gives way to a ROM the
  player imports. A conversion starts by itself once per importer version (marked before it starts); one that was cut off
  waits for the player's button, so a phone short of memory cannot loop. There is no way to save the ROM back to a file.
- **The HeartGold ROM is kept too, for those who add it** (owner; it was not at first, as it doubles the room: 121 MB more).
  Its importer changed six times in five days, and a save that uses HeartGold does not open until it is imported again. The
  same design in a folder of its own, `kept-rom-heartgold/`: versions before it take any ROM in `kept-rom/` for Platinum's.
  - *Platinum and the saves come first.* HeartGold's copy is the one that goes when there is no room for Platinum's import, its
    conversion, an upgrade, its copy, or a save (`save-room.ts`). It is kept only when the room for the next conversion is
    left after it, as Platinum's.
  - *An update converts it after the game's*, one at a time, by itself once per add-on version. The game plays without
    HeartGold, so a conversion that was cut off or failed is said once, with a button, beside Start playing; later starts
    open the game, and ADD in Options › Data (or at the title) converts the copy instead of asking for a file.
  - Who added HeartGold before it was kept adds it once more at the next importer change; no importer was bumped for it. The
    HeartGold game (the preview) keeps none.
- **A small change of the importer upgrades the stored import** (`import-upgrades.ts`, `import-steps.ts`, `upgrade-import.ts`) with
  steps from one version to the next, so it costs the player neither the ROM nor the minutes of a conversion. A list and no
  more: not every bump has a step, and without a whole chain the bullets before and after this one hold.
  - *Whole at every moment.* The import is changed where it is, in one transaction of the browser's database that holds the
    records, the changed assets and the row that says its version. Closed tab, killed page, full disk: the browser applies
    all of it or none, so what is stored is the old import or the new one, and the next start sees which. Only what changes is
    written (the records are 28 MB), never a second copy of the 120 MB. A second tab that did the same first is found inside
    the transaction, by the row. Saves are in another database, which it does not open.
  - *The key stays* `romSha1:` and the version that first made the import, as a new key would mean a copy of every file. The
    row's `importerVersion` is what counts. The "checked by this build" stamp goes by the key, so it is dropped first.
  - *When it fails.* A step that throws is a bug: it is reported, and the start goes on as if there were no step. Storage that
    refuses (a full disk) is not: the old import stays, and the page asks to try again, since removing it would cost the
    ROM. An upgrade that never came to an end three times (the page dies of it) is not tried a fourth.
  - *Proof.* A test runs the old importer out of git and compares every byte with a fresh import (`docs/development.md`).
- **Re-import notice:** without a kept ROM or steps, an import from an older `IMPORTER_VERSION` asks for a re-import with a calm
  notice. Saves live in their own database that no import touches, and the base pack's version is fixed,
  so the save still loads. Once that old import is gone the page would be the stranger's: a save alone is enough for
  "Welcome back" and "your save is safe" (`saved-game.ts`), and while a game is stored the page has a way back to it.
- **A refused file is told by its content** (`rom-check.ts`): the page reads the first 512 bytes and says what the file is and
  what to do next, before a worker starts. Only the whole file's SHA-1 decides what imports. A trimmed ROM is filled up
  to the cartridge's size with 0xff first (a `Blob` of the file and its missing end, so no second copy in memory).
- **One import bar** (`import-progress.ts`): the importers' stages weighed by their measured time, in five steps a player can
  read. It gives no countdown: real imports took 25 seconds to 5 minutes. The browser asks before the page is left during one,
  and a mark in `sessionStorage` tells the next page that it was cut off (iOS has no such question).
- **Cosmetic packs** (`cosmetic: true`) may touch only `sprites` and `followers` and bind no scripts.
  Saves ignore them when checking the pack set, so adding or removing the HGSS add-on keeps progress.
- **What we wrote ourselves comes from the app, not from the import** (`packages/game/src/own-records.ts`: the `Lantern_*`
  and `OpenSinnoh_*` texts, the objective table, HeartGold's missing menu words). `loadGamePacks` lays these records over
  the imported base game, before any mod, so the browser, the command line and the tests all get them, mods patch them as
  any record of the game, and correcting one is a normal update that makes nobody import again. They replace what an older
  import has and are added to one without them. They are checked at every start, the new-game record they sit in too: some
  ten milliseconds. Platinum's importer writes none of them since `platinum-125`, the first version with an upgrade step;
  HeartGold's still does. Game UI strings always come from the imported text banks.
- **The names a new game starts with are the game's own** (`platinum-125`): the boy's of the counterpart texts and the first
  of Rowan's for the rival, so the German game has Lucius and Lutz where it had Lucas and Barry. The player's choice in the
  intro replaces them; a game started without the intro has them.
- **HeartGold is a base game of its own** (docs/research/heartgold-1.md; H1, New Bark): one base pack per edition
  (`heartgold`; SoulSilver later), its own importer (`importer/src/hgss/base.ts`, version `HEARTGOLD_VERSION`) beside
  Platinum's, reusing Platinum's readers where the formats match (matrices, events, BDHC, textures, text, SDAT, the land
  and build model converters, parameterised by namespace and archive) and adapters where they changed (the 24-byte
  header, the land's soundplate prefix, the area record, the 36-byte camera, overlay 1's object resources). Its pinned
  tables are by offset or RAM address and SHA-1, as Platinum's. No Platinum system is in its `NewGame` record, so its
  game has none; the record's Platinum-only fields became optional where an empty one cannot be built (`pokeBall`,
  `repelWoreOff`, `hatchEgg`, `gameRecords`: contracts 0.58.0), and Platinum's field systems (system vars by Platinum's
  numbers) are off for it.
- **HeartGold's events run their scripts** (H2, `heartgold-6`): the importer resolves every event's script id as
  script_manager.c does (a global range's file, else the map's file, id − 1) to a decoded label: objects (and their
  trainer, by `scriptIds`), background and coordinate events, the level scripts (on load, transition, resume, the frame
  table) and the facing tile's behaviours (field_control.c's table, in `scriptIds.tileBehaviors`). The new game runs its
  init script (scr_seq_0149) as Platinum runs 9600. An id the file lacks, and script 0, are dropped and reported.
  Hidden items (their item table) and the facing-tile field moves are not wired yet; `ObjectEvent.script` is gone.
  H4 gave the engine's own sounds roles (below), so the sequences carry HeartGold's own numbers again.
- **HeartGold's title and Oak's intro** (H2's screens): one full-bleed screen each, as Platinum's. The title is Ho-Oh's
  scene (its sky is part of the model), its sparkles as `TitleScreen.effects`, and the camera's looped flight
  (`TitleModel.path`, the decomp's script: hold, then 5 units a frame per axis); the model is drawn at the origin with
  the DS's (30, 95, 0) moved into the camera. Our wordmark replaces the logo, as on Platinum. Ho-Oh blends nodes (SBC
  NODEMIX), so g3d reads the envelope table and writes weighted glTF skins at the DS's rest pose; Platinum's models have
  none, so its import is unchanged. The sparkles twinkle (`TitleModel.patterns`). The pattern and colours the DS binds
  to Ho-Oh name only the sparkles' materials, so they change nothing there and are left out (the importer checks it).
  Ho-Oh's cry waits for the cries (H3; in the report).
  The camera is the DS's (its position, target and 32° view; landscape shows 1.3× its field), so Ho-Oh fills the frame as
  it fills the DS's lower screen, and its wings pass behind the wordmark (the DS shows its logo on the other screen).
  The wordmark is drawn above the 3D, as on Platinum: the HeartGold spec checks it is whole and on top at six moments
  of the flight and logs how much of its box Ho-Oh's body covers.
- **Oak's intro** (`NewGame.intro: 'oak'`, menus `oak-intro.ts`): a headless model beside Rowan's, drawn by the same
  scene with the base's `intro/*` sheets. On one screen: no CONTROL INFO (as Rowan's), the topic menu and YES/NO are
  choice windows, the gender's two frames replace Oak (the DS's lower screen), and Marill is its OBJ sprite with its
  animations. The time of day's words read the device's clock. HeartGold's NO to "Your name is …?" goes back to the
  gender, as on the DS; the rival is named in Elm's lab (H2's scripts), so the intro returns the default. No intro skip
  (Rowan's skips to his own gender question). The new game starts where the DS leaves the player: the bedroom, (6, 6).
- **HeartGold speaks Platinum's menu names** (H1): the menus ask the base for Platinum's message names. hgss-names.json
  pairs each name with the HeartGold message whose English text is the same in both decomps (925 of 1,281, ids only);
  OpenSinnoh's own option words are reused. H4 pairs the reworded ones by hand with HeartGold's message for the same
  moment (`REWORDED_MENU`; where it orders or drops slots, `uiTextSlots` renumbers its `{var N}` to the menu's
  arguments), writes our own words for labels it draws as pictures or has none of (three pocket names, the options'
  descriptions, the bag's close row), and reports Platinum-only systems' names apart (`ui-text-platinum-only`).
- **The engine's own sounds by role** (H4): the menus, field, battle controller, title and VM play their own sounds by
  Platinum's sequence numbers (and names); `engineSequence` answers those from the base's `NewGame.sounds` (every
  Platinum SDAT name HeartGold's SDAT has too, the same DP-era sound, plus hand pairs: the evolution, level-up, heal,
  surf and bike music; a role where HeartGold plays another sound at the same moment: `start-cancel`), and without a
  table by `sourceIndex`, so Platinum is unchanged. Data numbers (scripts, move animations, door records) are the base's
  own (`sourceIndex`; the battle's `se` beside the controller's `engineSe`). A key the table lacks plays nothing, logged.
- **HeartGold's menus on Modern first** (H4, decision 7): the shared menus run on its records; screens whose original
  drawing needs Platinum's art draw the CSS stand-ins the fixture uses until HeartGold's art is imported. Its start menu
  is the list, not the DS's touch grid: BAG, the card, SAVE and OPTIONS show once their FLAG_GOT_* is set and POKéGEAR
  after BAG (`NewGame.startMenu`), which opens a placeholder (logged) until H5. The card has sixteen badges and its stars
  by flags (`NewGame.cardStarFlags`; the Frontier star waits for H9). The Pokédex is Platinum's model on the johtozukan
  order and HeartGold's zukan_data (no area lists: its zukan_enc is another format). Marts: the common mart's tiers
  become `minBadges` and the special marts are numbered; HeartGold's script asks BUY or SELL itself, so its MartBuy and
  MartSell open the list directly (`start`). Its PCs are room models 0x21 and 0x8A; behaviour 0x80 is Platinum's TABLE.
  The slice takes Cherrygrove's Pokémon Center and mart and Route 34's Day Care for the services replay.
- **HeartGold's battle records through Platinum's readers** (H3, data): `importPokemonData` takes a base's files, tables
  and names (`PokemonDataBase`) instead of a fork: HeartGold's personal data, learnsets, evolutions, moves, items and
  trainers are Platinum's formats. Its items take their data member from the ARM9's `sItemNarcIds` (not Platinum's
  in-order rule); its prize multipliers come from overlay 12's {class, multiplier} rows, a class without one taking row
  2's as the DS does; the last three trainers (the partner rivals) are past the message offsets and have no field
  messages. No marts or tutors yet (H4).
- **HeartGold speaks Platinum's battle vocabulary** (H3): its decomp names the same values otherwise (EVO_FRIENDSHIP is
  EVO_LEVEL_HAPPINESS, MOVE_EFFECT_HIT is BATTLE_EFFECT_HIT, TRMSG_INTRO is TRMSG_PRE_BATTLE), and the shared engine
  switches on Platinum's names, so its records take Platinum's name for each value: tools/names/hgss.ts writes the
  natures, types, egg groups, growth rates, evolution methods, move classes, ranges and flags, battle effects, hold
  effects, pockets and message types in Platinum's names after checking HeartGold has as many. Species, moves, items,
  abilities, trainers and classes keep HeartGold's names (`heartgold:TRAINERCLASS_RIVAL`).
  The battle's strings are paired by English text like the menus' (737 of 745; the rest are empty texts in the report),
  and Platinum's bank names the battle and pokemon-data.ts read (`TEXT_BANK_MOVES_USED_IN_BATTLE`, …) are `TextBank`
  records over HeartGold's msg members, found through the decomp's readers.
- **The trainer override byte is in the PID** (H3): HeartGold's party byte after the IV scale forces the gender (the
  PID's low byte becomes the form's gender ratio ± 2) and the ability (bit 0), and, as on the DS, the changed byte stays
  for the party's later Pokémon. The importer bakes it into each `TrainerMon.pid`, so the battle needs nothing new.
  Its trainer Pokémon have full friendship, none with Frustration (`TrainerMon.friendship`).
- **HeartGold's encounters in the shared table** (H3): the morning species are `land`, the day (and evening) and night
  ones `variants.day` and `variants.night`, which the field's `landSlot` already reads by period; Rock Smash is
  `rockSmash`; the radio and swarm species are kept as `variants` by the slot each replaces (unused until H5).
- **HeartGold's battle scene through Platinum's 2D import** (H3): `importBattleArt`, `importBattleButtons`,
  `importPokemon` and `importTrainerSprites` take where a game keeps its art (`BattleArtLayout` and friends; Platinum's is
  the default, its output unchanged by hash) instead of a fork. HeartGold's BG archive is Platinum's layout with the
  palettes 4 members later; its platforms and thrown balls come from overlay 12's and overlay 7's tables, the healthbox
  parts from overlay 12, the move palettes from overlay 6, each pinned by RAM address and SHA-1. Zones name their
  backdrop from the header's BattleBg. Backdrops and terrains take Platinum's names by position, but for HeartGold's
  five League rooms (WILL … LANCE). Its battle backgrounds' NCGRs count a trailing block the files leave out: the 2D
  reader accepts missing whole trailing blocks only. Not yet: the caught ball's stars, the window frames (the
  textbox draws its plain box), Kanto's music and the cave's forced night palette.
- **HeartGold's battle music in code** (H3): as Platinum's (battle-music.ts), by HeartGold's class and species names
  (BattleSetup_GetTransitionAndMusicParam: Johto and Kanto leaders, Rockets, the legendary trios; a double plays the
  trainer music but for the Rockets, Red and the Kimono Girls), its sequences by id since they carry no sourceIndex. A
  battle is HeartGold's when its enemy class or wild species is. The eyes-meet music is imported per trainer from
  `sTrainerEncounterMusicParam` (Johto's column).
- **HeartGold's trainer AI is Platinum's script** (H3): its trainer_ai overlay holds the same bytecode and helper tables
  byte for byte (Platinum's SHA-1 pins), with the same 109 commands and constants, so Platinum's reader and interpreter
  run it (`heartgold:TRAINER_AI`). The one difference is the item routine: HeartGold reaches item slot i only when
  alive ≤ count − i and stops at the first item that applies (`AiScript.itemAi: 'heartgold'`).
- **HeartGold's move animations through Platinum's VM** (H3): SPA 486/486, the effect sprites byte for byte Platinum's,
  overlay 7's command table Platinum's 0–84 plus three of its own; its import runs Platinum's animation pieces on its own
  archives and overlay 7's tables. The five scripts using HeartGold's commands (85 a brightness flash, 86 an offset
  SwitchBg, 87 a flag jump) are left out and play the generic hit, counted; the background palette animation (flags
  0x80/0x100) is logged as `anim:bg-palette-anim` and not drawn.
- **HeartGold's reworded battle messages** (H3): the 8 battle strings HeartGold words otherwise (Bill's PC, a white
  mist, a YES/NO box) are paired by hand in tools/names/hgss.ts with its message for the same moment.
- **HeartGold: preview behind `?heartgold`** until it is playable (main deploys to production): off, a HeartGold ROM on
  the game's picker is the follower add-on as before, no game choice shows and the ROM page reads as before; `?heartgold`
  turns it on for the device (`lantern-nds:heartgold-preview`, a stored name that never changes), `?heartgold=0` off. The
  gate is one function (packages/app `heartgold-preview.ts`; the worker gets it in its request): removing it is making it
  return true.
- **One import per base game, and a choice** (H1, with the preview on): a new base import replaces the older import of the same base;
  with two games imported the ROM page asks which to play at each launch, the last choice first (`lantern-nds:game`,
  a new device key; `?game=` decides for dev and tests). Platinum's saves and settings stay unscoped; HeartGold's are
  scoped (`main:heartgold`, `lantern-nds:mods:heartgold`), so no stored name changes. The follower add-on loads only
  with Platinum: HeartGold draws its standing Pokémon from its own follower sets.
- **HGSS add-on** (optional, US 1.0 HeartGold/SoulSilver, pinned SHA-1s): imports the
  566 follower sets from the decompressed ARM9 tables into a cosmetic `hgss-followers` pack, stored as
  its own IndexedDB import and kept across base re-imports.
- **The HGSS import is an asset pack** (`hgss`, 1.0.0; was `hgss-followers`): an add-on (`"addon": true`) any mod may
  depend on (`"hgss": "^1.0.0"`) and name by id, its follower sprites named by species, so that later HGSS art joins one
  pack rather than one add-on per feature. The rename bumped its import version (`hgss-6`): players add their HGSS ROM
  again, as on every earlier bump; rewriting stored imports in place was not worth a migration. The stored meta marker
  (`addon: 'hgss-followers'`) keeps its old name; saves never recorded the pack (cosmetic), and an old save that listed
  it drops the entry as a removed pack. `hgss-7` (numbers per namespace): a follower's shiny sprite no longer shares the
  plain one's number; players add their HGSS ROM again.
- **The `hgss` add-on holds Johto** (J1, `hgss-8`, 1.1.0; docs/research/johto-expansion.md decision 1): the hidden
  base's readers split into shared pieces (`hgss/field.ts`, `texts.ts`; the namespace a parameter, `hgssCommands(ns)`),
  so the hidden base imports as before (by hash) and the add-on imports Johto's 341 zones (header region bit), every
  script and text, the trainers, encounters, marts, the 69 HGSS-only items and the sound archive (no cries) in `hgss:`.
  What names a species, move, ability or shared item names Platinum's record by number. Kanto is left out; warps into
  it are dropped and listed. The follower and player sprites no longer carry numbers: the add-on's sprite numbers are
  the object sprite ids of Johto's zones. Battle backdrops are Platinum's of the same BattleBg number. Johto's Pokémon
  Centers are blackout spawns (sSpawnMaps rows with the blackout bit; not Mom's house); their recover script is
  HeartGold's (`std_whited_out_to_pokecenter`). Item 424 is Platinum's HM05 (Defog) until Whirlpool's milestone.
- **HeartGold and SoulSilver in four languages** (docs/research/hgss-roms.md). One layout per language, as the two versions of a
  language have every table at the same place; each table is checked by its SHA-1, so a wrong layout stops the import. Four
  of the ROMs we have; the other four are accepted by the SHA-1 of a public list, as both their language and their version
  are measured. A SoulSilver gives its own wild Pokémon, rock items and credits title. The story is HeartGold's for both: Johto's
  scripts ask for the version (still 7) to choose Ho-Oh's way, on which the expansion's end is written. No screen calls the
  player's ROM HeartGold: it is "HeartGold or SoulSilver" where it is asked for and "your Johto ROM" after that. A second
  one replaces the first.
- **Johto speaks the add-on's language, the menus Platinum's.** Nobody is refused for having them in two languages: places,
  people and items of Johto are named by the ROM they come from, Pokémon, moves and every menu by Platinum. The import says
  its language (`GameTables.language`), and what we wrote for Johto follows it (game `johto-words/`). The one text that stands
  in both, the start menu's objective, is in Platinum's language, with the local names when the two agree and the English ones
  when they do not. Names of every language in the sentences of every other would be twenty tables.
- **The add-on is no longer cosmetic** (J1): a save records it, and it comes and goes as a mod does. A save made
  without it loads with it; one that stands in Johto or holds something of it refuses without it, naming what uses it.
- **A pin nobody has measured on a build is marked, not assumed** (`UNMEASURED`, `importer/src/layout.ts`). A table added
  since the last German `pnpm relocate` would fail the SHA check and with it the whole German import. Such a table is
  looked for by its content (the US SHA-1, one match only), a file by its name; without it the import reports it and its one feature is off.

## Saves and storage

- **Saves happen only between scripts.** The DS saves only from the field menu, so nothing is lost, and
  there are no continuation stacks to persist. Saves are refused while an app is open or the field is
  mid-slide.
- **Old saves are proved with real ones.** A migration's unit test has the save its writer imagined. `pnpm test:old-saves` has each
  public beta's own code write its saves and plays on from them here (docs/testing.md). It found what no migration knew:
  v0.9.0-beta gave the Journal without its flag, and the item stopped the game. A repair like that (`journalOfOldSave`,
  `formDetectionOfOldSave`) runs at every load, not as a version's step, since a later release may have saved the game again.
- **A blackout ends a walk with a partner** (Cheryl, Mira, Riley, Marley, Buck; FieldSystem_ClearPartnerTrainer), and they
  wait where they were met. Up to v0.35.0-beta it did not, and the player had an unseen partner for good. A save that has
  this (`partnerOfOldSave`): it says that one of these five walks along, and nobody follows. The walks' scripts set the
  partner and the follower together, so a walk under way, Amity Square and Route 201's rival always have the follower.
- **Add-ons come and go as mods do** (Johto J1): a non-cosmetic add-on may be added to any save, updated within its
  major, and removed while nothing in the save refers to its namespace. A cosmetic one stays out of the pack set.
- **A save records its pack set,** and loads only by the pack-set rule (game `savePackChange`), never a silent
  adaptation: the base pack(s) exactly as saved; a mod (or an add-on) may be added (its flags and vars start at their initial
  values), change version within its major, or be removed when nothing in the save refers to its namespace (the
  `collectRefs` walk: where the player stands or came from, a Pokémon's met zone, items, labels). A removed mod's flags
  and vars are put away (below), saved objects it patched into a base zone go (their event is gone), and its weather over a
  base zone gives way to the zone's own; anything else is a
  `PackMismatchError` that says where the save still uses the mod.
- **A mod's people are there as soon as it is on** (or has a new version): a loaded save has only its saved objects and runs no
  transition script, as on the DS, so Canalave's dock was empty right after "Johto is on". Game `load` enters the map on a
  copy, as if the player came back, and takes from it only the hide flags of the people the mods put there; the world adds
  those missing. A real arrival would also reset the map (its flags, puzzles, everyone's place) and could set off its scenes
  again. An updated mod's flags that the save has stay: a scene may have sent that person away.
- **Johto's places need Johto** (`PackManifest.opens`): its maps are the add-on's, which stays loaded, so nothing of `johto:` was
  in use and Johto could be turned off in Olivine City. The rule asks only where the save knows a mod that is off, so a mod
  made before `opens` that goes to the add-on's places still saves and loads. The save does not say who opened them (older
  ones could not), so the words name Johto.
- **A last Pokémon Center or lift that is gone refuses nothing:** the lift's way back is set again on the way in, and a blackout
  goes to the Pokémon Center of the town the player is in, else to the start's.
- **A mod that is off waits in the save** (0.99.0, `GameState.modsOff`, game `mods-off.ts`): its flags, vars, names and
  Pokétch apps are put away with the version and the day, and are back when it is on again within the major. It is apart
  from the live state, so nothing that walks the state meets an id without a record. No schema bump, as with the mods'
  names: a save that never lost a mod is the same bytes and still loads in an older build. Bounded at 8 mods and 256K
  characters, the oldest going first, so mods removed for good cannot grow a save without end. No separate "forget it":
  the bound does that.
- **Nothing of a mod leaves a save before the player said yes.** `savePackChange` counts what a pack set has no place for
  (flags, vars and Pokétch apps a new version lacks, interviews, what was put away and no longer fits) and whose it is;
  CONTINUE, MYSTERY GIFT, an imported file and a mod change ask first, on No. A new version of a mod has its own question.
  An object's saved place is no loss: it is kept for the visit only.
- **A save names its mods** (0.88.0, an optional field, no schema bump: a bump would lock every save out of an older build,
  the field only those with a mod). A refusal says the mod's name, the Pokémon by name and box, and for HeartGold's
  content which ROM to add.
- **What takes a save's place leaves it as an earlier save** (app `save-copy.ts`, slots `before-mods`, `before-mods-2` to
  `-5`, scoped as the others): made at that yes, and by any write of a save with another mod set, of another adventure or
  with less play (an older file). One for each adventure, and a second only when neither goes on from the other (an older
  file played on: which one the player wants is theirs to say). Five at most: then the least played goes, a second one of an
  adventure before it, never the most played. An imported file keeps the save and the place CONTINUE would have gone on
  from, in the same transaction as the file; the file itself, not played yet, is never what is kept (the wrong file, then
  the right one). A copy stays while a mod that only it has comes back. One that cannot be read is kept as it is: a newer
  version may. Options › Data has a row for each and puts it back (it and the save change places) with its mods on, and
  the title says so when it is newer and further on than the save. No room for it is said, and never stops a save of the
  game; an import stops there, with nothing changed.
- **"Saved" means written.** SAVE holds "Saving..." until the write has settled, and shows a failure in its own window:
  try again, or back to the game. EXIT leaves only after "saved" or a NO, so the suspend point is never cleared for a save
  that is not there. A script's save waits too and takes its own "could not save" branch. Replays do not wait: their ticks
  must not hang on a disk.
- **Loading a save is not a map change** (FieldTask_LoadSavedGameMap): no flag clearing, weather reset,
  onTransition or blackout spawn; the saved objects return. `World.enter('load' | 'arrival')` is told
  which it is, never guesses. Arrivals (warps, new game) set first-arrival and fly flags.
- **CONTINUE scatters the roamers** (`Game.onContinue()`), as the DS does; `game.load()` stays a pure
  load so replays and round trips give back the saved state.
- **One save slot plus a suspend slot.** The Hall of Fame history lives in the one save. The save
  envelope has a format id and version; export and import are plain JSON files. Errors are typed
  (`NotASaveError`, `NewerSaveError`, `PackMismatchError`, `SaveStorageFullError`); a failed write keeps
  the previous save (one transaction).
- **A save that does not load is never called lost:** the player reads that it has not been changed and what to do (export
  it, an earlier save, or an update). A field this version does not know means a newer version: optional fields come
  without a new schema number, and a tab open since before an update is the usual way to meet one.
- **A save is checked before it replaces the last one:** the game runs its own load check (`checkSave`) on what it is
  about to write, the suspend point too. One that would not load again is refused: the last save stays, the player reads
  why, and it goes to the error reports.
- **Two adventures, one save slot.** A save's `seed` and trainer ID say which adventure it is. A new game not saved yet
  lives in the suspend slot beside the older adventure's save; CONTINUE takes the one written last, and the menu says
  the other is kept (EXIT without saving goes back to it). Only the player's word (the SAVE question) replaces it: the
  DS refuses to save over another adventure; we ask. The credits' save of a game never saved goes to the suspend slot
  too, where the DS does not write it at all.
- **The suspend point is written when the page hides or goes away, about once a minute, and at a crash.** A visible tab
  that is closed or reloaded gets `pagehide` before `visibilitychange`, and may be gone after it: the point is put and
  its transaction committed there, before the save database closes. A crash keeps the place only while that cannot
  stand between the player and the save: it never replaces the last minute's point with the moment just before the
  crash, and a second crash before a minute of play makes the point an earlier save, so CONTINUE is the save. A game
  that crashes before its first idle moment keeps the place CONTINUE took it from, by the same rule.
- **CONTINUE says when it goes on from before a battle or a scene.** A battle cannot be kept, so who leaves in one comes
  back before it, which looked like lost play: one toast says so ("Back to just before the battle"). What the player left in
  is noted beside the point, by that point's own time, and only for a battle since it or a scene of ten seconds.
- **A Battle Frontier challenge goes on where the page was closed** (`FrontierState.run`; the DS disqualifies it, and phones
  close pages on their own). The kept place holds it as it stands between two script commands: before each question,
  screen and battle, and right after the answer. So there is nothing to replay, and the room, the facility and the random
  stream are what they were: a battle closed in the middle starts over with the same foe and the same luck. What cannot
  be taken back counts at once, a loss before it is seen (`Battle.ending`), a stopped board, points spent. It is never in
  a save the player makes: with Suspend off, or a point the scripts have changed under, the lobby does what the DS does.
- **The minute's point is its own text, read a little each tick** (game `save-moment.ts`): a copy, its check and its sorting
  took 8 ms of one tick with full PC boxes, now 0.2. What changes by itself is read at once. The boxes and the other parts
  only an app, a script or a battle can change follow over a second; the game reads the rest before it runs one, so it is
  still one moment. A part with the text it had a minute ago has passed already; a new one is checked from its text, as a
  load reads it. That check only ever says yes: `checkSave` decides about the rest. A page that hides does it all at once,
  and drops the one on its way. The text is stored without indents, 40% smaller. What is left is the browser's own
  `put`, about 1 ms for a full save: a worker's database connection could write an older point over a newer one, and a
  record for each box would be a new save format.
- **CONTINUE leaves the point in its slot** until the run writes its own: a phone short of memory kills the tab while the
  map loads, and says nothing. A mark in localStorage from the load to the first idle moment tells the next start, which
  counts it as a crash. A new game puts the older game's point in the save slot first (or, beside another adventure's
  save, makes it an earlier save): it may be all there is of a game never saved.
- **In one adventure the point wins with more play, or when it was written later:** an older file imported in play and
  played on is where the player is. The save it does not go on from stays, and becomes an earlier save at the next SAVE.
  A losing point of another adventure is moved to the earlier saves at once, for the next point writes over it.
- **Saves are written with strict durability:** "saved" means on the disk, not in a cache a power cut empties.
- **Safari drops a write begun as its page goes away**, committed or not (Chromium keeps it), and keeps localStorage. So on
  `pagehide` the point is also left in localStorage (`opensinnoh:suspend-left:<slot>`), and the next start moves it to the
  suspend slot before the title reads the save, unless the slot holds a newer one. A full disk takes no write: then it
  stays in localStorage and CONTINUE reads it there.
- **What a canvas reads back can be noise.** Brave and add-ons against fingerprinting change some channels by one, and Rowan's
  intro stopped the game over two edge pixels that should be equal. Code that compares colours or reads alphas exactly goes
  through `steady` (render `canvas-reads.ts`): where one flat colour does not read back whole, each colour goes to the
  nearest of the DS's 32 steps. Elsewhere nothing changes. What only shifts a tint by one is left alone.
- **Safari cancels a page's loads at `beforeunload`,** and the page runs on until the next one answers. What fails then is
  held back for five seconds (`leaving.ts`): no crash screen, no report, and no crash counted against the kept place.
- **Leaving in play asks first** (app `leave-guard.ts`): closing, reloading or another address through the browser's own
  question, Back through ours, which says what CONTINUE goes back to. Not at the title, after EXIT or a crash, and not when
  OpenSinnoh opens the page again itself: all of that goes through `reopen` (lint sees to it). Back asks by a history entry of
  the game's, made at a key, a tap or a pad's press (browsers skip one a page makes by itself) and gone again once the page
  opens anew, so one Back leaves the title. With no page before it there is none, but on Android, where Back closes the app:
  "Leave" is the title there, for a page cannot close itself. A Back asks over any menu, ours or the game's, and is never B:
  who presses it to leave would close the bag and then run from a battle. While the question is up it puts it away, as
  Android's Back does with a dialog. An iPhone's Safari has no question of its own: a tab closed or reloaded there leaves at
  once, as an app swiped away does on every phone, and the suspend point is what is left.
- **Installed mods are stored as bytes, not Blobs,** which Safari's private windows refuse; older installs' Blobs are read.
- **An iPhone's Home Screen app has its own storage.** The hint to install shows on the ROM page only, before a ROM is
  picked, and says to install first; later it would send the player away from the game and save just made.
- **As a Home Screen app, the page starts 24 px below the safe area** (`--sat`, os.css): iOS blurs and dims what is under the
  status bar, and fades that out over some 35 px more (measured on a player's iPhone). A page cannot turn that off.
- **The page is put back at its origin after a turn** (`page-origin.ts`): on iOS 27 a Home Screen app that is turned sideways
  and back starts under the status bar with the document moved up by that bar's height. Fixed boxes are painted in place, but
  touches go by the moved ones, so each button is pressed some 60 px above where it is drawn (issue 31; the numbers, `scrollY`
  0 or 62 with the body at minus the bar's height, are other apps' measurements). The page never scrolls by itself, so any such move is undone.
- **The page's `body` and the boxes at its edges have a plain `background-color`** (style.css, title.css): iOS colours its
  strip under the status bar, and the one behind Safari's toolbar. A Home Screen app takes `body`'s colour (tried in iOS 27's
  simulator: `html`'s does nothing), Safari that of the fixed box at the edge; a box without one is sampled once, at
  whatever the field shows then, and the strip keeps that (WebKit, `LocalFrameView::fixedContainerEdges`). Black while the
  game shows, as around a room; the page's own under Options and the setup; the controls' own under them.
- **A Home Screen app's page is `100vh` high**: on iOS 27 `100%`, `100dvh` and `innerHeight` leave out the status bar's height (894
  of 956 px), so an empty strip stood under the controls, and a start or a return with the phone sideways laid the
  controls out 62 px off. With `100vh` on `html` and `body` all of them, and every `position: fixed` box, get the whole glass.
- **The screen is held on during an import:** a phone that locks itself stops the worker.
- **A lost connection to the save database** (iOS, after a long time in the background) is opened again once and the
  call repeated; every call is one whole put, get or delete, so twice is the same as once.
- **A save the game must have before it goes on** (the credits' reset, the Battle Tower's REST) waits in a dialog with
  "Try again" when the browser does not write it: a reload would lose it.
- **Storage:** imports in IndexedDB `lantern-nds`, saves in `lantern-nds-saves`, the kept ROMs in OPFS `kept-rom/` and `kept-rom-heartgold/`, device settings in
  localStorage under `lantern-nds:*`, each validated per entry on read.
- **Saves and game settings are per base pack** (`game-scope.ts`): the imported game (and the dev packs) keep
  the stored names they always had (`main`, `suspend`, `lantern-nds:mods`, `lantern-nds:new-game`,
  `lantern-nds:intro-seen`); another base pack's carry its id after a colon (`main:demo`). So the demo and the
  imported game never see each other's save, mods or names, and no stored name was renamed. Device settings
  (options, controls, theme, the setup's answers) are the device's, shared by both. Persistent storage is requested
  after an import and from Options › Data, not at every boot (Firefox would ask each time).
- **A refused storage write is the device's state, not a bug** (`storageRefused`: a QuotaExceededError, or
  Safari's abort with no failed request). Removing an outdated import at boot can be refused; it is retried
  before the next import starts, and a refusal there stops the import with what to do (free space; other
  sites' data, not OpenSinnoh's). The saves live in their own database and are never part of it. A save write
  Safari aborts on a full device (no error, or an AbortError) gets the same plain out-of-storage message as a
  QuotaExceededError, in English and German. A refused removal of the import a new one replaces (at the end
  of an import) shows the same "old game data is still stored" banner, not a report.
- **A failed storage write is told as one:** an IndexedDB UnknownError while the import is saved (Chrome's "Failed to
  write blobs (IOError)") comes from the device (a nearly full disk the quota does not see, a Guest or private session):
  the player is told to free space or use a normal window, and it is still reported, as the cause is not certain.
- **A dropped database connection is opened again once** (`store.ts` `connect`): a phone can close the connection of a
  page that was long in the background, and the next map load then crashed. The operation runs again on a new connection,
  so only repeatable ones go through it; a second failure is the error. The imports and the installed mods use it.
- **An import that was killed halfway** (a tab closed, a phone) leaves files without a meta row. They go at the next start
  and before the space check of the next import, which would count them as used; never while an import runs, which looks
  the same (a Web Lock held while one writes; a browser without locks cleans up nothing).
- **A browser that blocks its storage** (or a tab that holds an old version of it) gets a plain screen with what to try and
  Reload, not a file picker that cannot work. An error nobody foresaw while a file is taken is always shown.
- **The ROM page exports the save** whenever there is one: after an update or a cleared import no game is there to do it.
- **One tab plays at a time** (`one-tab.ts`): two on one save overwrite each other's, and an import in one takes the other's
  files away. The page holds a Web Lock while it lives, which the browser frees when it closes, reloads or crashes.
  Another tab or window shows a plain screen with Play here, which takes the lock whatever the first is doing; the first
  writes the player's place, unless the slot holds one it did not write (a phone's frozen tab hears of it hours later),
  and reloads onto the same screen. It never goes on by itself when the lock comes free: a reload of the first tab frees it
  for a moment too, and would lose the game to the waiting one. Replays, dev packs and the demo do not take part, and a
  browser without Web Locks plays as before.
- **A Platinum cartridge save comes over, goes out and comes back** (`packages/cart-save`, docs/research/cartridge-save.md).
  Pure functions turn the file into a normal save of ours, which then goes through the same rules, question and slot as an
  exported one, and a save of ours into a file; Options › Data tells the two kinds apart by their bytes. What has no place, or
  names something the records lack, goes on a list the player reads before anything is kept or made; nothing is made up
  for it, and what the original keeps and we do not has the values of its own new game, never zeros. Any save file that cannot
  be used says why on a sheet with one button, not in the help line, which types itself out and has room for less. A save of any
  language but Korean goes with any ROM, as the game does not ask either, a Korean one with the Korean ROM; a save inside a Frontier challenge is refused both ways
  rather than half read. A player who cannot be left in place goes outside the last Pokémon Center through the game's own special
  location.
- **What a cartridge save says beside our state stays with it** as threes (place, what our writer puts there, what the file has) in an
  optional `cartridge` list, and goes out again where the writer still says the same. A field for each (origin game, shiny leaves,
  foreign species names, Wonder Card bytes) would have cost a save version and meant nothing to our game; the original bytes
  of each Pokémon would have gone stale with the first level.
- **A `.sav` of the save that is here updates it**, by comparing three saves: ours, ours as a file would say it, and the
  file. Where the file says what ours would, ours stays with all a file cannot hold (Johto, mods, Wonder Cards); elsewhere the
  file is right. Story flags and place go together, never mixed; a file that is behind the save (time, badges, Hall of Fame)
  can only replace it, since Johto's story stands on Sinnoh's. The full save file stays the backup: the `.sav` is for other
  programs.

## Script VM

- **One runner, a script profile per game** (Johto J1, docs/research/johto-expansion.md decision 3). What differs per
  game is data (contracts `SCRIPT_GAMES`): the namespace, `get_game_version`'s version, the badges, the bank map, the
  pocket names' bank, the native vars, the trainer flags, and the new game record that holds its imported tables (the
  trainer approach label, the starter balls, the friend's sprite). A label of a game's namespace runs with that game; a
  mod's label runs with the game of the zone its thread started in. The fixture and the demo are games on Platinum's
  rules in their own namespaces. The player's own systems stay the base's whatever script runs: the bag's pockets, game
  records, the Poké Ball and items. The profiles are code, not pack records: the importers' output and the players'
  imports stay as they are. The add-on's profile came with its content import (J1's trip): `hgss`, HeartGold's rules,
  its tables in a `gameTables` record (`hgss:GAME`, the profile's `tables`), since a pack set has one new game record.
- **HeartGold's following Pokémon is no map object** (J1): scripts lock, release and move object 253
  (`obj_partner_poke`); ours is drawn only, so on a HeartGold game's profile (`ScriptGame.partnerObject`) those do
  nothing, as on the DS without a follower; `hg_cmd_729` (is the follower out) answers no.
- **The trainer path's HeartGold ops** (J1): `trainer_battle`, `encounter_music` and `party_check_for_double` run
  Platinum's handlers; `direction_signpost`, `wait_signpost` and `trainer_tips` draw Platinum's signpost, its board without a picture (the operand names one of HeartGold's own); the Ecruteak
  gym's candle ops do nothing outside its gym; `load_phone_dat` answers that no trainer is a phone contact (the
  Pokégear's phone is not part of Johto in Platinum), so no trainer asks for the player's number and there are no phone
  rematches.
- **`opensinnoh_run_label`** (J1): runs a label to its end at once, as a map's load script runs. The Johto expansion
  runs HeartGold's own new game script (its hide flags) on the first trip, inside its own scene, whose `end` would
  otherwise end the caller. Not a copy: the flags stay the ROM's.
- **The engine's own windows speak the base game** (J1): the save info window's words are the base game's bank
  whatever game's script opens it (`baseBankText`).
- **Op names from the decomp's handler table**, operand layouts from the `scrcmd.inc` macros. Unnamed
  handlers become `scr_cmd_0a2`. Message banks by number come from a `textBanks` registry.
- **Coverage:** `opensinnoh coverage` classifies every op (real, stub by bucket, unimplemented) over
  ROM-wide roots; milestone tags (`real: …`) fail coverage when a tagged op is not implemented. A script
  op that would need state the engine does not keep says so in its stub, never fakes it.
- **Native tasks the script waits on** (cut-ins, boat, elevator, camera shake) run as field tasks with a
  `…Done` poll, timed state by state from the decomp.
- **Starter species are data** (`Species.starterSlot`), so a mod swaps a starter with one patch.
- **The briefcase scene runs in the VM**, step by step at the DS's timing, and the app only draws it: its sounds, cry, lines
  and YES/NO are the same in a replay as on screen (`docs/research/starter-choice.md`). The demo's warden no longer asks
  a second time.
- **A Pokémon a script gives has the day it was met** (the game's clock, as a caught one). Saves from before keep `null`,
  and the summary leaves the date out for those.
- **TypeScript scripts compile to IR; the VM never runs mod code.** `packages/script` is a builder (`label(id, (s) =>
  …)`, one method per op generated from `commands.json`, `s.if`/`s.switch` over the compare ops with generated
  `<label>/n` labels); `opensinnoh build` writes a pack's `scripts.ir` from its `scripts/*.ts`. An async `ctx` would
  resume in microtasks off the tick, and generator labels stepped by the VM would put mod code in every replay and
  save; compiled IR keeps the tick, the streams and replays as they are, and needs no sandbox. Operand types catch
  typos at type-check time, and the builder checks the same at run time because tsx does not type-check.
- **The frontier VM runs inside the field VM,** as the DS's frontier app runs over the waiting field
  script. It shares the field's message box and menus; its battles run on copies (nothing written back).
- **A/B waits without an arrow are in the view.** `wait_ab_press` and `wait_ab_pad_press` draw no "more" arrow on the DS,
  so `ScriptView.waitsForAB` (not `message.waitingForInput`, which draws one) says the script waits; `until message`
  and `advance text` treat it as a waiting message, as `FrontierView.waitsForAB` in the frontier.
- **The field map starts again after an app** as FieldMap_Init does on the DS: the zone's on-load script, its dynamic
  features, then its on-resume script, run to completion. It happens at `return_to_field` (ScrCmd_ReturnToField: every
  script that opens an app), when the start menu's Pokédex, party, bag, trainer card or options close back to it
  (StartMenu_Exit* → FieldSystem_StartFieldMap; SAVE runs over the field), before a field move or item those started,
  and after a battle. The field itself stays up; only the scripts and the dynamic features run again.
- **One op vocabulary, one decode table per base** (HeartGold, H2): `CommandTable` (vm `commands.ts`) holds a base's
  opcodes, operand layouts, movement actions, script files, script id ranges and id stems; decoding takes one (default
  Platinum's, whose output is unchanged byte for byte). HeartGold's 853 opcodes (`hgss-commands.json`, generated from
  pokeheartgold) put 522 on a Platinum op name: an alias in `packages/vm/tools/hgss-aliases.ts` exists only where both decomp
  handlers were read and do the same thing, and the generator then decodes with the Platinum op's operands and fails
  when the layouts differ. The other 331 get their handler's name (`menu_item_add`), `hg_cmd_NNN` when unnamed, or
  `hg_<name>` when that name is a Platinum op that does something else (`hg_play_cry` reads a cry pattern). A wrong
  alias would run the wrong behaviour silently, a missing one only leaves a logged no-op, so doubt means no alias.
- **Shared on purpose, with known differences** (HeartGold): `wait_button`, `apply_movement`, `lock_all`,
  `lock_object`, `release_object`, `face_player` and `lock_last_talked` differ from Platinum's only in HeartGold's
  following Pokémon (object 253: a no-op when absent, let finish its step) and Platinum's X-opens-the-menu case; the
  shared handlers take those cases when HeartGold's follower runs scripts.
- **HeartGold's own ops** (H2, vm `hgss-ops.ts`): each read from its pokeheartgold handler. Where one is a Platinum op
  with another operand kind it calls Platinum's handler (`hg_play_fanfare`, `hg_get_party_mon_species`); the touch
  screen's YES/NO (`get_menu_choice`) is the YES/NO window and its menu-button ops do nothing (one screen); Elm's
  starter choice (`choose_starter`) is the starter choice window over the field (the base has no briefcase art, so the
  app draws no briefcase), and the starter joins as choose_starter.c makes it. Shared ops that read a well-known text
  bank by Platinum's number take HeartGold's bank of the same table (`ScriptGame.banks`); one not mapped fails loudly.
- **HeartGold's following Pokémon stays drawn only** (H2): its scene commands (ScrCmd_609, 605, 608, the toggle and
  the wait) change nothing and wait for nothing, and FollowingPokemonMovement plays its one action on the follower
  when it is out (`FieldHost.partyFollowerAction`), so a scene plays the same with the option on or off, as on
  Platinum. On the DS it is a map object the scenes pause and place.
- **HeartGold keeps no game records yet** (H2): its game stats (game_stats.c) number events and records otherwise;
  until they are read, the world and the starter's first catch log `game-records:none` instead of scoring.
- **The Pokégear's registrations are saved before it opens** (H2): `GameState.pokegear` (cards' bits, the phone book
  in registration order) is written by `register_pokegear_card` and `register_gear_number`; the app itself is H5.
- **HeartGold's ids are the decomp's labels:** entries `heartgold:scr_seq_T20_000`, internal targets
  `heartgold:scr_seq_T20/off_<hex>` (the file's suffix, or its number when it has none), so a mod names them as the
  decomp does. `RunScript` (`unused_013`) takes a script id like `call_common_script` and decodes to its label.
- **A movement count of 0 runs once**, as 1 does (the movement task counts up after each run, then compares):
  HeartGold's scripts use it, Platinum's do not, and the contract keeps counts ≥ 1.
- **The decoder fails on a desynced file:** a command that starts inside the one before it (a wrong operand layout
  sends a branch there) throws, so "every file decodes" means every path ends cleanly.
- **Choices where the decomp is undefined** throw rather than guess (for example AI commands that never
  advance, an unknown operand).
- **Link commands answer "no connection".** Field link stubs return 0 or a cancelled connection; the frontier's link and
  Wi-Fi commands (each script reaches them only on its link branch) are logged stand-ins that write 0. Clearing the
  linked players' received data (`clear_received_temp_data_all_players`, its frontier twin) is real: offline nothing is
  received, so there is nothing to clear. Our Pokémon carry no checksum, so `check_party_has_bad_egg` is always no.
- **A stub never leaves a template slot a message reads.** An unset slot makes the printer throw, so a command whose
  script prints what it buffers is implemented, or is a stand-in that buffers what the DS would for the state we keep
  (the Jubilife groups man: no record-mixing group exists, its names are empty and the group naming screen reads as
  left empty). Audited once over the ROM's decoded scripts (0.49.0: a definite-assignment pass from every root).

## World and field

- **Timings from the decomp:** walk 8 ticks a tile, run 4, turn 2, bump 16; a held direction keeps
  walking without a gap. Running needs the shoes and B (Platinum never reads the header's running flag).
- **Movement types** follow the decomp per type (look-around, wander, rotate, walk loops by route list).
  Phases are not saved; a loaded object restarts its cycle. A patrol's leg and way back are (decomp MapObject_Save), so it goes on
  where it was; an older save's goes home by the legs its place allows. Routes the DS lets run past their last leg start over.
- **The way back out of a cave** (`GameState.escapeLocation`, decomp Field_TrySetMapConnection) is recorded in every game when
  the player goes from its overworld (matrix 0; a mod's zone by its map type) into a place off it. Escape Rope and Dig are
  refused where none is recorded, or where it lies in another game: the DS always has one, a mod's start or a warp may not.
- **What a step set off comes before any button** (decomp FieldInput_Process, one thing a tick): frame scripts, trainers, the
  step's own events (`World.checkStep`), then A and the directions (`checkInput`), Y, X. X or Y on the step onto a scene's
  tile used to open the menu first, and a SAVE there skipped the scene. For the same reason nothing is saved while a step is
  unchecked: `canSave` waits a tick, and a player who walks without a pause is kept between two steps (`Game.moment`, which
  the suspend point asks). A save that did skip a scene is not repaired: the scene's variable is as it was, so stepping on
  the tile again starts it, as on the DS. Nor is a tick saved on which a frame script is about to start: off the first ride
  down in the Distortion World, Cynthia stood where no event puts her, and that save did not load.
- **A warp event fires by its tile's behaviour** (decomp Field_CheckTransition): stepping on one does nothing on plain
  ground, where it is only the place to arrive at. We fired every one, so a player could walk back down out of the Elite
  Four's lifts, and the room below then walked them through its open door into the wall for good; three tiles of Hearthome's
  leader room led to Diamond and Pearl's unused rooms. A blocked tile that is no door still fires when pushed, which the DS
  does not do: our own packs' ways out are such tiles, and none of the ROM's can be reached.
- **A save made in that wall is repaired** (`FieldWorld.enter`): only a player on the one tile behind the far door of one of the
  four rooms, which nothing else leads to, loads on the floor before the door.
- **A load puts the player at the saved height**, among the floors there once the map's features stand. Pastoria Gym's
  water is such a floor: the player used to be put on the ground first and came back under it, stuck in its corners.
- **Trainer sight** runs after frame scripts on idle ticks; map objects collide and see only within two
  grid units of height.
- **Wild encounters** roll on `encounterRng`: grace period, flat gate, rate, slot; time of day replaces
  slots 2–3. Roamers, swarms, the Poké Radar and honey trees follow their decomp files; their rolls
  happen only when those systems run, so earlier replays do not move. The same goes for the lead's ability:
  the world does its rate, slot, level and scaring off, the battle its nature, gender and held item, each
  with draws only for an ability that has them. As on the DS, Magnet Pull does nothing on water, and
  Sticky Hold and Suction Cups nothing with a rod.
- **Zone connections** delete the old zone's non-persistent objects at once, as the DS does. Clone objects
  (script 0xFFFF) carry over with their tile and facing. Saves record a clone's source zone.
- **Departed and preview objects** are a renderer concern: on screens wider than the DS's 16×12 tiles
  the renderer keeps a deleted object drawn until it is off screen and shows the next zone's objects
  only once off screen. The world still deletes and spawns as the DS does.
- **People a scene adds or removes** outside the DS's picture but inside a wide or tall one walk out of it, or in from its edge;
  where the way is not free, or they stood, they fade. The world deletes and adds as the DS does and only tells the
  picture about it: whom it removed walks on in `world/scene-edges.ts` (the map's walls are known there; no state, no
  collision), whom it added comes with their first walk. The renderer decides who is shown, as only it knows the camera: a
  change the DS's picture shows, or that ours does not, stays as it was. One who walks in starts further back and
  catches up by the end of their first walk, at no more than twice their pace, so the script's timing holds.
  One whose straight way out ends in sight looks once for another (`wayOut`): on over free tiles with few turns, never back
  nor through the DS's picture, until they are out of ours or at a door, stairs or an exit that takes them. Not into a
  house, as the map does not say whose it is, and not while someone who looks the same stands near: then they fade. Nobody
  flies off: the one who does in the story, Lance at the Lake of Rage, does so by his script, and the others walk.
- **Nobody is seen twice in the Distortion World.** Cynthia stands at the first elevator from the start, past the DS's picture, while
  the arrival's scene has a Cynthia of its own. A bigger view draws the one at the elevator only once the scene's has gone
  (`DistortionWorld.awaited`). Presentation only: the object is there, as on the DS.
- **Loading builds every chunk,** so ops that snap objects with unknown terrain height do nothing here.
- **Heights:** the player stands at the terrain height nearest the saved y on load; the bridge layer is
  derived from the underfoot tile. The player collides on a height step of 20 units or more.
- **Map features** (gym puzzles, the Distortion World) keep one saved slot, as PersistedMapFeatures:
  a warp clears it, the zone's onTransition selects it, every map load builds the runtime from it. The
  world calls a feature at the decomp's hook points. Their tables come from SHA-pinned overlay regions.
- **The field's return after a battle** is the game's, for every battle: FieldMap_Init's on-load and
  on-resume scripts run when the result lands, as encounter.c does.
- **Doors, stairs and escalators** follow the decomp step for step (door open, walk in, hide, close, fade), and every
  map change its own fade (sub_02056CFC's types, 6 ticks each way): black, but white out of a cave to outdoors. A circle
  closes on the way into a cave; a door's far side opens from the middle row, any other way out of a building from the
  side the player faces. The camera's zoom waits for a shape and runs beside the white. A player who arrives facing south
  walks a tile out, so nobody is left standing on a mouth or a mat (HeartGold's ladders keep the plain arrival).
- **The screen's fades are drawn once, last on the overlay** (`app/src/screen-fade.ts`), as the DS dims its whole screen:
  message boxes, menus and the map's name go with the field, and the enhanced styles and the angled camera need nothing
  of their own. What OpenSinnoh adds (touch controls, the Options button, notices) lies above it and stays lit. A fade's
  shape opens the DS's share of the view in whole DS px from its middle, so it covers any window; the circle starts as
  far past the corners as the DS's. "Reduce motion" fades the whole view in the same time.
  "Reduce flashing" turns the white of a map change black: at 25 % the new map would show as it pops in.
- **A map change waits for the music** as the DS does: the old song fades out over 40 ticks from the first step, the map
  loads under the closed screen (`World.arriving`), and the new song and the map's name come as it opens. The same song
  plays on and nothing waits. The app loads the scene during that wait instead of after it.
- **A script's warp** has no fade or sound under a screen the script has closed (FieldTask_ChangeMapFull), and the script
  opens it; over an open screen it fades black both ways (FieldTask_ChangeMap), so a mod's `warp` alone still looks right.
  A screen left closed when the scripts have ended opens by itself.
- **Some maps have no character shadows:** where the DS turns them off (MapObjectMan_SetEndMovement FALSE: the Distortion
  World, the Hearthome Gym's rooms, the Underground) nobody has one, in Cinematic either (`World.shadowless`).
- **A jump lifts the sprite alone** (`ActorView.jump`, MapObject_SetSpriteJumpOffset): the shadow, the reflection and the
  camera stay on the ground.
- **The camera at doors and cave mouths** narrows its view as ov5_021D431C does (12 steps of 65536 to a turn a tick for 9
  ticks going in, 16 a tick back from 96 coming out; Johto's steps are the same). It magnifies the finished picture
  (`FieldView.cameraFov`), whatever the zoom or camera option, and the scene loads for the full view, so nothing appears
  as it pulls back. "Reduce motion" leaves it out, and shows a cave lit by Flash at once.
- **Flash's circle** opens over the DS's 30 ticks, to past the corners of a view larger than the DS's.
- **What a step leaves behind** (splashes, mud, ripples, grass, landing dust) is every object's, by map_object_move.c's step
  hooks. Whether it leaves tracks in sand and snow, casts a shadow and is mirrored comes from overlay 5's render details
  (`Sprite.ground`): Pachirisu, Shroomish, Buneary, Happiny and Machop leave a tyre's line, as the ROM has them.
  Followers and mods' sprites have no row: a shadow and a reflection, no tracks. A 3D object's shadow (the snowball's) is
  not drawn.
- **Disguised trainers' mounds** are drawn from the movement type and the sprite's depth, never kept as live effects, so a
  save, a battle and a zone's preview all show them right.
- **The Distortion World** is one shared space addressed as the DS addresses it (matrix tile + room offset,
  height + altitude × 16). Walls and ceilings are surfaces with their own step tables; elevators, jump
  points, camera rows and the boulder puzzle follow the overlay's state machines. Room records are
  imported, not an asset. No party follower there. On a wall or the ceiling the sprite turns clockwise about its
  middle, so its feet are on the surface. It and the dust there keep their quad's own depth, but no further back than just off
  that surface: a quad that faces the camera runs into a wall seen from the side.
- **Weather** comes from the ROM's task table; changes without a map load fade as ov5_021D5F7C does.
  Yearly weathers read the saved game time. Particles are the tasks' own OAM sprites and spawn and update functions,
  ported per kind; a view wider or taller than the DS screen runs one task per DS screen, each clipped to its screen, so
  the density is the DS's everywhere. Fades spawn at the ramp's rate (not the DS's whole spawns per interval).
- **Clock:** the game reads time only through `GameOptions.clock`. The app passes the device's local time;
  headless runs freeze it (2009-03-22 12:00). Two readings as on the DS: the saved `gameTime` (field time
  of day, yearly weather) and the clock itself (encounters, lights, day of week). A clock set back
  starts the DS penalty, told by UTC: summer time ending or another time zone is no clock set back (the DS clock knows neither). Daily events advance per elapsed calendar day.
- **Hidden-location matrix variants** (Spring Path, Seabreak Path) are copies of matrix 0 picked by vars
  at map load; a zone connection keeps the loaded matrix.
- **Field moves and items** port FieldMoves_Check* and item_use_functions.c; bag USE and the registered
  item share one module (`field-items.ts`). Platinum's registered button is Y.
- **Map-name popup** lives in the game, not the world, with the decomp's timing and building rules. A floor change inside
  the Distortion World shows none.
- **Following Pokémon** (an addition, on by default): the lead party Pokémon follows on Platinum's 24 species with
  walking sets, or every species with the HGSS add-on; no generated art. It is drawn only: it never blocks, is never
  seen and starts no script, so every replay plays the same with or without it. It hides with the player when a scene
  hides them (the Canalave boat, a contest's stage), and while a lift or a gym's platform carries them: there is no
  trail to follow. A scene's person who steps onto its tile (Cynthia in Eterna City, Barry's many entrances) sends it
  under the player until their first step after the scene: only its drawing goes, the saved tile stays. Outside scenes
  people pass over it, or it would blink in every town. Follow rules per map type are written by the importer so mods can patch a zone. A stopped follower
  holds its stand frame by default (Options: Still or Walk in place). Large followers use HGSS's facing offset.
- **Two directions held:** the one pressed last wins while it is held, then the other again (`world/src/movement.ts`
  `HeldDirs`). The DS looks at which axis is new since the last step began, which comes to the same but for opposite keys,
  which its d-pad cannot send. The order is not saved: it is input, read again from the first tick after a load.
- **Nurse turn-away** after healing is a labelled departure: mashing A at fast-forward would otherwise
  re-talk and heal again.
- **Galactic HQ haze** is drawn at 40 % of its density for readability, a named non-DS constant.
- **A step's events** run in `Field_ProcessStep`'s order (`world.ts` `stepEvents`; none in the Underground). A turn in place
  rolls for a wild Pokémon and reads a sign as a finished step does, but counts none of them. The walking friendship draws
  from the field stream, so the main stream does not move with it. Poison hurts in the field only where the base names the
  script that ends it (`NewGame.poisonFainted`). It never takes a Pokémon's last HP: that script cures it, so the whiteout
  in it is not reached.
- **One friendship rule** (`core/src/friendship.ts`) serves every event. The DS's bonus on the map where a Pokémon's egg
  came from is left out: Platinum's eggs come from people, never from a map, so it never applies.

## Rendering

- **The renderer works on display values,** no sRGB decode or encode, like the DS. Lit materials are lit
  per vertex with the DS formula and the imported area lights (`Light.schedule` by time of day, switched
  without a blend as AreaLightManager).
- **Whose material colours light a map model** follows the decomp (`MaterialSource`, `packages/render/src/lit.ts`). Under
  the outdoor lights (arealight 0 and 3; `Light.indoor` otherwise) the land takes the template's (AreaLight_
  UseGlobalModelAttributes), and so do the props the map places: `MapPropManager_Render` writes the area light's diffuse,
  ambient, specular and emission into each one as it draws it, doors, boats and honey trees too. An unlit polygon in its
  material's diffuse takes the template's then (Snowpoint's crane, Sunyshore's lighthouse); one with COLOR commands never
  does. Indoors both keep their own. A prop a feature loads itself keeps its own everywhere (`MapPropManager_Render2`:
  the gyms' pieces, the lifts, the Great Marsh tram), as do the Simple3D models (signposts, field effects, the
  Distortion World's pieces). HeartGold's rule is the same (ov01_021F3A3C, ov01_021F3C9C).
- **Window panes are the polygons lit by the area light's third light alone** (navy by day, yellow at night), which shines
  away from the camera, so it reaches them only by the ambient: `E + A × L`. The Cinematic styles find panes by that mask.
- **Light view space is the camera's.** Normals turn into the DS's view space (camera looking down -Z, a
  camera-facing normal is +Z) with `viewToWorld`, taken from a three.js camera: `lookAt` on a plain
  Object3D points +Z at the target, which mirrored x and z and lit the walls facing away from the sun.
  The colours are baked, so the Distortion World's turning camera bakes them again in every frame of a turn, as the DS lights
  each frame: 0.5 to 0.8 ms on a Mac, 3 to 5 ms slowed down six times, for the few ticks a turn takes.
- **Billboards take the area light too.** Map objects and the billboard field effects (grass, ripples,
  dust, smoke, reflections) use the template's global material colours on a camera-facing quad that
  enables light 0, so they get one colour per template (`billboardLight`) that modulates the texture.
  The '!' over a trainer enables no light and stays at full brightness. Field effect models (surf blob,
  footprints, splashes, shadow) keep their own material colours under the template's lights. Weather is
  2D and unlit.
- **DS per-pixel passes in one composite:** colour plus polygon ID, fog flag and depth; one pass does edge
  marking (the ROM's edge colour tables, one DS pixel wide, blended 17/32 for the DS anti-aliasing) and
  DS fog (our 15-bit depth equals the DS Z-buffer within one unit). Translucent polygons keep the ID and
  fog flag under them. The edge table never changes by time, as on the DS.
- **A whole edge line gets one answer.** Our picture has several pixels to one of the DS's. Compared pixel by pixel, two
  polygons that run into each other (the player and the surf mount) got broken and double lines with flecks beside them. So
  which of the two is in front is read half a DS pixel to either side of their border, and the lower ID wins a tie.
- **Translucency follows the DS rules** (GBATEK "DS 3D Alpha Blending"). A polygon is translucent at polygon alpha
  under 31 or with an a3i5/a5i3 texture. Its pixel alpha is ((texel + 1) × (polygon + 1) − 1) / 32: 0 is not drawn,
  31 is an opaque pixel (depth, polygon ID, fog flag), 1..30 blends at (alpha + 1) / 32 after the opaque polygons.
  A texture with both opaque and translucent texels (puddle rims, the Iron Ruins floor) draws its opaque texels with
  the opaque polygons and the rest from a child mesh; a texture with only 0 and 31 stays a cut-out. Translucent
  pixels write depth only with the material's depth-update bit (no field map material sets it), and one is not
  drawn over a translucent pixel of the same polygon ID (the stencil holds it), so overlapping shadows blend once.
- **Billboards are opaque** (alpha-tested) so they write their own polygon ID. The DS gives the whole quad the
  anchor's depth (object z + 6), as if it leaned back with the camera; drawn so, its top cuts into walls behind and
  its low pixels sink to the ground our texture cards stand on. Ours take the depth of a plane leaning back from
  the anchor 6 units per 16 up and upright from the object's own position: walls behind stay behind, counters in
  front stay in front, and a surface leaning back over the anchor covers the sprite as on the DS (Pastoria City's
  face-in-hole board shows only the face of a character behind it). Under a map surface their head depth is capped by the connected faces above them; low faces
  over walkable floor and the frame's margins do not cap.
- **Billboard model nodes turn as drawn.** A node with the SBC BB (BBY) flag takes the camera's rotation (about its
  own Y) each time it is drawn, keeping its position and scale, and is lit by its local normals in view space: the
  Galactic HQ hall's grunt groups, one wide quad each. No map prop placed on a map has such a node (build models
  571 and 572 do, unused), and the fldeff billboards are drawn as sprites.
- **Reflections hang under the ground,** as on the DS (ov5_021F17B8.c): 12 units under a puddle or reflective
  floor, 16 under river water, 7 units north of the character, drawn before the translucent map polygons. Their
  depth is that of a plane 3 units under the character's ground, not the quad's own: the quad reaches past a shallow
  puddle bed (Pastoria City, Route 212: 16 units deep), which would hide all but the feet where the DS shows the
  whole reflection. The opaque ground in front still hides them outside the water of the reflective tiles.
  So does the black outside the Hall of Fame's doors, which lies as low as the floor there (2 units); so near, it hides the DS's too.
  The angled and the photo camera move the quad so that it still starts at the feet (water.ts `REFLECTION`).
- **A material's program key is read when it is wrapped** (composite.ts `fieldOutputs`): three's default key is the text
  of `onBeforeCompile`, the same wrapper for every field material. Read later, the first plain sprite of a session (a
  '!') gave the reflections its program, and puddles showed their feet only.
- **The '!' has a fog flag of its own** (`FeaturesView.clearMarks`): the DS takes it out of the fog in Hearthome Gym's dark rooms, where the
  trainer under it stays dark. It is drawn without blending: a blended pixel keeps the flag of the ground under it.
- **The enhanced looks calm midday's colours** (`Grade.calm`): the DS's noon light takes lawns to full green, so by day
  the grading adds no brightness or saturation and takes a little from texels that are both bright and strong.
- **Flat field effect models** are lifted to 0.5 units over the ground, except the berry soil, the mounds and the exit mats' arrow, which keep their DS
  heights (2 to 3 units): the map draws berry plots 0.5 units up, and the soil at that height fought the plot for depth.
  Hearthome Gym's floor symbols keep theirs too, 3 units down and under the first room's floor; the depth shift below shows them.
- **Field effects and characters are drawn nearer in depth, by one rule** (`draw-order.ts` `DS_NEARER`): the DS moves their
  depth nearer by 4 times its projection's depth scale (fieldmap.c), about 10 world units with the usual camera, and leaves
  their place on the screen. Without it the water hid the surf mount's lower part, a slope, a bridge or a pier the flat
  shadows and footprints on it, a wall Hearthome Gym's beams, and deep snow the items in it. Our characters keep their own depth
  plane (`billboard.ts`) where it is nearer than the DS's. A deck overhead puts it back under the deck, but never behind the DS's:
  a counter or a flower bed north of someone beside it took the hat off every clerk in a corner of one. They take the rule together with the effects, or soil, tracks and grass would
  cover their feet. The rider's plane moves with the mount. A stencil mark keeps shadows off every character's pixels.
  Cinematic's contact shade skips characters, which now stand nearer than their feet and cast a shadow of their own.
  A track in deep snow covers the legs of who steps back into it, as on the DS, but not of our following Pokémon, which always
  stands in the player's last one (`effects.ts` `TRENCH`).
- **The moves', machines' and floors' effects are the ROM's own models and clips** (`platinum-126`): Rock Climb's rubble every five ticks,
  the waterfall's splash and water, a trap's puff, the drill's sparks, a berry plant's sparkle, the mud of a bike slope and an
  escalator's steps. An escalator and a slope are props that the field sets going through `FieldView.doors`, but nothing waits for
  them. A plant sparkles when what is drawn of it changes while it is loaded, not when the patch is first seen or picked.
  - *Effects step while an Underground box is open* (`World.stepUnderApp`): the drill's sparks and the puff belong to its messages.
  - *The base's own puffs at its entrance are not drawn:* on the DS they are another player's, seen from outside.
  - *`platinum-126` has no upgrade step:* it adds models and textures that only the ROM has.
- **The Underground's puff covers the player, and the angled camera's cutaway leaves effects whole** (`effects.ts`): a
  character's upper part is drawn nearer than on the DS (`billboard.ts`), so a square turned to the camera covered only its
  feet. The puff and the '!' take the depth of an upright plane where that is nearer (`FieldOutput.standing`). The cutaway
  took Rock Climb's dust for land in the way; of the effects it now cuts only Veilstone Gym's tyres.
- **Texture cards rest on the map:** a leaning single-quad prop is moved along the DS view direction
  until its lowest opaque row meets the ground, so it looks grounded from our wider camera too.
- **Sprite frames follow the DS frame counter** (one update per tick, two on a step's last tick).
- **Zoom widens the view, not the camera:** the DS framing and target stay; the projection widens to the
  view. The minimum zoom keeps the view within 3.5 × 2.5 DS screens, because further out the view passes
  the DS far plane and objects beyond 32 tiles would pop in. Chunk loading follows the view's corners. The closest
  shows the whole DS view, but an upright phone, where that is a small field, has one step more, which cuts its sides.
  Options lists the steps by size, with AUTO at its own place among them.
- **One-tick pattern frames** (TV screens) are blended with the previous frame: a hard 15 Hz flicker on a
  modern display is not what the DS's LCD showed. Ties between translucent and coplanar opaque polygons
  go to the translucent one.
- **Whole device pixels.** DS screens and scenes are drawn at a whole device-pixel scale; a fractional
  fit is a counted last resort that tests require to stay at zero. The UI's `dot` and `unit` are whole device
  pixels too (at 175 % a 2-px dot is 3.5 device px, and pixel text drawn at 4 wrapped out of its box): the nearest
  whole size that fits, else the one below.
- **A DS screen on a desktop is about 72 % of the view's height** (`deskScale`, the nearest whole scale, for the menu
  apps, the battle window and the evolution alike): ×3 up to a 900-px view, ×4 from 934 (so a maximised browser on a
  1080p screen has it, not only full screen), ×5 at 1440p, always what fits.
- **Message boxes are the DS's text window.** Scene boxes use the field's full-width window (2,19) 27×4, 216 px
  of text; the waiting arrow takes no width, so a line never re-wraps when it shows. With its frame it is 252 px
  wide, so an upright phone has the largest whole size its width takes: a capital is 1.9 to 2.5 mm high on phones 375 to
  430 CSS px wide, where a DS Lite's is 2.1. An iPhone SE (750 device px) is six short of the next size and
  has 1.4 mm; larger text there would cut the frame or break the DS's lines elsewhere.
- **Render scale:** Auto caps the field's 3D at 2 device px per CSS px on coarse pointers; 2D keeps the
  full ratio.
- **One WebGL renderer per canvas;** a disposed field frees everything it uploaded but the compiled programs, which the
  next field draws with (`gpu-memory.rom.spec.ts`). Cinematic scene models load on first use, not at each mount.
- **The generic HM cut-in is Fly's cut-in without Fly's states** (one `FlyCutIn`, `fly` false: sCutInTaskFuncs closes
  the window after the slide), drawn through the same `FieldView.fly`; its timing (cry on tick 36, done on tick 59)
  is the one the field moves already waited on. A wide view stretches the Pokémon's ways in and out to its own edges in
  the same ticks (`fly-scene.ts` `monX`): the DS has it wait just past its screen, which the view would show.
- **Cinematics draw the authored scenes** (ships, Spear Pillar, the Distortion World entry, the title)
  from their own models, cameras and animations, with no procedural stand-ins. Where a scene used both DS
  screens it is recomposed as one; sub-screen-only parts are left out. The boats take the area light and its material
  colours; Spear Pillar's summoning has its own two lights (ov100_021D47A0), and its models keep their own colours.
- **Enhanced visuals are opt-in** (`packages/render/src/enhanced/`): Options › VISUAL STYLE (DS, SUBTLE, CINEMATIC) and
  ANGLED CAMERA, device settings off by default; the setup asks the style once (DS first and default) and skips the
  question once a style is stored. The DS look pays nothing (one null check per frame); the effects are a
  lazy chunk, and replays and tests keep the DS look. Lighting stays the DS's: the angled camera keeps the DS view
  space for the area light. The angled camera only replaces the DS camera under the sky; caves show
  the void past their rooms. Under it the fog reads linear view depth, shifted so the camera target sits at the DS
  camera's distance, and maps it back through the DS camera's planes to the density table; the rear plane takes the
  fog colour. Fog turns the sun off and lifts the bloom threshold over the fog's pale colour.
- **What the enhanced look draws depends on the kind of place** (`enhanced/place.ts`), read from the records, not from a
  list: an area light with an hour schedule is under the sky, whatever the map type says (forests and lakes are typed
  `cave`; Spear Pillar is typed outdoors and has no hours); woods are such places whose weather lays the leaf layer over
  the field, or a cave type with the forest's battle background (Ilex Forest). The volcano's ash is a layer too, but it
  falls: weather with particles makes no woods.
- **The volcano's ash is warm** (Stark Mountain, Route 227): the DS's grey haze turns brown by day and dark at night
  (`time.ts` `ashAt`), and its lava, the one glow the DS draws dull, lights the rock around it at every hour, since the
  ash hides the sun. Lava is a wide light: it throws no shadows of its own. Embers rise over it alone.
- **What lies on the ground is read from the map's meshes** (`enhanced/ground-map.ts`): each chunk once, a chunk a frame,
  into cells of half a tile that say open ground, green growth or lava. Material names say what may be soil or a plant;
  the texture's pixels say whether it is green, since Snowpoint's snow and the volcano's ash are `ngrass` too, and only
  what is on top counts. Leaves, pollen and fireflies draw where the ground below them and the ground seen behind them
  is green, so none hangs over snow, sea, sand, rock or a plaza; rain and snow have none.
- **One pass lights the picture** (`enhanced/scene-light.ts`): contact shade, lamplight, clouds, leaves and water are
  worked out at about half a DS pixel and put on at full size from the texel of the same surface (nearest in depth), so
  no light smears over a sprite's edge. Light multiplies the DS's own colour, moves in steps of a whole map texel, and
  ends in a soft shoulder under the text boxes' white.
- **A wall is shaded only by what touches it** (`scene-light.ts` `occlusion`). The contact shade goes by depth from the camera, and
  furniture a few units before a wall lies as deep as the wall higher up: it left blocky stains there. So on a wall each
  shaded pair looks for where the nearer side's edge crosses the wall, and does not count if there is a gap. Floors keep the
  shade of all that stands on them. Thin relief on a wall (a sign, a door frame) counts as a gap, so its faint rim is gone.
- **Lamps light by a map from above** (`lamp-light.ts`): every lamp and window is walked once against the heights of the
  built chunks, so walls stop it; the map is drawn again only when the chunks or the place change. A frame pays one
  look-up, however many lamps there are. What counts as lit glass, and its colours, is one table (`PANE`,
  light-sources.ts); panes are found by the DS's own light mask.
- **CINEMATIC's caves are dark but for their lights** (`scene-light.ts` `torch`): a pool of light goes with the player,
  round, soft and stopped by rock, and the rest falls to a blue dark that still shows the way. What stops it is drawn
  each frame as seen from the light, over the lamps' height map: for every way out, the steepest rise up to each
  distance (`HORIZON`), which a pixel looks up. A march from each pixel would have to be as fine as the rock's edges:
  16 steps left stairs along every pillar's shadow. A shadow is as soft as a lamp 7 units across makes it, wider the
  farther it falls. The games' caves have no lamp or lava; their own lights are the daylight painted before a way out
  and the bright floor of a passage, so those light the rock around them, as do crystals and what a mod calls a lamp
  (`light-sources.ts` `caveLight`). People keep their own colours in the light, where the DS's area light paints them blue.
  A cave is rock by its records (`isCavern`): the ironworks, the Old Chateau and Spear Pillar are none. A cave that needs
  Flash keeps the DS's circle and its light until Flash opens it. The specks show only over drawn rock, brightest near the
  player. A cave's fog is dark with it, and its white layer thinner. The last quality step drops it all.
- **Woods trade the DS's leaf layer for light on the ground**, and their white fog for green by day and blue by night: the
  layer is a flat picture made for the DS camera, and the angled camera sees far enough for the white to look pale.
- **Water is known by its material name** (`water.ts`), which the field's second target carries. The mirror is the picture
  itself, traced in the depth buffer, so it shows only what is on screen: banks and bridges. People are cards that lean to
  the camera, which it would show squashed, so still water keeps the DS's mirrored sprites; the sea, which has
  none, traces them. Where nothing stands behind it still water would be a flat pane, so the clouds that pass (CINEMATIC, by
  day, in fair weather) show in it. Fair weather is the weather's word (`fair`), not the lack of fog: Route 208 and Iron
  Island have a thin haze in fair weather, and keep their sun. Which cells glint comes from 16 bits of noise: with 8, a whole pond blinked as one.
- **Rain puddles are placed, not a noise's level** (`ground-map.ts` `puddlesIn`): a few small rounds on a jittered grid that
  belongs to the world, each clear of everything that is not open, level ground, and fewer on a lawn. A level cut from
  noise ran under trees and tufts and was sliced off at their edge. They fill in seconds, dry over a minute, mirror the sky
  and its clouds, and what stands behind them: trees and houses by the picture's own column turned about their foot, people by
  their drawn frames. A true mirror's ray misses those, since the field's cards lean to the camera. A damp rim in three
  steps of the ground's own colour ties them to the ground.
- **Characters' shadows are their own sprite laid on the ground** (`cast-shadows.ts`), one quad each, away from the sun,
  the moon or the lamps around them; in rain, fog, woods, caves and rooms the DS's round shadow stays. Each starts at the
  ground behind the drawn feet as the camera sees them, from the frame's first filled row, measured in the picture; it
  is darkest there, and a short one is faint. The sun's leans at least 0.7 of the sprite's height to one side, as straight
  north it lay behind its own character from ten to two; it changes sides at noon, within twelve minutes.
- **SUBTLE is the DS's picture in better light:** lamplight at 0.6, shaped shadows, glints and rain puddles. It has no
  mirror on real water, clouds, leaf light, contact shade or blur: those change what a place looks like.
- **CINEMATIC's noon is as bright as the DS's.** The clouds' shadows were wider than the screen, so a cloud dulled the whole
  picture for a while; now they are about a third of that, with edges so wide that a small one stays faint, and the sun
  between them is a little brighter than the DS's light. Over eleven places the median is 0.99 of the DS's brightness (0.88
  before), and the vignette at noon is half what it was.
- **Reduced motion slows what the look moves to about an eighth** (clouds, leaves, water, particles); reduced flashing
  slows the glints alone. The look runs on the wall clock and its own fixed noise, never on the game's random numbers.
- **Characters stand over stairs under the angled camera too.** It looks down less steeply than a stair rises, so the
  steps of a stair down to the north (a terrain slope, or a stair model on flat terrain like Pastoria City's east
  gate) lay in front of a character on it and hid its legs or all of it. The billboard's depth anchor moves along
  the view ray past the walkable ground that hides it (`slopeDepthLift`: terrain and map-model heights, followed
  while they run on without a step, so walls, cliffs, trees and bridges still hide it). The DS camera keeps the
  plain billboard depth.
- **Night glows come from the map's own light sources:** materials the models name as lights (`light`, `lamp`,
  `_light`, `_lamp`) or windows (`mado`, `window`) are drawn again, additively, with only their bright texels, so a
  glow has its texture's shape and colour (red beacons stay red and blink with their animation) and the bloom spreads
  it. No hand-placed points. A glow is decided by the source material, per part: converted materials are shared by
  texture, and a roof that shares a light's texture must not glow with it.
- **The street lamps drawn as land are a small table of material and texture names.** Jubilife's plaza lamps
  (`c1_o02`, `c1_o02b`) and Route 206's lamp heads (`lambert14` with `r206_cy6`) are land parts whose names don't say
  light, and nothing else in the data does: white texels also make up snow, sand and the cycling road's dashes (the
  dashes share `r206_cy6`, so a name alone isn't enough there). The three pairs came from a look through every outdoor
  land texture; they name no positions and hold no ROM data, and the importer's output stays as it was. The other
  way round, the Poké Mart's `light2` and the Pokémon Center's `light_a` (with their roof textures) are not lights:
  they are the white trim bands around the whole roofs, and glowed like lamps from the angled camera.
- **Nothing the field draws is a light source, and the sun reads no pixels:** the field's colours are albedo, so the
  bloom threshold sits at white by day and at night (only the glows and particles pass it; at night a lower one
  bloomed Jubilife's pale fountain) and the golden hour is a soft warm light
  from the sun's side, without a shape. It had beams, a fan over the picture, and before that a radial scatter of the
  frame's bright pixels. Beams that belong to the screen stand still while the world walks past, like dirt on the glass, and
  a top-down view has no sky to scatter from. The light's side goes by the hour alone (`time.ts` `sunSide`), and a
  battle's light comes from the same side.
- **A chunk's land folds down at its edges** (`skirts.ts`): two chunks do not always meet at one height. Filler land stands
  up to 128 units over a route's, with nothing between, and a tall or wide view saw the haze or black through the gap
  (Route 208). The walls take the edge's own texture and light, in the land's own meshes, so they add no draw call.
  A side that a pond without a bed crosses has none: they would show through its water (the lakefronts' far ponds).
- **Iron Island goes on past its chunk** (`goes-on.ts`): its mountain is cut straight off at the chunk's north and east, with
  open sea beside it, which a wide window and the angled camera showed. A survey of Sinnoh's chunk borders found no other
  like it: where high land ends in view there is land on the other side too, and the walls above make a cliff of the step,
  or it is a low bank by the sea. So its land is built on in the browser from its own tiles, in the same meshes: the terraces
  run on to the east, and the west coast's cliffs turn the corner behind the mountain. Mirroring the whole chunk was tried: a
  second stair, pit and cave mouth showed on a phone. Holding the view there would take the player out of the middle, and the
  angled camera would still see past the corners. What goes on north lies a hair under the chunk's own cliffs, which reach a
  few tiles past that edge, so the DS's own picture stays as it was.
- **Cave mouths get a back** (`cave-backs.ts`): the game models one as a floor and two sides behind a hole in the cliff. The
  DS's camera looks down on the floor; the angled one looked through the top of the hole at the sea or grass beyond. Each gets
  a wall at the floor's far edge, found by the floor's shape, in the floor's own shade and in the land's own meshes.
- **The summoning's dark sky is carried on over its top** (`story-scenes.ts`): the scene's own ends just over the DS's top
  row, and the pink picture a tall view saw above it belongs to the DS's other screen.
- **At the map's end a view larger than the DS's stops and the player walks on** (`camera-hold.ts`), as far as the ground
  the DS's own picture shows around them stays in view. A view the DS's size therefore never moves. The shift is worked
  out per tile from the matrix's empty cells and the land's size, then taken as the largest around the player less the way
  there, so it never jumps, across a zone's border either. Sinnoh's own ends only: caves and Spear Pillar keep the DS's
  view, as the emptiness past them is black. Under a white fog it is a flat grey block, so foggy caves (Victory Road's
  Room 2, Turnback Cave, Mt. Coronet's B1F) are held at their near edge and sides; not at the far one, as a player who
  walks away from the camera there walks out of sight. The far plane goes out with it: from a height the DS's cut the low land off just past its own picture
  (Valor Lakefront's woods, Route 216), and the fog still reads the DS's depth.
- **The room camera holds the view at a room's sides** (an option, off: the owner played with it and prefers to stay in the
  middle, as on the DS). In the middle of a wide window a player by a gym's wall had up to half the
  picture black; now it is no more than the DS shows there. Its south edge is not held: the DS shows the black under the
  door as well, and an upright phone's player would go up to the top of the screen.
- **Over the map's far edge the angled camera sees a plain sky** of the hour, the colour water shows; holding the view there
  would give up the look ahead that camera is for. The white haze that some weathers lay behind the land (Route 206, Iron
  Island) gives way to it too, being white at night as well, and the DS never shows it as a sky. A fog stays.
- **Fog the DS never draws is not drawn in a taller picture either.** Those maps' white fog starts just past the top of the
  DS's own picture, so a phone held upright and the angled camera were white at the top. Above the DS's top row its camera now
  gives land the fog that land as high has in that row (`LinearFog.above`), so the haze the DS does draw, over the sea under
  the League's or Iron Island's cliffs, stays as it is. The angled camera's fog ends at that row's depth (`reach`).
- **The angled camera has one angle for each place** (`camera-rise.ts`): the more of a map's ground trees, roofs and cliffs
  hide at the low angle and not at the DS's, the nearer the DS's it stands, up to three quarters of the way, and in a town or
  city up to half (its house fronts are what one comes to see; whoever a roof hides is cut free). It follows
  from the built chunks' own heights, worked out once a chunk, over the map's chunks around the player (all of a town's),
  so it stands still while one walks around a town, and goes to the next map's angle over some seconds, by the game's
  ticks. Before, it followed the trees and houses within seven tiles: that hid about as much, and in a city it never
  stood still (Pastoria: 45 turns a minute). What an angle for a whole map leaves hidden is some ground behind roofs;
  whoever stands there is cut free (below). A camera region's angle is its author's and stays; with reduced motion the camera stays
  low. The simulation knows nothing of it.
- **The angled camera cuts away what hides a character** (`cutaway.ts`): it looks down less steeply than the DS camera, so
  canopies and roofs to the south cover what the DS shows. Over the player, the field is drawn once more, only as large as
  the hole, without the map and prop pixels nearer than the sprite, and laid over the picture with a soft edge. A fade per
  tree was the other way, but chunks merge their meshes by material, and translucent canopies would need sorting under the
  DS's translucency rules. Dots along the edge, the first form, crawled as one walked.
  A cliff is a shell with nothing behind it, and neither has the ground: a pixel that is empty in the hole's picture keeps the
  rock, and what is no nearer than the character's head stays (the ground, a fence, a stair's landing). Flowers, snow
  and shadows are cards, no steps of a stair: lifting the sprite over one left the nearest canopy over the player's body.
  The hole is cut by the very planes the sprite takes its depth from, the deck over it among them (`Standing`): worked out
  apart, they disagreed under a bridge, and the deck stayed (the last row of Route 205's, most of Cycling Road). It opens in
  land alone: a sign, like any character, is there or hidden whole, never half eaten.
- **People, items and signs get such a hole when the angled camera hides them and the DS's does not** (`sight.ts`): nine
  points of the figure are looked at from both cameras against the chunks' own faces and the texels of the trees' cards, so
  what the DS hides stays hidden, but beside the player, whose hole would show half of them (the partner under a bridge). A hole opens as the DS's picture comes to reach it, and over ten ticks when someone walks
  behind a tree. Counting them in the map's angle was the other way: a single item would have brought whole routes up to a
  town's angle.
- **The glints' sheets are turned noise:** value noise is a square grid, so sheets cut from it ended in straight edges
  along the screen. The lookup is turned and two sizes of the noise are mixed (`GLINT_SHEET`), from the same one texel.
- **Phones take a cheaper post chain** (`lowPower`, a coarse pointer): the bloom at a quarter of the pixels, half the
  AO samples, a coarser light pass without the water's mirror, and depth of field as one 8-tap disc pass instead of two
  13-tap passes. A fixed tier; the automatic quality step goes on from it.
- The 2D layers (weather, darkness, tints) draw on the screen over the post chain's output, never into its
  buffers.
- **A clear rear plane** (the Distortion World, Spear Pillar's and the League's weathers) keeps the field's pixels as the
  DS blends them: a see-through part over nothing keeps its own colour and alpha over the backdrop, instead of the black
  the buffer was cleared to.
- **Reduce flashing** caps white and saturated red overlays at 25 % and eases them. A single fade to black is untouched;
  in a battle, from the third turn between light and dark within a second of each other, any colour is held at the cap (WCAG's
  limit is three flashes a second). It follows reduced motion until chosen.
- **A shader patch must find its text.** three's shaders are changed by replacing lines of theirs, and `replace` leaves the
  shader as it was when an update renames one. `patch()` throws instead, and one test runs every patch we have.
- **Play links no shader program** (render `programs.ts`): a link holds up its frame. All the field can draw is asked for as it
  mounts (`fieldPrograms`: 19 programs), linked while the title shows and the map loads, drawn once out of sight and kept with
  the canvas's renderer, as three drops a program with its last material. A visual style's are asked for when it is chosen, and
  the look before stays until they are there. Few are enough because the map, props and effects have one shader whose uniforms
  say what they are (`fieldOutputs`); only a side, a texture or none, and blending are programs. A material that starts to show
  in the middle of play belongs in one of the two lists: `shader-programs.spec.ts` shows a field everything and counts links.
- **Textures drawn once are drawn again after a lost context** (the lamplight on the ground). What is drawn each frame needs
  nothing.
- **Reduce motion** (Options › Device: SYSTEM, ON) asks for what the system's setting does where the system has none or
  the player wants it only here. There is no OFF: a system that asks for less motion is always heard. Code asks
  `reducedMotion()` (render `motion.ts`), the style sheets `:root[data-motion="reduce"]` beside the media query; never
  `matchMedia` alone.

## Audio

- **The DS sound engine in an AudioWorklet.** The sequencer and synth follow the SND driver: 5.2095 ms
  sound frames, tempo, the end rule, channel allocation and priorities, PSG and noise, ADPCM, envelope,
  LFO and sweep. Decibel and sine tables are computed and checked against the ARM7 binary. No third-party
  sound code was read.
- **Two seams:** `AudioHost` (the game's deterministic sound system, a port of sound_system.c and
  field_bgm.c on the tick) and `AudioOutput` (start, stop, volume, pan per handle; the worklet synth in
  the app). The same commands come at the same ticks on every run.
- **One BGM at a time,** as the DS: cutscene BGM stops every sequence first. Battle and trainer-encounter
  music come from the decomp's tables; day and night music follow the game clock.
- **A screen with its own song asks for its sound scene, not for a song.** The map's song and the others sit on two
  music players, so a bare `playBgm` for the second leaves the first on. Evolutions from the Bag, eggs, trades, Poffins,
  contests, the Hall of Fame and the credits ask for a cutscene scene (everything stops, `playCutsceneBgm`), the
  Frontier's Brain for the battle scene. The game brings the field's music back in one place, as an app closes (the DS:
  FieldMap_Init), so no way out of a screen can forget it: nothing when the field scene is still on, the paused song faded
  back in after a battle, else the song from the top. A lost battle's music
  goes on into the blackout and fades there, unless its script goes on (`return_to_field`, or its end).
- **Where the DS starts a song directly, ours takes the place of the one that sounds** (`replaceBgm`: scripts' `play_music`,
  the victory music, SEQ_SHINKA). Platinum's own scripts silence the map first, so nothing changes for them; a mod's song
  may use either player, and would play over the map's. Every replay stops where two songs sound at once
  (`SoundSystem.songs`; one that is paused or fades out for the next does not count).
- **The title's and the ending's reverb belongs to their song** and ends with it, whatever ends it. The Pokédex cry page
  sets the same effect itself.
- **Fast-forward keeps pitch:** the sequencer and fades run N times per sound frame; channels stay in real
  time.
- **The message box's confirm sound comes from the text printer,** as the DS's TextPrinter_Continue: SE_CONFIRM
  when a press ends a {clear}/{scroll} wait, in the field, battle, evolution and intro alike. The closing
  press (wait_button), speed-up presses, a battle message's auto-scroll running out and the battle's
  post-message wait stay silent; talking to someone sounds through the script's own PlaySE.
- **The press after a menu message's last line is silent** unless the DS app plays a sound there (`Dialog.say`'s `press`):
  the party's level-ups, moves learned, capsules and HP given (SE_CONFIRM), an item between a Pokémon and the Bag in the PC
  (SEQ_SE_DP_DECIDE), Mystery Gift's "no gifts" and "received", the Castle's messages.
- **The start menus sound as the DS's** (main_menu.c, mystery_gift_app.c, naming_screen.c): SE_CONFIRM on the
  main menu's moves, choices and B, Mystery Gift's SEQ_PRESENT and list sounds, the naming keyboard's own. The
  DS plays a choice's SE out during the menu's fade; we have no fade there, so a cutscene BGM that follows (the
  title's theme, Rowan's intro) waits for the SE to end. OpenSinnoh's own screens (setup, Options pages,
  data, mods) stay silent: they are not the game's, and DS sounds there would claim they are.
- **The weather sounds as the DS's weather tasks** (ov5_021D5EB8.c): rain loops SEQ_SE_DP_T_AME, heavy rain and the
  thunderstorm SEQ_SE_DP_T_OOAME, at the sequence's own volume with no pan and no fade. The loop starts with the task
  (its fade in, or at full on a map load or the field's return) and stops at the fade out's start, a warp, a battle or a
  menu app that replaces the field map (the start menu, save prompt, shop and item wheel keep it). Each lightning flash
  plays SEQ_SE_DP_T_KAMI2 (long) or SEQ_SE_DP_T_KAMI (short) as it starts, so the world times the flash and the renderer
  draws `FieldView.lightning`. Other weathers are silent. The world runs it on the game tick through the game's sound
  system with its own PRNG: no game state, no game random numbers. The world does not see the renderer's particles
  drain, so a fade out's end is its ramp length (`weatherFadeTicks`), a few ticks before the drawn rain is gone.
- **The Dance Competition's beat clock follows the music as we play it.** The DS drives the dance's frame counter from
  the BGM sequencer; ours plays in the worklet and reports nothing back. The round computes the sequencer's ticks from
  the game tick (the sound frames 1/30 s ticks hold, the song's tempo per frame) and runs the DS's VBlank resync on
  that, so the beat stays on the music the player hears and replays stay exact; steps are graded on their input's tick
  (docs/research/contests.md §6.8).
- Volume and mute are device settings; the DS STEREO/MONO option applies. The audio context suspends with
  the page and resumes on the next gesture. Muted, the synth keeps its place without mixing.
- **The audio device opens before the title, warmed first.** Chromium's first AudioContext holds the page for a quarter
  to half a second while the audio service starts, so the service is started while the game loads (`warmAudioService`):
  a phone-speed start is 0.2 s shorter. Opening the device after the title's first frame instead would freeze the title's
  fade for as long.
- **The game does not need its sound to start.** Without Web Audio or an AudioWorklet it plays in silence and says so once. A
  synth that did not load is asked for again at the next key or tap; meanwhile nothing is queued, and the song
  that should be playing starts when it is there.
- **Commands wait per handle,** not in one line: an effect does not wait for a song that still loads. What
  concerns the whole output (volume, stop all) waits for all that came before it. A sequence the synth cannot play
  stops only its own handle, and is reported; the importer still fails on it.

## Battles

- **Engine:** `@pkmn/sim` (MIT, gen 4, pinned) inside our own controller in `packages/battle`. Pack
  numbers overwrite the sim's through a dex mod built per pack (constructed privately per pack, so no
  global registration leaks). Catch, run, exp, EVs, prize money, trainer AI, Safari and the first-battle
  rules come from the decomp. Battles are deterministic but not frame-identical to a cartridge; porting
  the decomp's engine stays the fallback.
- **The controller is one generator on the tick:** intro, prompts, the turn's protocol in DS order, the DS
  gauge speeds, faints, exp, level-ups, move learning, the end. Battlers are DS ids with owners; doubles,
  two-trainer and tag battles run on the sim's `doubles` and `multi` formats with adapters where the sim
  mixes owners. DS rules win over the sim's (loss when the player's own party is out, prizes, Heal Bell).
- **Trainer AI is the ROM's bytecode** on our interpreter (all 109 commands, kept quirks such as s8
  scores), fed by a view of the sim's state that ports the battle_lib routines it calls.
- **Local dex patches** fix parity gaps against the decomp (accuracy stages, multi-hit, Substitute,
  Pursuit, fog, field weather, EXP rules). The damage steps after the base formula are our own, in the DS's order
  with its integer cuts (`sim/damage.ts`): the sim's event chain rounds differently, which changes knock-outs. Remaining gaps are listed in `docs/research/battle-parity.md`.
- **Messages are the ROM's battle strings** with their markup, printed by the shared `TextPrinter` with
  the battle's flags (A/B and touch speed-up, auto-scroll). Every protocol line maps to a string or the
  test fails. Where the sim tells it otherwise than the DS, the DS's telling wins: a berry's line names the berry
  (the sim logs the item, then a plain boost or cure), a hit survived by a Focus Sash is told after the hit, a draining
  move at full HP still says so, and Brick Break and Defog tell their screens once.
- **After a catch the scene is shared by the battle and the Pokédex** (SEQ_CATCH_MON_*): the battle goes black
  and hands the screen to a new species' Pokédex entry, whose picture slides, in page coordinates, to where the scene
  then shows the caught Pokémon alone (`BattleView.caught`). Its black is a field of its own: `fade` is the battle's
  exit, which dissolves the desktop's window. In portrait the Pokémon stands in the middle of the stage, not at the DS's row.
- **The battle texts' `{WAIT n}` codes play the fanfares** (BattleMessage_Callback) and hold the text on the game's own
  count of the fanfare's length, as the menus do, so a replay waits the same without a speaker.
- **Presentation from the ROM:** the command card is the touch-screen buttons, the target screen and the
  move-learn flow are the decomp's, healthbox digits are the ROM's, and the scene preloads its art (the
  game holds on the cut-in's black screen until it is in; a 5 s watchdog fails loudly).
- **The encounter cut-ins are the DS's, chosen in the battle and drawn by the app.** `cut-in.ts` picks one from the
  setup (enc_effects.c) and holds its timing; the view carries only which one and its tick. `cut-ins.ts` draws it from
  that over the whole view: a place on the DS screen is the same share of the view, pictures keep one whole scale, and
  the League's two faces stand one above the other in portrait. The camera moves by wrapping the world view the
  renderer reads, so the renderer knows nothing of battles. The DS's camera goes through the ground at the end of some;
  ours stops short of its target. Reduce flashing keeps every cut-in to at most three strong flashes a second (but
  for a spot where a face slides past): it caps the whites, flashes once instead of twice, ends in black instead of
  white, and leaves out the over-exposure, Mythical's camera jumps, the VS's outlines and the League's burst, light stripes
  and running banners. With "reduce motion" the field only fades to black, and the Leaders and the League appear in
  place. A pack without the art keeps the wild cut-ins. The Distortion World keeps its own camera.
- **An opposing trainer's picture plays its intro animation as drawing only** (Task_SetTrainerEncounter): the view says
  at which tick the trainer stands (`introAt`), the scene picks the frame. On the DS the first send-out waits for the
  animation to end; ours does not, so the timeline and replays stay as they are. The messages outlast every animation
  unless the player hurries them, and then the trainer slides off still moving. The white flash ten of the classes have
  (SysTask_ScreenFlashForThrow) comes from the pictures' frame attributes (`Ui2dFrame.flash`), under the textbox and capped
  by "Reduce flashing". HeartGold's files have the attribute in 19 classes, but nothing confirms what it does there:
  its trainers do not flash.
- **Move animations run the ROM's scripts on our animation VM** (SPL particles, OBJ cells, BG fades), one
  DS frame a tick. A script plays only when everything its static walk reaches is implemented; otherwise
  the battle keeps the generic hit and logs it. Choreography is an independent approximation, not a
  pixel-exact reproduction.
- **The last nine move animations** follow the decomp's functions: BG2 holding a battler's picture
  (LoadPokemonSpriteIntoBg) is a view of its own (`AnimView.bgMon`: the picture, the layer's offsets, its HBlank lines,
  blend, priority and window 0), Surf's and Muddy Water's waves are a background in BG2 (`AnimBgView.custom`), and
  StartBattlerSlideIn mode 0 is the decomp's picture swap (`picture` on battlers and copies), not a slide. Blends draw
  as BG2's or the OBJ's EVA alone, as the other translucent effects do. Spite's darkening of BG palette 8 never shows on
  the DS: LoadPokemonSpriteIntoBg, the next command in the same script frame, loads the picture's palette over both
  buffers before the VBlank transfer, so the picture keeps its own colours. Mode 2 swaps in Substitute's doll.
- **Transform's look stays** (`BattlerView.look`): from the `-transform` line the battler's sprite shows the target's
  species, form, shininess and gender (BtlCmd_Transform's copy, `transformedGender`) until it leaves the field, in the
  scene, the animations' pictures and BG2. Its name, level and healthbox stay its own.
- **The shiny sparkle** is common animation 11 (`shiny`) on the animation VM, played once a shiny Pokémon is in place
  (wild after its slide-in, a send-out after the flash and any capsule seals), before the healthbox slides in. The DS
  runs it beside the healthbox and plays a doubles pair's at once; we play them in turn. Like the DS
  (BattleDisplay_PlayMoveAnimation), it plays with the battle scene off.
- **A move that can't be used now is refused, not hidden:** every move button can be pressed (keys or card). As on the
  DS (BattleSystem_CanUseMove), the list closes, the reason's message prints (from the sim's `disabledSource`: Disable
  or Encore, Torment, Taunt, Imprison, Gravity, Heal Block, a Choice item, then no PP), and after 40 ticks the list
  comes back on that move. `choose` from the command prompt (replays) still throws for such a move. A prompt answered
  once (the card answers between ticks) ignores the keys until the script takes the answer, and the card's buttons
  answer once per card shown.
- **Layout:** a framed window over the dimmed field on big landscape views, full screen on phones; scene
  and card composed at the largest whole-pixel scale. A screen the battle opens dims the window only: the field is dimmed already.
- **A battle in its window fades to what comes next** (`Game.afterBattle`): it dissolves only into the field. Before an
  evolution the window alone goes black, and the scene opens in that window; before a blackout the whole view does. On the
  DS the screen stays black there.
- **Under a notch the backdrop goes on to the edges of the glass**, sideways as upright: the canvas covers the whole view and
  the scene, the boxes and the card are placed in the part that is clear of it, pixel for pixel where they would be without the
  rest. The starter scene's floor goes on the same way.
- **Past the DS's screen a battle's pictures go on by a few rules** (`battle/wide.ts`), not one per move; the DS-sized middle
  and the window stay as on the DS. Rows go on to and fro (the sky above, the ground beside and under the textbox), columns
  repeat or go on mirrored, rays go on in the colour each has at the picture's edge, a veil (sand, haze) repeats on every
  side, and a shake scrolls the layer instead of moving the drawing. What each of the moves' 49 backgrounds is, a table says.
- **Portrait battles are a stage over a command deck** (`battle/stage.ts`), not the DS's 4:3 frame: the deck (27 % of
  the view) holds the textbox and the command card in turn, the stage fills the rest, the foe stands higher and both
  sides draw bigger, their healthboxes at the view's edges. The backdrop's rows stretch by a whole scale of their own,
  so the DS's background rows still pass behind both battlers; above them the art is mirrored (in landscape too). The backdrop runs on under a
  notch; the battlers, the boxes and the deck keep clear of it.
- **Portrait moves the battlers, so everything placed in DS coordinates moves with them:** particles, cells, sprite
  copies, balls and lunges are shifted whole, by the shift at their centre: one amount around the foe, another around
  the player's Pokémon, a smooth blend between. An impact keeps its shape on its battler; a projectile leaves one and
  arrives at the other, its path bent a little. A particle takes the shift at the middle of its burst (`AnimParticle.at`:
  a particle without scatter that the SPL port moves beside it, no random number drawn), so jaws, rings and debris stay
  whole however far they reach; the particles of a shower over the screen go each by their own place. The timing, the animation VM and landscape are untouched. The other way
  (a larger DS frame centred under a sky, no battler moved) left the foe small and the height unused.
- **A trainer who comes back to speak stands further in in portrait** (`Stage.speaker`): the DS has it 32 px right of its
  Pokémon's place, past the narrower view's edge. Its slide ends where its picture meets the edge, and it still leaves whole.
  A leader who speaks with its last Pokémon out keeps the DS's place, cut by the edge: further in it would be behind the Pokémon.
- **A copy beside its battler that portrait would cut stands on the other side.** Role Play's copy is 32 px behind the
  player's Pokémon, where a portrait phone's view ends. The animation marks it (`AnimSpriteView.beside`) and the scene
  mirrors it only when its picture would cross the edge; the stage keeps its scale.
- **A foe stands on its shadow at its own height** (`PokemonSprites.yOffset` and `shadow`): the scene lifts the picture,
  the shadow stays 36 px under the battler's place. The VM knows the height too, as BG2's copies and
  `ScaleBattlerSprite` measure from it.
- **The acting Pokémon and its healthbox bob in singles too, and stand still under `prefers-reduced-motion`:** the bob
  only decorates a prompt that is already on screen.
- **CINEMATIC lights a battle by where it was met** (`battle/light.ts`): the place, the hour and the weather give one light,
  as in the field. It is on the art, not over the picture: the backdrop, the platforms and each Pokémon and trainer are lit
  once at the art's own size, the edge that faces the light brighter in its own colour, and the battle draws those where the
  DS's look draws the ROM's. So everything a battle does afterwards (a move's fades, flashes and particles, the
  healthboxes, the text) keeps its colours and time, and a frame pays one more fill, the shade over the backdrop. By day the
  light only takes away: the art is at full green and white already. Weather a move brings is the move's, and changes nothing.
- **Entrances and party rows are headless steppers** (`PokemonAnimPlayer`, `PartyGauge` in packages/battle): a tick each a
  game frame, a plain view out. The player takes a record's `PokemonSpriteAnim` and nothing of the battle, so any screen
  that shows a Pokémon can run it. The importer writes the frame tables' loops out, so a player only walks rows.
- **A battle keeps the DS's time.** Every line stays as long as its script says (WaitButtonABTime: 30 ticks for most, 15, 60 or
  none for the rest, which each have a named constant and a test), and a healthbox slides in beside the script after its fixed
  WaitTime while the Pokémon moves; the next line waits for both. "What will X do?" and its card come at once, whatever the text
  speed, the cursor on that battler's last button until another Pokémon comes in. Party rows and entrances show with the battle
  scene option off too, as on the DS; a hit then follows "X used Y!" at once. A hit blinks for 17 ticks with no side shake, and
  a foe trainer who comes back to speak, either of two, comes and goes at 5 px a tick to one place (Task_FlickerBattler, Task_SlideTrainerIn).
- **A battle opens in the terrain's flash** (`controller/terrain-flash.ts`, decomp SysTask_SetupUI): 28 frames of the place's one
  colour, with the terrain's particles, before either side slides in. "Reduce flashing" caps the whole of it, the plain colour too, or
  it would jump. The message window comes up from under the screen as the picture appears and is black until frame 50, as on the DS (over the
  Distortion World's white flash too, which is the DS's at any hour). On an upright phone the particles are spread over
  the taller stage by their lowest row, not by the battlers' shift: a wave's cut lower edge stays behind the deck. HeartGold uses Platinum's
  tables: its scenes and particle files have the same numbers.
- **An animation decides who is in sight after it** (`playAnim`: the DS's sprites keep MON_SPRITE_HIDE): Fly's user is gone
  until its attack, the target of Whirlwind too. The healthboxes go while most moves play: MOVE_FLAG_HIDES_HP_GAUGES keeps them.
- **Pokémon move in the menu scenes where the DS moves them** (menus `FrontAnim`, app `front-picture.ts`): in the evolution,
  the hatching and the capsule editor's Test by script and frame table, in the trade by the table alone, in the Hall of Fame by its
  two pictures alone (not the table's offsets), on the summary as it opens and at each other Pokémon (mirrored there, as the DS turns it to face the pages, unless the species has `flipSprite`).
  The Pokédex never moves its pictures, and the battle's own summary has none on the DS, so both stand still. The summary
  redraws its canvas in place: a page rebuilt each frame would drop a press. On a phone the Modern summary scrolls only the
  Pokémon's facts when the room is short, so no scrolling box cuts or counts the picture's room to move.
- **The trade is simulated headless and one screen follows the ball** (menus `trade-scene.ts`, app `trade.ts`): the DS plays
  its tube and its two skies over both screens. Ours shows one, and moves from the lower to the upper as the ball does
  (`rise`), so no picture is cut. The skies' two pictures do not meet, the hinge is between them on the DS: the upper one goes on
  mirrored under it as it fades. The ball is the ROM's model, drawn with three.js at the DS's 256×192. The tube is no model: it is
  the DS picture on an affine background, with rings that are added to it and streaks of light.
- **The menus' scenes run the DS's own particles** (menus `spl-burst.ts`, app `particles.ts`): the Egg's shards and
  sparkles, Manaphy's light and the party's form changes are the ROM's emitters in the battle's particle system, simulated
  headless, as the next crack and the changed picture wait for them. The party's burst is drawn over the member's own icon,
  wherever the layout has put it.
- **What moves on a Pokédex page moves by the game's tick, not by the view**: the weight check's scale comes as all its
  frames at once (menus `dex-scale.ts`) and the forms as a slide with its first tick; the app's canvas (`dex-stage.ts`) plays them.
  The view changes only when the player does something, so the page's buttons are not made again thirty times a second.
- **The cry page is one board with its machine on it** (menus `dex-cry.ts`, app `dex-cry-panel.ts`): beside the page where the
  window is wide, under it on a phone, in both drawings. The machine's state is drawn in place, never by making the page
  again, so a finger keeps the ball it holds. A small Modern window leaves off the picture and the meter over the
  waveform instead of drawing the machine at half its size. Reverb and filter are over the whole output, as on the DS.
- **Easy Chat's touch screen is part of its page** (menus `easy-chat.ts`, app `easy-chat.ts`): GROUP MODE and ABC MODE beside
  the page, or under it on a phone; SELECT switches them too. As on the DS the moves are words only after the Hall of Fame, and a group
  without words shows as "???". Two differences: a chosen word moves the cursor on to the next blank, and every language's
  greeting is offered (the DS unlocks the foreign ones by meeting players). As in every language's ROM, Judgment, Dark Void, Seed
  Flare, Multitype and Bad Dreams are in no list (`UNLISTED`); a save that holds one still shows it.
- **Easy Chat's and the naming keyboard's moves play over the new view** (app `transition.ts`): the slides and fades have the
  DS's lengths, but the model has already changed and takes input, where Easy Chat on the DS waits for each to end. So
  "Is this your answer?" and the chosen word show at once, not after the fades. With reduced motion there are none.
- **In window mode a battle's DS screens lie on its window**, not in the middle of the view: the window sits higher, as
  the command card's band hangs under it.
- **Every item is held in a battle**, also one the sim's gen 4 does not know (`sim/items.ts`: an Exp. Share, a Pearl, each Mail, a mod's
  own): an entry with nothing but its power for Fling and Natural Gift. So it can be stolen, swapped, thrown and knocked off, and
  fills its holder's hands. The party gets what the DS writes to it as it happens: what a Pokémon holds, or the first item
  knocked off it. Outside the Frontier no enemy, a trainer's or wild, takes an item.
- **A rampage (Thrash, Petal Dance, Outrage) is our own condition** (`sim/rampage.ts`): it counts its turns whether or not they hit, and
  one lost to paralysis, flinching or the target's type ends it without confusion. The sim's ends at a miss.
- **The Frontier's battle rules** come with `BattleSetup.frontier`: no switch offered after a foe's fall, Soul Dew does nothing, its
  trainers steal, and a partner fights on when the player's own Pokémon are out (in a story battle that is the loss).
- **A turn outside the sim is no move:** a bag item, a trainer's item or a failed run gives the battler the hidden pass
  move, whose before-turn callback takes it out of the sim's queue, so no move-time effect sees it (Taunt, a Choice
  lock, sleep, paralysis, confusion, Encore) and it never becomes a last move (Spite, Encore, Disable, Mimic, Sketch,
  Copycat; decomp: the item and run commands skip UpdateMoveBuffers). Truant's loafing turn still flips (the DS counts turns).
- **The sim's request is not the battler's moves:** it is made at the end of the last turn, so it still lists that
  turn's pass or escape slot (a trapped roamer's failed escape), and it hides a move a foe's Imprison seals from the
  last Pokémon a side has. The wild AI picks from the sim's own move slots; the request is read only for what the sim
  offers (a lock, Struggle), without the pass and escape slots.
- **No usable move is not a lock:** when no move can be used (no PP, or every move refused, a foe's unrevealed Imprison
  included: read from the sim's own move list, not the request), the battler still chooses its command, as the DS's
  STRUGGLING_ALL does: the bag, the party, run; FIGHT opens no list, says "X has no moves left!" and struggles. Only a move the battler is locked into (Outrage,
  Uproar, Bide, a recharge, a charged turn) skips the command.
- **The move list is the battler's moves, not the party Pokémon's:** after Transform the target's (5 PP, the maximum
  from the user's own PP Ups by slot), and Mimic's copy in its slot, from the sim's move slots. Their targets are as
  they act now: a non-Ghost's Curse aims at its user (decomp RANGE_USER), whatever the slot says. The forget screen of a
  new move is the exception: it lists and changes the party Pokémon's own (battle_party.c), and refuses an HM's move.
- **Experience touches a Pokémon in battle only at a level-up** (decomp BattleSystem_ReloadPokemon): its own stats again,
  even while Transformed, but the moves Transform and Mimic copied stay. Without a level nothing of the battler changes.
- **A trapped Pokémon can't be switched out from the command card** (decomp Battler_IsTrapped, read from the sim's trap
  state); the party sheet refuses the pick with the ROM's message. A replacement after a faint is never trapped.
  RUN is refused the same way, with the reason and no turn lost.
- **The turn is told in the DS's order, not the sim's** (`controller/ds-order.ts` reorders the log before it plays):
  a spread move target by target, faints after the move's own lines, one effectiveness line for a multi-hit move, EXP
  last. It moves lines only, never what they did.
- **The sim's silence is filled by lines, not rules** (`sim/reasons.ts`): where the DS says why a move did nothing and the
  sim only "failed", a patch logs `-opensinnohwhy` with the reason. It returns what the sim returned and draws no number.
- **A few battle strings are found by number in HeartGold** (`HEARTGOLD_PLACES` in `messages.ts`): its import names only
  the strings known when it was made, and holds the whole bank by number. The next change of that import names them.
- **The battle's sounds are one table** (`controller/sounds.ts`), played by the controller beside what they belong to,
  through the game's sound path. One player holds one sound, so a new start replaces the old and fast-forward cannot
  pile them up.
- **Experience is paid inside the turn.** The sim's turn stops after an action that felled a foe with more to come
  (`stopBetween`), the experience and its level-ups play, and the turn goes on with the new level, stats, HP and moves, as
  on the DS (MoveEnd). The turn's end is one action of the sim, so `pauseEndEffects` puts off its effects after the one
  that felled the foe: a level gained from the foe's poison adds its HP before your own poison, as on the DS
  (AnyExpPayout before each).
- **The level-up window waits for a button** (gains, then totals), as on the DS. It is no prompt: replays press A on it
  by themselves (`until.ts` `tickOn`), so a replay never names a level-up.
- **Obedience is a rule we add to the sim** (`controller/obedience.ts`), checked as the Pokémon acts, after sleep and
  paralysis and before the PP is spent. It draws numbers only for a traded Pokémon above the badges' level, so other
  battles keep theirs.

- **Johto's battles in Platinum's scene** (J1): the music is the HeartGold game's when the enemy class or wild species
  is a HeartGold game's, or (Platinum's species) the zone is (`hgss:SEQ_GS_*`); the eyes-meet music is imported per
  class. Trainer AI is Platinum's (one `aiScripts` record; HeartGold's item routine is not applied to `hgss:` trainers
  yet). Each game counts its own badges for its marts (`badgeCount`): Cherrygrove's mart sells the no-badge tier to
  Sinnoh's Champion.
- **The catching lesson plays the real menus** (contracts 0.84.0). The battle and the lesson's bag time the hand's presses in
  ticks, as the DS's indicator does, so fast-forward and replays need nothing of their own; the app only draws the hand over
  whatever button the player's menus show (`battle/hand.ts`). The lesson's bag asks USE, as the DS's does; the player's own
  battle bag still throws a ball at once. Waits (`advance text`, `until battle`) pass over the lesson, as nobody answers it.

## Menus and UI

- **Menu screens change through black, and nothing waits for it** (`ui/screen-change.ts`). The model and the input
  change at once; the screen before stays as an inert picture until the black is whole. 3 ticks each way where the DS
  has 6, for players who press through menus. A change during a fade goes on from what is on screen, so nothing piles up. Windows over the field come and go in 4 steps with their dimming.
  Reduced motion swaps the screens in one frame.
- **Who owns the screen picks its style.** Whatever the game draws (message boxes, YES/NO, the start menu,
  battle, bag, party, summary, PC, Pokédex, naming, the intro) stays DS-faithful with the ROM's art, font
  and frames. OpenSinnoh's own screens use the OpenSinnoh UI design system, even when opened mid-game.
- **Coloured and double-height words are marks in the printed text** (contracts text.ts `styleMark`, made by the printer's
  `toPrintOps`), one per change of style, on the letter it starts at. They take no room and no time, so the wrap, the pages
  and the typing are the plain text's; a colour lasts over lines and pages until the text changes it, as on the DS. The
  text's numbers are the window's palette slots, so each window names its own colours (app `tint.ts`, `PALETTES`): 2 is
  blue in a message, red in the summary and green in the Battle Castle. Double-height letters are the DS's stretch of
  rows 2 to 15; the line height stays 16. Screen readers get `spokenText`: no marks, no pocket pictures, PKMN as letters.
  The Modern menus keep their one text colour.
- **The menus' messages print as the field's do** (menus `dialog.ts`, `Dialog`, on the shared `TextPrinter`): at the text
  speed, a fresh A or B hurries them, `{wait n}` codes time their sounds, and the arrow, YES/NO, lists and counts come once
  the text is out. Screens whose DS app draws its messages at once (TEXT_SPEED_INSTANT or no text printer: the summary, the
  PC boxes, Easy Chat, Poffin cooking) make theirs `INSTANT`; the Frontier's screens draw theirs at once too, but for the
  Hall Matron's (battle_hall/main.c). The app stack drives the top screen's dialog, so no
  screen counts letters itself. A tap finishes the page (ours: the DS has no touch there), so touch never needs more taps
  than holding A. The app draws the finished page once and uncovers it in place (`ui/letters.ts`): nothing wraps anew,
  focus and a finger's target stay, and a screen reader hears the message once. A purchase changes hands as the clerk's
  thanks end, as on the DS, so a replay reads the money after that press.
- **One input a tick changes a screen.** Two buttons can fall in one tick (33 ms: two fingers, A and B mashed), or a tap and
  a button. They are taken in turn, and the first one that changes what is shown ends the tick (menus `takeOne`; the same
  in the battle's prompts, Options and the title): the next one was aimed at what is gone. It used to go to whatever came
  up, so A and B on SAVE answered a question that was still printing and stopped the game. The DS reads all of a frame's
  keys too, but each of its screens looks at one of them. Two directions still go together (the Modern party sends the two
  that reach its next row), and a key on a focused Options row comes with the tap that puts the cursor there. A free cursor (mining, dress-up, a trap's screen) still moves and
  acts in one tick.
- **The player may pick.** MENUS (Options › Device, a question of Rowan's on a new device, `lantern-nds:menu-style`, Original
  by default) swaps a recreated screen for a second drawing of the same app view in the design system, for the party,
  bag, summary, PC and Pokédex. Same model, taps and sounds, no new state; not in the save, and replays keep the original
  drawing. The party and bag a battle opens follow it, like everywhere else: the battle screen itself stays ROM-drawn.
  **The stage** (it replaced one capped window with a list and a detail, the Inspector direction, which was mostly empty at
  a desk and cut on a phone): the menu fills the room over the dimmed field; the list in a window, what is under the
  cursor large on the open stage, its facts in a window beside it. One of four layouts by the room's size (`modern.ts`
  `menuLayout`; `modern.css` reads `data-layout`): `desk` (three columns), `tall` (a tablet: the list beside the stage, the
  facts under it), `side` (a phone on its side: two columns on one full-bleed face) and `phone` (one column). A phone's
  detail shows only what the list does not: the party has none, the bag's is the description. A list that goes on fades
  at that edge. A name in the bag's list is never cut: the list is as wide as the longest names need, and breaks one over
  two lines where the screen has no room. The facts are ones the game prints a button away (contracts 0.69.1), computed by the menus, never here.
  The action window takes the place of the Pokémon's plate; on a phone it is a bottom sheet that names what it is for, over a
  list that stays where it was scrolled to (`data-keeps`). In the game the room is already clear of the notch and the home
  indicator (`layout.ts`), so these screens add no safe area of their own.
  The party list is one column over the game's 2-column cursor: the app turns up and down into the presses that reach the
  next stop. The summary with room is one sheet with every page a section, in the DS's order down its columns: the open
  page is the section with the cursor, left and right move it, and a tap in another section opens that page first. On a
  phone it keeps one page at a time under a pager (◀ the page's name ▶): six long page names do not fit tabs there. With
  nothing picked the open page holds the focus, so the d-pad and A reach the game. It is not redrawn for the sheen's
  frame count (CONDITION would replace its buttons every frame).
  The PC keeps the game's grid as it is (6 × 5, the header above, the party as one column to its right, as the cursor
  walks them), so the d-pad needs no translation; the party column shows whenever the mode has it, not only while the
  cursor is in it. The game's "pick a box" and "mark it" lines are a line in the detail, not a message box, so the box
  stays in reach.
  The Pokédex list is a plain scrolling list of every row that keeps the cursor's row in the middle, as the DS's wheel
  does; it is redrawn when the cursor moves, not for the wheel's position between rows. AREA, CRY and SIZE show the
  DS's own screen for the page inside the window (the map, the waveform and the silhouettes are the ROM's pictures), at
  the largest whole number of device pixels that fits. The PC's script fades the field out first, so the design system's dot
  grid is behind that one.
- **Every menu app is a DS screen** laid out in DS pixels at a whole unit (`ui/board.ts`), windows at the
  decomp's rects. Menus never scroll internally or clip; only lists the DS scrolls do. On phones a DS
  screen sits on a backdrop of its art's edge colours over the whole view.
- **The bag grows on a phone in portrait** instead of sitting in that backdrop: the ROM's picture is cut in its plain
  rows and columns (`Art.pieces`), the list takes the room, and the parts under and right of it move along at their DS
  distances. The party's column there gives up the second line of the prompt for bigger panels: a two-line message
  lies over the last one, as the DS's do.
- **The PC and the berry tag are pages of their own on a phone in portrait** (`storage.ts` `places`, `berry-tag.ts` `tall`):
  the ROM's screens are cut at their parts (the wallpaper, the preview, the party's tray; the title's band, the berry's
  frame, the graph with its plates) and put under each other at the largest whole unit the width gives. Parts that are a
  DS screen wide (messages, the box list, the compare board, a description) stay at the DS unit across the foot. The PC's
  tray is always out there, and a menu's rows are a finger's size.
- **The PC's touch-screen parts come to the one screen.** The box list opens over the box for JUMP and STORE, left and right
  (the Modern PC shows all eighteen, six across). Several Pokémon are picked up by a drag over them, or by holding A and
  moving with the quick cursor (Y) on. The markings filter is a bar at the foot on phones, and elsewhere opens from its
  button or with X.
- **Badges tarnish and are polished on the card** (`badge-polish.ts`): `badgePolish` is the DS's 0–199 per badge
  (absent: 140, as it comes), rubbing raises it and each day that passes takes 10 off. The two bright levels sparkle, and
  a tap plays the badge's note.
- **Touch on DS screens:** rows keep their DS size (16 DS px at the unit; 24 in the portrait bag and party menu); a row
  alone on its line taps across its whole window, and the d-pad drives every menu. Outside DS screens targets are 44 px;
  the start menu's rows are at least 40 (on a phone in landscape it is drawn at a bigger dot than the sheets).
- **A phone held sideways** (`layout.ts`): at size M the control columns give up their spare margin, and their keys down to a
  finger's 44 px, where the DS screens between them then grow a step (an iPhone SE: 1 to 1.5); the sizes S and L are the
  player's and stay. Over an open screen, and beside a phone's side controls in a battle too, the HUD row keeps full screen
  and fast-forward only. The open Pokétch stands in
  the top right corner, clear of the player, unless large buttons reach up under its screen (`watchCorner`). The trainer
  card and its case, too small there as a pair, show one at a time at the full unit: right and left, or the arrow, turn
  between them, and signing's windows lie on the card's upper half. PC compare and the Pokédex's cry
  page do the same (`ui/turn.ts`): X turns to the compared pages or the cry's machine, B turns back. The Underground's map
  takes the top right corner, over X (`rightCorner`).
- **Text reflows to its window;** message boxes wrap a line only when it does not fit.
- **Words the game draws come from the ROM where the DS has them** (YES/NO, AP/PP, the level mark from the font), so a
  German game shows German. Where the DS has no such text (the gift-code prompt, the Wonder Cards, our credits card),
  a small table per game language. Alphabetical lists (the Pokédex A–Z and name groups, easy chat) sort by code unit
  in English and with the language's own collator, punctuation ignored, in the others, which reproduces their ROMs' own sorted
  lists; the naming
  keyboard's pages are the build's, read from arm9 at import (`NewGame.keyboard`; without one, the decomp's US pages).
- **A medicine that would do nothing goes back to the bag,** as the DS: "It won't have any effect.", then A, B (or a
  tap, in battle) returns to the Bag, in the field (ApplyItemEffectOnPokemon) and in battle (BattlePartyTask_UseItem,
  the error window). A refusal to send a Pokémon in stays on the party. In the field an Egg cannot be picked for an
  item (SEQ_SE_DP_CUSTOM06).
- **A long list keeps its rows** (`ui/long-list.ts`: the bag, the shop, the Modern Pokédex). A screen is drawn anew
  whenever its view changes, which is simple and fast enough, but with every row made again a cursor step in a full bag
  took a phone 90 ms, and in the Modern Pokédex seconds (`snapPixels` moved and measured each row in turn; it now reads
  all places first). Such a list hands over its rows unmade and only those that changed are made; the parts beside it
  that look the same (the pocket's tabs, a title bar) stay too, the rest is still drawn anew. All rows stay on the page,
  not only those in view: screen readers and touch scrolling have the whole list. Options, whose rows are few but dear,
  moves its cursor in place.
- **A cursor step changes only what moved** (`ui/steps.ts`, `ui/cursor-layer.ts`: the start menu, the bag, the shop, saving,
  the Underground's menu, and the DS windows with an item's or a Pokémon's actions and YES/NO). A screen names
  the places in its view that a step changes and what each does on the page; any other change draws the screen anew. The
  browser styles, lays out, paints and layers again for almost any change to an element, which cost more than our script,
  so a step draws on canvases that are there already: the cursor on the list's own, the description on one with its words
  inside for screen readers, the item's icon. Only the focus and the row's marks (`aria-current`, the Tab stop) touch
  elements. A step costs 0.4–0.7 ms where it cost 3–7 (`tools/menu-steps.ts`; desktop, CI-like Linux), and half of that is
  `focus()`, which no drawing can avoid: moving the focus later, or only naming the row to screen readers
  (`aria-activedescendant`), would change what they hear. The style sheet draws the cursor until the first step, and again
  after a new drawing; `cursor-steps.spec.ts` holds the two to the same pixels. The party's slots, the PC's boxes and
  the Modern menus still draw their screens anew.
- **Naming keyboard:** the DS layout at its 16 × 19 cells, with physical typing through a hidden text
  field on fine-pointer devices. A touch hides the cursor and the next button only brings it back, as on the DS; unlike
  there it is shown from the start. The page row, cursors and key mark are the ROM's sprites. The mark takes no input
  away (the DS waits 18 ticks for it), so the next input ends it. The row shakes as a new page is in; a full name
  refuses more letters silently, as on the DS.
- **Japanese and Korean names** follow their games (services `nameEntry`): Japanese has a fourth page, two keys that put a mark on the
  last kana or take it off, and R for its next form; Korean puts the letters together into syllables of its font, and Backspace takes
  them apart again. A player's, a rival's and a Pokémon's name have 5 characters there, a box 8 and the Route 224 tablet 10 as in the US game (read from the ROMs' calls).
  Letters, digits and spaces typed on a real keyboard are full-width ones in Japanese, as its keys are.
- **An input method's text stands in the entry while it composes**, and the board is not drawn anew until it is done, as a new text field
  would end the composition. Kana turned into kanji, which no name can hold, is typed as the kana it was.
- **The Pokédex, Pokétch, Town Map and others are headless models** with ROM art. The Pokétch runs next
  to the field and keeps the decomp's saved data (the memo is lost on app change, as on the DS); its
  timers count game ticks so replays are exact.
- **Field signs are the ROM's boards** (`OverlayFrames.signs`), a town's or route's picture named by the sign object's own
  data; the trainer tips' is the blue one, their long text scrolling on it.
- **Saving takes about a second** (`SAVING_TICKS`), though the write is done at once: the DS's message, the ROM's waiting dial
  on the frame's right and the player writing in the notebook need the time to be seen, and "saved" comes after them. The start
  menu, scripts that save, the Frontier, the clear and Mystery Gift's waits show the dial.
- **Mystery Gift is drawn with its own art** (`mystery.narc`), its windows and texts at their DS rects on the one screen, and its checks run
  on to the edges of the view. A card stands alone until A opens its list, as on the DS; ours are left and right beside up and down,
  the arrows and count under a card, and a tap on the card for A.
- **The waiting arrow is the ROM's, on the frame's right**, in the FRAME option's (or the sign's) colours, and shows only
  while a text has more to say, as on the DS: a script's wait for a button, or a menu message's, after the last line shows
  none (`AppMessage.arrow`; the Modern menus' chevron follows it). The box still takes the press and the focus. A menu's
  cursor is the message font's own arrow.
- **Town Map:** what the DS's bottom screen says of the place under the cursor (its signpost and descriptions) is a
  panel of the same board as the map: beside it on wide views, below it on an upright phone, never the DS's second,
  zoomed map. The map takes the largest scale that leaves the panel at least 60 % of it; where that makes the panel's
  text small (a phone held sideways) the panel is narrower or wider and its lines wrap anew. The panel stays, empty,
  where the map names nothing, so the map never moves. A map on a wall has none, as on the DS.
- **In Johto the Town Map says it is of Sinnoh** instead of opening on a wrong place (`townMapPlace`, which knows whether
  the player's place is on the map; a mod's own places too). Fly's map still opens, since Fly leads home from there: it starts where the
  player last was in Sinnoh and shows no player. Johto's wall maps answer in the message box with where they hang. HeartGold's own
  map needs its pictures and tables imported (`docs/research/johto-expansion.md`, *Later*).
- **Keyboard and accessibility:** menus trap Tab, follow the game cursor with focus and restore focus on
  close; Escape is B outside text fields. A question, action menu, waiting message or count (the mart's) makes
  the rest of the screen inert, so focus and Space/Enter go to it, not to the row picked before it. Canvas-drawn
  messages are read once per finished page into a polite live region.
- **OpenSinnoh's questions say what is lost apart from the rest** (`Question`, app `question.ts`): a title, what it means, the
  loss as a line of its own, and answers that name what they do. They were one paragraph over No and Yes, and what a
  player loses was a half sentence near its end. A mod with only on and off to it is a switch; one with more (installed,
  or with an order to move in) shows its state beside MANAGE, as a button that said ON did not turn it off.
- **Input:** physical key codes (arrows/WASD, Z/J/Space = A, X/K = B, …); gamepads follow their print (below).
  Options › Controls rebinds keys and pad buttons; replays use logical buttons only.
- **One press is one step, whatever sends it.** Pads are read every display frame, so a press between two ticks counts; the
  system's key repeat never does (menus have the DS's own, `core/src/repeat.ts`: 8 ticks, then every 4, the bag's 3). Space
  and Enter are A on what the app keeps focused under the game's cursor, as the key goes down (Enter, the key a new player
  tries first, is A wherever Start has no use: messages, battles, YES/NO, until it is let go, so held on it opens no menu), and the browser's own
  activation where the player moved the focus. While a direction is held in a menu or a script's list the game runs at
  normal speed: the repeat counts ticks, and at 8x a tap was several rows. So it does while Y is held on the field and the item
  wheel has items. The field's extra tiles are what fast-forward means.
- **Escape is the browser's only on the bare field** (it leaves full screen there); wherever B answers it is B,
  on every screen behind the title too.
- **A controller reaches everything but, sometimes, the file dialog.** The DOM screens with no game behind them (the
  ROM page, the crash screen) run on `pad-nav.ts`: focus by position, clicks, and they own the pad while they show. A
  browser opens a file dialog only with user activation, which HTML gives to keys, clicks and taps; Chromium also
  activates a page when `getGamepads()` sees a press (w3c/gamepad #230, unmerged) and Gecko and WebKit have not shipped
  it. So the press tries `showPicker()`, which reports a refusal where `click()` fails silently, and a refusal says
  what to do instead (a key, a click, a drop). The dialog itself is the system's and no pad drives it.
- **The confirm button follows the controller.** The printed A confirms: bottom face on Xbox and on unknown pads
  (mostly XInput-style), Cross on PlayStation, right face on Nintendo pads, each pad by its own `Gamepad.id`, so two
  kinds at once both work. A misdetected pad is rescued by Options › Controls' CONTROLLER row, which forces the table
  and the names. Rebinding wins: `pad` stays all null until the first binding copies the table in use, and that table
  then applies to every standard pad. Before this every save wrote the positional table, so a stored table equal to
  it with no `layout` next to it means untouched; next to a `layout`, it was bound on purpose. Replays never see any
  of this, they hold logical buttons. The Controls page names buttons as the connected pad prints them. A pad with no standard mapping runs on a guess until something is bound on it: unbound, a
  pad-only player could never reach the page that binds it. The Pokétch is a bindable action (left trigger), since the
  DS shows it always and a pad cannot press the HUD's watch. Inputs the DS gives only to the stylus become taps in the
  app, not the models (the signature pen, the Underground's radar on R), so headless games and replays are unchanged.
- **Touch controls** are one layout (`computeLayout`) for the title, menus, intro and field: d-pad and
  face buttons mirrored, Select and Start centred, sizes S/M/L, an opacity floor, safe-area insets. They
  fade (not hide) during cut-scenes. The d-pad follows the finger, as a thumb rolls on the DS's: one direction at a time
  (the game has no diagonals), kept near the centre and about the diagonals so it does not flicker.
- **The shell over the game is ours, so it is drawn as ours:** the touch controls, the corner buttons and the toasts
  take the design system's Control and Slim frames, its icons and its theme (light too), see-through over the field and
  solid on the portrait strip. Not the teal Distortion ring (at 48 px it leaves little face and frames ten things at
  once), and not the DS's round buttons and capsules (a second shape language beside our windows).
- **A new keyboard player is told three keys, one at a time and only while stuck:** A on the intro's first message
  (Start, which the title takes, does nothing there), the arrow keys when they stand still in the field, then the menu's
  key. Each is a sentence as a toast, off the DS's art, gone once used, and only in a game's first ten minutes. Touch
  shows its controls and a pad its buttons, so neither gets one. Not the DS's CONTROL INFO, which names DS buttons.
  The naming screen says in the same way that the keyboard types, once, while no letter is in it.
- **The ROM's words stay, and the right button is said after them.** Its messages name the DS's buttons (the Running
  Shoes' B, the notice's X for the menu, a sign's B and Y, the bicycle's B): on a keyboard the key marked B does nothing,
  and with auto-run B walks. Once such a message has closed, a toast says what is true on the device in use, once each a
  visit (`key-hint.ts` `messageHint`, by the message's text id), with the player's own keys; nothing where the DS's name is right.
- **Any key goes on at PRESS START** (`title/any-key.ts`), as a new player tries; not Tab, the F keys, media keys or a
  shortcut, which are the browser's.
- **The update toast can be put away** until the page opens again (Options › Data keeps the action). It stands beside the
  main menu's windows, or waits while they are open where there is no room, as it does under OPTIONS and the intro. Over a
  phone's title it is at the top, off PRESS START and the touch controls.
- **A save file is checked before the question** whether it may take the game's place, so nobody weighs a loss for a file
  that cannot be used; why it cannot is said in the app's words, never the parser's (`save-errors.ts`).
- **Tablets get larger controls,** up to 1.4 times, where that costs the game nothing: upright Select and Start stand
  between the d-pad and the diamond instead of under them, so the strip grows by 21 px only; on its side the controls
  grow until the menus between them would be drawn at a smaller scale (1.2 on an 1180 px iPad, hardly at all on an iPad
  mini). Floating the controls over an upright field gave more field but covered message boxes and the battle's card.
- **Fast-forward's speed is on its button.** Without touch controls there is no such button (keys and pads have their
  own), so the same face stands in the corner row as a mark while it runs, not as one more control.
- **Page zoom:** gameplay and game-drawn screens disable page zoom (the game has its own); OpenSinnoh's
  screens keep pinch zoom. iOS's loupe and double-tap zoom are cancelled on the game surfaces. The click
  that cancel synthesizes is skipped on a disabled control: a click on its nested label would otherwise
  reach the button's listener.
- **Title:** the finished scene from the ROM with our wordmark over it, no intro. CONTINUE, NEW GAME,
  OPTIONS. NEW GAME is Rowan's intro from the ROM, after a one-time setup.
- **Rowan asks how the game should look,** once per device, after he has said who he is: the text speed on a line typed at
  it, the look on a corner of Twinleaf Town drawn live, the menus on the real party page. The ROM page asks only about error
  reports. The town is a world of its own beside the session's (`look-preview.ts`), so his song and the new game are not
  touched; every look is drawn once behind him first, so a switch costs no frame, and its memory goes when the town does.
  He never waits for it long: after six seconds, or if it cannot be made, he asks the same without pictures, and the log
  has it. The party page opens over the town, as it does over the field; the choice stands beside his box where there is
  room, else where nothing shown lies under it, and takes no press in its first third of a second, meant for his words.
  Who skips the intro or continues a save keeps the usual answers and is asked at the next full intro. A base without
  the town asks in the title's setup.
- **One Options screen** from the title and in game: Game, Device, Controls, Data, Privacy. What does not
  work where it is open stays listed, muted, with a reason. Destructive actions confirm, defaulting to No.
  It takes the room: two columns of grouped rows in a wide window, so the longest page shows whole from about
  800 px tall. Up and down walk the columns in reading order, because left and right must keep changing values
  as on the DS; they move across only on a row with no value to change.
  On a phone every row is one line with all its values, and the help is only in the box under the list: Device went from
  seven screens of rows to two and a half, and a change is still one tap. Pages per group would add a level and a tap to
  every change, and a row that opens under the finger moves the rows below it. The touch controls' own rows come first in
  Device there, and one row stands for the key and gamepad bindings until a key or a pad is used or the player opens it.
  The screen comes back to the page and the row it was left on for as long as the page is loaded. At the title the rows
  kept in the save show that save's values, and none without a save. A row that has no effect on this device is not
  listed (Render scale, Haptics); one that would work with a HeartGold ROM is, muted, with where to add it. Restoring
  the default controls asks first, when something differs from them.
- **First run** on the ROM page: one window with a place for each game. Platinum's has the window's one primary; Johto's
  (HeartGold) stands under it, optional and quieter, and stays there through the import, so a visitor sees it before,
  while and after adding Platinum. The setup runs meanwhile in two stages: error reports (a question with no default,
  the keyboard on the question and not on an answer), then the choices that have a usual answer on one panel. Start
  playing is there once what was added is imported, never an auto-start; what was on screen then counts as answered, and
  the title asks only the rest.
- **Either ROM first, in either place:** the page reads the game code and sends a file to its game's place, saying so;
  the whole file's SHA-1 still decides what imports. Imports run one at a time (memory on phones), Platinum's
  first when both wait.
- **Adding HeartGold turns Johto on.** The page offers HeartGold for Johto, so leaving it off in Options would be a
  second, hidden step; the sailor still waits for the Hall of Fame. A player who added HeartGold for the followers
  before this is not switched on unasked: `lantern-nds:johto` keeps how a device with a HeartGold import has Johto (from
  its first start, then each change), so an update that needs the ROM again brings it back as it was, with an offer to
  turn it on. Options › Data stays the switch.
- **Mail is a message on the held item** (`Pokemon.mail`): it goes where the Pokémon goes (the Day Care, an NPC trade), and only
  the party's MAIL menu and the PC's MAILBOX take it off. The PC's boxes refuse its holder, no other item goes over it,
  and in battle only Knock Off reaches it. Taken into the Bag it is blank paper again. Stationery held in an older save
  has no message and is taken as a plain item. Without `NewGame.mail` (HeartGold, a build whose art was not found) all mail is one.
- **Moving an item in the Bag** is SELECT, as on the DS: the item is carried until A puts it above the row the cursor is
  on. Touch has the same model: the Modern bag's footer has a Move button, then a tap on a row. The sorted pockets (TMs, Berries) have
  neither. The items that only wireless uses (Pal Pad, Vs. Recorder) are refused in the Bag instead of opening nothing.
- **The battle party's SUMMARY and CHECK MOVES** open the ordinary summary, read-only, where the DS has a lower-screen
  version of its own: one summary to keep, and it says more. The DS's order of checks decides what SHIFT refuses.
- **What a screen reader hears is the game's own words,** and no more than the picture tells: HP and conditions once a turn, as
  the first prompt opens, a foe's HP to the nearest 5 % its bar shows. They stay beside the canvas to read again.
  The objective is said when it changes, not at every opening of the menu.
- **Menus are lists of buttons, not `role="menu"`:** that role promises arrow keys the reader handles itself, and takes
  away the reader's own ways through buttons.
- **A move is forgotten on one screen, in battle and out of it, and only by FORGET.** A fifth move opens the summary's move
  page (the battle hosts it as it hosts the bag), where every move, the new one too, shows its type, category, power,
  accuracy, PP and words. A pick opens FORGET and CANCEL beside them, as the DS's battle does (battle_party.c), and the
  cursor starts on CANCEL: A pressed too often only goes back and forth. The DS's own summary (TMs, Rare Candies,
  evolution) takes the pick at once, and its battle hides the cursor at first; the tutors and the move reminder ask
  "Is it OK…?" after the pick, so there the pick stands. The question stays on the page.
- **YES/NO boxes take a tap** as scripted menus do (`hitYesNo`, contracts); a tap beside the box does nothing.
- **Tab is fast-forward until the player goes to a button:** Shift+Tab goes there from the field, and from then on Tab moves the
  focus, until a direction key or a click gives the keys back. Over an open menu Ctrl and +/- zoom the page, not the field.
- **A hidden page releases everything held:** its key-up and finger-up go to whatever is in front.
- **A short phone's start menu shrinks before it scrolls,** and the objective goes when even the smaller step leaves it no
  room: the rows are what the menu is for.
- **A picture that did not load leaves the cache,** so the next screen that shows it asks again; the player is told once a
  visit.

## OpenSinnoh UI and brand

- **The shell's language** (`packages/app/src/strings/`): one table per language, typed against the English. The imported game's
  language decides it; before an import, the browser's, else English. Only English is in the app's code: another language is a
  chunk of its own, loaded before the first screen that speaks it, so a player loads one and the size budget counts one.
  No setting: the shell speaks the game's language. Key names follow the keyboard layout where the browser reports it
  (`navigator.keyboard.getLayoutMap()`). The key that toggles fast-forward has
  another character on most European keyboards: without the layout it is named by its place, "the key left of 1".
- **A language can be added before it is translated:** its tables are `Partly`, and `orEnglish` says the rest in English. That is
  the only fallback, it is typed, and `pnpm words` prints what is left. Refusing the game until every word is there would keep it
  from players for the sake of our own screens ([translating.md](translating.md)).
- **Design system** in `packages/ui`: `tokens.json` is the only source (CSS custom properties for dark and
  light, frames and skins generated from it), original 16-px icons, DOM components. Spec:
  `docs/design-system.md`; gallery at `?ui-gallery` in dev builds.
- **The Distortion look:** a dark face, near-black rim and teal ring; gold for the cursor, chosen value
  and focus; a warm-paper light theme. Frames Distortion, Slim and Drop. Dark follows the system with an
  override.
- **Fonts** (OFL, self-hosted): Pixelify Sans for titles, Silkscreen for numbers and labels, Figtree for
  reading text. Gameplay text always uses the ROM font.
  Pixelify's 5, 2, 8, B and Z read as one another, so the pixel text's digits, B and Z are Silkscreen's, by a
  `unicode-range` face, not by marking up every number.
- **Game words come from the ROM, also where the DS draws a picture.** The Modern party's status is the ROM's picture
  (`summary/status`): each build has its own, and the text banks have no chip-sized word on every build (the US and
  European menu entries say POISONED, the German ones GIF) and no word for fainted at all. Its screen-reader name is the
  menu entry; fainted has none, and HP 0 says it. The level mark everywhere our screens print one is the party's text
  entry, so the US summary and Battle Castle lists read "Lv." where the DS picture has no dot.
- **The import bar is per stage and full only when the stage is over:** the pictures count to the last ones, saving counts the
  files written, and a stage with nothing to count moves without a number.
- **Colour by meaning only; no Nintendo IP** (no Poké Ball, sprites or names) in our art; no key-cap hints;
  one focus mark (no ring over the cursor's mark). Setting labels in sentence case.
- **Brand:** the mark is "OS" in a Distortion window with a gold title tab; the wordmark is pixel
  "OpenSinnoh" with a gold O and S. Mark or wordmark, never the two side by side. Both are rect lists in
  `packages/ui/src/brand.ts`; motion is stepped CSS with a static frame under reduced motion; assets come
  from `pnpm brand:assets`. Only on OpenSinnoh's screens and the website, never in game-drawn screens.
- **The credits end with one OpenSinnoh card** after the game's credits (non-affiliation line and
  contributors).
- **Photo mode** (`photo/photo-screen.ts`, `render/src/photo.ts`) opens from a corner button and from Options ›
  Device, never from the ROM-drawn start menu, once the player stands still with no script, message or battle. The
  wall clock does not tick while it is open and the renderer draws the last tick from another camera, so there is no
  state to put back and a replay cannot tell. The world was built to be seen from the south and above: the camera
  turns 45° either way and goes down to 25° (the DS looks down about 59°), 30° and 40° in rooms and caves, where the
  nearest wall shows its outside sooner. The picture shows no more without land than the game's own view of the place
  does: points of it are followed to the built chunks' own faces and texels, and where too many meet nothing the
  camera moves aside, rises or comes closer. Heights alone were not enough, since a raised chunk beside a lower one
  often has no wall between, and a tree counted as a wall hid the void between its leaves. A room stands in the dark
  in the game too; outside, where the game shows a few such cracks inside its land, a thin dark line can stay. The
  only choice is the look; the hour's light and filters were left out. The Distortion World turns its own camera with
  the player, so photo mode says that it does not work there. The PNG is the canvas' own, with nothing written into
  it, and goes to a download or the phone's share sheet.
- **The landing page** (`site/`) is its own workspace package built from the design system at build time
  (inline SVG art, CSS tokens, about 3 kB of script). It shows the game before it explains the engine: the story, the look,
  the features, the mods, then how it works. Johto and mods are named as optional extras. The DS and Cinematic comparison is
  two stills under one range input, both with the angled camera, so only the look differs.

## Quality-of-life options

- **The pattern:** each QoL item is a device option whose contract default is the DS behaviour, which
  replays and tests run; the app stores the player's default. Additions inside game screens use the ROM's
  art and font, their words in the pack.
- **On by default:** auto-run with the Running Shoes on touch screens (B held walks); repeat Repel
  (HGSS's prompt); a registered-item wheel of four on a held Y; Pokédex name search; intro skip once a
  device has seen Rowan's intro; a suspend point when the page hides; follower talk with the HGSS add-on
  (its global interaction rules; mood is not saved); auto lowercase after the first capital on the naming
  keyboard (not Platinum's); trade evolutions without a trade (labelled, off is faithful; the held
  item decides before a level, so a Slowpoke with the King's Rock becomes Slowking at any level; the summary's TRAINER MEMO says it of a Pokémon it
  concerns, on a hatched one's full page in place of the egg's receipt).
- **The start menu's EXIT goes back to the title** (not the DS's, where it only closes the menu, as B still does): it
  asks first in the save window (our words; NO stays), then the DS's save question; YES saves, and either answer
  reloads the page to the title without `?continue`. The suspend point is cleared and not written on the way out, so
  NO really leaves the unsaved play behind.
- **The objective:** the start menu shows the next story beat in a field window beside it (above it on phones), on
  by default. It is derived, never tracked: an ordered table (`NewGame.objectives`, our words, laid
  over the import) whose first step with no check holding is shown; each step also lists a later beat that proves it
  (the next badge, the Champion's clear), so a skipped or reset marker never brings an old step back. With every
  step done it says "Explore Sinnoh." The ROM test checks it at every story checkpoint's end. A step names only what the
  game has told the player by then (no Elite Four or Champion by name), and the shown step can always be done now: what bars
  the way (a closed Gym, a road that needs an item) is a step of its own before it.
  Each region has its own table, and the zone the player stands in says whose is shown: in Johto the expansion's
  (`GameTables.objectives`, data of the `johto` pack, from Elm's lab to Lance in the Dragon's Den), in Sinnoh Sinnoh's again. A region without a
  table shows none. Its words stand beside Platinum's, in English and German, as a pack has one language; where the add-on's
  ROM speaks another language than Platinum they keep Johto's English names; in the same language they have that ROM's (below). What is optional there (Lugia, the Dance Theater's Grunt, Ilex Forest's Farfetch'd) is no step.
  A step that leads to a town or city names it (`to`, a Town Map fly location's zone); the Town Map marks that block
  in its own hovered palette, blinking at half the hover's speed and drawn even while locked. The Pokétch's Marking
  Map has no sprite that reads as a destination (its markers are the player's, the roamer dot means a roamer), so it
  shows none.
- **Off by default:** EV/IV view on the summary; RENAME on the summary; the HGSS player characters with
  the add-on; the Spiritomb substitute (Underground vendor talks count in place of link players).
- **HMs without teaching them** (off by default, `fieldHms`): the HM in the bag and the badge it asks for where the
  player is are enough, never less, so the story opens in its order; partner, Safari and facility rules are untouched. A
  Pokémon that knows the move goes first, then one that could learn it, then the first that is no Egg: one rule
  (contracts `fieldMoveStandIns`) for A in the field, the scripts' "which slot knows it" and the party menu, so
  "X used Surf!" names the one that stands in. The party menu adds only Fly and Defog, which nothing in the field asks for, to
  those that stand in and only where they work; the others would only make the window long.
- **Replacing HM moves** (off by default, `forgetHms`): a new move may take an HM move's place, after a level-up as from
  the bag, only while that HM is in the bag to teach again. So nobody is left across the water without Surf: a traded
  Pokémon's Surf stays until the player has HM03. The Move Deleter is as it was.
- **Experience for catching** (off by default, `catchExp`): a caught wild Pokémon pays what it would have paid beaten, by
  the same code, after "Gotcha!" and before its Pokédex page. Not in the Safari Game, the facilities or the catching lesson.
- **Experience for all** (off by default, `expAll`): as in the later games, each that fought gains all of a foe's experience and
  every other Pokémon that stands half of it, effort values too. Exp. Share then adds nothing. One line tells of those that only
  watched, as six a foe would slow every battle; their new levels and moves are shown as ever.
- **Level cap** (off by default, `levelCap`): experience stops at the level of the next Gym Leader's strongest Pokémon, with all
  badges at the Champion's, and there is none after the first Hall of Fame (so none in Johto). It goes by how many badges, not
  which, as some Gyms can wait, and reads the trainers, so a mod's own levels count. Rare Candies and the Day Care keep to it; effort
  values still count at the cap, and a Pokémon already above it keeps its level.
- **Game speed:** fast-forward at 2x to 8x, presentation only (the same 30 Hz ticks, more per wall
  second); the device clock is not sped up. Fast ticks run only while a frame's work stays under 10 ms;
  the rest is dropped, never owed.
- **Not offered:** PC from anywhere, quick-save slots, instant text, cutscene skip.

### Cheats

- **They belong to the save** (0.143.0, `GameState.cheats`, optional: no schema bump, and a save that never had them has no
  field). The page is one of Options (Options › Game › Cheats), its own page because its rows change the game and not the
  device. The main switch off keeps the choices.
- **Every change is a `cheat:` tap of the OPTIONS app** (contracts `CheatTap`, menus `cheats.ts`), so recordings and replays have
  them in their place. What a cheat does is read where it acts, from `cheatsNow(state)`: the world (walls, encounters), the game
  (a wild battle's setup), the battle (`BattleDeps.cheats`).
- **The first time a backup is offered, and a copy of the last save is kept either way**, as an earlier save under Options ›
  Data. No cheat can be taken back, and a player who breaks their story has only that.
- **Paused in the Battle Frontier's facilities** (`cheatsPaused`, by the zone, so also a challenge gone on with later): their
  rules are the game there. The page says so and changes nothing.
- **Walk through walls** lifts what blocks a tile (walls, people, counters) for the player's own steps only. Water, ledges,
  ramps, ice and scenes are as ever. The map ends where its land does, and where Platinum's filler between zones
  (`MAP_HEADER_EVERYWHERE`) begins. Off in the Underground and the Distortion World, whose walls are the puzzle. Who stands in
  something solid is drawn over it, with who follows them (`ActorView.onTop`); a save there loads there.
- **Last Pokémon Center is the way out**, from a cave, a house or a town too, where Teleport is refused; not beside a partner,
  in the Safari Game, Pal Park, the Underground or the Distortion World, which end their own ways.
- **Catch every time** makes a throw succeed that the DS allows, and allows no other (trainers, the lesson, the Frontier).
  **Shiny** is the Poké Radar's shiny PID, so a Pokémon is as legal as one from a patch; roamers keep the values in the save.
  **Experience** is multiplied per receiver, after the Exp. Share, and levels, moves and evolutions follow by themselves.
- **"Get an item" gives no key items, HMs or mail**, nor the balls of one place: the story counts on some and the others mean
  nothing in a bag. What does not fit whole is not given.
- **The wand in the field** shows for walls and no wild Pokémon only: the two that look like a broken game when forgotten. The
  others are named in the line a game opens with.
- **Error reports say yes or no** (a save that ever had cheats on), never which: a crash inside a wall reads differently.

## Post-game and side systems

- **Super Contests, offline** (docs/research/contests.md): the Hall's scripts run as on the DS; the running contest is
  `GameState.contest`, plain JSON that lives from `new_contest` to `end_contest` (saves happen between scripts, so no
  save holds one); only the winner photos are new save data (schema v20). The contest app runs the rounds through one
  seam (`CreateContestRound`) and owns the final scoring and results, so each round lane works behind it alone.
- **Contest randomness:** its own LCRNG in the session, seeded by one draw of the main stream at entry (the DS reseeds
  from the clock); the rounds draw from it in a fixed order, so a contest replays exactly.
- **Placeholder rounds** stand in until the round lanes land: no gameplay, scored from condition only, labelled on
  screen, logged once (`contest:placeholder:<round>`) and counted in the coverage report (`CONTEST_ROUNDS_STATUS`).
- **The contest's results** follow overlay017 tick by tick (docs/research/contests.md §8) as one scene. The DS shows the
  audience on its touch screen; an upright phone has the room to put it under the stage, a desktop window and a phone on
  its side do not show it. With reduced motion nothing slides, grows, turns or falls (the waits stay, so replays do not
  differ); with reduced flashing the cameras are soft and the end fades to black instead of white.
- **The visual round** follows overlay022/017 frame by frame (docs/research/contests.md §5): accessories are picked
  by their pixels, go "on the Pokémon" by its pixels (each front picture carries its opaque runs,
  `PokemonFace.opaque`), and the photo keeps those and what touches them. The case's scatter uses a local LCRNG seeded
  from the contest RNG's state without drawing (the DS uses MTRNG); the judging draws from the contest RNG as the DS
  does. The DS has no keys here: the PC's hand stands in for the stylus (Y jumps to the next item or the Pokémon's
  head), so replays dress up by keys. Its one screen folds the top screen's clock, theme and count into a line
  on black over the background's hearts and crown, which stood behind the letters.
- **The acting round** (contest/acting-rules.ts, acting.ts) keeps the decomp's own state (the turn's per-act fields
  and their snapshots) rather than a cleaner model: the pity points compare snapshots taken at different steps, and the
  forced next-turn places wrap in a 2-bit field, so only the same state gives the same results. Its tables (base appeal,
  effect classes, voltage, the acting messages, the AI's 165 rules) come from the ROM's code; the effect handlers and
  the AI's 28 conditions are code keyed by their ids.
- **Acting round progress in the session** (`ContestSession.acting`: turn, choosing): replays wait on it with `until
  state`, as the turns' lengths depend on the rivals' moves.
- **Contest move animations** run on the battle animation VM in its contest mode (`AnimDeps.contest`) through
  `AppHost.contestAnimation`, loaded with the battle engine's chunk; the contest app does not tick until it is in, so
  a run with animations never differs from one that loaded late. The sprite callbacks with a contest branch
  (StringShot, Trick, Taunt, Fissure) follow the decomp in both modes, and every move script plays in a contest. The
  acting screen draws the performer's sprite copies and BG2 too; a picture of the hidden target (BG2 in Sketch, Spite
  and Extrasensory, Role Play's copy) shows that Pokémon as the DS loads it.
- **The dancers wear their outfits** (decomp ov17_0224A134: each dancer is its dress-up record, drawn without the
  backdrop and scaled, turned and shaded about the Pokémon's centre): the visual round's outfits in a full contest, none
  in the Dance Competition alone (sub_02095338 clears them). The acting round draws the battle back picture, as the DS
  does, with no accessories.
- **The dance is one picture** (ui/contest-dance.ts, contest-dance-layout.ts) where the DS has two screens: the stage fills
  the view with the dancers as large as fits, the beat line runs under them, and the four step buttons, cut out of the
  touch screen's picture, stand on the stage beside them (wide views), on their cloth under the line (upright phones) or in
  a row there, left, front, up, right (phones on their side). They stay for the whole round, dimmed as on the DS while no
  step is taken. Only the drawing differs: the round's own coordinates, timing and touch ids are the DS's.
- **The acting screen** is the DS main screen as one canvas; the touch screen's move and judge menus are a card over
  the stage while the player chooses (its own place under the stage on phones in portrait), and the judge buttons
  carry the judges' voltage meters, which the card covers.
- **The TV** (docs/research/tv.md) is the DS's field message box, as on the DS: no TV screen app exists in Platinum.
  Its saved block is `GameState.tv` (schema v23) without the Wi-Fi episodes; segment data is typed per segment (a
  tagged union) instead of the DS's 40-byte unions, so saves validate it. The recorders are shared state edits in
  contracts (like the journal's), called at the decomp's hooks in the world, VM, menus and game; the broadcast is a
  services module the VM's `call_tv_broadcast` drives. Its MTRNG and LCRNG draws are the main stream's, in the DS's
  order, so a watch replays exactly. The DS's quirk of excluding played segments only up to the first ineligible one
  is kept.
- **The ranking machines** (Jubilife TV 3F) show the player's own row only: the other entries come from mixing records over
  wireless, so SELECT's deletion is left out too. Defeated and caught Pokémon count from the version that added them; an
  older save starts those two at 0.
- **The TV gallery's dress-up** shares the visual round's case and stage (menus `contest/dress-up.ts`) behind a gallery
  flag, as overlay022 does, rather than a copy; the app writes `dressUpPhotos[0]` itself at its exit as
  `ov22_02256098` does, and the script sets the title. Offline only slot 0 is ever filled (the rest is record mixing).
- **Offline equivalences:** without a link, the decomp's comm syncs pass at once and `message_synchronized` is a plain
  message (ScrCmd_MessageSynchronized without CommSys); HBlank start/stop and the network icon do nothing here.

- **Story and post-game** follow the ROM's scripts; branches (starter, gender, losses, legendary
  outcomes) are covered by branch replays.
- **Legendary events:** Platinum's own Mystery Gift flow (unlocked in game, gifts from the Poké Mart
  deliveryman) receives built-in gifts by gift code instead of wireless: Member Card, Oak's Letter, Azure
  Flute, Secret Key and a fateful Regigigas. Gifts set the ROM's own flags, vars and items; no
  distribution data is copied. Codes are checked locally against salted SHA-256 hashes, case- and
  space-insensitive, once per save; the plain codes are not in the repo. Tests and replays use test-only
  codes and a dev/test flag (`grantDevEvent`) that makes the same edits.
- **Battle Tower** runs on the frontier VM; the challenge's saved part is `GameState.frontier`. No
  wireless: link entries answer cancel and go back to their menus.
- **Battle Factory and Battle Hall** run on the same frontier VM; each challenge is a services object the frontier
  owns from its Init to its Free command, and their saved parts are `FrontierState.factory` and `.hall`. Their draws
  are the game's RNG (the decomp's LCRNG_Next), not a facility LCG. Their tables (pools, ranges, BP, the Hall's 477
  opponents and their types, ranks, milestones) are read from overlay 104 and arm9, checked against pl_btdpm,
  pl_bsdpm and pl_btdtr. A multi challenge can be asked for alone: the attendants (these two's, the Castle's and
  the Arcade's) take the party, and joining or leading a group answers cancel, so EXIT ends it. The link-only commands
  after that are left unimplemented; no single-player path reaches them. The rental app and the type board are DS
  scenes from the ROM's art; the facilities' particle effects are logged stand-ins.
- **Battle Castle and Battle Arcade** follow the same pattern (`FrontierState.castle`, `.arcade`; tables from
  overlays 104, 107 and 108). The Castle's CP spends and rank-ups happen inside its app, as on the DS; a resumed
  challenge rebuilds the opponents from their trainer's IVs (the DS reads an uninitialised list there). The Arcade's
  board is one screen with its STOP button at half size in the free corner (the DS has it alone on the touch screen);
  A stops the board too. Its effects reach the battle as `FrontierBattle.weather` and `.sleep` (the DS's sleep turns)
  besides the parties. Frontier scripts' A/B waits show in `FrontierView.waitsForAB`, so replays' `advance text` presses
  through them, and loaded characters stay loaded across scene changes (the decomp keeps them in one table).
- **Frontier scene effects run on the battle's SPL port** (`@opensinnoh/battle/particles`, a subpath without the battle
  engine, so the frontier VM can wait on emitters headless): the scene owns up to 8 particle systems from
  `frontier_particle.narc`, drawn then updated each frame, on one SPL random stream seeded 0 (the DS's global is never
  seeded). The Brain cut-in is its own state machine in the scene (the decomp's task, banner and palette tasks), drawn
  from field_encounteffect's art; it starts the Brain music, which the battle then keeps instead of restarting. The
  Factory door light is a BG3 patch per palette step and the Hall lights a second BG3 frame, both imported. The Hall
  room's palette task changes a standard BG palette no 8bpp layer reads, so it is not modelled. The Castle room's BG2,
  particles and characters share priority 2: BG2 and the particles go under the characters there.
- **The facilities' pre-battle wipes** (FrontierScrCmd_3F) are stepped headless in the frontier VM and drawn from the
  view: the Hall's and the Arcade's as the black rects their block steppers fill on BG1, the Factory's and the Castle's
  as one affine reference point per line pair for BG2 and BG3. A reference point written in H-blank is that line's
  origin on the hardware, so each pair shows the layer's row at the point's y (the decomp reads BG2's and BG3's X offset
  for both axes, kept). The brightness ramps are drawn as the scene's fade. Type 5 (an endless BG3 wave) is in no
  script and throws.
- **A Frontier battle has no field cut-in** (the facilities start the battle application themselves; only encounter.c plays
  one): the facility's wipe or the Brain's cut-in, black until the battle's art is in, then the battle. The scene is black
  under it (`FrontierRunner.startBattle`), so the room comes back from black after a Brain's white too.
- **The record viewer** reads the saved Frontier state as the DS's app reads its save (the Hall's latest streak only for
  the species that set it; always PREV there). Its text comes from the ROM's records bank by name, so packs without it
  (the fixture) have no record viewer. The Hall's record list is a scripted list menu built from the A–Z name groups
  the Pokédex sorts by (zukan_data's lists, which the ROM test compares).
- **Underground (solo):** the Explorer Kit, mining from ROM tables, spheres, vendors, fossils, traps and the
  secret base. Seeds come from the clock and the trainer id, not ticks, so boards are the same whatever
  replays wait. No link play: other players' traps, bases and flags have no stand-in.
- **Underground traps:** the player's laid traps go off under them too (the DS's alone mode loads them like a
  link's), as do the day's hidden ones; A digs either up. Each trap's screen is an app over the field; the
  slide, the hole and the altered steps are the field's. The microphone traps take held A or a held touch as
  a fixed blow. The escape games' rolls (bubbles, leaves, the smoke's pattern) take the visit's mining
  generator, as the DS's CommSys_Seed does; the smoke's pattern is LCRNG on the DS. The TV's traps record counts the
  day's hidden traps dug up in a visit: their slots give them a setter that is never the player (docs/research/tv.md).
- **Underground windows:** every window and message there has the DS's own frame, fill and text colours, whatever the
  FRAME option; a list's cursor is the arrow in the text's colour, with no band.
- **Underground drawn details:** the '!' and OK over the player are the Underground's own fldeff models (23, 24),
  turned to the camera, not the field's emote; the rock trap's shadow is the floor circle the trap screen grows through
  `AppHost.undergroundTrapShadow`, since the screen is an app over a field that does not step. The slide needs nothing
  drawn of its own: the held frame (LOCK_DIR, PAUSE_ANIMATION) is the DS's pose. The way down and up are 2D sprites in
  a DS frame centred on the view, as Fly's cut-in; the fall and the rise keep the time they spend on the DS's other
  screen without drawing it.
- **Secret base:** Platinum has one base layout (every base chunk is the same room). Solo, the base is drawn
  in chunk (0, 0) with the entrance closed and (1, 0) with it open, as the DS's alone mode does; a loaded
  save in a base knows which by the chunk. Flags come only from other players' bases, so the solo base keeps
  the normal flag: ten goods, sixteen boulders that stay, no PC radar. The base and laid traps are saved
  (schema v21); the DS cannot save underground, replays reload anywhere.
- **Side systems:** berries (growth on whole clock minutes, "on screen" being the DS's 16×12 tiles, not
  our camera), honey trees, the Poké Radar, swarms, the Trophy Garden, the Great Marsh (the Safari battle
  runs in the battle controller), Poffins (stylus arc physics; keys stand in), condition, Amity Square,
  move tutors, NPC trades, the daycare and eggs, Fly and Teleport, Vs. Seeker, fishing, Escape Rope, the
  lottery and daily events. Rules live in core where several packages need them.
- **Not built:** Pal Park (no GBA slot, no substitute), link and Wi-Fi features, battle videos.
- **The DS's own slips are kept where they change play**: Argenta's AI in the Battle Hall follows the type's rank like
  anyone's, because the DS looks her up at a doubled index.
- **An empty name in Rowan's intro** is one of the ROM's own at random (`TEXT_BANK_GENERIC_NAMES`: 18 boys', 18 girls', 2
  for the rival), on the browser's random: no game or seed exists yet.
- **Hall of Fame and credits** follow the decomp's timings in one screen; the clear writes the save and
  reloads.
- **Seals and Ball Capsules** (docs/research/seals.md): Platinum has no Solaceon seal shop or daily seal clerk; the
  sources are the Solaceon east-house mother and Unown boy, the Sunyshore Market merchant's stock per weekday and
  Mystery Gift, all run by the real seal ops. A party Pokémon carries a copy of its capsule (`Pokemon.capsule`), as the
  DS does; boxes and the Day-Care never hold one (the PC refuses, the Day-Care and NPC trades ask to detach).
- **On phones the capsule editor** is a full-screen DS screen like the mart's buy list (`.mart-screen`: centred over an
  opaque backdrop); a board patched in place repaints that backdrop when its picture changes.
- **The capsule editor** is one board: the DS touch screen plus a 48 px strip for the message the DS shows on its other
  screen. Editing is touch-only on the DS; our keys add a hand that jumps between list seals, buttons and placed seals,
  moves a held seal pixel by pixel with acceleration, drops it with A and returns it to the case with B. Its Test plays
  the battle's send-out effect on a copy of the Pokémon, stepped headless in the menu model through
  `@opensinnoh/battle/particles` (its own SPL stream), with the decomp's ball, timing and sounds. Its length comes from
  that simulation, and the single board shows the top screen only while the throw plays.
- **The seals' send-out effect** runs in the battle on the battle's SPL, one system per seal, from the frame the ball
  opens, with the ROM's delays by distance. Only a capsule holds the send-out until its seals end; the default ball burst
  plays without holding, so battles without capsules keep their tick counts. Ball-particle SPAs share `particleSystems`
  with `archive: 'ball'`. The ball-open sound is SDAT 1798.
- **Slot machines** (docs/research/game-corner.md): the model steps the DS's 64 states and its tasks frame by frame, in
  the DS's order, so a reel lands from the frame of its press and the timing rules match. The app has its own LCRNG,
  seeded by one draw of the main stream at `scr_cmd_267` (the DS uses its global LCRNG); the machine's mode is the day's
  shuffle of `dailyRandom`. DS quirks are kept (the payout is the last winning line's rate times the lines won; the
  standby lottery checks one share twice).
- **The slot screen** is one composition: the moonlit field above, the machine below, Clefairy and the ball on the
  cabinet's top edge. Touch is ours: a reel's column stops it and the help bar's three parts bet, spin and quit. Lamp
  and moon fades are alpha blends of separately imported lit or recoloured cells. Where the whole of it would be under
  1.5 px a dot (a phone held sideways) the plain sky is left out and the moon, beside Clefairy, and the counters come
  down (`slots-layout.ts`). It does not turn as the pairs do: the reels are stopped by what Clefairy, the ball and the
  moon show.
- **The Villa's furniture** is a map feature built from its flags on each map load (props, player collision, a talk
  hook after bg events), not hidden props: a purchase warps into the Villa again, so the new piece appears with that
  load, as on the DS. The daily visitor uses the field stream after the daily level.
- **Hidden items that come back** (`restoreHiddenItems`): each day two draws of Iron Island's four Star Pieces and two of Floaroma
  Meadow's six Honeys, on the field stream after the Villa's visitor, as the DS orders them; not on the player's own map.
- **The journal** rules are shared state edits in contracts, called at the decomp's hooks (map changes, battle ends,
  marts, the PC, the Safari Game, field moves, `create_journal_event` for its few real types). Nothing is recorded
  before FLAG_JOURNAL_ACQUIRED. The page rolls only at a load or at `give_journal`, never at midnight; the auto-open on
  a load shows the pages as saved.
- **One schema bump for the town extras:** v22 adds the Seal Case and the journal together.
- **The Vs. Seeker** runs as on the DS: the item starts its script, whose `start_vs_seeker` is a world task stepped one
  native state per frame (objects pause, the scan, the raised avatar and the beep, '!' and '!!' with the spin). The rematch
  roll stays on the field stream. The '!!' is its own fldeff texture (member 13), not the '!'.
- **Footprints:** Dr. Footstep's types come from the ROM's `sFootprintTypes` (overlay 5), not the decomp's species data,
  which differ for Spiritomb (the ROM gives it a print). The Pokédex footprint images were already imported.
- **The Vista Lighthouse binoculars** reuse the Great Marsh lookout's temporary map change and circle fade. Their camera is
  a `FieldView.viewCamera` record built from the decomp's raw values; enhanced visuals stay off while it is up.
- **Game records:** RECORD_STEPS counts when a player step starts, at the decomp's PlayerAvatar_IncrementStepsRecord sites
  (not forced slides, bumps, bike coasting, overworld ledge jumps or the fourth gear's ramp). RECORD_EGGS_HATCHED and
  score event 15 count when the field step starts a hatch (Field_UpdateDaycare), before the scene.
- **The Pokédex's FORMS page** waits for the Route 218 gate's upgrade, as on the DS: `pokedex.formDetection` is an
  optional save field (absent is off), so no schema bump. A save made past the gate before the field existed would never
  see the scene again, so a load sets it when `VAR_ROUTE_218_GATE_TO_CANALAVE_CITY_STATE` is 1 (the gate's script sets
  that var right after the upgrade).
- **The Scratch-Off Cards** run as on the DS on the app's own LCRNG (seeded by one draw of the main stream, as the slots
  are): each card's deal makes the DS's draws in its order, the 30 failed tries of the two leftover loop turns included.
  The stylus samples a frame's point and points every 2 px back to the last one (the DS samples the touch pad several
  times a frame); a cell reveals at the DS's 380 of 500 pixels. The keys are ours: a cursor on the cells and A held sweeps
  the cell. The prize board and the card are one composition (the card in front, its frame on the board's foot); the
  Pokémon rest 16 px left of their table places, as the DS leaves them one step short of the slide.
- **The Veilstone decoration counters** are the mart app in a goods mode (the seal mart's screen, no quantity window),
  not a new app. Their stock and the goods' money prices come from the ROM (arm9's VeilstoneDeptStoreDecorationStocks,
  pinned per build; goods.c's moneyPrice). The command makes the save's Underground block, as the DS has it from the
  start, so a good bought before the first visit underground waits in the goods PC. The store's counter counts a
  completed purchase only, like the other Veilstone marts (the DS also counts a purchase refused for money or room).

## Mods

- **Original mods only** ship in the app build (`packs/platinum-demo`, `packs/fogbound-valley`, `packs/aurora-isle`, `packs/johto`: JSON Patches, new
  records and their own original assets, no ROM content). Dev-served mods replace bundled ones with the same id.
  `platinum-demo` is for development and tests: a production build lists it only where a player had it on.
- **Mods patch records and override script labels;** load order base, add-ons, mods. Follow rules, starter
  slots and zone data are records so a mod can change them.
- **A mod's battle records borrow, they do not program.** A move does as the game's move with its `effect` that is most like
  it, an ability as the one it is `like`; no scripts. The sim keeps the borrowed behaviour under an id of the mod's own, and
  only where it asks for a move by id (Explosion, Earthquake on a digger) does the lender's id stand in (`sim/mods.ts`). The
  test is a mod's copy of every ROM move, which must battle as the ROM's. Records no mod touched give the sim the data they
  always did, its type chart included. What a battle cannot do is a `battleGaps` entry and one stub, never a crash.
- **Numbers for a mod's records are made at load, above the ROM's,** beside the record and not on it (`runningNumbers`):
  they change with the mods that are on, so no script, var or save may see one.
- **A mod's camera region cuts under "reduce motion"** (render `CameraRegions`): the region still counts, since a mod may
  frame a scene with it, only the move between the two views goes. The renderer decides, so no mod can forget it.
- **A removed mod's zone as the previous zone is no use of it.** A save just out of a mod's zone remembers it as the
  previous location (decomp FieldOverworldState previous: read only by `get_previous_map_id`, Route 206's Cycling
  Road check, and overwritten by the next map change) and in the roamers' recent zones; removing the mod sets the
  previous zone to the player's own (as the clear's continue does) and the roamers' to none, instead of refusing.
- **A mod change restarts from the last save** when the save takes the new set (Saves: the pack-set rule); when it
  does not, nothing changes and Options says where the save still uses the mod. A new game only without a save. The
  confirm dialog says that turning a mod off drops what it kept in the save.
- **The mods that are on are remembered** per device (`lantern-nds:mods`, a list of pack ids validated on read; a mod
  no longer offered is left off with a console warning), so the imported game opens with them and its save loads.
  Dev runs name their packs in the URL and remember nothing.
- **Engine-owned ops use a reserved `opensinnoh_` prefix** (vm `engine-ops.ts`): the few ops mods need that the DS
  has no command for. No opcode, so no ROM script uses them; they count as implemented in coverage, and the script
  builder generates a method for each from the same table. First: `opensinnoh_static_battle encounter(x:ID)`.
- **Static encounters are records** (`staticEncounters`: species, level, form, set moves, held item, IVs, shiny,
  legendary), started by `opensinnoh_static_battle` through the same scripted battle as `start_wild_battle`, so
  `get_battle_result` and `check_won_battle` work as for the ROM's. Set values replace the rolls (no draw for them);
  once-only is the script's (a hide flag set after a catch or a win). The legendary kind changes no music: as on the DS
  the battle music is by species (`battle-music.ts`); a record's optional `music` (a sequence) replaces it, so the
  Fogbound Valley's Dragonite plays the ROM's legendary theme (SEQ_BA_SECRET2, Heatran's and the Kanto birds').
- **A mod's item runs its script only for a player alone and on foot** (`Item.useLabel`, 0.94.0): refused with a walking
  partner as the rods and the Escape Rope, while surfing as the Bicycle, on the Bicycle as the Poké Radar, in the DS's
  words. The Vs. Seeker's script runs anywhere outdoors, but it never moves the player; a mod's may walk, warp or battle.
  When the last one leaves the bag it goes off Y and the item wheel; the game's own registered items stay, as on the DS.
- **A mod's script at a moment** (`moments`, 0.95.0; game `moments.ts`): a step, a catch, a battle's end, and no general event
  system. Records of each mod's own, so two mods never silence each other: they run one after the other, in load order. A
  waiting script starts only after a field tick in which the game's own triggers (frame scripts, trainer sight, a Poké Radar
  chain, the Safari Game's gate) had their turn and started nothing, so a story scene goes on first; meanwhile the player is held
  and nothing is saved, so the save holds nothing of it (a save that the battle's own script makes goes through, without
  them). A blackout drops what waits, and a battle that a moment's script starts brings no moments, so mods cannot go round
  in circles. Not the player's catch or battle: a gift, a trade, an egg, the catching lesson, the frontier (played on copies).
- **A step moment needs a condition**: its script takes the place of the wild encounter roll, as the game's own step scripts
  do, so one at every step would end wild Pokémon. The condition is one saved var and costs a map lookup a step.
- **A mod's weather is the whole picture** (0.99.0): light, fog and sky are parts of one `weathers` record, so one op
  (`opensinnoh_set_weather`) changes them together and the save keeps one id. It lasts until the next map, as every weather of
  the DS does; a map's transition script sets it for longer. By the clock it is a `schedule` of weathers in the shape lights had:
  the save keeps the scheduled weather and `weatherAt` reads the step of the hour, so nothing has to run when it turns.
- **A mod's music and shop take the game's own commands, by ref** (`sequence(...)`, `mart(...)` in `REF_OPERANDS`, 0.99.0), as its
  maps and items did: no second set of ops. A sequence on the wrong sound player, or an endless one a script waits for, is an
  error of `check`. The notes stay SSEQ.
- **A mod's daily flags say so themselves** (`Flag.daily`, 0.99.0): the game's own are a range of numbers (2720 to 2911), which a
  mod's flags have none of. They go down with the game's daily events (`daysPassed`), and follow its rules for a clock that is set back.
- **A map's look by the hour is chosen when it opens** (`MatrixVariant.when` with `from`/`until`): the land is loaded with the
  map, as on the DS, so the clock never swaps ground under a player.
- **A mod's arena brings its platforms or takes the game's** (`BattleBackground.terrain`, 0.94.0): its own hold on every
  tile (the author chose them for the picture), the water's stay for fishing. The game's arenas keep the rule by name.
- **The following Pokémon may react to a scene** (`opensinnoh_party_follower_movement`): a movement that keeps it on
  its tile (a turn, an emote), played only when one is out and never waited for. A script cannot ask whether one is
  out: the follower is drawn only, so every script, replay and save plays the same with or without it.
- **A record's number for the ROM's common scripts** (`opensinnoh_set_var_from_record`): the common scripts read an
  item or species number from a var, so a mod sets that var from a ref instead of a raw number; a mod's own record has
  no number and fails loudly there. What the game itself hands a script (a party Pokémon's species or move, a hidden item and its
  flag) has a number for this run instead (`scriptNumber`): the script only passes it on to a command that names or plays it.
- **A zone's music may follow a flag** (`Zone.altMusic`, decomp SystemFlag_GetAltMusicForHeader, which Platinum uses
  for the lakes after their guardians): data, not a saved override, so a mod changes a zone's music after a quest
  with one flag. Platinum's own table is code on the DS, with day and night pieces, so it is code here too
  (`packages/game/src/alt-music.ts`): no new import for it.
- **The rides' themes** (`AudioHost.rideBgm`): Surf and the Bicycle play the zone's own game's theme, so Johto has
  HeartGold's. As on the DS the Bicycle's ends at a warp and at a zone connection, while Surf's goes on. The save does
  not hold the special BGM (the DS's does), so CONTINUE on the Bicycle always plays its theme.
- **Mod code runs in QuickJS compiled to WebAssembly** (`packages/sandbox`, quickjs-emscripten), one runtime per
  mod, called synchronously on the tick. SES compartments cannot stop an endless loop. Values cross as strict JSON
  strings; the mod sees only the host functions it is given. No `Date`, `Math.random`, timers or async (a pending
  promise job shuts the sandbox), so headless and browser runs match.
- **In the browser the sandbox runs in a Worker, called synchronously** (`loadWorkerSandboxEngine`): the page writes
  the call into a SharedArrayBuffer and spins on `Atomics.load` for the answer (a page may not block in
  `Atomics.wait`), and stops the Worker after 500 ms. The budget counts QuickJS's interrupt checks, which never run
  inside a built-in function: one `lastIndexOf` on a long string ran for minutes on the page's thread, where nothing
  can stop it. Answering a tick late (async) instead would change the tick's results or need a loop that waits on
  the Worker. SharedArrayBuffer needs cross-origin isolation, so the app is served with COOP `same-origin` and COEP
  `require-corp` (vercel.json, vite.config.ts; everything it loads is its own; the error reports go out by CORS
  fetch, the counts to our own address). On a page without it, mod apps are off for the session, with a notice. Headless (CLI, tests) runs in-process
  with the budget only.
- **A call stopped for time is off for the session only, kept out of the game state.** It is the one failure that
  depends on the machine: saving it would make a replay of the run differ headless from the first tick on. The
  trade-off: from that call on, the browser run's app state stays where it was while a headless replay would go on.
  Loops stop on the budget long before (50 checks, tens of ms), so only built-ins on huge inputs reach it.
- **An app that is slow all the time is off for the session too** (game `mod-apps.ts` `APP_TIME`): over a quarter of a
  second per 30 ticks, five times in a row, with a tick counting for 25 ms at most. Totals and averages alone would turn
  off an honest app: on a busy machine a call that takes 0.2 ms now and then takes 60 ms because its Worker had to wait.
  Real time is measured only when the app hands the game a clock (`GameOptions.modClock`, normal play), so headless runs
  and replays never turn an app off for it. The 500 ms limit of one call leaves out gaps in which the page itself stood
  still (a computer that slept in the middle of a call).
- **Every app's Worker starts with the game**, not when the app is first shown: starting one is asynchronous, so a first
  tick would come later in the browser than headless, and saves and replays would differ. A mod has at most 16 apps instead.
- **Sandbox limits fail as a typed `SandboxError`** naming the mod and function, and the caller decides (the game
  turns the mod off): a budget of QuickJS interrupt checks per call (about every 10,000 loop iterations; a count,
  not a clock, so it trips at the same point on every run), a heap limit, a result cap and a fixed 64 kB stack.
  QuickJS frames run on the host stack, which a 256 kB limit nearly exhausts in Node and Chromium. QuickJS counts
  down to its next check across calls and cannot be reset, so each call first runs an empty loop to the next check
  (tens of µs): a call's budget never depends on the calls before it. The heap is 1 MB (the Mist Compass needs about
  110 kB) and a state at most 64 kB of JSON (`POKETCH_APP_STATE_CHARS`, also checked when a save loads).
- **Mod state is passed explicitly as JSON** (`step(state, input) → state`); the host keeps it, so it can be saved,
  replayed and restored into a fresh sandbox. Module-level variables live as long as the sandbox and are never
  saved: a fresh context per call would enforce this, but compiling the module every tick costs too much. Every new
  game and loaded save gets fresh sandboxes instead, so a save plays on the same in a new session as in this one.
- **Mod code runs only at tick time.** The Pokétch steps the app, then (`PoketchApp.settle`, at the end of every
  Pokétch tick) makes its view when the state changed and keeps it; drawing and `snapshot()` read the kept view. A
  view made at draw time ran mod code the headless run never ran, and its failure changed the saved state.
- **Mod Pokétch apps are the only mod code that runs**, each in its own sandbox, with explicit JSON state saved in
  `PoketchState.appState` (`init`, `step(state, input)`, `view(state)`), so saves, replays and headless runs match. The
  input is the touch and a read-only snapshot of what a watch could know plus the mod's own flags, vars and objects;
  nothing else of the game is reachable. The view is checked strictly at the boundary.
- **A failed mod app is off in the game state** (`PoketchState.appsOff`, with why; contracts 0.55.0), with a notice in
  the player's words; its state stays as the last good step left it and the game goes on. Every such failure is the
  same on every run, so it is saved and replayed like the rest: a reload shows it off rather than failing again. A new
  game starts without it, and an update of the mod clears it (the new version may fix it).
- **Mod apps are given and taken by script ops** (`opensinnoh_give_poketch_app`, `opensinnoh_take_poketch_app`; the
  DS never removes an app) and may show only in some zones or behind a flag: the side buttons skip them, and the
  screen moves on when the shown one stops showing. Their code loads before the first tick (`Game.loadModCode`), so
  a mod app never runs late in the browser; the sandbox's WebAssembly is fetched only when a mod has an app.
- **Removing a mod drops its Pokétch apps** with their state (as its flags), and a TV interview naming one.
- **A mod app's `.js` is built by the CLI**: `opensinnoh build`, `dev` and `pack` strip the types of `poketch/*.ts` (an
  app is one module with type imports only; the repo has no bundler for run-time imports), and the committed `.js` of
  the project's packs must be those builds. `opensinnoh test` reads mod files from the pack folders, so a pack's
  `replays/` run its apps.
- **Camera hooks are data**: `Zone.cameraRegions` (a tile rectangle, a `cameras` preset, blend ticks), picked by the
  renderer from the player's tile; no code hook until a mod needs one. Presentation only: the simulation, saves and
  replays never see it. Chunks stay built and lit for the zone's own preset (lights are baked in view space), and a
  blend starts from wherever the camera is, so walking in and out mid-blend never jumps.
- **One namespace per mod.** A pack with a `base` adds records and labels only under its own id
  (`fogbound-valley:…`); it may replace, patch, remove or override anything. The loader refuses anything else, so a
  mod's flags and vars never clash with the base game's or another mod's, and a save can tell what belongs to it.
- **Script operands that name a record take refs.** A zone, species, item or trainer operand (`warp`, the bag ops,
  `give_pokemon`, `play_cry`, the Pokémon preview, the eyes-meet music, the static and trainer battles) is a ref
  (`map(x:ZONE)`) or a number looked up by `sourceIndex`, through one helper (`Runner.record`), so a mod's own
  records, which have no `sourceIndex`, are reachable and the ROM's scripts keep their numbers. One list (vm
  `REF_OPERANDS`) names those operands: the runner refuses a ref anywhere else, and the script builder types only
  those operands to take a ref, of their kind.
- **A mod depends on its base game and add-ons only, never on another mod**, and removes only its own records (the
  loader refuses both). Players turn mods on and off one by one, and saves name the base game's records, so a mod
  that needed another or removed a base record could break a save it was added to. Supporting mod dependencies would
  mean resolving them at install and on load; nothing needs it yet.
- **A mod may need an add-on** (a pack marked `"addon": true`, beside the base game: the HGSS asset pack), version-ranged
  as the base. The player imports add-ons, so one can be missing: such a mod installs anyway (references into the
  add-on are checked when it is turned on with it), its DATA row is muted with how to add it, turning it on is refused,
  and a remembered one turns off when the game opens with a notice, before the other mods load. The Fogbound Valley
  needs the HGSS asset pack; its tests load a stand-in (the manifest, no records).
- **A local id alone names no object**: a zone may list a neighbour's object as a clone under a local id of its own (Route 205's
  map sign and its first berry patch are both 7). `objectById` (contracts) is the one lookup, by id and `cloneOf`. What an object
  draws is worked out in one place too (`objectViews`), whether it is here, across a border or just left behind: a
  neighbouring route's berry trees were bare soil until one crossed over.
- **A zone's objects have distinct local ids across packs**: two packs that put one local id into a zone do not load
  together, and the error names both. Scripts, hide flags and saved places name an object by it. `opensinnoh new`
  picks one from the mod's id (100–255) that no pack in the checkout uses there.
- **Installing checks references as `check` does**: what the mod adds names nothing the game lacks (the errors the mod
  brings over the base game's own), a static encounter's form is one its species has, and a file of another pack is
  one the game's own records name. A zip's declared sizes and its entry count are checked before anything is
  inflated (a zip bomb), files that share bytes of the zip are refused, and one that holds more than it declares stops
  there. A malformed pack file is a PackError naming it.
- **A patch is limited too** (core `PATCH_LIMITS`): 10,000 operations, and a record that something is copied in at most
  2,000,000 values and characters, since a few `copy` operations can double a list again and again.
- **`__proto__` is never a field.** Saves, records, patches and copies look at an object's own fields only and refuse it:
  JSON can hold it, and setting it would change what the object is instead of what it holds.
- **A mod's limits are one list, checked by one piece of code** (game `mod-files.ts`) in the installer and in `check` and
  `pack`, so an author hears first. A picture's kind and size are read from its header before anything decodes it (a file
  of 100 bytes can declare 60,000×60,000 pixels), then it is decoded once, so a damaged one is refused at install and not
  in the middle of the game. Only files that records and models name are looked at; the rest is never drawn. The CLI has
  no picture decoder and inflates PNGs itself.
- **A mod's own words never come before ours in its row**: the mod list says where a mod comes from first ("Installed by
  you."), and its name and texts may hold no control or text-direction characters, which rewrote the words beside them.
- **The title screen shows the version** in `package.json`: a release raises it before it goes live, then is tagged `v` and that version.
- **A mod the player did not turn off comes back** (app `mods-start.ts`). One whose add-on is gone, or that does not load,
  waits in `lantern-nds:mods-aside`, which holds the whole list so that it returns to its place. It is tried again only when the
  build, a mod's version or an add-on changed (`mods-tried`): a clash we fix heals by itself, and a broken mod does not fail at every start.
- **What the player turned off stays off** (`lantern-nds:mods-off`: by hand, "Start without mods", or "Leave off" when asked): it never
  comes back by itself and is not asked about. For any other mod the save was made with that is on the device and off, CONTINUE asks:
  v0.36.0 dropped one of Johto and Aurora Isle without a trace but the save and `lantern-nds:johto`.
- **The title says HeartGold is needed for as long as something waits for it**, the followers and the look included, until the player adds
  it, removes it or asks not to be told. A notice shown once was missed, and everything looked switched off.
- **The mods that come with OpenSinnoh are "Extra adventures"** in Options › Data, apart from what the player installed: always
  in one order, each a plain switch with what it is, where and when it starts and what it needs on its row, on a phone too. A
  player asked what they were and whether they go together. They load before the player's own mods, which win where they differ.
- **"Remove HeartGold?" says what goes for this player**: the mods that are on and need it, and whether the save CONTINUE
  would load is in Johto or uses HeartGold, found by checking that save without it.
- **The bundled mods are tested on together**: every number they give a person on one map is checked, and Aurora Isle's quest and
  Johto's way home play with all of them on.
- **A remembered mod that does not load is left off alone**: the others stay on (ours before installed ones, each unless it
  does not load with those kept), and the menu names it and why (an update of OpenSinnoh, two mods that clash), instead of a
  start that fails forever. Turning on a mod that clashes keeps the game as it was, with why.
- **"Start without mods"** is on the crash screen and a failed start's notice while mods are on (app `mods-on.ts`): it
  turns off every mod that is on and opens the page again, no save is touched. It covers what no check at install finds: a
  script that throws, a picture that does not decode, the title's own loop. The error's `<mod>:` id names the likely one.
- **At the title, mods are turned on and off for the next start**: only the remembered list changes and the page opens
  again; CONTINUE asks about the save. Dev packs, named in the address, change in a game only.
- **An update within the major adapts the save as a removal does**, scoped to what the new version lacks: its flags,
  vars, patched-in objects and Pokétch apps go; anything else of it the save still names keeps the old version.
- **`pack` refuses a script eject wrote** (its first line, `EJECTED_MARK`), on top of the warning for replaced labels:
  an ejected script of the player's import is ROM content. Rewritten as the modder's own, it loses the mark.
- **Players install mods from a file** (Options › Data: a .zip, unzipped with fflate, or a folder where the browser
  picks one; mod-install.ts). The mod is checked as the game loads it, against the packs this game runs: manifest,
  base, mod API range, records and patches, the namespace rule, and every file its records and glTF models name. A
  refusal says why in the player's words. Installing runs nothing: mods are data and IR (TypeScript is compiled before
  packaging), code files are left out, the rest is stored as data. Installed mods live in their own database
  (`lantern-nds-mods`, a new name; the imports database is untouched) and replace a bundled mod's id only by refusal
  (a bundled mod is turned on instead); a dev-served mod wins over an installed one. Removing one that is
  on turns it off first by the save rules; one that is off asks again when a save was made with it, and so does a new
  major over it: this browser has the only copy.
- **A new version of a mod that is on goes in its place** (data-actions.ts `update`): the save is checked against it
  first, and what it would lose is part of the question. Then the files are swapped and a game is opened with them;
  whatever fails puts the old files back, read whole before the swap, and the old game goes on. Turning it off first was
  no way: a save that uses a mod keeps it on, so the fixed version could never go in.
- **The player sees and sets the order of the mods they installed** (Options › Data: those that are on first, in load order,
  MOVE UP and MOVE DOWN in their sheet). The later one wins, as in the loader. What two mods both change is counted by record
  (core `bothChange`), only where their changes meet: two that each add a person to one map do not differ, and saying they
  did read as a clash. It is said in the sheet and when one is turned on or moved.
  `loadAfter` comes before the player's order. The order is not in the save.
- **A mod's files are served from where the mod came from:** the build for bundled mods (PNG, glTF and buffers built
  as files, fetched by URL), the mods database for installed ones, the dev server otherwise. An AssetRef names its
  pack, so a mod's `<id>:<path>` refs point into its own folder; it may still name the base's assets.
- **The mod API version is `ENGINE_VERSION`** (M3): a pack's `engine` range is checked against it on every load and at
  install. Its minor goes up when mods can use something new, so a mod can ask for it; a new major would lock out every mod
  made before. docs/modding.md says what stays the same within 1.x, and two mods made for 1.0.0 are kept as they were
  (`tests/fixtures/old-mods`) and must go on loading and playing.
- **Mods that are on are checked again after an update** (`mod-recheck.ts`), when the contracts, the import or the mods on
  changed: the player is told which may fail, and none is turned off, since most findings touch one scene.
- **3D characters are model sprites that turn and play clips.** `turns` yaws the model's +Z front to the object's
  facing; `clips` names glTF animations for standing and walking, drawn at the walk loop's frame (`animTick`) spread
  over the clip, so a character keeps step with the billboards. The lighting stays baked at load, as for every model
  object.
- **A Pokémon Platinum has no overworld sprite for is a species sprite** (`SpeciesSprite`): drawn with the HGSS add-on's
  follower set for the species when the add-on is imported, else with a fallback sprite. Resolved once at load, so the
  world and renderer never see it; the add-on stays cosmetic, and no mod ships Nintendo art.
- **Modders work in the checkout's git-ignored `mods/`, or in any folder** (`opensinnoh new --output`): a mod's scripts
  import `@opensinnoh/script` from the checkout, which a mod outside it reaches by a link the commands make (no package is
  published), and `packs/` stays for the project's own packs. The commands find a mod's base
  next to it, in `packs/` or in `.opensinnoh-cache/` (the player's import, `opensinnoh import`), so `check`, `dev`,
  `eject` and `pack` need no `--dependency` in the usual setup.
- **`check` builds first, and says what loads but will not work**: scripts are checked against the operands each command
  takes, and hints (`hints.ts`) name what a battle cannot do. No trial battle is fought: which one to fight, and what counts as
  wrong in it, only the mod's own replays know.
- **`pack` refuses only exact copies of the game's files and scripts** (`copies.ts`), by comparing with the modder's import;
  long equal texts and whole replaced records are warnings. A looser comparison would refuse mods that are their maker's own.
- **The tutorial is its own test's source.** The code blocks of docs/modding-tutorial.md that name a file are written out,
  checked, played and installed by the tests, and so are the marked ones in docs/modding.md.
- **Eject prints IR, not structure.** One builder call per IR command and one `label(...)` per IR label (the label and
  the inner blocks it branches to), so the module always compiles back to the same IR; branches stay `s.goToIf` rather
  than a rebuilt `s.if`. The builder checks every call as eject prints it, so what eject cannot express is refused with
  the reason. A label of the player's import is written only where git ignores it.
- **`opensinnoh pack` zips what the game reads:** the pack's own files and the files its records and glTF models name,
  not the folder (no TypeScript, notes or ejected sources), after the checks `check` and the app's installer make.
  It warns, and does not refuse, when the mod replaces base labels: a replaced label is often an edited ROM script, but
  a modder may also have written it from scratch.
- **The dev loop keeps the player's place.** `?at=zone,x,z` (dev packs only) starts a new game on a tile as a replay's
  `warp` line does, from a mod's `dev.json`; the dev server's pack edits rebuild the game from the current state as a
  save, at the next moment it could be saved, through the same save rules as turning a mod on or off (a refusal keeps
  the old game). `check` shows the mod's own findings by default; the base game's ~900 unreachable labels drowned them.
- **An edit is checked before it reaches the running game.** The page asks the dev server for `check`'s errors on the mod
  (under a second with a Platinum base) and keeps the old game when there are any: what `createGame` lets through, such as a
  missing text, would otherwise stop the game at the next talk. Warnings stay in the terminal.
- **`check --no-build` reads a mod and runs none of it.** A mod's `scripts/*.ts` run in Node with the user's rights, by
  design: a modder needs their own helpers and files. Putting Node in a sandbox would be a second product; the game itself
  is already the safe place for a stranger's mod, so the guide and the help send people there.
- **What `check` measures of a text** is the box alone: lines in the message font, a name slot at seven of the widest
  letter, only for texts a script or a Trainer says (other texts have windows of their own). Of Platinum's own
  7,400 such texts it names about 60, so it warns and never refuses.
- **The first expansion reuses whole ROM chunks by id.** `packs/fogbound-valley` builds its zone from a ROM chunk
  (no tiles or terrain copied into git) and patches its entrance into a ROM zone's objects. The ROM's unused maps are
  empty placeholders (blank chunks, unused rooms), so the valley borrows a used one (Fullmoon Island's glade) until
  original geometry exists (docs/research/modding-1.md, M5).
- **The expansion's five areas are ROM chunks chosen so their seams hold.** A multi-chunk zone takes a block of ROM
  neighbours as the ROM lays them out (Eterna Forest's corner for the Fogwood, a lake for Mistmere), or a chunk with the
  mountain filler chunks the ROM surrounds it with, altitudes included (the Mistward Path): no gaps or cliffs where the
  chunks meet. Areas connect by coord events whose scripts `warp` (facing and arrival tile under the script's control;
  a lost-woods exit decides where it leads). The quest var keeps its 0.3.0 milestones and the search between them lives
  in new flags and a var, so a save of 0.3.0, even one standing in the glade, carries over to 0.4.0.
- **Aurora Isle shows what a mod can make from nothing.** Its land, models, pictures, lights and weathers are drawn by
  its own code (`packs/aurora-isle/source`) from text maps of letters; the ROM is only named by id (people, Pokémon,
  music, items). The island is three zones on the same tiles (in snowfall, the night of the lamp, lit), since its people
  and lights differ too, and the lit one takes its sky from a matrix variant by the clock (1.1.0; 1.0.0 set a var before
  each way in, and keeps that var's record for its saves). Halvard is on every one of them but the night summit, so a save made there can always leave.
- **The journal takes a mod's trainers and places.** It wrote a beaten trainer by the game's number, which a mod's
  trainer lacks, so the win threw once the journal was owned; now only a leader's event needs the number. A mod's map
  label is past the ROM's names, so its zone's name is printed. Taking the mod off takes its trainers and caves out of
  the pages, rather than refusing until ten days have passed.
- **A mod's lamp says so itself** (`extras.lantern.glow`). The ROM's lamps are known by their names, which a mod cannot
  be asked to copy, so the material's own word goes first. It holds where the ROM's names do not: in caves and on maps
  without an hour, whose `dun_light` parts never glowed, and for objects that a script adds. A lamp drawn unlit is at full
  brightness already, so its glow adds an eighth of what the ROM's night-dark lamps get. Aurora Isle keeps its painted
  pools of light under the real one: they are the DS look's, and give the light its warm core in the others.
- **Lit land needs no vertex colours.** A lit mesh of a mod's own without `COLOR_0` was drawn at full brightness; the
  light is worked out first now and the material takes it. The ROM's lit meshes all have the attribute, so none changes.
- **A mod's trainer spots the player with its own flag and its own approach script.** Trainer sight reads the ROM's
  defeated flag at 0x550 + the trainer's number, which a mod's trainer does not have, and the ROM's shared approach
  script reads trainers by number. So a mod's `trainers` record declares `defeatedFlag` (a flag of the mod) and
  `approach` (its script, run with the approach context and the same "!" and walk). Declared, not derived from a
  naming rule: the flag is often one the mod has already (the expansion's talk-to flags carried over to 0.5.0). Such a
  trainer approaches alone (no two-singles pairing with another trainer, whose shared script needs numbers); ROM
  trainers pair and battle as before. The Vs. Seeker leaves them out (no rematch table).
- **Flight is a movement step's `altitude`, drawn over the height it took off from.** The world keeps the object's tile,
  height and collision on the ground; the view gets how far above its ground to draw the sprite, so it flies level
  over a lake below a jetty and its shadow stays on the ground. A step sets where it ends up; it stays until a step
  lands it, so a hover needs no repeated steps.
- **The forest areas' fog is measured against the default camera (`Zone.fogCamera`).** The ROM's forest models do take
  the fog (every land material of those chunks has the fog flag); the DS fogs by window depth, and the FOG weather's
  ramp sits just before the default camera's target, so the zoomed-in camera (and any closer camera region) sees
  almost none of it. The option reads linear depth shifted to that camera's distance, as the angled camera already
  does, so ROM zones draw exactly as before. Under it the rear plane takes the fog colour too. Mistmere keeps the DS's
  own fog, so its jetty camera still opens the view over the lake.
- **A small room keeps its view (`Zone.cameraBounds`).** The Echo Hollow is one cave chunk in a void; on a wide or tall
  screen its corridors showed the void. The renderer moves the camera target so the ground it shows stays in the
  room: centred where the room is narrower than the view, the near edge kept where it is shallower (the fogged far side
  gives way). A clamp in the renderer rather than filler chunks, which never fit a cave room's edges.
- **The no-ROM demo is a second original base pack, generated like the fixture.** `packs/demo` (id `demo`) is content
  shaped for play, so the fixture stays stable for tests; `tools/demo/build-demo-pack.ts` writes it, reusing the
  fixture's writers (glTF, PNG, font, door, battle texts, menus' art, UI words). Maps are painted on a 32×32 character
  canvas (`tools/demo/tiles.ts`) that yields both the tile bytes and the model, so collision and looks cannot drift;
  outdoor land is lit (normals and white vertex colours) so the area light's schedule gives morning, evening and night.
  Deep woods draw a flat forest roof instead of trees, and every map edge a roof skirt, so the camera never sees the
  void and the models stay about 1 MB. Like the fixture it carries none of Platinum's system vars
  (`FIELD_SYSTEMS_OPTIONAL_IN`). One language (English), as packs are; a German translation would be a mod replacing
  its texts, or per-language texts in the pack format.

- **The Johto expansion is a bundled mod on the add-on** (J1; packs/johto, base `platinum`, `hgss ^1.1.0`): its own
  words in TypeScript (the sailors, Elm's welcome, the friend, the neighbour, the edges), patches into Canalave and the
  add-on's zones, a `levelRules` record. Without the add-on Options › Data lists it muted, with what it needs, as it does
  the Fogbound Valley. The Canalave
  sailor's hide flag follows `FLAG_GAME_COMPLETED` in a wrapper of Canalave's transition script (patched in), which then
  runs Canalave's own.
- **Johto starts where a Sinnoh trainer joins it** (J1, decision 6): the first trip sets HeartGold's story as a new
  trainer's on the way to Route 29 (HeartGold's new game script, the start menu's unlocks, the Pokégear, Mom's, the
  town's and Elm's first scenes); Route 30's battle demonstration is over (Joey on the road), since a champion needs
  none and Route 30's trainers are J1's. Elm gives one of the three partners at the band (45) to the party; with a full
  party he keeps it until there is room (no PC hand-off yet).
  The machine beside him, HeartGold's choice of a first Pokémon, only points to him until then, and says HeartGold's lines after.
- **Elm's errand is HeartGold's own story, cut where it is a beginner's** (J2): its scenes run as decoded; Oak's part,
  the phone calls (on the Pokétch) and the close are the expansion's. A save made at J1 is called by Elm where it stands
  in Johto, so a new milestone never needs a new trip.
- **Another game's rival has his own name** (J2, decision 7): `name_rival` and the rival buffers of an `hgss:` script use
  `names.extra['hgss:rival']`. Reading it before it is given throws, rather than showing Barry's; the story's gate (Route
  30 north opens after the police scene) makes that impossible in play. The naming screen shows no face for him.
- **A battle HeartGold lets the player lose is lost as there** (J2): after the Cherrygrove rival's the party is healed and
  the scene goes on, no blackout.
- **HMs in Johto ask for Johto's badges** (J4, decision 7): on an `hgss:` zone, the obstacle scripts and the party menu's
  field moves use HeartGold's badges and its own obstacles; Sinnoh's badges open nothing there, and Johto's nothing in
  Sinnoh. The land only Surf or Rock Climb reaches in the zones J1 to J3 opened keeps Sinnoh's (`Zone.sinnohHms`): a
  save from then may stand on it. A following Pokémon is drawn only: HeartGold's scenes take the branch they have for a trainer without one.
- **The open part of Johto is data** (J1, decision 9): a coordinate event of the expansion at each way further (the
  gatehouses to Routes 36 and 46, Dark Cave's far side) says the way is not open and steps the player back; a
  closed building's warp is moved off its door (the others keep their numbers), with a note there. J3 opened Violet's
  Gym and its south, J4 the way through Ilex Forest, J5 Route 34, Goldenrod and Route 35, J6 Routes 36 and 37 and Ecruteak
  (the National Park and Route 42 are shut, and Dark Cave's far side against Strength), J7 Routes 38 to 41, Olivine and Cianwood,
  whose edges are HeartGold's own (its workmen, its sailor, the Battle Frontier's man, and whirlpools), J8 Route 42 to the Lake of
  Rage and the Whirl Islands (the RageCandyBar man holds Route 44 until Team Rocket is gone), J9 Route 44 and the Ice Path (a hiker before Blackthorn City); the Ruins of Alph's insides are shut. Cherrygrove's guide (but for his Map Card, which needs a Pokégear) and the Apricorn Box scene play as decoded.
- **The Apricorn Box is the bag's screen with one pocket**, HeartGold's words on it: a list to look at, in the look the player has
  chosen, not a copy of HeartGold's touch screen. It is known by its name: from 22 on HeartGold's item-use numbers are not Platinum's.
- **An expansion's badges have a page of their own on the card** (J3; `badgeCases`): the card's case opens on the base
  game's eight, and the page is there only once one of the expansion's badges is got, so Platinum's card never changes for
  a Platinum player. A page beside, not sixteen slots on one: Platinum's case is the ROM's art for eight. What counts
  "badges" for the base (the save info, the title) leaves a page's badges out (`baseBadgeCount`).
- **One Day Care, one Bicycle** (J5): Route 34's couple looks after the same two Pokémon as Solaceon's, and Goldenrod's
  Bike Shop gives no second bike (the item is Platinum's own). The Radio Card is kept and plays nothing: the Pokétch stays
  the device, and a radio would need a screen, shows and their effect on encounters.
- **Johto's beasts roam on Platinum's roamer code, a region at a time** (J6): Raikou and Entei have two slots of their own over
  Johto's sixteen routes (`RoamerState.johto`, optional, so the save schema stays). A region's roamers move and are met only
  while the player is in that region, so a trip to Johto never moves Sinnoh's. The Pokétch and the TV know Sinnoh's only.
- **A scripted wild Pokémon in Johto stands at the wild band** (J6, `levelledWild`): the strange tree (20) and the beasts (40) are
  raised as the grass is, never lowered.
- **Two games' HMs are one item** (J6): Surf's, Rock Smash's and Fly's givers have a line for a trainer who has the move; so do
  the givers of the Seal Case and the Good Rod (J7), which are Platinum's items too.
  Whirlpool's (J8) is an item of its own, `hgss:ITEM_HM05`, since Platinum's HM05 is Defog.
- **A material a map feature fades is drawn before the other translucent ones** (J7): Chuck's waterfall and the pool under it have
  one polygon ID, so only the first drawn shows, and the DS draws by the lowest edge on the screen: the fall. Until it is
  posed such a material has its model's own alpha (the last drops' 0: not drawn).
- **The Lake of Rage's low water is decided on the way in** (J8; `lowWater`): the day's land is picked when the lake or Route 43 is
  entered and kept in a story var, so it never changes under a player who stands there at midnight. The two lands are two models
  of the same chunks.
- **A milestone holds the next one's scenes back** (J8): HeartGold calls the player to the Radio Tower after the seventh badge. The
  expansion leaves that story var as HeartGold sets it and stills only the scenes that would start, so J9 can start from any J8 save.
- **Team Rocket's uniform is a flag, not a player state** (J9): saves know walking, cycling and surfing only, so the sprite follows HeartGold's
  own flag and nothing new is saved. Outside Johto it means nothing.
- **A boulder's hole is a fixed list** (J9; `boulder-holes.ts`): HeartGold has the Ice Path's four in its code, not in the map's data, and so do we.
- **The Silver Wing comes after Ho-Oh** (J10): HeartGold gives it in Kanto. Here the Radio Tower's director has it, who has it in SoulSilver, and
  only once Ho-Oh has been met: HeartGold's scripts take either legend for the end of the Kimono Girls' story.
- **Two Leagues, one clear task** (J11): an add-on's League writes its own flag and `GameState.leagues`, an optional field, and nothing that Platinum reads
  as "the game is cleared", nor the respawn place, records or ribbons. A shared Hall of Fame would have given Johto's Champion Sinnoh's post-game.
- **The Gym Leaders stay in their Gyms after Johto's League** (J11): HeartGold sends them out to trade phone numbers, and there is no phone here.
- **A save made at a desk to the Union Room goes on at its door** (`continueAtStart`; decomp FieldSystem_IsSaveInUnionRoom), by
  the tile it was made on (7, 6), as on the DS. Up to 0.38.2 it used the last special location: before the first Hall of Fame there
  is none, and the save could not be continued at all; after it the player woke up at home. Such a save goes on now as well.
- **Johto's desks for playing with others end as Sinnoh's do**, without wireless: the Union Room lets the player in and walks them
  straight out by HeartGold's own return script, the Colosseum's desk says goodbye where it would ask for a set of rules, and the
  groups man in Violet's school gets no name for a group. Up to 0.37.1 the way out of the Union Room did not run: a save from behind
  a desk walks out as it loads (services `leaveUnionRoomOfOldSave`).
- **HeartGold's legends' scenes share the Spear Pillar's drawing** (J10; `legendScenes`): a flight on black like the lakes' scenes, and actors, leaves
  and a camera of the scene's own over the field. The scenes' timings are HeartGold's, read from its code; the ROM gives the models.
- **The ice blocks of Mahogany's Gym belong to the avatar** (J8), beside the ice's own slide: a push starts from a slide only.
- **Sinnoh's TV names Sinnoh's places** (J3): an Egg hatched in another region makes no Egg Club segment.
- **Level bands are one record** (J1, decision 5; `levelRules`): trainers of the game's namespace are swapped
  (`swaps`), then raised (a swapped party lowered too) so their best stands at the band (45 with no Johto badge, +2 a
  badge to 60; a Gym Leader `above` it: Falkner by 5), the others keeping their distance below; wild tables of its namespace from the band − 5, each kind keeping its spread. Prize
  money follows the levels. Without the record nothing changes: Platinum's battles never read it.

## Testing

- **Independent browser starts.** Story suffixes load the nearest chain anchor, carrying its real battle
  history and replay policies so cumulative assertions remain intact. Imported files are seeded once per
  worker/context options; cases reset their own game/device/save state. Import, autoplay and cold-art
  checks keep dedicated contexts. Pixel counterfactuals retain their samples, masks and thresholds;
  capture waits for readiness and a later completed draw. The historical profile is in
  [`research/browser-suite-profile.md`](research/browser-suite-profile.md).

- **Fixture first.** Unit tests and pack replays use original fixtures (`packs/fixture`, or bytes our own
  writers generate). ROM tests read `OPENSINNOH_NDS_ROM` (and `OPENSINNOH_HGSS_ROM` for the add-on) and
  skip without it. No ROM text, images or tables appear in committed tests: replays name messages by text
  id.
- **Replays are the main proof.** A replay passes its asserts, then save, reset, load: the loaded state must
  equal the save byte for byte. One runner, two drivers (headless and the browser bridge).
- **A small gate and a soak.** The gate plays each ROM replay once, on one seed: more seeds, late starts and second
  runs were most of its time and look for one kind of bug (a random stream or a tick order that leaks into the
  result), so they moved to `pnpm test:soak`. The fixture replays still run twice in the gate, and lint refuses
  `Math.random`, the machine's clock and the browser in the game's packages. `docs/testing.md` lists what each run plays.
- **Story anchors outlive engine changes.** Keyed by the engine's sources, every engine change replayed the whole
  story before the first test. Each replay's own end now checks and renews the next one's start;
  a renewed one asks for a second run.
- **Each test once per gate.** `pnpm check` runs what needs no ROM, `pnpm test:rom` only the files that read one.
- **An import is tested once per importer.** What a test measures on a whole import (every land chunk, every sprite's size) is
  kept beside the import cache (`keptImport`), keyed by the ROM, the importer's sources and the test's own file.
- **Browser specs do not pay for what they do not test.** The import's files come from the test server instead of being
  written to IndexedDB first, replays run in the page, and the title and the opening message run on a faster clock
  (the same ticks). platinum.rom and storage.rom keep a real import into IndexedDB. Frame times at 4x and 8x, the
  walking frame times and the first battle at 1x measure real time and find few bugs: they moved to the soak.
- **Menu screen sizes by resizing.** Menus, fit and options play once with a mouse and once by touch, and resize the
  open page through the nine sizes (`tests/browser/viewports.ts`): a resized page lays out exactly as a fresh one.
- **Browser checks after `advance`** wait for the drawn state with the replay checks' 30 s timeout, once the field scene
  has loaded: under load a frame (which also draws the field) can take seconds, while the tick itself is deterministic.
- **Replays wait on the game, not recorded ticks:** `until message|yesno|menu|position|state|wild`,
  `advance text`, asserts by content. Step arguments may read state the player can see (a clue's door).
  Setup lines apply through snapshot → edit → load. A replay's grammar is the only input it has; the dev
  recorder writes only what the grammar spells and stops otherwise.
- **Replays and ROM tests hold in every language.** The script bytecode is the same in the US and localized games, but
  the text is not: each language splits it into its own pages, prints it in other ticks and sorts its word lists its
  own way. So a conversation is one `advance message` (or `advance text`), not a counted chain of A presses; a wait
  that a timed press covered becomes a wait on the game; words are named by text or record id (`assert text`,
  `assert state <path> <id>`, `tap word:<id>`), and a ROM test compares with `texts.get(id)`. A sample in English
  stays only behind a check that the game is English. Browser specs do the same: OpenSinnoh's own words follow the
  game's language, so they come from the app's string tables (`tests/browser/words.ts`), the game's from its records.
- **Story checkpoints** chain from a new game to the post-game. Each starts from a cached anchor keyed by every
  replay text before it and the import; the soak replays the chain from a new game. Chain replays carry
  no setup lines except two set-team steps (before Cyrus and before the rematches), because the replay
  auto policy does not heal or switch mid-battle. Branch replays may stage their start.
- **Stub allowlists:** each story replay lists every stub it meets, per seed; a new stub or a listed one
  no longer met fails.
- **Pending is checked, not trusted:** a replay waiting on a feature fails once the feature works.
- **Browser tests prove pixels, not just state:** non-blank frames, with-and-without comparisons for
  effects, measured row centres and overlaps, whole-pixel fits, axe and contrast checks. They run on a
  built preview with dev hooks, across desktop, phone and landscape projects. ROM screenshots stay
  in ignored `test-artifacts`. The WebGL canvases keep no drawing buffer: a frame that draws nothing leaves its
  picture on screen, but the buffer may already be cleared, so a spec reads a canvas in the task that drew it (or
  takes a screenshot), never at an arbitrary later frame.
- **ROM tests share one import** per run (`romSlice()`, cached by ROM SHA-1, `IMPORTER_VERSION` and the
  importer's sources), and one checked copy per worker: `loadGamePacks` gives the same result for the same pack
  objects. Browser specs seed it (`seedRomImport`).
- **Tiers:** fast (`pnpm test:changed`, one file, changed browser specs) while working; full
  (`pnpm check`, ROM `pnpm test`, ROM `pnpm test:browser`) before merging. `pnpm check` runs lint,
  typecheck, unit tests and pack replays in parallel. Browser runs shard natively and merge reports.
  Vitest runs with `isolate: false`, so test files must not rely on fresh module state.
- **Long ROM work is spread over files;** vitest runs files in parallel and tests in a file in order.
- **`pnpm flaky`** repeats a test in fresh processes, without retries, to measure a pass rate.
- **The battle soak** (`tests/battle-soak.ts`) plays whole battles through the real controller and trainer AI: the
  Frontier facilities' own party generation on many seeds, late-game trainers, and random parties of any species, move,
  ability and held item (`any-*`: wild, double, two trainers, with a partner), against a seeded player policy that
  answers every prompt the card can (the trainer AI's pick for the player's battler, refused moves, switches, sheets,
  items, run). Three ROM test files play a few fixed seeds; `tools/battle-soak.ts` runs thousands over worker processes
  and groups the findings (errors and hangs) by message with their seeds.
- **Specs hold under a full-suite load** (ten workers on software GL, where a frame can take seconds): waits count drawn
  frames or wait for the state or event itself, never wall time; speed checks measure the ticks the loop asks for (run
  and dropped), and perf checks compare with the same machine's 1x; heap checks count live objects in a snapshot, not
  the used heap (the JIT's code comes and goes); ROM specs take the worker's seeded context (`romContext`) instead of
  copying the import per file; each test in a serial file sets up its own start.
- **Browser specs draw with the GPU on macOS** (ANGLE Metal). The full ROM suite went from about 1.2 h to 39 min, and
  the pixel checks measured the same. Linux and CI stay on SwiftShader, and `OPENSINNOH_TEST_HARDWARE_GPU=0` forces it
  ([`browser-tests.md`](browser-tests.md)). Specs that open the same replays share them: fit's checks run at menus'
  beats, and parallel replay specs share one ready page per worker (`replayPage`), because Playwright runs a parallel
  file's `beforeAll` before each test. Specs close their pages, never the worker's ROM context.
- **Browser specs play sound into a fake output** (`--disable-audio-output`). It renders in real time like a device does,
  so the audio specs stop depending on the machine's speakers. With a MacBook's lid closed, Chromium's output stalled
  and every sound spec heard silence. `waitForScene` also waits for running animations, so a card is measured at rest.
- **The zone sweep** spawns at every warp arrival and every zone, with exemptions as exact lists.
- **A film is recorded, then played back** (`tools/film/`): a replay's waits run in one go in the page, with no room for a
  picture on each tick. So the replay runner plays it once while the input of every tick is kept, and each view plays that
  back tick by tick on a clock the tool steps. A playback that ends in another game state than the replay fails. The marks
  are the replay's own `screenshot` lines, so an older commit's parser reads them too (`--compare`). Replays keep the
  original menus; the dev build's `window.openSinnohMenus` is the one way to film the modern ones.

## Performance

- **`pnpm perf`** plays every scene from CONTINUE in the real loop at desktop, phone-4× and phone-6×
  throttling, against budgets in `tools/perf-budgets.json` (frame and tick percentiles, heap, textures,
  storage, import time and peak, bundle sizes).
- **Memory is the private footprint** (`phys_footprint`), not RSS, which counts shared and freed pages.
- **Bundle budgets** are our own guardrails: the ROM page loads a small boot chunk and the game is a
  dynamic chunk; the opt-in error-report chunk is its own line. We raise a budget as content grows rather
  than trim, unless load times suffer. HeartGold's command table is the importer's alone: the game runs decoded scripts.
- **The battle engine starts light:** the build works out @pkmn/sim's gen 4 tables ahead (`tools/battle-sim.ts`), so the
  browser neither loads nor merges nine generations. An entry of theirs, or of our packs' over them, is made when a
  battle first asks for it (`sim/lazy.ts`, `sim/tables.ts`): a battle reads some fifty of 5,000. What only later games
  have is a chunk of its own, loaded with a mod, since a mod may name any of it. V8's compile hint has Chromium compile
  the engine on the thread that downloads it. At idle the app then pairs the packs' records with the sim's and looks
  through the battle texts; other browsers still play one throwaway turn, or the first battle would wait on their
  compiler. A worker was ruled out: the controller reads and steers the sim's objects within a tick.
- **A splash from the first paint:** `index.html` draws the wordmark and a busy bar (`.os-prog`) before any script,
  its art and colours generated from `brand.ts` and `tokens.json` at build time (`tools/splash.ts`). The app names
  each start phase on it (`splash.ts`) and removes it only once its first real screen is up (the title's first
  frame, under a 15-frame fade; the ROM page; the crash screen). A phase past its time shows a hint and Reload,
  never a silent spinner. The game chunk downloads while the stored import is checked and read.
- **The field shows only once its scene is in.** A map load (CONTINUE, a loaded save, a new game, a warp) starts the
  world's fade at full black; the app's loop holds the game there while the scene in view loads (the chunks under the
  view's footprint plus 4 tiles, their models and textures, the sprites, the weather) and for two drawn frames after it
  (programs compile and textures upload under the black), then the DS fade-in plays. Chunks in view build first and
  all at once; the ones around them may still build. The last 32 land models stay parsed, so a map visited again (out
  of a house) builds without reading storage: a warm warp adds one or two frames to the black. Presentation only: the same ticks run later, and replays never wait. Reduced
  motion keeps this fade: it is the game's own, as on every warp.
- **Maps are built in a worker** (`packages/render/src/bake`): it reads the models and textures (from IndexedDB itself, by
  `AssetSource.stored`; the page answers for other files and for what storage does not give, so errors stay the page's), puts a
  chunk together, lights it, and works out all that was first asked for on the page: how far each mesh reaches, what is
  overhead, the angled camera's heights, the texels' alphas. The page wraps the arrays it is handed. The worker has no three.js: its arithmetic
  is three's, operation for operation, so the meshes are the same bit for bit (`bake.test.ts` holds its glTF reader against three's
  loader; `tools/map-bench --check` compares every mesh and picture of two builds). A moving prop that is skinned, morphed or has cubic
  clips still goes through three's loader for what moves it. A light change still relights on the page.
- **A chunk's meshes share a few buffers** and draw their part of them (`drawRange`): 98 on the GPU after a walk through the test city,
  not 1,211. What reads a chunk's geometry goes by `cornersOf`.
- **Measured, `tools/map-bench`** (cloud machine, software GL, medians of three runs, base → after; the main thread's CPU ms). A made-up
  city, 9 or 10 chunks: a first visit with its first frame 373 → 37, coming back 206 → 21, a walk across it 212 → 23; the
  longest pause while building 31 → 2 ms, the slowest frame of a ride through it 37 → 11, its p99 26 → 7. The two maps of our own packs: 267 →
  37 and 183 → 19. The worker takes 106 ms of its own thread for the first visit, where the page took 317, and the view is whole sooner
  (79 → 58 ms). What is left is one object of three.js for each mesh and its first draw (about 1 ms a chunk), and a frame itself.
- **Stored assets are read in batches:** the reads asked for in one task share one IndexedDB transaction
  (`batchedReader`, store.ts), each resolving on its own so decoding starts while the rest are read. One transaction per
  file queued in the browser (160 ms per read on average over a first visit's 130). Texture scans (alpha, sprite feet)
  read pixels through a `willReadFrequently` canvas: a GPU canvas read each texture back.
- **The import check is cheap at start:** every start counts the import's files (no file is read) and looks for the
  pack data. The sizes need no check: a file is one value in the database, there whole or not at all.
- **A build checks an import's records once.** The first start that gets through leaves the import's key and the build in
  localStorage (`opensinnoh:import-checked`; the build is the game chunk's hashed name), and the next ones take the records
  as they are. What a mod or an add-on adds or changes is checked at every start, and an update checks everything. A start
  that fails takes the stamp away, so the next one checks in full and says what is wrong.
- **A font's glyphs are painted when a text first uses them** (app `tint.ts`), on sheets of 64 for each pair of a letter's and
  its shadow's colour, which all windows with those colours share. A font's picture is read once into a byte a pixel and let go.
  Before, each window's colours had a copy of the whole picture, 3 MB of it in Korean: a battle, the menus, the Pokédex, a
  letter and the Underground took 106 MB there, now 3.1 (18 → 1.8 in Japanese, 15 → 1.5 in English), and a colour's first text
  no longer waits for its copy.
- **A canvas whose pixels are read asks for `willReadFrequently` with its first `getContext`:** later the browser no longer
  listens, and each read then waits for the GPU.
- **The import's files are stored as bytes, not Blobs.** Browsers keep each Blob in a file of its own on the disk, and
  there are 16,000: writing them took 4.3 s, their bytes take 1.2 s. PNGs are packed at level 4: twice as fast as level 9 and 9 % larger.
- **An engine update's old import is removed after the ROM page shows;** the next import's space check waits for it.
- **Pack records are validated in a fast pass** without paths or errors; only a failing record is walked again for the
  message.
- **A hidden page stops the loop;** hidden time is not played back.
- **The field builds the world's view once per frame.** The reveal's frame count asks the renderer whether the scene is
  loading only under the full black (it builds the view again); the neighbouring zones' preview objects are read from
  the nine 32-tile squares around the player, not from every object of the matrix; a clock reading's date is checked
  once; the ceiling index keys vertices by number; the session's font and window art are read in one transaction.
  The same pictures and ticks. Measured on a loaded machine, phone-4× (390×844, DPR 3, two runs each, base → after):
  Jubilife frame p50/p95 6.0/8.8 → 4.2/5.8 ms, Route 205 4.9/6.8 → 3.8/4.8 ms, CONTINUE to the field 1.3 → 0.95 s, the
  first warp into Jubilife holds the black 835 → 335 ms. Desktop frames stay about 1 ms. What is left of the frame is
  mostly three.js's own per-draw work (about 100 draws in Jubilife).
- **What a tick did not change is not drawn again.** The game changes 30 times a second, a display shows 60 to 120
  frames. On a wall-clock frame no tick came before: the overlay and the battle scene keep their canvases, and the DS
  look's field keeps its picture when nothing in the view moves between ticks (`stillBetweenTicks`) or the field is
  held at its last tick (a menu, an app). The enhanced styles always draw a frame: their particles and follow camera run on wall
  time. A miss can only cost smoothness, never freshness: every tick redraws. Replays and bridge pages draw every frame:
  they step the game by hand and read the canvases at any time. `redraw` (a layout, showing a hidden page) forces a full
  frame; art that arrives during a hold is drawn as it comes. `tests/browser/frame-skips.rom.spec.ts` plays them on the
  wall clock.
- **A field that looks the same is not drawn again, in any look** (`renderer.ts` `fieldAs`). The styles always draw a
  frame, but the map, its people and the cutaway go to a target of their own first, which keeps its picture: while what it
  was drawn from (camera, light, chunks, moved textures, each character's place and frame) is the same, only what the look
  adds is drawn. Each part lists what it put on the screen (`drawnAs`), so a new thing in the field that moves must be in
  one of those lists or it stands still. A place where something loops by itself, and a view with an animation of its own
  (`animates`), are drawn every frame. A test that hides objects or patches code turns `RenderDebug.kept` off first.
- **The enhanced styles' passes are few because each full-size one costs**: at 3456×2000 an M1 Max takes about 0.4 ms for a
  bare copy to a half-float buffer. So the depth of field ends in the last pass (`FOCUS`), the bloom's halos are added where
  the picture is next read (`uBlooms`), not by a pass, and nothing blooms while no lamp or particle glows.
  Fewer half-float buffers round less often: a colour may differ by one step in 255 from what more passes gave.
- **Three.js draws a double-sided translucent mesh twice and sets its program up again for each**, a third of a field
  frame's CPU time: `BothSidesMaterial` (materials.ts) leaves that out, as an unlit material's program is the same for both.
- **Left out: all of the map in a few draws.** With no map drawn at all, a walking Cinematic frame still took two thirds of
  its CPU time, and the order of coplanar trees and signs, which shows, would have to be kept by hand.
- **An empty canvas is not cleared.** A `clearRect` a frame on the empty overlay handed the compositor a new canvas frame
  each time. `clearsWhenWritten` sees every call that puts pixels on it, so no drawer has to say whether it drew.
- **A windowed battle, and a screen in the map's place (`Game.mapReplaced`: the bag, the party, the Pokédex), draw the
  field around them once** its scene is whole (and after a layout). The world does not tick in either, so the field is a
  still picture under the dim; before, it was drawn every frame, the enhanced post chain included. The enhanced
  particles stop behind the window, and the water behind a menu screen. A visual style changed in Options loads and settles over
  many frames, so there the field is drawn until the screen closes. The start menu, the save prompt and the shop stand
  over the living map, as on the DS.
- **A waiting message is not drawn every tick.** While only a script's boxes are on the overlay their view says it all
  (`boxesOnly`, game-view.ts): the same view again is skipped. Whatever else is drawn on the overlay must be in that list of what
  may be there, or it stands still under a message.
- **A menu's view is built once a tick** (`Game.app`), however many ask for it, and the menu layer looks at it after a
  tick only. The Pokédex's view is 41 kB of rows and was built nine times a tick.
- **A script's endless animation goes through `endless`** (ui/transition.ts): the browser keeps a running one and its node after a
  redraw has replaced the node, so a cursor step in the start menu left one running until the page closed. `endless` ends
  them when they leave the page. A CSS animation would end by itself, but its keyframes come from the ROM's sheets and
  its phase is kept over a redraw.
- **The automatic quality step** (`auto-quality.ts`, `lantern-nds:auto-quality`) watches the field. Two
  windows of 120 frames with a median over 26 ms (under about 38 fps) ease the visuals by a stage, the costliest passes
  first, the colour and the particles never. It is a trial: if the median does not fall by 15 % the next stage follows,
  and if none is left the trial's stages are taken back, silently and unstored (a browser capped at 30 fps in low power mode, a busy main thread), and the session stops watching. If it
  helps it is stored and a toast says so. It lives in its own key, so the stored style stays the player's and Options
  keeps showing it, with a line that says it is eased. Each style has its own answer; picking an eased style by hand, also the
  one chosen now, stores `off` for it: its full look, not watched again. The DS look's one stage is the field at half the resolution
  (whole buffer px per DS px; RENDER SCALE on FULL refuses it) and starts at 36 ms, so a browser capped at 30 fps is left alone.
- **Measured, `pnpm perf --lab`** (M1 Max at about 100 Hz, medians of three runs, Jubilife with its people and a wild
  battle on Route 201; base → after). Calls per display frame, DS look: standing 105 → 64 GL, the start menu 105 → 26, a
  windowed battle 42 → 0 GL and 69 → 17 2D; Cinematic's windowed battle 65 → 0 GL. The browser's CPU ms per second
  (renderer + GPU process, desktop): standing 427 → 293, the start menu 492 → 260, a battle's prompt 494 → 188. phone-4×
  frame work p50: the start menu 3.6 → 0.1 ms, a battle's prompt 1.7 → 0.1 ms; p95 stays (a tick's frame does the same
  work), so these save battery and heat, not worst-case frames. Walking and enhanced fields draw every frame, as before.
  Frame work percentiles now mix the empty frames in: compare them with care across this change.
- **Left out because it did not pay:** taking a chunk's merged meshes out of three.js's matrix walk: its self time
  stayed (277 → 280 ms over the same 8 s walk at phone-4×); the walk is doors, props and characters.
- **Session-lifetime caches are LRU-pruned at idle, and texture animations step only active materials** (`renderer.ts`
  `pruneCaches` / `syncActiveMaterials`, `assets.ts`, `materials.ts`, `bake/client.ts`, `battle/scene.ts`, `ui/art.ts`).
  Over multi-hour play across many zones and battles, unbounded texture/material/glTF/worker caches, off-screen material
  animations, retained rehearsal targets, and undisposed battle/UI canvases grew until GC pauses and VRAM pressure caused
  progressive lag spikes. Field caches now prune back to soft LRU limits when idle (keeping everything live in the scene
  or active subsystems), mirror evictions to the map worker (`forget`), and dispose transient battle/UI resources when a
  battle or menu closes.

## Privacy and telemetry

- **Error reports say whether mods are on, and which of OpenSinnoh's own.** Any other mod is the player's: its name, id
  and the ids and files of it become `[mod]` (scrub.ts), in the copied text too.
- **Error reports are opt-in** (asked at setup; no report before the answer). The answer covers the reports and the speed
  summary, and since then the links between visits (below), not the counts themselves, and every text that names one says so (`docs/privacy.md` lists what each sends). Sentry loads as a
  lazy chunk only when allowed and only in builds with a DSN; no default integrations, tracing, replay
  or PII. A scrubber replaces names, quoted text, file names and local paths, and keeps only allowed URL
  parameters. A crash screen shows the scrubbed report text to copy, with Discord and
  GitHub to paste it on (`links.ts`; Options › Privacy has them too).
- **Performance summary:** once per session, after 2 minutes of play, anonymous, no game state, only when
  error reports are on. The graphics chip goes as its maker, not its model, and the window's size to 100 px: together with
  the frame interval they tell a slow GPU from a slow script, and point at nobody.
- **Anonymous analytics:** PostHog EU in cookieless mode (but for linked visits, below), one `fetch` per event (no SDK), nothing stored
  in the browser, no IP kept, daily-rotating server hash. One table of events with a fixed property list each; unknown
  properties are dropped. Do Not Track and GPC are honoured; sent
  only from production deployments, whatever the answer about error reports. The landing FAQ, the setup and Options › Privacy say so.
  - **Through our own address:** each vercel.json rewrites `/counts`, and only that, to PostHog's capture endpoint: lists of
    blocked hosts dropped a good part of the counts. PostHog makes its daily code from the visitor's address, which Vercel puts in
    `X-Forwarded-For` (and overwrites what a client sends there); `tools/check-counts.ts` checks it on the live site.
    The privacy page says that PostHog receives them. Dev and test servers have no `/counts`.
  - **The browser and system are read here** (`$browser`, `$os`): cookieless mode drops the user agent before PostHog would
    read them from it. The user agent and time zone still go along, for the daily code.
  - **`$pageview` and `app_open` are one opening under two names:** PostHog's web analytics (sources, visitors, bounce) knows only `$pageview`; `app_open` keeps
    the older numbers going. They are never added up. The game also opens itself again after an import or a mod change: read visitors, not views.
  - **No id across days without a yes:** who came back is told by the save (`game_continue`: how long ago it was saved, how far it is), not by who asks.
  - **Linked visits are a player's choice** (`telemetry/link.ts`): a random number made at the yes, from nothing of the player's, in localStorage only, deleted by the
    switch in Options. The setup's one question asks for it with the error reports; a yes from before it asked is no yes to this, so those players stay
    unlinked and find the switch off. The site has no number, ever: the way from the site into the game is counted for unlinked visits only.
  - **The page of the yes ends cookieless,** but for one event (`visits_linked`): the question is asked while the ROM imports, and switching there would cut
    the way in (ROM page, import started, done) into two people. Start playing opens the page again, linked. That event is the first day of who
    comes back, also for those who never start.
  - **A linked event brings its own address** (`$ip` 0.0.0.0) and `$geoip_disable`: PostHog takes the request's address only when an event has none, and would keep
    it. Its project setting that discards addresses is on as well.
  - **A `milestone` is sent for what is passed while playing:** a loaded save is where it starts from, and steps passed at once are one event, the furthest.
- **The app holds no host name;** the manifest, worker and DSN are origin-relative or come from the build.

## Deployment

- **Static hosting** (Vercel): the game at `play.opensinnoh.com`, the landing page at `opensinnoh.com` as
  its own project.
- **PWA:** the service worker precaches the build's file list with a content hash; navigation and built
  files are cache-first from the session's build, so a deploy cannot take a running session's chunks away.
  A new version waits (no `skipWaiting`) until the player restarts from a toast or Options › Data. Chunk
  loads retry once, then offer a reload.
- **No Content-Security-Policy yet.** A report-only one was tried on production builds of the game and the site (Chromium:
  import, workers, wasm, an installed mod's files, the service worker) and is clean with `script-src 'self'
  'wasm-unsafe-eval'` and a hash per inline script, `style-src 'self' 'unsafe-inline'`, `img-src 'self' blob: data:` and
  `connect-src 'self' blob: data:` (the counts go to our own address). It also needs the error reports' host, which only the
  deployment knows (`VITE_SENTRY_DSN`), hashes that follow the inline scripts at build time, and Safari and Firefox runs.
  With no address to report to it would only write to players' consoles.
- **A start never waits on the network** once the build is cached: only dev builds ask for a dev server's packs
  (`opensinnoh dev` always serves one). A request that never answered held the splash, and a proxy's error page stopped it.
- **An update says before the restart when it needs a ROM again**, or that it converts the kept one: each build's service worker carries its importer
  versions, the running page asks the waiting one and compares them with the stored imports (`update-roms.ts`). It also lists
  the older versions it upgrades, for which nothing is said. Pages up to v0.33.0 only compare one version for each game, so
  they are told the oldest one that is upgraded without a ROM (`announce`): theirs, and they say nothing either.
- **The demo is for development and tests, not production** (owner): the dev server and the browser-test build have
  it, `pnpm build` does not (no files, no button, `?demo` opens the app as usual), and the production service worker
  deletes a demo an earlier version cached. A demo player's save stays in the browser, unused.
- **Where it is built, the demo is static files** (`tools/demo-pack.ts`): an original base pack's folder as it is
  (the pack layout plus `files.json`) under `demo/<hash>/`, read by the same `readPackFolder` as the dev
  server's packs, so there is no server and no second format. The hash of its files names the folder: a new
  demo is a new URL (never stale), and a tab of an older build that asks for the old
  folder gets a 404: the start restarts once into the latest build (a waiting service worker takes over first),
  and a second failure is the "updated" crash with its reload. It is not precached: the service worker
  caches it whole the first time it is played (its file list's request), so the ROM page costs a ROM player
  nothing and the demo then plays offline. Not bundled: the JS stays the same size whatever the demo holds.
  The ROM page offers it under the picker ("Play the demo", `?demo`);
  Options › Data's YOUR GAME goes back.
- **A demo file whose download drops is asked for once more** after a second (`pack-source.ts`): phones lose a request
  now and then, and one lost picture stopped the demo. A second failure is still an error.
- **Install:** an install row appears only while the browser offers one; the manifest has a Continue
  shortcut and screenshots of the ROM page (no ROM content).
- **Phone features** are feature-detected with no fallback: wake lock while playing, haptics on control
  presses, fullscreen where supported.
- **CI** runs on demand: it is too slow to run on every change. It has no ROM, so ROM tests skip there.
