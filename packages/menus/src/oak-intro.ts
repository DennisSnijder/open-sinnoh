/**
 * Oak's intro (HeartGold; pokeheartgold src/oaks_speech.c, OakSpeech_DoMainTask), one DS frame per tick, on one screen:
 * the topic menu (ADVENTURE INFO's six text blocks, or none), Oak waking up to the time of day's message on black with
 * SEQ_GS_STARTING, Oak fading in to SEQ_GS_STARTING2, sliding right, the Poké Ball's flash and Marill coming out of it
 * (its sprite's animations, whitened, then its cry), Marill fading away, Oak sliding back, "boy or girl", Ethan and
 * Lyra in their frames, YES/NO, the naming keyboard, "Your name is …?" (NO goes back to the gender), the closing words
 * and the player's picture shrinking away. HeartGold names the rival in Elm's lab, not here: the result's rival is the
 * default. Timings are the decomp's: BeginNormalPaletteFade(6 steps), OakSpeech_WaitFrames(n) (n + 1 frames),
 * OakSpeech_BlendLayer (an init frame, 16 alpha steps, an end frame, a reset frame), OakSpeech_TranslateOakPicHorizontally
 * (2 px a frame), StartBrightnessTransition (a step a frame), OakSpeech_PlayerPicShrinkAnim (a picture every 9 frames).
 *
 * Not the DS's, on one web screen: CONTROL INFO (the DS's buttons and Touch Screen) is not offered; the topic menu
 * and YES/NO are choice windows over the scene (the DS draws them as touch buttons on the lower screen); the gender
 * choice shows its two frames on this screen in Oak's place (the DS's lower screen), and the picked one stays alone in
 * its frame; the frame's blink is the view's `gender`. Marill's cry plays only where the packs have it.
 */
import type { AppMessage, AudioHost, InputFrame, OakIntroView, Registries, StubLog } from '@opensinnoh/contracts';
import { gameLanguage } from '@opensinnoh/services';
import { nameLengths, type Id } from '@opensinnoh/core';
import { plainMarkup, TextPrinter, toPrintOps } from '@opensinnoh/text';
import { namingScreen } from './naming.ts';
import type { Screen, Step } from './stack.ts';
import { MenuText, plainText } from './strings.ts';

/** msg_0219 (TEXT_BANK of oaks_speech.c) messages by number. */
const MSG = {
  timeOfDay: [1, 2, 3, 4, 5],
  welcome: 6,
  topics: 7,
  adventure: [28, 29, 30, 31, 32, 33],
  inhabited: 34,
  alongside: 35,
  yourself: 36,
  boyOrGirl: 37,
  confirmBoy: 38,
  confirmGirl: 39,
  askName: 40,
  confirmNameMale: 41,
  confirmNameFemale: 42,
  unfolds: 43,
  adventureInfo: 45,
  noInfo: 46,
  yes: 47,
  no: 48,
} as const;
const msgName = (n: number) => `msg_0219_${String(n).padStart(5, '0')}`;
/** Every message the intro shows (MenuText checks they exist in the base pack). */
export const OAK_INTRO_TEXT = [...new Set(Object.values(MSG).flat())].map(msgName);

/** Sequences by name in the base's sound archive. */
const SEQ = { starting: 'SEQ_GS_STARTING', starting2: 'SEQ_GS_STARTING2', select: 'SEQ_SE_DP_SELECT', ball: 'SEQ_SE_DP_BOWA2', shrink: 'SEQ_SE_GS_HERO_SHUKUSHOU' } as const;
/** Marill's sprite (oaks_speech_obj.c sSpriteTemplates[5]) and its animations: 3 the Poké Ball, 1 coming out, 2 its cry. */
const MARILL = { x: 160, y: 80, ball: 3, appear: 1, cry: 2 } as const;
/** sOakPicTranslationParam: Oak slides to −52 and back, 2 px a frame. */
const OAK_SLIDE = 52;
/** The gender frames' centres on the lower screen (sprites 1 and 2 at x 64 and 192): the pictures sit 64 px either side. */
const GENDER_X = 64;

const framedRect = (left: number, top: number, width: number, height: number) => ({ x: (left - 1) * 8, y: (top - 1) * 8, w: (width + 2) * 8, h: (height + 2) * 8 });
/** The topic menu under the topics' text (rows 6–11), the YES/NO above the message box at the right. */
const TOPICS = framedRect(8, 15, 16, 4);
const YES_NO = framedRect(24, 12, 5, 4);

