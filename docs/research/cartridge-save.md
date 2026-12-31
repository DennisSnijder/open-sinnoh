# Platinum cartridge saves

2026-12-24, writing added 2026-12-30. The layout of a Pokémon Platinum save as the cartridge's flash holds it, and what the
import, the export and the update (`packages/cart-save`) do with each part. Reader and writer share the tables in
`layout.ts`.

Source: pret/pokeplatinum (local `reference-projects/pokeplatinum`), for names, offsets and understanding only:
`src/savedata.c` and `src/savedata/save_table.c` (blocks, footers, which copy), the structures under `include/`, and the
code that reads them. **(inferred)** marks what was reasoned, not read. The order and sizes of the general block's parts are
checked against the ROM's own save table and size functions by `tests/integration/cart-save.rom.test.ts`; the fields inside
the parts come from the structures and are checked against two real saves of the US game (section 7).

## 1. The file

512 KiB. Two copies, at 0x00000 and 0x40000. What emulators and tools put after it (DeSmuME's `.dsv` footer, the padding of
a larger dump) or before it (Action Replay's `.duc` header) is left out. A dump of 256 KiB holds the first copy alone: it is
read, and the player is told that the newest save may have been in the other half.

| Block | In each copy | Size | Holds |
| --- | --- | --- | --- |
| General (id 0) | 0x00000 | 0xCF2C | everything but the boxes |
| Storage (id 1) | 0x0CF2C | 0x121E4 | the PC boxes |
| Hall of Fame | 0x20000 | 0x2AB0 + 16 | 30 teams, the count |
| Battle Hall | 0x23000 | 0xBA0 + 16 | u32 key, then a streak per species for single, double and multi |
| Battle recordings | 0x22000 + 0x2000 × id (2–5) | 0x1D50 + 16 | not read |

A block's last 20 bytes: u32 save counter, u32 write counter, u32 size, u32 signature 0x20060623 (Korean games
0x20070903), u8 id, u16 CRC-16-CCITT (start 0xFFFF) of the block without the footer. The blocks from 0x20000 on have u32
signature, u32 counter, u32 size, u16 id, u16 CRC. The general block says of each of those whether it was ever made, and the
key it must have (Misc, from 0x75C there: the key now, the key before, a byte each for "made").

**Which copy** (`SaveData_LoadCheck`). The newest whole general and storage block (the counters wrap) when their save
counters match; a quick save writes the general block alone and leaves that counter. When they do not match: with both
general blocks whole, the older one with the newest storage block (a save cut off between its blocks; after damage the two
can be of different saves); with one whole block of each, those two; with one general and two storage blocks, the pair that
matches, or nothing. The player is told when a part was damaged, and when the boxes may not fit the party. A block that
was never written is not damage: one byte throughout, or a footer of 0xff, which the first save puts in all four.

Checked against the ROM's own save code, run in an interpreter (now `tests/nds-cpu.ts` and `tests/original-save.ts`): over
2,121 files left by made-up play
(full and quick saves, power cuts, a flipped bit) and 1,500 with random counters and damage, it loads the same blocks as ours
or, like ours, none. Its setters and its save routine also wrote files whose fields the import read back.

**Refused**, each with its own words: less than 256 KiB; Diamond/Pearl (general block 0xC100) and HeartGold/SoulSilver (0xF628),
told by the size and signature in their footers; a Korean Platinum's save when the loaded game is not the Korean one; no footer at all; never saved on; no whole pair; a save inside a Battle Frontier challenge (a
`VAR_BATTLE_*_LOBBY_LOAD_ACTION` is not 0; its half-played state has parts we do not read).

## 2. The Pokémon

136 bytes in a box, 236 in the party and Day Care (there with Mail and steps instead). u32 personality, u16 flags, u16
checksum, then four blocks of 32 bytes in an order picked by `(pid >> 13 & 31) % 24`, encrypted with the game's LCRNG
seeded with the checksum. The party's 100 bytes more (status, level, HP, stats, Mail, Ball Capsule) are encrypted with the
personality. A wrong checksum is a Bad Egg.

## 3. What goes where

Offsets are in the general block. Numbers become ids through the records' `sourceIndex`.

