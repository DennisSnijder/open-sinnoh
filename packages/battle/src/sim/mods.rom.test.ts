/**
 * A mod's records in battles on the real ROM (OPENSINNOH_NDS_ROM). A mod's move borrows what it does from the ROM's
 * moves with the same effect: a copy of every ROM move, under a mod's id, must battle as the ROM's own.
 */
import { describe, expect, it } from 'vitest';
import { runningNumbers, type Id, type PackData, type RecordPatch } from '@opensinnoh/core';
import { CountingStubLog } from '@opensinnoh/game';
import type { Move, PokemonType, Registries } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { line, nameOf as speciesName, P, romBattle, romRecords, romWith, tell, type RomMon } from '../controller/rom-battle.ts';
import { BattleText, pages, type Who } from '../messages.ts';
import { createAiDex } from '../ai/dex.ts';
import { battleGaps, simData } from './dex.ts';

const unnumbered = (record: object): object => Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'sourceIndex'));
const nameOf = (m: Move) => m.id.slice('platinum:MOVE_'.length);

/** "X used Y!" of a move, on one line. */
const usedBy = (reg: Registries, move: string, who: Who, user: string) => pages(new BattleText(reg).moveUsed(reg.moves.get(move as Id)!, who, user), [])[0]!.replaceAll('\n', ' ');

/**
 * What three turns of a move say and leave of the battlers (its name, `~X` for a copy, as one: the end of a Korean name
 * picks the particle behind it). Its "used" line is left out:
 * the ROM writes some moves' their own way (U-Turn; French Wish, "fait un Voeu"; Italian writes out names it shortens).
 */
function turns(reg: Registries, move: string): string[] {
  const log = new CountingStubLog(() => {});
  const b = romBattle([{ species: 'SNORLAX', moves: [move], ability: 'IMMUNITY' }, { species: 'CHANSEY' }], [{ species: 'MACHAMP', moves: ['LEER', 'TACKLE'] }], { reg, wild: true, deps: { log, textSpeed: 4, options: { scene: false, style: 'set' } } });
  const said = tell(b);
  for (let i = 0; i < 3 && b.view().prompt?.kind === 'command'; i++) said.push(...tell(b, { kind: 'move', slot: 0 }));
  const id = move.includes(':') ? move : P(`MOVE_${move}`);
  const plain = (s: string) => s.replaceAll('~', '').replaceAll('\n', ' ');
  // Struggle's, too: the game's own stands in for a copy of it that has no PP left.
  const used = [id, P('MOVE_STRUGGLE')].map((m) => plain(usedBy(reg, m, 'Ally', speciesName('SNORLAX'))));
  const hp = b.view().battlers.map((x) => x?.hp);
  return [...said.map((s) => (used.includes(plain(s)) ? 'used' : plain(s))), JSON.stringify(hp), ...log.report().map((x) => x.key).filter((x) => !/^(anim|battle:moves):/.test(x))];
}

