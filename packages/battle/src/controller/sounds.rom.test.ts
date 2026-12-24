/** What a battle plays beside its animations, and when (OPENSINNOH_NDS_ROM; decomp battle_display.c, battle_script.c). */
import { describe, expect, it } from 'vitest';
import type { Battle, BattleChoice, BattleDeps } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { P, type RomMon, romBattle, romRecords, tell } from './rom-battle.ts';
import { SE } from './sounds.ts';

/** `SE`'s names by number. */
const NAMES = new Map<number, string>(Object.entries(SE).flatMap(([k, v]) => (typeof v === 'number' ? [[v, k] as [number, string]] : v.map((n, i): [number, string] => [n, `${k} ${i + 1}`]))));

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
    engineSe: (n, pan) => put(NAMES.get(n) ?? String(n), pan),
    stopEngineSe: (n) => put(`${NAMES.get(n)} stops`),
  };
  const b = romBattle(own, foe, { ...o, deps: { ...o.deps, sound } });
  /** The sounds until the next prompt, after `choice`. */
  const next = (choice?: BattleChoice, each?: () => void) => {
    heard.length = 0;
    tell(b, choice, each);
    return [...heard];
  };
  return { b, heard, next };
}
const what = (h: Heard[]) => h.map((x) => x.what);
const cries = (h: Heard[]) => h.filter((x) => / (normal|pinch|faint)$/.test(x.what));

