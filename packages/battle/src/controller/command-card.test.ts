/**
 * How the command card comes in, on the fixture pack (no ROM): with its whole line at once (decomp
 * Task_PlayerSetCommandSelection prints it at text speed 0), its cursor on the battler's last button
 * (BattleSubscreen SaveActionMenuCursorPos) until another Pokémon comes in.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPokemon, readPackFolder, type Button, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Battle, type BattleSetup, type InputFrame } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { createBattle } from '../index.ts';
import { idle } from './idle.ts';

const root = join(import.meta.dirname, '../../../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const registries = loadGamePacks([readPackFolder(read, 'packs/fixture')]).registries;
const f = (n: string) => `fixture:${n}` as Id;
const IDLE: InputFrame = { held: [], pressed: [], touch: null };

const mon = (species: string, level: number): Pokemon =>
  createPokemon(dexOf(registries), { species: f(species), level, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB'), heldItem: null });

function battle(setup: Partial<BattleSetup> = {}): Battle {
  return createBattle(
    { kind: 'wild', trainers: [], wild: [{ species: f('SPECIES_SKYLET'), level: 40 }], background: null, terrain: null, time: 'day', ...setup },
    { registries, party: [mon('SPECIES_MOSSGROVE', 50), mon('SPECIES_EMBERKIT', 50), mon('SPECIES_DRIPLING', 50)], bag: {}, pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' }, money: 3000, badges: 1, caught: [], seed: 1, textSpeed: 8, log: new CountingStubLog(() => {}) },
  );
}

/** Steps to the next command card; the line there the tick before, and on the card's first. */
function toCard(b: Battle): { before: string; line: string } {
  for (let i = 0; i < 20000; i++) {
    const before = b.view().message?.text ?? '';
    b.step(idle(b));
    const v = b.view();
    if (v.prompt?.kind === 'command') return { before, line: v.message!.done ? v.message!.text : `unfinished: ${v.message!.text}` };
    if (b.done()) break;
  }
  throw new Error('no command card');
}
const press = (b: Battle, ...buttons: Button[]) => {
  for (const button of buttons) b.step({ held: [button], pressed: [button], touch: null });
};
const cursor = (b: Battle) => {
  const p = b.view().prompt;
  return p?.kind === 'command' ? p.cursor : p?.kind;
};
const doubles = (): Battle => battle({ kind: 'trainer', trainers: [f('TRAINER_TWINS')], wild: [], topology: 'double' });

describe('the command card', () => {
  it('comes in with its whole line, whatever the text speed', () => {
    const b = battle();
    expect(toCard(b)).toEqual({ before: 'Your turn, Mossgrove!', line: 'What should Mossgrove try?' });
    b.choose({ kind: 'move', slot: 0 });
    expect(toCard(b).line).toBe('What should Mossgrove try?');
  });

  it('starts on FIGHT, then on the button pressed last, by key or by touch', () => {
    const b = battle();
    toCard(b);
    expect(cursor(b)).toBe(0);
    // The bag, opened by key and closed.
    press(b, 'down', 'left', 'a');
    b.step(IDLE);
    expect(b.app()?.app).toBe('bag-select');
    b.appDone({ app: 'bag-select', item: null, target: null });
    toCard(b);
    expect(cursor(b)).toBe(1);
    b.choose({ kind: 'party' });
    b.step(IDLE);
    b.appDone({ app: 'party-select', slot: null });
    toCard(b);
    expect(cursor(b)).toBe(2);
    b.choose({ kind: 'move', slot: 0 });
    toCard(b);
    expect(cursor(b)).toBe(0);
    // B on the moves: the card again, on FIGHT.
    press(b, 'a', 'b');
    expect(cursor(b)).toBe(0);
  });

  it('is back, whole, in the tick the bag or the party closes', () => {
    const b = battle();
    toCard(b);
    for (const app of ['bag', 'party'] as const) {
      b.choose({ kind: app });
      b.step(IDLE);
      expect(b.view().prompt?.kind).toBe(app);
      b.appDone(app === 'bag' ? { app: 'bag-select', item: null, target: null } : { app: 'party-select', slot: null });
      expect(b.view()).toMatchObject({ prompt: { kind: 'command' }, message: { text: 'What should Mossgrove try?', done: true } });
    }
  });

  it('starts on FIGHT again for a Pokémon that comes in, and in a new battle', () => {
    const b = battle();
    toCard(b);
    b.choose({ kind: 'switch', slot: 1 });
    toCard(b);
    expect(b.view().battlers[0]!.species).toBe(f('SPECIES_EMBERKIT'));
    expect(cursor(b)).toBe(0);
    const next = battle();
    toCard(next);
    expect(cursor(next)).toBe(0);
  });

  it('keeps one for each battler of a double; CANCEL is not kept', () => {
    const b = doubles();
    toCard(b);
    press(b, 'down', 'left', 'a');
    b.appDone({ app: 'bag-select', item: null, target: null });
    toCard(b);
    expect(cursor(b)).toBe(1);
    b.choose({ kind: 'move', slot: 0, target: 1 });
    toCard(b);
    expect(b.view().prompt).toMatchObject({ actor: 2, cursor: 0, canRewind: true });
    press(b, 'down');
    expect(cursor(b)).toBe(3);
    press(b, 'a');
    toCard(b);
    // Back on the first battler's card: FIGHT, its last button.
    expect(b.view().prompt).toMatchObject({ actor: 0, cursor: 0 });
    b.choose({ kind: 'move', slot: 0, target: 1 });
    toCard(b);
    expect(b.view().prompt).toMatchObject({ actor: 2, cursor: 0 });
  });

  it("the catching lesson's first card likewise; the line about the foe's HP prints at the text speed, then the card, on BAG", () => {
    const b = battle({ kind: 'tutorial', wild: [{ species: f('SPECIES_SKYLET'), level: 2 }], counterpart: { name: 'Dee', gender: 'female', species: f('SPECIES_EMBERKIT') } });
    const first = toCard(b);
    expect(first.before).not.toBe(first.line.slice(0, first.before.length));
    while (b.view().prompt) b.step(IDLE);
    const second = toCard(b);
    expect(second.line).not.toBe(first.line);
    expect(second.before).toBe(second.line);
    expect(cursor(b)).toBe(1);
  });
});
