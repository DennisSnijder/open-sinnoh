import { bySource, type Id } from '@opensinnoh/core';
import { baseNs, gameOf, type Chunk, type Facing, type Matrix, type Registries, type TileBehavior } from '@opensinnoh/contracts';
import { terrainHeight } from './terrain.ts';

export const TILE = 16;
export const CHUNK_TILES = 32;
export const CHUNK_SIZE = TILE * CHUNK_TILES;

export const tileCentre = (t: number) => t * TILE + TILE / 2;

// Tile behaviours by `tileBehaviors` name (decomp include/constants/field/map_tile_behaviors.h without TILE_BEHAVIOR_).
/** Stairs (WARP_STAIRS_EAST/WEST): the side the stairs are on, pushed to take them. */
export const BEHAVIOUR_STAIRS: Partial<Record<string, Facing>> = { WARP_STAIRS_EAST: 'right', WARP_STAIRS_WEST: 'left' };
/** Exit mats (WARP_ENTRANCE_*): the way out, where the arrow beyond them points (ov5_021F6414). */
export const BEHAVIOUR_EXIT_ARROW: Partial<Record<string, Facing>> = { WARP_ENTRANCE_NORTH: 'up', WARP_ENTRANCE_SOUTH: 'down', WARP_ENTRANCE_WEST: 'left', WARP_ENTRANCE_EAST: 'right' };
/** Step-on warps that set the arrival facing north (decomp Field_CheckTransition). */
export const BEHAVIOUR_WARP_NORTH = new Set(['WARP_ENTRANCE_NORTH', 'WARP_NORTH']);
/**
 * The tiles whose warp fires when stepped on (decomp Field_CheckTransition; HeartGold's ladders too). On any other tile the
 * event is only a place to arrive at: the lifts and rooms of the Elite Four have no way back.
 */
export const BEHAVIOUR_STEP_WARP = new Set([...BEHAVIOUR_WARP_NORTH, 'WARP_PANEL', 'ESCALATOR', 'ESCALATOR_FLIP_FACE', 'LADDER_DOWN', 'LADDER_NORTH', 'LADDER_SOUTH']);
/** Warp tiles that fire when pushed in their direction, not when stepped on (decomp Field_CheckMapTransition). */
export const BEHAVIOUR_PUSH_WARP: Partial<Record<string, Facing>> = {
  WARP_ENTRANCE_EAST: 'right',
  WARP_ENTRANCE_WEST: 'left',
  WARP_ENTRANCE_SOUTH: 'down',
  WARP_EAST: 'right',
  WARP_WEST: 'left',
  WARP_SOUTH: 'down',
  ...BEHAVIOUR_STAIRS,
};

/** The tile behaviour record of a behaviour byte in a game's numbering (a missing record fails loudly). */
function behaviourOf(reg: Registries, byte: number, ns: string): TileBehavior {
  const b = bySource(reg.tileBehaviors, byte, ns);
  if (!b) throw new Error(`world: tile behaviour 0x${byte.toString(16)} has no ${ns} tileBehaviors record`);
  return b;
}

/** The `tileBehaviors` name of a behaviour byte of the base game (the Distortion World's cells). */
export function behaviourName(reg: Registries, byte: number): string {
  return behaviourOf(reg, byte, baseNs(reg)).name;
}

/**
 * Where a matrix sits in its zone's tile space (contracts `DistortionRoom.offset`; decomp
 * LandDataManager_DistortionWorldSetOffsets): x/z in tiles, y in world units. Zero for ordinary zones.
 */
export interface GridOffset {
  x: number;
  y: number;
  z: number;
}

const NO_OFFSET: GridOffset = { x: 0, y: 0, z: 0 };

/** The grid offset of a zone: its Distortion World room's, else none. */
export function gridOffset(reg: Registries, zone: Id): GridOffset {
  const room = reg.distortionRooms.get(zone);
  return room ? { x: room.offset.x, y: room.offset.altitude * TILE, z: room.offset.z } : NO_OFFSET;
}

