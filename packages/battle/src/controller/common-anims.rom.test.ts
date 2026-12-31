/**
 * Where the common animations play among the message and the HP bar (OPENSINNOH_NDS_ROM; decomp res/battle/scripts/subscripts:
 * poison_damage, leech_seed_effect, bind_effect, held_item_hp_restore, weather_continues …).
 */
import { describe, expect, it } from 'vitest';
import type { BattleChoice, BattleDeps, InputFrame } from '@opensinnoh/contracts';
import type { Pokemon } from '@opensinnoh/core';
import { ROM } from '../../../../tests/rom.ts';
import { idle } from './idle.ts';
import { P, romBattle, type RomMon } from './rom-battle.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const move = (slot = 0): BattleChoice => ({ kind: 'move', slot });

/** The turns' common animations (name and battler), messages ("...", one after another as one: a language breaks a line into its own number of pages) and HP bars, in order. */
function shown(own: RomMon, foe: RomMon, turns: BattleChoice[], o: { deps?: Partial<BattleDeps>; wild?: boolean } = {}): string[] {
  const b = romBattle([own, { species: 'SHUCKLE' }], [foe], o);
  const out: string[] = [];
  const host = b as unknown as { playAnim: (record: { common?: string } | null, label: string, user: { id: number }, target: { id: number }, how: object) => Generator<void> };
  const playAnim = host.playAnim.bind(b);
  host.playAnim = function* (record, label, user, ...rest) {
    out.push(record?.common ? `${label} ${user.id}` : label.replace('platinum:MOVE_', ''));
    yield* playAnim(record, label, user, ...rest);
  };
  const run = () => {
    let hp = b.view().battlers.map((v) => v.hp);
    let text = '';
    for (let t = 0; t < 60_000; t++) {
      b.step(idle(b));
      const v = b.view();
      // However many boxes the ROM's language takes to say it.
      if (v.message?.done && v.message.text !== text && out.at(-1) !== '...') out.push('...');
      text = v.message?.done ? v.message.text : '';
      v.battlers.forEach((x, i) => {
        if (x.hp !== hp[i] && out.at(-1) !== `hp ${i}`) out.push(`hp ${i}`);
      });
      hp = v.battlers.map((x) => x.hp);
      if (b.prompting() || b.done()) return;
    }
    throw new Error('no prompt');
  };
  run();
  for (const [i, choice] of turns.entries()) {
    if (i === turns.length - 1) out.length = 0;
    b.choose(choice);
    run();
  }
  return out;
}

const FOE: RomMon = { species: 'SNORLAX' };
const OWN: RomMon = { species: 'SNORLAX' };

