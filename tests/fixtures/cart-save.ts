/**
 * Writes Pokémon Platinum cartridge saves for tests: our own bytes from the layout in docs/research/cartridge-save.md, with
 * its own copy of the numbers, so a slip in the reader does not hide in the writer. No save or ROM content.
 */
import charmap from '../../packages/importer/data/charmap.json' with { type: 'json' };

const GENERAL_SIZE = 0xcf2c;
const STORAGE_SIZE = 0x121e4;
const HALF = 0x40000;
const DATE_SIGNATURE = 0x20060623;
export const KOREAN_SIGNATURE = 0x20070903;
const CODES = new Map((charmap.runs as [number, string][]).flatMap(([first, chars]) => [...chars].map((c, i) => [c, first + i] as const)));

/** CRC-16-CCITT a bit at a time over the message (the reader has its own). */
function crc(bytes: Uint8Array): number {
  let r = 0xffff;
  for (const byte of bytes)
    for (let i = 7; i >= 0; i--) {
      const out = ((r >> 15) ^ (byte >> i)) & 1;
      r = ((r << 1) & 0xffff) ^ (out ? 0x1021 : 0);
    }
  return r;
}

function* lcrng(seed: number): Generator<number, never> {
  let s = BigInt(seed);
  for (;;) {
    s = (s * 0x41c64e6dn + 0x6073n) & 0xffffffffn;
    yield Number(s >> 16n);
  }
}

/** A stretch of bytes with little-endian writes. */
export class Part {
  readonly bytes: Uint8Array;
  private readonly view: DataView;
  constructor(size: number | Uint8Array) {
    this.bytes = typeof size === 'number' ? new Uint8Array(size) : size;
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }
  u8(at: number, ...values: number[]): this {
    values.forEach((v, i) => this.view.setUint8(at + i, v));
    return this;
  }
  u16(at: number, ...values: number[]): this {
    values.forEach((v, i) => this.view.setUint16(at + i * 2, v, true));
    return this;
  }
  u32(at: number, ...values: number[]): this {
    values.forEach((v, i) => this.view.setUint32(at + i * 4, v, true));
    return this;
  }
  read16 = (at: number) => this.view.getUint16(at, true);
  /** Text ended by 0xffff, the room after it too. */
  text(at: number, value: string, room: number): this {
    const codes = [...value].map((c) => {
      const code = CODES.get(c);
      if (code === undefined) throw new Error(`no code for ${c}`);
      return code;
    });
    for (let i = 0; i < room; i++) this.u16(at + i * 2, codes[i] ?? 0xffff);
    return this;
  }
  put(at: number, bytes: Uint8Array): this {
    this.bytes.set(bytes, at);
    return this;
  }
  at = (at: number, size: number) => new Part(this.bytes.subarray(at, at + size));
  /** XORs the u16s from `at` with the generator started at `seed`. */
  cipher(at: number, size: number, seed: number): this {
    const next = lcrng(seed);
    for (let i = 0; i < size; i += 2) this.u16(at + i, this.read16(at + i) ^ next.next().value);
    return this;
  }
}

export interface CartMon {
  species: number;
  pid?: number;
  otId?: number;
  item?: number;
  exp?: number;
  friendship?: number;
  ability?: number;
  markings?: number;
  language?: number;
  /** HP, Attack, Defense, Speed, Sp. Atk, Sp. Def. */
  evs?: number[];
  ivs?: number[];
  condition?: number[];
  moves?: [move: number, pp: number, ppUps: number][];
  egg?: boolean;
  nickname?: string;
  fateful?: boolean;
  form?: number;
  /** The three ribbon words as bits. */
  ribbons?: { sinnoh?: number; hoenn?: number; contest?: number };
  otName?: string;
  otFemale?: boolean;
  met?: { place: number; level: number; date?: [y: number, m: number, d: number]; platinumPlace?: number };
  eggMet?: { place: number; date: [y: number, m: number, d: number] };
  pokerus?: number;
  ball?: number;
  /** A party Pokémon's own. */
  level?: number;
  hp?: number;
  stats?: number[];
  status?: number;
  capsule?: { id: number; seals: [seal: number, x: number, y: number][] };
  mail?: CartMail;
}

