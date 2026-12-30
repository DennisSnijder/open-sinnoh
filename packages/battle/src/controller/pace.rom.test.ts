/**
 * The battle's waits on the real ROM (OPENSINNOH_NDS_ROM), a tick a DS frame, with nothing pressed: how long a message
 * stays before what follows it (the battle scripts' WaitButtonABTime) and when the healthboxes come (their WaitTime).
 */
import { describe, expect, it } from 'vitest';
import { newGameRecord, type BattleChoice, type BattleView, type InputFrame } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { idle } from './idle.ts';
import { line, P, romBattle, romMon, romRecords, textLine, usedLine, type RomBattle, type RomMon } from './rom-battle.ts';

type Frame = Pick<BattleView, 'battlers' | 'message' | 'prompt' | 'transition' | 'ball' | 'enemyTrainer' | 'enemyTrainer2' | 'fade'> & { text: string };

/** What every tick shows from `choice` (none: the battle's start) to the next prompt or the end. */
function film(b: RomBattle, choice?: BattleChoice, input: (b: RomBattle) => InputFrame = idle): Frame[] {
  const frames: Frame[] = [];
  if (choice) b.choose(choice);
  for (let t = 0; t < 20_000; t++) {
    b.step(input(b));
    if (b.done()) return frames;
    const v = structuredClone(b.view());
    frames.push({ battlers: v.battlers, message: v.message, prompt: v.prompt, transition: v.transition, ball: v.ball, enemyTrainer: v.enemyTrainer, enemyTrainer2: v.enemyTrainer2, fade: v.fade, text: (v.message?.text ?? '').replace(/\s+/g, ' ') });
    if (v.prompt) return frames;
  }
  throw new Error('the battle never came to a prompt');
}

/** The tick a line like `words` is whole, and the tick of the next one's first letter (or of nothing more). */
const whole = (f: Frame[], words: RegExp, from = 0) => found(f.findIndex((x, i) => i >= from && !!x.message?.done && words.test(x.text)), String(words));
const over = (f: Frame[], words: RegExp) => {
  const at = whole(f, words);
  return found(f.findIndex((x, i) => i > at && x.message?.text !== f[at]!.message!.text), `after ${words}`);
};
function found(i: number, what: string): number {
  if (i < 0) throw new Error(`never shown: ${what}`);
  return i;
}
/** Ticks a whole line stays before the next begins. */
const held = (f: Frame[], words: RegExp) => over(f, words) - whole(f, words) - 1;
/** The first tick at or after `from` a battler's healthbox is on screen. */
const box = (f: Frame[], battler: number, from = 0) => found(f.findIndex((x, i) => i >= from && x.battlers[battler]!.healthbox.visible), `healthbox ${battler}`);
/** The first tick of the scene, after the cut-in. */
const scene = (f: Frame[]) => f.findIndex((x) => !x.transition);

/** The first tick of the line like `words`. */
function begins(f: Frame[], words: RegExp): number {
  const at = whole(f, words);
  let i = at;
  while (i > 0 && f[i - 1]!.message && f[i - 1]!.message!.text && f[at]!.message!.text.startsWith(f[i - 1]!.message!.text)) i--;
  return i;
}
/** The first tick after `from` at which `is` holds. */
const next = (f: Frame[], from: number, is: (x: Frame, before: Frame) => boolean) => found(f.findIndex((x, i) => i > from && is(x, f[i - 1]!)), 'what follows');

const SPLASH: BattleChoice = { kind: 'move', slot: 0 };
const turn = (own: RomMon, foe: RomMon, o: Parameters<typeof romBattle>[2] = {}) => {
  const b = romBattle([own], [foe], { wild: true, ...o });
  film(b);
  return film(b, SPLASH);
};
const SNORLAX = { species: 'SNORLAX' };

