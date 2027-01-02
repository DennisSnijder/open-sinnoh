# Roadmap

OpenSinnoh reimplements Pokémon Platinum (US, European English, German, French, Spanish, Italian, Japanese and Korean) in TypeScript for the browser. You bring your own ROM.
[STATUS.md](STATUS.md) has the current numbers. [docs/scope.md](docs/scope.md) has the scope and the rules.

## Done

**Story.** A new game plays to the Champion, the Hall of Fame and the credits, then on through the post-game.
Story checkpoints 1–24 are chained replays from a new game. Every battle on the path is real.
- The whole Team Galactic arc, all eight gyms and their puzzles, the boat, the library and lake scenes.
- The Distortion World with its own camera, gravity and floor rules, Cyrus and Giratina.
- The Elite Four, Cynthia, the Hall of Fame, the credits and the reset.
- Post-game: the Battle Zone ship, the Fight Area, Stark Mountain, the Survival Area and Battleground, Routes
  225–230, the Resort Area, Snowpoint Temple, the National Dex, and the Elite Four and Cynthia rematches.
- Legendaries: Heatran, Dialga, Palkia, Giratina (Turnback Cave), the lake trio, Mesprit and Cresselia
  roaming, the roaming birds, Rotom and its forms, the Regis and Regigigas. Hall of Fame respawns as on the DS.
