/**
 * What stands in a battler's place (OPENSINNOH_NDS_ROM): the substitute's doll (decomp subscript_try_substitute,
 * subscript_hit_substitute, Task_SetMoveAnimation, Task_ReturnPokemon, Task_ShowPokemon), and nobody while Fly or Dig has
 * taken it out of reach (Task_ToggleVanish).
 */
import { describe, expect, it } from 'vitest';
import type { BattleChoice, BattleDeps } from '@opensinnoh/contracts';
import { pages } from '../messages.ts';
import { ROM } from '../../../../tests/rom.ts';
import { P, romBattle, romRecords, tell, type RomBattle, type RomMon } from './rom-battle.ts';

const move = (slot = 0): BattleChoice => ({ kind: 'move', slot });
type Shown = { id: number; view: { visible: boolean; substitute?: true } };

/** The battle, and its animations so far: the name, the battler and what stood in its place as it began. */
function watch(own: RomMon[], foe: RomMon[], deps: Partial<BattleDeps> = {}): { b: RomBattle; out: string[] } {
  const b = romBattle(own, foe, { deps });
  const out: string[] = [];
  const host = b as unknown as { playAnim: (record: unknown, label: string, user: Shown, ...rest: unknown[]) => Generator<void> };
  const playAnim = host.playAnim.bind(b);
  host.playAnim = function* (record, label, user, ...rest) {
    out.push(`${label.replace('platinum:MOVE_', '')} ${user.id} ${user.view.visible ? (user.view.substitute ? 'doll' : 'mon') : 'none'}`);
    yield* playAnim(record, label, user, ...rest);
  };
  tell(b);
  return { b, out };
}

const turn = (w: ReturnType<typeof watch>, choice: BattleChoice): string[] => {
  w.out.length = 0;
  tell(w.b, choice);
  return [...w.out];
};
const own = (b: RomBattle) => b.view().battlers[0]!;

describe.skipIf(!ROM)("the substitute's doll", () => {
  it('takes the place of its Pokémon, which comes out for its own moves and in the end for good', () => {
    const w = watch([{ species: 'STARAPTOR', moves: ['SUBSTITUTE', 'TACKLE'] }], [{ species: 'SNORLAX', moves: ['TACKLE'], level: 60 }]);
    expect(turn(w, move())).toEqual(['substitute_in 0 mon', 'TACKLE 1 mon']);
    expect(own(w.b).substitute).toBe(true);
    expect(turn(w, move(1))).toEqual([
      ...['sub_out 0 doll', 'sub_in 0 mon', 'TACKLE 0 mon', 'sub_out 0 mon', 'sub_in 0 doll'],
      // It breaks.
      ...['TACKLE 1 mon', 'substitute_out 0 doll', 'sub_in 0 none'],
    ]);
    expect(own(w.b)).toMatchObject({ visible: true });
    expect(own(w.b).substitute).toBeUndefined();
  });

  it('takes its Pokémon out of Bind, which is not told', () => {
    const w = watch([{ species: 'SNORLAX', moves: ['SPLASH', 'SUBSTITUTE'] }], [{ species: 'STEELIX', moves: ['BIND'] }]);
    const { text, reg } = romRecords();
    const name = reg.species.get(P('SPECIES_SNORLAX'))!.name;
    const me = w.b.sim.p1.active[0]!;
    // Bind misses one time in four.
    for (let i = 0; i < 5 && !me.volatiles['partiallytrapped']; i++) tell(w.b, move(0));
    expect(me.volatiles['partiallytrapped']).toBeDefined();
    const said = tell(w.b, move(1));
    expect(said).toEqual(expect.arrayContaining(pages(text.get('PokemonMadeASubstitute', [name], 'Ally'), [])));
    expect(me.volatiles['partiallytrapped']).toBeUndefined();
    expect(w.b.view().battlers.find((x) => x.side === 'player')!.hp).toBe(me.hp);
  }, 60_000);

  it('a hit on it sounds and is told, without the HP; what it costs neither sounds nor counts as a hit', () => {
    const played: number[] = [];
    const sound = { engineSe: (n: number) => played.push(n), stopEngineSe: () => {} } as unknown as BattleDeps['sound'];
    const w = watch([{ species: 'DODRIO', moves: ['SUBSTITUTE'] }], [{ species: 'SNORLAX', moves: ['TACKLE'] }], { sound });
    played.length = 0;
    w.b.choose(move());
    const { text } = romRecords();
    const said = tell(w.b);
    const { hp, maxHp, name } = own(w.b);
    expect(hp).toBe(maxHp - Math.floor(maxHp / 4));
    for (const line of ['PokemonMadeASubstitute', 'TheSubstituteTookDamageForPokemon']) expect(said).toEqual(expect.arrayContaining(pages(text.get(line, [name], 'Ally'), [])));
    expect(played.filter((n) => n === 1790)).toHaveLength(1);
  });

  it('is left behind when its Pokémon is called back, and handed over by Baton Pass', () => {
    const w = watch([{ species: 'DODRIO', moves: ['SUBSTITUTE', 'BATON_PASS'], otId: 77 }, { species: 'EEVEE', otId: 77 }], [{ species: 'SNORLAX' }]);
    turn(w, move());
    turn(w, move(1));
    expect(turn(w, { kind: 'switch', slot: 1 })).toEqual(['sub_out 0 mon', 'sub_in 0 doll', 'SPLASH 1 mon']);
    expect(own(w.b)).toMatchObject({ species: 'platinum:SPECIES_EEVEE', substitute: true });
    expect(turn(w, { kind: 'switch', slot: 0 })).toEqual(['sub_out 0 doll', 'sub_in 0 mon', 'SPLASH 1 mon']);
    expect(own(w.b).substitute).toBeUndefined();
  });

  it('shows with the battle scene off, and hides what a condition would show', () => {
    const w = watch([{ species: 'DODRIO', moves: ['SUBSTITUTE', 'TACKLE'], status: 'poison' }], [{ species: 'SNORLAX' }], { options: { scene: false } as BattleDeps['options'] });
    expect(turn(w, move())).toEqual(['substitute_in 0 mon']);
    expect(turn(w, move(1))).toEqual([]);
    const on = watch([{ species: 'DODRIO', moves: ['SUBSTITUTE', 'TACKLE'], status: 'poison' }], [{ species: 'SNORLAX' }]);
    expect(turn(on, move())).not.toContain('poison 0 doll');
  });
});

describe.skipIf(!ROM)('out of reach', () => {
  it.each([true, false])('nobody stands there from the charge to the attack (battle scene %s)', (scene) => {
    const w = watch([{ species: 'DODRIO', moves: ['FLY'] }], [{ species: 'SNORLAX' }], { options: { scene } as BattleDeps['options'] });
    let gone = false;
    tell(w.b, move(), () => {
      const { message, battlers } = w.b.view();
      // The foe's turn.
      if (message?.text.includes(battlers[1]!.name) && !battlers[0]!.visible) gone = true;
    });
    expect(gone).toBe(true);
    expect(own(w.b).visible).toBe(true);
  });

  it('Power Herb: up and down in one turn', () => {
    const w = watch([{ species: 'DODRIO', moves: ['FLY'], item: 'POWER_HERB' }], [{ species: 'SNORLAX' }]);
    expect(turn(w, move())).toEqual(['FLY 0 mon', 'FLY 0 none', 'SPLASH 1 mon']);
    expect(own(w.b).visible).toBe(true);
  });
});
