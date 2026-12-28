import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { choiceRects } from '@opensinnoh/text';
import { askMarkup } from './starter-scene.ts';
import { Driver, loadFixture, newState } from './test-support.ts';

const fixture = loadFixture();
const BLIP = 'se fixture:SEQ_SE_BLIP';

/** The guide's scene from the briefcase on. */
function scene(textSpeed = 4) {
  const d = new Driver(fixture.registries, fixture.labels, newState());
  d.textSpeed = textSpeed;
  d.vm.start({ label: 'fixture:Town_GuideScene_Choose' as Id, zone: 'fixture:TOWN' as Id, source: 'coord' });
  d.tick();
  return d;
}
const step = (d: Driver) => d.vm.view().starterScene?.step;
/** Ticks until the scene is at `s`. */
const to = (d: Driver, s: string) => d.until(() => step(d) === s);
const choosing = (textSpeed?: number) => {
  const d = scene(textSpeed);
  d.readMessage('Three companions wait in these lanterns.');
  to(d, 'choose');
  d.audio.played.length = 0;
  return d;
};

describe('the briefcase scene (choose_starter_app.c)', () => {
  it('fades in, waits, opens the case, moves the camera in, and says its two lines before the choice', () => {
    const d = scene();
    expect(d.vm.view()).toMatchObject({ message: null, panel: { kind: 'idle' }, starterScene: { step: 'fade-in', cursor: 0 } });
    expect(to(d, 'closed')).toBe(6);
    expect(to(d, 'opening')).toBe(38);
    expect(to(d, 'camera')).toBe(41);
    expect(d.vm.view().message).toBeNull();
    expect(to(d, 'talk')).toBe(14);
    d.press('right');
    d.readMessage('Three companions wait in these lanterns.');
    // The arrow on its own does not pick: the prompt prints first, at the player's text speed.
    expect(step(d)).toBe('talk');
    const slow = to(d, 'choose');
    expect(d.vm.view()).toMatchObject({
      message: { text: 'Pick one!\nWhich companion will it be?', waitingForInput: false },
      panel: { kind: 'choice', title: 'Pick one! Which companion will it be?', cursor: 0 },
    });
    const quick = scene(1);
    quick.readMessage('Three companions wait in these lanterns.');
    expect(to(quick, 'choose')).toBeLessThan(slow / 2);
  });

  it('the hand moves with a sound and stops at the ends; A picks a ball up, the Pokémon grows out of it, cries, and YES/NO asks', () => {
    const d = choosing();
    d.press('left');
    expect(d.audio.played).toEqual([]);
    for (let i = 0; i < 3; i++) d.press('right');
    expect(d.audio.played).toEqual([BLIP, BLIP]);
    d.tick();
    expect(d.vm.view().starterScene).toMatchObject({ cursor: 2, rocked: 2 });
    d.press('left');
    expect(d.vm.view().starterScene).toMatchObject({ cursor: 1, rocked: 0 });
    d.press('a');
    expect(d.vm.view()).toMatchObject({ panel: { kind: 'idle' }, yesNo: null, starterScene: { step: 'preview' } });
    expect(d.audio.played.some((p) => p.startsWith('cry'))).toBe(false);
    expect(to(d, 'ask')).toBe(7);
    expect(d.audio.played.at(-1)).toBe('cry fixture:SPECIES_EMBERKIT');
    expect(d.vm.view()).toMatchObject({ yesNo: { cursor: 0 }, message: { text: 'Emberkit!\nWill you take it?', waitingForInput: false } });
    // Nothing is taken yet.
    expect(d.state.party).toEqual([]);
  });

  it('NO, or B, puts the Pokémon back and the choice goes on from the same ball; YES fades out and takes it', () => {
    const d = choosing();
    d.press('right');
    for (const no of ['no', 'b'] as const) {
      d.press('a');
      to(d, 'ask');
      if (no === 'no') {
        d.press('down');
        d.press('a');
      } else d.press('b');
      expect(d.vm.view()).toMatchObject({ yesNo: null, starterScene: { step: 'return' } });
      expect(to(d, 'choose')).toBe(4);
      expect(d.vm.view()).toMatchObject({ message: { text: 'Pick one!\nWhich companion will it be?' }, panel: { kind: 'choice', cursor: 1 } });
    }
    d.press('a');
    to(d, 'ask');
    d.press('a');
    expect(step(d)).toBe('fade-out');
    d.until(() => d.vm.view().starterScene === undefined);
    d.until(() => d.vm.view().yesNo !== null);
    d.press('a');
    d.until(() => d.state.party.length > 0);
    expect(d.state.party[0]!.species).toBe('fixture:SPECIES_EMBERKIT');
  });

  it('a touch picks a ball up, and answers', () => {
    const d = choosing();
    const touch = (count: number, i: number) => {
      const r = choiceRects(count)[i]!;
      d.tick({ touch: { x: r.x + 4, y: r.y + 4 } });
      d.tick();
    };
    touch(3, 2);
    expect(d.vm.view().starterScene).toMatchObject({ step: 'preview', cursor: 2 });
    to(d, 'ask');
    touch(2, 1);
    expect(step(d)).toBe('return');
    to(d, 'choose');
    touch(3, 0);
    to(d, 'ask');
    touch(2, 0);
    expect(step(d)).toBe('fade-out');
  });
});

describe('the question', () => {
  const ASKS = [
    '{color 3}Tiny Leaf Pokémon TURTWIG{color 0}!\nWill you take this Pokémon?',
    '{color 1}Chimp Pokémon CHIMCHAR{color 0}!\nDo you choose this Pokémon?',
    '{color 2}Penguin Pokémon{color 0} {color 2}PIPLUP{color 0}!\nIs this Pokémon the one for you?',
  ];

  it('is the entry that names the species, wherever a mod put it', () => {
    expect(askMarkup(ASKS, 0, 'TURTWIG')).toBe(ASKS[0]);
    // platinum-demo swaps Chimchar and Piplup: slot 1 asks about Piplup with Piplup's own entry.
    expect(askMarkup(ASKS, 1, 'PIPLUP')).toBe(ASKS[2]);
    expect(askMarkup(ASKS, 2, 'Chimchar')).toBe(ASKS[1]);
  });

  it('is the name and the slot question when no entry names the species', () => {
    const asks = ['The moss one!\nWill you take it?', 'The ember one!\nWill you take it?', 'The drip one!\nAre you sure?'];
    expect(askMarkup(asks, 2, 'Mosslet')).toBe('Mosslet!\nAre you sure?');
    // A name inside another word is no match.
    expect(askMarkup(['Big MEWTWO!\nOK?'], 0, 'MEW')).toBe('MEW!\nOK?');
  });
});
