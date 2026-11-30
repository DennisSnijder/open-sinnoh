/**
 * HeartGold's changed field formats (docs/research/hgss-import.md §2, docs/research/heartgold-1.md H1): the 24-byte
 * map header, the land wrapper's soundplate prefix, the area record, the camera table and overlay 1's object
 * resource tables. The unchanged ones (matrices, events, BDHC, textures, text, SDAT) are Platinum's readers.
 */
import type { FollowMode } from '@opensinnoh/contracts';
import { Reader } from '@opensinnoh/nds';
import { readCamera, type RawCamera } from '../formats/camera.ts';
import { readLandSections, type LandData } from '../formats/map.ts';

/** `MapHeader` (pokeheartgold include/map_header.h): 24 bytes per map, little-endian, bitfields low bit first. */
export interface HgssZoneHeader {
  /** Ordinary encounter member, or null (255). */
  encounters: number | null;
  area: number;
  moveModelBank: number;
  worldMap: { x: number; y: number };
  matrix: number;
  scripts: number;
  initScripts: number;
  textBank: number;
  music: { day: number; night: number };
  events: number;
  mapSection: number;
  areaIcon: number;
  momCallIntro: number;
  region: 'johto' | 'kanto';
  weather: number;
  mapType: number;
  camera: number;
  follow: FollowMode;
  battleBg: number;
  bike: boolean;
  running: boolean;
  escapeRope: boolean;
  fly: boolean;
  outgoingCalls: boolean;
  incomingCalls: boolean;
  radio: boolean;
}

export const HGSS_ZONE_HEADER_SIZE = 24;
/** MAP_FOLLOWMODE_PREVENT, _HEIGHT_RESTRICT, _ALLOW. */
const FOLLOW_MODES: readonly FollowMode[] = ['prevent', 'height-restrict', 'allow'];

export function readHgssZoneHeaders(bytes: Uint8Array, count: number): HgssZoneHeader[] {
  if (bytes.length !== count * HGSS_ZONE_HEADER_SIZE) throw new Error(`map headers: expected ${count * HGSS_ZONE_HEADER_SIZE} bytes, got ${bytes.length}`);
  const r = new Reader(bytes);
  return Array.from({ length: count }, (_, i) => {
    const o = i * HGSS_ZONE_HEADER_SIZE;
    const mm = r.u16(o + 2);
    const sec = r.u16(o + 18);
    const bits = r.u32(o + 20);
    const bit = (n: number) => ((bits >>> n) & 1) === 1;
    const follow = FOLLOW_MODES[(bits >>> 18) & 3];
    if (!follow) throw new Error(`map header ${i}: follow mode ${(bits >>> 18) & 3}`);
    const enc = r.u8(o);
    return {
      encounters: enc === 0xff ? null : enc,
      area: r.u8(o + 1),
      moveModelBank: mm & 0xf,
      worldMap: { x: (mm >> 4) & 0x3f, y: (mm >> 10) & 0x3f },
      matrix: r.u16(o + 4),
      scripts: r.u16(o + 6),
      initScripts: r.u16(o + 8),
      textBank: r.u16(o + 10),
      music: { day: r.u16(o + 12), night: r.u16(o + 14) },
      events: r.u16(o + 16),
      mapSection: sec & 0xff,
      areaIcon: (sec >> 8) & 0xf,
      momCallIntro: (sec >> 12) & 0xf,
      region: bit(0) ? 'kanto' : 'johto',
      weather: (bits >>> 1) & 0x7f,
      mapType: (bits >>> 8) & 0xf,
      camera: (bits >>> 12) & 0x3f,
      follow,
      battleBg: (bits >>> 20) & 0x1f,
      bike: bit(25),
      running: bit(26),
      escapeRope: bit(27),
      fly: bit(28),
      outgoingCalls: bit(29),
      incomingCalls: bit(30),
      radio: bit(31),
    };
  });
}

/** The soundplate header's low half on every land member. */
export const SOUNDPLATE_MAGIC = 0x1234;

/**
 * A HeartGold land member: Platinum's four section sizes, a u32 soundplate header (low half 0x1234, high half the
 * payload's byte length), the payload, then the sections. The payload's meaning is not read yet: it is kept raw.
 */
export function readHgssLandData(bytes: Uint8Array): LandData & { soundplate: Uint8Array } {
  const r = new Reader(bytes);
  const header = r.u32(16);
  if ((header & 0xffff) !== SOUNDPLATE_MAGIC) throw new Error(`land data: soundplate header 0x${header.toString(16)}, expected low half 0x${SOUNDPLATE_MAGIC.toString(16)}`);
  const length = header >>> 16;
  if (20 + length > bytes.length) throw new Error(`land data: soundplate payload of ${length} bytes past the member's ${bytes.length}`);
  return { ...readLandSections(bytes, 20 + length), soundplate: r.slice(20, 20 + length) };
}

/** An area (pokeheartgold AreaDataManager_Alloc/_Load): its prop set, textures, prop animations, kind and light. */
export interface HgssAreaData {
  /** area_build list and areabm_texset member. */
  propSet: number;
  mapTextureSet: number;
  /** Prop animation file, or null (0xFFFF). */
  propAnimations: number | null;
  /** Outdoor areas draw props from the outdoor build models, rooms from the room ones. */
  outdoor: boolean;
  /** The arealight member (AreaDataManager_GetAreaLightArchiveID: kind 0 → 1, 1 → 0, 2 → 3). */
  light: number;
}