describe.skipIf(!ROM)('cries in battle (OPENSINNOH_NDS_ROM)', () => {
  it('a wild Pokémon cries in place, then the one sent out, each from its side', () => {
    const { next } = listen([{ species: 'BIDOOF' }], [{ species: 'STARLY' }], { wild: true });
    expect(cries(next()).map((h) => [h.what, h.pan])).toEqual([['STARLY normal', 117], ['BIDOOF normal', -117]]);
  });

  it('one that is hurt or has a condition cries in pain', () => {
    for (const mon of [{ species: 'BIDOOF', hp: 20 }, { species: 'BIDOOF', status: 'burn' as const }]) {
      const { next } = listen([mon], [{ species: 'STARLY' }], { wild: true });
      expect(what(cries(next())), JSON.stringify(mon)).toEqual(['STARLY normal', 'BIDOOF pinch']);
    }
  });

  it("the cry waits its picture's delay", () => {
    const { reg } = romRecords();
    const at = (species: string) => {
      const { next } = listen([{ species: 'BIDOOF' }], [{ species }], { wild: true });
      return cries(next())[0]!.tick;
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

describe.skipIf(!ROM)('battle sounds (OPENSINNOH_NDS_ROM)', () => {
  it.each([
    ['BIDOOF', 'hit'],
    ['GYARADOS', 'hitStrong'],
    ['BUDEW', 'hitWeak'],
  ])('a Thunderbolt on %s: %s, from its side', (species, sound) => {
    const { next } = listen([{ species: 'BIDOOF', moves: ['THUNDERBOLT'], level: 5 }], [{ species, level: 80 }], { wild: true });
    next();
    const heard = next({ kind: 'move', slot: 0 });
    expect(heard.filter((h) => h.what.startsWith('hit')).map((h) => [h.what, h.pan])).toEqual([[sound, 117]]);
  });

  it('every hit of a multi-hit move sounds as effective as the move', () => {
    const { next } = listen([{ species: 'BIDOOF', moves: ['DOUBLE_KICK'], level: 5 }], [{ species: 'SNORLAX', level: 80 }], { wild: true });
    next();
    expect(what(next({ kind: 'move', slot: 0 })).filter((x) => x.startsWith('hit'))).toEqual(['hitStrong', 'hitStrong']);
  });

  it('a win: the fall, the music, the Exp. bar until it is full, the level-up', () => {
    const { next } = listen([{ species: 'BIDOOF', moves: ['CLOSE_COMBAT'], level: 7 }], [{ species: 'CHANSEY', level: 5 }], { wild: true });
    next();
    const heard = what(next({ kind: 'move', slot: 0 }));
    expect(heard.slice(heard.indexOf('CHANSEY faint'), heard.indexOf('levelUp') + 1)).toEqual(['CHANSEY faint', 'faint', 'victory', 'exp', 'exp stops', 'levelUp']);
  });

  it('a ball: thrown, on the Pokémon, down in four bounces, each rock, shut', () => {
    const { next } = listen([{ species: 'BIDOOF' }], [{ species: 'STARLY', level: 5 }], { wild: true, deps: { bag: { balls: [{ item: P('ITEM_MASTER_BALL'), count: 1 }] } } });
    next();
    const heard = what(next({ kind: 'item', item: P('ITEM_MASTER_BALL') }));
    expect(heard).toEqual(['decide', 'throw', 'ballHit', 'bounce 1', 'bounce 1', 'bounce 2', 'bounce 3', 'bounce 4', 'ballRock', 'ballRock', 'ballRock', 'caught', 'victory']);
  });

  it("a ball at a trainer's Pokémon is knocked away", () => {
    const { b, next } = listen([{ species: 'BIDOOF' }], [{ species: 'STARLY', level: 5 }], { deps: { bag: { balls: [{ item: P('ITEM_POKE_BALL'), count: 1 }] } } });
    next();
    const xs: number[] = [];
    const heard = next({ kind: 'item', item: P('ITEM_POKE_BALL') }, () => {
      const ball = b.view().ball;
      if (ball) xs.push(ball.x);
    });
    expect(what(heard).slice(0, 3)).toEqual(['decide', 'throw', 'bounce 1']);
    expect([Math.max(...xs), xs.at(-1)]).toEqual([192, 60]);
  });

  it('a Pokémon called back shrinks into its ball, on either side, and its healthbox slides out', () => {
    // The AI calls its Pokémon back before Perish Song's count runs out.
    const { b, next } = listen([{ species: 'BIDOOF', moves: ['PERISH_SONG', 'SPLASH'] }, { species: 'SHUCKLE' }], [{ species: 'STARLY' }, { species: 'SHINX' }]);
    next();
    const seen = new Set<string>();
    const each = () => {
      for (const v of b.view().battlers) {
        const boxes = v.healthbox.dx && !v.visible;
        if (v.scale < 1 && v.scale > 0) seen.add(`${v.name} small`);
        if (boxes && seen.has(`${v.name} small`)) seen.add(`${v.name} out`);
      }
    };
    next({ kind: 'move', slot: 0 }, each);
    for (let turn = 0; turn < 3 && b.view().battlers[1]!.species === P('SPECIES_STARLY'); turn++) next({ kind: 'move', slot: 1 }, each);
    expect([...seen].filter((x) => !x.startsWith('SHINX'))).toEqual(['STARLY small', 'STARLY out']);
    next({ kind: 'switch', slot: 1 }, each);
    expect(seen.has('BIDOOF out')).toBe(true);
  });

  it('U-turn and Baton Pass leave without the ball, and nobody is asked to switch', () => {
    const { b } = listen([{ species: 'BIDOOF', moves: ['SPLASH'] }], [{ species: 'STARLY', moves: ['U_TURN'] }, { species: 'SHINX', moves: ['BATON_PASS'] }]);
    tell(b);
    const { reg, text } = romRecords();
    const name = (species: string) => reg.species.get(P(`SPECIES_${species}`))!.name;
    // The line but for the trainer's name.
    const back = (species: string) => text.get('PokemonWentBackToTrainer', [name(species), '\0'], 'Foe').split('\0')[0]!;
    // Each move is told, then the Pokémon is gone before the next is sent out: the command card is the next prompt.
    expect(tell(b, { kind: 'move', slot: 0 }).some((m) => m.startsWith(back('STARLY')))).toBe(true);
    expect([b.view().prompt?.kind, b.view().battlers[1]!.species]).toEqual(['command', P('SPECIES_SHINX')]);
    expect(tell(b, { kind: 'move', slot: 0 }).some((m) => m.startsWith(back('SHINX')))).toBe(false);
    expect([b.view().prompt?.kind, b.view().battlers[1]!.species]).toEqual(['command', P('SPECIES_STARLY')]);
  });

  it('the card: it slides in, the cursor moves, a button is pressed; running away', () => {
    const { b, heard, next } = listen([{ species: 'RAYQUAZA' }], [{ species: 'STARLY', level: 5 }], { wild: true });
    expect(what(next()).at(-1)).toBe('cardIn');
    heard.length = 0;
    for (const button of ['down', 'a'] as const) b.step({ held: [], pressed: [button], touch: null });
    expect(what(heard)).toEqual(['confirm', 'decide', 'escape']);
  });
});
