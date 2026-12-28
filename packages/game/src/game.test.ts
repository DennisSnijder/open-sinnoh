import { describe, expect, it } from 'vitest';
import { setupPokemon, type CreateApp, type CreateScriptRunner, type CreateWorld, type InputFrame, type ScriptView } from '@opensinnoh/contracts';
import type { Id, PackData } from '@opensinnoh/core';
import { applyButtonMode, BUTTON_MODE, computePressed, InputState } from './input.ts';
import { createGame, reloadGame, type GameOptions } from './game.ts';
import { CountingStubLog } from './stub-log.ts';
import { canonicalSave } from './save.ts';
import { PackMismatchError } from './save-errors.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const fixture = () => [readPack('fixture')];
const options = (extra: Partial<GameOptions> = {}): GameOptions => ({
  packs: fixture(),
  createWorld: createFakeWorld,
  createScriptRunner: createFakeScriptRunner,
  seed: 7,
  log: new CountingStubLog(() => {}),
  now: () => '2026-10-14T00:00:00.000Z',
  ...extra,
});

describe('input', () => {
  it('computes pressed from held', () => {
    expect(computePressed(new Set(['a', 'up']), new Set(['up']))).toEqual(['a']);
    expect(computePressed(new Set(['b', 'a']), new Set())).toEqual(['a', 'b']);
    const input = new InputState();
    input.press('a');
    expect(input.sample()).toEqual({ held: ['a'], pressed: ['a'], touch: null });
    expect(input.sample()).toEqual({ held: ['a'], pressed: [], touch: null });
    input.release('a');
    input.press('right');
    input.touch(10, 20);
    expect(input.sample()).toEqual({ held: ['right'], pressed: ['right'], touch: { x: 10, y: 20 } });
  });

  it('remaps keys by the BUTTON MODE option (decomp ApplyButtonModeToInput)', () => {
    const frame: InputFrame = { held: ['l', 'r', 'start'], pressed: ['l', 'start'], touch: null };
    expect(applyButtonMode(frame, BUTTON_MODE.normal)).toBe(frame);
    expect(applyButtonMode(frame, BUTTON_MODE.startIsX)).toEqual({ held: ['x', 'l', 'r', 'start'], pressed: ['x', 'l', 'start'], touch: null });
    expect(applyButtonMode(frame, BUTTON_MODE.lIsA)).toEqual({ held: ['a', 'start'], pressed: ['a', 'start'], touch: null });
  });
});

