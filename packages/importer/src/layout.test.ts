/** Tables a build's layout has not measured: found by their content or not used at all (never the US place). */
import { describe, expect, it } from 'vitest';
import { asId } from '@opensinnoh/core';
import { SUPPORTED_ROMS, sha1Hex } from '@opensinnoh/nds';
import { ACCESSORY_SHOP_ROW, isAccessoryShop, readAccessoryShop } from './accessory-shop.ts';
import { findFile, findTable, romBuild, romBuildOfHeader } from './layout.ts';
import { PLATINUM_TABLES } from './platinum.ts';

/** Two rows of our own: accessory 5 for 3 of berry 2, accessory 7 for 1 of berry 0. */
const TABLE = new Uint8Array(new Uint32Array([5, 2, 3, 7, 0, 1]).buffer);
const module = (...at: number[]) => {
  const bytes = new Uint8Array(400).fill(0xee);
  for (const a of at) bytes.set(TABLE, a);
  return bytes;
};

describe('unmeasured tables', () => {
  const find = async (bytes: Uint8Array) => findTable(bytes, { count: 2, size: ACCESSORY_SHOP_ROW, sha1: await sha1Hex(TABLE) }, isAccessoryShop);

  it('are found by their content, wherever they are', async () => {
    expect(await find(module(128))).toEqual(TABLE);
    expect(readAccessoryShop((await find(module(376)))!, (n) => asId(`t:BERRY_${n}`))).toEqual([
      { accessory: 5, berry: 't:BERRY_2', count: 3 },
      { accessory: 7, berry: 't:BERRY_0', count: 1 },
    ]);
  });

  it('are not guessed: none, two, or another table is no table', async () => {
    expect(await find(module())).toBeNull();
    expect(await find(module(0, 200))).toBeNull();
    const changed = module(128);
    changed[128] = 6;
    expect(await find(changed)).toBeNull();
  });

  it('are the build\'s own list: a table is either placed by the layout or unmeasured', () => {
    for (const rom of Object.values(SUPPORTED_ROMS).filter((r) => r.base === 'platinum')) {
      const build = romBuild(rom);
      for (const key of build.unmeasured) {
        expect(build.layout[key], `${rom.id} ${key}`).toBeUndefined();
        expect(key.startsWith('platinum.') && key.slice(9) in PLATINUM_TABLES, key).toBe(true);
      }
    }
  });

  it('a build with two dumps (one without the header\'s signature) is one build', () => {
    const header = (code: string, revision: number) => {
      const rom = new Uint8Array(0x200);
      rom.set(new TextEncoder().encode(code), 0x0c);
      rom[0x1e] = revision;
      return rom;
    };
    for (const rom of Object.values(SUPPORTED_ROMS).filter((r) => r.base === 'platinum')) expect(romBuildOfHeader(header(rom.gameCode, rom.revision))).toEqual(romBuild(rom));
    expect(SUPPORTED_ROMS.d40f19ac24d67c721a4ab25e1c013154443d75b4).toBe(SUPPORTED_ROMS['5d009a175c77d4387cde26d34efb71aee825a938']);
    expect(SUPPORTED_ROMS['8d15cd443d4e83e20493c79d3f9dc408c4f51ae0']).toBe(SUPPORTED_ROMS['6b1bd310a0f7293b0d6b260cc6684183146270cc']);
  });

  it('files are found by their name under /resource/, once', () => {
    const us = '/resource/eng/words/words.narc';
    expect(findFile([us, '/resource/ger/words/words.narc'], us)).toBe(us);
    expect(findFile(['/a.narc', '/resource/ger/w/words.narc'], us)).toBe('/resource/ger/w/words.narc');
    expect(findFile(['/other/words.narc', '/resource/ger/w/xwords.narc'], us)).toBeNull();
    expect(findFile(['/resource/ger/w/words.narc', '/resource/ger/x/words.narc'], us)).toBeNull();
  });

  it('rows that are no exchange fail', () => {
    const berry = (n: number) => asId(`t:BERRY_${n}`);
    for (const row of [[100, 0, 1], [0, 64, 1], [0, 0, 0], [0, 0, 1000]]) expect(() => readAccessoryShop(new Uint8Array(new Uint32Array(row).buffer), berry)).toThrow(/accessory shop row 0/);
  });
});
