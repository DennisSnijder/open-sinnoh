/**
 * Ethan's and Lyra's own pictures where Platinum has Lucas's and Dawn's, in the same shapes and under the same names:
 * - `field_cutin/player_male`, `_female`: Fly's and the field moves' cut-ins (/data/field_cutin.narc, after Lance's in the
 *   same file), cell for cell and animation for animation Platinum's (ui2d/town-map.ts);
 * - `cut_in/player_male`, `_female`: the player facing the Elite Four before the battle (/a/1/0/9, HeartGold's
 *   field_encounteffect), one cell of Platinum's size (ui2d/cut-ins.ts).
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import type { Sheets } from '../ui2d/sheets.ts';

const CUTIN = { path: '/data/field_cutin.narc', count: 26, male: { ncgr: 17, nclr: 6 }, female: { ncgr: 20, nclr: 7 } } as const;
const VS = { path: '/a/1/0/9', count: 242, male: { ncgr: 208, nclr: 207 }, female: { ncgr: 212, nclr: 211 } } as const;

export function importHgssPlayerPictures(fs: NitroFs, sheets: Sheets): void {
  for (const [name, art] of [['field_cutin', CUTIN], ['cut_in', VS]] as const) {
    const narc = readNarc(fs.file(art.path));
    if (narc.length !== art.count) throw new Error(`${art.path}: ${narc.length} members, expected ${art.count}`);
    for (const gender of ['male', 'female'] as const) {
      const { ncgr, nclr } = art[gender];
      sheets.obj(`${name}/player_${gender}`, narc, { ncgr, ncer: ncgr + 1, nanr: ncgr + 2, nclr });
    }
  }
}
