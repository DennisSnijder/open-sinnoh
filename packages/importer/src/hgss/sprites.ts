/**
 * HeartGold's overworld characters (docs/research/heartgold-1.md H1): per object sprite id, overlay 1's object resource
 * table gives the mmodel member (its texture set) and a billboard info, which gives the frame sequence (an mmodel
 * member through the sequence list) and the animation table (`{start, end, type}` rows until type 2, Platinum's layout).
 * The sets convert through Platinum's atlas and frame-table code (assets/poses.ts) with HeartGold's sequence names.
 * Sprite records are keyed by sprite id, as Platinum's are by object gfx; a sprite whose set does not convert is a
 * model sprite with no model (drawn as nothing, still collides), counted in the import report.
 */
import type { BillboardSprite, Sprite } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { buildSpriteAtlas, encodePng, readFrameSequence, readTex0 } from '@opensinnoh/g3d';
import { Reader } from '@opensinnoh/nds';
import type { BillboardAnim } from '../assets/object-gfx.ts';
import { isStaticSet, staticAnimations } from '../assets/index.ts';
import { frameTableAnimations } from '../assets/poses.ts';
import { berryTreeAtlas } from '../assets/berry-trees.ts';
import { followerAnimations, followerAtlas, MMODEL as FOLLOWER_SETS } from './followers.ts';
import type { BillboardInfo, ObjectResource } from './formats.ts';

/**
 * HeartGold's frame sequences by sequence index: those Platinum also has keep its names (and its pose names): the
 * Pokémon Center's nurse (11: her bow) and the player's sets: Surf, fishing, the notebook of a save, and handing over the
 * Pokémon (15: PLAYER_STATE_HEAL's SPRITE_BANZAIHERO, the PlayerGive and PlayerReceive movements' animations 0 and 1).
 * The Sprayduck's and the Pokétch's (5, 13) are still Platinum's trainer, and no script of HeartGold's shows them.
 */
const SEQUENCE_NAMES: Readonly<Record<number, string>> = { 0: 'generic-walk', 1: 'walk-and-run', 3: 'bike', 5: 'spray-duck', 6: 'surf', 10: 'fishing', 11: 'pokecenter-nurse', 13: 'poketch', 14: 'save', 15: 'heal-pokecenter', 24: 'apricorn-tree' };
/** Static-shaped sets drawn from their frame table: Surf's by direction, the save's two frames (as Platinum's, assets/index.ts). */
const FROM_TABLE: ReadonlySet<number> = new Set([6, 14]);
/** The Apricorn trees' sequence: numbered frames with a palette each, as Platinum's berry trees; rest, the wiggle and the bounce. */
const TREE_SEQUENCE = 24;
/** Ho-Oh's and Lugia's sequences: they stand in the air, on their first animation (sub_0205F328 0), which beats their wings. */
const HOVERING: ReadonlySet<number> = new Set([27, 28]);
export const hgssSequenceName = (seq: number): string => SEQUENCE_NAMES[seq] ?? `hg-seq-${seq}`;

/** An animation table: `{u32 start, u32 end, u32 type}` rows, type 0 loops, 1 plays once, 2 ends the table. */
export function readAnimTable(code: Uint8Array, at: number, what: string): BillboardAnim[] {
  const r = new Reader(code);
  const out: BillboardAnim[] = [];
  for (let o = at; ; o += 12) {
    const type = r.u32(o + 8);
    if (type === 2) return out;
    if (type !== 0 && type !== 1) throw new Error(`${what}: animation type ${type}`);
    out.push({ start: r.u32(o), end: r.u32(o + 4), loop: type === 0 });
  }
}

export interface HgssSpriteTables {
  resources: ObjectResource[];
  billboards: BillboardInfo[];
  /** Sequence index → mmodel member. */
  sequences: ReadonlyMap<number, number>;
  /** Overlay 1's code and RAM address (the billboard infos point at their animation tables there). */
  overlay: { code: Uint8Array; ram: number };
  /** The objects drawn as models: sprite → its model's record (`HGSS_TABLES.objectModels`). */
  models: ReadonlyMap<number, Id>;
}

/**
 * The sprites of `spriteIds` (each in the resource table): billboards where the set converts, else model sprites with no
 * model. `id(sprite)` names a record; atlases are `sprites/<mmodel>.png`, one per set.
 */