export interface CartMail {
  type: number;
  name: string;
  id: number;
  female?: boolean;
  icons?: number[];
  sentences?: [type: number, id: number, word1: number, word2: number][];
}

export function mailBytes(m: CartMail | undefined): Uint8Array {
  const p = new Part(56).u8(5, 2, 12, m?.type ?? 0xff).text(8, m?.name ?? '', 8).u16(24, 0xffff, 0xffff, 0xffff);
  for (let i = 0; i < 3; i++) p.u16(32 + i * 8, ...(m?.sentences?.[i] ?? [3, 0xffff, 0xffff, 0xffff]));
  if (m) p.u32(0, m.id).u8(4, m.female ? 1 : 0).u16(24, ...(m.icons ?? []));
  return p.bytes;
}

/** The orders of the four blocks, as the PID picks them. */
const ORDERS = ['ABCD', 'ABDC', 'ACBD', 'ACDB', 'ADBC', 'ADCB', 'BACD', 'BADC', 'BCAD', 'BCDA', 'BDAC', 'BDCA', 'CABD', 'CADB', 'CBAD', 'CBDA', 'CDAB', 'CDBA', 'DABC', 'DACB', 'DBAC', 'DBCA', 'DCAB', 'DCBA'];

/** The 136 bytes a box holds. */
export function boxMon(m: CartMon | null): Uint8Array {
  const block: Record<string, Part> = { A: new Part(32), B: new Part(32), C: new Part(32), D: new Part(32) };
  const pid = m?.pid ?? 0;
  if (m) {
    const { A, B, C, D } = block as Record<'A' | 'B' | 'C' | 'D', Part>;
    A.u16(0, m.species, m.item ?? 0).u32(4, m.otId ?? 0, m.exp ?? 0).u8(12, m.friendship ?? 70, m.ability ?? 1, m.markings ?? 0, m.language ?? 2, ...(m.evs ?? [0, 0, 0, 0, 0, 0]), ...(m.condition ?? [0, 0, 0, 0, 0, 0])).u32(28, m.ribbons?.sinnoh ?? 0);
    (m.moves ?? [[1, 5, 0]]).forEach(([move, pp, ups], i) => B.u16(i * 2, move).u8(8 + i, pp).u8(12 + i, ups));
    const iv = (m.ivs ?? [0, 0, 0, 0, 0, 0]).reduce((w, v, i) => w + v * 2 ** (5 * i), 0);
    B.u32(16, iv + (m.egg ? 2 ** 30 : 0) + (m.nickname ? 2 ** 31 : 0), m.ribbons?.hoenn ?? 0).u8(24, (m.fateful ? 1 : 0) + (m.form ?? 0) * 8);
    C.text(0, m.nickname ?? 'MON', 11).u8(23, 12).u32(24, m.ribbons?.contest ?? 0);
    const met = m.met ?? { place: 1, level: 5 };
    D.text(0, m.otName ?? 'Ari', 8).u8(19, ...(met.date ?? [9, 6, 1])).u16(24, met.place).u8(26, m.pokerus ?? 0, m.ball ?? 3, met.level + (m.otFemale ? 128 : 0));
    if (met.platinumPlace) {
      D.u16(24, 3002);
      B.u16(30, met.platinumPlace);
    }
    if (m.eggMet) D.u8(16, ...m.eggMet.date).u16(22, m.eggMet.place);
  }
  const out = new Part(136).u32(0, pid);
  const order = ORDERS[((pid >>> 13) & 31) % 24]!;
  [...order].forEach((name, i) => out.put(8 + i * 32, block[name]!.bytes));
  let sum = 0;
  for (let i = 8; i < 136; i += 2) sum = (sum + out.read16(i)) & 0xffff;
  return out.u16(6, sum).cipher(8, 128, sum).bytes;
}

