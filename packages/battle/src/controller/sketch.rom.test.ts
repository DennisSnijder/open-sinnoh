/** Sketch in battle on the real ROM's records (OPENSINNOH_NDS_ROM; decomp BtlCmd_TrySketch): the move is the Pokémon's own from then on. */
import { describe, expect, it } from 'vitest';
import type { BattleSetup } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { pages } from '../messages.ts';
import { nameOf, P, romBattle, romMon, romRecords, tell, type RomMon } from './rom-battle.ts';

const smeargle: RomMon = { species: 'SMEARGLE', ability: 'OWN_TEMPO', moves: ['SPLASH', 'SKETCH', 'TRANSFORM'] };
const line = (name: string, vars: string[], who?: 'Ally') => pages(romRecords().text.get(name, vars, who), [])[0]!;
const moveName = (id: string) => romRecords().reg.moves.get(P(`MOVE_${id}`))!.name;
const command = (b: ReturnType<typeof romBattle>) => {
  const { prompt } = b.view();
  if (prompt?.kind !== 'command') throw new Error(`no command prompt but ${prompt?.kind}`);
  return prompt.moves;
};
/** The foe shows its move, then the player sketches. */
function sketch(foe: RomMon, setup: Partial<BattleSetup> = {}, own = smeargle) {
  const b = romBattle([own], [foe], { wild: !setup.frontier, setup });
  tell(b);
  tell(b, { kind: 'move', slot: 0 });
  return { b, said: tell(b, { kind: 'move', slot: 1 }) };
}

describe.skipIf(!ROM)('Sketch', () => {
  it("takes the foe's last move with its own PP, usable at once and kept after the battle", () => {
    const { b, said } = sketch({ species: 'CHANSEY', moves: ['SOFTBOILED'] });
    expect(said).toContain(line('PokemonSketchedMove', [nameOf('SMEARGLE'), moveName('SOFTBOILED')], 'Ally'));
    const { pp } = romRecords().reg.moves.get(P('MOVE_SOFTBOILED'))!;
    expect(command(b)[1]).toMatchObject({ move: P('MOVE_SOFTBOILED'), pp, maxPp: pp });
    b.party[0]!.hp = 1;
    tell(b, { kind: 'move', slot: 1 });
    expect(command(b)[1]!.pp).toBe(pp - 1);
    for (let i = 0; i < 20 && !b.done(); i++) tell(b, { kind: 'run' });
    const [mon] = b.done()!.party;
    expect([mon!.moves, mon!.pp]).toEqual([[P('MOVE_SPLASH'), P('MOVE_SOFTBOILED'), P('MOVE_TRANSFORM')], [expect.any(Number), pp - 1, expect.any(Number)]]);
  });

  it('fails on a move it knows, on Chatter, before the foe has moved, and once transformed', () => {
    const failed = line('ButItFailed', []);
    for (const foe of [{ species: 'MAGIKARP', moves: ['SPLASH'] }, { species: 'CHATOT', moves: ['CHATTER'] }]) {
      const { b, said } = sketch(foe);
      expect(said, foe.species).toContain(failed);
      expect(command(b)[1]!.move).toBe(P('MOVE_SKETCH'));
    }
    const first = romBattle([{ ...smeargle, level: 100 }], [{ species: 'CHANSEY', moves: ['SOFTBOILED'] }], { wild: true });
    tell(first);
    expect(tell(first, { kind: 'move', slot: 1 })).toContain(failed);
    // Transformed into another Smeargle, the Sketch it then has is not its own.
    const twin = romBattle([smeargle], [{ species: 'SMEARGLE', moves: ['SKETCH', 'RECOVER'] }], { wild: true });
    tell(twin);
    tell(twin, { kind: 'move', slot: 2 });
    expect(tell(twin, { kind: 'move', slot: 0 })).toContain(failed);
    for (let i = 0; i < 20 && !twin.done(); i++) tell(twin, { kind: 'run' });
    expect(twin.done()!.party[0]!.moves).toEqual(smeargle.moves!.map((m) => P(`MOVE_${m}`)));
  });

  it("in the Frontier changes the battle's Pokémon, not the player's", () => {
    const { reg } = romRecords();
    const own = romMon(smeargle);
    const data = [...reg.trainers.values()].find((t) => t.party.length)!;
    const frontier = { facility: 'tower', party: [own], trainers: [{ id: 0, name: 'Vera', class: data.class, className: data.className, party: [romMon({ species: 'CHANSEY', moves: ['SOFTBOILED'] })] }] } as NonNullable<BattleSetup['frontier']>;
    const mine = romMon(smeargle);
    const b = romBattle([], [], { setup: { trainers: [], frontier }, deps: { party: [mine] } });
    tell(b);
    tell(b, { kind: 'move', slot: 0 });
    tell(b, { kind: 'move', slot: 1 });
    expect(command(b)[1]!.move).toBe(P('MOVE_SOFTBOILED'));
    expect(mine.moves).toContain(P('MOVE_SKETCH'));
  });
});
