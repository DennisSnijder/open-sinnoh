/** The Battle Frontier's own battle rules (decomp BATTLE_TYPE_FRONTIER), and Burmy's cloak, which only a battle outside it changes. */
import { describe, expect, it } from 'vitest';
import type { BattleSetup } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { P, romBattle, romMon, romRecords, tell, type RomBattle, type RomMon } from './rom-battle.ts';

const describeRom = ROM ? describe : describe.skip;

type Frontier = NonNullable<BattleSetup['frontier']>;
/** The player's `own` against one frontier trainer's `foes`, or two's with a partner. */
function frontier(own: RomMon[], foes: RomMon[][], partner?: RomMon[]): RomBattle {
  const { reg } = romRecords();
  const { class: cls, className } = [...reg.trainers.values()][0]!;
  const trainer = (id: number, party: RomMon[]): Frontier['trainers'][number] => ({ id, name: `T${id}`, class: cls, className, party: party.map((m) => romMon(m)) });
  return romBattle(own, [{ species: 'BIDOOF' }], {
    setup: {
      trainers: [],
      ...(partner ? { topology: 'ai-partner' as const } : {}),
      frontier: { facility: 'tower', ai: 0, party: own.map((m) => romMon(m)), trainers: foes.map((f, i) => trainer(i + 1, f)), ...(partner ? { partner: trainer(9, partner) } : {}) } as Frontier,
    },
  });
}

describeRom('the Battle Frontier’s rules', () => {
  it('Soul Dew does nothing there', () => {
    const special = (b: RomBattle) => {
      tell(b);
      return ['spa', 'spd'].map((s) => b.sim.p1.active[0]!.getStat(s as 'spa', false, false));
    };
    const own = (item?: string) => [{ species: 'LATIAS', ...(item ? { item } : {}) }];
    const foe = [{ species: 'BIDOOF' }];
    const plain = special(romBattle(own(), foe));
    expect(special(romBattle(own('SOUL_DEW'), foe))).toEqual(plain.map((n) => Math.floor(n * 1.5)));
    expect(special(frontier(own('SOUL_DEW'), [foe]))).toEqual(plain);
  });

  it('never offers a switch after a foe’s fall, whatever the options say', () => {
    const own = [{ species: 'SNORLAX', moves: ['TACKLE'], level: 100 }, { species: 'BIDOOF' }];
    const foes = [{ species: 'BIDOOF', level: 1 }, { species: 'BIDOOF', level: 1 }];
    const next = (b: RomBattle) => {
      tell(b);
      tell(b, { kind: 'move', slot: 0 });
      return b.view().prompt?.kind;
    };
    expect(next(romBattle(own, foes))).toBe('shift');
    expect(next(frontier(own, [foes]))).toBe('command');
  });

  it('a partner fights on once the player’s own Pokémon are out, and can still win', () => {
    const end = (partner: RomMon) => {
      const b = frontier([{ species: 'BIDOOF', level: 1, hp: 1 }], [[{ species: 'LAPRAS', moves: ['SURF'], level: 30 }, { species: 'BIDOOF', level: 30 }], [{ species: 'BIDOOF', level: 30 }]], [partner]);
      tell(b);
      tell(b, { kind: 'move', slot: 0 });
      expect(b.sim.p1.active[0]!.fainted).toBe(true);
      return b.done()!;
    };
    expect(end({ species: 'SNORLAX', moves: ['TACKLE'], level: 80 })).toMatchObject({ outcome: 'won', turns: 3 });
    expect(end({ species: 'BIDOOF', moves: ['SPLASH'], level: 2 }).outcome).toBe('lost');
  });
});

describeRom('Burmy’s cloak after a battle (BattleSystem_SetBurmyForm)', () => {
  const form = (terrain: string) => {
    const b = romBattle([{ species: 'BURMY', moves: ['SPLASH'] }, { species: 'BURMY' }], [{ species: 'BIDOOF' }], { wild: true, setup: { terrain: P(`TERRAIN_${terrain}`) } });
    tell(b);
    for (let i = 0; i < 9 && !b.done(); i++) tell(b, { kind: 'run' });
    return b.done()!.party.map((m) => m.form);
  };
  it.each([['CAVE', 1], ['PLAIN', 1], ['BUILDING', 2], ['BRIDGE', 2], ['GRASS', 0], ['SNOW', 0]] as const)('%s: form %i, only for the one that fought', (terrain, expected) => {
    expect(form(terrain)).toEqual([expected, 0]);
  });
});
