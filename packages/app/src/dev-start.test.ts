import { describe, expect, it } from 'vitest';
import { createGame, saveFromJson } from '@opensinnoh/game';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { readPack } from '../../game/test/packs.ts';
import { parseAt, startAtSave } from './dev-start.ts';

describe('?at= (dev packs)', () => {
  it('parses a zone, a tile and an optional facing, and refuses anything else', () => {
    expect(parseAt('platinum:MAP_HEADER_TWINLEAF_TOWN,118,887')).toEqual({ zone: 'platinum:MAP_HEADER_TWINLEAF_TOWN', x: 118, z: 887 });
    expect(parseAt('fixture:TOWN,20,25,up')).toEqual({ zone: 'fixture:TOWN', x: 20, z: 25, facing: 'up' });
    for (const bad of ['', 'fixture:TOWN', 'fixture:TOWN,1', 'TOWN,1,2', 'fixture:TOWN,-1,2', 'fixture:TOWN,1,2,north', 'fixture:TOWN,1,2,up,3']) {
      expect(() => parseAt(bad), bad).toThrow('expected <zone>,<x>,<z>');
    }
  });

  it("starts the new game at the tile, past the room's intro, beside a mod's person to talk to", () => {
    const game = createGame({ packs: [readPack('fixture'), readPack('demo-mod')], createWorld, createScriptRunner, seed: 1 });
    // The demo mod's keeper stands at 20,24 in the town.
    game.load(saveFromJson(startAtSave(game, parseAt('fixture:TOWN,20,25,up'))), 'arrival');
    for (let i = 0; i < 300 && !game.canSave(); i++) game.tick();
    expect(game.canSave()).toBe(true);
    expect(game.state.player).toMatchObject({ zone: 'fixture:TOWN', x: 20, z: 25, facing: 'up' });
    // The room's intro (the fixture's TV program) never ran.
    expect(game.state.vars['fixture:VAR_ROOM_INTRO']).toBeUndefined();
    game.press('a');
    game.tick();
    game.release('a');
    for (let i = 0; i < 60 && !game.scripts.view().message; i++) game.tick();
    expect(game.scripts.view().message).not.toBeNull();

    expect(() => startAtSave(game, parseAt('fixture:NOWHERE,1,2'))).toThrow('?at=: unknown zone fixture:NOWHERE');
  });
});