describe.skipIf(!ROM)('the pace of a turn (OPENSINNOH_NDS_ROM)', () => {
  it('a line stays 30 ticks', () => {
    const f = turn({ ...SNORLAX, moves: ['THUNDER_WAVE'] }, { species: 'GEODUDE' });
    expect([held(f, usedLine('THUNDER_WAVE', 'Ally')), held(f, line('ItDoesntAffectPokemon', 'Wild'))]).toEqual([30, 30]);
  });

  it('how effective a hit was comes 15 ticks after its bar', () => {
    const f = turn({ species: 'SQUIRTLE', moves: ['WATER_GUN'], level: 10 }, { species: 'GEODUDE' });
    const from = begins(f, line('ItsSuperEffective'));
    const bar = f.map((x, i) => i < from && x.battlers[1]!.hp !== f[i - 1]?.battlers[1]!.hp).lastIndexOf(true);
    expect(from - bar - 1).toBe(15);
  });

  it.each([['VAPOREON', 'WATER_GUN'], ['LOUDRED', 'GROWL']])("%s's ability speaks 15 ticks after the move it takes in or keeps off", (species, move) => {
    const f = turn({ ...SNORLAX, moves: [move] }, { species });
    const at = whole(f, usedLine(move, 'Ally'));
    // At full HP the line comes with no bar before it.
    expect(next(f, at, (x) => x.message?.text !== f[at]!.message!.text) - at - 1).toBe(15);
  });

  it('with the battle scene off the hit follows "X used Y!" at once', () => {
    const f = turn({ ...SNORLAX, moves: ['TACKLE'] }, { species: 'SHUCKLE' }, { deps: { options: { scene: false, style: 'shift' } } });
    const at = whole(f, usedLine('TACKLE', 'Ally'));
    expect(next(f, at, (x) => !x.battlers[1]!.visible) - at).toBe(1);
  });

  it("a trainer's item, an order ignored: 15 ticks before the line", () => {
    const item = turn(SNORLAX, { species: 'STARLY' }, { wild: false, trainer: { items: [P('ITEM_X_ATTACK')] } });
    expect(begins(item, line('TrUsedOneItem', undefined, [undefined, undefined, romRecords().reg.items.get(P('ITEM_X_ATTACK'))!.name]))).toBe(15);
    for (let seed = 1; ; seed++) {
      const f = turn({ ...SNORLAX, moves: ['SWORDS_DANCE'], otId: 99 }, { species: 'SHUCKLE', level: 1 }, { deps: { badges: 0, seed } });
      if (!f.some((x) => line('PokemonIsLoafingAround').test(x.text))) continue;
      expect(begins(f, line('PokemonIsLoafingAround'))).toBe(15);
      break;
    }
  });

  it('a fainted Pokémon’s healthbox slides out beside the line, 24 px a tick', () => {
    const f = turn({ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, { species: 'PIKACHU', level: 5 });
    const from = begins(f, line('PokemonFainted', 'Wild'));
    expect(f.slice(from, from + 7).map((x) => x.battlers[1]!.healthbox.dx)).toEqual([-24, -48, -72, -96, -120, -144, -160]);
    expect(f[from + 6]!.battlers[1]!.healthbox.visible).toBe(false);
  });

  it('the experience bar starts 7 ticks after its line, whatever is pressed', () => {
    const A: InputFrame = { held: ['a'], pressed: ['a'], touch: null };
    const b = romBattle([{ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 70 }], [{ species: 'BLISSEY', level: 50 }], { wild: true });
    film(b);
    const f = film(b, SPLASH, () => A);
    const at = whole(f, line('PokemonGainedExpPoints'));
    // One more when the line's last letter comes in a tick's second render call: two letters a tick, and each language has its own line.
    expect([7, 8]).toContain(next(f, at, (x, before) => x.battlers[0]!.exp!.into !== before.battlers[0]!.exp!.into) - at - 1);
  });

  it("the battle's last lines: 15 ticks after the victory, 60 after the trainer's words and the prize", () => {
    const f = turn({ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, { species: 'PIKACHU', level: 5 }, { wild: false });
    const beaten = [...romRecords().reg.trainers.values()].find((t) => t.party.length && !t.items.length)!;
    const at = whole(f, line('PlayerDefeatedTr'));
    expect(next(f, at, (x) => x.enemyTrainer !== null) - at - 1).toBe(15);
    expect(held(f, textLine(beaten.messages['defeat']!))).toBe(60);
    // The prize's text ends with a {clear}, which runs on by itself after 100 render calls (50 ticks) and one.
    const prize = whole(f, line('PlayerGotMoneyForWinning'));
    expect(next(f, prize, (x) => x.fade > 0) - prize - 1).toBe(51 + 60);
  });

  it('a hit blinks 17 ticks: gone and back three times', () => {
    const f = turn({ ...SNORLAX, moves: ['TACKLE'] }, { species: 'SHUCKLE' }, { deps: { options: { scene: false, style: 'shift' } } });
    const at = next(f, whole(f, usedLine('TACKLE', 'Ally')), (x) => !x.battlers[1]!.visible);
    expect(f.slice(at, at + 17).map((x) => (x.battlers[1]!.visible ? '#' : '.')).join('')).toBe('...###...###...##');
    expect(f[at + 16]!.battlers[1]!.hp).toBe(f[at]!.battlers[1]!.hp);
  });

  it('two beaten trainers speak in turn at one place, 5 px a tick to it and from it', () => {
    const second = [...romRecords().reg.trainers.values()].find((t) => t.party.length === 1 && !t.double && t.party[0]!.level < 20 && t.party[0]!.species === P('SPECIES_BIDOOF'))!;
    const b = romBattle([{ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, { species: 'STARAPTOR' }], [{ species: 'PIKACHU', level: 5 }], { setup: { topology: 'trainer-pair', trainers: [P('TRAINER_TEST'), second.id] } });
    film(b);
    const f: Frame[] = [];
    while (!b.done()) f.push(...film(b, SPLASH));
    const from = whole(f, line('PlayerBeatTr1AndTr2', undefined, [], -1));
    // Counted from DS x 216, where the first of two stands as the battle begins.
    const xs = f.slice(from).filter((x) => x.enemyTrainer).map((x) => 216 + x.enemyTrainer!.dx);
    const into = [...Array.from({ length: 22 }, (_, i) => 331 - 5 * i), 224];
    expect(xs.slice(0, 23)).toEqual(into);
    const leaves = xs.findIndex((x, i) => i > 23 && x !== 224);
    expect(xs.slice(leaves, leaves + 15)).toEqual(Array.from({ length: 15 }, (_, i) => 229 + 5 * i));
    expect(xs.slice(leaves + 15, leaves + 38)).toEqual(into);
    expect(new Set(xs.slice(leaves + 38))).toEqual(new Set([224]));
    expect(f.slice(from).every((x) => !x.enemyTrainer2)).toBe(true);
  });

  it("a Frontier trainer's words after its win: 30 ticks and 30 more, a button for each", () => {
    /** Ticks from the whole line to the fade, with A pressed at these ticks after it. */
    const stays = (...presses: number[]) => {
      const { reg } = romRecords();
      const [known] = [...reg.trainers.values()].filter((t) => reg.trainerSprites.has(t.class));
      // One whose line has no page of its own to turn (a {clear} runs on by a press too).
      const lines = reg.textBanks.get(newGameRecord(reg).frontier!.trainerMessages)!.messages;
      const id = lines.findIndex((l, i) => i % 3 === 1 && /^[^{\f\r]+$/.test(reg.texts.get(l!)?.text ?? '{'));
      const trainer = { id: (id - 1) / 3, name: 'Vera', class: known!.class, className: known!.className, party: [romMon({ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 })] };
      const b = romBattle([SNORLAX], [], { setup: { trainers: [], frontier: { facility: 'tower', party: [romMon({ species: 'PIKACHU', level: 5 })], trainers: [trainer] } } });
      film(b);
      let since = 0;
      const f = film(b, SPLASH, () => {
        const v = b.view();
        since = v.enemyTrainer?.dx === 32 && v.message?.done ? since + 1 : 0;
        return presses.includes(since) ? { held: ['a'], pressed: ['a'], touch: null } : idle(b);
      });
      const line = next(f, next(f, 0, (x) => x.enemyTrainer?.dx === 32), (x, before) => !!x.message?.done && !before.message?.done);
      return next(f, line, (x) => x.fade > 0) - line - 1;
    };
    const all = stays();
    expect(all).toBe(61);
    expect(stays(5)).toBeGreaterThanOrEqual(30);
    expect(stays(5)).toBeLessThan(all - 20);
    expect(stays(5, 9)).toBeLessThan(12);
  });

  it('"used one Poké Ball!" and a question are followed at once', () => {
    const b = romBattle([SNORLAX, SNORLAX], [{ species: 'PIDGEY', level: 50 }], { wild: true, deps: { bag: { pokeballs: [{ item: P('ITEM_POKE_BALL'), count: 1 }] } } });
    film(b);
    const ball = film(b, { kind: 'item', item: P('ITEM_POKE_BALL') });
    const at = whole(ball, line('PlayerUsedOneItem'));
    expect(next(ball, at, (x) => x.ball !== null) - at).toBe(1);
    const t = romBattle([{ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, SNORLAX], [{ species: 'PIKACHU', level: 5 }, { species: 'PIKACHU', level: 5 }]);
    film(t);
    const shift = film(t, SPLASH);
    expect(shift.at(-1)!.prompt!.kind).toBe('shift');
    expect(shift.length - 1 - whole(shift, line('WillYouSwitchYourPokemon', undefined, [], -1))).toBe(1);
  });
});

describe.skipIf(!ROM)('the pace of the send-outs (OPENSINNOH_NDS_ROM)', () => {
  const start = (o: Parameters<typeof romBattle>[2], own: RomMon[] = [{ ...SNORLAX, otId: 99 }], foe: RomMon[] = [{ species: 'STARLY' }]) => film(romBattle(own, foe, o));

  it("a wild Pokémon's healthbox comes 122 ticks into the scene, its line once it stands; the throw waits for the line", () => {
    const f = start({ wild: true });
    const at = box(f, 1);
    expect(at - scene(f)).toBe(122);
    expect(f.slice(at, at + 7).map((x) => x.battlers[1]!.healthbox.dx)).toEqual([-136, -112, -88, -64, -40, -16, 0]);
    expect(begins(f, line('AWildPokemonAppeared'))).toBe(at + 7);
    const thrown = whole(f, line('GoPokemon'));
    expect(box(f, 0) - thrown).toBe(97);
    // The commands follow at once (this one is not shiny, and had moved before its healthbox came).
    expect(f.length - 1 - box(f, 0)).toBe(7);
  });

  it('a trainer: the challenge 96 ticks into the scene, the healthboxes 112 and 96 ticks after the send-outs begin', () => {
    const f = start({});
    expect(begins(f, line('YouAreChallengedByTr')) - scene(f)).toBe(96);
    expect(box(f, 1) - begins(f, line('TrSentOutPokemon'))).toBe(112);
    expect(box(f, 0) - begins(f, line('GoPokemon'))).toBe(96);
  });

  it('a double: the second of a pair comes out 12 ticks after the first, its healthbox 4', () => {
    const f = start({ double: true }, [SNORLAX, { species: 'STARAVIA' }], [{ species: 'STARLY' }, { species: 'BIDOOF' }]);
    const out = (battler: number) => next(f, begins(f, battler & 1 ? line('TrSentOutPokemon1AndPokemon2') : line('GoPokemon1AndPokemon2')), (x) => x.battlers[battler]!.visible);
    expect([out(3) - out(1), out(2) - out(0)]).toEqual([12, 12]);
    expect([box(f, 3) - box(f, 1), box(f, 2) - box(f, 0)]).toEqual([4, 4]);
  });

  it('later on, the healthbox comes 72 ticks after the ball opens', () => {
    const b = romBattle([SNORLAX, { species: 'STARAVIA' }], [{ species: 'SHUCKLE' }], { wild: true });
    film(b);
    const f = film(b, { kind: 'switch', slot: 1 });
    const out = next(f, whole(f, line('GoPokemon')), (x) => x.battlers[0]!.visible);
    expect(box(f, 0, out) - out).toBe(72);
  });
});