export interface OakIntroOptions {
  registries: Registries;
  log: StubLog;
  sound?: AudioHost;
  /** Render calls per character (the device's text speed). */
  textDelay: number;
  /** The names OK keeps when nothing was entered; the rival's is the result's. */
  defaults: { player: string; rival: string };
  /** The device's local time (OakSpeech_GetTimeOfDayIntroMsg reads the RTC): hours and minutes. */
  time: { hour: number; minute: number };
  autoLowercase?: () => boolean;
}

interface Layer {
  cell: string | null;
  x: number;
  alpha: number;
  on: boolean;
}

/** BeginNormalPaletteFade(…, 6, 1): master brightness to or from black, a step a frame. */
class ScreenFade {
  private f = 0;
  constructor(private readonly toBlack: boolean) {}
  step(): void {
    if (!this.done) this.f++;
  }
  get done(): boolean {
    return this.f >= 6;
  }
  get value(): number {
    const k = this.f / 6;
    return -Math.round(16 * (this.toBlack ? k : 1 - k));
  }
}

/** StartBrightnessTransition(steps, to, from): a step a frame. */
class Transition {
  private k = 0;
  constructor(
    private readonly steps: number,
    private readonly to: number,
    private readonly from: number,
  ) {}
  step(): void {
    if (this.k < this.steps) this.k++;
  }
  get done(): boolean {
    return this.k >= this.steps;
  }
  get value(): number {
    return Math.round(this.from + ((this.to - this.from) * this.k) / this.steps);
  }
}

type Choice = { entries: string[]; rect: { x: number; y: number; w: number; h: number }; cursor: number };

/** OakSpeech_GetTimeOfDayIntroMsg: 4:00–10:59, 11:00–15:59, 16:00–18:59, 19:00–23:59, 0:00–3:59. */
export function timeOfDayMessage(hour: number, minute: number): number {
  const hhmm = hour * 100 + minute;
  return hhmm >= 400 && hhmm <= 1059 ? 1 : hhmm >= 1100 && hhmm <= 1559 ? 2 : hhmm >= 1600 && hhmm <= 1859 ? 3 : hhmm >= 1900 ? 4 : 5;
}