- Event Pokémon (Darkrai, Shaymin, Arceus, Rotom's room, a fateful Regigigas) through Mystery Gift codes.
  Codes are checked locally against salted hashes. Dev and test builds can also grant them with a flag.

**Overworld.** All 567 playable zones load and render, apart from a few unused maps.
- DS movement timings, collision, terrain heights, warps, doors, stairs, ledges, elevators and lifts.
- NPC movement types, trainer sight, wild encounters, zone connections.
- Every HM and field move, the bike, Surf, Waterfall, Rock Climb, ice, mud and snow.
- Weather, fog and Flash, field effects, prop animations, edge marking, camera moves.
- Time of day from the device clock (frozen and steppable in tests).
- Following Pokémon.

**Script engine.** Every script file decodes. All 720 field script commands are classified (real or a logged,
counted stub; none unknown). The story path has no stub outside a short allowlist.

**Battles.** `@pkmn/sim` (gen 4) inside our own controller, with the decomp's formulas for catching, running,
experience, EVs and money.
- Wild, trainer, first battle and catching tutorial; singles and all four double topologies (one double trainer,
  two trainers, a tag partner, a partner in wild grass).
- The ROM's trainer AI bytecode, ported.
- Bag, switching, level-up and move learning, evolution, blackout.
- ROM battle graphics, the single-screen command card, the doubles target screen.
- Move animations from the ROM's particle data and animation scripts (every move, in battles and contests); the shiny
  sparkle; the common animations (weather, statuses, healing, held items, level-ups).
- The turn told in the DS's order, the battle's own sounds and cries, obedience, items found after a battle.
- The parties' Poké Ball rows, each Pokémon's own entrance movement in its ball's colour, the Substitute's doll.
- Safari battles in the Great Marsh.

**Menus and services.** Start menu, party, summary, bag, PC boxes, marts, the Pokémon Center, the naming keyboard,
the trainer card, the Pokédex, the Town Map and Fly, all 25 Pokétch apps, options and saves.
- Daycare and eggs, move tutors, the relearner and the deleter, NPC trades, berries.
- Honey trees, the Poké Radar, swarms, the Trophy Garden, Pokérus.
- Poffins, condition, Feebas into Milotic, the Fashion Case, Amity Square.
- Super Contests, offline: reception, practice, rivals and judges from the ROM, final scoring, the results' scene, ribbons, prizes,
  Master flags and winner photos; the visual round (dress-up, judging, the photo frames); the Dance Competition
  (songs, lead and backup steps, grading, the NPC dancers in their outfits, the stage, the music on the beat); the acting
  round (the ROM's effect, voltage and AI tables, the judges, hearts and voltage meters, the move animations in the
  animation VM's contest mode, every script a battle plays); all behind one seam.
- The Underground, solo: the Explorer Kit, the field and radar, mining, spheres, vendors, fossil revival; traps (laying,
  the day's hidden traps, their effects and escape games, digging them up, the touch radar, the '!' and OK over the
  player, the rock trap's shadow); the Digger Drill and the secret base (entering, leaving, moving it, the goods PC,
  decorating, the normal flag); the way down and up (the hole, the jump, the fall and the rise) from the ROM's sprites.
- The Battle Tower: singles, doubles and multi, the Battle Salon partners, Palmer, BP and the exchange, on a second
  script VM for the Battle Frontier's scenes; the Frontier Brains' cut-ins, the scenes' particle effects and room
  lights from the ROM.
- The generic HM cut-in (the band, the Pokémon, the player) from the ROM's art.
- The Battle Factory (rentals and trades, Level 50 and Open Level, Thorton) and the Battle Hall (the type-rank
  board, one Pokémon, Argenta, the species records and the record keeper), singles and doubles.
- The Battle Castle (Castle Points, healing and rentals, scouting the opponent, ranks, Darach) and the Battle Arcade
  (the game board and its effects, Dahlia), singles and doubles.
- The Frontier's record viewer (every facility, the Hall's record list by species), the Castle's flags for bought
  stats and moves, and each facility's own pre-battle wipe.
- Mystery Gift with gift codes.

**Town extras.** Seals and Ball Capsules with the editor, its Test throw and the battle send-out effect; the Game
Corner's slots, coins and prizes; the Villa and its visitors; the journal; the diplomas; the TV (its schedule, the
recorded segments, the traps record, the interviews) and the Jubilife TV gallery; small NPC rules (Hidden Power, the News
Press, the Spiritomb counter, Deoxys's meteorites, the department store regular, field poison); the Vs. Seeker's task and
rematches, Dr. Footstep, the Solaceon Ruins' Unown inscriptions, the Vista Lighthouse binoculars; the step and egg
records.

**Audio.** The SDAT sequencer and DS synth in an AudioWorklet: field music by zone and time, fanfares, sound effects,
cries, battle music by encounter, the title and app music.

**Platform.**
- One composed screen on every device; the DS bottom screen is a card over it.
- Touch, keyboard and gamepad, with remapping.
- A PWA that works offline after the first import.
- Storage checks and save export and import.
- The Platinum ROM kept on the device, so an update prepares the game again by itself.
- WCAG 2.2 AA on OpenSinnoh's own screens, announcements for canvas text, a reduce-flashing option.
- Performance, memory, storage and bundle budgets ([docs/performance.md](docs/performance.md)).
- Frames a tick did not change are not drawn again, and an automatic quality step eases the enhanced visuals on a slow
  device.

**Quality-of-life options.** Each defaults to DS behaviour in replays and tests:
- fast-forward and field zoom;
- auto-run, the repeat-Repel prompt, an item wheel on a held Y;
- the EV/IV view, RENAME in the summary, a Pokédex name search;
- skipping the intro on a repeat play, a suspend point;
- a trade-evolution substitute;
- the current objective in the start menu, its destination marked on the Town Map;
- HMs without teaching them (the HM and its badge are enough), HM moves that a new move can replace, experience for catching and for the whole team, and a level cap, all off by default;
- Modern menus (MENUS in Options): the party, bag, summary, PC and Pokédex in OpenSinnoh's own style, Original by default.

**Enhanced visuals (opt-in).** Options › Device's VISUAL STYLE (DS, Subtle, Cinematic) and ANGLED CAMERA, also asked
once by Rowan in the introduction (DS by default): bloom, grading by the hour, particles, depth of field, ambient occlusion, golden-hour
sun; the angled camera on fogged routes too (fog from linear depth); night glows on the map's lamps, signs and windows, street lamps drawn as land included,
and their light on the street, walls and people; light through the leaves of woods; water that mirrors its banks, with
glints, and puddles in the rain; characters' shadows in their own shape and clouds' shadows; Cinematic's dark caves with a pool of light around the
player, and battles lit by the place, hour and weather they are met in; a cheaper post chain on phones. Replays and tests keep the DS look.

**Johto, J1** (docs/research/johto-expansion.md). With the player's HeartGold ROM, the `hgss` add-on imports Johto
beside Platinum, and the bundled `johto` expansion sails there from Canalave after the Hall of Fame: Elm's partner,
New Bark, Route 29, Cherrygrove and Route 30 with Johto's people, music, wild Pokémon by time of day and trainers at
level bands; a blackout returns to Cherrygrove; the boat home. Options › Data lists it only with the add-on.

**Johto, J2.** Elm's errand: Mr. Pokémon and Professor Oak, the Mystery Egg, the theft at the lab, the rival in
Cherrygrove and his name for the police (beside Barry's, not over it), Route 31, Dark Cave's near room, Violet City and
Sprout Tower to its top. A J1 save goes on into it.

**Johto, J3.** Violet Gym with its elevator, Falkner on a stronger party and the Zephyr Badge, on a page of its own in the
trainer card's case beside Platinum's eight; marts and levels that follow Johto's badges; the Togepi Egg, which hatches in
the party; Route 32 to its Pokémon Center and the Ruins of Alph outside. J1 and J2 saves go on into it.

**Johto, J4.** Union Cave, Route 33, Azalea and the Slowpoke Well with Team Rocket; the rival; Bugsy's Gym with its
Spinarak and switches, and the Hive Badge; the Apricorn trees, picked once a day, and Kurt's seven balls with their catch
rules; Ilex Forest with the Farfetch'd chase, Cut and Rock Smash by Johto's badges, and the shrine. J3 saves go on into it.

**Johto, J5.** Route 34 and its Day Care; Goldenrod City with the Department Store's marts and lift, the Radio Tower's
quiz, the Name Rater, the Bike Shop, the SquirtBottle and HeartGold's own trades; Whitney on a stronger party and the Plain
Badge, with Strength's boulders; Route 35 to the National Park's gate, and the letter for Route 31. J4 saves go on into it.

**Johto, J6.** Route 36 with the strange tree and Rock Smash's giver, its ways to Violet and the Ruins of Alph; Route 37;
Ecruteak City with the Dance Theater and Surf's giver, the Burned Tower with the rival and the beasts' release, Bell Tower's
trail; Morty on a stronger party in his dark Gym and the Fog Badge, with Surf in Johto; Raikou and Entei roaming Johto's
routes. J5 saves go on into it.

**Johto, J7.** Routes 38 and 39 with Moomoo Farm's sick Miltank; Olivine City with the rival and its Lighthouse; Routes 40
and 41 by Surf; Cianwood City with the SecretPotion, Eusine, Chuck's Gym under its waterfall, the Storm Badge and Fly's
giver; Ampharos healed, Jasmine's Gym and the Mineral Badge. J6 saves go on into it.

**Johto, J8.** Route 42 and Mt. Mortar; Mahogany Town, Route 43 and the Lake of Rage with the red Gyarados, its low water on
Wednesdays, and Lance; Team Rocket's hideout under the souvenir shop with its alarms, traps and passwords; Pryce's Gym with its ice
blocks and the Glacier Badge; Whirlpool and the Whirl Islands. J7 saves go on into it.

**Johto, J9.** Elm's call, and Goldenrod with its Radio Tower held by Team Rocket: the uniform, Petrel in the director's chair, the
underground with its shutters, Proton, Ariana and Archer, the Rainbow Wing; Route 44, and the Ice Path with its boulders and holes,
Waterfall and the Kimono Girl, to the way out to Blackthorn City. J8 saves go on into it.

**Johto, J10.** Blackthorn City and Clair behind her Gym's three gondolas; the Dragon's Den, its shrine's questions, the Rising Badge and
the Dratini; Routes 45 and 46 and Elm's Master Ball; the five Kimono Girls, the Clear Bell, Bell Tower and Ho-Oh with HeartGold's own
scenes; the Silver Wing from the Radio Tower's director, and Lugia. J9 saves go on into it.

**Johto, J11.** Routes 27 and 26, Tohjo Falls and Victory Road with the rival; the Elite Four, Lance and a Hall of Fame of Johto's own, which
leaves Sinnoh's untouched; HeartGold's credits; an ending at Elm's and on Canalave's dock; the Dragon's Den with Lance and Clair, the rival at the
Plateau, and the legends that got away back in their places. J10 saves go on into it.

**HeartGold add-on.** An optional second import adds the HGSS follower set for Platinum's following
Pokémon, follower talk and the HGSS look.

**Tests in every language.** The ROM replays wait on the game (`advance message`, `advance text`) instead of counting
A presses, and the ROM tests and browser specs name texts by id, so the story chain and every system replay pass on
the US, the European English, the German, the French, the Spanish, the Italian, the Japanese and the Korean game.

**Modding 1.0** (plan: docs/research/modding-1.md; guide: docs/modding.md, first steps: docs/modding-tutorial.md). Mods installed from a .zip in Options ›
DATA and added to or removed from saves; scripts in TypeScript; `opensinnoh new`, `dev`, `check`, `pack` and `eject`;
mod Pokétch apps in a QuickJS sandbox; maps, trainers, static encounters, 3D characters, camera regions and fog; species,
moves, abilities and types of a mod's own in battle, and its changes to the game's; mods may need an add-on (the HGSS
asset pack). Since mod API 1.2.0 a script changes the weather with its light and sky and plays the mod's own music and
shop, zones follow the clock, flags can be daily, and what a mod kept in a save waits there while it is off. The first
expansion, the Fogbound Valley, and an original no-ROM demo, *The Lantern of Mossbrook*, for
development and tests (not in the production build).

**Lighter on the device.** Maps are built in a worker, shaders are linked while a map loads, an autosave is read and checked a little
each tick, the battle engine reads its data as a battle asks for it, and a cursor step changes only what moved.

**Aurora Isle.** A bundled mod, off by default, that needs no add-on: from Canalave City a boat sails to a snowy island
whose great lamp has gone dark. Its land, models, light and weather are its own, made by the generator beside it.

## To 1.0

The content of Platinum is in. 1.0 is about holding up for every player, on every device. Until then no large new features.

- **Full playthroughs by people:** a few players finish the story on one ordinary save, on a desktop, an iPhone and an
  Android phone.
- **Safari and iPhone:** the import, saves, sound, memory and long sessions tested in Safari's engine, not only in Chromium.
- **Safe saves:** a clear way to keep a backup, saves of every earlier beta still load, and the cartridge import and
  export tried on a real cartridge, in an emulator and in PKHeX.
- **No visible faults on the way:** the battles, menus and scenes looked at by eye on a desktop, a phone both ways up and a tablet.
- **A quiet beta:** a release candidate played for a few weeks without a crash, a blocked story or a lost save.

With 1.0 or soon after: trading through a file or a code, so the National Pokédex can be completed. The Johto expansion stays
experimental and does not hold 1.0 up.

## Next

- **Town extras:** the TV's group segments, once groups exist.
- **Platinum first.** The full Platinum experience is the product; HeartGold/SoulSilver content, mods and expansion
  packs are optional extras for players who want more after it.
- **The Johto expansion** (plan: docs/research/johto-expansion.md): postgame Johto on top of a Platinum save, from
  the player's HeartGold or SoulSilver ROM through the `hgss` add-on, opt-in. J1 to J11 are done: the boat from Canalave, Elm's
  partner and errand, the rival, the eight Gym Leaders from Falkner to Clair, Kurt's balls, the roaming beasts, Team Rocket's hideout
  and its end in the Radio Tower, Ho-Oh and Lugia, all of Johto's ring, with level bands, and Johto's League with
  its ending. What is left are side trips: the National Park, the Game Corner, the Safari Zone.
- **HeartGold as its own game is paused** (plan: docs/research/heartgold-1.md). H1–H4 are built and stay behind
  `?heartgold`, unextended: New Bark, the scripts and Oak's intro, the story to the starter, battles, menus on Modern
  and sounds. Its readers feed the Johto expansion.
- **Beyond the original (opt-in):** higher resolution, widescreen camera options, texture filtering, replacement
  model and texture packs.
- **Cartridge saves:** a Platinum `.sav`/`.dsv` imports, exports and updates the save it came from
  (docs/research/cartridge-save.md); checked with two real saves, still to be tried in emulators, on cartridges and in PKHeX.
- **Later:** Diamond and Pearl (the German port is the
  pattern: `pnpm relocate`, a layout, a paths table, the files of docs/translating.md).

## Out of scope

Wireless and online features: the Union Room, Wi-Fi, the GTS, link contests and link trades. Pal Park, which needs
a GBA cartridge in the second slot.
