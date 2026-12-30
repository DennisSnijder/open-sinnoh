/** What the ROM page says of a file, by its content, and the check that decides an import. Files are generated; one test needs the ROM. */
import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { HGSS_ROMS, SUPPORTED_ROMS } from '@opensinnoh/nds';
import { identify, verifyRom, wholeImage } from './rom-check.ts';
import { setLanguage } from './strings/all.ts';
import { S } from './strings/index.ts';

const KB = 1024;

/** A file that says it is a DS ROM: `code` and `revision` in its header, `used` bytes in use. The rest is not 0xff, as a game's is not. */
function rom(code: string, { revision = 0, used = 3000, size = 4096 } = {}): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size).fill(0x11);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode(code), 0x0c);
  view.setUint8(0x14, 0); // 128 KB
  view.setUint8(0x1e, revision);
  view.setUint32(0x80, used, true);
  view.setUint16(0x15c, 0xcf56, true);
  return bytes;
}
const starts = (magic: number[], size = 4096) => new Uint8Array(size).fill(1).map((b, i) => magic[i] ?? b);
/** The name lies on purpose: only the content tells. */
const file = (...parts: BlobPart[]) => new File(parts, 'platinum.nds');
const said = async (...parts: BlobPart[]) => (await identify(file(...parts))).refusal?.message;

const add = (sha1: string, code: string, ...lists: object[]) => {
  for (const list of lists) (list as Record<string, unknown>)[sha1] = { id: 'test', name: 'Test', title: 'Test', region: 'us', gameCode: code, revision: 0, language: 'en', base: code === 'CPUE' ? 'platinum' : 'heartgold' };
  return () => lists.forEach((list) => delete (list as Record<string, unknown>)[sha1]);
};
const sha1 = (...parts: Uint8Array[]) => parts.reduce((h, p) => h.update(p), createHash('sha1')).digest('hex');
let undo = () => {};
afterEach(() => {
  undo();
  undo = () => {};
  setLanguage('en');
});

describe('what a picked file is', () => {
  it('sends each game to its place', async () => {
    expect(await identify(file(rom('CPUE')))).toEqual({ game: 'platinum', refusal: null });
    expect(await identify(file(rom('CPUE', { revision: 1 })))).toEqual({ game: 'platinum', refusal: null });
    expect(await identify(file(rom('CPUE', { revision: 10 })))).toEqual({ game: 'platinum', refusal: null });
    expect(await identify(file(rom('CPUD')))).toEqual({ game: 'platinum', refusal: null });
    expect((await identify(file(rom('IPKE')))).game).toBe('heartgold');
    expect((await identify(file(rom('IPGE')))).game).toBe('soulsilver');
    for (const code of ['IPKD', 'IPKS', 'IPKI', 'IPGD', 'IPGS', 'IPGI']) expect((await identify(file(rom(code)))).refusal, code).toBeNull();
  });

  it('says which HeartGold and SoulSilver Johto takes when it is given another one', async () => {
    for (const code of ['IPKF', 'IPKJ', 'IPKK', 'IPGF', 'IPGJ', 'IPGK']) expect(await identify(file(rom(code)))).toEqual({ game: null, refusal: { reason: 'other_language', message: S.rom.otherJohto, details: `Game code ${code}, revision 0.` } });
    expect(await said(rom('IPKE', { revision: 10 }))).toMatch(/HeartGold or SoulSilver is not supported yet.*US, German, Italian or Spanish/);
  });

  it('says to unpack an archive, whatever its name and size', async () => {
    for (const magic of [[0x50, 0x4b, 3, 4], [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], [0x52, 0x61, 0x72, 0x21, 0x1a, 7], [0x1f, 0x8b, 8]]) {
      expect(await said(starts(magic))).toMatch(/Unpack it first/);
      expect(await said(starts(magic, 100))).toMatch(/Unpack it first/);
    }
  });

  it('says where a save goes: a cartridge\'s, an emulator\'s and our own', async () => {
    for (const size of [512 * KB, 256 * KB, 512 * KB + 122, 512 * KB + 500]) expect(await said(new Uint8Array(size).fill(0xff))).toMatch(/save file.*Options › Data › Import save/);
    expect(await said('{\n "format": "lantern-nds-save",\n "version": 1,', 'x'.repeat(4096))).toMatch(/save file/);
  });

  it('names the releases to choose from in the language of the page', async () => {
    const other = file(rom('CPUE', { revision: 2 }));
    setLanguage('fr');
    expect((await identify(other)).refusal!.message).toContain('Platinum (États-Unis, rév. 0), Platinum (États-Unis, rév. 1), Platinum (Europe, rév. 10), Platin-Edition (allemand, rév. 0), Version Platine (français, rév. 0)');
    for (const l of ['de', 'fr', 'es', 'it'] as const) {
      setLanguage(l);
      expect((await identify(other)).refusal!.message, l).not.toMatch(/\b(US|German|French|Spanish|Italian|rev) /);
    }
  });

  it('tells Platinum in another language from another release of it', async () => {
    expect(await identify(file(rom('CPUK')))).toEqual({ game: null, refusal: { reason: 'other_language', message: S.rom.otherLanguage, details: 'Game code CPUK, revision 0.' } });
    expect(await said(rom('CPUJ'))).toBe(S.rom.otherLanguage);
    // An untouched dump of it was not "changed".
    expect(await said(rom('CPUE', { revision: 2 }))).toMatch(/release.*not supported yet.*Platinum \(US, rev 0\), Platinum \(US, rev 1\), Platinum \(Europe, rev 10\), Platin-Edition \(German, rev 0\), Version Platine \(French, rev 0\), Edición Platino \(Spanish, rev 0\), Versione Platino \(Italian, rev 0\)\.$/);
    expect(await said(rom('CPUP'))).toMatch(/release.*not supported yet/);
    for (const code of ['CPUD', 'CPUF', 'CPUS', 'CPUI']) expect(await identify(file(rom(code)))).toEqual({ game: 'platinum', refusal: null });
  });

  it('takes a build that is not finished only with the preview on', async () => {
    for (const code of ['CPUJ', 'CPUK']) {
      expect(await said(rom(code))).toBe(S.rom.otherLanguage);
      expect(await identify(file(rom(code)), true)).toEqual({ game: 'platinum', refusal: null });
    }
    expect((await identify(file(rom('CPUJ', { revision: 1 })), true)).refusal?.message).toBe(S.rom.otherLanguage);
  });

  it('names the other Pokémon games, and knows a DS ROM from any other file', async () => {
    expect(await said(rom('ADAE'))).toMatch(/Pokémon Diamond, which is not supported.*Pokémon Platinum/);
    expect(await said(rom('IRDO'))).toMatch(/Pokémon White 2,/);
    expect(await said(rom('AMCE'))).toMatch(/another DS game/);
    expect(await said(starts([0xff, 0xd8, 0xff, 0xe0], 90_000))).toMatch(/not a Nintendo DS ROM/);
  });

  it('says what to do about an empty file, one that is too large and one that cannot be read', async () => {
    expect(await said()).toMatch(/too small.*\(0 bytes\).*copy it again/);
    const huge = { size: 600 * KB * KB, slice: () => new Blob([rom('CPUE')]) } as unknown as Blob;
    expect((await identify(huge)).refusal!.message).toMatch(/too large.*\(600 MB\)/);
    const gone = { size: 4096, slice: () => ({ arrayBuffer: () => Promise.reject(new Error('gone')) }) } as unknown as Blob;
    expect((await identify(gone)).refusal).toEqual({ reason: 'unreadable', message: S.rom.unreadable, details: 'gone' });
  });

  it('speaks the page\'s language', async () => {
    setLanguage('de');
    expect(await said(starts([0x50, 0x4b, 3, 4]))).toMatch(/Entpacke sie zuerst/);
  });
});

