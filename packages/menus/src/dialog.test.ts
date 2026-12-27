/** The menus' message box: printing at the text speed, the press and tap that hurry it, its codes, and what opens after it. */
import { describe, expect, it } from 'vitest';
import type { InputFrame } from '@opensinnoh/contracts';
import { TEXT_SPEED, toPrintOps } from '@opensinnoh/text';
import { Dialog, type DialogOptions } from './dialog.ts';

const text = (markup: string) => ({ ops: toPrintOps(markup) });
const press = (button: 'a' | 'b'): Partial<InputFrame> => ({ pressed: [button], held: [button] });

function setup(o: Partial<DialogOptions> = {}) {
  const sounds: number[] = [];
  const d = new Dialog({ yes: 'YES', no: 'NO', sound: (n) => void sounds.push(n), speed: () => TEXT_SPEED.normal, ...o });
  const step = (f: Partial<InputFrame> = {}) => d.run({ held: [], pressed: [], touch: null, ...f });
  /** Ticks until it has printed. */
  const print = () => {
    let n = 0;
    for (; d.printing; n++) step();
    return n;
  };
  return { d, sounds, step, print };
}

describe('the menus\' dialog', () => {
  it.each([['slow', 40], ['normal', 20], ['fast', 5]] as const)('prints ten letters at the %s speed', (speed, ticks) => {
    const { d, print } = setup({ speed: () => TEXT_SPEED[speed] });
    d.say(text('ABCDEFGHIJ'));
    expect(d.message()).toEqual({ text: '', waiting: false, page: 'ABCDEFGHIJ' });
    expect(Math.abs(print() - ticks)).toBeLessThanOrEqual(4);
    expect(d.message()).toEqual({ text: 'ABCDEFGHIJ', waiting: true });
  });

  it('several buttons in one tick: one of them moves the cursor or answers', () => {
    const { d, step } = setup({ speed: () => TEXT_SPEED.instant });
    const answers: boolean[] = [];
    d.confirm(text('Sure?'), (yes) => {
      answers.push(yes);
      return d.confirm(text('Really?'), (y) => void answers.push(y));
    });
    step({ pressed: ['down', 'a'], held: ['down', 'a'] });
    expect([d.yesNo()?.cursor, answers]).toEqual([1, []]);
    step({ pressed: ['a', 'b'], held: ['a', 'b'], tap: 'yes' });
    expect(answers).toEqual([false]);
    expect(d.message()?.text).toBe('Really?');
  });

  it('is there at once where the DS app draws it at once', () => {
    const { d } = setup({ speed: () => TEXT_SPEED.instant });
    d.say(text('ABC'));
    expect(d.message()).toEqual({ text: 'ABC', waiting: true });
  });

  it('A or B hurries it and never closes it; held, it prints a letter a call', () => {
    const { d, step } = setup({ speed: () => TEXT_SPEED.slow });
    let gone = false;
    d.say(text('ABCDEFGHIJ'), () => void (gone = true));
    step();
    step(press('b'));
    for (let i = 0; i < 6; i++) step({ held: ['b'] });
    expect(d.message()).toEqual({ text: 'ABCDEFGHIJ', waiting: true });
    expect(gone).toBe(false);
    step(press('a'));
    expect(gone).toBe(true);
    expect(d.message()).toBeNull();
  });

  it('a tap finishes the page, whatever it hits, and the next one goes on', () => {
    const { d, step, sounds } = setup();
    let gone = false;
    d.say(text('First page{clear}Second'), () => void (gone = true));
    step();
    step({ tap: 'row:3' });
    // More text follows: the arrow; the last page has none, and its press is silent.
    expect(d.message()).toEqual({ text: 'First page', waiting: true, arrow: true });
    expect(sounds).toEqual([]);
    step({ tap: 'next' });
    expect(d.message()).toMatchObject({ waiting: false });
    step({ tap: 'next' });
    expect(d.message()).toEqual({ text: 'Second', waiting: true });
    step({ tap: 'next' });
    expect(gone).toBe(true);
    expect(sounds).toEqual([1500]);
  });

  it('the press after the last text is silent unless the app sounds it, and so is the way to the next text', () => {
    const { d, step, sounds } = setup({ speed: () => TEXT_SPEED.instant });
    d.say([text('One'), text('Two')]);
    step(press('a'));
    expect(d.message()).toEqual({ text: 'Two', waiting: true });
    step(press('b'));
    expect(d.message()).toBeNull();
    expect(sounds).toEqual([]);
    d.say([text('One'), text('Two')], undefined, { press: 1501 });
    step(press('a'));
    step(press('a'));
    expect(sounds).toEqual([1501]);
  });

  it('opens YES/NO once the question is printed; the press that hurries it answers nothing', () => {
    const { d, step, print } = setup();
    let answer: boolean | null = null;
    d.confirm(text('Really?'), (yes) => void (answer = yes));
    step(press('a'));
    expect(d.yesNo()).toBeNull();
    expect(d.message()).toMatchObject({ page: 'Really?', asks: true });
    print();
    expect(d.yesNo()).toEqual({ yes: 'YES', no: 'NO', cursor: 0 });
    expect(d.message()).toEqual({ text: 'Really?', waiting: false });
    step(press('b'));
    expect(answer).toBe(false);
  });

  it('says that a question comes only on its last page', () => {
    const { d, step } = setup();
    d.confirm(text('A machine.{clear}Teach it?'), () => undefined);
    expect(d.message()).toEqual({ text: '', waiting: false, page: 'A machine.', arrow: true });
    step({ tap: 'next' });
    step({ tap: 'next' });
    step();
    expect(d.message()).toMatchObject({ page: 'Teach it?', asks: true });
  });

  it('a prompt goes on by itself once printed and stays up', () => {
    const { d, print } = setup();
    let open = false;
    d.tell(text('Which one?'), () => void (open = true));
    expect(open).toBe(false);
    print();
    expect(open).toBe(true);
    expect(d.active).toBe(false);
    expect(d.message()).toEqual({ text: 'Which one?', waiting: false });
  });

  it('runs {wait n} at its letter, waits while the cue says so (a tap too), and `printed` before the press', () => {
    const heard: string[] = [];
    let fanfare = 3;
    const { d, step } = setup({ cues: (n) => (n === 3 ? (heard.push(`cue at ${d.message()!.text}`), false) : n === 4 && fanfare-- > 0) });
    d.say(text('Got it!{wait 3}{wait 4} Yes!'), undefined, { printed: () => void heard.push('printed') });
    step({ tap: 'next' });
    expect(heard).toEqual(['cue at Got it!']);
    expect(d.message()!.text).toBe('Got it!');
    while (d.printing) step({ tap: 'next' });
    expect(d.message()).toEqual({ text: 'Got it! Yes!', waiting: true });
    expect(heard).toEqual(['cue at Got it!', 'printed']);
  });
});
