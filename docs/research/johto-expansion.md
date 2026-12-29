# The Johto expansion

A plan for Johto as an optional post-game expansion on top of Platinum: a trip from Sinnoh to New Bark Town, then
Johto's towns, routes, trainers, gyms and wild Pokémon, played with the player's Platinum team and save. It starts
small (New Bark to Violet) and grows a few towns at a time. J1 to J11 are built (see *As built* in §4).

**Framing (owner).** OpenSinnoh is a Platinum engine, and the full Platinum game is the product. HeartGold content,
mods and expansions are optional extras for players who want more post-game. Johto opens after the Hall of Fame,
needs the player's own HeartGold ROM and is off by default, so a player with only Platinum never sees it. The hidden
standalone `heartgold` base (`?heartgold`, docs/research/heartgold-1.md) is not extended. The expansion reuses its
importer and VM work, and §6 lists what the expansion would leave unused.

**Sources.** HGSS names and understanding come from `pret/pokeheartgold` at
`1bb969ba758933a0bc319bbf4017ea0a2ffda588`, local in `reference-projects/pokeheartgold`. As in heartgold-1.md, they are
used for names, offsets and understanding only. **Measured** below means a read-only pass over the HeartGold US 1.0 ROM's
current import (`heartgold-7`, the test cache's full import) and Platinum's (`platinum-115`). Only counts and sizes
were kept.

## 1. Where things stand

- **The `hgss` add-on** (`importer/src/hgss/followers.ts`, `HGSS_VERSION = 'hgss-6'`, `HGSS_MANIFEST`) is an add-on beside
  Platinum. It is `cosmetic` and `addon`, with `dependencies: { platinum: '*' }`. It holds the 566 follower sets, the
  follower talk, and Ethan's and Lyra's sprites. Mods may depend on it (`"hgss": "^1.0.0"`), and the Fogbound Valley
  does. Cosmetic packs may touch only `sprites` and `followers`. Saves ignore them.
- **The hidden `heartgold` base** (`importer/src/hgss/base.ts`, `HEARTGOLD_VERSION = 'heartgold-7'`) imports all 540
  map headers, matrices, chunks, areas, props, sprites, texts and the SDAT. It decodes all 965 script files with
  HeartGold's table (`hgss-commands.json`: 853 opcodes, 522 on shared Platinum op names) and resolves every event's
  script id to its label. It also imports the battle records (species, moves, items, the 738 trainers with the override
  byte in the PID, encounters with morning/day/night variants), the battle art and music, the trainer AI, the menus' data
  and the sounds by role. The game is played as its own base, scoped `main:heartgold`. Its story runs from the bedroom
  to Route 29 (`hg-cp1`), with no story battles yet.
- **The runner already runs both vocabularies.** HeartGold's labels decode at import into IR whose ops are either
  Platinum names (the aliases) or HeartGold-only names (`hg_*`, `menu_item_add`, `choose_starter`). The handler table is
  one map with `hgssHandlers` spread into it (`runner.ts:1109`). Flags, vars, texts, labels and movements in the IR are
  ids (`heartgold:FLAG_*`), so a label of one game cannot write another game's flag by id.
- **What the runner reads by number is not namespaced.** `Runner.source(registry, n)` builds one `sourceIndex → id`
  map per registry. Several other caches do the same, and they all keep the last record with a number:
  - core `field-systems.ts` `bySource` (Platinum's system vars and flags);
  - services `forms.ts` `bySource`;
  - contracts `engineSequence`;
  - world `tiles.ts` (tile behaviour names).

  Others scan the records and keep the first (`world.ts:434` sprites, `field-moves.ts`). Today that is safe only
  because one base owns the numbers. About 76 such sites in 52 files outside the importer read records by number.
- **Assumptions of "the game is HeartGold"** are made per base, from `newGameRecord()`:
  - `Runner.ns` and the checks against it: `baseBank` (`HGSS_BANKS`), the pocket names, and `badgesOf` (`ops.ts`, a
    hard-coded `heartgold:BADGE_*` list);
  - in `hgss-ops.ts`:
    - `` `${r.ns}:MART_COMMON` `` and `` `${r.ns}:ITEM_GRISEOUS_ORB` ``;
    - `newGameRecord().starterBalls`;
    - `.playerSprite` (the friend's sprite);
    - `source('flags', 0x73 / 0x99)`;
    - `source('vars', NATIVE_VARS.PLAYER_STARTER)` (0x4030, also Platinum's starter var);
    - the starter app's bank 190 and the standard message banks;
  - the runner's `NATIVE_VARS` (last talked, script parameters) at every thread start;
  - `battle-music.ts` (a battle is HeartGold's when an id starts `heartgold:`);
  - the decoder's `HEARTGOLD_COMMANDS.ns` and `entryLabel` (`heartgold:` written in);
  - the world's trainer approach label (`NewGame.trainerApproach`).
- **Saves.** `savePackChange` treats every non-cosmetic pack without a `base` as part of the save's identity. A
  non-cosmetic add-on would therefore make every save made without it refuse to load with it.
- **Platinum pieces the trip can use as they are:**
  - the boat (`play_boat_cutscene`, `NewGame.boat`, Canalave's ship);
  - patches into any namespace and label overrides;
  - TypeScript scripts compiled to IR;
  - static encounters;
  - `Zone.altMusic`, camera regions and the party follower (which reads `Zone.follow`, an HGSS header field);
  - `staticEncounters`, `trainers.defeatedFlag` and `approach`;
  - day/night encounter variants;
  - the save rule for mods: add a mod, and remove it once nothing refers to it.

### Measured

| | Count or size |
|---|---|
| Full `heartgold-7` import | 132 MB, 15,058 files: models 86 MB (land 72, buildings 14.5), pack JSON 28 MB, sound 8.1 MB, Pokémon art 3.1 MB, map textures 2.3 MB, title 1.6 MB, UI 2D 1.5 MB (H1's ~113 MB has grown with H3–H4) |
| Johto (header region bit 0) | 341 of 540 zones, 412 chunks, models 51 MB. Kanto's 199 zones add 29 MB of models of their own. |
| New Bark → Route 30, Route 46's gate | 23 zones, 26 chunks, 2.8 MB of models |
| … to Violet, Sprout Tower, Route 32, the Ruins of Alph, Union Cave | 65 zones, 7.7 MB of models |
| Johto content, estimated | models 51, sound ≤ 8, textures 2.3, sprites and trainer art 0.7, JSON ≤ 20 (texts 4.7, labels ~5, chunks 2.5, zones 0.7): about **75–80 MB**, beside Platinum's 162 MB |
| Numbers both games share | species 496 = 496, moves 467 = 467, abilities 123 = 123, cries 493: same numbers. Items: all 446 of Platinum's item numbers mean the same item in HGSS. HGSS adds 69 at 468–536 (Apricorns, Apricorn balls, Johto key items, data cards). **One exception: item 424 `ITEM_HM05` teaches Defog in Platinum and Whirlpool in HGSS.** |
| Numbers each game has its own | zones, trainers, flags (Platinum 4,096, HGSS 2,911), vars, text banks, sequences, sprites, trainer classes, tile behaviours (197 of HGSS's 238 behaviour numbers name a different behaviour in Platinum, for example 0x2C `REFLECTIVE`/`MAGMA`) |
| Already overlapping | the `hgss` add-on's follower sprites are numbered 297–862, and 194 Platinum sprite numbers are ≥ 297: today's first-match scans keep Platinum's |
| Ops J1's zones reach | 815 labels, 5,795 commands, 250 distinct ops: 148 Platinum ops and 102 HGSS-only ops. About 70 of the HGSS-only ops have no handler. Most are on side branches (phone, Apricorn trees, Mom's bank, the photographer). On the path are `trainer_battle`, `encounter_music`, `party_check_for_double`, `direction_signpost`, `wait_signpost`, `name_rival` and `nickname_input`. |
| Trainers | 738. 92 have numbered variants (336 records); 402 have one party only. Leaders' rematch parties (`LEADER_*_2`): six Pokémon at Lv. 48–62. Elite Four `_2`: 58–64. Lance `_2`: 68–75. Silver's last teams (`RIVAL_SILVER_19`–`21`, by starter): 55–60. 68 trainers have a variant at Lv. 45 or more. |
| The first slice's trainers | Route 29: none. Route 30: Joey (4), Mikey (2/4), Don (3/3). The first rival battle is in Cherrygrove (`TRAINER_PASSERBY_BOY`, Lv. 5, by starter). Falkner: 9/13. |
| Blackout spawns | none of HeartGold's 540 zones has `Zone.blackOut` yet |

## 2. The target

A player who has entered the Hall of Fame and added their HeartGold ROM (which turns on **Johto**; Options › Data) talks
to a sailor at Canalave's harbour and sails to New Bark Town. Professor Elm welcomes a trainer from Sinnoh and gives a
Johto partner. The player then walks Johto's routes with their own team, among Johto's NPCs, wild Pokémon by time of day,
and trainers at post-game strength. They earn Johto's badges beside Sinnoh's eight, and can sail home at any time. The
save stays one Platinum save. Turning Johto off works while nothing in the save refers to it.

What stays the same:
- Platinum's battle scene, menus, bag, PC, Pokédex, Pokétch, options and saves.
- The 30 Hz tick, the seeded streams and replays.
- Nothing from either ROM is committed: the expansion names ROM content by id only.

A player with only Platinum sees no Johto row, no sailor and no change.

## 3. Decisions (recommendation first)

1. **Packaging: the `hgss` add-on grows into Johto's content, and a bundled `johto` expansion wires it into Platinum.**
   - **The add-on (ROM-derived, imported from the player's ROM)** holds Johto's 341 zones with their chunks, models,
     areas, props, cameras, lights, weathers and tile behaviours. It also holds:
     - the decoded labels and movements;
     - texts and text banks;
     - flags and vars;
     - trainers and trainer classes, with HGSS's trainer sprites for the classes Platinum lacks;
     - encounters, marts and the HGSS-only items with their icons;
     - Johto's music, with the banks and wave archives it uses;
     - the badges;
     - a script profile (decision 3).

     All of it is in the `hgss:` namespace (`hgss:MAP_NEW_BARK`, `hgss:scr_seq_T20_000`, `hgss:FLAG_*`), next to the
     follower sets that are there now. Records that name a species, move, ability or shared item name Platinum's
     record (`platinum:SPECIES_CHIKORITA`), as the follower import already does by dex number.
   - **The `johto` pack (original, bundled like the Fogbound Valley)** has base `platinum` and depends on
     `"hgss": "^1.1.0"`. It holds:
     - the entrance and the return;
     - the story glue in TypeScript (decision 6), with its own English texts;
     - patches (the sailor objects, the frontier blockers);
     - label overrides of the HGSS scenes it rewrites;
     - the difficulty records (decision 5);
     - its own flags and vars.
   - **All of Johto at once, Kanto left out.** One import holds all of Johto (about 75–80 MB), so the import version
     changes when formats change, not with every milestone that opens more maps. The open part grows through the
     expansion's own data (decision 9). Warps into Kanto zones are dropped and listed in the import report.
   - **Versions.** The add-on becomes 1.1.0 (a minor bump adds records, so mods on `^1.0.0` keep working) with
     `HGSS_VERSION = 'hgss-8'` (hgss-7 went to the groundwork's sprite numbers). The add-on stops being `cosmetic`. **The save rule then treats add-ons as mods:**
     - an add-on can be added to a save;
     - it can be removed when nothing in the save refers to it;
     - it can update within its major version.

     A follower-only player keeps their progress whether the add-on is on or off. A save standing in Johto, or holding
     a Pokémon caught there or an Apricorn ball, keeps the add-on, and the refusal says where.
   - **Load cost.** The add-on's records load with Platinum even when Johto is off: about 15–20 MB more JSON beside
     Platinum's 22 MB. Measure the boot in J1 and give it a budget. Only if the budget fails, load the add-on's labels
     per zone. The import checks for about 120 MB of free space instead of the follower pack's small need.
   - **Reuse, don't fork.** `importHeartGold` is one 700-line function. J1 splits its field, script, text, sound and
     trainer parts into functions that take a context: the namespace, the zones to keep, and whose species, move, item
     and ability names to use. `importHeartGold` (namespace `heartgold`, all zones, its own battle data) and the add-on
     (namespace `hgss`, Johto, Platinum's battle data) then call the same code. `HgssNames` and the HGSS command table
     take the namespace (`hgssCommands('hgss')`) instead of writing `heartgold:` in.
   - **SoulSilver.** HeartGold only, as the add-on is today. SoulSilver content waits until its tables and encounter
     archive are measured, under the same ids. A German Platinum with the US HeartGold shows Johto in English.

2. **Numbers belong to a namespace.** `sourceIndex` becomes unique per registry *and namespace*. The loader refuses two
   records of one namespace with the same number, and every lookup by number names its namespace:
   - **For a running script:** its profile's namespace (decision 3).
   - **For a chunk's tile behaviours, a zone's sprites and a trainer's defeated flag:** the record's own namespace.
   - **For the engine's systems:** the base's namespace (Platinum's repel steps, Vs. Seeker, system flags and engine
     sounds).
   - **Species, moves, abilities and items** are one shared numbering. An HGSS label's species, move, ability or item
     number resolves in the base's namespace. The 69 HGSS-only items keep their numbers (468–536, no clash) as `hgss:`
     records in that shared space.
   - **HM05** is the one clash: HGSS's Whirlpool HM is a separate `hgss:` item, which the import puts where the HGSS
     scripts give item 424. It is not reachable before Mahogany.

   This is J1's first piece of work: one helper in core (`bySource(registries, kind, n, ns)`) replaces the ~76 sites.
   The proof is that every Platinum replay passes with the Johto content loaded. Without this rule, the add-on's
   records silently change Platinum's lookups: the tile behaviour map would rename Sinnoh's tiles, and the field
   systems would find HGSS vars. The same rule removes today's sprite-number overlap.

3. **One runner. The game-specific parts come from a script profile per namespace, not from the base.** A new
   registry, `scriptGames`, holds one record per game whose scripts the packs carry (`platinum:GAME`, `hgss:GAME`; the
   hidden base's `heartgold:GAME`). A record lists:
   - the command table (`heartgold`) and the game version `get_game_version` answers (HeartGold's, so the scripts take
     HeartGold's branches);
   - the badges in number order;
   - the text bank map (`HGSS_BANKS`, today a vm constant) and the pocket names bank;
   - the native vars and the trainer flag base;
   - the trainer approach label, the hidden and visible item scripts and the tile behaviour scripts;
   - the friend sprites (Ethan and Lyra) and the starter balls;
   - the standard message banks;
   - the mart ids.

   The runner keeps the profile per context:
   - a label of a game's namespace runs with that game's profile;
   - a mod's own label runs with the profile of the zone its thread started in.

   So the Canalave sailor's script runs as Platinum and Elm's rewritten scene as HGSS. Every `ns === 'heartgold'` and
   every `newGameRecord()` read in the VM becomes a profile read. The HGSS rival name gets its own slot (decision 7).
   The HGSS starter goes to `hgss:VAR_PLAYER_STARTER`, never to Platinum's 0x4030. The TypeScript builder gives a mod
   that depends on `hgss` the HGSS-only op methods too (their names never clash with Platinum's). Coverage and
   `classify` report per namespace. The hidden base keeps working through `heartgold:GAME`. This is the same work
   heartgold-1.md filed as "per base", done per namespace.

4. **The entrance: Canalave's harbour, after the Hall of Fame.**
   - **Trigger:** `platinum:FLAG_GAME_COMPLETED`, set when the player enters the Hall of Fame (the game's clear sets
     it). It is the earliest point where the player has a post-game team, and Platinum's story is untouched.
   - **Place:** a sailor patched onto Canalave's dock (a high local id, a hide flag cleared by the trigger). Canalave
     already has Eldritch's harbour, the ship prop and `play_boat_cutscene`, so the departure reuses the Iron Island
     boat's scene and the trip ends with a warp to New Bark.
   - **Arrival:** a sailor and a mooring on New Bark's east shore, the town's sea edge. J1's ROM test checks that the
     tiles are walkable. A `hideFlag` sailor and a coord event are the only additions. No chunk or collision is edited.
   - **Return:** the New Bark sailor takes the player back to Canalave at any time, which also leaves the save in
     Sinnoh.
   - Snowpoint's harbour was the alternative. It is the post-game ferry to the Fight Area, but further from the story
     and a worse fit for "Johto lies to the south-west".

5. **Difficulty: Johto's own post-game teams where HGSS has them, fixed level bands for the rest.**
   - **The problem.** The player arrives with a team at Lv. 50–60 or more. Johto's story trainers are 2–41 (Falkner
     9/13, Clair 38–41), and its wild Pokémon start at 2.
   - **HGSS rematch parties only.** These are ROM-authored six-Pokémon teams: leaders 48–62, Elite Four 58–64, Lance
     68–75, Silver's last teams 55–60, and 68 route trainers at 45 or more. They cover the headliners, but 402 of the 738
     trainers have one party only, so most routes would stay at Lv. 2–30.
   - **Scaling to the party.** This reacts to over-training and punishes it. The DS never does it, the levels move
     under the player, and replays and tests depend on the party.
   - **Recommended: both, kept as data.** A `levelRules` record in the `johto` pack holds two things:
     - a **party swap** list: every Johto leader to their `_2` party; the Elite Four and Lance to `_2` (the League,
       later); every Silver battle to `RIVAL_SILVER_19`–`21` by the rival's starter; the first rival (`PASSERBY_BOY*`)
       to the same. Each trainer with a variant at the band or above uses the highest one at or below the band.
     - **fixed bands** by Johto badges: trainers about Lv. 45 at New Bark, about +2 a badge, up to 60. Wild Pokémon run
       a few levels below the trainers. A party with no swap is raised to the band.

     How the rules apply:
     - **Trainers.** A raised Pokémon keeps its species and held item. Its moves come from the level-up learnset at the
       new level, as `wildMon` does, unless the trainer has set moves, which are kept.
     - **Wild Pokémon.** A wild Pokémon keeps the table's species and rates and the slot's spread above the band.
     - **Rewards.** Prize money and experience follow the levels as they are.

     The bands do not look at the party, so a replay, a test or a guide reads the same numbers for every player. One
     record holds every number, so the owner can tune them after play-testing. An option for the original levels (a
     "tour" for players who want it) is one more record, later.
   - **Introduced in J1** (Route 30's trainers and the wild Pokémon are the first test). The first leader is tuned in J3.

6. **The story: keep Johto's world, rewrite only the scenes that assume a new trainer from New Bark.** The player is
   Lucas or Dawn, the Sinnoh champion, with a team. HGSS's scripts assume Ethan or Lyra leaving home with Mom, Elm's
   first Pokémon, Oak's Pokédex and the Pokégear.
   - **The arrival sets the HGSS intro as done.** An init label of the expansion sets the `hgss:` flags and vars of a
     new game that has finished the bedroom, Mom, the Pokégear and Lyra's catching demonstration. It runs once, on the
     first arrival. The map scripts then never start the new-trainer scenes, and every other ROM script runs as
     decoded. The list is checked against the decomp's scripts (T20, R29, T21) and tested by walking every J1 zone
     without a stuck scene.
   - **Glue written as `johto` labels or overrides of `hgss:` labels, in TypeScript.** Messages are counted per scene;
     the total is in the milestones.

     | Scene | What it becomes | Writing |
     |---|---|---|
     | Canalave: the sailor | Elm of New Bark asked Professor Rowan for a seasoned trainer, and a boat leaves for Johto | ~8 messages |
     | New Bark: arrival, the sailor, the trip home | landing, a first look at the town, the trip home on demand | ~10 |
     | Elm's lab (first visit) | Elm meets the champion from Sinnoh and gives a Johto partner, as HGSS's `choose_starter` (one of three; the party or the PC), then asks for the errand to Mr. Pokémon | ~20 |
     | The player's house in HGSS (Mom) | a neighbour's house: Mom's labels give a few kind lines (no Pokégear, running shoes, bank or naming) | ~8 |
     | The friend (Lyra or Ethan, by the player's gender as HGSS does) | kept, with the first greeting rewritten | ~6 |
     | Mr. Pokémon and Oak (J2) | Oak knows the champion from Sinnoh and gives no Pokédex. The Mystery Egg is kept. | ~15 |
     | Elm's phone calls (J2) | HGSS's forced calls are phone scripts in C, not field scripts. They become short scenes: an aide meets the player, or the Pokétch rings and the message shows | ~10 per call |
     | The police in the lab, naming the rival (J2) | kept, with the name in its own slot | 0 |
     | Gym leaders, the rival | kept. The ROM's texts of the `_2` parties are used where the swap changes the party | 0–4 each |
     | The trip's end (the League, later) | the League's own scenes, plus a short close in Sinnoh | ~10 |

     That is about 50 new messages in J1, about 35 in J2, then a few per milestone, in English (one language per mod).
   - **Skipped:** Oak's intro, the bedroom, Mom's gifts, the Pokégear gift, the Pokédex gift, the catching
     demonstration, and naming the player.

7. **Badges, HMs and the player's identity.**
   - **Badges.** Johto's badges are `hgss:BADGE_*` in `state.badges`, beside Platinum's eight (the field is a list of
     ids). Counting is per namespace:
     - Johto's marts (their `minBadges`) and `count_badges_acquired` in an HGSS label count Johto's;
     - Platinum's marts, the title's save summary, the trainer card's front, the TV and the frontier count Platinum's.

     The card gets a Johto page, using the 16-slot layout the hidden base already draws.
   - **HMs.** The engine has no disobedience, and none is added. In Johto zones, field moves follow HGSS's rule: each
     HM needs its Johto badge, through the HGSS field-move scripts and obstacle sprites. This keeps HGSS's story gates
     (Ilex Forest's tree, Whirlpool, Waterfall) in place for a champion who could Cut, Surf and Climb from Sinnoh.
     Platinum's Fly still works from Johto's outdoor zones and flies home to Sinnoh (Platinum's map has no Johto). The
     only way into Johto is the boat. These rules land with the first obstacle (J4).
   - **Names.** HGSS's `name_rival` and its rival buffers write a namespaced name slot (`state.names` gets an `extra`
     map keyed `hgss:rival`), never Platinum's rival (Barry).

8. **Systems: what Johto needs, and when.**
   - **Pokégear: not in the first slices.** The Pokétch stays the device. HGSS's card and phone registration ops are
     already real (`GameState.pokegear`) and stay so: the registrations are kept, nothing opens. Story calls become
     scenes (decision 6). Phone rematches, the radio (which changes encounter rates and Unown's station) and the map
     card come later, if ever. Johto's rematch strength already comes from decision 5.
   - **Followers:** yes, as they are. The party follower reads Johto's `Zone.follow` from its headers, and the add-on's
     sets are there. HGSS's follower talk with its map sections comes later, as cosmetic polish.
   - **Day and night encounters:** yes, as they are. H3 imported morning as `land` and day and night as `variants`,
     which the field reads by period. The clock periods match. The radio and swarm slots stay unused.
   - **Apricorns:** J4, with Kurt (the box, the trees refreshed daily, the seven balls' catch rules in `catch.ts`).
   - **Battles:** Platinum's battle scene and UI. Johto's music by class and zone: `battle-music.ts`'s HeartGold tables,
     chosen by the trainer's namespace or the zone's for wild battles instead of an id prefix. Backdrops: Platinum's
     backdrop of the same name first (18 of 23 names match), HGSS's own art later (cosmetic). Trainer AI: Platinum's
     interpreter, with `itemAi: 'heartgold'` for `hgss:` trainers.
   - **Pokédex:** Platinum's national Pokédex records Johto's Pokémon. There is no Johto order and no area map.
     HGSS's dex ops (Oak's and Elm's ratings) read Platinum's Pokédex.
   - **Bag:** Platinum's bag and pockets (the same eight). HGSS-only items are `hgss:` items with their icons. Key items
     that only drive HGSS scripts (the Mystery Egg, the SquirtBottle) work as items.
   - **Blackout:** Johto's Pokémon Centers get `Zone.blackOut` spawns from HGSS's heal table, a new import. Before the
     first Johto Center, a blackout returns to the last one in Sinnoh.
   - **The rest is the player's:** money, the PC, the Day Care, repels, the Poké Radar, the Vs. Seeker (no Johto
     rematches) and the step counters stay Platinum's. Sinnoh-only items say they can't be used (the Explorer Kit
     outside Sinnoh's namespace).

9. **The open part of Johto is data.** Johto's overworld is one matrix, so walking does not stop where a milestone
   stops. The `johto` pack places blockers at the edge of what is open: an NPC or a coord event with one line ("the road
   ahead is closed for now"). Each milestone moves them. Fly cannot reach Johto, so nothing else leaks. A save in a zone
   a later version opens loads as usual.

10. **On with the ROM, invisible in play without it.** Adding HeartGold on the ROM page or in Options turns Johto on
    (docs/decisions.md, First run); a player who added it before that keeps it off until they turn it on.
    The `johto` row in Options › Data is always there, muted with what it needs until the `hgss` add-on is imported, as the
    Fogbound Valley's. A Platinum-only
    player sees nothing in the game; the ROM page offers it. The sailor appears only after the
    Hall of Fame and only with Johto on. Turning Johto off follows
    the mod rules: refused while the save stands in Johto, and the refusal says where (`opens` in its `pack.json`: Johto's maps
    are the add-on's, which stays). CONTINUE refuses such a save too while Johto is off. What the player carries from Johto is
    the add-on's and stays usable. Back in Sinnoh, a last Pokémon Center or lift of Johto goes back to Sinnoh's.

## 4. Milestones

Build order, smallest playable first. Each lands on its own; sizes are rough working days.

**Tests for all of them:**
- **ROM tests** need both ROMs. They read `OPENSINNOH_NDS_ROM` and `OPENSINNOH_HGSS_ROM` and skip without either.
- **One shared import per run.** `johtoSlice()` (a new `tests/johto-rom.ts`) makes the add-on import once per run,
  cached in `.opensinnoh-cache/tests-hgss/` and keyed by the HGSS SHA-1, `HGSS_VERSION` and the importer's sources.
  The slice holds the milestone's zones; `romSlice()` gives Platinum's.
- **Where the replays start.** They start from Platinum's post-game anchor (cp24's end, or a placed start with
  `FLAG_GAME_COMPLETED`) at Canalave, and live in `tests/johto-replays/jN-*.replay`.
- **Browser specs** call `seedRomImport(page)` and a new `seedHgssAddon(page)`.
- **Without a ROM:** a fixture add-on written by our writers in the test, numbered over the fixture's own records,
  covers the namespace rules.

### J1. To New Bark and Cherrygrove (large, ~15 days, two merges)

**Merge 1, the groundwork (no visible change):**
- decisions 2 and 3: numbers per namespace and script profiles;
- decision 1's importer split and the `hgss` content import (Johto, `hgss-8`);
- the save rule for add-ons.

*As built (the groundwork's first part: decisions 2 and 3 and the save rule; the importer split and the `hgss` content
import came with merge 2, below):*
- **Numbers.** Core `bySource(records, n, ns, archive?)` and `bySharedSource(records, n)` replace every lookup by
  number. Each lookup names its namespace:
  - the runner: the running label's game;
  - a zone's sprite vars, a matrix's tile behaviours and a trainer's defeated flag: the record's game;
  - the engine's systems, sounds, menus and journal: the base's.

  The loader builds every index once (`checkNumbers`), so a duplicate fails at load, naming both records. Field effects,
  battle animations and props are left out: their numbers repeat by design (the footprints share a renderer; HeartGold
  numbers its outdoor and room props apart). Types, natures and growth rates join the shared numbering.
- **The add-on had duplicates of its own.** Each follower's shiny sprite had the plain one's number (the mmodel
  member). Now the shiny one has no number, so the add-on loads under the rule. That changes the add-on's output, so it
  is `hgss-7`: players add their HGSS ROM again, as on every earlier bump. A stored `hgss-6` import is not loaded.
- **The overlap the plan found is gone.** With Platinum and the add-on loaded together, Platinum's sprite numbers name
  Platinum's sprites, whichever pack's records come first (`tests/integration/numbers.rom.test.ts`). A second latent
  case turned up in the fixture: `VAR_TRAINER_0`/`_1` and `VAR_0x8004`/`_5` shared numbers, so lookups by name and by
  number reached different vars. The aliases are gone.
- **Profiles are code, not records** (contracts `SCRIPT_GAMES`: `platinum`, `fixture`, `demo`, `heartgold`). They are
  constants the engine knows, so the importers' output and the players' imports stay as they were. A profile names its
  game's new game record for what is imported: the trainer approach label, the starter balls and the friend's sprite.
  The `hgss` profile and its own record come with the content import.
- **Not in profiles.** The standard message banks and the starter app's bank are HGSS-only constants in `hgss-ops.ts`,
  read in the running game's namespace. The player's own systems stay the base's: the bag's pockets, game records, the
  Poké Ball and items.
- **One change in the hidden base:** `get_game_version` now answers HeartGold's version (7), where it answered
  Platinum's.
- **The save rule:** `savePackChange` treats a non-cosmetic add-on as a mod. The `hgss` add-on stays cosmetic until its
  content import, so saves do not change yet.

**Merge 2, the trip:**
- the `johto` pack, the sailors both ways, and the arrival's state;
- Elm's welcome and partner;
- New Bark (with the lab and houses), Route 29, Route 46's gate, Cherrygrove (Center, Mart, houses) and Route 30
  (houses, but not Mr. Pokémon's, which is blocked).

**The ops on the path**, shared with the hidden base's unfinished `hg-cp2`:
- `trainer_battle`, `encounter_music` and `party_check_for_double` (trainer sight and the approach script on the HGSS
  profile);
- the route signposts `direction_signpost` and `wait_signpost`.

**Data:**
- `levelRules` (decision 5) on Route 30's three trainers and the wild Pokémon;
- Johto's Center blackout spawns;
- the HGSS trainer sprites the slice needs;
- Johto's music in its zones.

**Risks:**
- A missed bare number lookup misbehaves silently. Mitigation: the helper fails on a lookup with no namespace, and the
  Platinum suite runs with the content loaded.
- The HGSS intro state list misses a flag and a new-trainer scene starts. Mitigation: walk every J1 zone in a replay.
- Two SDATs in one audio host (players, wave archives).
- The add-on import's time and size in the browser.
- New Bark's shore tiles for the sailor.

**Done when:**
- **Fixture tests:** a colliding number resolves per namespace for flags, vars, text banks, tile behaviours and
  sprites; a label runs with its profile and a mod label with its zone's; the save rule adds and removes a content
  add-on; a fixture trainer is swapped and raised by `levelRules`, and a wild Pokémon is raised with learnset moves.
- **Platinum is unaffected:** every Platinum system replay and cp1–24 pass with the `hgss` content loaded (ROM, both
  ROMs).
- **The trip as replays:**
  - `j1-trip`: Canalave sailor, the boat, the arrival, Elm's partner, Route 29 at morning and at night (the encounter
    species follow the period), Cherrygrove's Center and Mart (Johto stock, `minBadges` 0), Route 30's three trainers
    beaten at band levels with Johto's battle music, and the sail home;
  - with a save round trip and on seeds 1–3;
  - `j1-blackout`: a blackout on Route 30 returns to Cherrygrove.
- **No dead ends:** a sweep loads every J1 zone and talks to every object, with no thrown error and no stuck scene.
  Coverage lists the HGSS-only ops reached (logged, counted).
- **Saves:** a Platinum save without Johto loads with it. A save in Sinnoh loads without it. A save in New Bark refuses,
  naming the zone.
- **Browser:** `johto.rom.spec.ts` turns Johto on over a post-game save, sails, walks into Cherrygrove, saves, reloads
  and continues, on desktop and phone. Without the add-on, the DATA row is absent.
- **Boot:** the boot time with the add-on is measured and given a budget (`pnpm perf`).

*As built (merge 2, the trip):*
- **The importer split.** `importHeartGold`'s field, scripts and texts are `hgss/field.ts` and `texts.ts`, taking the
  namespace (`hgssCommands(ns)`), the zones to keep, the backdrop and music by zone; the marts and the eyes-meet music
  are shared functions. The hidden base's import is unchanged by hash (the slice and the full import, before and after;
  `tools/hash-imports.ts`); Platinum's importer is untouched (`platinum-117` stays).
- **The add-on's content** (`hgss-8`, 1.1.0, not cosmetic; `hgss/content.ts`): Johto's 341 zones, every script and
  text, flags and vars, the trainers, encounters, marts, the 69 HGSS-only items and the sound archive (no cries), in
  `hgss:`; species, moves and shared items are Platinum's by number. Backdrops are Platinum's of the same BattleBg
  number. Blackout spawns from sSpawnMaps (the Pokémon Centers; not Mom's house), with HeartGold's recover script. The
  `hgss` profile's tables are a `gameTables` record (`hgss:GAME`): the trainer approach, Elm's starter balls, the
  friend's sprites. Follower and player sprites lost their numbers (the add-on's sprite numbers are object sprite ids).
- **Size and boot.** 20.8 MB of JSON and 64.6 MB of assets (Node import 28 s). With Johto off the add-on still loads:
  its records add 78 ms of parsing and 106 ms of loading headless; the app's boot to a ready game went from 1.9 s to
  2.6 s with it and Johto on (desktop, dev server). Budget (docs/performance.md): JSON ≤ 24 MB, assets ≤ 72 MB, boot
  ≤ 4 s more; checked by tests/browser/johto.rom.spec.ts. The labels are not split per zone.
- **The engine.** The ops on the path (decision 8's list, plus `trainer_tips`, `load_phone_dat` answering no phone
  contact, the Ecruteak candle ops as no-ops outside its gym, `hg_cmd_729` answering no follower); HeartGold's following
  Pokémon (object 253) is no map object of ours (`ScriptGame.partnerObject`); battle music by the game of the class or
  the zone; `levelRules` (contracts `levelledTrainers`, `levelledTable`); the default blackout spawn is the base's, an
  add-on's Center is a blackout target (Teleport lands inside it); door sounds by the prop's game; marts count their
  own game's badges; the save info's words are the base's; the engine op `opensinnoh_run_label`;
  `play_boat_cutscene`'s map takes a ref.
- **The `johto` pack** (packs/johto, 0.1.0): 36 messages (about 50 message boxes) of its own; the Canalave sailor (beside
  Eldritch, shown once `FLAG_GAME_COMPLETED` is set by a wrapper of Canalave's transition script), the boat to New Bark's
  east shore and back, the arrival (`Arrive_SetStory`: HeartGold's new game script, then the start menu's unlocks, the
  Pokégear, Mom's, the town's and Elm's first scenes as done), Elm's welcome and partner (one of three at Lv. 45, by a
  YES/NO each; party only: with a full party he keeps it until there is room), the friend's and the neighbour's lines,
  and the edges (Route 30 north, the Route 46 gatehouse, a note on Mr. Pokémon's door). `levelRules`: 45, +2 a Johto
  badge to 60, wild 5 below.
- **Choices the plan left open.** Route 30's battle demonstration (for a new trainer) is set as over on arrival, so
  Joey stands on the road and the three trainers are J1's; HeartGold opens it after Mr. Pokémon. Cherrygrove's guide and
  the Apricorn Box scene play as decoded. No HGSS-only builder methods were needed: the glue uses Platinum's ops (the
  partner by `give_pokemon`, not `choose_starter`'s level-5 window). `hgss:` trainers use Platinum's trainer AI (one
  `aiScripts` record; HeartGold's item routine waits). Item 424 stays Platinum's HM05.
- **Tests.** `tests/integration/johto-trip.rom.test.ts` (both ROMs): `j1-trip` (the sailor, the boat, Elm's partner,
  Route 29 by morning and night, Cherrygrove's guide, Center and mart, Route 30's three trainers at the band with
  Johto's music, the edge, the boat home) and `j1-blackout`, twice on seeds 1–3 with save round trips; the talk sweep
  (every person and sign of J1's zones runs to its end); the saves; the text in the ROM font; no load without the add-on.
  The stub allowlist: `battle:wild-flee` (the walks' fleeing encounters), `cmd:mystery_gift`, `cmd:nop_var490` and
  `cmd:hg_cmd_599` (the Center's wireless corner and Mystery Gift deliveryman), `cmd:mom_gift_check` (the mart's check
  for Mom's gifts). `OPENSINNOH_WITH_JOHTO=1` plays every Platinum ROM test with the add-on and the expansion loaded
  (tests/rom.ts `romPacks`). `tests/browser/johto.rom.spec.ts` (desktop, phone). `seedHgssAddon` seeds the cached
  add-on import.

### J2. Elm's errand, to Violet City (medium–large, ~10 days)

**Scope:**
- Mr. Pokémon's house, with Oak rewritten and the Mystery Egg (an `hgss:` item);
- Elm's forced calls rewritten as scenes;
- the rival's theft, the police and naming the rival (the namespaced name);
- the Cherrygrove rival battle on Silver's swapped party by starter;
- Route 31 (Wade), Dark Cave's Route 31 room;
- Violet City (Center, Mart, the school, houses) and Sprout Tower (the sages raised, Li, TM70).

**Risks:**
- The rival's party follows `hgss:VAR_PLAYER_STARTER`, so the partner choice in J1 must be right.
- Dark Cave's darkness: the HGSS flash radius on Platinum's darkness.

**Done when:**
- `j2-errand`: from J1's end to Sprout Tower's top, with the rival battle won and lost (a blackout case), the rival's
  name shown in an HGSS text and Barry's name unchanged in a Platinum text;
- a sweep of the J2 zones;
- the browser spec extended to Violet.

*As built:*
- **The errand plays HeartGold's scenes** (Mr. Pokémon, the Cherrygrove rival, the police and the naming, the friend in
  Violet's gatehouse, Sprout Tower with the rival and Elder Li); the `johto` pack (0.2.0, 14 more messages) replaces
  Oak's part (he meets a Champion, whose Pokédex he only admires: no Pokédex, no radio card, no phone number, no black
  screen between), Elm's calls (they ring the Pokétch) and the errand's close (no catching lesson on Route 29, no call
  from Mom). The Mystery Egg is `hgss:ITEM_MYSTERY_EGG`, given and handed to Elm as decoded. The friend walks on when the
  player already has Sinnoh's Vs. Recorder.
- **The story's var** `johto:VAR_JOHTO` goes on: 2 a partner from a 0.1.0 save, 3 the errand, 4 the errand done. A save
  at 2 gets Elm's call in New Bark or on Routes 29 and 30 or in Cherrygrove and moves to 3; a save at 1 (Elm keeps the
  partner) gets the errand with the partner, and Mr. Pokémon is away until then.
- **The rival** is named in `names.extra['hgss:rival']`; `buffer_rival_name` in a HeartGold script reads it and throws
  when it is not there yet. The naming screen asks in HeartGold's words and draws no face (Barry's is the base's). Route
  30's north end opens only when the errand is done, so he always has a name before Sprout Tower.
- **The rival battle** may be lost, as in HeartGold: the party is healed and the scene goes on. (The plan expected a
  blackout; the tower's sages and Li do black out.) His party by `VAR_PLAYER_STARTER` is `SILVER_19`–`_21`, whose best
  comes **down** to the band too: a swapped party stands at the band either way. Wade is `WADE_2`.
- **Edges now:** the Route 46 gatehouse, Violet's south (Route 32), the Route 36 gatehouse, Dark Cave's way to Route 45
  (by Surf), and a note on Violet Gym's door (its warp moved off the door, so the others keep their numbers). Dark
  Cave's way to Route 46 is behind Rock Smash and Strength objects, which wait for J4's field moves.
- **Dark Cave** has Platinum's `DARK_FLASH` weather by a patch: HeartGold's weather effects are not read. Flash lights it
  as in Sinnoh, by Platinum's rule (decision 7's Johto rule comes with J4).
- **Engine:** `name_rival`; `trainer_battle` with its may-be-lost operand; `unused_06_a` (a person's coordinates, for
  the police scene); `walk_on_spot_slower_*`; the base's trainer class names in the Center's trainer appearances;
  `anim_apricorn_tree` (no tree bears anything until J4, `apricorn:trees`, so its script says so).
- **Tests.** `tests/integration/johto-errand.rom.test.ts`: `j2-errand` (from `j1-trip`'s end) and `j2-rival-lost`, twice
  on seeds 1–3 with save round trips; the rival's parties; Barry's name in Platinum's text; three J1 saves going on
  into J2, one through the whole errand; the gatehouse with a Vs. Recorder; Dark Cave; the talk sweep over J1's and J2's
  zones after the errand. The stubs on the path are J1's. The browser spec adds the naming screen, Violet City, Sprout
  Tower and Dark Cave.
- **Left:** the Violet Center's profile corner (`prompt_easy_chat`) and a few of the houses' and Center's side ops are
  logged and counted; the naming screen without a face (HeartGold's icon is not in the add-on).

### J3. Falkner and the first Johto badge (medium, ~8 days)

**Scope:**
- Violet Gym: its elevator and init (`violet_gym_elevator`, `violet_gym_init`), and Falkner on `FALKNER_2` with
  `levelRules` tuned;
- `hgss:BADGE_ZEPHYR` and the trainer card's Johto page;
- Elm's aide and the Togepi egg (`give_togepi_egg`, Platinum's eggs);
- Route 32 to the Pokémon Center;
- the Ruins of Alph exterior (no puzzles).

**Done when:**
- `j3-falkner`: the gym's trainers, the badge in `state.badges` beside Platinum's, the Platinum card still showing eight,
  Johto's mart stock changing with the badge, the egg hatching in the party;
- a browser spec of the card's Johto page in both drawings.

*As built* (the `johto` pack at 0.3.0; no import version moved, so nobody imports again):
- **Violet Gym** plays as decoded. Its elevator is Platinum's platform lift (`platform-lift.ts`, lift 9: 16 units a tick,
  always down on arrival); HeartGold's Gym guide stands on the plate until Sprout Tower is climbed. Falkner is
  `FALKNER_2`, his best 5 above the band (`levelRules.above`: 50 with no Johto badge); Abe and Rod stand at it. TM51
  comes by the scene.
- **The badge** is `hgss:BADGE_ZEPHYR` in `state.badges`. The card's badge case opens on Platinum's eight; a button (or
  left and right) turns it to a page of the expansion's (`badgeCases`, the pack's record `johto:BADGES`), there only once
  one of its badges is got. The page is eight named slots; its badges are HeartGold's (since J4: still, where its card turns them).
  The card has one drawing, used with both menu styles. The save info, the title's CONTINUE and the save window count the
  base's badges only (`baseBadgeCount`).
- **The mart** needed nothing new: the common stock follows Johto's badges (4 rows with none, 10 with the first).
- **Elm's calls** outside the Gym are the pack's (they ring the Pokétch); his aide gives the Egg by HeartGold's scene. It
  is Platinum's Egg (`give_togepi_egg`: a Togepi with Extrasensory in its last move) and hatches by Platinum's rules.
  Elm gives the Everstone once the Togepi leads the party: he looks at the party when talked to, since the call
  HeartGold makes at the hatching is not made. An Egg hatched in Johto is no story of Sinnoh's Egg Club on TV.
- **Route 32** plays as decoded: its man lets a trainer with the badge and the Egg pass (Miracle Seed), the Center has the
  Old Rod and the blackout spawn. Liz and Ralph use their third parties. No trainer asks for a phone number.
- **Edges now:** Violet's south and the Gym's note are gone. New: Union Cave's mouth, and in the Ruins of Alph the
  chambers and the hall, the Research Center (its doorstep holds HeartGold's Arceus event, which is replaced), the Route
  36 gatehouse and the cave's back door. Still there: the Route 46 and 36 gatehouses and Dark Cave's far side.
- **Engine:** a following Pokémon a scene sent away is saved as a load brings it back; a door without clips opens with
  its sound and logs `door:no-clip` (Violet Gym's, whose texture animation the importer does not read).
- **Tests.** `tests/integration/johto-falkner.rom.test.ts`: `j3-falkner` (from `j2-errand`'s end), `j3-hatch` and
  `j3-blackout` (Route 32's Center), twice on seeds 1–3 with save round trips; the card; the mart's stock; Falkner's
  levels; J2 saves from Sprout Tower and six other places, and a J1 save through the errand to the badge; the talk sweep
  of J3's zones before and after the badge. The stubs on the path are J1's and `door:no-clip`. The browser spec adds the
  Gym's elevator, Route 32, the Ruins and the card's Johto page in both menu styles.
- **Left:** Elm's call at the hatching. (The badge art and the Gym door's animation came with J4.)

### J4. Azalea and Ilex Forest (large, ~14 days)

**Scope:**
- Union Cave, Route 33, Azalea, the Slowpoke Well (Team Rocket) and the Azalea rival;
- Bugsy's gym (`azalea_gym_*` spinners and switches);
- Kurt and Apricorns (the box, the trees daily on the clock, the seven balls with their catch rules);
- Ilex Forest with Johto's HM rule (decision 7): Cut through HGSS's field-move script and tree sprite, the
  Farfetch'd chase and the shrine.

**Risks:**
- The HGSS facing-tile field moves were never wired, even on the hidden base.
- The spinners use their own movement on the gym tiles.

**Done when:**
- `j4-hive`: from Union Cave to the Hive Badge;
- a catch test per Apricorn ball on the seeded stream;
- a replay where Platinum's Cut does not open Ilex's tree before Johto's badge.

*As built* (the `johto` pack at 0.4.0; one import bump, `hgss-10`: Johto players import HeartGold again, Platinum's
import is unchanged):
- **The way:** Union Cave (its lowest floor waits for Surf), Route 33, Azalea, the
  Slowpoke Well with Proton on his stronger party, the rival by the Ilex gatehouse, the Gym, Ilex Forest and the Route 34
  gatehouse, whose far door is the edge now. The scenes run as decoded; the calls and phone numbers stay out.
- **Azalea Gym** is a gym puzzle of its own (`gyms/azalea.ts`): four Spinarak on ropes, two switches that choose where the
  second room's go, the ropes and switches posed from HeartGold's models. Bugsy, the rival and Proton use their stronger
  parties, Bugsy 5 above the band.
- **Apricorns:** each tree bears one a day (`GameState.apricorns.picked`, cleared at midnight with the berries' clock); the
  box is seven counts, not a bag pocket. Kurt's list is Platinum's list window with HeartGold's words: one kind, then how
  many. He is done the next day. The seven balls' rules are in `catch.ts`; the Friend Ball sets friendship to 200.
  They follow the numbers the DS game uses, its known slips included.
- **HMs** follow decision 7 (`johtoHmBadge`): in Johto's zones the obstacle scripts, the party menu and the water ask for
  Johto's badge. So a Champion no longer surfs in Johto before the Fog Badge (J1 to J3 let Sinnoh's do). Land that only
  water or a Rock Climb reaches, where a J1 to J3 save may stand, keeps Sinnoh's badges (`Zone.sinnohHms`, in the pack's
  patches: twelve places in Violet, Cherrygrove, Dark Cave and the Ruins of Alph). One,
  Dark Cave's floor behind the rocks, is also open to Rock Smash: from there Sinnoh's Surf reaches the strip at the
  shut way to its far side, so look at it again when that way opens. Rock Smash comes with the
  Zephyr Badge, with HeartGold's wild Pokémon and items under the rocks.
- **Ilex Forest:** the Farfetch'd chase, HM01, the tree, the shrine and the lost Kimono Girl play as decoded. The tutor
  teaches Headbutt.
- **Left:** Headbutt on trees in the field; Strength's boulders (they need the Plain Badge, so J5); the shrine's event
  Pokémon (Celebi, the spiky-eared Pichu); Cameron's photo.
- **Tests.** `tests/integration/johto-hive.rom.test.ts`: `j4-hive`, `j4-kurt` and `j4-ilex` (each from the one before),
  twice with save round trips; `j4-cut`; `j4-surf`; a battle per Apricorn ball on the seeded stream; the parties' levels; a J3 save
  going on; the talk sweep before and after. Unit tests: the Gym (`azalea.test.ts`), the balls (`bag.test.ts`), Johto's HM
  rule (`field-moves.test.ts`).

### J5. Goldenrod and the Plain Badge (large, ~14 days)

**Scope:**
- **Route 34:** its trainers, the three sisters' hideout, and the Day Care with its couple;
- **Goldenrod City:** its streets, houses, Center (the blackout spawn), the Department Store with its marts, lift, trade and
  drawing, the Radio Tower's first two floors, the Tunnel's shops and trainers, the train station's hall;
- **Whitney's Gym:** the Plain Badge, TM45, and Strength's boulders with it;
- **Route 35** up to the National Park's gate; its gatehouse's Spearow with the letter for Route 31.

**Decisions:**
1. **Levels** (decision 5): two badges, so trainers stand at 49. Whitney uses `WHITNEY_2`, 5 above it (54), as Falkner and
   Bugsy. Todd, Ian, Gina, Irwin, Arnie and Walt use their third parties, as Liz and Ralph.
2. **The Radio Card** is kept (`GameState.pokegear`), and nothing plays it. The Pokétch stays the device (decision 8), and
   a radio would need its own screen, its shows and their effect on encounters. The quiz stays, since Whitney leaves the
   Tower for her Gym with it. The lines that tell the player to open a Pokégear are rewritten to say so plainly.
   Buena's password needs the radio: she has one line and gives no Blue Card.
3. **The Bike Shop:** the bag's Bicycle is Platinum's own (one item number), so the player never gets a second one. The
   owner sees the bike and asks the player to ride it around town. A trainer without one (a mod's start) gets his.
4. **The Day Care** is the player's one Day Care (decision 8): the couple looks after the same two Pokémon as Solaceon's.
   The friend's introduction stays; the phone numbers and the calls about Eggs do not.
5. **The SquirtBottle** comes with the badge. The tree it is for stands on Route 36, past the edge.
6. **Trades** read HeartGold's own list. Until now a trade in Johto (Violet's Onix) read Platinum's by the same number.
7. **Left out, each behind a closed door with a line:** the National Park and its Bug-Catching Contest, the Pokéathlon
   Dome, the Game Corner (Voltorb Flip is a game of its own) and the Global Terminal (it trades over the internet). The Tunnel's
   studio (dress-up, photos, its Accessory drawing) has a line each. Shut by HeartGold's story itself: the Tunnel's lower
   floor, the Tower above the second floor, the train.

**Risks:**
- Two games' numbers meet again: trades, floor names, Strength's state and boulder sprite.
- Strength opens ways in places that are already open (Union Cave, Dark Cave, the Slowpoke Well).
- The city's many doors: each leads into an open zone, or is closed on purpose.

**Done when:**
- `j5-route34`, `j5-plain` and `j5-route35` go from the Ilex gatehouse to the edge of Route 35, twice on seeds 1 to 3 with
  save round trips;
- Whitney's levels, the marts' stock, the lift, both trades, the Name Rater, the Day Care, the Bike Shop with and without a
  bike, and the Spearow's delivery have a test each;
- a boulder does not move before the Plain Badge and does after it;
- a search on foot and by Surf, with the boulders gone, finds no way past the edges and no place without a way back;
- a J4 save goes on, and the talk sweep passes before and after the badge;
- the browser spec shows the new places.

*As built* (the `johto` pack at 0.5.0; one import bump, `hgss-11`: Johto players import HeartGold again, Platinum's import does
not change; contracts 0.75.0, no save bump):

- **Edges:** the National Park's gate on Route 35 (which also led to the Pokéathlon), Route 36 past the tree Cut opens, the
  Global Terminal's street, the Game Corner's door, and Dark Cave's far side: its boulder moves with the Plain Badge, and
  behind it lies Route 46. The edge at Ilex Forest's north gatehouse is gone.
- **Importer bug found by the walk:** the Game Corner is Kanto by its header, so the add-on drops its zone and the city's
  warp to it. Every later door of the city then led one house too far on the way out. A warp's number now skips the dropped
  ones (`keptWarp`).
- **Numbers of two games:** `init_npc_trade` reads the script's own game's trades (`GameTables.npcTrades`), floor names come
  from HeartGold's menu words (`floorEntry`), Strength's state is one flag and the boulder is known by its sprite number in
  either game. B in a HeartGold menu picks its last entry, as its touch menu does (without it a store clerk asked forever).
- **Day Care:** the two Pokémon stand in the house's yard (`FieldHost.showDaycareMons`). After the friend's scene the
  expansion sets the story var past the phone number's part.
- **Cameron** has one line on the eight maps where he stands; no photo is taken.
- **The walk:** with every tree, rock and boulder gone, no way on foot or by Surf passes an edge, and every place reached on
  foot has a way back.
- **Left:** the National Park and the contest, the Pokéathlon, the Game Corner, the Global Terminal, the Tunnel's studio, the
  radio with Buena's password, Cameron's photos, Sudowoodo (the SquirtBottle waits for Route 36), Headbutt.
- **Tests.** `tests/integration/johto-plain.rom.test.ts`: `j5-route34`, `j5-plain` and `j5-route35` (each from the one before),
  twice with save round trips; Whitney's levels, the counters' stock, both trades, the Day Care's yard, the Bike Shop with a
  bike, the letter, the boulder, the walk, a J4 save going on, the talk sweep before and after. Unit tests: `hgss-ops.test.ts`.

### J6. Ecruteak and the Fog Badge (large, ~12 days)

**Scope:**
- **Route 36:** the strange tree and the SquirtBottle, Floria's Berries, Rock Smash's giver; its gatehouses to Violet and to
  the Ruins of Alph open, so Violet, Route 36, Goldenrod and Azalea make a ring;
- **Route 37** with its trainers, Apricorn trees and Sunny;
- **Ecruteak City:** its houses, Center with Bill, Mart, the Dance Theater with the Team Rocket Grunt and Surf's giver;
- **the Burned Tower:** Eusine, Morty, the rival's battle, and the beasts' release in its basement;
- **Morty's Gym** in the dark with its candles: the Fog Badge, TM30, and Surf in Johto with it;
- **the Barrier Station** to Bell Tower's trail, which opens with the badge as in HeartGold;
- **Raikou and Entei** roaming Johto's routes.

**Decisions:**
1. **Levels** (decision 5): three badges, so trainers stand at 51 and wild Pokémon at 46. Morty uses `MORTY_2`, 5 above (56),
   as the Leaders before him. The rival uses his later party for the same starter. The tree (level 20 in HeartGold) and the beasts
   (40) stand at the wild band, as nothing in Johto is below it.
2. **Roaming without a save bump.** Platinum's roamer code takes a second table: Johto's sixteen routes and two slots. The
   slots are an optional field in the save's roamers, as the Apricorns were, so an old save needs no migration. Routes that are not
   open yet stay in the table: a beast may be there, as it may be on a Sinnoh route the player cannot reach. Without the
   expansion the slots rest. The Pokétch's map and the TV know Sinnoh's roamers only.
3. **HMs:** the bag's Surf and Rock Smash are Platinum's own (one item number), so a player who has one gets a line instead of a second.
4. **The Kimono Girls** dance and talk; their five battles belong to the story after the Radio Tower.
5. **The Gym's darkness** is a map feature as Azalea's threads are. Its candles belong to the visit's state, as the beaten Mediums do.
6. **Bell Tower:** the trail and the ground floor open with the badge; its sage stops everyone without the Rainbow Wing, which is
   HeartGold's own lock. Suicune shows itself in the tower and leaves for Cianwood; it is not caught here.
7. **Shut, each with a line:** the National Park's gate on Route 36, and the gatehouses to Route 38 and Route 42.

**Risks:**
- the ring removes two edges that kept regions apart: every order of visits must hold;
- the tower's story moves people between maps (Morty, the old man at the Gym, Eusine), so an interrupted visit must not lock the Gym;
- the Gym's floor is a fall to the entrance: the way must be walkable in the dark, on a phone too;
- the Fog Badge opens Surf on every Johto map that is already open.

**Done when:**
- `j6-route36`, `j6-tower` and `j6-fog` go from the edge of Route 35 to the Fog Badge, twice on seeds 1 to 3 with save round trips;
- Morty's levels, the Mart's stock, the tree with and without the SquirtBottle, the HM givers with and without the HM, the candles, and the
  beasts' moves, encounter, escape and catch have a test each;
- a search on foot and by Surf finds no way past the edges and no place without a way back;
- a J5 save goes on, and the talk sweep passes before and after the badge;
- the browser spec shows the new places.

*As built* (the `johto` pack at 0.6.0; one import bump, `hgss-12`; contracts 0.78.0, no save bump; Platinum's import does not
change):

- **Edges:** the National Park's gate on Route 36, and the gatehouses' far doors to Route 38 and Route 42. The edges at Violet's
  gatehouse, the Ruins of Alph's north road and Route 35's corner are gone.
- **The beasts:** `roamers.ts` works per region. Both slots are an optional field, so a J5 save loads as it is. A beast's level is
  the wild band when it is released.
- **The Gym:** `gyms/ecruteak.ts` draws a candle at each Medium's feet in a black fog that leaves the characters clear
  (`FeaturesView.clearActors`). The candle is a light as Hearthome's beams are: it shows the floor around her, nothing else does. A beaten Medium's candle goes out for good.
- **HMs:** Rock Smash's giver has HeartGold's own line for a trainer who has it; Surf's giver got one. Floria gives her Berries but not
  the Berry Pots, whose screen is not there. The treasure hunter points at the Pokétch's Dowsing Machine instead of giving one.
- **The old man at the Gym** pushes the player out by a warp to the tile behind the shut door; the city's own scene opens it. So
  a script's warp may arrive on a walled-in tile (a door's or a stair's may still not).
- **Bill** is home in Goldenrod after Ecruteak and gives his Eevee (`give_mon`, by HeartGold's own command). His sister offers no
  phone number.
- **Tests.** `tests/integration/johto-fog.rom.test.ts`: `j6-rest` (a stop at Goldenrod's Center), `j6-route36`,
  `j6-tower` and `j6-fog` (each from the one before), twice with
  save round trips, on seeds 1 to 3 in the soak; Morty's levels, the Mart, the tree, the HM givers, Surf with the badge, the old
  man, Raikou met, fled and caught, Bill's Eevee, a J5 save going on, and the talk sweep before and after the badge. The walk search
  (`tests/johto-walk.ts`) covers all of J1 to J6. `johto.rom.spec.ts` shows the new places.
- **Left:** the National Park, the Kimono Girls' battles and the rival's scene before them (after the Radio Tower), Suicune's chase,
  Bell Tower above the ground floor (the Rainbow Wing), Morty's photo, Cameron's photos.

### J7. Olivine, Cianwood and two badges (large, ~12 days)

**Scope:**
- **Route 38 and Route 39** with their trainers, and Moomoo Farm: the sick Miltank and its Berries, the Seal Case, the milk;
- **Olivine City:** its houses, Center, Mart, café and port, the rival's scene, and the Lighthouse up to Jasmine and Amphy;
- **Route 40 and Route 41** by Surf, with their swimmers;
- **Cianwood City:** its houses, Center and pharmacy with the SecretPotion, Eusine's battle, Chuck's Gym with its winch and
  waterfall: the Storm Badge and TM01, and Fly's giver at the Gym's door;
- **back in Olivine:** Amphy healed, Jasmine's Gym: the Mineral Badge and TM23.

**Decisions:**
1. **Levels** (decision 5): four badges, so trainers stand at 53 and wild Pokémon at 48, two more after the Storm Badge. Chuck
   and Jasmine use their `_2` parties, 5 above. Trainers with rematch parties use a later one, as before.
2. **HMs and gifts a trainer may have from Sinnoh** (Fly, the Seal Case, the Good Rod): the giver has a line instead of a second one.
3. **Fly** stays as decision 7 has it: it flies home to Sinnoh, so the lines that promise Johto's towns are ours.
4. **No phone:** Baoba asks for no number, and does not call about the Safari Zone once Amphy is well.
5. **The winch** is a map feature, as the other Gyms' machines are.
6. **Shut:** the Whirl Islands (their whirlpools need HM05), the road to the Battle Frontier and the Cliff Edge Gate to Route 47
   and the Safari Zone (HeartGold's own man and workmen stand there), the S.S. Aqua (its sailor's own line), Cameron's photos.

**Risks:**
- Jasmine, Amphy, the lift and the Gym share one story var: every order of visits must hold, also Cianwood before the Lighthouse;
- the sea joins Olivine and Cianwood in the open: the search by Surf must find its edges;
- the 4th floor's window is a fall to the balcony outside: nobody may be stranded there.

**Done when:**
- the J7 replays go from Ecruteak to the Mineral Badge, twice on seeds 1 to 3 with save round trips;
- both leaders' levels, the Mart, the pharmacy, Miltank, the winch and the givers with and without their gift have a test each;
- the search on foot and by Surf finds no way past the edges and no place without a way back;
- a J6 save goes on, and the talk sweep passes before and after each badge;
- the browser spec shows the new places.

*As built* (the `johto` pack at 0.7.0; one import bump, `hgss-13`; contracts 0.80.0, no save bump; Platinum's import does not
change):

- **Edges:** none of our own is new, and the one at Ecruteak's west gatehouse is gone. HeartGold's own people hold the ways further: the
  Cliff Edge Gate's workmen, the man before the Battle Frontier and the S.S. Aqua's sailor in the port. Whirlpools ring all four Whirl
  Islands; A on one runs HeartGold's own script (the water roars), which the expansion ties to the tile.
- **The winch:** `gyms/cianwood.ts` (`cianwood-gym {winch}`). HeartGold swaps the waterfall for a drying one, a second model
  with the same materials; the import gives its animations to the first (`pose-0`), and a new animation kind, `alpha`, fades
  its materials. Chuck does not battle until the winch is turned.
- **The Lighthouse:** its lift goes by Jasmine's own var, and `hg_cmd_459` sets the lamp's light. The fourth floor's window
  drops to the balcony, which has a door back in.
- **Script commands that work now:** the seal gifts (`give_random_seal`, `buffer_seal_name`), the winch, the lamp, the weak cries
  (`hg_play_cry` 11 and 12) and Suicune's leaps at Cianwood's cape (`move_action_111` and `112`). `hg_cmd_815` does nothing in HeartGold
  either.
- **Gifts a trainer may have:** Fly, the Seal Case and the Good Rod have a line instead of a second one. Chuck's wife says that Fly
  carries you home to Sinnoh.
- **Baoba** tells of his Safari Zone and goes, without a phone number and without a call.
- **Tests.** `tests/integration/johto-storm.rom.test.ts`: `j7-olivine`, `j7-lighthouse`, `j7-storm` and `j7-mineral` (each from
  the one before), twice with save round trips, on seeds 1 to 3 in the soak; the leaders' levels, the Mart and the pharmacy, the givers, Chuck before the winch,
  a J6 save going on, and the talk sweep before and after each badge. The walk search covers all of J1 to J7, with the
  Lighthouse's fall and lift. `johto.rom.spec.ts` shows the new places. The replays give the trainer a Weavile with Surf and
  Rock Smash and five Oran Berries, which a player teaches in the Bag and picks.
- **Left:** Cameron's photos, phone numbers, the waterfall's sound, the Lighthouse's beam over the city, the Whirl Islands (HM05), the S.S.
  Aqua and the port's hall, Suicune's chase after Cianwood (Route 42), the Safari Zone.

### J8. Mahogany, the Lake of Rage and the Glacier Badge (large, ~12 days)

**Scope:**
- **Route 42** with Suicune's leap and the hiker, and **Mt. Mortar** as far as Surf goes, with the Karate King's Tyrogue;
- **Mahogany Town** and its souvenir shop, **Route 43** with Team Rocket's toll, the **Lake of Rage** with the red Gyarados, Lance and
  the Fishing Guru;
- **Team Rocket's hideout:** the Persian statues' alarm, the traps in the floor, the passwords, the rival, Petrel, Ariana with Lance at
  the player's side, the machine and its Electrodes, and Whirlpool from Lance;
- **Pryce's Gym:** its ice and its ice blocks, the Glacier Badge and TM07;
- **the Whirl Islands** behind the whirlpools, once a Pokémon has Whirlpool and the player the badge.

**Decisions:**
1. **Levels** (decision 5): six badges, so trainers stand at 57 and wild Pokémon at 52, two more after the Glacier Badge. Pryce uses his
   `_2` party, 5 above. The red Gyarados, the Electrodes and the traps' Pokémon stand at the wild band.
2. **Whirlpool is an item of its own**, `hgss:ITEM_HM05`: Platinum's HM05 is Defog.
3. **The hiker's Strength** has a line instead of a second HM for a trainer who has it.
4. **The Radio Tower** is not taken over yet: the scenes that HeartGold starts for it after the seventh badge are held back until J9.
5. **Shut:** Route 44 (HeartGold's own man with his RageCandyBars) and what lies behind Mt. Mortar's waterfall (the Rising Badge).
   Lugia's cave in the Whirl Islands is open and empty, as HeartGold has it before its scene.

**Done when:**
- the J8 replays go from Olivine to the Glacier Badge, twice on seeds 1 to 3 with save round trips;
- Pryce's levels, the shop before and after, the hiker, the low water and Whirlpool with and without the badge have a test each;
- the search on foot, by Surf and over the whirlpools finds no way past the edges and no place without a way back;
- a J7 save goes on, the talk sweep passes before and after, and the browser spec shows the new places.

*As built* (the `johto` pack at 0.8.0; one import bump, `hgss-14`; contracts 0.85.0, no save bump; Platinum's import does not
change):

- **Edges:** none of our own is new; Ecruteak's east gatehouse is open.
- **The ice blocks** are world behaviour, in `avatar.ts`: a player who slides into a block pushes it on over the ice until something stops
  it, and it freezes there. HeartGold ties them to the sprite, and so does the engine.
- **Characters that are models** (the shutters, the shop's shelf, the ice blocks) are props drawn at the character.
- **The low water** is a second land for the same chunks (`lowWater` in the game tables): on a Wednesday, once the hideout is cleared,
  decided when the lake or Route 43 is entered. The weather is then clear.
- **The hideout:** `field_trap`, the alarm's red light while the siren sounds, and the machines that stand still once their Electrode is
  gone. A map's own scripts may ask for the last battle's result (`static_wild_won_or_caught_check` in the floor's `onLoad`).
- **Lance flies off** after the cut-in that Fly has, with his Dragonite.
- **Whirlpool** crosses as Waterfall and Rock Climb do, by A on the whirlpool or from the party menu.
- **Tests.** `tests/integration/johto-glacier.rom.test.ts`: `j8-route42`, `j8-lake`, `j8-hideout`, `j8-rockets` and `j8-glacier` (each
  from the one before), twice with save round trips, on seeds 1 to 3 in the soak, and the cases above. The walk search covers all of J1
  to J8 and knows whirlpools. `johto.rom.spec.ts` shows the new places.
- **Left:** the photos of Pryce and Cameron, phone numbers, the Fishing Guru's record on TV, the spin of the Geodude trap's rocks,
  Mt. Mortar behind its waterfall, Lugia.

### J9. The Radio Tower and the Ice Path (large, ~13 days)

**Scope:**
- **Elm's call** after the seventh Badge, and **Team Rocket's takeover**: Goldenrod with its Rockets, the uniform from the photo studio, the
  rival who gives the player away, and the Radio Tower floor by floor to Petrel in the director's chair;
- **Goldenrod's underground** with the Basement Key: its ten shutters and three switches, the gate behind them, the rival, the warehouse
  with the real director and his Card Key, the Department Store's basement;
- **the tower's second half:** the shutter on 3F, Proton, Ariana, Archer on the Observation Deck, the end of Team Rocket and the Rainbow Wing;
- **Route 44** with its seven trainers, and the **Ice Path**: its ice, the four boulders and their holes, the HM on the ice and the Kimono Girl
  whose sandals are frozen fast, as far as the way out to Blackthorn City;
- the scenes J8 held back, and Goldenrod's people and shops before, during and after.

**Decisions:**
1. **Levels** (decision 5): seven badges, so trainers stand at 59 and wild Pokémon at 54, up to the Rising Badge. The rival uses his
   strongest parties, as before. Archer, the last of Team Rocket, stands 5 above, as a leader does; the other executives at the band.
2. **The disguise** is HeartGold's own flag. While it is set, the player is drawn in HeartGold's uniform, whoever they are, and the Bicycle,
   the rods, the Escape Rope and the field moves that leave a place are refused. Outside Johto the flag has no effect.
3. **Elm's call** rings on the Pokétch in Mahogany, Olivine or Cianwood, wherever the last of the middle Badges was won. A J8 save gets it
   on its next visit there, or in New Bark, where a trip from Sinnoh lands: the var that starts it has been waiting.
4. **Waterfall:** no second HM07 for a trainer who has it from Sinnoh. The one on the ice goes back to its owner.
5. **Shut:** Blackthorn City (a person at the Ice Path's way out) and Bell Tower's stairs (its sage), which the Rainbow Wing opens in HeartGold: Ho-Oh is J10's.
6. **No import bump** if the uniform, the shutters and the scenes' records are all in `hgss-14`, as a first look says.

**Risks:** the shutters are characters that are models and walls by turns; a player who leaves in the middle must find the story where it was; a
lost battle against the rival's Grunt puts the story one step back.

**Done when:**
- the J9 replays go from the Glacier Badge to the Ice Path's way out, twice on seeds 1 to 3 with save round trips;
- losing to each boss, leaving in the middle, Goldenrod's shops and the levels have a test each;
- the search on foot, by Surf and over the whirlpools covers J1 to J9 and finds no way past the edges and no place without a way back;
- a J8 save goes on, the talk sweep passes before, during and after, and the browser spec shows the new places.

*As built* (the `johto` pack at 0.9.0; contracts 0.121.0; no import bump, `hgss-14` had it all; no save bump):

- **Played by HeartGold's own scripts** from the photo studio's Rocket to Archer. Ours are the call (`johto:Call_ElmRadioTower`), the HM that goes
  back over the ice, the hiker before Blackthorn City and the sage's line about the feather.
- **The uniform** (`wearsUniform`): the player's sprite on foot, no Bicycle, rod or Escape Rope, and no Fly, Teleport or Dig. HeartGold's own Rocket
  at the south road sends the player back into the city while it is worn.
- **The tower's music** plays on its floors, its lift and its deck while the Rockets hold it (`alt-music.ts`); the lift knows the fifth floor and the deck.
- **The underground's shutters** stand as HeartGold's scripts set them at each visit; only the last gate stays open.
- **The boulders' holes** (`packages/world/src/boulder-holes.ts`): a boulder pushed onto its hole falls at the end of the push and lies on the floor
  below, where it stops who slides. The ice there cannot be crossed without them. The holes take the player too.
- **Losing to the Grunt whom the rival calls** puts the story back to the photo studio, as in HeartGold; the other bosses wait where they stood.
- **Tests.** `tests/integration/johto-tower.rom.test.ts` (`j9-call`, `j9-petrel`, `j9-underground`, `j9-takeover`, a save in every zone on the way,
  each boss lost to, leaving in the middle, a J8 save) and `johto-icepath.rom.test.ts` (`j9-route44`, `j9-icepath`, the walk search over J1 to J9 with the
  holes, the talk sweep at six points). `johto.rom.spec.ts` shows the new places.
- **Left:** Ho-Oh and Lugia (J10), the photos and the phone numbers.

### J10. Blackthorn, the Dragon's Den and Ho-Oh (large, ~14 days)

**Scope:**
- **Blackthorn City** with its shop, the Move Deleter, the Move Maniac and the two move tutors, the Dodrio for a Dragonair, and Clair's **Gym**:
  three gondolas over lava that the player turns and drives;
- **the Dragon's Den:** Clair's errand, the shrine and its five questions, the **Rising Badge** and TM59, and the Dratini.
  The Badge opens Waterfall in Johto: the rest of Mt. Mortar with Kiyo and his Tyrogue, and the falls elsewhere;
- **Routes 45 and 46 and Dark Cave's other side**, which close Johto's ring to New Bark;
- **Elm's call and the Master Ball**, the rival's word before the theater, the five **Kimono Girls** one after another, and the **Clear Bell**;
- **Bell Tower** from the sage to the roof, the dance, and **Ho-Oh**: caught, defeated, fled from or lost to;
- **Lugia**, in a commit of its own: a Silver Wing in Johto, the Whirl Islands' falls and the bird in its cave.

**Decisions:**
1. **Levels** (decision 5): Clair's hall and the Den at the seventh Badge's band (trainers 59, Clair 5 above with her strongest party). With eight
   Badges trainers stand at 60 and wild Pokémon at 55. A legend is never below the wild band: Ho-Oh stands at it, Lugia keeps its own 70.
2. **The gondolas** are a map feature like Azalea's and Cianwood's: `blackthorn-gym`, three platforms with a place and a quarter turn, saved with the
   visit. They run and stop as HeartGold's do, tile for tile, and a run that meets the rock goes back to where it began.
3. **Ho-Oh's scenes** are HeartGold's own models, sounds and cameras, played by the machinery of the Spear Pillar's: the feather at the tower's
   stairs, the bird's flight over Johto, the bell that rises, the falling leaves and the landing. They need an import of `demo/legend`, the flight's
   archive and the feather's models, with the gondolas: one bump, `hgss-15`.
4. **The Silver Wing** comes from the **Radio Tower's director**, who gave the Rainbow Wing: in SoulSilver it is he who has the silver one. He calls
   once Ho-Oh has been met (which needs the Rising Badge) and hands it over on 5F, in a few words of our own. Not before: HeartGold's Zuki, and the
   shore of New Bark, take any met legend for the end of the Kimono Girls' story, so a Lugia met first would shut the way to the Clear Bell for a
   player who lost in the theater. What the feather opens is HeartGold's: the monk deep in the Whirl Islands, and Lugia in its cave. No Kimono
   Girls dance there, as in HeartGold.
5. **The phone** stays the Pokétch: Elm's call is ours, Clair's number is not given.
6. **Waterfall** needs Johto's Badge in Johto, as Surf and Whirlpool need theirs.
7. **Shut until J11:** Route 27. In HeartGold the friend's mother, then the friend, hold the player back at New Bark's shore until the legend has been
   met; after that the sailor there does it with a line of ours. The shrine's scene with Lance and the Den's second visit come after the League.

**Risks:** a gondola with the player on it in a save or a lost battle; the theater's five battles without a rest, lost halfway; the legend after a
defeat or a flight; the ring closing by Dark Cave long before Blackthorn for an early player with Surf.

**Done when:**
- the J10 replays go from the Ice Path to Ho-Oh on the roof, twice on seeds 1 to 3 with save round trips, and one to Lugia;
- losing to each boss, each legend caught, defeated, fled from and lost to, leaving in the middle, the gondolas and the levels have a test each;
- the search on foot, by Surf, over the whirlpools and up and down the falls covers J1 to J10 and finds no way past the edges and no place without a way back;
- a J9 save goes on, the talk sweep passes before, during and after, and the browser spec shows the new places.

*As built* (the `johto` pack at 0.10.0; one import bump, `hgss-15`; contracts 0.129.0, no save bump; Platinum's import does not change):

- **Played by HeartGold's own scripts**, from the Gym's guide to Lugia. Ours are Elm's call out of the Den, the director's call and feather
  (`packs/johto/scripts/silver-wing.ts`), the sailor's words off New Bark's shore and three of Elm's lines.
- **The gondolas** (`packages/world/src/gyms/blackthorn.ts`) keep their place and quarter turn in the visit's save. A blackout or the front door puts
  them back. From every state a player can bring them to there is a way to the door or to one of the hall's three pads.
- **The legends' scenes** (`packages/vm/src/legend-scenes.ts`) run on the Spear Pillar's drawing: the feather, the bell over the dancers, the leaves,
  the cameras and Ho-Oh's flight. Its landing raises the roof's own sprite and beats its wings.
- **The skies by the time of day** (`PropAnimation.periods`): Bell Tower's roof, the Lighthouse and the Radio Tower's deck stand before a backdrop with four
  animations, one a time of day; all four had played at once (at half size, in mixed colours). The roof's goes on at a wide view's sides.
  Its low camera sees for miles on an upright phone: `camera-hold.ts` asks for the map's own tiles only, or each frame took 0.12 s.
- **Ho-Oh stands at 55**, the wild band; Lugia at its own 70. Fled from or defeated, both are gone, as in HeartGold, where the League brings them
  back: J11's. After a loss they wait where they were.
- **The ring** closes as in HeartGold: Route 46 by its gatehouse from the start, Dark Cave and Route 45 with Surf. Past the seventh Badge's band only
  the levels hold an early player.
- **Dark Cave's other side** and the upper Whirl Islands are dark until Flash, as HeartGold has them (J8 had left the islands lit).
- **Tests.** `johto-blackthorn.rom.test.ts` (`j10-gym`, `j10-den`, `j10-ring`, Clair lost to, the questions, the Dratini, Waterfall, New Bark's shore, a
  J9 save), `johto-hooh.rom.test.ts` (`j10-bell`, `j10-hooh`, the theater lost halfway, Ho-Oh caught, fled from and lost to), `johto-lugia.rom.test.ts`
  (`j10-wing`, `j10-lugia`, the same for Lugia) and `johto-ring.rom.test.ts` (the walk search over J1 to J10, which now knows heights and waterfalls, the
  gondolas' states, the talk sweep at nine points). `johto.rom.spec.ts` shows the new places.
- **Left:** Lance in the shrine and the Den's second visit (after the League, J11), the photos and the phone numbers. Buildings whose
  textures change with the time of day (`bm_anime_list` flag 8 on patterns: about 30 models) still keep their morning ones.

### J11. Johto's League, the finale (medium to large, ~10 days)

**Scope:**
- **Routes 27 and 26** from New Bark's shore, their houses (TM37, the woman who heals, the Week Siblings' notes), **Tohjo Falls**, and the **Reception Gate**
  (its officer greets and looks at nothing: without the Rising Badge there is no Waterfall, and no way past Tohjo Falls);
- **Victory Road**, three floors with boulders, breakable rocks and five holes in the floor, and the **rival's** last word before the League;
- **the Indigo Plateau:** the Center in the League's hall with its mart, **Will, Koga, Bruno, Karen and Lance**, and the **Hall of Fame**;
- **HeartGold's credits** in its own drawing: the staff pages between two borders of dancing Pokémon, the small scenes, THE END;
- **an ending of its own:** the player goes on in New Bark, where Elm and the friend have heard; the ship home, and one word on Canalave's dock;
- **after it:** the Dragon's Den's second visit (the rival and the player against Lance and Clair), what it opens (the stolen partner's story ends at Elm's,
  the rival trains in the Den and challenges the player again at the Plateau), and the legends that fled or were defeated, back where they were.

**What HeartGold's scripts do.** All of it but the ending, once its zones are there. They are Kanto's by their header's region bit, so `hgss-15` left all
of them out. The Reception Gate keeps its two side doors shut in HeartGold's own words ("this path's blocked for the time being"): Route 22 and Mt. Silver
need no line of ours. The League's hall sets the four doors again at each visit; a loss anywhere inside is a blackout to that hall, and the four start over.
The Hall of Fame's script brings back each legend whose "caught" flag is not set. The Den's second visit waits for a var that a scene in Mt. Moon sets.

**Decisions:**
1. **The zones:** `hgss-16` keeps eighteen Kanto zones by name (Routes 26 and 27, their three houses, Tohjo Falls, the gate, Victory Road, the Plateau and the
   League's seven rooms). Left out: Routes 22 and 28 and Tohjo Falls' hidden room (an event's), whose doors the import drops.
2. **Levels** (decision 5): trainers at the band for eight Badges, 60, wild Pokémon at 55. The Elite Four and Lance use their second parties, the top of the ladder; the rival his Plateau party, raised by the band. Swaps and `above` are `data.json`'s.
3. **The clear** is the same task as Sinnoh's (record screen, save, credits, reset) told which League it is: `hof_credits` names the running game. See
   "Two Leagues" below.
4. **The credits** come from HeartGold's overlay and archive (`a/2/6/3`): pages, times, borders, dancers and the sixteen small scenes. The DS shows the
   text on one screen and the scenes on the other. Here they are one picture: beside each other on a wide screen, above each other on an upright phone,
   between the same two borders. The OpenSinnoh card closes them, as Sinnoh's.
5. **CONTINUE** after the clear puts the player in **Elm's lab**, not in the player's bedroom of HeartGold (a neighbour's house here).
6. **The Den** opens by Elm's word at the end: he passes on Lance's invitation, and sets the var that Mt. Moon sets in HeartGold.
7. **The Gym Leaders stay in their Gyms.** After HeartGold's clear they go out on some days to trade phone numbers and ask for rematches by phone.
   There is no phone here (decision 8), so the pack keeps their halls as before the League. Elm's S.S. Ticket is for Kanto: not given.
8. **The League's rankings machine** (friends and Wi-Fi) is switched off, in a line of ours.
9. **No Kanto** beyond this: no Route 22, no S.S. Aqua, no Mt. Silver.

**Two Leagues.** A player comes with Sinnoh cleared (the sailor shows only then); a state without it must work too.

| Sinnoh's clear writes | Johto's clear |
|---|---|
| `platinum:FLAG_GAME_COMPLETED` (the sailor, the card's star, TV, contests, the National Pokédex path, the Azure Flute …) | not touched, set or not; `hgss:FLAG_GAME_CLEAR` instead |
| `records.hallOfFame`, the debut date on the trainer card | not touched |
| `hallOfFame` (the entries, `get_league_victories`, Sinnoh's PC) | not touched; the entry goes to `leagues.hgss`, a new optional field, which Johto's PCs show |
| record 73, times in the Hall of Fame (the Resort Area's piano) | not touched |
| the Sinnoh Champion Ribbon | not given (HeartGold's clear gives none) |
| the respawn place and Escape Rope's place (Twinleaf) | not touched: the last Center stays |
| the continue place with its one-time flag, cleared by the load | the same mechanism, with the League's own place |

The save's version stays: a save without the field has no Johto League, as every older one. What the pack knows of its League (the clear flag, the place to
go on) is a `league` part of the add-on's game tables, which the `johto` pack sets.

**Risks:** something of Platinum's that reads "a clear" where Johto's writes it (the table above, tested field by field); a save made between the
save screen and the reset; the holes and boulders of Victory Road (a way without a way back); a blackout inside the League with a door left shut; the
rival's three teams; the ending's var left halfway when a player walks away from Elm; the add-on's size (18 zones more).

**Done when:**
- the J11 replays go from New Bark's shore to the Hall of Fame, through the credits and the reset to Elm, home to Canalave, and on to the Den and the
  Plateau's rematch, on seeds 1 to 3 with save round trips;
- the state after the clear differs from the one before it in Johto's own fields only, for a player with Sinnoh cleared and for one without, and a
  Sinnoh clear after it still writes all of its own;
- losing to the rival, to each of the Elite Four and to Lance leads back to the League's hall (the rival: the last Center) and the way in works again;
- Ho-Oh and Lugia, fled from or defeated, are back after the League; caught, they are not;
- a second clear adds a second entry, its credits can be skipped, and nothing of the ending plays twice;
- the walk search covers J1 to J11; the talk sweep passes before, during and after, all over Johto once the flag is set; a J10 save goes on;
- the browser spec shows the new places and the credits on desktop and phone.

*As built* (the `johto` pack at 0.11.0, 0.11.1 with Barry's number on Canalave's dock changed for Aurora Isle's Halvard; one import bump, `hgss-16`; contracts 0.131.0, no save bump; Platinum's import does not change):

- **Played by HeartGold's own scripts** from the shore to the Hall of Fame, and in the Den and the hall after it. Ours (`packs/johto/scripts/league.ts`) are
  the lab after the credits, where the friend and Elm have heard and Elm passes on Lance's word, one word of the sailor's, Barry on Canalave's dock,
  and the rankings machine's line. `johto:VAR_LEAGUE` counts them: 1 won, 2 told, 3 on the dock, 4 home.
- **Levels:** the road's twelve trainers and the rival at 60, Will 65, Koga 66, Bruno 67, Karen 68, Lance 75; after it Lance 75 again in the Den, Clair and
  the rival beside the player 60 there, and the rival in the hall 72.
- **The second League:** `clear-game.ts` runs one task for both, told by `league` which it is. `GameTables.league` (the pack's patch) names Johto's
  clear flag and the place to go on; `GameState.leagues.hgss` keeps its entries, and Johto's PCs show those. A test compares the whole state before and
  after the clear for a player with Sinnoh's clear and without, and lets Sinnoh's own clear follow.
- **The credits** (`hgss/credits.ts`, `menus/src/league-credits.ts`, `ui/hall-of-fame.ts`): the staff pages and the small scenes on HeartGold's own ticks,
  beside each other or, upright, one above the other. From the second clear on Start skips them.
- **Tohjo Falls has two levels.** Its brink is the water above for a surfer and, 88 lower, the ground of the way behind the falls for a walker. Waterfall
  climbs to the highest plate there, as HeartGold's does; nothing starts from the brink (`FALLS_BRINK`).
- **Low walls:** Victory Road needed HeartGold's names for the tiles that shut one side only. They also stand in Whitney's Gym, where one
  could walk through them before; J5's replay goes round now.
- **The legends** come back by the Hall of Fame's own script. The Den's second visit opens by Elm's word, not by Mt. Moon's scene.
- **Tests.** `johto-league.rom.test.ts` (`j11-coast`, `j11-victory`, `j11-league`, `j11-four`, a save in every zone, the levels, each boss lost to, a J10 save),
  `johto-ending.rom.test.ts` (`j11-ending`, `j11-home`, `j11-shrine`, `j11-rematch`, the two Leagues, a second clear, the legends, a loss in the Den, the
  talk sweep at four points) and `johto-ring.rom.test.ts` (the walk over J1 to J11 with Victory Road's holes). `johto.rom.spec.ts` shows the new places, the
  credits and the lab.
- **Left:** the photos and the phone numbers, and what *Later* lists.

### Later (each about 1–2 weeks, outline only)

- **Goldenrod's rest:** the National Park with its Bug-Catching Contest, the Game Corner's Voltorb Flip, the Pokégear's radio.
- **Olivine's rest:** the S.S. Aqua's port as a second dock to Canalave, the Safari Zone.
- **Johto's Town Map and flying inside Johto:** the import has the zones of each cell (matrix 0), their names and the words of the map
  (`msg_0273`). It lacks the pictures (`application/pokegear/map/pgmap_gra`: the map, its frames, cursor, player and town blocks) and
  two tables of overlay 101: `sLocationSpecs` (each place's cells and texts) and `gMapFlypointParams` (the fly points, their flags and
  landing tiles). With them: a second `TownMap` and `flyDestinations` in `gameTables`, the arrival flags set in Johto, the map cut at
  Johto's east edge, and the screen, the wall maps and Fly reading the table of the zone's game.
- **Kanto is not planned:** its 199 zones and 29 MB of models would make another expansion.

## 5. Open questions (recommendation first)

1. **Level bands' numbers.** Recommended: trainers at about 45 at New Bark and about +2 a Johto badge up to 60; wild
   Pokémon about 5 below. Tuned by play-testing in J3, in one record.
2. **A "tour" option with the original levels.** Recommended: not in J1–J4. It is one more record when someone asks.
3. **The partner from Elm.** Recommended: one of Chikorita, Cyndaquil and Totodile at band level, to the party or the
   PC. The alternative, no partner, leaves the rival's starter logic without the player's choice.
4. **Splitting the add-on's JSON** if the boot budget fails. Recommended: only then, and per zone for the labels.
5. **Johto's own battle backdrops.** Recommended: after J3, as a cosmetic part of the add-on.

## 6. What the expansion takes from the hidden `heartgold` game

**Reused as is:**
- `hgss/formats.ts` (the 24-byte header, soundplate, area record, cameras, object resources, billboard infos);
- the map, area, event, BDHC, texture, land and build model converters with their HGSS adapters;
- events resolved to labels by script id;
- `hgss-commands.json`, the alias list and the decoder (with the namespace as a parameter);
- the movement actions and `hgss-names.json` (with a namespace);
- the trainers' import (override byte in the PID, prize classes) and the encounters' period variants;
- the marts' tiers as `minBadges`;
- the battle music tables and the per-trainer eyes-meet music;
- the trainer AI's `itemAi: 'heartgold'`;
- the SDAT import, `GameState.pokegear`, `Zone.follow` from the header;
- `tests/hgss-rom.ts`' cache pattern.

**Reused once parameterised per namespace instead of per base:**
- `hgss-ops.ts` (marts, the starter, friend sprite, banks, starter balls, flags and vars by number);
- `Runner.ns`, `baseBank` and `HGSS_BANKS`, `badgesOf` and pocket names;
- `NATIVE_VARS`;
- every `bySource` cache;
- the decoder's command table;
- battle music's game test;
- the trainer card's 16-badge layout;
- `importHeartGold`'s field, script, text, sound and trainer parts (decision 1).

**Not used by the expansion (candidates for removal later, if the standalone game stays hidden):**
- the title (Ho-Oh, sparkles, camera flight, NODEMIX skinning) and Oak's intro;
- HeartGold's `NewGame` (start in the bedroom, start menu unlocks, pockets, box names, card stars);
- HeartGold's own species, move, ability and item records and Pokémon data import (Platinum's are used);
- its battle art, healthbox and platforms, move animations and particle import;
- the Modern and stand-in menus on HeartGold's records;
- its window frames and the reworded menu-text pairing;
- the Johto-order Pokédex;
- the engine sounds by role (`NewGame.sounds`);
- the game choice, `main:heartgold` scoping and the `?heartgold` gate;
- `hg-cp1`, the H4 services and Day Care replays and the standalone browser specs.

The VM's shared handlers and the format readers stay either way.