| Part | At | Ours |
| --- | --- | --- |
| System | 0x0000 | the clock (`gameTime`), `startDate`, Hall of Fame debut, Mystery Gift unlocked |
| Player | 0x0064 | options, name, trainer id, money, gender, badges, look, coins, play time (its language: section 4) |
| Party | 0x0098 | `party`, level, HP, stats and status as stored |
| Bag | 0x0630 | the eight pockets, the registered item |
| Vars, flags | 0x0DAC | all 288 vars from 0x4000 and 2,912 flags, by number |
| Pokétch | 0x1160 | apps, colour, steps, alarm, calendar, markers, dot art, history |
| Field state | 0x1280 | place, previous map, cave exit, last Pokémon Center, weather, shoes, Bicycle gear, Surf, Safari |
| Pokédex | 0x1328 | seen, caught, forms and genders in the order seen |
| Day Care | 0x1654 | both Pokémon with their steps, the Egg |
| Misc | 0x20C4 | berry patches, the map's puzzle, the rival's name, the tablet |
| Map objects | 0x2858 | people where they stood, the follower, the player's height |
| Underground | 0x3C60 | bags, PC, base, buried spheres, traps, records |
| Image clips | 0x4644 | accessories and backdrops |
| Mailbox, Poffins | 0x4E80, 0x52E8 | the same |
| Daily random | 0x5610 | `gameTime.dailyRandom` |
| Journal, trainer card | 0x5720, 0x5B88 | ten pages; the signature |
| Game records | 0x61B0 | score and counters (encrypted) |
| Seals | 0x6374 | counts and capsules |
| Frontier | 0x68E0 | points, records, streaks and ranks; the Battle Hall's streak per species from its own block |
| Special encounters | 0x7F24 | honey trees, Poké Radar, swarm, Trophy Garden, roamers, Repel |
| Easy Chat words | 0xCEB0 | the tough words |
| Boxes | storage 0 | 18 boxes, names, wallpapers; level and stats worked out, full HP as from the PC |

Places a Pokémon was met are numbered by map label; ours are zones, so a label becomes its outdoor map (the houses share
it).

**People.** A saved object is found again by its map, local id and, for a copy of a neighbouring map's object, that
map (script 0xFFFF, the map in its flag). Three stand-ins on Route 204's border are copies in our maps only; the cartridge
has them as the map's own. The rest the game adds beside its maps' objects are unseen camera targets, so leaving those out
shows nowhere and is not on the list below.

**The place.** The player goes on where they stood, except in link rooms, the Underground, the Distortion World and the Battle
Tower's inside, in the middle of the Veilstone Gym, or on a map or tile we do not have. Then the import sets what
the game itself uses to move a player it cannot leave in place (`FLAG_COMMUNICATION_CLUB_ACCESSIBLE` and the special
location) to the tile outside the last Pokémon Center, and the load goes there.

## 4. Not brought over

The player reads these in the summary, with how many, when there are any:

- the place, when it was moved; the newest save, when a copy was damaged; that the PC boxes may not fit the party
- damaged Pokémon (Bad Eggs, or a species past 493)
- items, moves, flags or vars the records do not have
- where a Pokémon or Egg came from when that is no map of ours (Kanto, Hoenn, Johto, events). A link trade, a far away land and
  the givers of Eggs (the Day Care couple, Riley, Cynthia) have numbers of their own and lose nothing