describe('createGame', () => {
  it('leaves the field view to the renderer: ticks, resets and loads build none', () => {
    let views = 0;
    const createWorld: CreateWorld = (deps) => {
      const world = createFakeWorld(deps);
      return { ...world, view: () => { views++; return world.view(); } };
    };
    const createScriptRunner: CreateScriptRunner = (deps) => ({ ...createFakeScriptRunner(deps), start() {}, runImmediate() {} });
    const game = createGame(options({ createWorld, createScriptRunner }));
    game.advance(30);
    const save = game.save();
    game.reset();
    game.load(save);
    expect(views).toBe(0);
  });

  it('builds new game state from the newGame record and runs its label before the first map load', () => {
    const calls: string[] = [];
    const runner: CreateScriptRunner = (deps) => {
      const vm = createFakeScriptRunner(deps);
      return { ...vm, runImmediate: (s) => (calls.push(`runImmediate ${s.label} ${s.source}`), vm.runImmediate(s)) };
    };
    const world: CreateWorld = (deps) => {
      const w = createFakeWorld(deps);
      return { ...w, enter: (entry) => (calls.push('enter'), w.enter(entry)) };
    };
    const game = createGame(options({ createWorld: world, createScriptRunner: runner, newGame: { names: { player: 'Kai', rival: 'Mo' }, gender: 'female' } }));
    expect(calls).toEqual(['runImmediate fixture:NewGame_Init new-game', 'enter']);
    expect(game.state).toMatchObject({
      packs: [{ id: 'fixture', version: '0.1.0' }],
      names: { player: 'Kai', rival: 'Mo' },
      gender: 'female',
      money: 3000,
      player: { zone: 'fixture:ROOM', x: 14, z: 16, y: 0, facing: 'up' },
      flags: { 'fixture:FLAG_NEW_GAME_DONE': true },
      tick: 0,
    });
    expect(game.state.objects.map((o) => o.localId)).toEqual([0]);
  });

  it('runs the tick order input → triggers → vm.step → world.step, and skips triggers while busy', () => {
    const order: string[] = [];
    let running = false;
    const view: ScriptView = { message: null, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null };
    const runner: CreateScriptRunner = () => ({
      start: () => {},
      runImmediate: () => {},
      running: () => running,
      step: (f: InputFrame) => order.push(`vm ${f.pressed.join()}`),
      view: () => view,
      takeStartMenuRequest: () => false,
      fieldReturn: () => {},
      appDone: () => {},
      notice: () => {},
      clearMessage: () => {},
      ask: () => {},
    });
    const world: CreateWorld = (deps) => ({
      ...createFakeWorld(deps),
      enter: () => {},
      checkStep: () => (order.push('step'), false),
      checkInput: (f) => (order.push(`input ${f.pressed.join()}`), false),
      eventDue: () => false,
      step: (f) => order.push(`world ${f.held.join()}`),
      idle: () => true,
    });
    const game = createGame(options({ createWorld: world, createScriptRunner: runner }));
    game.press('a');
    game.tick();
    running = true;
    game.tick();
    expect(order).toEqual(['step', 'input a', 'vm a', 'world a', 'vm ', 'world a']);
    expect(game.state.tick).toBe(2);
  });

  it('a moment is a plain copy: written in order (`canonicalSave`) it is the save, byte for byte', () => {
    const game = createGame(options({ createScriptRunner: (deps) => ({ ...createFakeScriptRunner(deps), start() {}, runImmediate() {} }) }));
    game.advance(30);
    for (const id of ['fixture:FLAG_Z', 'fixture:FLAG_A'] as Id[]) game.state.flags[id] = true;
    const moment = game.moment()!;
    expect(JSON.stringify(canonicalSave(moment))).toBe(JSON.stringify(game.save()));
    game.state.flags['fixture:FLAG_Z' as Id] = false;
    expect(moment.state.flags['fixture:FLAG_Z' as Id]).toBe(true);
  });

  it('what the last step set off takes the tick: A, Y and X do nothing beside it, and nothing is saved before it', () => {
    let took = true;
    let unchecked = true;
    const inputs: string[] = [];
    let stopped = 0;
    const world: CreateWorld = (deps) => ({
      ...createFakeWorld(deps),
      enter: () => {},
      stopMoving: () => void stopped++,
      idle: () => true,
      eventDue: () => unchecked,
      checkStep: () => ((unchecked = false), took),
      checkInput: (f) => (inputs.push(f.pressed.join()), false),
      step: () => {},
    });
    const createApp: CreateApp = () => ({ view: () => ({ app: 'start-menu' }) as never, step: () => null });
    const game = createGame(options({ createWorld: world, createApp }));
    expect([game.canSave(), game.moment()]).toEqual([false, null]);
    for (const b of ['a', 'y', 'x'] as const) game.press(b);
    game.tick();
    expect([game.app(), inputs]).toEqual([null, []]);
    took = false;
    game.press('start');
    game.tick();
    expect([game.app()?.app, inputs]).toEqual(['start-menu', ['start']]);
    // The menu ends the player's walk or ride.
    expect(stopped).toBe(1);
  });

  it("hands over the start menu's EXIT once", () => {
    let close = false;
    const createApp: CreateApp = () => ({
      view: () => ({ app: 'start-menu' }) as never,
      step: () => (close ? { app: 'start-menu', quit: true } : null),
    });
    const game = createGame(options({ createApp }));
    // The room intro message first.
    game.advance(2);
    game.press('a');
    game.advance(2);
    game.release('a');
    game.advance(2);
    expect(game.canSave()).toBe(true);
    game.press('x');
    game.tick();
    game.release('x');
    expect(game.app()).not.toBeNull();
    expect(game.takeQuitRequest()).toBe(false);
    close = true;
    game.tick();
    expect(game.app()).toBeNull();
    // EXIT's quit is taken once by the app.
    expect(game.takeQuitRequest()).toBe(true);
    expect(game.takeQuitRequest()).toBe(false);
  });

  it('owns the PRNG in state', () => {
    let rng: () => number = () => 0;
    const runner: CreateScriptRunner = (deps) => ((rng = deps.rng), createFakeScriptRunner(deps));
    const a = createGame(options({ createScriptRunner: runner }));
    const before = a.state.rng.seed;
    const first = rng();
    expect(a.state.rng.seed).not.toBe(before);
    a.reset(7);
    expect(rng()).toBe(first);
  });

  it('saves only when idle, and loads strictly', () => {
    const game = createGame(options());
    game.advance(2); // the room intro message is open
    expect(game.snapshot().view.message).not.toBeNull();
    expect(() => game.save()).toThrow('cannot save while a script is running');
    game.press('a');
    game.advance(2);
    game.release('a');
    game.advance(2);
    const save = game.save();
    expect(save).toMatchObject({ format: 'lantern-nds-save', version: 1, savedAt: '2026-10-14T00:00:00.000Z' });
    expect(save.state.vars).toEqual({ 'fixture:VAR_ROOM_INTRO': 1 });

    game.reset();
    expect(game.state.vars).toEqual({});
    game.reset(undefined, { names: { player: 'Kai', rival: 'Mo' }, gender: 'female' });
    expect([game.state.names, game.state.gender]).toEqual([{ player: 'Kai', rival: 'Mo' }, 'female']);
    game.reset(); // the new names are kept
    expect(game.state.names.player).toBe('Kai');
    game.load(JSON.parse(JSON.stringify(save)));
    expect(game.state).toEqual(save.state);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- edits raw save JSON
    type Raw = Record<string, any>;
    const bad = (edit: (s: Raw) => void) => {
      const copy = structuredClone(save) as unknown as Raw;
      edit(copy);
      return () => game.load(copy);
    };
    expect(bad((s) => (s.format = 'other'))).toThrow('This file is not an OpenSinnoh save');
    expect(bad((s) => (s.state.flags['fixture:FLAG_NOPE'] = true))).toThrow('invalid save: state.flags.fixture:FLAG_NOPE (key): unknown flags fixture:FLAG_NOPE');
    const mon = setupPokemon(game.state, game.registries, 0, 'fixture:SPECIES_MOSSLET' as Id, 5);
    expect(bad((s) => (s.state.party = [{ ...mon, species: 'fixture:SPECIES_X' }]))).toThrow('state.party[0].species: unknown species fixture:SPECIES_X');
    expect(bad((s) => (s.state.party = [{ ...mon, pp: [] }]))).toThrow('state.party[0]: moves, pp and ppUps must be parallel');
    expect(bad((s) => (s.state.party = Array.from({ length: 7 }, () => mon)))).toThrow('party has 7 members');
    expect(bad((s) => (s.state.player.zone = 'fixture:NOWHERE'))).toThrow('state.player.zone: unknown zones fixture:NOWHERE');
    const follower = { zone: 'fixture:TOWN', localId: 0, x: 1, z: 1, y: 0, facing: 'up', movementType: 0, sprite: 'fixture:SPRITE_HERO' };
    expect(bad((s) => (s.state.follower = { ...follower, label: 'fixture:NO_LABEL' }))).toThrow('state.follower.label: unknown labels fixture:NO_LABEL');
    expect(bad((s) => (s.state.follower = { ...follower, label: 'fixture:Town_Guide' }))).not.toThrow();
    expect(bad((s) => (s.state.extra = 1))).toThrow('invalid save: state.extra: unknown field');
    expect(bad((s) => delete s.state.rng)).toThrow('invalid save: state.rng: missing');
    expect(bad((s) => (s.state.packs = [{ id: 'fixture', version: '0.2.0' }]))).toThrow('save was made with packs [fixture@0.2.0], but [fixture@0.1.0] are loaded');
    expect(bad((s) => (s.state.packs = [{ id: 'fixture', version: '0.2.0' }]))).toThrow(PackMismatchError);
    expect(bad(() => {})).not.toThrow();
  });

  it('keeps progress when a cosmetic (art-only) pack is added or removed', () => {
    const art = (extra: Partial<PackData> = {}): PackData => ({
      manifest: { id: 'art', name: 'Art', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], cosmetic: true },
      registries: { followers: [] },
      scripts: { labels: {} },
      patches: [],
      remove: [],
      provenance: 'original',
      ...extra,
    });
    const plain = createGame(options());
    plain.state.money = 4321;
    const save = JSON.parse(JSON.stringify(plain.save()));
    const withArt = createGame(options({ packs: [...fixture(), art()] }));
    withArt.load(save);
    expect(withArt.state.money).toBe(4321);
    const saveWithArt = JSON.parse(JSON.stringify(withArt.save()));
    saveWithArt.state.packs = [...saveWithArt.state.packs, { id: 'art', version: '1.0.0' }]; // a save from before the flag listed it
    withArt.load(saveWithArt);
    expect(withArt.state.money).toBe(4321);
    expect(() => createGame(options({ packs: [...fixture(), art({ registries: { items: [] } })] }))).toThrow('a cosmetic pack may only touch sprites, followers, followerTalk, not "items"');
  });

  it('a save with a mod and the add-on it needs: the mod comes and goes by the pack-set rule, the add-on is no part of it', () => {
    const blank = { scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' as const };
    const art: PackData = { manifest: { id: 'art', name: 'Art', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], cosmetic: true, addon: true }, registries: { followers: [] }, ...blank };
    const quest: PackData = {
      manifest: { id: 'quest', name: 'Quest', version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '*', art: '^1.0.0' }, loadAfter: [] },
      registries: { flags: [{ id: 'quest:FLAG_STARTED' as Id, initial: false, scope: 'saved' }] },
      ...blank,
    };
    const both = createGame(options({ packs: [...fixture(), art, quest] }));
    both.state.money = 4321;
    both.state.flags['quest:FLAG_STARTED' as Id] = true;
    const save = JSON.parse(JSON.stringify(both.save()));
    expect(save.state.packs.map((p: { id: string }) => p.id)).toEqual(['fixture', 'quest']);
    // With both again: nothing changes. The mod off (the add-on still there, or gone too): its flag is put away, the rest stays.
    expect(createGame(options({ packs: [...fixture(), art, quest] })).load(save)).toEqual({ added: [], restored: [], removed: [], updated: [], dropped: 0, losing: [] });
    for (const packs of [[...fixture(), art], fixture()]) {
      const g = createGame(options({ packs }));
      expect(g.load(save)).toEqual({ added: [], restored: [], removed: ['quest@1.0.0'], updated: [], dropped: 0, losing: [] });
      expect([g.state.money, g.state.flags['quest:FLAG_STARTED' as Id]]).toEqual([4321, undefined]);
    }
    // The mod cannot load without its add-on.
    expect(() => createGame(options({ packs: [...fixture(), quest] }))).toThrow('quest requires missing pack art');
    // A save that listed the HGSS asset pack under its old id (`hgss-followers`, before cosmetic packs were left out) loads.
    const old = JSON.parse(JSON.stringify(createGame(options()).save()));
    old.state.packs = [...old.state.packs, { id: 'hgss-followers', version: '1.0.0' }];
    const g = createGame(options({ packs: [...fixture(), { ...art, manifest: { ...art.manifest, id: 'hgss' } }] }));
    expect(g.load(old).removed).toEqual(['hgss-followers@1.0.0']);
    expect(g.state.packs).toEqual([{ id: 'fixture', version: '0.1.0' }]);
  });

  it('a content add-on comes and goes as a mod does: added to any save, removed while nothing refers to it, updated within its major', () => {
    const blank = { scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' as const };
    const ball = readPack('fixture').registries.items!.find((i) => i.id === 'fixture:ITEM_CAPTURE_ORB')!;
    const content = (version = '1.0.0'): PackData => ({
      manifest: { id: 'content', name: 'Content', version, engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [], addon: true },
      registries: { flags: [{ id: 'content:FLAG_MET' as Id, initial: false, scope: 'saved' }], items: [{ ...ball, id: 'content:ITEM_APRICORN' as Id, sourceIndex: 900 }] },
      ...blank,
    });
    // A save made without it loads with it; one made with it lists it.
    const plain = JSON.parse(JSON.stringify(createGame(options()).save()));
    const g = createGame(options({ packs: [...fixture(), content()] }));
    expect(g.load(plain)).toEqual({ added: ['content@1.0.0'], restored: [], removed: [], updated: [], dropped: 0, losing: [] });
    g.state.flags['content:FLAG_MET' as Id] = true;
    g.state.names.extra = { 'content:rival': 'SOREN' };
    const save = JSON.parse(JSON.stringify(g.save()));
    expect(save.state.packs.map((p: { id: string }) => p.id)).toEqual(['fixture', 'content']);
    // Without it: its flag and the name its game gave are put away, the save loads. Within its major: updated. Another major: refused.
    const without = createGame(options());
    expect(without.load(save)).toEqual({ added: [], restored: [], removed: ['content@1.0.0'], updated: [], dropped: 0, losing: [] });
    expect(without.state.names).toEqual({ player: save.state.names.player, rival: save.state.names.rival });
    const newer = createGame(options({ packs: [...fixture(), content('1.1.0')] }));
    expect(newer.load(save)).toEqual({ added: [], restored: [], removed: [], updated: ['content@1.0.0→1.1.0'], dropped: 0, losing: [] });
    expect(newer.state.names.extra).toEqual({ 'content:rival': 'SOREN' });
    expect(() => createGame(options({ packs: [...fixture(), content('2.0.0')] })).load(save)).toThrow(PackMismatchError);
    // A save that holds one of its items keeps it: removing it is refused, and the refusal says where.
    g.state.bag.items = [{ item: 'content:ITEM_APRICORN' as Id, count: 1 }];
    const holding = JSON.parse(JSON.stringify(g.save()));
    let refusal: unknown = null;
    try {
      createGame(options()).load(holding);
    } catch (e) {
      refusal = e;
    }
    expect(refusal).toBeInstanceOf(PackMismatchError);
    expect((refusal as PackMismatchError).message).toContain('the save still uses content');
    expect((refusal as PackMismatchError).uses?.join(' ')).toContain('content:ITEM_APRICORN');
  });

  it('wild flee: a roamer goes back to the field with the HP and status it came with', () => {
    let battles!: Parameters<CreateWorld>[0]['battles'];
    const game = createGame(options({ createWorld: (deps) => ((battles = deps.battles), createFakeWorld(deps)) }));
    game.wildBattles = 'flee';
    const roamer = { pid: 1, ivs: { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }, hp: 33, status: 'paralysis' as const };
    battles.start({ kind: 'wild', trainers: [], wild: [{ species: 'fixture:SPECIES_SKYLET' as Id, level: 3, roamer }], background: null, terrain: null, time: 'day' });
    expect(battles.done()).toMatchObject({ outcome: 'fled', roamer: { hp: 33, status: 'paralysis' } });
  });

  it('hot-reloads edited packs between scripts, keeping the state', () => {
    const game = createGame(options());
    game.state.money = 1234;
    const edited = fixture();
    edited[0]!.registries.texts!.find((t) => t.id === 'fixture:Text_TvShow')!.text = 'Edited.';
    const next = reloadGame(game, options({ packs: edited }));
    expect(next.state.money).toBe(1234);
    expect(next.registries.texts.get('fixture:Text_TvShow')!.text).toBe('Edited.');
    next.advance(2); // the room intro opens
    expect(() => reloadGame(next, options())).toThrow('cannot save while a script is running');
  });
});
