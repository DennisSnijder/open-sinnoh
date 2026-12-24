/**
 * Johto's badges for the trainer card's page of them (pokeheartgold overlay_trainer_card_main.s, /a/0/4/9 `trainer_case`):
 * the main screen's OBJ set (NCGR 46, NCER 58, NANR 59; ov51_021E7FC4), where animation i turns badge i, and one NCLR per
 * badge from 32 (ov51_021E7FDC), its rows from polished to dull. `trainer_case/badges`: cell i is badge i (BADGE_ZEPHYR …
 * BADGE_RISING) facing the player, in the row Platinum's unpolished badges use.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { renderCell } from '../ui2d/compose.ts';
import { readNanr } from '../ui2d/nanr.ts';
import { readNcer } from '../ui2d/ncer.ts';
import { readNcgrData, readNclr } from '../ui2d/nitro2d.ts';
import type { Sheets } from '../ui2d/sheets.ts';

const CARD = { path: '/a/0/4/9', chars: 46, cells: 58, anims: 59, palette: 32, row: 1, badges: 8 };

export function importHgssBadges(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(CARD.path));
  const bank = readNcer(narc[CARD.cells]!);
  const chars = readNcgrData(narc[CARD.chars]!).data;
  const turns = readNanr(narc[CARD.anims]!);
  sheets.add(
    'trainer_case/badges',
    Array.from({ length: CARD.badges }, (_, i) => {
      const cell = bank.cells[turns[i]!.frames[0]!.cell];
      if (!cell) throw new Error(`HeartGold trainer card: no cell for badge ${i}`);
      return renderCell(cell, chars, readNclr(narc[CARD.palette + i]!).colors, { mapping: bank.mapping, palette: CARD.row });
    }),
  );
}