/** The 236 bytes of a party slot. */
export function partyMon(m: CartMon | null): Uint8Array {
  const out = new Part(236).put(0, boxMon(m));
  const own = out.at(136, 100);
  own.u32(0, m?.status ?? 0).u8(4, m?.level ?? 5, m?.capsule?.id ?? 0).u16(6, m?.hp ?? 20, ...(m?.stats ?? [20, 11, 12, 13, 14, 15])).put(20, mailBytes(m?.mail));
  m?.capsule?.seals.forEach((s, i) => own.u8(76 + i * 3, ...s));
  return own.cipher(0, 100, m?.pid ?? 0) && out.bytes;
}

/** A cartridge save being written: `general` and `storage` by offset, starting as a new game leaves them. */
export class CartWriter {
  readonly general = new Part(GENERAL_SIZE);
  readonly storage = new Part(STORAGE_SIZE);
  /** The Hall of Fame's block, when there is one. */
  fame: Part | null = null;
  private signature = DATE_SIGNATURE;

  constructor(name = 'Ari') {
    const g = this.general;
    // The clock: running, 2 June 2009 (a Tuesday) 14:30:15; the adventure began on 1 June 2009, in seconds from 2000.
    g.u32(16, 1, 9, 6, 2, 2, 14, 30, 15).u32(16 + 36, 297129600, 0);
    this.player({ name });
    for (let i = 0; i < 6; i++) g.put(0x98 + 8 + i * 236, partyMon(null));
    g.u32(0x98, 6);
    // No forms seen, no mail, no Poffins, no trees slathered, no Trophy Garden Pokémon, no backdrops.
    const dex = 0x1328;
    g.u32(dex, 0xbeefcafe).u8(dex + 67, 0xff).u8(dex + 131, 0xff);
    for (let i = 264; i < 296; i++) g.u8(dex + i, 0xff);
    g.u32(dex + 796, 0xffffffff).u8(dex + 800, 0xff, 0xff);
    for (let i = 0; i < 20; i++) g.put(0x4e80 + i * 56, mailBytes(undefined));
    for (let i = 0; i < 100; i++) g.u8(0x52e8 + i * 8, 30);
    for (let i = 0; i < 2; i++) g.put(0x1654 + i * 236, boxMon(null)).put(0x1654 + i * 236 + 136, mailBytes(undefined));
    g.u16(0x7f24 + 12, 0xffff, 0xffff).u8(0x7f24 + 16, 21);
    for (let i = 0; i < 18; i++) g.u8(0x4644 + 2036 + 40 + i, 18);
    g.text(0x20c4 + 1828, 'Bo', 8).text(0x20c4 + 1844, '', 11);
    g.u8(0x1160 + 168, 6);
    for (let i = 0; i < 6; i++) g.u8(0x1160 + 169 + i * 2, 104 + i * 16, 152);
    this.records({});
    for (let box = 0; box < 18; box++) {
      for (let slot = 0; slot < 30; slot++) this.box(box, slot, null);
      this.storage.text(73444 + box * 40, `BOX${box + 1}`.replace(/\d/g, ''), 20).u8(74164 + box, box % 16);
    }
  }

  player(p: { name?: string; id?: number; money?: number; female?: boolean; language?: number; badges?: number; appearance?: number; coins?: number; time?: [number, number, number]; options?: number }): this {
    const g = this.general;
    if (p.name !== undefined) g.text(0x68, p.name, 8).u8(0x68 + 25, 2);
    if (p.id !== undefined) g.u32(0x68 + 16, p.id);
    if (p.money !== undefined) g.u32(0x68 + 20, p.money);
    if (p.female !== undefined) g.u8(0x68 + 24, p.female ? 1 : 0);
    if (p.language !== undefined) g.u8(0x68 + 25, p.language);
    // The Korean game's saves are signed as its own; another language set after that is a trainer's from elsewhere.
    if (p.language === 8) this.signature = KOREAN_SIGNATURE;
    if (p.badges !== undefined) g.u8(0x68 + 26, p.badges);
    if (p.appearance !== undefined) g.u8(0x68 + 27, p.appearance);
    if (p.coins !== undefined) g.u16(0x64 + 36, p.coins);
    if (p.time) g.u16(0x64 + 38, p.time[0]).u8(0x64 + 40, p.time[1], p.time[2]);
    if (p.options !== undefined) g.u16(0x64, p.options);
    return this;
  }