/**
 * Tile queries on one matrix: collision, behaviour byte, terrain height. Tile and world coordinates are the
 * zone's: with an `offset` (a Distortion World room) the matrix starts at that tile and its land is raised by
 * `offset.y` units (decomp TerrainCollisionManager GetHeight and GetTileAttributes).
 */
export class MapGrid {
  /** The namespace whose tile behaviour numbers the matrix's chunks use: its game's. */
  private readonly ns: string;

  constructor(
    private readonly reg: Registries,
    readonly matrix: Matrix,
    readonly offset: GridOffset = NO_OFFSET,
  ) {
    this.ns = gameOf(reg, matrix.id).ns;
  }

  private chunk(id: Id): Chunk {
    const c = this.reg.chunks.get(id);
    if (!c) throw new Error(`world: missing chunks record ${id}`);
    return c;
  }

  /** Matrix cell index of a tile, or null outside the matrix. */
  cell(tx: number, tz: number): number | null {
    const m = this.matrix;
    tx -= this.offset.x;
    tz -= this.offset.z;
    if (tx < 0 || tz < 0 || tx >= m.width * CHUNK_TILES || tz >= m.height * CHUNK_TILES) return null;
    return Math.floor(tx / CHUNK_TILES) + Math.floor(tz / CHUNK_TILES) * m.width;
  }

  chunkAt(tx: number, tz: number): { chunk: Chunk; cell: number } | null {
    const cell = this.cell(tx, tz);
    if (cell === null) return null;
    const id = this.matrix.chunks[cell];
    return id ? { chunk: this.chunk(id), cell } : null;
  }

  tile(tx: number, tz: number): number | null {
    const c = this.chunkAt(tx, tz);
    return c ? c.chunk.tiles[((tx - this.offset.x) % CHUNK_TILES) + ((tz - this.offset.z) % CHUNK_TILES) * CHUNK_TILES]! : null;
  }

  /** The tile's behaviour record (by byte, in the matrix's game's numbering); outside the matrix, behaviour 0 (NONE). */
  behaviourRecord(tx: number, tz: number): TileBehavior {
    return behaviourOf(this.reg, (this.tile(tx, tz) ?? 0) & 0xff, this.ns);
  }

  /** The tile's behaviour name; outside the matrix = NONE. */
  behaviour(tx: number, tz: number): string {
    return this.behaviourRecord(tx, tz).name;
  }

  /** The A-press script of the tile's behaviour, if it has one. */
  interaction(tx: number, tz: number): TileBehavior['interact'] | undefined {
    return this.behaviourRecord(tx, tz).interact;
  }

  blocked(tx: number, tz: number): boolean {
    const t = this.tile(tx, tz);
    return t === null || (t & 0x8000) !== 0;
  }

  /** Height at a world position (x, z in world units). */
  heightAt(wx: number, wz: number, current: number): number {
    return this.terrainHeight(wx, wz, current) ?? current;
  }

  /** The level a cell's chunk stands at. */
  altitude(cell: number): number {
    return (this.matrix.altitudes?.[cell] ?? 0) * 8 + this.offset.y;
  }

  /** The BDHC height at a world point, or null where no plate is (decomp CalculateObjectHeight's FALSE). */
  terrainHeight(wx: number, wz: number, current: number): number | null {
    const c = this.chunkAt(Math.floor(wx / TILE), Math.floor(wz / TILE));
    if (!c) return null;
    const mx = c.cell % this.matrix.width;
    const mz = Math.floor(c.cell / this.matrix.width);
    const altitude = this.altitude(c.cell);
    const ox = this.offset.x * TILE;
    const oz = this.offset.z * TILE;
    const y = terrainHeight(c.chunk.terrain, wx - ox - (mx * CHUNK_SIZE + CHUNK_SIZE / 2), wz - oz - (mz * CHUNK_SIZE + CHUNK_SIZE / 2), current - altitude);
    return y === null ? null : y + altitude;
  }
}
