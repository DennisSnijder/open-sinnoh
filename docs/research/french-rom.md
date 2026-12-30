# French Platinum (CPUF rev 0)

Research date: 2026-12-30. The Version Platine imports with the US importer and a layout of its own, as the
[German one](german-rom.md) does; only what differs from German is here.

- **Header:** `POKEMON PL`, CPUF, revision 0. The dump we measured lacks the 168-byte signature in the header; the whole dump's
  SHA-1 (the public one) is accepted too. Both are in `packages/nds/src/supported-roms.ts`.
- **Files:** the German build's list, its 32 localized files in `/resource/fra/`. arm9 and the overlays are not compressed.
- **Text:** 724 banks with the US message counts, every character known. Language id 3.
- **Tables:** 124 of the 191 pins are elsewhere than in US (`packages/importer/src/layouts/platinum-fr.ts`). The shifts: arm9 +0x88 / +0x1dc,
  ov5 +0x8 (weather +0x20), ov16 +0x100 / +0x108, ov17 +0x4, ov7 −0x48; ov81 −0x4; ov99 −0x50. Placed by hand (`tools/relocate-pins.ts`): the staff credits (224 rows) and the Battle Factory's
  two pools, which are the same bytes in all four localized builds, and the healthbox parts at 0x34674 (the level mark and the
  status icons are its own; 54 of the 78 tiles are the US ones).
- **Order:** the Pokédex A–Z, its letter groups and every Easy Chat list are what `Intl.Collator('fr', { ignorePunctuation: true })` gives,
  with no difference.
- **Game Corner:** no slot machines and blank machine art, as in every European build.
- **Its own characters** are the ordinals' raised letters (1er, 2e), which the ROM's font draws in the characters ¹ ² ³ ⁴; a
  screen reader and the Modern menus get the letters (`spokenText`).
- **Mystery Gift's phrase** in Jubilife TV's questionnaire has its own order: TOUS HEUREUX, CONNEXION Wi-Fi (US: EVERYONE HAPPY,
  WI-FI CONNECTION).