  party(mons: CartMon[]): this {
    this.general.u32(0x98 + 4, mons.length);
    mons.forEach((m, i) => this.general.put(0x98 + 8 + i * 236, partyMon(m)));
    return this;
  }

  box(box: number, slot: number, mon: CartMon | null): this {
    this.storage.put(4 + (box * 30 + slot) * 136, boxMon(mon));
    return this;
  }

  /** `at` is the pocket's place in the bag: items 0, key items 660, TMs 860, Mail 1260, medicine 1308, Berries 1468, Balls 1724, battle items 1784. */
  pocket(at: number, items: [item: number, count: number][]): this {
    items.forEach(([item, count], i) => this.general.u16(0x630 + at + i * 4, item, count));
    return this;
  }

  flag(n: number): this {
    const at = 0xdac + 576 + (n >> 3);
    this.general.u8(at, this.general.bytes[at]! | (1 << (n & 7)));
    return this;
  }
  /** A var by its script number (0x4000 on). */
  var(n: number, value: number): this {
    this.general.u16(0xdac + (n - 0x4000) * 2, value);
    return this;
  }

  /** Where the player stands: `which` 0 the player, 40 the map before, 60 the special location, 80 the cave's way out. */
  location(which: number, l: { map: number; warp?: number; x: number; z: number; facing: number }): this {
    this.general.u32(0x1280 + which, l.map, (l.warp ?? -1) >>> 0, l.x, l.z, l.facing);
    return this;
  }

  /** A map object in slot `i` of the saved ones; local id 255 is the player. */
  object(i: number, o: { localId: number; map: number; sprite: number; type: number; x: number; z: number; y?: number; facing?: number; initial?: [number, number]; script?: number; flag?: number }): this {
    const [ix, iz] = o.initial ?? [o.x, o.z];
    this.general.at(0x2858 + i * 80, 80).u32(0, 1).u8(8, o.localId, o.type, 0, 0, o.facing ?? 1, o.facing ?? 1).u16(16, o.map, o.sprite, 0, o.flag ?? 0, o.script ?? 1).u16(32, ix, 0, iz, o.x, 0, o.z).u32(44, ((o.y ?? 0) * 4096) >>> 0);
    return this;
  }

  /** The game records by id, encrypted as the game keeps them. */
  records(values: Record<number, number>): this {
    const p = this.general.at(0x61b0, 0x1bc);
    p.bytes.fill(0);
    for (const [id, v] of Object.entries(values)) if (Number(id) < 71) p.u32(Number(id) * 4, v);
      else p.u16(284 + (Number(id) - 71) * 2, v);
    const sum = p.bytes.subarray(4, 440).reduce((a, b) => (a + b) & 0xffff, 0);
    p.u16(440, sum, 0x1234).cipher(4, 436, sum + 0x1234 * 0x10000);
    return this;
  }

  private static footer(part: Part, id: number, saves: number, writes: number, signature: number): Uint8Array {
    const out = new Part(part.bytes.slice());
    const at = out.bytes.length - 20;
    return out.u32(at, saves, writes, out.bytes.length, signature).u8(at + 16, id, 0).u16(at + 18, crc(out.bytes.subarray(0, at))).bytes;
  }

  /** This save's two blocks into `file`'s copy 0 or 1, with their counters. */
  into(file: Uint8Array, copy: 0 | 1, saves: number, o: { writes?: number; signature?: number; only?: 'general' | 'storage' } = {}): Uint8Array {
    const at = copy * HALF;
    const { writes = saves, signature = this.signature } = o;
    if (o.only !== 'storage') file.set(CartWriter.footer(this.general, 0, saves, writes, signature), at);
    if (o.only !== 'general') file.set(CartWriter.footer(this.storage, 1, saves, writes, signature), at + GENERAL_SIZE);
    if (this.fame) {
      const size = 0x2ab0;
      const block = new Part(size + 16).put(0, this.fame.bytes).u32(size, signature, saves, size);
      file.set(block.u16(size + 14, crc(block.bytes.subarray(0, size + 14))).bytes, at + 0x20000);
    }
    return file;
  }

