/**
 * The battle controller on the fixture pack's original creatures (no ROM): a whole wild battle through
 * the sim, determinism, running (with the hidden pass turn), exp and EVs, the move-learn prompt, and the
 * formulas against values worked out from the decomp.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPokemon, readPackFolder, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, HGSS_PLAYER_CLASSES, type Battle, type BattleDeps, type BattleSetup, type BattleView, type InputFrame } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { barColor, canEscape, ppColor, createBattle, gaugeCells, gaugeFrame, pages } from './index.ts';
import { idle } from './controller/idle.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const registries = loadGamePacks([readPackFolder(read, 'packs/fixture')]).registries;
const dex = dexOf(registries);
const f = (n: string) => `fixture:${n}` as Id;

function mon(species: string, level: number, o: { moves?: string[]; exp?: number } = {}): Pokemon {
  const m = createPokemon(dex, { species: f(species), level, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB'), ...(o.moves ? { moves: o.moves.map(f) } : {}) });
  if (o.exp !== undefined) m.exp = o.exp;
  return m;
}

function battle(party: Pokemon[], wild: { species: string; level: number }, seed: number, log = new CountingStubLog(() => {}), more: Partial<BattleDeps> = {}): Battle {
  const setup: BattleSetup = { kind: 'wild', trainers: [], wild: [{ species: f(wild.species), level: wild.level }], background: null, terrain: null, time: 'day' };
  return createBattle(setup, {
    registries,
    party,
    bag: {},
    pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false },
    met: { zone: null, date: null },
    player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' },
    money: 3000,
    badges: 0,
    caught: [],
    seed,
    textSpeed: 4,
    log,
    ...more,
  });
}

/** Ticks until a prompt waits or the battle is over; the finished messages on the way. */
function until(b: Battle, max = 5000): { messages: string[]; view: BattleView } {
  const messages: string[] = [];
  let last = '';
  for (let i = 0; i < max; i++) {
    b.step(idle(b));
    const v = b.view();
    if (v.message?.done && v.message.text !== last) messages.push((last = v.message.text));
    if (v.prompt || b.done()) return { messages, view: v };
  }
  throw new Error(`no prompt in ${max} ticks`);
}

function fight(b: Battle, slot = 0): string[] {
  const all: string[] = [];
  for (let turn = 0; turn < 50; turn++) {
    const { messages, view } = until(b);
    all.push(...messages);
    if (b.done()) return all;
    if (view.prompt?.kind !== 'command') throw new Error(`unexpected prompt ${view.prompt?.kind}`);
    b.choose({ kind: 'move', slot });
  }
  throw new Error('the battle did not end');
}

