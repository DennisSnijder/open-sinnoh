import type { StaffCredits } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { readNarc, sha1Hex, type NitroFs } from '@opensinnoh/nds';
import type { Image } from '../ui2d/compose.ts';
import { screenImage } from '../ui2d/menus.ts';
import type { Sheets } from '../ui2d/sheets.ts';

/**
 * HeartGold's credits (credits.c, overlay 76; art a/2/6/3): the staff pages with their times, the six borders with their
 * dancing Pokémon, the sixteen small scenes, THE END.
 */
const ART = { path: '/a/2/6/3', count: 192 };
const OVERLAY = 76;
const TABLES = {
  /** sPageTimings: {u16 frame, u16 frames} × 43. */
  pages: { ram: 0x021e6fe8, size: 43 * 4, sha1: 'd11fcc136dcff5ff86b16ffc7c195d01423f5bb5' },
  /** sCreditMsgLines: {u16 page, u8 x, u8 y, int message} × 251, the first the game's title. */
  lines: { ram: 0x021e7334, size: 251 * 8, sha1: 'a1cf0e403ff0eee29bfcd10d56e1e8f31da525e1' },
  /** sCutscenes: {u8 sheets, u8 sprites, u8 sheet[6], 16 × {u16, u8 sheet's place, u8 sequence, s16 x, s16 y, u32 frame}} × 16. */
  cast: { ram: 0x021e7b0c, size: 16 * 200, sha1: 'b36d578c98187916f87d83a14d29e6a82ae0c356' },
  /** sSceneTransitionTimings: the frames the border changes, × 5. */
  scenes: { ram: 0x021e6ec0, size: 20, sha1: 'cafd22579d457bbaec56c6412037d919059474b9' },
} as const;
const FRAMES = 4976;
/** The borders' screens (behind, in front) on tiles 5, and each one's dancer's sequence. */
const BORDERS = [[8, 7, 6], [18, 17, 1], [10, 9, 2], [16, 15, 4], [14, 13, 3], [12, 11, 5]] as const;
const [TILES, PALETTE] = [5, 4];
const CLOUD = 7;
const END = { screen: 19, tiles: 6 };
/** sCutsceneSpriteGfxFileIds: sprite i's palette, and its characters, cells and animations. */
const CAST = { palettes: 150, art: 23, sheets: 42 };
/** The player's sprite and the friend's, which change places for a girl. */
const [PLAYER, FRIEND] = [5, 7];
/** A sprite's animation runs two frames a tick (Sprite speed). */
const SPEED = 2;

/** `text(n)`: the credits' message n; `music(name)`: a sequence. */
export async function importHgssCredits(fs: NitroFs, sheets: Sheets, text: (n: number) => Id, music: (name: string) => Id): Promise<StaffCredits> {
  const code = fs.overlayCode(OVERLAY);
  const ram = fs.overlays().find((o) => o.id === OVERLAY)!.ramAddress;
  const table = async (key: keyof typeof TABLES): Promise<DataView> => {
    const t = TABLES[key];
    const bytes = code.subarray(t.ram - ram, t.ram - ram + t.size);
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new Error(`ROM table credits ${key} at ${OVERLAY}:0x${t.ram.toString(16)} has SHA1 ${got}, expected ${t.sha1}`);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  const narc = readNarc(fs.file(ART.path));
  if (narc.length !== ART.count) throw new Error(`${ART.path}: ${narc.length} members, expected ${ART.count}`);

  const times = await table('pages');
  const pages = Array.from({ length: times.byteLength / 4 }, (_, i): StaffCredits['pages'][number] => ({ at: times.getUint16(i * 4, true), frames: times.getUint16(i * 4 + 2, true), lines: [] }));
  const lines = await table('lines');
  for (let o = 0; o < lines.byteLength; o += 8) {
    const page = pages[lines.getUint16(o, true)];
    if (!page) throw new Error(`credits: a line of page ${lines.getUint16(o, true)} of ${pages.length}`);
    page.lines.push({ text: text(lines.getInt32(o + 4, true)), x: lines.getUint8(o + 2), y: lines.getUint8(o + 3) });
  }

  const changes = await table('scenes');
  const scenes = BORDERS.map(([behind, front, dancer], i) => ({
    at: i === 0 ? 0 : changes.getInt32((i - 1) * 4, true),
    border: sheets.image(`credits/border_${i}`, over(screenImage(narc, behind, TILES, PALETTE, false), screenImage(narc, front, TILES, PALETTE, false))),
    dancer,
  }));

  const cell = (i: number, colours = i) => ({ nclr: CAST.palettes + colours, ncgr: CAST.art + 3 * colours, ncer: CAST.art + 1 + 3 * i, nanr: CAST.art + 2 + 3 * i });
  const cast = Array.from({ length: CAST.sheets }, (_, i) => sheets.obj(`credits/cast_${i}`, narc, cell(i)));
  const girl = new Map([
    [PLAYER, sheets.obj(`credits/cast_${PLAYER}_girl`, narc, cell(PLAYER, FRIEND))],
    [FRIEND, sheets.obj(`credits/cast_${FRIEND}_girl`, narc, cell(FRIEND, PLAYER))],
  ]);
  const ticks = (sheet: Id, sequence: number) => {
    const s = sheets.records.find((r) => r.id === sheet)!.animations![sequence];
    if (s?.mode !== 'forward') throw new Error(`credits: ${sheet} sequence ${sequence} does not end`);
    return Math.ceil(s.frames.reduce((n, f) => n + f.ticks, 0) / SPEED);
  };
  const rows = await table('cast');
  const cutscenes = Array.from({ length: rows.byteLength / 200 }, (_, i): StaffCredits['cutscenes'][number] => {
    const at = i * 200;
    const sprites = Array.from({ length: rows.getUint8(at + 1) }, (_, k) => {
      const o = at + 8 + k * 12;
      const n = rows.getUint8(at + 2 + rows.getUint8(o + 2));
      const female = girl.get(n);
      return { sheet: cast[n]!, ...(female ? { girl: female } : {}), sequence: rows.getUint8(o + 3), x: rows.getInt16(o + 4, true), y: rows.getInt16(o + 6, true), at: rows.getUint32(o + 8, true) };
    });
    // A scene stays until the last of its animations has ended.
    return { until: Math.max(...sprites.map((s) => s.at + ticks(s.sheet, s.sequence))), sprites };
  });

  return {
    music: music('SEQ_GS_ENDING'),
    endMusic: music('SEQ_GS_ENDING2'),
    frames: FRAMES,
    pages,
    scenes,
    dancers: sheets.obj('credits/dancers', narc, { nclr: 0, ncgr: 1, ncer: 2, nanr: 3 }),
    cloud: CLOUD,
    cutscenes,
    end: sheets.image('credits/end', firstScreen(screenImage(narc, END.screen, END.tiles, PALETTE, true))),
  };
}

/** What the DS shows of a 256 px high screen: below its 192 lines lie the unused tiles. */
const firstScreen = (i: Image): Image => ({ width: i.width, height: 192, rgba: i.rgba.slice(0, i.width * 192 * 4) });

/** `front` drawn over `behind`, of one size. */
function over(behind: Image, front: Image): Image {
  const rgba = new Uint8Array(behind.rgba);
  for (let p = 0; p < rgba.length; p += 4) if (front.rgba[p + 3]) rgba.set(front.rgba.subarray(p, p + 4), p);
  return { ...behind, rgba };
}
