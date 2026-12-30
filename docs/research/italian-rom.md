# Italian Platinum (CPUI rev 0)

Research date: 2026-12-30. The Versione Platino imports with the US importer and a layout of its own, as the
[German one](german-rom.md) does; only what differs from German is here.

- **Header:** `POKEMON PL`, CPUI, revision 0. The dump we measured lacks the 168-byte signature in the header; the whole dump's
  SHA-1 (the public one) is accepted too. Both are in `packages/nds/src/supported-roms.ts`.
- **Files:** the German build's list, its 32 localized files in `/resource/ita/`. arm9 and the overlays are not compressed.
- **Text:** 724 banks with the US message counts, every character known. Language id 4.
- **Tables:** 124 of the 191 pins are elsewhere than in US (`packages/importer/src/layouts/platinum-it.ts`). The shifts: arm9 +0x1c / +0x15c,
  ov5 +0x10 (weather +0x20), ov16 +0x1c / +0x20, ov17 +0x4, ov7 −0x48; ov81 −0x4. Placed by hand (`tools/relocate-pins.ts`): the staff credits (224 rows) and the Battle Factory's
  two pools, which are the same bytes in all four localized builds, and the healthbox parts at 0x34588 (the level mark and the
  status icons are its own; 51 of the 78 tiles are the US ones).
- **Order:** the Pokédex A–Z, its letter groups and every Easy Chat list are what `Intl.Collator('it', { ignorePunctuation: true })` gives,
  with no difference.
- **Scripts:** 717 distinct commands, one fewer than the others: a Berry's name is put in with the item's command.
- **Game Corner:** no slot machines and blank machine art, as in every European build.
- **Mystery Gift's phrase:** CHIUNQUE FELICE, Wi-Fi CONNECTION (the last word is English in the ROM).
- **Moves:** twelve names are shortened in lists ("Att. Rapido") and written out when used ("usa Attacco Rapido!").