describe('wild battle (fixture pack)', () => {
  it('runs a whole battle: intro, turns, faint, exp and EVs, and returns the party', () => {
    const lead = mon('SPECIES_MOSSLET', 8);
    const exp = lead.exp;
    const b = battle([lead], { species: 'SPECIES_SKYLET', level: 3 }, 7);
    const messages = fight(b);
    expect(messages.slice(0, 3)).toEqual(['A wild Skylet leaps out!', 'Your turn, Mosslet!', 'What should Mosslet try?']);
    expect(messages).toContain('Mosslet tries\nBop!');
    expect(messages).toContain('The wild Skylet is out!');
    const r = b.done()!;
    expect(r.outcome).toBe('won');
    expect(r.turns).toBeGreaterThan(0);
    const after = r.party[0]!;
    // Skylet: base exp from the fixture, foe level 3, one participant (decomp BtlCmd_CalcExpGain).
    const gained = Math.floor((dex.species(f('SPECIES_SKYLET')).baseExp * 3) / 7);
    expect(after.exp).toBe(exp + gained);
    expect(messages).toContain(`Mosslet earned\n${gained} experience!`);
    expect(after.evs).toEqual(dex.species(f('SPECIES_SKYLET')).evYield);
    expect(after.pp[0]).toBeLessThan(dex.move(f('MOVE_BOP')).pp);
    expect(after.hp).toBeLessThanOrEqual(after.stats.hp);
  });

  it('plays the victory music once, with the first exp after the wild foe faints (decomp SEQ_GET_EXP_START)', () => {
    const events: string[] = [];
    const b = battle([mon('SPECIES_MOSSLET', 8)], { species: 'SPECIES_SKYLET', level: 3 }, 7, undefined, { sound: { victory: () => void events.push('victory') } });
    for (let i = 0; i < 5000 && !b.done(); i++) {
      b.step(idle(b));
      const v = b.view();
      if (v.message?.done && /experience/.test(v.message.text) && !events.includes('exp')) events.push('exp');
      if (v.prompt?.kind === 'command') b.choose({ kind: 'move', slot: 0 });
    }
    expect(events).toEqual(['victory', 'exp']);
  });

  it('is deterministic: the same seed and choices give the same battle, tick for tick', () => {
    const play = (seed: number) => {
      const b = battle([mon('SPECIES_MOSSLET', 8)], { species: 'SPECIES_BURROWBIT', level: 4 }, seed);
      const views: string[] = [];
      for (let turn = 0; turn < 50 && !b.done(); turn++) {
        const { view } = until(b);
        views.push(JSON.stringify(view));
        if (view.prompt) b.choose({ kind: 'move', slot: 0 });
      }
      return { views, result: b.done() };
    };
    expect(play(3)).toEqual(play(3));
    expect(play(3).views).not.toEqual(play(4).views);
  });

  it('a slow lead may fail to run; the foe still acts (the hidden pass move), then running works', () => {
    let failed = false;
    for (let seed = 1; seed < 40 && !failed; seed++) {
      const b = battle([mon('SPECIES_MOSSLET', 2)], { species: 'SPECIES_SKYLET', level: 30 }, seed);
      until(b);
      b.choose({ kind: 'run' });
      const { messages } = until(b);
      if (messages[0] !== 'No way out!') {
        expect(messages[0]).toBe('You slipped away!');
        expect(b.done()).toMatchObject({ outcome: 'fled' });
        continue;
      }
      failed = true;
      expect(messages[1]).toMatch(/^The wild Skylet tries\n/);
      expect(messages.join('|')).not.toMatch(/OpenSinnoh Pass/);
    }
    expect(failed).toBe(true);
  });

  it('tells its result from the first tick of the exit\'s fade, and is over once the fade has played', () => {
    const b = battle([mon('SPECIES_MOSSLET', 60)], { species: 'SPECIES_SKYLET', level: 2 }, 1);
    until(b);
    b.choose({ kind: 'run' });
    while (!b.ending()) {
      expect(b.view().fade).toBe(0);
      b.step(idle(b));
    }
    const ending = b.ending()!;
    const fades: number[] = [];
    while (!b.done()) {
      fades.push(b.view().fade);
      b.step(idle(b));
    }
    expect(ending.outcome).toBe('fled');
    expect(fades).toEqual(Array.from({ length: 12 }, (_, i) => (i + 1) / 12));
    expect(b.done()).toBe(ending);
  });

  it('asks before forgetting a move at a level-up with four moves known', () => {
    const table = dex.expTable(dex.species(f('SPECIES_MOSSLET')).growthRate);
    const lead = mon('SPECIES_MOSSLET', 12, { moves: ['MOVE_BOP', 'MOVE_STARE', 'MOVE_LEAF_TAP', 'MOVE_DIG_PAW'] });
    lead.exp = table[13]! - 1;
    // What it plays, and what its text shows then: the cues in the texts (BattleMessage_Callback).
    const heard: string[] = [];
    let left = 0;
    const note = (what: string) => heard.push(`${what}: ${b.view().message?.text ?? ''}`);
    const sound: NonNullable<BattleDeps['sound']> = { victory: () => void heard.push('victory'), fanfare: (n) => void (note(`fanfare ${n}`), (left = 150)), waitFanfare: () => left-- > 0 };
    const engineSe = (n: number) => void (n === 1510 && note('Poof!'));
    const b: Battle = battle([lead], { species: 'SPECIES_SKYLET', level: 3 }, 2, undefined, { sound: { ...sound, engineSe } });
    let prompt: BattleView['prompt'] = null;
    for (let turn = 0; turn < 50; turn++) {
      const { view } = until(b);
      if (view.prompt?.kind === 'learn-ask') {
        prompt = view.prompt;
        break;
      }
      b.choose({ kind: 'move', slot: 0 });
    }
    // Decomp SEQ_GET_EXP_*: "wants to learn", "can't learn more than four", "Make it forget another move?".
    expect(prompt).toMatchObject({ kind: 'learn-ask', ask: 'forget', cursor: 0 });
    expect(() => b.choose({ kind: 'move', slot: 0 })).toThrow(/answer yes\|no/);
    const press = (button: InputFrame['pressed'][number]) => b.step({ held: [button], pressed: [button], touch: null });
    // NO: "Well, then…" and "Should it give up?"; NO again: the questions start over.
    press('right');
    press('a');
    let { messages: asked } = until(b);
    expect(asked).toEqual(['Alright...', 'Skip the new move\nfor good?']);
    expect(b.view().prompt).toMatchObject({ kind: 'learn-ask', ask: 'give-up' });
    press('b');
    ({ messages: asked } = until(b));
    expect(asked).toEqual(['Mosslet longs to know\nBark Shield.', 'Yet Mosslet holds\nfour moves already.', 'Let go of an old\nmove?']);
    expect(b.view().prompt).toMatchObject({ kind: 'learn-ask', ask: 'forget' });
    // YES: "Which move goes?" and the forget screen.
    press('a');
    until(b);
    expect(b.view().prompt).toMatchObject({ kind: 'learn', move: { move: f('MOVE_BARK_SHIELD') } });
    expect(() => b.choose({ kind: 'move', slot: 0 })).toThrow(/forget <slot> or keep/);
    // The forget screen is the game's to host, as the bag is: a press that lands here answers nothing.
    press('a');
    expect(b.app()).toMatchObject({ app: 'summary-teach', slot: 0, move: f('MOVE_BARK_SHIELD'), party: [{ moves: ['MOVE_BOP', 'MOVE_STARE', 'MOVE_LEAF_TAP', 'MOVE_DIG_PAW'].map(f) }] });
    // CANCEL there: "Well, then…"; YES again and Stare: "1, 2, and… Poof!" and the new move, no further question (SEQ_GET_EXP_ONE_TWO_POOF).
    b.appDone({ app: 'summary-teach', forget: null });
    expect(until(b).messages).toEqual(['Alright...', 'Skip the new move\nfor good?']);
    press('b');
    until(b);
    press('a');
    until(b);
    b.appDone({ app: 'summary-teach', forget: 1 });
    expect(b.app()).toBeNull();
    const { messages } = until(b);
    expect(messages).toEqual(['One, two... gone!', 'Mosslet let go of\nStare.', 'Then...', 'Mosslet now knows\nBark Shield!']);
    expect(heard).toEqual(['victory', 'fanfare 1155: Mosslet reached\nlevel 13!', 'Poof!: One, two... ', 'fanfare 1155: Mosslet now knows\nBark Shield!']);
    // The text held for both fanfares.
    expect(left).toBeLessThanOrEqual(0);
    const after = b.done()!.party[0]!;
    expect(after.level).toBe(13);
    expect(after.moves).toEqual(['MOVE_BOP', 'MOVE_BARK_SHIELD', 'MOVE_LEAF_TAP', 'MOVE_DIG_PAW'].map(f));
  });

  it('refuses choices with no prompt, a missing move or no PP', () => {
    const lead = mon('SPECIES_MOSSLET', 8, { moves: ['MOVE_BOP', 'MOVE_STARE'] });
    lead.pp[1] = 0;
    const b = battle([lead], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    expect(() => b.choose({ kind: 'move', slot: 0 })).toThrow(/no prompt/);
    until(b);
    expect(() => b.choose({ kind: 'move', slot: 2 })).toThrow(/no move in slot 3/);
    // From the command prompt (replays) a move that can't be used is an error; the move list refuses it (below).
    expect(() => b.choose({ kind: 'move', slot: 1 })).toThrow(/Stare can't be used now: That move has run dry!/);
    b.choose({ kind: 'move', slot: 0 });
  });

  it('the move list refuses a move with no PP (decomp BattleSystem_CanUseMove): its message, then the list again on it', () => {
    const lead = mon('SPECIES_MOSSLET', 8, { moves: ['MOVE_BOP', 'MOVE_STARE'] });
    lead.pp[1] = 0;
    const b = battle([lead], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    until(b);
    const press = (button: InputFrame['pressed'][number]) => b.step({ held: [button], pressed: [button], touch: null });
    // The d-pad: A on Stare.
    press('a');
    press('right');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    press('a');
    expect(b.view().prompt).toBeNull();
    let shown = until(b);
    expect(shown.messages).toEqual(['That move has\nrun dry!', 'What should Mosslet try?']);
    expect(shown.view.prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    // The card (a click answers between ticks): the same, and a key press in the next tick is no second answer.
    b.choose({ kind: 'move', slot: 1 });
    press('a');
    shown = until(b);
    expect(shown.messages).toEqual(['That move has\nrun dry!', 'What should Mosslet try?']);
    expect(shown.view.prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    // B goes back to the commands, which ask again.
    press('b');
    shown = until(b);
    expect(shown.messages).toEqual(['What should Mosslet try?']);
    expect(shown.view.prompt).toMatchObject({ kind: 'command' });
    press('a');
    press('left');
    press('a');
    expect(until(b).messages[0]).toMatch(/^Mosslet tries\nBop!|^The wild Skylet tries\n/);
  });

  it('several buttons in one tick are one: the first that moves the cursor or answers', () => {
    const b = battle([mon('SPECIES_MOSSLET', 8, { moves: ['MOVE_BOP', 'MOVE_STARE', 'MOVE_LEAF_TAP', 'MOVE_DIG_PAW'] })], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    until(b);
    const press = (...pressed: InputFrame['pressed'][number][]) => b.step({ held: pressed, pressed, touch: null });
    press('down', 'a');
    expect(b.view().prompt).toMatchObject({ kind: 'command', cursor: 3 });
    press('up');
    press('a', 'b');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 0 });
    press('right', 'a', 'b');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    press('left', 'b');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 0 });
  });

  it('a key press in the tick after the card answered is not a second answer', () => {
    const b = battle([mon('SPECIES_MOSSLET', 8, { moves: ['MOVE_BOP', 'MOVE_STARE', 'MOVE_LEAF_TAP', 'MOVE_DIG_PAW'] })], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    until(b);
    b.choose({ kind: 'fight' });
    b.step({ held: ['down'], pressed: ['down'], touch: null });
    b.step({ held: ['right'], pressed: ['right'], touch: null });
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 3 });
    // The card picks Bop; A on Dig Paw arrives in the same tick: Bop is used.
    b.choose({ kind: 'move', slot: 0 });
    expect(() => b.step({ held: ['a'], pressed: ['a'], touch: null })).not.toThrow();
    expect(until(b).messages.join('|')).toMatch(/Mosslet tries\nBop!/);
  });

  it('Fight remembers the last chosen move after a turn and after cancelling', () => {
    const b = battle([mon('SPECIES_MOSSLET', 20, { moves: ['MOVE_BOP', 'MOVE_STARE'] })], { species: 'SPECIES_SKYLET', level: 20 }, 1);
    until(b);
    b.choose({ kind: 'move', slot: 1 });
    until(b);
    const press = (button: InputFrame['pressed'][number]) => b.step({ held: [button], pressed: [button], touch: null });
    press('a');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    press('b');
    press('a');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
  });

  it('pointer Fight shares keyboard cursor memory, kept independently for each switched Pokémon', () => {
    const b = battle([
      mon('SPECIES_MOSSLET', 30, { moves: ['MOVE_BOP', 'MOVE_STARE'] }),
      mon('SPECIES_DRIPLING', 30),
    ], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    until(b);
    b.choose({ kind: 'move', slot: 1 });
    until(b);
    b.choose({ kind: 'fight' });
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
    b.step({ held: ['b'], pressed: ['b'], touch: null });
    b.choose({ kind: 'switch', slot: 1 });
    until(b);
    b.choose({ kind: 'fight' });
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 0 });
    b.step({ held: ['b'], pressed: ['b'], touch: null });
    b.choose({ kind: 'switch', slot: 0 });
    until(b);
    b.choose({ kind: 'fight' });
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 1 });
  });

  it('the d-pad drives the command card: A on Fight opens the moves, A picks one, B goes back', () => {
    const b = battle([mon('SPECIES_MOSSLET', 8)], { species: 'SPECIES_SKYLET', level: 3 }, 1);
    until(b);
    const press = (button: InputFrame['pressed'][number]) => b.step({ held: [button], pressed: [button], touch: null });
    press('down');
    expect(b.view().prompt).toMatchObject({ kind: 'command', cursor: 3 });
    press('up');
    press('a');
    expect(b.view().prompt).toMatchObject({ kind: 'fight', cursor: 0 });
    press('b');
    expect(b.view().prompt).toMatchObject({ kind: 'command' });
    press('a');
    press('a');
    expect(b.view().prompt).toBeNull();
    expect(until(b).messages[0]).toMatch(/^Mosslet tries\n|^The wild Skylet tries\n/);
  });
});

