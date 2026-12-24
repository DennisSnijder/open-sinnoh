/** The one that comes in by Healing Wish or Lunar Dance (OPENSINNOH_NDS_ROM; decomp subscript_healing_wish, _lunar_dance). */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { idle } from './idle.ts';
import { romBattle, type RomBattle } from './rom-battle.ts';

/** The prompts and the sides whose row of Poké Balls showed, up to the turn's end. */
function turn(b: RomBattle): string[] {
  const seen: string[] = [];
  const see = (s: string) => seen.at(-1) !== s && seen.push(s);
  while (!b.prompting()) b.step(idle(b));
  b.choose({ kind: 'move', slot: 0 });
  for (let t = 0; t < 60_000; t++) {
    b.step(idle(b));
    const { prompt, partyGauges } = b.view();
    for (const g of partyGauges ?? []) see(`gauge ${g.side}`);
    if (prompt?.kind === 'command' || b.done()) return seen;
    if (!prompt) continue;
    see(prompt.kind);
    b.choose(prompt.kind === 'party' ? { kind: 'switch', slot: 1 } : { kind: 'keep' });
  }
  throw new Error('the turn did not end');
}

describe.skipIf(!ROM)('a replacement by Healing Wish', () => {
  const mons = (move: string) => [{ species: 'CRESSELIA', moves: [move] }, { species: 'EEVEE' }];
  it.each(['HEALING_WISH', 'LUNAR_DANCE'])('%s: no row of Poké Balls, no offer to switch, no "Use next Pokémon?"', (move) => {
    const still = [{ species: 'SHUCKLE' }, { species: 'EEVEE' }];
    expect(turn(romBattle(mons(move), still))).toEqual(['party']);
    expect(turn(romBattle(mons(move), still.slice(1), { wild: true }))).toEqual(['party']);
    expect(turn(romBattle(still, mons(move)))).toEqual([]);
  });

  it('one that fainted otherwise still gets them', () => {
    expect(turn(romBattle([{ species: 'SHUCKLE' }, { species: 'EEVEE' }], mons('EXPLOSION')))).toEqual(['shift', 'gauge enemy']);
  });
});
