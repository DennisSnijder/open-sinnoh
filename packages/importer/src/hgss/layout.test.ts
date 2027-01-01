import { sha1Hex, type NitroFs } from '@opensinnoh/nds';
import { expect, it } from 'vitest';
import { ARM9_RAM, HgssCode, type HgssPin } from './layout.ts';

const AT = 0x1000;
const DATA = 0x2000;
const LIST = 0x1100;
const table = Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 1);
const pointersTo = (at: number) => new Uint8Array(new Uint32Array([ARM9_RAM + at, ARM9_RAM + at + 8]).buffer);

/** An English ARM9 with a table in its constants and one of pointers to them in its data, moved by so many bytes. */
function code(constants: number, data: number): HgssCode {
  const arm9 = new Uint8Array(0x3000);
  arm9.set(table, AT + constants);
  arm9.set(pointersTo(LIST + constants), DATA + data);
  return new HgssCode({ arm9Code: () => arm9 } as unknown as NitroFs, { edition: 'soulsilver', language: 'en' });
}

it('finds a table a few words from its place by its SHA-1, also one whose pointers moved by another distance', async () => {
  const constants: HgssPin = { where: 'arm9', at: AT, size: table.length, sha1: await sha1Hex(table) };
  const data: HgssPin = { where: 'arm9-data', at: DATA, size: 8, sha1: await sha1Hex(pointersTo(LIST)), pointers: { from: 0, every: 4 } };
  for (const [c, d] of [[0, 0], [8, 0], [8, 32], [-64, 64]] as const) {
    const rom = code(c, d);
    expect(await rom.table(constants, 'constants')).toEqual(table);
    // As they are in this ROM, for who follows them.
    expect(await rom.table(data, 'data')).toEqual(pointersTo(LIST + c));
  }
  await expect(code(68, 0).table(constants, 'constants')).rejects.toThrow(/ROM table constants at arm9:0x1000 has SHA1 \w+, expected/);
  await expect(code(2, 0).table(constants, 'constants')).rejects.toThrow('ROM table constants');
});