/** AreaDataManager_GetAreaLightArchiveID: the light kind → arealight member. */
const LIGHT_OF_KIND = [1, 0, 3];

export function readHgssAreaData(bytes: Uint8Array): HgssAreaData {
  if (bytes.length !== 8) throw new Error(`area data: ${bytes.length} bytes, expected 8`);
  const r = new Reader(bytes);
  const kind = r.u8(6);
  if (kind > 1) throw new Error(`area data: building kind ${kind}`);
  const light = LIGHT_OF_KIND[r.u8(7)];
  if (light === undefined) throw new Error(`area data: light kind ${r.u8(7)}`);
  const anim = r.u16(4);
  return { propSet: r.u16(0), mapTextureSet: r.u16(2), propAnimations: anim === 0xffff ? null : anim, outdoor: kind === 1, light };
}

/** A camera entry (overlay 1 FieldCamera_Create's table): Platinum's 24 bytes, then a target offset (3 fx32). */
export const HGSS_CAMERA_SIZE = 36;

export function readHgssCameras(bytes: Uint8Array, count: number): (RawCamera & { offset: [number, number, number] })[] {
  if (bytes.length !== count * HGSS_CAMERA_SIZE) throw new Error(`camera table: expected ${count * HGSS_CAMERA_SIZE} bytes, got ${bytes.length}`);
  const r = new Reader(bytes);
  return Array.from({ length: count }, (_, i) => {
    const o = i * HGSS_CAMERA_SIZE;
    return { ...readCamera(r, o, i), offset: [r.i32(o + 24) / 4096, r.i32(o + 28) / 4096, r.i32(o + 32) / 4096] };
  });
}

/** Overlay 1's object resource table: per sprite id its mmodel member and its billboard info (sentinel sprite 0xFFFF). */
export interface ObjectResource {
  sprite: number;
  mmodel: number;
  /** The entry's low ten bits (not read yet). */
  flags: number;
  /** Index into the billboard infos. */
  billboard: number;
}

export function readObjectResources(bytes: Uint8Array): ObjectResource[] {
  const r = new Reader(bytes);
  const out: ObjectResource[] = [];
  for (let o = 0; ; o += 6) {
    if (o + 6 > bytes.length) throw new Error('object resources: no 0xFFFF sentinel');
    const sprite = r.u16(o);
    if (sprite === 0xffff) {
      if (o + 6 !== bytes.length) throw new Error('object resources: bytes after the sentinel');
      return out;
    }
    const v = r.u16(o + 4);
    out.push({ sprite, mmodel: r.u16(o + 2), flags: v & 0x3ff, billboard: v >> 10 });
  }
}

/** A billboard info: the frame sequence (index into the sequence list) and the RAM address of its animation table. */
export interface BillboardInfo {
  model: number;
  sequence: number;
  animations: number;
}

export const BILLBOARD_INFO_SIZE = 8;

export function readBillboardInfos(bytes: Uint8Array): BillboardInfo[] {
  if (bytes.length % BILLBOARD_INFO_SIZE) throw new Error(`billboard infos: ${bytes.length} bytes`);
  const r = new Reader(bytes);
  return Array.from({ length: bytes.length / BILLBOARD_INFO_SIZE }, (_, i) => ({ model: r.u8(i * 8 + 2), sequence: r.u8(i * 8 + 3), animations: r.u32(i * 8 + 4) }));
}

/** `{u16 sequence, u16 mmodel member}` pairs until sequence 0xFF: the frame sequences' members. */
export function readSequenceMembers(bytes: Uint8Array): Map<number, number> {
  const r = new Reader(bytes);
  const out = new Map<number, number>();
  for (let o = 0; ; o += 4) {
    if (o + 4 > bytes.length) throw new Error('sequence members: no 0xFF sentinel');
    const seq = r.u16(o);
    if (seq === 0xff) {
      if (o + 4 !== bytes.length) throw new Error('sequence members: bytes after the sentinel');
      return out;
    }
    out.set(seq, r.u16(o + 2));
  }
}

/** The opcodes the new game's init script uses (pokeheartgold gScriptCmdTable / asm/macros/script.inc). */
const OP = { end: 2, setFlag: 30, lotoIdSet: 505 } as const;

/**
 * The flags the new game's init script sets (scr_seq_0149, script_manager.c `_std_init`): a straight list of SetFlag,
 * one LotoIDSet (the lottery id, drawn at random: returned as `skipped`) and End. Any other command fails: the field
 * scripts are not decoded yet (H2).
 */
export function readNewGameFlags(file: Uint8Array): { flags: number[]; skipped: string[] } {
  const r = new Reader(file);
  const entry = r.i32(0) + 4;
  if (r.u16(4) !== 0xfd13) throw new Error('new game script: more than one entry');
  const flags: number[] = [];
  const skipped: string[] = [];
  for (let o = entry; ; ) {
    const op = r.u16(o);
    o += 2;
    if (op === OP.end) return { flags, skipped };
    if (op === OP.setFlag) {
      flags.push(r.u16(o));
      o += 2;
    } else if (op === OP.lotoIdSet) skipped.push('LotoIDSet (the lottery id)');
    else throw new Error(`new game script: command ${op} at 0x${(o - 2).toString(16)} is not read`);
  }
}
