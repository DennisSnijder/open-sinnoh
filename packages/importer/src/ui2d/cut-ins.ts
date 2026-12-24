/**
 * The encounter cut-ins' art (decomp overlay005/encounter_effect_core.c; /graphic/field_encounteffect.narc, whose order is
 * res/trainers/classes/field_encounteffect.order), as `cut_in/*` sheets:
 * - `ball` (64 px) and `ball_large` (128 px; cells whole, top half, bottom half): the Poké Balls of the trainers' cut-ins.
 *   `galactic`: the Team Galactic bosses' emblem.
 * - `<leader>_banner` (the BG strip that scrolls behind a Gym Leader) and `<leader>_mugshot`.
 * - `<elite>_banner` (animation 0 the player's side, 1 the foe's) and `<elite>_mugshot`: the Elite Four and Cynthia.
 * - `player_male`, `player_female`: the player's picture facing the Elite Four. `vs`: the letters, filled and as an outline.
 *   `name`: a swatch whose `textColors` are the foe's name's.
 * The two particle files behind the Elite Four's pictures are the `cut-in` particle systems (battle/anim.ts). The Frontier
 * Brains' pictures come with the Battle Frontier (frontier.ts); the water, cave and legendary cut-ins have no art.
 */
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { PaletteRam, readNcgr, readNclr, readNscr, renderScreen, rgb555 } from './nitro2d.ts';
import type { Sheets } from './sheets.ts';

export const CUT_IN_ART = { path: '/graphic/field_encounteffect.narc', count: 155 };
export const CUT_IN_LEADERS = ['roark', 'gardenia', 'wake', 'maylene', 'fantina', 'candice', 'byron', 'volkner'];
/** Each one's banner palette; the picture is the same. */
const LEAGUE = { aaron: 39, bertha: 43, flint: 44, lucian: 45, cynthia: 46 };
export const CUT_IN_LEAGUE = Object.keys(LEAGUE);
/** The first member of: the leaders' banners (NCLR, NCGR, NSCR) and mugshots, the league's mugshots, the player's (NCLR, NCGR, NCER, NANR). */
const FIRST = { banner: 15, mugshot: 55, leagueMugshot: 87, player: 147 };

const hex = (c: number) => `#${rgb555(c).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

export function importCutInArt(fs: NitroFs, sheets: Sheets): void {
  const narc = readNarc(fs.file(CUT_IN_ART.path));
  if (narc.length !== CUT_IN_ART.count) throw new Error(`${CUT_IN_ART.path}: ${narc.length} members, expected ${CUT_IN_ART.count}`);
  const obj = (name: string, nclr: number, ncgr: number, ncer = ncgr + 1, nanr = ncgr + 2) => sheets.obj(`cut_in/${name}`, narc, { nclr, ncgr, ncer, nanr });
  obj('ball', 0, 2, 4, 3);
  obj('ball_large', 0, 5, 7, 6);
  obj('galactic', 1, 8, 10, 9);
  obj('vs', 51, 52);
  const colors = readNclr(narc[11]!).colors;
  sheets.add('cut_in/name', [{ width: 1, height: 1, rgba: new Uint8Array(4), originX: 0, originY: 0 }], { textColors: [{ fg: hex(colors[1]!), shadow: hex(colors[2]!) }] });
  CUT_IN_LEADERS.forEach((name, i) => {
    const at = FIRST.banner + i * 3;
    const screen = readNscr(narc[at + 2]!);
    // The game shows the whole map with its first palette.
    const image = renderScreen({ ...screen, entries: screen.entries.map((e) => e & 0x0fff) }, readNcgr(narc[at + 1]!), new PaletteRam().load(readNclr(narc[at]!), 0, 32));
    sheets.image(`cut_in/${name}_banner`, { width: screen.width, height: screen.height, rgba: image });
    obj(`${name}_mugshot`, FIRST.mugshot + i * 4, FIRST.mugshot + i * 4 + 1);
  });
  Object.entries(LEAGUE).forEach(([name, palette], i) => {
    obj(`${name}_banner`, palette, 40);
    obj(`${name}_mugshot`, FIRST.leagueMugshot + i * 4, FIRST.leagueMugshot + i * 4 + 1);
  });
  ['male', 'female'].forEach((gender, i) => obj(`player_${gender}`, FIRST.player + i * 4, FIRST.player + i * 4 + 1));
}