- the Pokémon on the GTS, those waiting in Pal Park
- Wonder Cards (Mystery Gift stays unlocked), contest and dress-up photos, TV reports, Chatot's recorded cry
- the Battle Hall's streak of each species, when its block is damaged or of another save
- always: the text speed (ours is the device's), the Pal Pad, link and Wi-Fi records with others, battle recordings

Not told, as nothing shows it: the game a Pokémon was caught in (its memo names Kanto, Hoenn or Johto for a guest on the DS),
and the name of a Pokémon without a nickname from another language's game, which goes by its name in the loaded game.

**Language.** Every Platinum has the same layout, and every one but the Korean the same signature. A Korean save is read and
written with the Korean ROM alone; no real one was at hand: ours were loaded and saved over by that ROM's own save code
(`tests/original-save.ts`), and its new-game save is ours byte for byte but for the clock and the random seeds. The trainer has a language byte that the game
never checks when it loads (only the trainer card, TV reports, Underground flags and the link read it), and tools leave
anything in it, so the import does not ask either: any of the other saves goes with any ROM. A Pokémon's language is in our
state; the trainer's, a Mail's and those of the Pokédex's foreign entries are in the rest (below). Names of every language
are read: the table has the kana and the Korean syllables too.

**The rest.** What the file says and our state has no field for stays with what it is about, in an optional list `cartridge` on
the Pokémon, the Mail and the state (contracts 0.145.0, no new save version): threes of the place, what our writer puts
there, and what the file has. An export puts the file's value back wherever the writer still says the same; a name goes back
whole or not at all. So a Pokémon nobody touched goes out with exactly the bytes it came in with: the game it was caught
in, a species name in another language, letters behind the end of a name, the ground it was met on, a met place that is no
map, HeartGold's shiny leaves. Of the general block (`GENERAL_REST` in `rest.ts`) that covers Wonder Cards, the Pal Pad, GTS,
Pal Park, TV reports, photos, Chatot's cry, records with others and the Pokédex's languages: the game here does not show them, the
cartridge has them again. Not in it: the DS's address, its owner's birthday and the network account (theirs, not the save's),
the map with its people, and lists our state closes up. The Pokémon of a normal save cost 0.1 KB each and a save 2 to 15 KB.

Our own random streams start new, so what comes next is not what the cartridge would have rolled.

## 5. Written: our save as a file

`exportCartSave` starts from the save a new game of the original has (`new-game.ts`), fills in all of section 3, and writes
both copies with the boxes, the Hall of Fame, the Battle Hall's list, counters, footers and checksums, with the rest of an imported save (section 4) put back. So what we do not keep (Wi-Fi, the Pal Pad, the
GTS, the Union Room, Pal Park, battle videos and so on) holds what the original's own init functions put there. The ROM test
compares that start with the ROM's, byte for byte: only the clock and four random seeds differ.

Refused: a save inside a Battle Frontier challenge (as in the import, and a challenge we keep on leaving the game), one with nobody in the party that Platinum has, and
one of another game than Platinum.

The place is kept when the game can take it up there: on foot in a Sinnoh map, on a tile that can be stood on, at the
floor's own height, with no partner and with nothing of the map's own in motion (a gym's lifts, the Distortion World).
Else the file goes on outside the last Pokémon Center, as in section 3; the same special location is set in every file, for
an emulator's game that finds its player badly placed.

**The list the player reads before the file is made**, with how many:

| Left out | Why |
| --- | --- |
| the place, when it was moved | above |
| Johto: badges, Pokégear, story, its Journal pages; what mods kept | no such records in Platinum |
| Pokémon, items and moves of Johto or of mods | the same. A Pokémon loses only the move or the item; one that Platinum has no species for stays out |
| where a Pokémon came from, when met in a mod's place | the file says a place unknown, or a link trade. One met in Johto keeps its place there, as one traded over from HeartGold does |
| letters the game's font lacks | a ? stands for each |
| Wonder Cards got here and gifts not picked up | ours are not the original's cards, which are signed data with a script |
| contest and dress-up photos, TV reports | we keep them in another form than the original's records |
| cheats that are on | OpenSinnoh's own switches; what they gave (money, items, Pokémon) goes along like any other |
| text speed; where the people of the map stand | the device's; set up anew on arrival, as after a map change |

Not told, as it shows in small things or not at all: the order in which species were seen, which gender of a form came first
(the order of the Pokétch's apps too), Cherrim's sunny form as seen (saves of early versions have it, Platinum does not count it), the houses' own met places (Platinum names the town for them as well), our own random
streams, the Bicycle (the player gets off), the colours of a Mail's Pokémon icons, and our options and achievements, which
are the device's.

## 6. Back again: a file taken into the save it came from

`updateFromCart`. Offered beside replacing when trainer id, secret id and name are the same. The save here is written and
read back; where the player's file says the same as that, the save here stays, down to what no file holds; where it says
something else, it was played on or edited, and the file is right.

| | |
| --- | --- |
| Always the file's, when it changed | party, boxes, bag by pocket, money, coins, Pokédex, Berries, Poffins, Underground, Frontier points, records, options |
| Together, by whether the file was played on (place, flags, vars or play time differ) | the player's place, the story flags and vars, partner, weather, the people |
| Always the save's | Johto's badges, flags, vars, items, roamers and Pokégear; mods' flags, items and Pokémon; Wonder Cards, photos, TV, cheats; the Hall records of guests; the random streams |

A Pokémon is known again by personality and first trainer, each once, and gets back its Johto item (unless it holds another
now: then the item goes to the Bag), a mod's move (unless its moves were changed), and its exact met place. A Pokémon only
we have returns to its slot, or a free one; one that has no room is counted for the player before the question. Journal pages
from Johto are kept only when the file's Journal is unchanged, since the ten pages are one run of days.

**What is not merged.** A file with less play time, a Platinum badge fewer or fewer Hall of Fame entries: Johto needs what
Sinnoh had by then, so it can only replace. A save in the middle of a Frontier challenge, or with a partner in Johto when the
file was played on. Nothing guesses which of two edits is meant.

The save as it was becomes an earlier save (`save-copy.ts`), for an update as for a replacement.

## 7. What was checked

- The ROM's own save code loads our files whole and holds the same bytes; it reads every Pokémon of a full party and a sample
  of a full PC as ours are (gender aside: it looks that up in the game's files, which the interpreter has not); it saves over our
  file, and our import reads that back to the same state (`tests/integration/cart-export.rom.test.ts`).
- 1,017 saves left by made-up play and 921 from the replays: out and back with nothing lost but the list above, a second file
  equal byte for byte, and each save updated with its own file equal to itself. The old-saves tests repeat it with
  the saves of every release.
- Two real saves of the US game, one a normal playthrough and one with codes used on it: both load in the ROM's save code before
  and after, every one of their Pokémon (party, boxes, Day Care) comes out byte for byte, and every other difference between file and
  export is one of: the DS and its owner, the map set up anew (its people, the trail behind the player, the special location),
  counters, keys and checksums, letters behind the end of a box name, and values no game can make in the Underground's lists. They
  showed four faults, now fixed: the language check, the origin game and foreign names of Pokémon, the Battle Hall ranks (two to
  a word, not four), and the Pokétch history's icon for species with forms. Played on from both, headless (every menu, all 18
  boxes, over 500 maps, wild battles, saving) and in the browser on a desktop and a phone.
- **Not checked:** PKHeX (its legality check may ask about encounters: for a Pokémon caught here we write no terrain), an emulator,
  a cartridge. On another DS the game notices another owner and holds daily events back for 24 hours, as it does for any save
  moved between consoles.
