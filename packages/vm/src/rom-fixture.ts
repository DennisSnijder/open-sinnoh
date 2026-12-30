/** ROM access for ROM-gated tests (OPENSINNOH_NDS_ROM). Test-only helper; nothing here is committed data. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { NitroFs, ownBanks, readNarc, SUPPORTED_ROMS, TEXT_BANKS, usBank } from '@opensinnoh/nds';

export const romPath = process.env.OPENSINNOH_NDS_ROM;

/**
 * Map header table in arm9 (docs/research/rom-and-map-formats.md §4): 593 × 24 B, at 0xE601C in US rev 0 (and the
 * European English build, the same arm9) and further on in the localized builds (by game code), checked by the same SHA1 as the importer's `TABLES.zoneHeaders` and its layouts
 * (the importer depends on this package, so they cannot be imported here). The Asian builds' headers name other text banks, so other bytes.
 */
const MAP_HEADERS_OFFSETS: Record<string, number> = { CPUE: 0xe601c, CPUD: 0xe6074, CPUF: 0xe60a4, CPUS: 0xe60b0, CPUI: 0xe6038, CPUJ: 0xe56f0, CPUK: 0xe6aa4 };
const MAP_HEADER_COUNT = 593;
const MAP_HEADERS_SHA1 = '4a54ec61a43d4cfb684f5c6e9a93ca0866929f04';
const ASIAN_MAP_HEADERS_SHA1: Record<string, string> = { CPUJ: '9387656e325ba96b8383dd49ca5c68a5539e7881', CPUK: '362cd71712cc2449c546e6f39b1e9c077cbd1acf' };

export interface RomScripts {
  members: Uint8Array[];
  /** By our (US) bank number; null: the build lacks it (nds text-banks.ts). */
  banks: (Uint8Array | null)[];
  headers: { scripts: number; init: number; msg: number }[];
  mapTextBanks: Map<number, number>;
  /** The ROM header's game code (CPUE US and European English, CPUD German, CPUF French, CPUS Spanish, CPUI Italian, CPUJ Japanese, CPUK Korean) and revision (European English: 10). */
  gameCode: string;
  revision: number;
}

export function loadRomScripts(): RomScripts {
  if (!romPath) throw new Error('OPENSINNOH_NDS_ROM not set');
  const rom = new Uint8Array(readFileSync(romPath));
  const fs = new NitroFs(rom);
  const members = readNarc(fs.file('/fielddata/script/scr_seq.narc'));
  const own = readNarc(fs.file('/msgdata/pl_msg.narc'));
  const build = Object.values(SUPPORTED_ROMS).find((r) => r.gameCode === fs.header.gameCode && r.revision === fs.header.version);
  if (!build) throw new Error(`no supported ROM has game code ${fs.header.gameCode} revision ${fs.header.version}`);
  const numbers = ownBanks(TEXT_BANKS[build.language], own.length);
  const banks = numbers.map((n) => (n === null ? null : own[n]!));
  const MAP_HEADERS_OFFSET = MAP_HEADERS_OFFSETS[fs.header.gameCode];
  if (MAP_HEADERS_OFFSET === undefined) throw new Error(`no map header table offset for game code ${fs.header.gameCode}`);
  const arm9 = rom.subarray(fs.header.arm9Offset, fs.header.arm9Offset + fs.header.arm9Size);
  const table = arm9.subarray(MAP_HEADERS_OFFSET, MAP_HEADERS_OFFSET + MAP_HEADER_COUNT * 24);
  const sha1 = createHash('sha1').update(table).digest('hex');
  const expected = ASIAN_MAP_HEADERS_SHA1[fs.header.gameCode] ?? MAP_HEADERS_SHA1;
  if (sha1 !== expected) throw new Error(`map header table has SHA1 ${sha1}, expected ${expected}`);
  const v = new DataView(arm9.buffer, arm9.byteOffset, arm9.byteLength);
  const headers = [];
  for (let i = 0; i < MAP_HEADER_COUNT; i++) {
    const o = MAP_HEADERS_OFFSET + i * 24;
    headers.push({ scripts: v.getUint16(o + 4, true), init: v.getUint16(o + 6, true), msg: usBank(numbers, v.getUint16(o + 8, true)) });
  }
  const mapTextBanks = new Map<number, number>();
  for (const h of headers) {
    const prev = mapTextBanks.get(h.scripts);
    if (prev !== undefined && prev !== h.msg) continue; // shared file with differing banks: first header wins
    mapTextBanks.set(h.scripts, h.msg);
  }
  return { members, banks, headers, mapTextBanks, gameCode: fs.header.gameCode, revision: fs.header.version };
}
