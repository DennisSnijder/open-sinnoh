/** A draw on the fixture pack (no ROM; decomp BattleSystem_HandleResult): both sides' last faint at once. All but the result is a loss. */
import { describe, expect, it } from 'vitest';
import type { BattleSetup, Registries } from '@opensinnoh/contracts';
import { battle, configure, f, mon, registries, untilPrompt } from './parity-fixture.ts';

function selfDestruct(setup: Partial<BattleSetup>, reg: Registries) {
  const b = battle([mon('PIKACHU', 50, 'SELF_DESTRUCT')], setup, reg);
  const foe = mon('SNORLAX', 50, 'SPLASH');
  foe.hp = 1;
  configure(b, 1, foe);
  (b as unknown as { money: number }).money = 3000;
  let music = 0;
  b.victory = () => void music++;
  untilPrompt(b);
  b.choose({ kind: 'move', slot: 0 });
  return { messages: untilPrompt(b), result: b.done()!, music, foes: b.view().battlers.filter((x) => x.side === 'enemy') };
}

const camper = registries.trainers.get(f('TRAINER_CAMPER'))!;
const alone: Registries = { ...registries, trainers: new Map([[camper.id, { ...camper, party: camper.party.slice(0, 1) }]]) };
/** A battle string's first words, without its slots. */
const words = (name: string) => registries.texts.get(f(`BattleStrings_Text_${name}`))!.text.split(/\{[^}]*\}|\n/).find((x) => x.trim())!.trim();

describe('a draw', () => {
  it.each([
    ['wild', {}, 'PlayerDroppedMoneyInPanic'],
    ['trainer', { kind: 'trainer', trainers: [camper.id], wild: [] }, 'PlayerPaidOutMoneyToTheWinner'],
  ] as [string, Partial<BattleSetup>, string][])('of a %s battle costs money and blacks out, the scripts read a draw', (_, setup, paid) => {
    const { messages, result, music } = selfDestruct(setup, alone);
    expect(result.outcome).toBe('draw');
    expect(result.money).toBeLessThan(3000);
    for (const name of ['PlayerIsOutOfUsablePokemon', paid, 'PlayerBlackedOut']) expect(messages.join(' '), name).toContain(words(name));
    expect(music).toBe(0);
  });

  it("in the Frontier has the trainer's win line, with no money lost", () => {
    // Trainer 0's three lines: before the battle, its win, its defeat.
    const said = ['Ready?', 'I stand!', 'I fall!'].map((text, i) => ({ id: f(`Text_Vera_${i}`), text }));
    const bank = { id: f('TEXT_BANK_VERA'), messages: said.map((t) => t.id) };
    const record = [...registries.newGame.values()][0]!;
    const reg = {
      ...registries,
      newGame: new Map([[record.id, { ...record, frontier: { trainerMessages: bank.id } }]]),
      texts: new Map([...registries.texts, ...said.map((t) => [t.id, t] as const)]),
      textBanks: new Map([...registries.textBanks, [bank.id, bank] as const]),
    } as unknown as Registries;
    const vera = { id: 0, name: 'Vera', class: f('TRAINER_CLASS_HIKER'), className: f('Text_Class_Hiker'), party: [mon('SNORLAX', 50, 'SPLASH')] };
    const { result, messages, foes } = selfDestruct({ kind: 'trainer', trainers: [], wild: [], frontier: { facility: 'tower', party: [mon('PIKACHU', 50, 'SELF_DESTRUCT')], trainers: [vera] } }, reg);
    expect([result.outcome, result.money, foes[0]!.visible, messages.at(-1)]).toEqual(['draw', 3000, false, 'I stand!']);
  });
});
