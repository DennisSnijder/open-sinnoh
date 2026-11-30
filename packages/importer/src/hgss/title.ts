/**
 * HeartGold's title screen (pokeheartgold src/title_screen.c, /a/0/4/6 `demo/title/titledemo`): Ho-Oh in its sky with
 * its loop clip and cloud scroll, its sparkles with their clip, the camera's flight, the theme and Ho-Oh's cry. As on
 * Platinum, the DS's logo, glow and "touch to start" layers are not imported: the app draws its own wordmark.
 *
 * Not imported (in the report): Ho-Oh's texture patterns (BTP0 member 29, the tail's flicker) and material colours
 * (BMA0 member 28, the tail plumes' fade), and the sparkles' texture pattern (member 40, their twinkle): the title's
 * models play joint clips and texture scrolls only.
 *
 * Pack paths `title/houou/houou.gltf` and `title/houou_efct/houou_efct.gltf` (+ textures). Ids `heartgold:TITLE_SCREEN`,
 * `heartgold:MODEL_TITLE_HOUOU`, `heartgold:MODEL_TITLE_HOUOU_EFCT`.
 */
import type { Model, TitleModel, TitleScreen } from '@opensinnoh/contracts';
import { asId } from '@opensinnoh/core';
import { modelToGltf, readJointAnimations, readModels, readSrtAnimations, readTex0 } from '@opensinnoh/g3d';
import { readNarc, type NitroFs } from '@opensinnoh/nds';

/** titledemo's members (TitleScreenAnim_InitObjectsAndCamera, VERSION_HEARTGOLD). */
const TITLEDEMO = { path: '/a/0/4/6', count: 44, hooh: { bmd: 25, bca: 26, bta: 27 }, sparkles: { bmd: 38, bca: 39 } } as const;
/** What the title does not play (TitleScreen_Load3DObjects's other animation files). */
export const TITLE_SKIPPED = ['Ho-Oh texture patterns (BTP0 29)', 'Ho-Oh material colours (BMA0 28)', 'sparkle texture patterns (BTP0 40)'];

/** TitleScreen_Load3DObjects: both models are drawn at (30, 95, 0); the camera is moved by minus that instead. */
const AT: [number, number, number] = [30, 95, 0];
const less = (v: [number, number, number]): [number, number, number] => [v[0] - AT[0], v[1] - AT[1], v[2] - AT[2]];

/**
 * TitleScreenAnim_SetCameraInitialPos (HeartGold): the camera at (625, 152, 256) looking at (−2, 124, −38), FOV 0xB60 (a
 * 15.996° half angle); both lights point up (light 0 normalised, light 1 as stored) and are white. The DS's clipping
 * (0, 0.5) clips nothing with a zero near plane: (1, 4000) here. Its flight is sCameraScript_HG at 5 units a frame.
 */
function camera(): Pick<TitleModel, 'camera' | 'lights' | 'path'> {
  return {
    camera: { position: less([625, 152, 256]), target: less([-2, 124, -38]), fovY: 2 * 15.996, near: 1, far: 4000 },
    lights: [
      { direction: [0, 1, 0], color: [1, 1, 1] },
      { direction: [0, 1953 / 4096, 0], color: [1, 1, 1] },
    ],
    path: {
      speed: 5,
      legs: [
        { hold: 10 * 30, to: less([180, 177, 301]) },
        { hold: 5 * 30, to: less([335, -293, 296]) },
        { hold: 5 * 30, to: less([180, 177, 301]) },
        { hold: 10 * 30, to: less([625, 152, 256]) },
      ],
    },
  };
}

export interface HgssTitleImport {
  titleScreen: TitleScreen;
  models: Model[];
  /** Pack path → bytes. */
  assets: Map<string, Uint8Array>;
}

export function importHgssTitle(fs: NitroFs, ns: string): HgssTitleImport {
  const title = readNarc(fs.file(TITLEDEMO.path));
  if (title.length !== TITLEDEMO.count) throw new Error(`${TITLEDEMO.path}: ${title.length} members, expected ${TITLEDEMO.count}`);
  const t = (i: number) => title[i]!;
  const assets = new Map<string, Uint8Array>();
  const convert = (bmd: Uint8Array, bca: Uint8Array, bta: Uint8Array | null) => {
    const [model, ...more] = readModels(bmd);
    const tex = readTex0(bmd);
    if (!model || more.length || !tex) throw new Error('title: expected one model with its own textures');
    const name = model.name;
    const [clip, ...moreClips] = readJointAnimations(bca);
    if (!clip || moreClips.length) throw new Error(`title ${name}: expected one joint animation`);
    const converted = modelToGltf(model, { embed: tex, animations: [{ clip: clip.name, animation: clip }] });
    if (converted.warnings.length) throw new Error(`title ${name}: ${converted.warnings.join('; ')}`);
    // houou_test is the model's own name in the file: its path and id say what it is.
    const file = name === 'houou_test' ? 'houou' : name;
    assets.set(`title/${file}/${file}.gltf`, new TextEncoder().encode(JSON.stringify(converted.gltf)));
    for (const [f, png] of converted.images) assets.set(`title/${file}/${f}`, png);
    const scroll: TitleModel['scroll'] = (bta ? readSrtAnimations(bta) : []).flatMap((a) =>
      a.materials.map((m) => {
        if (m.scaleS !== 1 || m.scaleT !== 1 || m.rotation[0] !== 0 || m.rotation[1] !== 1) throw new Error(`title ${name}: SRT ${m.material} scales or rotates`);
        return { material: m.material, frames: a.frames, translateS: m.translateS, translateT: m.translateT };
      }),
    );
    const record: Model = { id: asId(`${ns}:MODEL_TITLE_${file.toUpperCase()}`), gltf: asId(`${ns}:title/${file}/${file}.gltf`) };
    const part: TitleModel = { model: record.id, clip: clip.name, ...(scroll.length ? { scroll } : {}), ...camera(), still: true };
    return { record, part };
  };
  const hooh = convert(t(TITLEDEMO.hooh.bmd), t(TITLEDEMO.hooh.bca), t(TITLEDEMO.hooh.bta));
  const sparkles = convert(t(TITLEDEMO.sparkles.bmd), t(TITLEDEMO.sparkles.bca), null);
  const titleScreen: TitleScreen = {
    id: asId(`${ns}:TITLE_SCREEN`),
    model: hooh.part,
    effects: [sparkles.part],
    music: asId(`${ns}:SEQ_GS_POKEMON_THEME`),
    cry: asId(`${ns}:SPECIES_HO_OH`),
  };
  return { titleScreen, models: [hooh.record, sparkles.record], assets };
}
