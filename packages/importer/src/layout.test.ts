/** Tables a build's layout has not measured: found by their content or not used at all (never the US place). */
import { describe, expect, it } from 'vitest';
import { asId } from '@opensinnoh/core';
import { SUPPORTED_ROMS, sha1Hex } from '@opensinnoh/nds';
import { ACCESSORY_SHOP_ROW, isAccessoryShop, readAccessoryShop } from './accessory-shop.ts';
import { findFile, findTable, romBuild } from './layout.ts';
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
