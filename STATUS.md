# Status

OpenSinnoh is in beta. Pokémon Platinum (US, rev 0 and 1) plays from a new game through the Elite Four, the Hall of
Fame and the credits, and on into the post-game. The European English Platinum (rev 10) plays as the US game. The German,
French, Spanish, Italian, Japanese and Korean ones import and play in their own language, OpenSinnoh's own words too. What's
next is in [ROADMAP.md](ROADMAP.md); the design decisions are in [docs/decisions.md](docs/decisions.md).

Versions: contracts 0.151.0, importer `platinum-125`, HeartGold importer `heartgold-14`, HeartGold asset pack `hgss-17` (1.1.0).

## Works

- **Story:** all 24 story checkpoints, from the new game to the post-game's Stark Mountain, are recorded as
  replays and pass headless (seeds 1–3, with a save round trip and late starts) and in the browser on desktop
  and phone. Every battle on the path is a real battle.
- **World:** DS movement, collision, terrain, warps, doors, stairs, ledges, NPC movement and trainer sight;
  HM moves, their cut-in and the terrain they open; every weather, fog, darkness and Flash; day and night on a real clock;
  gym puzzles; the Distortion World; Fly and Teleport; the Great Marsh and the Safari Game; ships and other
  cut-scenes. All 567 playable zones load; the browser sweep renders all but a few unused maps.
- **Script engine:** decodes every script; the story path's commands are implemented. Commands not yet
  implemented are logged once and counted by `pnpm opensinnoh coverage`.
- **Battles:** wild, trainer, double, multi and tag battles on @pkmn/sim with the ROM's data, the ported
  trainer AI, catching, the bag, switching, move learning, evolution, prize money and the blackout; the DS
  battle scene and touch card (on a phone in portrait a stage of its own that fills the view); the ROM's move animations (every move, in battles and in the contests' acting round) and
  the shiny sparkle.
