/**
 * Where the tables of the HeartGold and SoulSilver ROMs are (docs/research/hgss-roms.md). Every pin is written once, at its
 * place in HeartGold US 1.0 and with its SHA-1 there. The two versions of a language have their tables at the same places
 * and the languages differ in little: the ARM9's constants moved together, its data moved together, the overlays loaded
 * from it moved as a whole (each table at the same offset inside), and the credits have a list of staff per language.
 *
 * Every table is checked by its SHA-1 wherever it is read, one with pointers after its pointers are put back to the US
 * places: a wrong layout fails, it never gives other data. A table up to 64 bytes from its place is found by that SHA-1:
 * the Spanish SoulSilver, a ROM nobody here has, has its follower tables 8 bytes after the Spanish HeartGold's.
 */
import { sha1Hex, type HgssRom, type NitroFs, type RomLanguage } from '@opensinnoh/nds';

export interface HgssPin {
  /** The decompressed ARM9's constants or its data (at an offset), or an overlay (at a RAM address). */
  where: 'arm9' | 'arm9-data' | number;
  /** Its place in HeartGold US 1.0. */
  at: number;
  size: number;
  sha1: string;
  /** Its rows' words that point into the ARM9's constants or its own overlay: every `every` bytes from `from`. */
  pointers?: { from: number; every: number };
}

export interface HgssLayout {
  /** How many bytes the ARM9's constants and its data are from their US places. */
  constants: number;
  data: number;
  /** The credits' tables: how far they are from the US places, and the staff's rows (the table after them moves by its length). */
  credits: { moved: number; lines: number; sha1: string };
  /** Land models whose header's vertex count is not their shapes' (every shape is drawn, no warning). */
  staleVertexCounts: readonly number[];
}

/** Measured: English, Spanish and Italian on HeartGold, German on SoulSilver. The other version may be a few bytes off (`NEAR`). */
export const HGSS_LAYOUTS: Readonly<Partial<Record<RomLanguage, HgssLayout>>> = {
  en: { constants: 0, data: 0, credits: { moved: 0, lines: 251, sha1: 'a1cf0e403ff0eee29bfcd10d56e1e8f31da525e1' }, staleVertexCounts: [468, 473, 475, 476] },
  de: { constants: -0x4c, data: -0x20, credits: { moved: 0, lines: 255, sha1: '73d0599ae0ae953d14e1bbd4619430709d819ab1' }, staleVertexCounts: [468, 475, 476] },
  es: { constants: -0x18, data: 0x20, credits: { moved: 0, lines: 253, sha1: '0b69f0f9c9094a4ef665bf74eb4ccf1851d9d7c6' }, staleVertexCounts: [468, 473, 475, 476] },
  it: { constants: -0x88, data: -0x60, credits: { moved: 4, lines: 256, sha1: '41980fae7eebb2f2d0e2b4afc2aaaa42b9990d57' }, staleVertexCounts: [468, 475, 476] },
};

/** The decompressed ARM9's RAM address (its load address), in every build. */
export const ARM9_RAM = 0x02000000;
/** The RAM addresses of the overlays with tables, in HeartGold US 1.0. */
const US_OVERLAYS: Readonly<Record<number, number>> = { 1: 0x021e5900, 10: 0x0221be20, 12: 0x022378c0, 76: 0x021e5900, 101: 0x021e7740 };

/** One ROM's pinned tables. */
export class HgssCode {
  readonly edition: HgssRom['edition'];
  readonly language: HgssRom['language'];
  readonly layout: HgssLayout;
  readonly arm9: Uint8Array;
  private readonly overlays = new Map<number, { code: Uint8Array; ram: number }>();

  constructor(
    readonly fs: NitroFs,
    rom: Pick<HgssRom, 'edition' | 'language'>,
  ) {
    const layout = HGSS_LAYOUTS[rom.language];
    if (!layout) throw new Error(`no table layout for HeartGold and SoulSilver in ${rom.language}`);
    this.edition = rom.edition;
    this.language = rom.language;
    this.layout = layout;
    this.arm9 = fs.arm9Code();
  }

  overlay(id: number): { code: Uint8Array; ram: number } {
    let o = this.overlays.get(id);
    if (!o) {
      const entry = this.fs.overlays().find((e) => e.id === id);
      if (!entry) throw new Error(`no overlay ${id}`);
      this.overlays.set(id, (o = { code: this.fs.overlayCode(id), ram: entry.ramAddress }));
    }
    return o;
  }

  /** `pin`'s bytes, or a loud failure when they are not the table. `moved`: how far it is from its place in its overlay. */
  async table(pin: HgssPin, name: string, moved = 0): Promise<Uint8Array> {
    const { constants, data } = this.layout;
    const [code, at] =
      typeof pin.where === 'number'
        ? [this.overlay(pin.where).code, pin.at - US_OVERLAYS[pin.where]! + moved]
        : [this.arm9, pin.at + (pin.where === 'arm9' ? constants : data)];
    const own = typeof pin.where === 'number' ? US_OVERLAYS[pin.where]! - this.overlay(pin.where).ram : -constants;
    const is = async (by: number, pointersBy: number) => {
      const bytes = code.subarray(at + by, at + by + pin.size);
      return (await sha1Hex(pin.pointers ? usPointers(bytes, pin.pointers, own - pointersBy) : bytes)) === pin.sha1 ? bytes : null;
    };
    const there = await is(0, 0);
    if (there) return there;
    // A version's own words (its title) can push what follows a few bytes on: look around, by the table's own SHA-1.
    for (const by of NEAR) {
      for (const pointersBy of pin.pointers ? NEAR : [0]) {
        const found = await is(by, pointersBy);
        if (found) return found;
      }
    }
    const got = await sha1Hex(code.subarray(at, at + pin.size));
    throw new Error(`ROM table ${name} at ${pin.where}:0x${at.toString(16)} has SHA1 ${got}, expected ${pin.sha1}`);
  }
}

/** How far a table may be from its place in the layout: the nearest first, a word at a time (what is before it is aligned). */
const NEAR = [0, ...Array.from({ length: 16 }, (_, i) => [(i + 1) * 4, (i + 1) * -4]).flat()];

/** `bytes` with its pointers moved by `by`. */
function usPointers(bytes: Uint8Array, { from, every }: NonNullable<HgssPin['pointers']>, by: number): Uint8Array {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer);
  for (let o = from; o < copy.length; o += every) view.setUint32(o, view.getUint32(o, true) + by, true);
  return copy;
}