/** The worker's check of a file (import-worker.ts). */
async function check(f: Blob, addon = false, heartgold = false) {
  const image = await wholeImage(f);
  return { image, result: await verifyRom(image, f, { addon, heartgold }) };
}

describe('the check of the whole file', () => {
  it('takes a trimmed ROM for the whole one: the missing end is 0xff again, and only the SHA-1 decides', async () => {
    const part = rom('CPUE', { size: 4000 });
    const full = 128 * KB;
    const whole = sha1(part, new Uint8Array(full - part.length).fill(0xff));
    undo = add(whole, 'CPUE', SUPPORTED_ROMS);
    const { image, result } = await check(file(part));
    expect(result).toEqual({ ok: true, sha1: whole, name: 'Test', used: part.length });
    expect(image.size).toBe(full);
    // One changed byte: refused, with the hash of the file as it is.
    const patched = part.slice();
    patched[1000]! ^= 1;
    expect((await check(file(patched))).result).toEqual({ ok: false, sha1: sha1(patched), reason: 'damaged', message: S.rom.changed('Pokémon Platinum'), details: `Game code CPUE, revision 0. SHA-1 of your file: ${sha1(patched)}` });
  });

  it('does not touch a file that is whole, or not one of ours', async () => {
    const f = file(rom('CPUE', { size: 128 * KB }));
    expect(await wholeImage(f)).toBe(f);
    const other = file(rom('ADAE'));
    expect(await wholeImage(other)).toBe(other);
  });

  it('tells a file whose end is missing from one that was changed', async () => {
    expect((await check(file(rom('CPUE', { used: 100_000 })))).result).toMatchObject({ ok: false, message: expect.stringMatching(/end of the file is missing.*Copy it again/) as string });
    expect((await check(file(rom('CPUE')))).result).toMatchObject({ ok: false, message: expect.stringMatching(/not an exact copy.*untouched dump/) as string });
  });

  it('takes HeartGold and SoulSilver for Johto, and only HeartGold as the game, with its preview', async () => {
    const f = file(rom('IPKE'));
    expect((await check(f, true)).result).toMatchObject({ ok: false, message: S.rom.changed('Pokémon HeartGold') });
    expect((await check(file(rom('IPGD')), true)).result).toMatchObject({ ok: false, message: S.rom.changed('Pokémon SoulSilver') });
    const whole = (code: string) => sha1(rom(code), new Uint8Array(128 * KB - 4096).fill(0xff));
    undo = add(whole('IPKE'), 'IPKE', SUPPORTED_ROMS, HGSS_ROMS);
    expect((await check(f, true)).result.ok).toBe(true);
    expect((await check(f)).result.ok).toBe(false);
    expect((await check(f, false, true)).result.ok).toBe(true);
    undo();
    undo = add(whole('IPGD'), 'IPGD', HGSS_ROMS);
    expect((await check(file(rom('IPGD')), true)).result.ok).toBe(true);
    expect((await check(file(rom('IPGD')), false, true)).result.ok).toBe(false);
  });
});

const ROM = process.env.OPENSINNOH_NDS_ROM;
it.skipIf(!ROM)('the player\'s own ROM, trimmed by a tool, is the whole one again', async () => {
  const f = await openAsBlob(ROM!);
  const used = new DataView(await f.slice(0, 0x200).arrayBuffer()).getUint32(0x80, true);
  const trimmed = f.slice(0, used);
  const { image, result } = await check(trimmed);
  expect(image.size).toBe(f.size);
  expect(result).toMatchObject({ ok: true, sha1: sha1(new Uint8Array(await f.arrayBuffer())) });
});