describe.skipIf(!ROM)('the common animations', () => {
  it.each<[string, string[], RomMon, RomMon, BattleChoice[]]>([
    ['poison: message, animation, HP', ['...', 'poison 0', 'hp 0'], { ...OWN, status: 'poison' }, FOE, [move()]],
    ['Leech Seed: animation, both bars, message', ['damage_leech_seed 0', 'hp 1', 'hp 0', '...'], { ...OWN, moves: ['LEECH_SEED'], hp: 100 }, FOE, [move()]],
    ['Leftovers: animation, HP, message', ['held_item_use 0', 'hp 0', '...'], { ...OWN, item: 'LEFTOVERS', hp: 100 }, FOE, [move()]],
    ['Ingrain: animation, message, HP', ['damage_ingrain 0', '...', 'hp 0'], { ...OWN, moves: ['INGRAIN'], hp: 100 }, FOE, [move()]],
    ['Aqua Ring: message, animation, HP', ['...', 'restore_hp 0', 'hp 0'], { ...OWN, moves: ['AQUA_RING'], hp: 100 }, FOE, [move()]],
    ['Wrap: animation, message, HP', ['damage_wrap 1', '...', 'hp 1'], { ...OWN, moves: ['WRAP'] }, { species: 'SHUCKLE' }, [move()]],
    ['Moonlight: its own, then the healing', ['MOONLIGHT', 'restore_hp 0', 'hp 0', '...'], { ...OWN, moves: ['MOONLIGHT'], hp: 100 }, FOE, [move()]],
    ['Belly Drum: HP, arrows, message', ['BELLY_DRUM', 'hp 0', 'stat_boost 0', '...'], { ...OWN, moves: ['BELLY_DRUM'] }, FOE, [move()]],
    ['Dragon Dance: the arrows once for both stats', ['DRAGON_DANCE', 'stat_boost 0', '...'], { ...OWN, moves: ['DRAGON_DANCE'] }, FOE, [move()]],
    ['Sandstorm at the turn\'s end: message, animation, then each hit', ['...', 'weather_sandstorm 0', '...', 'hp 0', '...', 'hp 1'], { ...OWN, moves: ['SANDSTORM', 'SPLASH'] }, FOE, [move(), move(1)]],
  ])('%s', (_, order, own, foe, turns) => {
    const all = shown(own, foe, turns).join(', ');
    expect(all).toContain(order.join(', '));
  });

  it('a potion: its line, the item, the healing, the bar, its line; only its sound with the scene off', () => {
    const potion: BattleChoice[] = [{ kind: 'item', item: P('ITEM_POTION'), target: 0 }];
    const deps = () => ({ bag: { medicine: [{ item: P('ITEM_POTION'), count: 1 }] } });
    expect(shown({ ...OWN, hp: 100 }, FOE, potion, { deps: deps() }).slice(0, 5)).toEqual(['...', 'bag_item_use 0', 'restore_hp 0', 'hp 0', '...']);
    expect(shown({ ...OWN, hp: 100 }, FOE, potion, { deps: { ...deps(), options: { scene: false, style: 'shift' } } }).filter((x) => x.includes('item_use'))).toEqual([]);
  });

  it('an X Attack raises its arrows', () => {
    const deps = { bag: { battle: [{ item: P('ITEM_X_ATTACK'), count: 1 }] } };
    expect(shown(OWN, FOE, [{ kind: 'item', item: P('ITEM_X_ATTACK') }], { deps }).slice(0, 4)).toEqual(['...', 'bag_item_use 0', 'stat_boost 0', '...']);
  });

  it('a Poké Doll flies in between its line and the escape', () => {
    const deps = { bag: { battle: [{ item: P('ITEM_POKE_DOLL'), count: 1 }] } };
    expect(shown(OWN, FOE, [{ kind: 'item', item: P('ITEM_POKE_DOLL') }], { deps, wild: true }).slice(0, 3)).toEqual(['...', 'escape_item 0', '...']);
  });

  it('a level-up plays its own before "grew to"', () => {
    const all = shown({ species: 'BIDOOF', level: 7, moves: ['CLOSE_COMBAT'] }, { species: 'CHANSEY', level: 5 }, [move()]).filter((x) => !x.startsWith('hp'));
    expect(all.slice(all.indexOf('level_up 0')).slice(0, 2)).toEqual(['level_up 0', '...']);
  });

  it('after it a window shows the gains, then the new totals, each until a button; a benched Pokémon is shown too', () => {
    const b = romBattle([{ species: 'BIDOOF', level: 5, moves: ['CLOSE_COMBAT'] }, { species: 'SHUCKLE', level: 7, item: 'EXP_SHARE' }], [{ species: 'CHANSEY', level: 5 }]);
    const open = () => {
      for (let t = 0; t < 60_000 && !b.waitsForButton() && !b.done(); t++) b.step(IDLE);
      return b.view().levelUp ?? null;
    };
    const press = () => b.step({ ...IDLE, pressed: ['a'] });
    while (!b.prompting()) b.step(IDLE);
    b.choose(move());
    const [lead, benched] = b.party as [Pokemon, Pokemon];
    const first = open()!;
    expect(first.mon).toBeNull();
    expect(first.stats.every((s) => /^[+＋] ?\d+$/.test(s.value))).toBe(true);
    for (let t = 0; t < 100; t++) b.step(IDLE);
    expect(b.view().levelUp).toEqual(first);
    press();
    const totals = b.view().levelUp!;
    expect(totals.stats.map((s) => s.name)).toEqual(first.stats.map((s) => s.name));
    expect(totals.stats.every((s) => /^\d+$/.test(s.value))).toBe(true);
    press();
    expect(b.view().levelUp).toBeUndefined();
    // The lead's levels end; the last one's totals are its stats. Then the holder of the Exp. Share, from the bench.
    let last = totals;
    let next = open()!;
    while (!next.mon) {
      press();
      last = b.view().levelUp!;
      press();
      next = open()!;
    }
    const s = lead.stats;
    expect(last.stats.map((x) => Number(x.value))).toEqual([s.hp, s.attack, s.defense, s.spAttack, s.spDefense, s.speed]);
    expect(next.mon.species).toBe(benched.species);
  });
});
