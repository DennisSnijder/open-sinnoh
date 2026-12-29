/**
 * The people a mod puts on the map the player stands on, on the fixture with the real world and script runner: there at
 * once when the mod is turned on over a save, or has a new version, though a loaded map keeps the people it was saved with
 * and does not run its transition script. Everything else of the place stays as saved.
 */
import { describe, expect, it } from 'vitest';
import { parseIR, type Id, type PackData } from '@opensinnoh/core';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { createGame, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { readPack } from '../../packages/game/test/packs.ts';

const f = (n: string) => `fixture:${n}` as Id;
const TOWN = f('TOWN');
const [KEEPER, SAILOR, FRIEND, PORTER, GUARD] = [50, 51, 52, 53, 54];

/** The town, whose transition script counts the arrivals. */
function base(): PackData {
  const pack = structuredClone(readPack('fixture'));
  (pack.registries.vars as unknown[]).push({ id: f('VAR_VISITS'), initial: 0, scope: 'saved' });
  Object.assign(pack.scripts.labels, parseIR(`
fixture:Town_OnTransition::
  set_var_from_value var(fixture:VAR_OBJ_GFX_ID_0), 3
  add_var var(fixture:VAR_VISITS), 1
  end
`, 'base').labels);
  return pack;
}

/**
 * A keeper who is always there (he looks left), a sailor whom the map's transition script shows, a friend it hides, and a
 * guard whom it brings back after `GuardLeaves`. 1.1.0 adds a porter, whom it shows.
 */
function dock(version = '1.0.0'): PackData {
  const person = (localId: number, x: number, hideFlag?: string) => ({
    op: 'add',
    path: '/events/objects/-',
    value: { localId, sprite: f('SPRITE_HELPER'), movementType: 16, trainerType: 0, facing: 'down', data: [0, 0, 0], range: { x: 0, z: 0 }, x, z: 20, y: 0, ...(hideFlag ? { hideFlag: `dock:${hideFlag}` } : {}) },
  });
  const porter = version !== '1.0.0';
  return {
    manifest: { id: 'dock', name: 'Dock', version, engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '*' }, loadAfter: [] },
    registries: { flags: ['FLAG_HIDE_SAILOR', 'FLAG_HIDE_FRIEND', 'FLAG_HIDE_GUARD', ...(porter ? ['FLAG_HIDE_PORTER'] : [])].map((n) => ({ id: `dock:${n}` as Id, initial: n === 'FLAG_HIDE_SAILOR' || n === 'FLAG_HIDE_PORTER', scope: 'saved' })) },
    patches: [
      {
        registry: 'zones',
        id: TOWN,
        operations: [
          { op: 'replace', path: '/mapScripts/onTransition', value: 'dock:Town_OnTransition' },
          person(KEEPER, 20),
          person(SAILOR, 22, 'FLAG_HIDE_SAILOR'),
          person(FRIEND, 24, 'FLAG_HIDE_FRIEND'),
          person(GUARD, 28, 'FLAG_HIDE_GUARD'),
          ...(porter ? [person(PORTER, 26, 'FLAG_HIDE_PORTER')] : []),
        ] as PackData['patches'][number]['operations'],
      },
    ],
    scripts: parseIR(`
dock:Town_OnTransition::
  clear_flag flag(dock:FLAG_HIDE_SAILOR)
  set_flag flag(dock:FLAG_HIDE_FRIEND)
  clear_flag flag(dock:FLAG_HIDE_GUARD)
${porter ? '  clear_flag flag(dock:FLAG_HIDE_PORTER)\n' : ''}  go_to label(fixture:Town_OnTransition)

dock:GuardLeaves::
  remove_object ${GUARD}
  end
`, 'dock'),
    remove: [],
    provenance: 'original',
  };
}

const game = (...mods: PackData[]) => createGame({ packs: [base(), ...mods], createWorld, createScriptRunner, createApp, seed: 1, now: () => 'now' });
function settle(g: Game): Game {
  for (let i = 0; i < 900 && !g.canSave(); i++) {
    if (i % 4 === 0) g.press('a');
    else if (i % 4 === 2) g.release('a');
    g.advance(1);
  }
  g.release('a');
  expect(g.canSave()).toBe(true);
  return g;
}
const reopened = (g: Game, save: SaveEnvelope) => {
  const change = g.load(JSON.parse(JSON.stringify(save)));
  // Before a tick: the map opens with them.
  const people = g.state.objects.map((o) => o.localId);
  settle(g);
  return { change, people, state: g.save().state };
};
/** In town, its guide somewhere else than his event says. */
function inTown(...mods: PackData[]): SaveEnvelope {
  const g = settle(game(...mods));
  const s = g.save();
  Object.assign(s.state.player, { zone: TOWN, x: 21, z: 22, facing: 'left' });
  s.state.objects = [];
  g.load(s, 'arrival');
  const env = settle(g).save();
  env.state.objects.find((o) => o.localId === 0)!.x = 40;
  return env;
}
const VISITS = f('VAR_VISITS');

describe("a mod's people on the map the player stands on", () => {
  it('turned on: as when the player comes back, and nothing else of the place changes', () => {
    const save = inTown();
    const before = structuredClone(save.state);
    expect(before.vars[VISITS]).toBe(1);
    const { people, state } = reopened(game(dock()), save);
    expect(people).toEqual([0, KEEPER, SAILOR, GUARD]);
    expect(state.objects.map((o) => o.localId)).toEqual([0, KEEPER, SAILOR, GUARD]);
    // The keeper turns to where he looks; the guide stays where he was.
    expect(state.objects.find((o) => o.localId === KEEPER)).toMatchObject({ x: 20, z: 20, facing: 'left' });
    expect(state.objects[0]).toEqual(before.objects[0]);
    expect(state.player).toEqual(before.player);
    // The map's own transition script did not run on the save.
    expect(state.vars).toEqual(before.vars);
    expect(state.rng).toEqual(before.rng);
    // The same people as after coming back.
    const back = game(dock());
    back.load(JSON.parse(JSON.stringify(save)), 'arrival');
    expect(settle(back).save().state.objects.map((o) => o.localId)).toEqual([0, KEEPER, SAILOR, GUARD]);
  });

  it('turned off: gone at once; and on again, back at once', () => {
    const off = reopened(game(), inTown(dock()));
    expect(off.people).toEqual([0]);
    const g = game();
    g.load(JSON.parse(JSON.stringify(inTown(dock()))));
    const on = reopened(game(dock()), settle(g).save());
    expect(on.change.restored).toEqual(['dock']);
    expect(on.people).toEqual([0, KEEPER, SAILOR, GUARD]);
  });

  it('a new version: its new people are there, and one a scene sent away stays away', () => {
    const g = game(dock());
    g.load(inTown(dock()));
    settle(g);
    g.scripts.start({ label: 'dock:GuardLeaves' as Id, zone: TOWN, source: 'test' });
    g.advance(2);
    const save = settle(g).save();
    expect(save.state.objects.map((o) => o.localId)).toEqual([0, KEEPER, SAILOR]);
    save.state.objects.find((o) => o.localId === KEEPER)!.x = 19;
    const { change, people, state } = reopened(game(dock('1.1.0')), save);
    expect(change.updated).toEqual(['dock@1.0.0→1.1.0']);
    expect(people).toEqual([0, KEEPER, SAILOR, PORTER]);
    expect(state.objects.find((o) => o.localId === KEEPER)!.x).toBe(19);
    // The same version: the map is as it was saved.
    expect(reopened(game(dock()), save).people).toEqual([0, KEEPER, SAILOR]);
  });
});