- **Menus:** the start menu, party, summary, bag, PC storage, Pokédex, trainer card, naming keyboard, marts (the Veilstone
  Department Store's decoration counters too),
  the Pokémon Center, the Pokétch (25 apps), Mystery Gift, the Day Care and eggs, the Hall of Fame and credits. Their messages print at the player's text speed.
- **Side and post-game systems:** berries, move tutors, the move relearner and deleter, NPC trades, honey
  trees, the Poké Radar, swarms, the Trophy Garden, Poffins and Amity Square, the Underground played solo
  (mining, spheres, vendors, fossil revival, traps and their escape games, the secret base and its decoration),
  legendaries, roamers and forms, the Battle Tower (singles, doubles, multi), the Battle Factory, the Battle Hall,
  the Battle Castle and the Battle Arcade (singles and doubles, with Thorton, Argenta, Darach and Dahlia; the Brains' cut-ins, the scenes' particles and lights, each facility's pre-battle wipe; the record viewer), the Frontier's Scratch-Off Cards, the event legendaries through Mystery Gift, and the offline Super Contest circuit (reception, rivals, judging,
  results, ribbons, prizes, Master flags, the visual round's dress-up and judging, the lobby's photo frames, the Dance
  Competition with the dancers in their outfits, and the acting round with the move animations).
- **Town extras:** Seals and Ball Capsules (the Seal Case, the Solaceon gifts, the Sunyshore seal shop, the PC's
  capsule editor, capsules on party Pokémon and NPC trainers, the seals' effect at a battle send-out); the Veilstone
  Game Corner (the slot machines with the DS's odds, reel control and bonus rounds, coins, the Prize Exchange); the
  Villa (furniture, the daily visitors); the journal; the two Pokédex diplomas; the Floaroma
  Flower Shop's accessories for Berries; Mail (written with Easy Chat on a held stationery item, read and taken in the
  party, the PC's MAILBOX); the TV (the programme schedule, the
  segments the game records, the interviews, commercials), the Jubilife TV gallery's dress-up and photo frames and its
  ranking machines (the player's own records) and the producer's PC wallpaper passwords; the
  Vs. Seeker (charge, the scan, the rematch spin and teams); Dr. Footstep's footprint reading and ribbon; the Unown
  inscriptions; the Vista Lighthouse binoculars; the step, egg and evolution records; and several small NPC rules.
- **Audio:** the ROM's sound archive on a DS sequencer and synth in an AudioWorklet: zone music by day and
  night, sound effects, fanfares and cries.
- **App:** the ROM import in the browser, saves with file export and import, Platinum cartridge saves
  (`.sav`/`.dsv`) in, out, and back into the save they came from (checked with two real saves and the ROM's own save code; not
  yet in an emulator or PKHeX), the setup, Options, following
  Pokémon and the optional HeartGold sprites, quality-of-life options (the start menu's objective among them, its destination marked on the Town Map), remappable controls, zoom,
  fast-forward, photo mode, accessibility options, touch controls and an installable, offline-capable app; optional enhanced
  visuals (a visual style and an angled camera, asked once by Rowan in the introduction, DS by default); Modern menus for the party,
  bag, summary, PC and Pokédex, opt-in beside the original screens.
- **Cheats** (Options › Game, off by default, kept in the save): walk through walls, no wild Pokémon, catch every time, shiny
  wild Pokémon, experience times two or four, heal, money, any item, and the last Pokémon Center. Paused in the Battle Frontier.

## Not yet

- The TV's group and link segments.
- Wireless and Wi-Fi features: they answer as "no connection".
- Mods beyond the pack format, TypeScript scripts (run by themselves after a step, a catch or a battle too), the modder's commands (`opensinnoh new`, `eject`, `pack`, the guide
  in docs/modding.md), installing from a file (Options › Data), mod Pokétch apps in a sandbox (a Worker in the browser)
  and camera regions: no code camera hooks or editor yet. Mods may need an add-on (the HGSS asset pack); the Fogbound
  Valley expansion needs it, and plays its whole quest through five areas. Aurora Isle, the second bundled quest, needs
  no add-on and is made of its own land and models.
- The Johto expansion (docs/research/johto-expansion.md) is at J11, Johto's story to its League, for players who add their HeartGold or SoulSilver ROM (US, German, Spanish or Italian; Johto speaks its language; the ROM page
  offers it under Platinum, and adding it turns Johto on): the `hgss` add-on imports Johto (its zones, scripts,
  trainers and encounters; Kanto left out), and after the Hall of Fame a
  sailor at Canalave sails to New Bark. Elm gives a Johto partner and an errand to Mr. Pokémon; the rival (with a name of
  his own) steals from the lab and battles in Cherrygrove; the way goes on over Routes 30 and 31 to Violet City and up
  Sprout Tower; Falkner gives the first Johto badge (its own page on the trainer card), Elm's aide the Togepi Egg, and
  Route 32 leads past the Ruins of Alph (outside only) and through Union Cave to Azalea: Team Rocket in the Slowpoke Well,
  the rival, Bugsy's Gym on its Spinarak and the Hive Badge, Kurt's balls from the Apricorn trees, and Ilex Forest, whose
  tree opens to Cut by Johto's badge only; Route 34 with its Day Care (the player's one Day Care), Goldenrod with its
  Department Store, Radio Tower quiz, Whitney and the Plain Badge (Strength in Johto), and Route 35;
  Route 36 with its strange tree, and Ecruteak: the Dance Theater, the Burned Tower with the beasts (Raikou and Entei roam Johto
  from then on), Morty's Gym in the dark and the Fog Badge (Surf in Johto); Routes 38 and 39 with
  Moomoo Farm, Olivine City and its Lighthouse, Routes 40 and 41 by Surf, Cianwood City with the SecretPotion, Chuck's
  waterfall and the Storm Badge, then Jasmine and the Mineral Badge; Route 42 and Mt. Mortar, Mahogany Town, Route 43 and the Lake
  of Rage with the red Gyarados and Lance, Team Rocket's hideout, Pryce's Gym and the Glacier Badge (Whirlpool in Johto, which opens
  the Whirl Islands); Team Rocket's takeover of the Radio Tower with the uniform, Goldenrod's underground and Archer's end; Route 44 and
  the Ice Path; Blackthorn City with its Gym's gondolas, Clair, the Dragon's Den and the Rising Badge (Waterfall in Johto), Routes 45 and
  46, the Kimono Girls, Bell Tower and Ho-Oh on its roof, and Lugia in the Whirl Islands; Routes 27 and 26, Tohjo Falls, Victory Road,
  the Indigo Plateau with a Hall of Fame of its own beside Sinnoh's, HeartGold's credits, an ending at Elm's, and the Dragon's Den again. Johto's people, wild Pokémon by time of day and trainers at fixed level bands,
  in Platinum's battle scene with Johto's music. The National Park, the way to Route
  47, Kanto, the Battle Frontier and the S.S. Aqua, and Goldenrod's Game Corner and Global Terminal are shut.
  A Platinum-only player sees none of it in the game.
- HeartGold as its own game is paused (Platinum first; HGSS content comes as the Johto expansion, docs/research/johto-expansion.md). What was built stays behind ?heartgold, unextended. Beyond its first milestone (H1, docs/research/heartgold-1.md): the US ROM imports as its own game and New
  Bark Town and its houses are walkable (maps, collision, doors, standing and walking NPCs, day and night music); its title (Ho-Oh) and
  Oak's intro, which starts the game in the player's bedroom. Its menus (H4) open on its records in both drawings (the Modern
  ones and the original screens' stand-ins: its own art for them is not drawn yet): the start menu with its unlocks and a
  POKéGEAR placeholder, the party, summary, bag with its pockets, the Johto Pokédex, the trainer card's sixteen badges,
  options, naming, the PC, marts and the Day Care pick; the nurse heals, the PC stores, the mart sells and the Day Care takes a Pokémon (`hg-h4-services`,
  `hg-h4-daycare`);
  its sounds, cries and window frames are its own. Its scripts decode (all 965 files) and its events run them: the new game plays
  from the bedroom past Mom, Elm's call and the starter choice, Lyra and the Pokégear, to Route 29 (`hg-cp1`); no game records are kept, hidden items and the
  facing-tile field moves are not wired. Its battle records import (species, moves, items, the 738 trainers, the wild
  encounters), and its battles play on its own scene, music, trainer AI and move animations (H3); no story battles yet (hg-cp2). SoulSilver only as the add-on.

## Tests

- `pnpm check`: lint, typecheck, the unit tests and the fixture replays, no ROM needed.
- ROM `pnpm test`: the importer, the story chain and every system replay against the real game.
- ROM `pnpm test:browser`: the app on desktop and phone viewports, incl. the story in the browser.
- German, French, Spanish, Italian and European English ROMs: ROM `pnpm test` passes as on the US game (the replays wait on the game, the tests
  name texts by id); the Game Corner's slot replays skip, as the European builds have no slot machines. ROM `pnpm test:browser` passes on German and
  European English too (the specs look their words up); in French, Spanish, Italian, Japanese and Korean the specs of the menus, texts, battles and the import ran.
- Japanese and Korean ROMs: the ROM tests pass too; those that read the US game's own files or places skip.
