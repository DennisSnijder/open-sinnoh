# Spanish Platinum (CPUS rev 0)

Research date: 2026-12-30. The Edición Platino imports with the US importer and a layout of its own, as the
[German one](german-rom.md) does; only what differs from German is here.

- **Header:** `POKEMON PL`, CPUS, revision 0. The dump we measured lacks the 168-byte signature in the header; the whole dump's
  SHA-1 (the public one) is accepted too. Both are in `packages/nds/src/supported-roms.ts`.
- **Files:** the German build's list, its 32 localized files in `/resource/spa/`. arm9 and the overlays are not compressed.
- **Text:** 724 banks with the US message counts, every character known. Language id 7.
- **Tables:** 123 of the 191 pins are elsewhere than in US (`packages/importer/src/layouts/platinum-es.ts`). The shifts: arm9 +0x94 / +0x1fc,
  ov5 +0x8 (weather +0x20), ov16 +0x100 / +0x108, ov17 +0x4, ov7 −0x48. Placed by hand (`tools/relocate-pins.ts`): the staff credits (224 rows) and the Battle Factory's
  two pools, which are the same bytes in all four localized builds, and the healthbox parts at 0x34674 (the level mark and the
  status icons are its own; 49 of the 78 tiles are the US ones).
- **Order:** the Pokédex A–Z, its letter groups and every Easy Chat list are what `Intl.Collator('es', { ignorePunctuation: true })` gives,
  with no difference.
- **Game Corner:** no slot machines and blank machine art, as in every European build.
- **Its own:** ¿ and ¡ open many texts and words. The Easy Chat files "¿QUÉ?" under Q: a word's letter is its first letter, not its first
  character; Ñ is under N, after it in the lists.
- **Mystery Gift's phrase** begins with the other pair: CONEXIÓN Wi-Fi, TODOS FELICES.
- **Level-up gains** are written "+ 3", with a space.
