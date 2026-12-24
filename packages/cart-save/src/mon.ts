/**
 * The cartridge's Pokémon structure (decomp BoxPokemon, Pokemon; docs/research/cartridge-save.md): 8 bytes in the clear,
 * four 32-byte blocks shuffled by the PID and encrypted from the checksum, and a party Pokémon's 100 bytes encrypted from
 * the PID. Plain numbers here; `map.ts` turns them into records.
 */
import { Bytes } from './file.ts';
import { readName } from './text.ts';

export const BOX_MON = 136;
export const PARTY_MON = 236;
const BLOCK = 32;

/** XORs each u16 with the next LCRNG value (its own inverse). */
export function crypt(data: Uint8Array, seed: number): Uint8Array {
  const out = data.slice();
  let state = seed >>> 0;
  for (let i = 0; i < out.length; i += 2) {
    state = (Math.imul(state, 0x41c64e6d) + 0x6073) >>> 0;
    out[i]! ^= (state >>> 16) & 0xff;
    out[i + 1]! ^= state >>> 24;
  }
  return out;
}

/** Where blocks A, B, C and D stand for shuffle `n`: the 24 orders of ABCD in alphabetical order. */
export function blockPlaces(n: number): [number, number, number, number] {
  const left = [0, 1, 2, 3];
  const order = [6, 2, 1, 1].map((step) => {
    const [block] = left.splice(Math.floor(n / step) % (left.length || 1), 1);
    return block!;
  });
  return [0, 1, 2, 3].map((block) => order.indexOf(block)) as [number, number, number, number];
}

export const shuffleOf = (pid: number): number => ((pid & 0x3e000) >>> 13) % 24;

export function monChecksum(blocks: Uint8Array): number {
  const b = new Bytes(blocks);
  let sum = 0;
  for (let i = 0; i < blocks.length; i += 2) sum = (sum + b.u16(i)) & 0xffff;
  return sum;
}

/** HP, Attack, Defense, Speed, Sp. Atk, Sp. Def: the order of every stat list here, and of core's STATS. */
export type Six = [number, number, number, number, number, number];

export interface RawMon {
  species: number;
  item: number;
  otId: number;
  exp: number;
  friendship: number;
  ability: number;
  markings: number;
  language: number;
  evs: Six;
  condition: Six;
  pid: number;
  moves: { move: number; pp: number; ppUps: number }[];
  ivs: Six;
  isEgg: boolean;
  /** Null: the species name (nobody named it). */
  nickname: string | null;
  fateful: boolean;
  form: number;
  ribbons: number[];
  otName: string;
  otFemale: boolean;
  met: { place: number; level: number; date: string | null };
  /** Null: not from an Egg. */
  egg: { place: number; date: string | null } | null;
  pokerus: number;
  ball: number;
}

/** What a party Pokémon has beside its box data; `mail` and `capsule` still as bytes. */
export interface RawPartyPart {
  status: number;
  level: number;
  hp: number;
  stats: Six;
  mail: Bytes;
  capsuleId: number;
  capsule: Bytes;
}

/** Decomp FATEFUL_ENCOUNTER_LOCATION: what Diamond and Pearl see for a place they lack; the place itself is in the newer field. */
const FATEFUL_PLACE = 3002;
const FLAG_CHECKSUM_FAILED = 4;

const six = (read: (i: number) => number): Six => [read(0), read(1), read(2), read(3), read(4), read(5)];

function date(b: Bytes, at: number): string | null {
  return isoDate(2000 + b.u8(at), b.u8(at + 1), b.u8(at + 2));
}

/** A date of the DS's clock (2000 to 2099); null for numbers that are none (all 0: not set). */
export const isoDate = (y: number, m: number, d: number): string | null =>
  y > 2099 || m < 1 || m > 12 || d < 1 || d > 31 ? null : `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Ribbon ids (generated/ribbons.txt) of the three ribbon words, whose bits are not in id order. */
function ribbons(sinnoh: number, hoenn: number, contest: number): number[] {
  const out: number[] = [];
  const add = (word: number, bits: number, id: (bit: number) => number) => {
    for (let i = 0; i < bits; i++) if ((word >>> i) & 1) out.push(id(i));
  };
  add(sinnoh, 28, (i) => (i === 0 ? 32 : 52 + i));
  add(hoenn, 32, (i) => (i < 20 ? i + 1 : i === 20 ? 0 : i));
  add(contest, 20, (i) => 33 + i);
  return out.sort((a, b) => a - b);
}

/** One boxed Pokémon; `empty` for a free slot, `damaged` when its checksum is wrong (the game shows a Bad Egg). */
export function readBoxMon(b: Bytes, at: number): RawMon | 'empty' | 'damaged' {
  // Never written: no slot of a used box looks like this (an empty one is encrypted too).
  if (b.slice(at, BOX_MON).every((v) => v === 0)) return 'empty';
  const pid = b.u32(at);
  const checksum = b.u16(at + 6);
  const blocks = crypt(b.slice(at + 8, BLOCK * 4), checksum);
  const [pa, pb, pc, pd] = blockPlaces(shuffleOf(pid));
  const all = new Bytes(blocks);
  const A = all.at(pa * BLOCK, BLOCK);
  const B = all.at(pb * BLOCK, BLOCK);
  const C = all.at(pc * BLOCK, BLOCK);
  const D = all.at(pd * BLOCK, BLOCK);
  if (b.u16(at + 4) & FLAG_CHECKSUM_FAILED || monChecksum(blocks) !== checksum) return 'damaged';
  if (A.u16(0) === 0) return 'empty';
  const ivs = B.u32(16);
  const bits = B.u8(24);
  const place = (old: number, platinum: number) => (old === FATEFUL_PLACE && platinum ? platinum : old);
  const eggPlace = place(D.u16(22), B.u16(28));
  return {
    pid,
    species: A.u16(0),
    item: A.u16(2),
    otId: A.u32(4),
    exp: A.u32(8),
    friendship: A.u8(12),
    ability: A.u8(13),
    markings: A.u8(14),
    language: A.u8(15),
    evs: six((i) => A.u8(16 + i)),
    condition: six((i) => A.u8(22 + i)),
    moves: [0, 1, 2, 3].map((i) => ({ move: B.u16(i * 2), pp: B.u8(8 + i), ppUps: B.u8(12 + i) })).filter((m) => m.move !== 0),
    ivs: six((i) => (ivs >>> (i * 5)) & 31),
    isEgg: ((ivs >>> 30) & 1) === 1,
    nickname: ivs >>> 31 ? readName(C, 0, 10) : null,
    fateful: (bits & 1) === 1,
    form: bits >>> 3,
    ribbons: ribbons(A.u32(28), B.u32(20), C.u32(24)),
    otName: readName(D, 0, 7),
    otFemale: D.u8(28) >= 128,
    met: { place: place(D.u16(24), B.u16(30)), level: D.u8(28) & 127, date: date(D, 19) },
    egg: eggPlace ? { place: eggPlace, date: date(D, 16) } : null,
    pokerus: D.u8(26),
    ball: D.u8(27),
  };
}

export function readPartyPart(b: Bytes, at: number): RawPartyPart {
  const p = new Bytes(crypt(b.slice(at + BOX_MON, PARTY_MON - BOX_MON), b.u32(at)));
  return {
    status: p.u32(0),
    level: p.u8(4),
    capsuleId: p.u8(5),
    hp: p.u16(6),
    stats: six((i) => p.u16(8 + i * 2)),
    mail: p.at(20, 56),
    capsule: p.at(76, 24),
  };
}
