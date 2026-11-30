/**
 * HeartGold's title screen (pokeheartgold src/title_screen.c, /a/0/4/6 `demo/title/titledemo`): Ho-Oh in its sky with
 * its loop clip and cloud scroll, its sparkles with their clip, the camera's flight, the theme and Ho-Oh's cry. As on
 * Platinum, the DS's logo, glow and "touch to start" layers are not imported: the app draws its own wordmark.
 *
 * The sparkles twinkle by their texture pattern (BTP0 member 40). The DS also binds a texture pattern (member 29) and
 * material colours (BMA0 member 28) to Ho-Oh, but their materials are the sparkles' (`ho_tail_pa1`, `lambert30`, …),
 * which Ho-Oh lacks: on the DS they change nothing, so they are checked to name none of Ho-Oh's and left out.
 *
 * Pack paths `title/houou/houou.gltf` and `title/houou_efct/houou_efct.gltf` (+ textures). Ids `heartgold:TITLE_SCREEN`,
 * `heartgold:MODEL_TITLE_HOUOU`, `heartgold:MODEL_TITLE_HOUOU_EFCT`.
 */
import type { Model, TitleModel, TitleScreen } from '@opensinnoh/contracts';
import { asId } from '@opensinnoh/core';
import { decodeTexture, encodePng, findPalette, findTexture, modelToGltf, readColorAnimations, readJointAnimations, readModels, readPatternAnimations, readSrtAnimations, readTex0 } from '@opensinnoh/g3d';
import { readNarc, type NitroFs } from '@opensinnoh/nds';

/** titledemo's members (TitleScreenAnim_InitObjectsAndCamera, VERSION_HEARTGOLD). */
const TITLEDEMO = { path: '/a/0/4/6', count: 44, hooh: { bmd: 25, bca: 26, bta: 27, btp: 29, bma: 28 }, sparkles: { bmd: 38, bca: 39, btp: 40 } } as const;

/** TitleScreen_Load3DObjects: both models are drawn at (30, 95, 0); the camera is moved by minus that instead. */
const AT: [number, number, number] = [30, 95, 0];
const less = (v: [number, number, number]): [number, number, number] => [v[0] - AT[0], v[1] - AT[1], v[2] - AT[2]];

/**
 * TitleScreenAnim_SetCameraInitialPos (HeartGold): the camera at (625, 152, 256) looking at (−2, 124, −38), FOV 0xB60 (a
 * 15.996° half angle); both lights point up (light 0 normalised, light 1 as stored) and are white. The DS's clipping
 * (0, 0.5) clips nothing with a zero near plane: (1, 12000) here (the sky sphere reaches past 5,000). Its flight is sCameraScript_HG at 5 units a frame.
 */
function camera(): Pick<TitleModel, 'camera' | 'lights' | 'path'> {
  return {
    camera: { position: less([625, 152, 256]), target: less([-2, 124, -38]), fovY: 2 * 15.996, near: 1, far: 12000 },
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
  const convert = (bmd: Uint8Array, bca: Uint8Array, bta: Uint8Array | null, btp: Uint8Array | null) => {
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
    const patterns: TitleModel['patterns'] = (btp ? readPatternAnimations(btp) : []).flatMap((a) =>
      a.materials.map((m) => {
        if (!model.materials.some((x) => x.name === m.material)) throw new Error(`title ${name}: texture pattern for missing material ${m.material}`);
        return {
          material: m.material,
          frames: a.frames,
          keys: m.keys.map((k) => {
            const path = `title/${file}/${k.texture}__${k.palette}.png`;
            if (!assets.has(path)) {
              const tx = findTexture(tex, k.texture);
              assets.set(path, encodePng(tx.width, tx.height, decodeTexture(tex, tx, findPalette(tex, k.palette))));
            }
            return { frame: k.frame, image: asId(`${ns}:${path}`) };
          }),
        };
      }),
    );
    const record: Model = { id: asId(`${ns}:MODEL_TITLE_${file.toUpperCase()}`), gltf: asId(`${ns}:title/${file}/${file}.gltf`) };
    const part: TitleModel = { model: record.id, clip: clip.name, ...(scroll.length ? { scroll } : {}), ...(patterns.length ? { patterns } : {}), ...camera(), still: true };
    return { record, part, materials: new Set(model.materials.map((m) => m.name)) };
  };
  const hooh = convert(t(TITLEDEMO.hooh.bmd), t(TITLEDEMO.hooh.bca), t(TITLEDEMO.hooh.bta), null);
  const sparkles = convert(t(TITLEDEMO.sparkles.bmd), t(TITLEDEMO.sparkles.bca), null, t(TITLEDEMO.sparkles.btp));
  // The pattern and colours the DS binds to Ho-Oh name none of its materials (NNS binds by name): nothing to play.
  const bound = [...readPatternAnimations(t(TITLEDEMO.hooh.btp)), ...readColorAnimations(t(TITLEDEMO.hooh.bma))].flatMap((a) => a.materials.map((m) => m.material));
  const named = bound.filter((m) => hooh.materials.has(m));
  if (named.length) throw new Error(`title: Ho-Oh's pattern or colours name its materials ${named.join(', ')}`);
  const titleScreen: TitleScreen = {
    id: asId(`${ns}:TITLE_SCREEN`),
    model: hooh.part,
    effects: [sparkles.part],
    music: asId(`${ns}:SEQ_GS_POKEMON_THEME`),
    cry: asId(`${ns}:SPECIES_HO_OH`),
  };
  return { titleScreen, models: [hooh.record, sparkles.record], assets };
}