export function importHgssSprites(
  mm: readonly Uint8Array[],
  tables: HgssSpriteTables,
  spriteIds: Iterable<number>,
  ns: string,
  id: (sprite: number) => Id,
  unknown: (kind: string, what: string) => void,
): { sprites: Sprite[]; assets: Map<string, Uint8Array> } {
  const bySprite = new Map(tables.resources.map((r) => [r.sprite, r]));
  const assets = new Map<string, Uint8Array>();
  const sets = new Map<string, Omit<BillboardSprite, 'id' | 'sourceIndex'> | null>();
  let followerFrames: ReturnType<typeof followerAnimations> | undefined;
  const setOf = (res: ObjectResource): Omit<BillboardSprite, 'id' | 'sourceIndex'> | null => {
    const key = `${res.mmodel}/${res.billboard}`;
    if (sets.has(key)) return sets.get(key)!;
    let set: Omit<BillboardSprite, 'id' | 'sourceIndex'> | null = null;
    try {
      const info = tables.billboards[res.billboard];
      if (!info) throw new Error(`billboard info ${res.billboard} is past the table`);
      const member = tables.sequences.get(info.sequence);
      if (member === undefined) throw new Error(`frame sequence ${info.sequence} has no mmodel member`);
      const tex0 = readTex0(mm[res.mmodel] ?? new Uint8Array());
      if (!tex0) throw new Error(`mmodel ${res.mmodel} has no TEX0`);
      if (res.mmodel >= FOLLOWER_SETS.first) {
        // A Pokémon standing in the field (SPRITE_FOLLOWER_MON_STATIC_*): its follower set, drawn as a follower is
        // (hgss/followers.ts: the follow-mon sequence, the normal palette).
        if (tex0.textures.length !== 8 || tex0.palettes.length !== 2) throw new Error(`follower set ${res.mmodel}: ${tex0.textures.length} textures, ${tex0.palettes.length} palettes`);
        const { png, size } = followerAtlas(tex0, 0);
        const path = `sprites/${res.mmodel}.png`;
        if (!assets.has(path)) assets.set(path, png);
        const frames = (followerFrames ??= followerAnimations(mm[FOLLOWER_SETS.sequence]!));
        const animations: BillboardSprite['animations'] = {};
        for (const dir of ['up', 'down', 'left', 'right'] as const) animations[`stand-${dir}`] = animations[`walk-${dir}`] = frames[dir];
        set = { atlas: asId(`${ns}:${path}`), frameSize: size, frameCount: 8, animations };
        sets.set(key, set);
        return set;
      }
      const tree = info.sequence === TREE_SEQUENCE;
      const atlas = tree ? berryTreeAtlas(tex0) : buildSpriteAtlas(tex0);
      const at = info.animations - tables.overlay.ram;
      if (at < 0 || at >= tables.overlay.code.length) throw new Error(`animation table 0x${info.animations.toString(16)} is outside overlay 1`);
      // A static set (signs, rocks, Poké Balls: 1–4 square frames) stands and loops as Platinum's do (assets/index.ts).
      const table = readAnimTable(tables.overlay.code, at, `billboard info ${res.billboard}`);
      // Only the picked tree has the bounce's frames (the tree changes to it as its Apricorn comes out).
      const rows = tree && atlas.frameCount === 3 ? table.slice(0, 2) : table;
      const animations = isStaticSet(tex0) && !FROM_TABLE.has(info.sequence) ? staticAnimations(atlas.frameCount) : frameTableAnimations(readFrameSequence(mm[member]!), hgssSequenceName(info.sequence), atlas, rows);
      if (HOVERING.has(info.sequence)) for (const dir of ['up', 'down', 'left', 'right'] as const) animations[`stand-${dir}`] = animations[`walk-${dir}`] = animations[`pose-${hgssSequenceName(info.sequence)}-0`]!;
      const path = `sprites/${res.mmodel}.png`;
      if (!assets.has(path)) assets.set(path, encodePng(atlas.width, atlas.frameSize, atlas.rgba));
      set = { atlas: asId(`${ns}:${path}`), frameSize: atlas.frameSize, frameCount: atlas.frameCount, animations };
    } catch (e) {
      unknown('sprite-set', `mmodel ${res.mmodel} with billboard info ${res.billboard}: ${(e as Error).message} (drawn as nothing)`);
    }
    sets.set(key, set);
    return set;
  };
  const sprites: Sprite[] = [];
  for (const sprite of [...new Set(spriteIds)].sort((a, b) => a - b)) {
    const res = bySprite.get(sprite);
    if (!res) throw new Error(`sprite ${sprite} is not in the object resource table`);
    const model = tables.models.get(sprite);
    if (model) {
      sprites.push({ id: id(sprite), sourceIndex: sprite, model });
      continue;
    }
    const set = setOf(res);
    sprites.push(set ? { id: id(sprite), sourceIndex: sprite, ...set } : { id: id(sprite), sourceIndex: sprite, model: null });
  }
  return { sprites, assets };
}
