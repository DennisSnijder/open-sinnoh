# HeartGold and SoulSilver ROMs for the `hgss` add-on

Research date: 2026-12-30. What the add-on (`importHgssAddon`) reads, in which ROMs we measured it, and how to add another.
The hidden HeartGold game (`importHeartGold`) takes the US HeartGold only.

## The ROMs

All are revision 0 (`HGSS_ROMS`, `packages/nds/src/supported-roms.ts`; the SHA-1s are in the README).

| | English (US) | German | Spanish | Italian |
| --- | --- | --- | --- | --- |
| HeartGold | IPKE, measured | IPKD, by its SHA-1 | IPKS, measured | IPKI, measured |
| SoulSilver | IPGE, by its SHA-1 | IPGD, measured | IPGS, by its SHA-1 | IPGI, by its SHA-1 |

- **By its SHA-1** means that nobody here has seen the ROM. Its hash is a public list's, its language is measured on the other
  version, and the difference between the versions is known (below). We tried each one with the ROM of the same language that
  we have: with the other version's game code the import stops at the rock items' table, as it should; with that one table
  from the other version it goes through, and gives that version's encounters and rock items and, for the rest, what the measured ROM gives.
  A dump with anything else in it does not have the hash, and a table elsewhere would stop the import.
- **Dumps without the signature.** Some tools leave three header fields empty: 0x33c to 0x34f, 0x378 to 0x39f and 0xf80 to 0xfff
  (188 bytes). Our Spanish and German dumps are such; the US and Italian ones are whole, and the hash of the other kind is
  computed from them. The first field is the same 20 bytes in the US and the Italian ROM, the other two are each ROM's own, so
  the other kind of a ROM we have not seen can not be computed.
- **Refused:** French (IPKF, IPGF), European English, Japanese and Korean, and any other revision, in words that say which ones
  Johto takes (`S.rom.otherJohto`).

## What differs

- **Between the versions of a language** (the decomp's SHA-1 lists of both US builds, and the German SoulSilver beside three
  HeartGolds): three archives, none of which we read (`/a/0/7/5`, `/a/1/3/3`, and `/a/2/5/2`, Headbutt's), and a few bytes of the
  program. In overlay 1 only the rock items are others, at the same place (US HeartGold's with those changed has US
  SoulSilver's SHA-1). Both ROMs hold both versions' encounters, `/a/0/3/7` (HeartGold) and `/a/1/3/6` (SoulSilver), and both credits
  titles; the program picks. Every other pinned table is the same bytes at the same place.
- **The Spanish SoulSilver's tables are not at the Spanish HeartGold's places** (an import of it in January 2027 stopped at the followers'
  first table, and the bytes it found there are those 8 bytes before it in every version we have). So a version can push its tables a few
  bytes on, and `HgssCode.table` looks up to 64 bytes around a table's place for its SHA-1. Not seen: where the other tables of that
  ROM are.
- **Between the languages:** the 513 files are the same ones in the same order. The program is a little longer or shorter, so the tables
  move together (`HGSS_LAYOUTS`, `packages/importer/src/hgss/layout.ts`):

| From US | German | Spanish | Italian |
| --- | --- | --- | --- |
| ARM9 constants | −0x4c | −0x18 | −0x88 |
| ARM9 data | −0x20 | +0x20 | −0x60 |
| overlays 1, 10, 12 | same offsets inside, loaded 0x20 lower | 0x20 higher | 0x60 lower |
| staff rows of the credits (US 251) | 255 | 253 | 256, tables +4 |

- A table that holds pointers is checked after its pointers are put back to the US addresses, so its SHA-1 is the US one.
- **What the import gives** besides the words: signs and floor boards painted in the language (17 pictures and four land models;
  the Italian Ruins of Alph have one picture fewer), the credits' pictures and staff, and the names in the in-game trades.
  The US import is byte for byte what it was, so nobody imports again.
- The land models whose vertex count in the header is stale are 468, 475 and 476, and in English and Spanish 473 too.

## Adding a language

1. Get a dump, and check its SHA-1 with a list of known dumps. Note its game code and revision.
2. Look for the US table bytes in the decompressed ARM9 and overlays: one table gives the shift of its group, the others confirm it.
   The staff rows are the language's own: their count is the distance to the table after them.
3. Add the layout and the ROM, then import. A wrong place is an error with the table's name.
4. Compare the records with the US ones: only names, texts, the credits' lines and the trades may differ, and for SoulSilver
   encounters and rock items.
5. Run Johto's tests with it: `OPENSINNOH_HGSS_ROM=<rom> pnpm vitest run tests/integration/johto-`. The replays play the whole
   story, with that ROM's text lengths and wild Pokémon.
6. Our own words for Johto: `packages/game/src/johto-words/` (docs/translating.md). Without them Johto speaks its ROM's
   language but for what we wrote, which is English.