describe("the player's picture", () => {
  const picture = (hgssLook: boolean, gender: 'male' | 'female', kind: 'wild' | 'tutorial' = 'wild') => {
    const classes = ['fixture:TRAINER_CLASS_PLAYER_MALE', 'fixture:TRAINER_CLASS_PLAYER_FEMALE', ...Object.values(HGSS_PLAYER_CLASSES)] as Id[];
    const trainerSprites = new Map(classes.map((id) => [id, { id, sourceIndex: 0, front: f('ui2d/a'), back: f('ui2d/b') }]));
    const lesson = kind === 'tutorial' ? { counterpart: { name: 'Bea', gender: 'female' as const, species: f('SPECIES_MOSSLET') } } : {};
    return createBattle({ kind, trainers: [], wild: [{ species: f('SPECIES_SKYLET'), level: 5 }], background: null, terrain: null, time: 'day', ...lesson }, {
      registries: { ...registries, trainerSprites },
      party: [mon('SPECIES_MOSSLET', 40, { moves: ['MOVE_BOP'] })],
      bag: {},
      pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false },
      met: { zone: null, date: null },
      player: { name: 'Ash', gender, trainerId: 77, rival: 'Bo', hgssLook },
      money: 3000,
      badges: 0,
      caught: [],
      seed: 3,
      textSpeed: 4,
      log: new CountingStubLog(() => {}),
    }).view().trainer?.class;
  };

  it("is their trainer class's, and Ethan's or Lyra's in the HGSS look", () => {
    expect([picture(false, 'male'), picture(false, 'female')]).toEqual(['fixture:TRAINER_CLASS_PLAYER_MALE', 'fixture:TRAINER_CLASS_PLAYER_FEMALE']);
    expect([picture(true, 'male'), picture(true, 'female')]).toEqual([HGSS_PLAYER_CLASSES.male, HGSS_PLAYER_CLASSES.female]);
  });

  it("stays the counterpart's in their catching lesson", () => {
    expect(picture(true, 'male', 'tutorial')).toBe('fixture:TRAINER_CLASS_PLAYER_FEMALE');
  });
});

