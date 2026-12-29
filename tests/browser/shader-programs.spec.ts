/**
 * Play links no shader program: a link holds up its frame, so all that play can draw asks for its programs while the first
 * map loads (render programs.ts). A Field of its own over the fixture's game is shown everything: each kind of surface the
 * importers write, sprites' marks, effects, weathers, the hours, a cave, in the DS look and in Cinematic. A
 * style chosen for the first time links its own programs while the old look stays; the second time, none.
 */
import { expect, test } from '@playwright/test';
import type { FieldView } from '@opensinnoh/contracts';

/** `[culling, polygon alpha, texels, lit]`; `edge` texels are all or nothing, `glass` ones also in between. */
const CULLING = ['back', 'none', 'front'] as const;
const SURFACES = CULLING.flatMap((cull) => [31, 9].flatMap((alpha) => [null, 'edge', 'glass'].flatMap((texels) => [true, false].map((lit) => ({ name: 'surface', cull, alpha, texels, lit })))));
/** A pond's bed and a river are materials by their names. */
const WATERS = ['pond_un', 'river'].map((name) => ({ name, cull: 'back' as const, alpha: 31, texels: 'edge', lit: false }));

for (const look of [null, 'cinematic'])
  test(`play links no shader program: ${look ?? 'the DS look'}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'the programs are the same on every screen');
    test.setTimeout(120_000);
    // The app's own field draws behind it.
    await page.setViewportSize({ width: 320, height: 240 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const links: string[] = [];
      Object.assign(window, { links, stage: 'loading' });
      const link = WebGL2RenderingContext.prototype.linkProgram;
      WebGL2RenderingContext.prototype.linkProgram = function (program) {
        if ((this.canvas as HTMLCanvasElement).id === 'shown') links.push((window as unknown as { stage: string }).stage);
        link.call(this, program);
      };
    });
    await page.goto('/?packs=fixture&replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
    const seen = await page.evaluate(
      async ({ look, surfaces }) => {
        const { mountFieldRenderer } = (await new Function('return import("/__test/renderer.js")')()) as typeof import('../../packages/render/src/renderer.ts');
        const { world, registries, state, log } = window.openSinnohApp!.game;
        const style = (window as unknown as { openSinnohEnhanced(c: string | null): void }).openSinnohEnhanced;
        const at = window as unknown as { links: string[]; stage: string };

        // A model for each surface: one quad.
        const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
        const uri = (data: Float32Array | Uint8Array, type = 'application/octet-stream') => `data:${type};base64,${base64(new Uint8Array(data.buffer))}`;
        const picture = async (alphas: number[]) => {
          const canvas = new OffscreenCanvas(8, 8);
          const pixels = new ImageData(8, 8);
          for (let i = 0; i < 64; i++) pixels.data.set([80 + i, 160, 60, alphas[i % alphas.length]!], i * 4);
          canvas.getContext('2d')!.putImageData(pixels, 0, 0);
          return uri(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()), 'image/png');
        };
        const pictures: Record<string, string> = { edge: await picture([0, 255]), glass: await picture([0, 128, 255]) };
        const files = new Map<string, Blob>();
        const model = (name: string, extras: object, texels: string | null, lit: boolean) => {
          const corners = [0, 1, 2, 0, 2, 3].map((i) => [[-6, 0], [6, 0], [6, 12], [-6, 12]][i]!);
          const data = { POSITION: new Float32Array(corners.flatMap(([x, y]) => [x!, y!, 0])), ...(texels && { TEXCOORD_0: new Float32Array(corners.flatMap(([x, y]) => [x! / 12 + 0.5, 1 - y! / 12])) }), ...(lit ? { NORMAL: new Float32Array(corners.flatMap(() => [0, 0, 1])) } : { COLOR_0: new Uint8Array(corners.flatMap(() => [200, 220, 255, 255])) }) };
          const arrays = Object.values(data);
          const color = { diffuse: [0.8, 0.8, 0.8], ambient: [0.4, 0.4, 0.4], specular: [0, 0, 0], emission: [0, 0, 0] };
          const ref = `test:${files.size}`;
          files.set(ref, new Blob([JSON.stringify({
            asset: { version: '2.0' },
            scenes: [{ nodes: [0] }],
            nodes: [{ mesh: 0 }],
            meshes: [{ primitives: [{ attributes: Object.fromEntries(Object.keys(data).map((k, i) => [k, i])), material: 0 }] }],
            materials: [{ name, alphaMode: texels === 'glass' ? 'BLEND' : 'MASK', pbrMetallicRoughness: texels ? { baseColorTexture: { index: 0 } } : {}, extras: { lantern: { polygonId: 5, fog: true, ...extras, ...(lit && { lit, lights: 1, ...color }) } } }],
            ...(texels && { textures: [{ source: 0 }], images: [{ uri: pictures[texels] }] }),
            buffers: arrays.map((a) => ({ byteLength: a.byteLength, uri: uri(a) })),
            bufferViews: arrays.map((a, buffer) => ({ buffer, byteLength: a.byteLength })),
            accessors: arrays.map((a, bufferView) => ({ bufferView, componentType: a instanceof Uint8Array ? 5121 : 5126, normalized: a instanceof Uint8Array, count: 6, type: ['', '', 'VEC2', 'VEC3', 'VEC4'][a.length / 6], ...(bufferView === 0 && { min: [-6, 0, 0], max: [6, 12, 0] }) })),
          })]));
          const id = `${ref}:model` as never;
          (registries.models as Map<string, unknown>).set(id, { id, gltf: ref });
          return id;
        };
        const models = surfaces.map(({ name, cull, alpha, texels, lit }) => model(name, { cull, alpha }, texels, lit));
        const lamp = model('lamp', { glow: 'lamp' }, 'edge', false);
        const print = 'test:FOOTPRINT' as never;
        (registries.fieldEffects as Map<string, unknown>).set(print, { id: print, name: 'FOOTPRINT_SAND_NORTH', model: models[0]! });

        let change: (view: FieldView) => Partial<FieldView> = () => ({});
        const real = world as unknown as { view(): FieldView };
        const patched = Object.assign(Object.create(world) as typeof world, { view: () => { const v = real.view(); return { ...v, clock: { seconds: 43200, period: 'day' }, ...change(v) }; } });
        const assets = { get: async (ref: string) => files.get(ref) ?? (await fetch(`/__opensinnoh/assets/${ref.replace(':', '/')}`)).blob() };
        const canvas = document.createElement('canvas');
        canvas.id = 'shown';
        style(look);
        const field = await mountFieldRenderer(canvas, { world: patched, registries, state, assets, log });
        field.resize(96, 72, 1);
        const draw = async (frames = 3) => {
          const end = performance.now() + 30_000;
          do {
            field.render(1);
            await new Promise(requestAnimationFrame);
            if (performance.now() > end) throw new Error(`${at.stage}: still loading`);
          } while (field.loading());
          for (let i = 0; i < frames; i++) field.render(1);
        };
        const show = async (stage: string, now: typeof change, frames?: number) => {
          at.stage = stage;
          change = now;
          await draw(frames);
        };
        const near = (v: FieldView, x: number, z: number): [number, number, number] => [v.camera.cur[0] + x, v.camera.cur[1] + 2, v.camera.cur[2] + z];
        const placed = (ids: readonly never[]) => (v: FieldView) => ({ features: { models: ids.map((model, i) => ({ key: String(model), model, position: near(v, (i % 10) * 10 - 45, Math.floor(i / 10) * 14 - 28), rotation: [0, 0, 0] })) } }) as unknown as Partial<FieldView>;
        const hour = (seconds: number) => ({ clock: { seconds, period: seconds > 64_800 ? 'night' : 'day' } }) as Partial<FieldView>;

        await draw();
        at.stage = 'a cave';
        world.warp('fixture:GROTTO' as never, 16, 24, 'down');
        if (window.openSinnohGame!.until({ kind: 'idle' }, 3000) === null) throw new Error('the grotto: not idle');
        await draw();
        at.stage = 'the town';
        world.warp('fixture:TOWN' as never, 10, 16, 'down');
        if (window.openSinnohGame!.until({ kind: 'idle' }, 3000) === null) throw new Error('the town: not idle');
        await draw();
        for (let i = 0; i < models.length; i += 10) await show(`the first ${surfaces.slice(i, i + 10).map((s) => Object.values(s).join(' ')).join(', ')}`, placed(models.slice(i, i + 10)), 1);
        await show('footprints', (v) => ({ effects: [print, ...registries.fieldEffects.keys()].map((effect, key) => ({ key, effect, prev: near(v, 0, 8), cur: near(v, 0, 8), tick: 2, facing: 'down' })) }) as unknown as Partial<FieldView>);
        await show("an '!'", (v) => ({ actors: v.actors.map((a) => ({ ...a, emote: true })) }) as Partial<FieldView>);
        await show('the dark', () => ({ darkness: { radius: 60 } }) as Partial<FieldView>);
        await show('lightning', () => ({ lightning: 0.8 }));
        await show('a tint', () => ({ tint: { color: [1, 0.3, 0.7], alpha: 0.5 } }));
        for (const name of ['FOG', 'RAINING', 'SNOWING']) {
          await show(name, () => ({ weather: `fixture:OVERWORLD_WEATHER_${name}` }) as Partial<FieldView>);
          window.openSinnohGame!.advance(60);
          field.render(1);
        }
        await show('a low sun', () => hour(63_400));
        await show('the night', () => hour(79_200));
        await show('lamplight', (v) => ({ ...placed([lamp])(v), ...hour(79_200) }));
        const play = at.links.filter((stage) => stage !== 'loading');
        const loading = at.links.length - play.length;
        const styles: number[] = [];
        for (const next of ['subtle', 'cinematic', null, 'subtle', 'cinematic', null]) {
          const before = at.links.length;
          at.stage = 'a style';
          style(next);
          await draw();
          styles.push(at.links.length - before);
        }
        field.dispose();
        const { memory } = (field as unknown as { renderer: { info: { memory: { geometries: number; textures: number } } } }).renderer.info;
        return { loading, play, styles, memory };
      },
      { look, surfaces: [...SURFACES, ...WATERS] },
    );
    console.log(`links: ${seen.loading} while the map loaded, ${seen.play.length} in play, ${seen.styles.join(' ')} over style changes; left on the GPU: ${JSON.stringify(seen.memory)}`);
    expect(seen.loading).toBeGreaterThan(0);
    expect(seen.play).toEqual([]);
    expect(seen.styles.slice(2)).toEqual([0, 0, 0, 0]);
    // As gpu-memory.rom.spec.ts: what was drawn ahead leaves only its programs.
    expect(seen.memory.geometries).toBeLessThanOrEqual(1);
    expect(seen.memory.textures).toBeLessThanOrEqual(3);
    expect(errors).toEqual([]);
  });
