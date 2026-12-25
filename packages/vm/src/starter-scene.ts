/**
 * Rowan's briefcase (decomp src/choose_starter/choose_starter_app.c; docs/research/starter-choice.md), an app on the DS,
 * run here tick by tick so that replays and the screen see the same scene: the case opens, two lines, a ball is picked up,
 * its Pokémon appears and cries, YES or NO. The app draws `ScriptView.starterScene`; a base without the briefcase's art
 * shows the lines, the choice panel and the YES/NO box over the field.
 */
import type { InputFrame, StarterSceneView } from '@opensinnoh/contracts';
import { parseTextMarkup } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import { hitChoice, plainMarkup, TEXT_SPEED, TextPrinter, toPrintOps } from '@opensinnoh/text';
import { BANKS } from './ops.ts';
import type { Context, Result, Runner } from './runner.ts';

const SE_CONFIRM = 1500;
/** The case's latches (SEQ_SE_DP_BAG_030). */
const SE_CASE = 'SEQ_SE_DP_BAG_030';
/** The scene's bank: the line before the choice, each slot's question, the prompt. */
const TEXT = { intro: 0, asks: [1, 2, 3], prompt: 7 } as const;
/**
 * Ticks of the timed steps and the step after each. closed: UpdateGraphics' 36-frame wait and the frames around it. opening:
 * the case's clip. camera: 7 frames of movement, then 7 of rest (AdvancePokeballChoiceGraphics). preview: 6 frames grow
 * the picture; return: two of them a tick shrink it again.
 */
const STEPS = {
  'fade-in': [6, 'closed'],
  closed: [38, 'opening'],
  opening: [41, 'camera'],
  camera: [14, 'talk'],
  preview: [7, 'ask'],
  return: [4, 'choose'],
  'fade-out': [6, null],
} as const satisfies Partial<Record<StarterSceneView['step'], readonly [number, StarterSceneView['step'] | null]>>;

const plain = (markup: string): string =>
  parseTextMarkup(markup)
    .map((t) => (t.kind === 'chars' ? t.value : t.kind === 'newline' ? '\n' : ''))
    .join('');

/**
 * The question for `slot`: `asks` are the bank's (markup), one a slot, each naming the species it was written for
 * ("Tiny Leaf Pokémon TURTWIG!"). Mods move species between slots, so it is the one that names the species `name` now
 * there; when none does, the name and the slot's own question line.
 */
export function askMarkup(asks: readonly string[], slot: number, name: string): string {
  const word = new RegExp(`(?<!\\p{L})${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'iu');
  const own = asks.find((a) => word.test(plain(a).split('\n')[0]!));
  if (own) return own;
  const question = asks[slot]?.split('\n').slice(1).join('\n');
  if (question === undefined) throw new Error(`starter scene: no ask message for slot ${slot}`);
  return `${plainMarkup(name)}!\n${question}`;
}

/** Runs the scene; `picked` gets the species taken once the screen is black again. */
export function starterScene(r: Runner, c: Context, picked: (species: ReturnType<Runner['starterOptions']>[number]) => void): Result {
  const species = r.starterOptions();
  const options = species.map((s) => ({ id: s.id, label: s.name }));
  const scene: StarterSceneView = (r.ui.starterScene = { options, cursor: 0, step: 'fade-in', frame: 0, tick: 0, rocked: 0 });
  const text = (index: number) => r.bankText(BANKS.chooseStarter, index);
  const asks = TEXT.asks.map((i) => r.textOf(text(i)));
  let printing: 'intro' | 'prompt' = 'intro';
  const print = (markup: string, speed: number) => (r.ui.message = { printer: new TextPrinter(toPrintOps(markup), { speed, canSpeedUp: true }) });
  const enter = (step: StarterSceneView['step']) => {
    scene.step = step;
    scene.frame = 0;
    r.ui.panel = step === 'choose' ? { kind: 'choice', title: r.plainText(text(TEXT.prompt)), options, cursor: scene.cursor } : { kind: 'idle', title: '' };
    if (step === 'opening') {
      const id = r.namedSequence(SE_CASE);
      if (id) r.audio.playSe(id);
    } else if (step === 'talk') print(r.textOf(text(TEXT.intro)), r.textSpeed());
    else if (step === 'ask') {
      r.audio.playCry(species[scene.cursor]!.id);
      print(scene.ask!, TEXT_SPEED.instant);
      r.ui.yesNo = { cursor: 0 };
    }
  };

  const has = (input: InputFrame, b: Button) => input.pressed.includes(b);
  /** The part of the panel a new touch is on (`choiceRects(count)`), or -1. */
  const touched = (input: InputFrame, count: number) => (input.touch && input.touch.screen !== 'main' && !r.lastTouch ? hitChoice(count, input.touch) : -1);

  const choose = (input: InputFrame) => {
    const before = scene.cursor;
    const ball = touched(input, options.length);
    if (ball >= 0) scene.cursor = ball;
    else if (has(input, 'left') || has(input, 'up')) scene.cursor = Math.max(0, before - 1);
    else if (has(input, 'right') || has(input, 'down')) scene.cursor = Math.min(options.length - 1, before + 1);
    const pick = ball >= 0 || has(input, 'a');
    if (pick || scene.cursor !== before) r.playFieldSe(SE_CONFIRM);
    scene.rocked = scene.cursor === before ? scene.rocked + 1 : 0;
    if (!pick) {
      if (scene.cursor !== before) r.ui.panel = { ...r.ui.panel, cursor: scene.cursor } as typeof r.ui.panel;
      return;
    }
    scene.ask = askMarkup(asks, scene.cursor, species[scene.cursor]!.name);
    enter('preview');
  };

  const answer = (input: InputFrame) => {
    const box = r.ui.yesNo!;
    const before = box.cursor;
    const at = touched(input, 2);
    let yes: boolean | null = null;
    if (at >= 0) yes = at === 0;
    else if (has(input, 'a')) yes = box.cursor === 0;
    else if (has(input, 'b')) yes = false;
    else if (has(input, 'up')) box.cursor = 0;
    else if (has(input, 'down')) box.cursor = 1;
    if (yes !== null || box.cursor !== before) r.playFieldSe(SE_CONFIRM);
    if (yes === null) return;
    r.ui.yesNo = null;
    enter(yes ? 'fade-out' : 'return');
  };

  return r.pause(c, (input) => {
    scene.tick++;
    scene.frame++;
    switch (scene.step) {
      case 'talk':
        // A ends the first line (its {clear}); the prompt goes straight on to the choice.
        if (!r.ui.message!.printer.done) return false;
        if (printing === 'intro') {
          printing = 'prompt';
          print(r.textOf(text(TEXT.prompt)), r.textSpeed());
        } else enter('choose');
        return false;
      case 'choose':
        choose(input);
        return false;
      case 'ask':
        answer(input);
        return false;
      default: {
        const [ticks, next] = STEPS[scene.step];
        if (scene.frame < ticks) return false;
        if (next) {
          enter(next);
          // Back from NO, the prompt is there again at once.
          if (next === 'choose') print(r.textOf(text(TEXT.prompt)), TEXT_SPEED.instant);
          return false;
        }
        r.ui.starterScene = null;
        r.ui.message = null;
        picked(species[scene.cursor]!);
        return true;
      }
    }
  });
}