describe("the enemy trainer's picture", () => {
  it('stands from `introAt` on at the start, on every tick the same, and comes back after the win without it', () => {
    const picnicker = registries.trainers.get(f('TRAINER_PICNICKER'))!;
    const trainerSprites = new Map([[picnicker.class, { id: picnicker.class, sourceIndex: 0, front: f('ui2d/picnicker') }]]);
    const b = createBattle({ kind: 'trainer', trainers: [picnicker.id], wild: [], background: null, terrain: null, time: 'day' }, {
      registries: { ...registries, trainerSprites },
      party: [mon('SPECIES_MOSSLET', 40, { moves: ['MOVE_BOP'] })],
      bag: {},
      pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false },
      met: { zone: null, date: null },
      player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' },
      money: 3000,
      badges: 0,
      caught: [],
      seed: 3,
      textSpeed: 4,
      log: new CountingStubLog(() => {}),
    });
    const seen: { tick: number; dx: number; introAt: number | undefined; out: boolean }[] = [];
    for (let i = 0; i < 5000 && !b.done(); i++) {
      b.step(idle(b));
      const v = b.view();
      if (v.enemyTrainer) seen.push({ tick: v.tick, dx: v.enemyTrainer.dx, introAt: v.enemyTrainer.introAt, out: v.battlers[1]!.visible });
      if (v.prompt?.kind === 'command') b.choose({ kind: 'move', slot: 0 });
    }
    expect(b.done()?.outcome).toBe('won');
    const start = seen.filter((t) => t.introAt !== undefined);
    const arrived = start.find((t) => t.dx === 0)!.tick;
    expect(start.every((t) => t.introAt === arrived)).toBe(true);
    expect(start.every((t) => (t.tick < arrived ? t.dx < 0 : t.dx >= 0))).toBe(true);
    // It leaves at 5 px a tick, and its ball opens 23 ticks after the throw's start, as it is off the DS's screen (Task_ThrowTrainerBall).
    const off = start.slice(start.findIndex((t) => t.dx > 0));
    expect(off.map((t) => t.dx)).toEqual(Array.from({ length: 56 }, (_, i) => 5 * (i + 1)));
    expect(off.findIndex((t) => t.out)).toBe(22);
    expect(start.filter((t) => t.dx < 5 && t.out)).toEqual([]);
    const back = seen.slice(start.length);
    expect(back[0]!.tick).toBeGreaterThan(start.at(-1)!.tick + 1);
    // From DS x 336 to 224, 5 px a tick (Task_SlideTrainerIn); it stood at 192.
    expect(back.slice(0, 24).map((t) => t.dx)).toEqual([...Array.from({ length: 22 }, (_, i) => 139 - 5 * i), 32, 32]);
    expect(back.at(-1)).toMatchObject({ dx: 32 });
    expect(back.every((t) => t.introAt === undefined)).toBe(true);
  });
});

