/** What a battle plays beside its animations, and when (OPENSINNOH_NDS_ROM; decomp battle_display.c, battle_script.c). */
import { describe, expect, it } from 'vitest';
import type { Battle, BattleChoice, BattleDeps } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { P, type RomMon, romBattle, romRecords, tell } from './rom-battle.ts';

type Heard = { tick: number; what: string; pan: number };

/** A battle whose sounds are written down; a cry plays for `cry` ticks. */
function listen(own: RomMon[], foe: RomMon[], o: Parameters<typeof romBattle>[2] = {}, cry = 0) {
  const heard: Heard[] = [];
  let until = 0;
  const now = () => (b as Battle | undefined)?.view().tick ?? 0;
  const put = (what: string, pan = 0) => void heard.push({ tick: now(), what, pan });
  const sound: BattleDeps['sound'] = {
    victory: () => put('victory'),
    cry: (species, _form, mod, pan) => {
      put(`${species.split('_').pop()} ${mod}`, pan);
      until = now() + cry;
    },
    cryPlaying: () => now() < until,
  };
  const b = romBattle(own, foe, { ...o, deps: { ...o.deps, sound } });
  /** The sounds until the next prompt, after `choice`. */
  const next = (choice?: BattleChoice, each?: () => void) => {
    heard.length = 0;
    tell(b, choice, each);
    return [...heard];
  };
  return { b, next };
}
const what = (h: Heard[]) => h.map((x) => x.what);

describe.skipIf(!ROM)('cries in battle (OPENSINNOH_NDS_ROM)', () => {
  it('a wild Pokémon cries in place, then the one sent out, each from its side', () => {
    const { next } = listen([{ species: 'BIDOOF' }], [{ species: 'STARLY' }], { wild: true });
    expect(next().map((h) => [h.what, h.pan])).toEqual([['STARLY normal', 117], ['BIDOOF normal', -117]]);
  });

  it('one that is hurt or has a condition cries in pain', () => {
    for (const mon of [{ species: 'BIDOOF', hp: 20 }, { species: 'BIDOOF', status: 'burn' as const }]) {
      const { next } = listen([mon], [{ species: 'STARLY' }], { wild: true });
      expect(what(next()), JSON.stringify(mon)).toEqual(['STARLY normal', 'BIDOOF pinch']);
    }
  });

  it("the cry waits its picture's delay", () => {
    const { reg } = romRecords();
    const at = (species: string) => {
      const { next } = listen([{ species: 'BIDOOF' }], [{ species }], { wild: true });
      return next()[0]!.tick;
    };
    const late = [...reg.pokemonSprites].find(([id, s]) => (s.front.cryDelay ?? 0) > 5 && reg.species.get(id)?.name)![0].split('SPECIES_')[1]!;
    const delay = (s: string) => reg.pokemonSprites.get(P(`SPECIES_${s}`))!.front.cryDelay ?? 0;
    expect(at(late) - at('STARLY')).toBe(delay(late) - delay('STARLY'));
  });

  it('a fainting Pokémon cries to the end before it sinks', () => {
    const { b, next } = listen([{ species: 'STARAPTOR', moves: ['AERIAL_ACE'], level: 80 }], [{ species: 'STARLY', level: 5 }], { wild: true }, 40);
    next();
    let sinks = 0;
    const heard = next({ kind: 'move', slot: 0 }, () => {
      const v = b.view();
      if (!sinks && v.battlers.some((x) => x.dy > 0)) sinks = v.tick;
    });
    const cry = heard.find((h) => h.what === 'STARLY faint')!;
    expect(cry.pan).toBe(117);
    expect(sinks - cry.tick).toBeGreaterThanOrEqual(40);
  });
});
