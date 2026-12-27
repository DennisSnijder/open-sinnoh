# Platinum cartridge saves

2026-12-24. The layout of a Pokémon Platinum save as the cartridge's flash holds it, and what the one-way import
(`packages/cart-save`) does with each part.

Source: pret/pokeplatinum (local `reference-projects/pokeplatinum`), for names, offsets and understanding only:
`src/savedata.c` and `src/savedata/save_table.c` (blocks, footers, which copy), the structures under `include/`, and the
code that reads them. **(inferred)** marks what was reasoned, not read. The order and sizes of the general block's parts are
checked against the ROM's own save table and size functions by `tests/integration/cart-save.rom.test.ts`; the fields inside
the parts come from the structures and are not checked against a real cartridge save, as none was available.

## 1. The file

512 KiB. Two copies, at 0x00000 and 0x40000. What emulators and tools put after it (DeSmuME's `.dsv` footer, the padding of
a larger dump) or before it (Action Replay's `.duc` header) is left out. A dump of 256 KiB holds the first copy alone: it is
read, and the player is told that the newest save may have been in the other half.

| Block | In each copy | Size | Holds |
| --- | --- | --- | --- |
| General (id 0) | 0x00000 | 0xCF2C | everything but the boxes |
| Storage (id 1) | 0x0CF2C | 0x121E4 | the PC boxes |
| Hall of Fame | 0x20000 | 0x2AB0 + 16 | 30 teams, the count |
| Battle Hall wins, battle videos | 0x23000 on | | not read |

A block's last 20 bytes: u32 save counter, u32 write counter, u32 size, u32 signature 0x20060623 (Korean games
0x20070903), u8 id, u16 CRC-16-CCITT (start 0xFFFF) of the block without the footer. The Hall of Fame's footer is u32
signature, u32 counter, u32 size, u16 id, u16 CRC.

**Which copy** (`SaveData_LoadCheck`). The newest whole general and storage block (the counters wrap) when their save
counters match; a quick save writes the general block alone and leaves that counter. When they do not match: with both
general blocks whole, the older one with the newest storage block (a save cut off between its blocks; after damage the two
can be of different saves); with one whole block of each, those two; with one general and two storage blocks, the pair that
matches, or nothing. The player is told when a part was damaged, and when the boxes may not fit the party. A block that
was never written is not damage: one byte throughout, or a footer of 0xff, which the first save puts in all four.

Checked against the ROM's own save code, run in an interpreter outside this repository: over 2,121 files left by made-up play
(full and quick saves, power cuts, a flipped bit) and 1,500 with random counters and damage, it loads the same blocks as ours
or, like ours, none. Its setters and its save routine also wrote files whose fields the import read back.

**Refused**, each with its own words: less than 256 KiB; Diamond/Pearl (general block 0xC100) and HeartGold/SoulSilver (0xF628),
told by the size and signature in their footers; no footer at all; never saved on; no whole pair; a trainer of another
language than the loaded game (names and Mail are that language's); a save inside a Battle Frontier challenge (a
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
| Player | 0x0064 | options, name, trainer id, money, gender, badges, look, coins, play time |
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
| Frontier | 0x68E0 | points, records, streaks and ranks |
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
- where a Pokémon or Egg came from when that is no map of ours (link trades, HeartGold's places, events, the Day Care couple)
- the Pokémon on the GTS, those waiting in Pal Park
- Wonder Cards (Mystery Gift stays unlocked), contest and dress-up photos, TV reports, Chatot's recorded cry, the Battle Hall's record of each species
- always: the text speed (ours is the device's), the Pal Pad, link and Wi-Fi records with others

Not told, as nothing shows it: the game a Pokémon was caught in (its memo names Kanto, Hoenn or Johto for a guest on the DS),
and the name of a Pokémon without a nickname from another language's game, which goes by its name in the loaded game.

A save of any European or American Platinum has the same layout and signature; only the trainer's language differs, and with
the ROM of that language it loads. Pokémon of every language keep their names: the table has the kana and the Korean
syllables too.

Our own random streams start new, so what comes next is not what the cartridge would have rolled.
