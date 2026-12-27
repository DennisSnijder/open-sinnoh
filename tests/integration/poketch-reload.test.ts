/**
 * The Pokétch lives with the field map (decomp ov5_021D5BC0.c): a full-screen menu or a warp takes both down and starts
 * the current app again, the start menu alone (a window over the map) does not.
 */
import { expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createGame, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { readPack } from '../../packages/game/test/packs.ts';

const CALC = 'fixture:POKETCH_APPID_CALCULATOR' as Id;

function withCalculator(): Game {
  const g = createGame({ packs: [readPack('fixture')], createWorld, createScriptRunner, createApp, createBattle, createPoketch, seed: 1, now: () => '1970-01-01T00:00:00.000Z' });
  // Past the room's opening scene.
  g.state.vars['fixture:VAR_ROOM_INTRO' as Id] = 1;
  for (let i = 0; i < 600 && !g.canSave(); i++) g.advance(1);
  const s = g.save();
  Object.assign(s.state.poketch, { enabled: true, apps: [CALC], current: CALC });
  Object.assign(s.state.player, { zone: 'fixture:TOWN', x: 20, z: 25 });
  s.state.objects = [];
  g.load(s, 'arrival');
  g.advance(10);
  return g;
}

const press = (g: Game, b: Button) => {
  g.press(b);
  g.advance(1);
  g.release(b);
  g.advance(3);
};

it('the start menu leaves the Pokétch as it is; a menu that takes the whole screen starts its app again', () => {
  const g = withCalculator();
  const display = () => g.poketch()!.info.display;
  const seven = () => {
    g.touch(48, 64);
    g.advance(2);
    g.untouch();
    g.advance(2);
  };
  seven();
  expect(display()).toBe('7');
  press(g, 'x');
  expect(g.app()?.app).toBe('start-menu');
  press(g, 'b');
  expect(g.app()).toBeNull();
  g.advance(10);
  expect(display()).toBe('7');
  press(g, 'x');
  for (let i = 0; i < 12 && g.app()?.app === 'start-menu'; i++) {
    press(g, 'a');
    if (g.app()?.app === 'save') press(g, 'b');
    if (g.app()?.app === 'start-menu') press(g, 'down');
  }
  expect(g.app()?.app).not.toBe('start-menu');
  for (let i = 0; i < 12 && g.app(); i++) press(g, 'b');
  expect(g.app()).toBeNull();
  g.advance(10);
  expect(display()).toBe('');
});