export function oakIntroScreen(o: OakIntroOptions, done: (result: { names: { player: string; rival: string }; gender: 'male' | 'female' }) => Step): Screen {
  const text = new MenuText(o.registries, OAK_INTRO_TEXT);
  const markup = (n: number) => o.registries.texts.get(text.id(msgName(n)))!.text;
  const label = (n: number) => plainText(markup(n));
  const seq = (name: string): Id | null => {
    const id = text.id(name);
    if (o.registries.sequences.has(id)) return id;
    o.log.stub('audio:sequence-missing', `no sequence ${id} in the packs: not played`);
    return null;
  };
  const se = (name: string) => {
    const s = o.sound && seq(name);
    if (s) o.sound!.playSe(s);
  };
  const bgm = (name: string) => {
    const s = o.sound && seq(name);
    if (s) o.sound!.playBgm(s);
  };
  const marillSheet = o.registries.ui2d.get(text.id('ui2d/intro/marill'));
  if (!marillSheet?.animations) o.log.stub('menus:intro-marill', `the pack has no ${text.id('ui2d/intro/marill')}: the Poké Ball opens on nothing`);
  const marillCry = text.id('SPECIES_MARILL');
  const hasCry = o.registries.cries.has(marillCry);
  if (!hasCry) o.log.stub('menus:intro-marill-cry', `the pack has no cry for ${marillCry}: Marill is silent`);

  // --- state (OakSpeechData) ---
  let state = 'start';
  let gender: 'male' | 'female' = 'male';
  let player = '';
  let backdrop: string | null = null;
  const oak: Layer = { cell: null, x: 0, alpha: 16, on: false };
  const boy: Layer = { cell: 'ethan', x: -GENDER_X, alpha: 16, on: false };
  const girl: Layer = { cell: 'lyra', x: GENDER_X, alpha: 16, on: false };
  /** BG0 (the message box and the text blocks) with its blend while a block fades. */
  const bg0 = { alpha: 16, on: true };
  const marill = { on: false, anim: 0, frame: 0, ticks: 0, alpha: 16, white: 0 };
  let bright = -16;
  let fade: ScreenFade | null = null;
  let flash: Transition | null = null;
  let flashValue = 0;
  let oakFade: Transition | null = null;
  let printer: TextPrinter | null = null;
  let messageShown = false;
  let messageState: 'init' | 'print' | 'end' = 'init';
  let block: { text: string; y: number } | null = null;
  let blockState = 'init';
  let blockIndex = 0;
  let blendState: 'init' | 'in' | 'out' | 'end' = 'init';
  let blend = 0;
  let choice: Choice | null = null;
  let picked = 0;
  let pressDelay = 0;
  let delay = 0;
  let timeMessage: number = MSG.timeOfDay[0];
  let shrink = { step: 0, delay: 0 };
  let exiting: ScreenFade | null = null;

  const startFade = (toBlack: boolean) => {
    fade = new ScreenFade(toBlack);
    bright = fade.value;
  };
  const fadeDone = () => fade === null || fade.done;
  /** OakSpeech_WaitFrames: true on the (n + 1)th call. */
  const wait = (n: number): boolean => {
    if (delay < n) {
      delay++;
      return false;
    }
    delay = 0;
    return true;
  };

  /** OakSpeech_PrintDialogMsg(…, 1): true the frame after the printer finishes. */
  const message = (n: number): boolean => {
    if (messageState === 'init') {
      printer = new TextPrinter(toPrintOps(markup(n), [plainMarkup(player)]), { speed: o.textDelay, canSpeedUp: true });
      messageShown = true;
      messageState = 'print';
      return false;
    }
    if (messageState === 'print') {
      if (printer!.done) messageState = 'end';
      return false;
    }
    messageState = 'init';
    messageShown = false;
    return true;
  };

  /** OakSpeech_BlendLayer: an init frame, 16 alpha steps, an end frame, the reset frame. */
  const blendLayer = (set: (alpha: number) => void, dir: 'in' | 'out'): boolean => {
    switch (blendState) {
      case 'init':
        [blend, blendState] = dir === 'in' ? [0, 'in'] : [16, 'out'];
        set(blend);
        return false;
      case 'in':
        if (blend < 16) set(++blend);
        else blendState = 'end';
        return false;
      case 'out':
        if (blend > 0) set(--blend);
        else blendState = 'end';
        return false;
      case 'end':
        blendState = 'init';
        return true;
    }
  };

  /**
   * OakSpeech_PrintAndFadeCenteredFullScreenText: the block centred on BG0 fades in; `kind` 1 waits for A or B and fades
   * out; `kind` 2 returns once faded in, and the next call fades it out.
   */
  const textBlock = (n: number, kind: 1 | 2, f: InputFrame): boolean => {
    switch (blockState) {
      case 'init': {
        const t = label(n);
        const lines = t.split('\n').length;
        block = { text: t, y: Math.trunc((24 - 2 * lines) / 2) * 8 };
        bg0.on = false;
        blockState = 'copy';
        return false;
      }
      case 'copy':
        blockState = 'fade-in';
        return false;
      case 'fade-in':
        if (blendLayer((a) => ([bg0.alpha, bg0.on] = [a, true]), 'in')) {
          if (kind === 2) {
            blockState = 'fade-out';
            return true;
          }
          blockState = 'wait';
        }
        return false;
      case 'wait':
        if (f.pressed.includes('a') || f.pressed.includes('b') || f.tap === 'next') {
          se(SEQ.select);
          blockState = 'fade-out';
        }
        return false;
      case 'fade-out':
        if (blendLayer((a) => (bg0.alpha = a), 'out')) blockState = 'exit';
        return false;
      default:
        [block, bg0.alpha, blockState] = [null, 16, 'init'];
        return true;
    }
  };

  const openChoice = (entries: string[], rect: Choice['rect']) => {
    choice = { entries, rect, cursor: 0 };
    pressDelay = 0;
  };
  /** OakSpeech_MultichoiceMenuHandleInputVertical: A (or B, the last entry) or a tap, then 20 frames of the frame's flash. */
  const choose = (f: InputFrame): boolean => {
    const c = choice!;
    if (pressDelay) {
      if (++pressDelay <= 20) return false;
      picked = c.cursor;
      choice = null;
      return true;
    }
    const pressed = (b: string) => f.pressed.includes(b as never);
    const tap = f.tap?.startsWith('menu:') ? Number(f.tap.slice(5)) : null;
    if (tap !== null && c.entries[tap] !== undefined) [c.cursor, pressDelay] = [tap, 1];
    else if (pressed('a')) pressDelay = 1;
    else if (pressed('b')) [c.cursor, pressDelay] = [c.entries.length - 1, 1];
    else if (pressed('up') && c.cursor > 0) c.cursor--;
    else if (pressed('down') && c.cursor < c.entries.length - 1) c.cursor++;
    else return false;
    se(SEQ.select);
    return false;
  };

  /** Marill's sprite: the animation's frame advances a tick at a time; a forward-once animation stops on its last. */
  const playMarill = (anim: number) => Object.assign(marill, { on: true, anim, frame: 0, ticks: 0 });
  const marillAnimating = (): boolean => {
    const a = marillSheet?.animations?.[marill.anim];
    if (!a) return false;
    const last = marill.frame === a.frames.length - 1;
    return !(last && a.mode === 'forward' && marill.ticks >= a.frames[marill.frame]!.ticks - 1);
  };
  const tickMarill = () => {
    const a = marillSheet?.animations?.[marill.anim];
    if (!marill.on || !a) return;
    if (++marill.ticks < a.frames[marill.frame]!.ticks) return;
    if (marill.frame < a.frames.length - 1) [marill.frame, marill.ticks] = [marill.frame + 1, 0];
    else if (a.mode !== 'forward') [marill.frame, marill.ticks] = [a.loopStart, 0];
    else marill.ticks = a.frames[marill.frame]!.ticks - 1;
  };

  /** The naming keyboard, its own application: the screens fade out first, and in again after. */
  const naming = (): Step => {
    const keyboard = namingScreen({ registries: o.registries, text, log: o.log, host: o.sound ? { sound: o.sound } : {} }, { app: 'naming', kind: 'player', initial: '', maxLength: nameLengths(gameLanguage(o.registries)).trainer, gender, pokemon: null }, (name) => {
      player = name ?? o.defaults.player;
      state = 'name-back';
      return 'pop';
    }, o.autoLowercase);
    let opened = false;
    return {
      push: {
        view: () => keyboard.view(),
        tick: (f) => ((opened = true), keyboard.tick!(f)),
        input: (i) => (opened ? keyboard.input(i) : undefined),
      },
    };
  };

  const result = () => ({ names: { player, rival: o.defaults.rival }, gender });

  const tick = (f: InputFrame): Step => {
    if (fade) {
      fade.step();
      bright = fade.value;
    }
    if (oakFade) {
      oakFade.step();
      bright = oakFade.value;
      if (oakFade.done) oakFade = null;
    }
    if (flash) {
      flash.step();
      flashValue = flash.value;
    }
    tickMarill();
    if (printer && !printer.done && messageState === 'print') {
      const ab = { pressed: f.pressed.includes('a') || f.pressed.includes('b') || f.tap === 'next', held: f.held.includes('a') || f.held.includes('b') };
      for (let i = 0; i < 2; i++) if (printer.subStep(ab)) se(SEQ.select);
    }
    if (exiting) {
      exiting.step();
      bright = exiting.value;
      return exiting.done ? done(result()) : undefined;
    }
    const pressed = (b: string) => f.pressed.includes(b as never);
    switch (state) {
      // --- the topic menu ---
      case 'start':
        bgm(SEQ.starting);
        state = 'topics-in';
        break;
      case 'topics-in':
        backdrop = 'menu';
        startFade(false);
        state = 'topics-in-wait';
        break;
      case 'topics-in-wait':
        if (fadeDone() && wait(40)) state = 'topics';
        break;
      case 'topics':
        if (textBlock(MSG.topics, 2, f)) {
          openChoice([label(MSG.adventureInfo), label(MSG.noInfo)], TOPICS);
          state = 'topic-choice';
        }
        break;
      case 'topic-choice':
        if (choose(f)) state = 'topics-out';
        break;
      case 'topics-out':
        if (textBlock(MSG.topics, 2, f)) {
          startFade(true);
          state = 'topics-black';
        }
        break;
      case 'topics-black':
        if (fadeDone()) state = picked === 0 ? 'adventure-in' : 'no-info';
        break;
      // --- ADVENTURE INFO ---
      case 'adventure-in':
        backdrop = 'adventure';
        startFade(false);
        [blockIndex, state] = [0, 'adventure-in-wait'];
        break;
      case 'adventure-in-wait':
        if (fadeDone()) state = 'adventure';
        break;
      case 'adventure':
        if (textBlock(MSG.adventure[blockIndex]!, 1, f) && ++blockIndex === MSG.adventure.length) {
          startFade(true);
          state = 'adventure-out';
        }
        break;
      case 'adventure-out':
        if (fadeDone()) state = 'topics-in';
        break;
      // --- NO INFO NEEDED: Oak wakes up ---
      case 'no-info':
        backdrop = null;
        startFade(false);
        state = 'no-info-wait';
        break;
      case 'no-info-wait':
        if (fadeDone() && wait(40)) {
          timeMessage = MSG.timeOfDay[timeOfDayMessage(o.time.hour, o.time.minute) - 1]!;
          state = 'time-of-day';
        }
        break;
      case 'time-of-day':
        if (message(timeMessage)) {
          o.sound?.fadeOutBgm(0, 6);
          state = 'show-oak';
        }
        break;
      case 'show-oak':
        if (o.sound?.fadeActive()) break;
        o.sound?.stopBgm();
        bgm(SEQ.starting2);
        backdrop = 'plain';
        [oak.cell, oak.x, oak.on, oak.alpha] = ['oak', 0, true, 16];
        oakFade = new Transition(16, 0, -16);
        bright = -16;
        state = 'oak-in';
        break;
      case 'oak-in':
        if (!oakFade) state = 'welcome';
        break;
      case 'welcome':
        if (message(MSG.welcome)) state = 'slide-right';
        break;
      case 'slide-right':
        if (slide(OAK_SLIDE)) state = 'inhabited';
        break;
      case 'inhabited':
        if (message(MSG.inhabited)) {
          playMarill(MARILL.ball);
          state = 'ball-wait';
        }
        break;
      case 'ball-wait':
        if (wait(30)) {
          flash = new Transition(4, 0, 16);
          flashValue = 16;
          se(SEQ.ball);
          state = 'ball-flash';
        }
        break;
      case 'ball-flash':
        if (flash!.done) {
          playMarill(MARILL.appear);
          marill.white = 16;
          state = 'marill-white';
        }
        break;
      case 'marill-white':
        if (marillAnimating()) break;
        if (--marill.white === 0) {
          playMarill(MARILL.cry);
          if (hasCry) o.sound?.playCry(marillCry);
          state = 'marill-cry';
        }
        break;
      case 'marill-cry':
        if (wait(40)) state = 'alongside';
        break;
      case 'alongside':
        if (message(MSG.alongside)) state = 'marill-out';
        break;
      case 'marill-out':
        if (blendLayer((a) => (marill.alpha = a), 'out')) [marill.on, marill.alpha, state] = [false, 16, 'marill-gone'];
        break;
      case 'marill-gone':
        if (wait(30)) state = 'slide-left';
        break;
      case 'slide-left':
        if (slide(0)) state = 'yourself';
        break;
      case 'yourself':
        if (message(MSG.yourself)) state = 'boy-or-girl';
        break;
      // --- the gender ---
      case 'boy-or-girl':
        if (message(MSG.boyOrGirl)) {
          startFade(true);
          state = 'gender-out';
        }
        break;
      case 'gender-out':
        if (!fadeDone()) break;
        backdrop = 'gender';
        oak.on = false;
        for (const l of [boy, girl]) [l.on, l.alpha] = [true, 16];
        startFade(false);
        state = 'gender-in';
        break;
      case 'gender-in':
        if (fadeDone()) state = 'gender';
        break;
      case 'gender': {
        const tap = f.tap === 'boy' ? 'male' : f.tap === 'girl' ? 'female' : null;
        if (tap !== null) gender = tap;
        if (tap !== null || pressed('a')) {
          se(SEQ.select);
          (gender === 'male' ? girl : boy).on = false;
          state = 'gender-confirm';
        } else if ((pressed('left') && gender === 'female') || (pressed('right') && gender === 'male')) {
          gender = gender === 'male' ? 'female' : 'male';
          se(SEQ.select);
        }
        break;
      }
      case 'gender-confirm':
        if (message(gender === 'male' ? MSG.confirmBoy : MSG.confirmGirl)) {
          messageShown = true;
          openChoice([label(MSG.yes), label(MSG.no)], YES_NO);
          state = 'gender-yes-no';
        }
        break;
      case 'gender-yes-no':
        if (choose(f)) {
          messageShown = false;
          if (picked === 0) state = 'ask-name';
          else {
            startFade(true);
            state = 'gender-again';
          }
        }
        break;
      case 'gender-again':
        // CONFIRM_GENDER_NO: the choice is put away and Oak asks again.
        if (!fadeDone()) break;
        for (const l of [boy, girl]) l.on = false;
        backdrop = 'plain';
        [oak.on, oak.x] = [true, 0];
        startFade(false);
        state = 'gender-again-in';
        break;
      case 'gender-again-in':
        if (fadeDone()) state = 'boy-or-girl';
        break;
      // --- the name ---
      case 'ask-name':
        if (message(MSG.askName)) state = 'ask-name-wait';
        break;
      case 'ask-name-wait':
        if (wait(40)) {
          startFade(true);
          state = 'naming';
        }
        break;
      case 'naming':
        if (fadeDone()) return naming();
        break;
      case 'name-back':
        // OAK_SPEECH_MAIN_STATE_PROMPT_NAME_RESTORE_GRAPHICS_AFTER: Oak again, the screens fading in.
        for (const l of [boy, girl]) l.on = false;
        backdrop = 'plain';
        [oak.on, oak.x] = [true, 0];
        startFade(false);
        state = 'name-confirm';
        break;
      case 'name-confirm':
        if (message(gender === 'male' ? MSG.confirmNameMale : MSG.confirmNameFemale)) {
          messageShown = true;
          openChoice([label(MSG.yes), label(MSG.no)], YES_NO);
          state = 'name-yes-no';
        }
        break;
      case 'name-yes-no':
        if (choose(f)) {
          messageShown = false;
          if (picked === 0) state = 'unfolds';
          else {
            // HeartGold's NO goes back to the gender question.
            player = '';
            state = 'boy-or-girl';
          }
        }
        break;
      case 'unfolds':
        if (message(MSG.unfolds)) {
          startFade(true);
          state = 'unfolds-out';
        }
        break;
      // --- the player's picture shrinks away ---
      case 'unfolds-out':
        if (!fadeDone()) break;
        [oak.cell, oak.x] = [gender === 'male' ? 'ethan' : 'lyra', 0];
        bg0.on = false;
        startFade(false);
        state = 'shrink-in';
        break;
      case 'shrink-in':
        if (fadeDone()) {
          shrink = { step: 0, delay: 0 };
          state = 'shrink-wait';
        }
        break;
      case 'shrink-wait':
        if (wait(30)) {
          se(SEQ.shrink);
          state = 'shrink';
        }
        break;
      case 'shrink':
        if (shrink.delay) shrink.delay--;
        else shrink = { step: shrink.step + 1, delay: 8 };
        if (shrink.step === 5) {
          oak.on = false;
          exiting = new ScreenFade(true);
        } else oak.cell = `${gender === 'male' ? 'ethan' : 'lyra'}-shrink-${shrink.step}`;
        break;
    }
    return undefined;
  };

  /** OakSpeech_TranslateOakPicHorizontally: an init frame, 2 px a frame, an end frame. */
  let sliding = false;
  const slide = (to: number): boolean => {
    if (!sliding) {
      sliding = true;
      return false;
    }
    if (oak.x !== to) {
      oak.x += oak.x < to ? 2 : -2;
      return false;
    }
    sliding = false;
    return true;
  };

  const view = (): OakIntroView => {
    const layers: OakIntroView['layers'] = [];
    for (const l of [oak, boy, girl]) if (l.on && l.cell) layers.push({ cell: l.cell, x: l.x, y: 0, alpha: l.alpha });
    const msg: AppMessage | null = messageShown && printer && bg0.on ? { text: printer.text(), waiting: printer.waiting, ...(printer.waiting ? { arrow: true as const } : {}) } : null;
    return {
      app: 'oak-intro',
      backdrop,
      layers,
      marill: marill.on && marillSheet?.animations ? { anim: marill.anim, frame: marill.frame, x: MARILL.x, y: MARILL.y, alpha: marill.alpha, white: marill.white } : null,
      brightness: bright,
      flash: flashValue,
      message: msg,
      block: block ? { ...block, alpha: bg0.alpha, waiting: blockState === 'wait' } : null,
      menu: choice ? { entries: choice.entries, cursor: choice.cursor, rect: choice.rect } : null,
      gender: state === 'gender' ? gender : null,
    };
  };

  return { view, tick, input: () => undefined };
}
