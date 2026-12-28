import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import type { Registries, ShipScene, StorySceneView } from '@opensinnoh/contracts';
import { Driver, loadFixture, newState } from './test-support.ts';

const FRAMES: Record<string, number> = {
  'bell-rise': 61, bell: 61, 'bell-shimmer': 31, 'bell-corner': 61, cry: 45,
  'rainbow-begin': 30, 'rainbow-loop': 30, 'rainbow-end': 30, 'sky-day': 135, 'tower-day': 200,
};
const SEQUENCES = [2319, 2314, 2352, 2350, 2354, 2351, 2349];

/** The fixture with the scenes' models (their lengths alone), the sounds they play and Ho-Oh's number. */
function run(body: string[], more: Record<string, string[]> = {}) {
  const fixture = loadFixture();
  const sequences = new Map(fixture.registries.sequences);
  const species = new Map(fixture.registries.species);
  const [id, game] = [...fixture.registries.newGame][0]!;
  const models = Object.fromEntries(Object.entries(FRAMES).map(([k, frames]) => [k, { frames } as ShipScene]));
  const newGame = new Map([[id, { ...game, legendScenes: { models, backgrounds: {} } }]]);
  for (const n of SEQUENCES) sequences.set(`fixture:SE_${n}` as Id, { id: `fixture:SE_${n}` as Id, sourceIndex: n } as never);
  species.set('fixture:SPECIES_BIRD' as Id, { ...species.get('fixture:SPECIES_MOSSLET' as Id)!, id: 'fixture:SPECIES_BIRD' as Id, sourceIndex: 250 });
  const registries: Registries = { ...fixture.registries, newGame, sequences, species };
  const scripts = { 'fixture:M_000': body, ...more };
  const labels = new Map(fixture.labels);
  for (const [label, lines] of Object.entries(scripts))
    for (const [l, commands] of Object.entries(parseIR([`${label}::`, ...lines.map((c) => `  ${c}`), '  end', ''].join('\n')).labels)) labels.set(l as Id, { pack: 'test', commands });
  const d = new Driver(registries, labels, newState());
  const views: (StorySceneView | null)[] = [];
  d.field.setStoryScene = (v: unknown) => (views.push(v as StorySceneView | null), undefined);
  d.vm.start({ label: 'fixture:M_000' as Id, zone: 'fixture:TOWN' as Id, source: 'test' });
  return { d, views };
}

describe("the legends' scenes", () => {
  it("the feather's light begins, turns while the map's own script runs, and goes out", () => {
    const { d, views } = run(['show_legendary_wing 0', 'set_flag flag(fixture:FLAG_TALKED_TO_HELPER)'], { 'fixture:M_002': ['wait_time 40, var(fixture:VAR_SCENE)'] });
    d.until(() => !d.vm.running(), 300);
    const assets = views.map((v) => v?.actors[0]?.asset);
    expect([...new Set(assets)].filter(Boolean)).toEqual(['rainbow-begin', 'rainbow-loop', 'rainbow-end']);
    // The loop is played to its end: twice for a script of 40 ticks.
    expect(assets.filter((a) => a === 'rainbow-loop').length).toBe(58);
    expect(views.at(-1)).toBeNull();
  });

  it('the bell rises, then rings alone or with the corners, one at a time; leaves and camera go along', () => {
    const { d, views } = run([
      'legend_cutscene_clear_bell_anim_begin',
      'legend_cutscene_clear_bell_rise_from_bag',
      'legend_cutscene_clear_bell_shimmer 1',
      'legend_cutscene_waves_or_leaves_effect_begin',
      'legend_cutscene_clear_bell_shimmer 0',
      'legend_cutscene_waves_or_leaves_effect_end',
      'legend_cutscene_pan_camera_to 1',
      'legend_cutscene_wait_camera_pan',
      'legend_cutscene_move_camera_to 1',
      'legend_cutscene_clear_bell_anim_end',
      'wait_time 2, var(fixture:VAR_SCENE)',
    ]);
    d.until(() => !d.vm.running(), 400);
    const live = views as StorySceneView[];
    const phases = live.map((v) => v.phase).filter((p, i, a) => p !== a[i - 1]);
    expect(phases).toEqual(['rise', 'idle', 'shimmer', 'idle', 'shimmer', 'none']);
    const rings = live.filter((v) => v.phase === 'shimmer').map((v) => v.actors.length);
    expect(rings.slice(0, 30)).toEqual(Array(30).fill(1));
    expect(rings.at(-1)).toBe(5);
    expect(live.find((v) => v.overlays)!.overlays!.map((o) => o.image)).toEqual(['leaves-near-0', 'leaves-far-0']);
    expect(live.at(-1)!.overlays).toBeUndefined();
    // Twenty ticks up to the sky, then the jump; the camera stays when the bell is put away.
    const targets = live.filter((v) => v.fieldCamera).map((v) => v.fieldCamera!.target.map(Math.round));
    expect(targets[19]).toEqual([0, 496, 29]);
    expect(targets.at(-1)).toEqual([198, -149, -45]);
  });

  it("Ho-Oh's flight: the sky from white to black, then the tower from black to white, and the field comes back", () => {
    const { d, views } = run(['cinematic 0']);
    d.until(() => !d.vm.running(), 400);
    const shown = views.filter((v): v is StorySceneView => !!v);
    const sky = shown.filter((v) => v.phase === 'sky');
    const tower = shown.filter((v) => v.phase === 'tower');
    expect([sky.length, tower.length]).toEqual([0x81 + 6, 0xbe + 10]);
    expect([sky[5]!.brightness, sky.at(-1)!.brightness, tower[5]!.brightness, tower.at(-1)!.brightness]).toEqual([0, -16, -0, 16]);
    expect(sky[0]!.actors[0]!.asset).toBe('sky-day');
    expect(d.field.calls).toContain('fieldReturned');
    expect(views.at(-1)).toBeNull();
  });

  it('the bird comes down 120 units, spreads its wings, cries and stands', () => {
    const { d, views } = run(['legend_cutscene_bird_final_approach']);
    d.until(() => !d.vm.running(), 400);
    expect(d.field.calls).toContain('setObjectVisible 5 true');
    const poses = d.field.calls.filter((c) => c.startsWith('poseObject'));
    expect([poses[0], poses[119], ...poses.slice(120)]).toEqual([
      'poseObject 5 hg-seq-27-0 120', 'poseObject 5 hg-seq-27-0 1', 'poseObject 5 hg-seq-27-0 0', 'poseObject 5 hg-seq-27-1 0', 'poseObject 5  0',
    ]);
    expect(views.filter((v) => v?.actors[0]?.asset === 'cry').length).toBe(65);
    expect(views.at(-1)).toBeNull();
  });
});
