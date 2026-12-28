import { describe, expect, it } from 'vitest';
import type { PackData, RegistryRecord } from '@opensinnoh/core';
import { checkReferences, loadGamePacks, recordsPassed, trustPack } from './packs.ts';
import { readPack } from '../test/packs.ts';

/** Fixture pack with one record replaced by `edit(record)`. */
function withRecord(registry: string, id: string, edit: (r: Record<string, unknown>) => void): PackData {
  const pack = structuredClone(readPack('fixture'));
  const r = pack.registries[registry]!.find((x) => x.id === id)! as unknown as Record<string, unknown>;
  edit(r);
  return pack;
}

const load = (pack: PackData) => () => loadGamePacks([pack]);

describe('record validators', () => {
  it('accept the fixture and demo-mod packs', () => {
    expect(() => loadGamePacks([readPack('fixture')])).not.toThrow();
    const game = loadGamePacks([readPack('fixture'), readPack('demo-mod')]);
    expect(game.registries.species.get('fixture:SPECIES_DRIPLING')).toMatchObject({ name: 'Rainlet', starterSlot: 0 });
    expect(game.labels.get('fixture:Town_Guide')!.pack).toBe('demo-mod');
    expect(game.loaded.overrides).toEqual([{ label: 'fixture:Town_Guide', previousPack: 'fixture', pack: 'demo-mod' }]);
  });

  it('of a trusted pack are not looked at again, but what a mod or an add-on adds or changes is', () => {
    const mod = readPack('demo-mod');
    const bad = () => withRecord('zones', 'fixture:ROOM', (r) => delete r.camera);
    const damaged = bad();
    trustPack(damaged);
    expect(() => loadGamePacks([damaged])).not.toThrow();
    expect(() => loadGamePacks([damaged, mod])).not.toThrow();
    // Another copy of the same pack is not that pack.
    expect(() => loadGamePacks([bad()])).toThrow('zones fixture:ROOM: camera: missing');
    const good = structuredClone(readPack('fixture'));
    trustPack(good);
    const patched = { ...mod, patches: [...mod.patches, { registry: 'zones', id: 'fixture:ROOM', operations: [{ op: 'remove', path: '/camera' }] }] } as PackData;
    expect(() => loadGamePacks([good, patched])).toThrow('zones fixture:ROOM: camera: missing');
    const own = structuredClone(mod);
    const [name, records] = Object.entries(own.registries).find(([, rs]) => rs.length)!;
    (records[0] as unknown as Record<string, unknown>).colour = 'red';
    expect(() => loadGamePacks([good, own])).toThrow(`${name} ${records[0]!.id}: colour: unknown field`);
  });

  it('of a pack have passed once it loaded alone; the ones a mod covered are looked at then', () => {
    const good = readPack('fixture');
    expect(recordsPassed(good, loadGamePacks([good]).registries)).toBe(true);
    const mod = readPack('demo-mod');
    expect(recordsPassed(good, loadGamePacks([good, mod]).registries)).toBe(true);
    // A damaged record the mod puts right: the game loads with the mod, and must not be trusted without it.
    const damaged = withRecord('zones', 'fixture:ROOM', (r) => (r.colour = 'red'));
    const heals = { ...mod, patches: [...mod.patches, { registry: 'zones', id: 'fixture:ROOM', operations: [{ op: 'remove', path: '/colour' }] }] } as PackData;
    expect(recordsPassed(damaged, loadGamePacks([damaged, heals]).registries)).toBe(false);
  });

  it('a number is unique within a namespace (and in the shared numberings): a duplicate fails at load, naming both', () => {
    const blank = { scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' as const };
    const guide = readPack('fixture').registries.sprites!.find((s) => s.id === 'fixture:SPRITE_GUIDE')!;
    const addon = (sprites: RegistryRecord[]): PackData => ({ manifest: { id: 'addon', name: 'Add-on', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], addon: true }, registries: { sprites }, ...blank });
    // Another namespace may use the base's numbers (the HGSS add-on's sprites 297–862 beside Platinum's).
    expect(() => loadGamePacks([readPack('fixture'), addon([{ ...guide, id: 'addon:SPRITE_A' }])])).not.toThrow();
    expect(() => loadGamePacks([readPack('fixture'), addon([{ ...guide, id: 'addon:SPRITE_A' }, { ...guide, id: 'addon:SPRITE_B' }])])).toThrow('sprites: addon:SPRITE_A and addon:SPRITE_B both have number 3 in namespace addon');
    expect(load(withRecord('flags', 'fixture:FLAG_TRAINER_TWINS', (r) => (r.sourceIndex = 1362)))).toThrow('flags: fixture:FLAG_TRAINER_HIKER and fixture:FLAG_TRAINER_TWINS both have number 1362 in namespace fixture');
    const items = readPack('fixture').registries.items!;
    expect(load(withRecord('items', items[1]!.id, (r) => (r.sourceIndex = items[0]!.sourceIndex!)))).toThrow(`items: ${items[0]!.id} and ${items[1]!.id} both have number ${items[0]!.sourceIndex} (one numbering all games share)`);
  });

  it('name the registry, record id and field', () => {
    expect(load(withRecord('zones', 'fixture:ROOM', (r) => delete r.camera))).toThrow('zones fixture:ROOM: camera: missing (expected an id (cameras))');
    expect(load(withRecord('zones', 'fixture:ROOM', (r) => (r.colour = 'red')))).toThrow('zones fixture:ROOM: colour: unknown field');
    expect(load(withRecord('zones', 'fixture:ROOM', (r) => ((r.events as { objects: { sprite: unknown }[] }).objects[0]!.sprite = 'helper')))).toThrow(
      /zones fixture:ROOM: events\.objects\[0\]\.sprite: expected an id \(sprites\) or an object/,
    );
    expect(load(withRecord('zones', 'fixture:TOWN', (r) => (r.mapType = 'village')))).toThrow(/zones fixture:TOWN: mapType: expected one of "town"/);
    expect(load(withRecord('flags', 'fixture:FLAG_HIDE_GUIDE', (r) => (r.initial = 0)))).toThrow('flags fixture:FLAG_HIDE_GUIDE: initial: expected a boolean, got 0');
    expect(load(withRecord('vars', 'fixture:VAR_SCENE', (r) => (r.initial = 1.5)))).toThrow(/vars fixture:VAR_SCENE: initial: expected an integer >= 0 <= 65535/);
    expect(load(withRecord('species', 'fixture:SPECIES_MOSSLET', (r) => (r.starterSlot = 3)))).toThrow(/species fixture:SPECIES_MOSSLET: starterSlot/);
    expect(load(withRecord('texts', 'fixture:Text_TvShow', (r) => (r.text = 'bad {tag}')))).toThrow(/texts fixture:Text_TvShow: \(root\): text markup: unknown tag \{tag\}/);
    expect(load(withRecord('texts', 'fixture:Text_TvShow', (r) => (r.text = '{color 7}Red')))).toThrow(/texts fixture:Text_TvShow: \(root\): text markup: \{color 7\} is not a colour of a window \(0 to 6\)/);
  });

  it('run cross-field checks', () => {
    expect(load(withRecord('matrices', 'fixture:MATRIX_TOWN', (r) => (r.width = 3)))).toThrow(/matrices fixture:MATRIX_TOWN: .*chunks has 2 cells, expected width\*height = 3/);
    expect(load(withRecord('chunks', 'fixture:CHUNK_ROOM', (r) => (r.tiles as number[]).pop()))).toThrow(/tiles has 1023 entries, expected 1024/);
    expect(load(withRecord('sprites', 'fixture:SPRITE_HERO', (r) => delete (r.animations as Record<string, unknown>)['walk-up']))).toThrow(/animations\.walk-up is required/);
    expect(load(withRecord('sprites', 'fixture:SPRITE_HERO', (r) => (r.frameCount = 4)))).toThrow(/uses frame 4, but frameCount is 4/);
    expect(load(withRecord('lights', 'fixture:LIGHT_LAMP', (r) => (r.lights as unknown[]).pop()))).toThrow(/lights fixture:LIGHT_LAMP: .*lights has 3 entries, expected 4/);
    expect(load(withRecord('lights', 'fixture:LIGHT_LAMP', (r) => (r.ambient = [0, 2, 0])))).toThrow(/ambient has a component outside 0\.\.1/);
    const refs = checkReferences(loadGamePacks([withRecord('areas', 'fixture:AREA_INDOOR', (r) => (r.light = 'fixture:NO_LIGHT'))]));
    expect(refs).toContainEqual({ severity: 'error', location: 'areas fixture:AREA_INDOOR light', message: 'unknown lights fixture:NO_LIGHT' });
  });

  it('check static encounters (0.51.0): refs, 1–4 distinct set moves, IVs 0–31, true-only flags', () => {
    const mod = (edit: (r: Record<string, unknown>) => void) => {
      const pack = structuredClone(readPack('demo-mod'));
      edit(pack.registries.staticEncounters![0] as unknown as Record<string, unknown>);
      return () => loadGamePacks([readPack('fixture'), pack]);
    };
    expect(loadGamePacks([readPack('fixture'), readPack('demo-mod')]).registries.staticEncounters.get('demo-mod:STATIC_BURROWBIT')).toMatchObject({ level: 6, legendary: true });
    expect(mod((r) => (r.moves = []))).toThrow(/staticEncounters demo-mod:STATIC_BURROWBIT: .*moves has 0 entries \(1–4\)/);
    expect(mod((r) => (r.moves = Array(5).fill('fixture:MOVE_BOP')))).toThrow(/moves has 5 entries/);
    expect(mod((r) => (r.moves = ['fixture:MOVE_BOP', 'fixture:MOVE_BOP']))).toThrow(/moves has duplicates/);
    expect(mod((r) => (r.level = 101))).toThrow(/staticEncounters demo-mod:STATIC_BURROWBIT: level/);
    expect(mod((r) => (r.legendary = false))).toThrow(/legendary: expected one of true/);
    expect(mod((r) => (r.ivs = { hp: 32, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }))).toThrow(/ivs\.hp/);
    const refs = checkReferences(loadGamePacks([readPack('fixture'), (() => {
      const pack = structuredClone(readPack('demo-mod'));
      (pack.registries.staticEncounters![0] as unknown as Record<string, unknown>).heldItem = 'fixture:ITEM_NONE';
      return pack;
    })()]));
    expect(refs).toContainEqual({ severity: 'error', location: 'staticEncounters demo-mod:STATIC_BURROWBIT heldItem', message: 'unknown items fixture:ITEM_NONE' });
  });

  it('check camera regions (0.54.0): a tile rectangle of at least one tile, a camera ref, 1–120 blend ticks', () => {
    const region = { x: 2, z: 3, width: 4, height: 2, camera: 'fixture:CAM_INTERIOR', blend: 20 };
    const regions = (edit: (r: Record<string, unknown>) => void) => withRecord('zones', 'fixture:TOWN', (z) => {
      const r: Record<string, unknown> = { ...region };
      edit(r);
      z.cameraRegions = [r];
    });
    expect(loadGamePacks([regions(() => {})]).registries.zones.get('fixture:TOWN')!.cameraRegions).toEqual([region]);
    expect(load(regions((r) => (r.width = 0)))).toThrow(/zones fixture:TOWN: cameraRegions\[0\]\.width: expected an integer >= 1/);
    expect(load(regions((r) => (r.x = 1.5)))).toThrow(/cameraRegions\[0\]\.x: expected an integer/);
    expect(load(regions((r) => (r.blend = 0)))).toThrow(/cameraRegions\[0\]\.blend: expected an integer >= 1 <= 120/);
    expect(load(regions((r) => (r.blend = 121)))).toThrow(/cameraRegions\[0\]\.blend/);
    expect(load(regions((r) => delete r.camera))).toThrow(/cameraRegions\[0\]\.camera: missing \(expected an id \(cameras\)\)/);
    const refs = checkReferences(loadGamePacks([regions((r) => (r.camera = 'fixture:CAM_NONE'))]));
    expect(refs).toContainEqual({ severity: 'error', location: 'zones fixture:TOWN cameraRegions[0].camera', message: 'unknown cameras fixture:CAM_NONE' });
    // The view cannot blend between two projections.
    const flat = regions(() => {});
    flat.registries.cameras = flat.registries.cameras!.map((c) => (c.id === 'fixture:CAM_INTERIOR' ? { ...c, projection: 'orthographic' } : c));
    const own = flat.registries.zones!.find((z) => z.id === 'fixture:TOWN')!.camera as string;
    expect(checkReferences(loadGamePacks([flat]))).toContainEqual({ severity: 'error', location: 'zones fixture:TOWN cameraRegions[0]', message: `fixture:CAM_INTERIOR is orthographic, the zone's own camera ${own} perspective: give both the same projection` });
  });

  it('check camera bounds, the fog camera and flights (0.57.0)', () => {
    const town = (edit: (z: Record<string, unknown>) => void) => withRecord('zones', 'fixture:TOWN', edit);
    expect(loadGamePacks([town((z) => Object.assign(z, { cameraBounds: { x: 0, z: 0, width: 20, height: 12 }, fogCamera: 'fixture:CAM_INTERIOR' }))]).registries.zones.get('fixture:TOWN')).toMatchObject({ cameraBounds: { width: 20 }, fogCamera: 'fixture:CAM_INTERIOR' });
    expect(load(town((z) => (z.cameraBounds = { x: 0, z: 0, width: 0, height: 12 })))).toThrow(/zones fixture:TOWN: cameraBounds\.width: expected an integer >= 1/);
    const refs = checkReferences(loadGamePacks([town((z) => (z.fogCamera = 'fixture:CAM_NONE'))]));
    expect(refs).toContainEqual({ severity: 'error', location: 'zones fixture:TOWN fogCamera', message: 'unknown cameras fixture:CAM_NONE' });
    const flight = (altitude: unknown) => withRecord('movements', 'fixture:MV_GUIDE_APPROACH', (m) => ((m.steps as Record<string, unknown>[])[0]!.altitude = altitude));
    expect(loadGamePacks([flight(64)]).registries.movements.get('fixture:MV_GUIDE_APPROACH')!.steps[0]).toMatchObject({ altitude: 64 });
    expect(load(flight(-8))).toThrow(/movements fixture:MV_GUIDE_APPROACH: steps\[0\]\.altitude: expected an integer >= 0/);
  });

  it("check a mod's trainer (0.57.0): its own approach needs its defeated flag; one that spots the player needs its approach", () => {
    const own = (edit: (t: Record<string, unknown>) => void) => withRecord('trainers', 'fixture:TRAINER_HIKER', (t) => {
      delete t.sourceIndex;
      edit(t);
    });
    expect(load(own((t) => (t.approach = 'fixture:Trainer_Hiker')))).toThrow(/trainers fixture:TRAINER_HIKER: .*approach needs defeatedFlag/);
    const hiker = (edit: (t: Record<string, unknown>) => void) => checkReferences(loadGamePacks([own(edit)])).filter((d) => d.location.startsWith('zones fixture:ROUTE_E object'));
    expect(hiker(() => {})).toEqual([{ severity: 'error', location: 'zones fixture:ROUTE_E object 0', message: 'fixture:TRAINER_HIKER spots the player (trainerType 1) but has no approach script' }]);
    expect(hiker((t) => Object.assign(t, { approach: 'fixture:Trainer_Hiker', defeatedFlag: 'fixture:FLAG_TRAINER_HIKER' }))).toEqual([]);
  });

  it('check mod Pokétch apps (0.54.0): a short name, a .js code file, ui2d sheets, a flag and zones by ref', () => {
    const mod = (edit: (r: Record<string, unknown>) => void) => {
      const pack = structuredClone(readPack('demo-mod'));
      edit(pack.registries.poketchApps![0] as unknown as Record<string, unknown>);
      return pack;
    };
    const ok = loadGamePacks([readPack('fixture'), mod((r) => Object.assign(r, { unlockFlag: 'demo-mod:FLAG_HIDE_HOLLOW_BURROWBIT', zones: ['demo-mod:HOLLOW'] }))]);
    expect(ok.registries.poketchApps.get('demo-mod:APP_TALLY')).toMatchObject({ name: 'Tally', code: 'demo-mod:poketch/tally.js', zones: ['demo-mod:HOLLOW'] });
    const loads = (edit: (r: Record<string, unknown>) => void) => () => loadGamePacks([readPack('fixture'), mod(edit)]);
    expect(loads((r) => (r.code = 'demo-mod:poketch/tally.ts'))).toThrow(/poketchApps demo-mod:APP_TALLY: \(root\): code demo-mod:poketch\/tally\.ts is not a \.js file/);
    expect(loads((r) => (r.name = ''))).toThrow(/poketchApps demo-mod:APP_TALLY: name/);
    const refs = checkReferences(loadGamePacks([readPack('fixture'), mod((r) => Object.assign(r, { zones: ['demo-mod:NOWHERE'], sheets: ['demo-mod:ui2d/none'] }))]));
    expect(refs).toContainEqual({ severity: 'error', location: 'poketchApps demo-mod:APP_TALLY zones[0]', message: 'unknown zones demo-mod:NOWHERE' });
    expect(refs).toContainEqual({ severity: 'error', location: 'poketchApps demo-mod:APP_TALLY sheets[0]', message: 'unknown ui2d demo-mod:ui2d/none' });
  });

  it('accept model-object sprites (model id or null) and check their model ref', () => {
    const asModel = (model: unknown) =>
      withRecord('sprites', 'fixture:SPRITE_HERO', (r) => {
        for (const k of Object.keys(r)) if (k !== 'id' && k !== 'sourceIndex') delete r[k];
        r.model = model;
      });
    expect(load(asModel(null))).not.toThrow();
    expect(load(asModel(7))).toThrow(/sprites fixture:SPRITE_HERO: model: expected an id \(models\), got 7/);
    const refs = checkReferences(loadGamePacks([asModel('fixture:NO_SUCH_MODEL')]));
    expect(refs).toContainEqual({ severity: 'error', location: 'sprites fixture:SPRITE_HERO model', message: 'unknown models fixture:NO_SUCH_MODEL' });
  });

  it('accept a turning 3D character with clips (0.52.0); clips need a model', () => {
    const character = (fields: Record<string, unknown>) =>
      withRecord('sprites', 'fixture:SPRITE_HELPER', (r) => {
        for (const k of Object.keys(r)) if (k !== 'id' && k !== 'sourceIndex') delete r[k];
        Object.assign(r, fields);
      });
    expect(load(character({ model: 'fixture:MODEL_TABLE', turns: true, clips: { stand: 'stand', walk: 'walk' } }))).not.toThrow();
    expect(load(character({ model: 'fixture:MODEL_TABLE', turns: false }))).toThrow(/sprites fixture:SPRITE_HELPER: turns: expected one of true/);
    expect(load(character({ model: null, clips: { walk: 'walk' } }))).toThrow('sprites fixture:SPRITE_HELPER: (root): clips need a model');
    expect(load(character({ model: 'fixture:MODEL_TABLE', clips: { run: 'run' } }))).toThrow(/clips\.run: unknown field/);
  });

  it("resolve a species sprite (0.52.0) to a follower pack's set for the species, else to its fallback", () => {
    const mod: PackData = {
      manifest: { id: 'sprite-mod', name: 'Sprite mod', version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: {}, loadAfter: [] },
      registries: { sprites: [{ id: 'sprite-mod:SPRITE_MOSSLET', sourceIndex: 900, species: 'fixture:SPECIES_MOSSLET', fallback: 'fixture:SPRITE_GUIDE' }] as RegistryRecord[] },
      scripts: { labels: {} },
      patches: [],
      remove: [],
      provenance: 'original',
    };
    const followers: PackData = {
      ...mod,
      manifest: { id: 'art', name: 'Art', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], cosmetic: true },
      registries: { followers: [{ id: 'art:FOLLOWER_MOSSLET', species: 'fixture:SPECIES_MOSSLET', form: 0, sprite: 'fixture:SPRITE_HELPER', size: 'small', animation: 'loop' }] as RegistryRecord[] },
    };
    const fixture = readPack('fixture');
    const helper = fixture.registries.sprites!.find((s) => s.id === 'fixture:SPRITE_HELPER')!;
    const guide = fixture.registries.sprites!.find((s) => s.id === 'fixture:SPRITE_GUIDE')!;
    const sprite = (packs: PackData[]) => loadGamePacks(packs).registries.sprites.get('sprite-mod:SPRITE_MOSSLET' as never);
    expect(sprite([fixture, mod])).toEqual({ ...guide, id: 'sprite-mod:SPRITE_MOSSLET', sourceIndex: 900 });
    expect(sprite([fixture, followers, mod])).toEqual({ ...helper, id: 'sprite-mod:SPRITE_MOSSLET', sourceIndex: 900 });
    const chained = structuredClone(mod);
    chained.registries.sprites!.push({ id: 'sprite-mod:SPRITE_OTHER', species: 'fixture:SPECIES_DRIPLING', fallback: 'sprite-mod:SPRITE_MOSSLET' } as RegistryRecord);
    expect(() => loadGamePacks([fixture, chained])).toThrow('sprites sprite-mod:SPRITE_OTHER: sprite-mod:SPRITE_MOSSLET is a species sprite too');
  });

  it('reject unknown registries and bad patches', () => {
    const pack = structuredClone(readPack('fixture'));
    pack.registries.pokemon = [{ id: 'fixture:X' } as RegistryRecord];
    expect(load(pack)).toThrow('fixture: unknown registry "pokemon"');
    const mod = structuredClone(readPack('demo-mod'));
    mod.patches[0]!.operations.push({ op: 'replace', path: '/starterSlot', value: 'zero' });
    expect(() => loadGamePacks([readPack('fixture'), mod])).toThrow(/species fixture:SPECIES_DRIPLING: starterSlot: expected an integer/);
  });
});

describe('reference check', () => {
  it('reports dangling refs and unreachable labels', () => {
    const diags = checkReferences(loadGamePacks([readPack('fixture')]));
    expect(diags).toEqual([]);

    const pack = structuredClone(readPack('fixture'));
    pack.scripts.labels['fixture:Orphan'] = [{ op: 'message', args: [{ kind: 'text', id: 'fixture:Text_Nope' }] }];
    const more = checkReferences(loadGamePacks([pack]), (ref) => ref !== 'fixture:sprites/guide.png');
    expect(more).toContainEqual({ severity: 'error', location: 'label fixture:Orphan #0 message', message: 'unknown texts fixture:Text_Nope' });
    expect(more).toContainEqual({ severity: 'warning', location: 'label fixture:Orphan', message: 'unreachable: no record or reachable label refers to it' });
    expect(more).toContainEqual({ severity: 'error', location: 'sprites fixture:SPRITE_GUIDE atlas', message: 'missing asset fixture:sprites/guide.png' });
  });
});