describe('battle formulas (decomp)', () => {
  it('escape: faster always runs; slower rolls u8(speed·128/foe + attempts·30) against rand % 256, wrapping', () => {
    const r = (v: number) => () => v;
    expect(canEscape({ speed: 50, foeSpeed: 50, attempts: 0, smokeBall: false, runAway: false, rand16: r(255) })).toBe(true);
    // 40·128/100 = 51: escapes on rolls below 51.
    expect(canEscape({ speed: 40, foeSpeed: 100, attempts: 0, smokeBall: false, runAway: false, rand16: r(50) })).toBe(true);
    expect(canEscape({ speed: 40, foeSpeed: 100, attempts: 0, smokeBall: false, runAway: false, rand16: r(51) })).toBe(false);
    // 99·128/100 = 126, + 5·30 = 276 → u8 20: the fifth retry is worse than the first.
    expect(canEscape({ speed: 99, foeSpeed: 100, attempts: 5, smokeBall: false, runAway: false, rand16: r(0x100 + 20) })).toBe(false);
    expect(canEscape({ speed: 99, foeSpeed: 100, attempts: 5, smokeBall: false, runAway: false, rand16: r(19) })).toBe(true);
    expect(canEscape({ speed: 1, foeSpeed: 255, attempts: 0, smokeBall: true, runAway: false, rand16: r(255) })).toBe(true);
  });

  it('gauges: pixel fill with at least one pixel, bar colours, and the DS drain speed', () => {
    expect(gaugeCells(20, 1, 6)).toEqual({ pixels: 2, fill: [2, 0, 0, 0, 0, 0] });
    expect(gaugeCells(200, 1, 6)).toEqual({ pixels: 1, fill: [1, 0, 0, 0, 0, 0] });
    expect(gaugeCells(20, 20, 6).fill).toEqual([8, 8, 8, 8, 8, 8]);
    expect([barColor(25), barColor(24), barColor(10), barColor(9)]).toEqual(['green', 'yellow', 'yellow', 'red']);
    // Move PP colours (GetPPTextColor): a quarter or less orange, a half or less yellow; small maxima by count.
    expect([35, 18, 17, 9, 8, 1, 0].map((pp) => ppColor(pp, 35))).toEqual(['normal', 'normal', 'yellow', 'yellow', 'orange', 'orange', 'red']);
    expect([5, 3, 2, 1, 0].map((pp) => ppColor(pp, 5))).toEqual(['normal', 'normal', 'yellow', 'orange', 'red']);
    expect([2, 1, 0].map((pp) => ppColor(pp, 2))).toEqual(['normal', 'orange', 'red']);
    // Small max (20 < 48 px): one pixel per frame in 8.8 fixed point.
    let s = { temp: 20 << 8, shown: 20 };
    let frames = 0;
    while (s.shown !== 10) {
      s = gaugeFrame(20, 20, 10, 48, s.temp);
      frames++;
    }
    expect(frames).toBe(25); // 20·256/48 = 106 per frame: 2560 / 106
    // Big max: the pixel distance in points per frame (100 of 200 = 24 px → 24 points a frame).
    expect(gaugeFrame(200, 200, 100, 48, 200)).toEqual({ temp: 176, shown: 176 });
  });

  it('pages: {clear} starts a page, {scroll} keeps the last line, slots are filled', () => {
    expect(pages('A {var 0}\nB{scroll}C{clear}D', ['x'])).toEqual(['A x\nB', 'B\nC', 'D']);
  });
});
