import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { AssetSource, ModelSprite } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { characterGltf, WALK_BODY_Y } from '../../../tests/fixtures/mod.ts';
import { AssetCache } from './assets.ts';
import { FACING_YAW, modelClipAt, modelClips } from './renderer.ts';

// three's FileLoader (the glTF's buffer, read as a blob URL) reports progress with the browser's ProgressEvent.
globalThis.ProgressEvent ??= class extends Event {
  readonly lengthComputable = false;
  readonly loaded = 0;
  readonly total = 0;
} as unknown as typeof ProgressEvent;

/** A mod's files as an AssetSource (only `lantern-folk:` refs). */
function modSource(): AssetSource {
  const { gltf, bin } = characterGltf();
  const files = new Map<string, Blob>([
    ['lantern-folk:models/character.gltf', new Blob([gltf])],
    ['lantern-folk:models/character.bin', new Blob([bin as BlobPart])],
  ]);
  return { get: async (ref) => files.get(ref) ?? Promise.reject(new Error(`no asset ${ref}`)) };
}

const record: ModelSprite = { id: 'fixture:SPRITE_HELPER' as Id, model: 'lantern-folk:MODEL_CHARACTER' as Id, turns: true, clips: { stand: 'stand', walk: 'walk' } };

it("loads a mod's original glTF in place of a fixture model, its buffer read from the mod's own folder", async () => {
  const model = await new AssetCache(modSource()).model('lantern-folk:models/character.gltf');
  expect(model.scene.getObjectByName('nose')).toBeDefined();
  expect(model.animations.map((a) => a.name).sort()).toEqual(['stand', 'walk']);
  await expect(new AssetCache(modSource()).model('lantern-folk:models/missing.gltf')).rejects.toThrow('no asset lantern-folk:models/missing.gltf');
});

it('turns a model sprite to its facing and plays its clips timed by the walk loop (0.52.0)', async () => {
  const model = await new AssetCache(modSource()).model('lantern-folk:models/character.gltf');
  const root = model.scene.clone(true);
  const clips = modelClips(record, model.animations);
  const mixer = new THREE.AnimationMixer(root);
  const at = (name: string) => {
    root.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(root.getObjectByName(name)!.matrixWorld);
  };
  const pose = (facing: keyof typeof FACING_YAW, anim: 'stand' | 'walk' | 'run', animTick: number) => {
    root.rotation.y = FACING_YAW[facing];
    const clip = modelClipAt(clips, { anim, animTick })!;
    mixer.stopAllAction();
    const action = mixer.clipAction(clip.clip);
    action.play();
    action.time = clip.time;
    mixer.update(0);
    return clip;
  };
  // The nose is on the model's +Z front: toward the camera facing down, away facing up, to each side for left and right.
  pose('down', 'stand', 0);
  expect(at('nose').z).toBeCloseTo(5.5);
  pose('up', 'stand', 0);
  expect(at('nose').z).toBeCloseTo(-5.5);
  pose('left', 'stand', 0);
  expect(at('nose').x).toBeCloseTo(-5.5);
  pose('right', 'stand', 0);
  expect(at('nose').x).toBeCloseTo(5.5);
  // Walking: the 16-frame loop spread over the clip (1 s): frame 4 is a quarter in, where the body is up.
  expect(pose('down', 'walk', 4)).toMatchObject({ clip: clips.walk, time: 0.25 });
  expect(at('body').y).toBeCloseTo(WALK_BODY_Y[1]!);
  expect(pose('down', 'walk', 8).time).toBe(0.5);
  expect(at('body').y).toBeCloseTo(WALK_BODY_Y[2]!);
  expect(pose('down', 'run', 20)).toMatchObject({ clip: clips.walk, time: 0.25 });
  // Standing plays the stand clip from its start: the head at rest.
  expect(pose('down', 'stand', 0)).toMatchObject({ clip: clips.stand, time: 0 });
  expect(at('head').y).toBeCloseTo(17);
});

it('uses one clip for both when a sprite names only one, and fails loudly on a clip its model lacks', () => {
  const walk = new THREE.AnimationClip('walk', 2, []);
  const only = modelClips({ ...record, clips: { walk: 'walk' } }, [walk]);
  expect(modelClipAt(only, { anim: 'stand', animTick: 7 })).toEqual({ clip: walk, time: 0 });
  expect(modelClipAt(only, { anim: 'walk', animTick: 8 })).toEqual({ clip: walk, time: 1 });
  expect(modelClipAt({}, { anim: 'walk', animTick: 8 })).toBeNull();
  expect(() => modelClips(record, [walk])).toThrow('render: sprite fixture:SPRITE_HELPER names clip "stand" for stand, but its model has "walk"');
});