  /** A whole file: this save in both copies, the second the newer. */
  file(): Uint8Array {
    return this.into(this.into(blankFlash(), 0, 6), 1, 7);
  }
}

/** `file` with its general block changed in both copies, as a save editor does it: the checksums hold. */
export function resealed(file: Uint8Array, change: (general: Part) => void): Uint8Array {
  const out = file.slice();
  for (const copy of [0, HALF]) {
    const general = new Part(out.subarray(copy, copy + GENERAL_SIZE));
    change(general);
    general.u16(GENERAL_SIZE - 2, crc(general.bytes.subarray(0, GENERAL_SIZE - 20)));
  }
  return out;
}

/** Flash as it comes: 512 KiB of 0xff. */
export const blankFlash = (): Uint8Array => new Uint8Array(0x80000).fill(0xff);

/** DeSmuME's .dsv: the save and a footer that ends in its mark. */
export function dsv(file: Uint8Array): Uint8Array {
  const text = '|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:';
  const foot = new Uint8Array(122);
  foot.set(new TextEncoder().encode(text));
  foot.set(new TextEncoder().encode('|-DESMUME SAVE-|'), 122 - 16);
  const out = new Uint8Array(file.length + foot.length);
  out.set(file);
  out.set(foot, file.length);
  return out;
}

/** A file with another game's footers: `size` its general block's. */
export function otherGame(size: number): Uint8Array {
  const file = new Part(blankFlash());
  return file.u32(size - 12, size, DATE_SIGNATURE).bytes;
}

/**
 * A made-up save of the middle of Platinum, by the cartridge's own numbers: standing outside Hearthome City's Pokémon
 * Center with five badges, a party of four (one an Egg), a filled bag, boxes, Day Care, berries, Pokétch and Poffins.
 */