describe.skipIf(!ROM)('a mod in battle (OPENSINNOH_NDS_ROM)', () => {
  it('a copy of any move of the game battles as it does', () => {
    const { reg } = romRecords();
    const moves = [...reg.moves.values()].filter((m) => m.sourceIndex);
    const copies = romWith({ id: 'copy', registries: { moves: moves.map((m) => ({ ...unnumbered(m), id: `copy:MOVE_${nameOf(m)}X`, name: `~${m.name}` })) as never } });
    const differ = moves.filter((m) => JSON.stringify(turns(reg, nameOf(m))) !== JSON.stringify(turns(copies, `copy:MOVE_${nameOf(m)}X`))).map(nameOf);
    // A record a mod only rewords is still the game's move.
    const reworded = romWith({ id: 'reworded', patches: moves.map((m) => replace('moves', m.id, '/description', P('text/646/1'))) });
    const simMove = (r: Registries) => {
      const data = simData(r, new CountingStubLog(() => {}));
      const { moves: known } = data.createBattle('wild', 'singles', {}).dex;
      return (m: Move) => JSON.stringify(known.get(data.move(m.id)), (_key, value: unknown) => (typeof value === 'function' ? String(value) : value));
    };
    const [its, ours] = [simMove(reworded), simMove(reg)];
    for (const m of moves) expect(its(m), m.id).toBe(ours(m));
    // Wrap and Magma Storm: the trap's words are those of the first move with the effect (Bind, Whirlpool). Metronome has
    // the mod's moves to pick from too. Mimic and Sketch look for themselves in the user's moves, as the gaps say.
    expect(differ).toEqual(['WRAP', 'MIMIC', 'METRONOME', 'SKETCH', 'MAGMA_STORM']);
    expect(battleGaps(copies).map((g) => g.id)).toEqual(['copy:MOVE_MIMICX', 'copy:MOVE_SKETCHX']);
  }, 300_000);

  /** A mod with a type, move, ability, item and species of its own; `name` in its records' names, so two never read alike. */
  const glint = (id: string, name: string): Partial<PackData> & { id: string } => {
    const { reg } = romRecords();
    const own = (kind: string) => `${id}:${kind}_GLINT` as Id;
    const text = P('text/646/1');
    const species = unnumbered(reg.species.get(P('SPECIES_BUNEARY'))!);
    const sprites = unnumbered(reg.pokemonSprites.get(P('SPECIES_BUNEARY'))!);
    const item = unnumbered(reg.items.get(P('ITEM_LEFTOVERS'))!);
    const move = { type: own('TYPE'), category: 'special', power: 50, accuracy: 100, pp: 10, priority: 0, effectChance: 0, target: 'SINGLE_TARGET', flags: ['CAN_PROTECT'], contest: { effect: 0, type: 0 }, description: text };
    return {
      id,
      registries: {
        types: [{ id: own('TYPE'), name: `${name}TYPE`, matchups: [{ type: P('TYPE_NORMAL'), multiplier: 20, foresight: false }, { type: P('TYPE_STEEL'), multiplier: 0, foresight: false }] }],
        moves: [
          { id: own('MOVE'), name: `${name} Burn`, ...move, effect: P('BATTLE_EFFECT_BURN_HIT'), effectChance: 100 },
          { id: `${id}:MOVE_ODD`, name: `${name} Odd`, ...move, effect: `${id}:BATTLE_EFFECT_ODD` },
        ],
        abilities: [
          { id: own('ABILITY'), name: `${name} Float`, description: text, like: P('ABILITY_LEVITATE') },
          { id: `${id}:ABILITY_ODD`, name: `${name} Odd`, description: text },
        ],
        items: [{ ...item, id: own('ITEM'), name: `${name} Shard` }],
        species: [{ ...species, id: own('SPECIES'), name: `${name}mon`, eggSpecies: own('SPECIES'), evolutions: [], types: [own('TYPE'), own('TYPE')], abilities: [own('ABILITY'), null], learnset: [{ level: 1, move: own('MOVE') }] }],
        pokemonSprites: [{ ...sprites, id: own('SPECIES') }],
      } as never,
    };
  };
  const replace = (registry: string, id: Id, path: string, value: unknown): RecordPatch => ({ registry, id, operations: [{ op: 'replace', path, value: value as never }] });
  /** Changes the game's own: Normal hits Rock twice as hard, Tackle is special, Pound burns, Growl is Bark. */
  const changes = (): Partial<PackData> & { id: string } => ({
    id: 'changes',
    patches: [
      replace('types', P('TYPE_NORMAL'), '/matchups', [{ type: P('TYPE_ROCK'), multiplier: 20, foresight: false }]),
      replace('moves', P('MOVE_TACKLE'), '/category', 'special'),
      replace('moves', P('MOVE_POUND'), '/effect', P('BATTLE_EFFECT_BURN_HIT')),
      replace('moves', P('MOVE_POUND'), '/effectChance', 100),
      replace('moves', P('MOVE_GROWL'), '/name', 'Bark'),
    ],
  });
  const fight = (reg: Registries, own: RomMon[], foe: RomMon[], turns = 1) => {
    const lines: string[] = [];
    const b = romBattle(own, foe, { reg, deps: { log: new CountingStubLog((line) => lines.push(line)) } });
    const said = tell(b);
    for (let i = 0; i < turns && b.view().prompt?.kind === 'command'; i++) said.push(...tell(b, { kind: 'move', slot: 0 }));
    return { b, lines, text: said.join('\n').replaceAll('\n', ' ') };
  };

  it("the game's own records leave nothing out, and need no type chart of ours", () => {
    const { reg } = romRecords();
    expect(battleGaps(reg)).toEqual([]);
    expect(simData(reg, new CountingStubLog(() => {})).behaves.size).toBe(0);
  });

  it.each([['the player', false], ['the trainer', true]])("a mod's own species, move, ability, item and type: %s has them", (_who, foe) => {
    const reg = romWith(glint('glint', 'Glint'));
    const its: RomMon = { species: 'glint:SPECIES_GLINT', moves: ['glint:MOVE_GLINT'], ability: 'glint:ABILITY_GLINT', item: 'glint:ITEM_GLINT' };
    const digger: RomMon = { species: 'SNORLAX', moves: ['EARTHQUAKE'] };
    const { text, lines } = foe ? fight(reg, [digger], [its]) : fight(reg, [its], [digger]);
    expect(text).toContain(usedBy(reg, 'glint:MOVE_GLINT', foe ? 'Foe' : 'Ally', 'Glintmon'));
    expect(text).toMatch(new RegExp(`${line('ItsSuperEffective').source}.*${line('PokemonWasBurned', foe ? 'Ally' : 'Foe', [speciesName('SNORLAX')]).source}`));
    // Levitate by another name: Snorlax' Earthquake does nothing.
    expect(text).toMatch(/Glint Float/);
    expect(lines.some((l) => l.includes('battle:items:glint:ITEM_GLINT'))).toBe(true);
    expect(battleGaps(reg).map((g) => g.id).sort()).toEqual(['glint:ABILITY_ODD', 'glint:ITEM_GLINT', 'glint:MOVE_ODD']);
  });

  it("changes to the game's types and moves reach the battle and the trainer AI", () => {
    const { reg } = romRecords();
    const modded = romWith(changes());
    const hit = (r: Registries, move: string, target: string) => fight(r, [{ species: 'ALAKAZAM', moves: [move] }], [{ species: target }]);
    const lost = ({ b }: ReturnType<typeof fight>) => b.sim.p2.active[0]!.maxhp - b.sim.p2.active[0]!.hp;
    expect(hit(modded, 'TACKLE', 'GEODUDE').text).toMatch(line('ItsSuperEffective'));
    expect(hit(reg, 'TACKLE', 'GEODUDE').text).toMatch(line('ItsNotVeryEffective'));
    // Alakazam's Special Attack, not its Attack.
    expect(lost(hit(modded, 'TACKLE', 'TAUROS'))).toBeGreaterThan(lost(hit(reg, 'TACKLE', 'TAUROS')) * 1.4);
    expect(hit(modded, 'POUND', 'SNORLAX').text).toMatch(line('PokemonWasBurned', 'Foe'));
    expect(hit(modded, 'GROWL', 'SNORLAX').text).toContain(usedBy(modded, P('MOVE_GROWL'), 'Ally', speciesName('ALAKAZAM')));
    expect(battleGaps(modded)).toEqual([]);
    const ai = (r: Registries, id: string) => createAiDex(r).move(runningNumbers(r.moves).of(id as Id)!);
    expect([ai(reg, P('MOVE_TACKLE')).class, ai(modded, P('MOVE_TACKLE')).class]).toEqual([0, 1]);
    const own = romWith(glint('glint', 'Glint'));
    expect(ai(own, 'glint:MOVE_GLINT').effect).toBe(ai(reg, P('MOVE_EMBER')).effect);
    expect(ai(own, 'glint:MOVE_ODD').effect).toBe(ai(reg, P('MOVE_TACKLE')).effect);
  });

  it('two mods with records of the same names, and one that changes the game, together', () => {
    const reg = romWith(glint('glint', 'Glint'), glint('other', 'Other'), changes());
    const its = (id: string): RomMon => ({ species: `${id}:SPECIES_GLINT`, moves: [`${id}:MOVE_GLINT`], ability: `${id}:ABILITY_GLINT`, item: `${id}:ITEM_GLINT` });
    const { text } = fight(reg, [its('glint')], [its('other')], 2);
    expect(text).toContain(usedBy(reg, 'glint:MOVE_GLINT', 'Ally', 'Glintmon'));
    expect(text).toContain(usedBy(reg, 'other:MOVE_GLINT', 'Foe', 'Othermon'));
    expect(fight(reg, [{ species: 'ALAKAZAM', moves: ['TACKLE'] }], [{ species: 'GEODUDE' }]).text).toMatch(line('ItsSuperEffective'));
    const types = [...reg.types.values()].filter((t: PokemonType) => t.id.endsWith('GLINT'));
    expect(types).toHaveLength(2);
    // The numbers the battle uses are nowhere in the records.
    expect(types.every((t) => t.sourceIndex === undefined)).toBe(true);
  });

  it("a later game's records by their names there, from two mods at once", () => {
    const { reg } = romRecords();
    const later = (id: string, effectChance: number) => {
      const { moves, items, species } = glint(id, id).registries as unknown as Record<string, object[]>;
      return {
        id,
        registries: {
          moves: [{ ...moves![0], id: `${id}:MOVE_SCALD`, name: `${id} Scald`, type: P('TYPE_WATER'), effect: `${id}:BATTLE_EFFECT_SCALD`, effectChance }],
          items: [{ ...items![0], id: `${id}:ITEM_LEFTOVERS`, name: `${id} Food` }],
          species: [{ ...species![0], id: `${id}:SPECIES_SYLVEON`, name: `${id} Ribbon`, eggSpecies: `${id}:SPECIES_SYLVEON`, types: [P('TYPE_NORMAL'), P('TYPE_NORMAL')], abilities: [P('ABILITY_CUTE_CHARM'), null], learnset: [] }],
          pokemonSprites: [{ ...unnumbered(reg.pokemonSprites.get(P('SPECIES_BUNEARY'))!), id: `${id}:SPECIES_SYLVEON` }],
        },
      } as never;
    };
    const both = romWith(later('one', 100), later('two', 0));
    const mon = (id: string): RomMon => ({ species: `${id}:SPECIES_SYLVEON`, moves: [`${id}:MOVE_SCALD`], item: `${id}:ITEM_LEFTOVERS` });
    const { text, b } = fight(both, [mon('one')], [mon('two')], 2);
    expect(text.split(usedBy(both, 'one:MOVE_SCALD', 'Ally', 'one Ribbon'))[1]).toMatch(line('PokemonWasBurned', 'Foe', ['two Ribbon']));
    expect(text).toContain(usedBy(both, 'two:MOVE_SCALD', 'Foe', 'two Ribbon'));
    expect(text).toMatch(line('PokemonRestoredALittleHPUsingItsItem', 'Foe', [undefined, 'two Food']));
    expect(b.party[0]!.heldItem).toBe('one:ITEM_LEFTOVERS');
    expect(battleGaps(both)).toEqual([]);
  });
});