export function midGame(name = 'Ari'): CartWriter {
  const HEARTHOME = 86;
  const w = new CartWriter(name).player({ id: 0x3039d431, money: 48210, badges: 0b11111, appearance: 0, coins: 340, time: [31, 7, 42], options: 0b0_00011_00_0_0_01_0001 });
  w.location(0, { map: HEARTHOME, x: 465, z: 699, facing: 1 }).location(40, { map: 101, x: 8, z: 11, facing: 1 }).location(80, { map: 356, x: 600, z: 690, facing: 1 });
  w.general.u16(0x1280 + 104, 10).u16(0x1280 + 140, 1).u16(0x1280 + 142, 1);
  w.object(0, { localId: 255, map: HEARTHOME, sprite: 0, type: 1, x: 465, z: 699, y: 32 });
  w.object(1, { localId: 0, map: HEARTHOME, sprite: 18, type: 0, x: 487, z: 714, y: 32 }).object(2, { localId: 1, map: HEARTHOME, sprite: 19, type: 3, x: 478, z: 722, y: 32, initial: [477, 723] });
  // The Pokédex, the bag, the shoes; the cities visited; the starter (Turtwig).
  for (const n of [144, 2400, 2482, 2483, 2487, 2489, 2490, 2491, 2500, 2511]) w.flag(n);
  w.var(0x4030, 387).var(0x40f6, 1);
  const at = (place: number, level: number, date: [number, number, number] = [9, 6, 1]) => ({ place, level, date });
  const mon = (m: Partial<CartMon> & { species: number; pid: number }): CartMon => ({ otId: 0x3039d431, otName: name, ball: 4, ivs: [20, 21, 22, 23, 24, 25], friendship: 120, ...m });
  w.party([
    mon({ species: 388, pid: 0x5a2c91e7, exp: 21760, level: 30, hp: 71, stats: [88, 62, 60, 45, 47, 52], ability: 65, item: 155, moves: [[75, 20, 1], [202, 9, 0], [44, 25, 0], [33, 35, 0]], nickname: 'Moos', met: at(16, 5), evs: [40, 32, 10, 0, 6, 4], ribbons: { sinnoh: 0b10 } }),
    mon({ species: 397, pid: 0x10f3b6a8, exp: 19000, level: 28, hp: 60, stats: [70, 52, 38, 55, 35, 34], ability: 22, moves: [[17, 35, 0], [98, 30, 0], [283, 5, 0]], met: at(16, 3), item: 137, status: 8, mail: { type: 0, name, id: 0x3039d431, icons: [7 + 388, 7 + 25, 0xffff], sentences: [[0, 0, 0xffff, 0xffff]] } }),
    mon({ species: 404, pid: 0x77aa0142, exp: 15000, level: 26, hp: 0, stats: [68, 60, 45, 55, 50, 45], ability: 79, moves: [[209, 20, 0], [44, 25, 0]], otName: 'Mira', otId: 0x0101beef, otFemale: true, met: at(46, 9), pokerus: 0x12 }),
    mon({ species: 440, pid: 0x00431200, exp: 0, level: 1, hp: 12, stats: [12, 5, 5, 6, 6, 6], ability: 30, moves: [[1, 35, 0]], egg: true, friendship: 25, met: at(0, 0, [0, 0, 0]), eggMet: { place: 10, date: [9, 6, 2] } }),
  ]);
  for (let i = 0; i < 12; i++) w.box(i % 3, i, mon({ species: 399 + i, pid: 0x01000193 * (i + 7), exp: 1000 + i * 100, ability: 1 + i, moves: [[33, 35, 0]], met: at(24, 7) }));
  w.storage.u32(0, 1);
  w.pocket(0, [[77, 6], [79, 2]]).pocket(660, [[442, 1], [433, 1], [450, 1], [445, 1], [443, 1], [444, 1], [449, 1], [434, 1], [435, 1], [448, 1], [428, 1]]).pocket(860, [[403, 1], [420, 1]]).pocket(1260, [[137, 2]]);
  w.pocket(1308, [[17, 8], [26, 5]]).pocket(1468, [[155, 12], [149, 7]]).pocket(1724, [[4, 15], [3, 6]]).pocket(1784, [[57, 2]]);
  w.general.u32(0x630 + 1904, 450);
  // The Pokédex: Sinnoh's first 40 seen (387 on), every third caught.
  const dex = 0x1328;
  const set = (at0: number, n: number) => w.general.u8(at0 + ((n - 1) >> 3), w.general.bytes[at0 + ((n - 1) >> 3)]! | (1 << ((n - 1) & 7)));
  for (let n = 387; n < 427; n++) {
    set(dex + 68, n);
    if (n % 3 === 0 || n === 388) set(dex + 4, n);
  }
  w.general.u8(dex + 264, 0).u8(dex + 794, 1);
  // The Pokétch: the watch, the counter and the memo pad; 1234 steps.
  w.general.u8(0x1160, 1, 3, 1, 1, 1, 1).u32(0x1160 + 36, 1234);
  w.general.u8(0x52e8, 0, 20, 0, 0, 0, 0, 18).u8(0x52e8 + 8, 2, 0, 0, 24, 0, 0, 20);
  // Two in the Day Care, an Egg waiting.
  w.general.put(0x1654, boxMon(mon({ species: 417, pid: 0x222, exp: 8000, ability: 50, moves: [[45, 40, 0]] }))).u32(0x1654 + 232, 300);
  w.general.put(0x1654 + 236, boxMon(mon({ species: 418, pid: 0x4ff, exp: 9000, ability: 33, moves: [[45, 40, 0]] }))).u32(0x1654 + 236 + 232, 120).u32(0x1654 + 472, 0x1234567);
  // A berry growing, a slathered tree, a journal page.
  w.general.u8(0x20c4, 7, 2).u16(0x20c4 + 2, 120, 30).u8(0x20c4 + 6, 0, 0).u16(0x20c4 + 8, 2).u8(0x20c4 + 10, 80, 5, 1, 1);
  w.general.u32(0x7f24 + 20 + 8, 900).u8(0x7f24 + 20 + 12, 2, 1, 1, 3);
  w.general.u32(0x5720, (9 | (6 << 7) | (1 << 11) | (1 << 14) | (HEARTHOME << 19)) >>> 0);
  w.records({ 0: 40321, 1: 900, 8: 77, 10: 12 });
  w.general.u8(0x6374 + 288, 3, 2).u32(0x3c60 + 148, 0x51f0);
  return w;
}
