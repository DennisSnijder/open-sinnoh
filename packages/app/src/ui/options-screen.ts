/**
 * OPTIONS, one page per section (settings.ts), on the OpenSinnoh UI design system (@opensinnoh/ui,
 * docs/design-system.md): OpenSinnoh's own screen, so it is not drawn with ROM art or the ROM font. One
 * window (the picked frame) over the field, sized by the room and centred on whole pixels, full bleed on a phone:
 * the system-toned title tab, underline tabs for the sections, the rows under their group headings, in two columns
 * in a wide window (options.css) (the ▶, label, description and one control: every value of a choice inline,
 * ◀ value ▶ for a stepper, a switch for a toggle, cells for a slider, a button for an action), the description box
 * (typed at the Text speed; a hovered row's while the mouse is on it) and the footer with Back.
 *
 * A phone (`phoneRoom`) gets the same screen in less room, all in options.css: full bleed, a row one line with its
 * control beside the label, the help only in the box, and Back up in the header, so the list has the height.
 *
 * The screen keeps its own page and cursor (the OPTIONS app's cursor covers only the DS options): while the
 * app is open it takes the d-pad, A, L and R from the input frame and the `settings:` taps of its DOM; a DS
 * option changes through the app's tap (next frame), B and Back go to the app. The cursor is a slot: the tab
 * row, a setting, or Back (the last), drawn as the cursor row (`is-cursor`). Up and down walk the slots in reading
 * order, so down from the end of a column is the top of the next; left and right change the row's value, and on a
 * row with no value to change (a button, a muted row) a press moves to the row beside it in the other column. The
 * columns are the layout's: that move reads what is drawn. While OpenSinnoh is open the screen comes back to the page
 * and the row it was left on, and each page to its own row (`left`). The title opens the same screen
 * over `createOptions` (title/options-flow.ts). A setting that does not work where it is open (`where`) is
 * drawn muted and says why; a DATA action's result (or error) replaces the description until the cursor
 * moves. A destructive action asks first in a dialog that opens on the safe answer (up/down/left/right and A, B is
 * the safe one, or a tap), never a browser dialog. A row with more than one action (an installed mod: on or off, and remove) opens a
 * small sheet of them over the screen (the d-pad moves between them, A picks, B or its close button closes it).
 */
import type { InputFrame, OptionsView } from '@opensinnoh/contracts';
import { applyButtonMode } from '@opensinnoh/game';
import { REPEAT_DELAY, REPEAT_EVERY, takeOne } from '@opensinnoh/menus';
import type { Button } from '@opensinnoh/core';
import { spokenText } from '@opensinnoh/text';
import { backButton, button, cycle, dialog, footer, h, pick as osPick, row as osRow, scrolls, sheet, slider, tabs, titleTab, toggle, typeText, type IconName } from '@opensinnoh/ui';
import { controls } from '../input.ts';
import type { DrawContext } from './apps.ts';
import { nearest } from '../pad-nav.ts';
import { CHEAT_SETTINGS, ItemPicker } from './cheats.ts';
import { grouped, pages, stepSetting, type AppSettings, type Setting, type SettingsEnv, type SheetFacts, type SectionId, type SubPage } from './settings.ts';
import type { Question } from '../question.ts';
import { language, S } from '../strings/index.ts';
import './options.css';

const SECTION_ICONS: Record<SectionId, IconName> = { game: 'pad', device: 'screen', controls: 'dpad', data: 'disk', privacy: 'shield' };

/** A row of a page: the tab strip, a setting, or CLOSE (Back, always last). */
type Slot = { kind: 'tabs' } | { kind: 'setting'; setting: Setting } | { kind: 'close' };

/** A phone's room, upright or on its side (options.css reads it from `data-layout`); a tablet's and a desktop's are not. */
const phoneRoom = ({ width, height }: { width: number; height: number }): boolean => width <= 480 || height < 480;

/** The buttons the screen takes while open; the others (B) go to the OPTIONS app. */
const TAKEN: readonly Button[] = ['up', 'down', 'left', 'right', 'a', 'l', 'r'];
const DIRS: readonly Button[] = ['up', 'down', 'left', 'right'];
/** Where the player left the screen, and each page's row (a setting's id): the title's and the game's screens share it. */
const left: { section: SectionId | null; rows: Map<SectionId | 'cheats', string> } = { section: null, rows: new Map() };

/** How far up or down scrolls a sheet with one action, in CSS px. */
const SHEET_SCROLL = 72;

export class OptionsScreen {
  private page = 0;
  /** The page a row opened in place of the sections (`goTo`), or null. */
  private sub: SubPage | null = null;
  /** The page the screen opens at next, instead of the one it was left on (`openAt`). */
  private next: SubPage | null = null;
  private readonly picker = new ItemPicker();
  /** An index into the page's slots (0 is the tab strip). */
  private cursor = 1;
  /** The setting the cursor is on: the cursor keeps to it when rows before it come or go. Null: whatever is at the index. */
  private row: string | null = null;
  private open = false;
  /** A DATA action's result line, shown in the description strip until the cursor moves. */
  private status = '';
  /** The actions running (a second press on one does nothing). */
  private readonly running = new Set<string>();
  /** An action's open question: its cursor (0 `yes`) and the answer's promise. */
  private asking: { question: Question; cursor: number; danger: boolean; answer(yes: boolean): void } | null = null;
  /** The question last drawn (its dialog opens once). */
  private drawnQuestion: object | null = null;
  /** A row's open sheet of actions: its cursor and the answer's promise (null: closed). */
  private choosing: { title: string; text: string; actions: readonly { label: string; danger?: boolean }[]; icon?: IconName; facts?: SheetFacts; cursor: number; answer(i: number | null): void } | null = null;
  /** The sheet last drawn (it slides in once). */
  private drawnSheet: object | null = null;
  /** Whether the running action is destructive (its question's `yes` is a danger button). */
  private danger = false;
  /** The description last typed (a redraw with the same text shows it whole). */
  private typed = '';
  /** The held d-pad direction and its ticks (the screen takes the d-pad, so the app stack's repeat never sees it). */
  private held: Button | null = null;
  private heldFor = 0;
  /** The last move was a tap or a click: its row is under the finger, so the list does not scroll it further in. */
  private tapped = false;
  /** Where the mouse last pointed at a row. */
  private mouse = '';
  /** The page last drawn (a redraw of the same one keeps its scroll). */
  private drawnPage = '';
  /** The screen last drawn (a press across columns reads where its rows are). */
  private drawn: HTMLElement | null = null;
  /** All that `drawn` shows but the cursor and what follows it (`point`); empty while a question or a sheet is open. */
  private still = '';
  /** Puts a slot's text in the description box of `drawn`; typed when it is given a speed. */
  private describe: (slot: number, speed?: number) => void = () => {};

  constructor(
    private readonly deps: {
      /** Where the screen is open: from the title or in the game. */
      where: 'title' | 'game';
      /** At the title, whether CONTINUE has a save; a game always has one. */
      hasSave?: boolean;
      settings(): AppSettings;
      tap(id: string): void;
      /** The BUTTON MODE option (the DS remaps every key read; L=A takes L and R). */
      buttonMode(): number;
    },
  ) {}

  env(view: OptionsView): SettingsEnv {
    return { ...this.deps.settings(), where: this.deps.where, hasSave: this.deps.hasSave ?? true, view, tap: this.deps.tap, ask: (question, danger) => this.ask(question, danger), say: (text) => this.say(text), goTo: (page) => this.goTo(page), choose: (title, text, actions, o) => this.choose(title, text, actions, o) };
  }

  /** The question in a dialog, the cursor on its safe answer; resolves with the answer (B and leaving the screen are the safe one). */
  private ask(question: Question, danger = this.danger): Promise<boolean> {
    if (this.asking || this.choosing) throw new Error('ui: options asked a second question while one is open');
    return new Promise((resolve) => {
      this.asking = {
        question,
        cursor: 1,
        danger,
        answer: (yes) => {
          this.asking = null;
          resolve(yes);
        },
      };
    });
  }

  /** A sheet of a row's actions, the cursor on the first; resolves with the one picked, or null (B, its close button, leaving the screen). */
  private choose(title: string, text: string, actions: readonly { label: string; danger?: boolean }[], o: { icon?: IconName; facts?: SheetFacts } = {}): Promise<number | null> {
    if (this.asking || this.choosing) throw new Error('ui: options opened a sheet while a question is open');
    if (!actions.length || actions.length > 4) throw new Error(`ui: a sheet has one to four actions, not ${actions.length}`);
    return new Promise((resolve) => {
      this.choosing = {
        title,
        text,
        actions,
        ...o,
        cursor: 0,
        answer: (i) => {
          this.choosing = null;
          resolve(i);
        },
      };
    });
  }

  /** The open sheet's input: the d-pad moves between its actions (up and down scroll one with a single action), A picks, B closes; or a tap on an action or close. */
  private pickAction(b: Button | 'close' | number): void {
    const c = this.choosing!;
    if (typeof b === 'number') c.answer(b);
    else if (b === 'b' || b === 'close') c.answer(null);
    else if (b === 'a') c.answer(c.cursor);
    else if (c.actions.length === 1 && (b === 'up' || b === 'down')) this.drawn!.querySelector('.options-sheet .sb')!.scrollBy(0, b === 'up' ? -SHEET_SCROLL : SHEET_SCROLL);
    else if (DIRS.includes(b)) c.cursor = Math.max(0, Math.min(c.actions.length - 1, c.cursor + (b === 'left' || b === 'up' ? -1 : 1)));
  }

  /** The open question's input: up/down (swap), left (`no`), right (`yes`), A, B (`no`), or a tap on either. */
  private answer(b: Button | 'yes' | 'no'): void {
    const q = this.asking!;
    if (b === 'up' || b === 'down') q.cursor = 1 - q.cursor;
    else if (b === 'left' || b === 'right') q.cursor = b === 'right' ? 0 : 1;
    else if (b === 'a') q.answer(q.cursor === 0);
    else if (b === 'b' || b === 'no') q.answer(false);
    else if (b === 'yes') q.answer(true);
  }

  /** The page's settings: a section's, or the Cheats page's. */
  private settings(env: SettingsEnv): readonly Setting[] {
    return this.sub ? CHEAT_SETTINGS : pages(env)[this.page]!.settings;
  }

  /** The page the cursor's row is remembered for. */
  private place(env: SettingsEnv): SectionId | 'cheats' {
    return this.sub ? 'cheats' : pages(env)[this.page]!.section.id;
  }

  private slots(env: SettingsEnv): Slot[] {
    const slots: Slot[] = [...(this.sub ? [] : [{ kind: 'tabs' as const }]), ...this.settings(env).map((setting) => ({ kind: 'setting' as const, setting })), { kind: 'close' }];
    const at = this.row === null ? -1 : slots.findIndex((s) => s.kind === 'setting' && s.setting.id === this.row);
    this.cursor = at < 0 ? Math.min(this.cursor, slots.length - 1) : at;
    const slot = slots[this.cursor]!;
    this.row = slot.kind === 'setting' ? slot.setting.id : null;
    left.section = pages(env)[this.page]!.section.id;
    if (this.row !== null) left.rows.set(this.place(env), this.row);
    return slots;
  }

  /** The next time the screen opens it is at this page (the field's mark for cheats); null: where it was left. */
  openAt(page: SubPage | null): void {
    this.next = page;
  }

  /** To a page of its own, its main row under the cursor; the picker opens at its start. */
  private goTo(page: SubPage): void {
    // Back returns to the row that opened it.
    if (this.row !== null) left.rows.set(this.sub ? 'cheats' : left.section!, this.row);
    this.sub = page;
    this.status = '';
    if (page === 'items') this.picker.open();
    else {
      this.cursor = 0;
      this.row = null;
    }
  }

  /** From the picker to the Cheats page, from that to the section its row is in. */
  private back(env: SettingsEnv): void {
    this.sub = this.sub === 'items' ? 'cheats' : null;
    this.status = '';
    this.toRow(env);
  }

  /** The state that changes the drawing (with the app's view and the settings' values). */
  key(view: OptionsView): string {
    const env = this.env(view);
    if (this.sub === 'items') return this.picker.key(env);
    return JSON.stringify([this.sub, this.page, this.cursor, this.status, controls.device, this.asking && [this.asking.question.title, this.asking.cursor], this.choosing && [this.choosing.title, this.choosing.cursor], (this.sub ? CHEAT_SETTINGS : pages(env).flatMap((p) => p.settings)).map((s) => [s.get(env), s.values(env), s.state?.(env) ?? null, s.disabled?.(env) ?? null])]);
  }

  /** A line for the description strip (a DATA action's result). */
  say(text: string): void {
    this.status = text;
  }

  private moveTo(cursor: number): void {
    if (cursor !== this.cursor) this.status = '';
    this.cursor = cursor;
    this.row = null;
  }

  /** A on an action, or any step on a switch that asks: its question first (declining does nothing), then its work; the result is said. */
  private activate(env: SettingsEnv, s: Setting): void {
    if (s.disabled?.(env) || this.running.has(s.id)) return;
    this.running.add(s.id);
    this.status = '';
    this.danger = !!s.danger?.(env);
    const question = s.confirm?.(env);
    (question ? env.ask(question) : Promise.resolve(true))
      .then((yes) => (yes ? s.run!(env) : ''))
      .then(
        (text) => this.say(text),
        (e: Error) => this.say(e.message),
      )
      .finally(() => this.running.delete(s.id));
  }

  /** To where the player left the screen, once it opens: the title draws it before its first tick. */
  private enter(env: SettingsEnv): void {
    if (this.open) return;
    this.open = true;
    this.sub = this.next;
    this.page = Math.max(0, pages(env).findIndex((p) => p.section.id === (this.next ? 'game' : left.section)));
    this.next = null;
    this.toRow(env);
    this.status = '';
  }

  /** One tick while the OPTIONS app is open (null view: it is not): returns the frame the game steps with. */
  input(frame: InputFrame, view: OptionsView | null): InputFrame {
    if (!view) {
      this.open = false;
      this.asking?.answer(false);
      this.choosing?.answer(null);
      controls.cancelCapture();
      return frame;
    }
    // A tap elsewhere (a row, a tab, Back) ends a binding that waits for a key; the tap itself is handled below.
    if (frame.tap?.startsWith('settings:')) controls.cancelCapture();
    const env = this.env(view);
    this.enter(env);
    if (this.asking) {
      // The question takes every button (B is its safe answer, not CLOSE) and its taps; nothing goes on to the app.
      if (frame.tap === 'settings:answer:yes' || frame.tap === 'settings:answer:no') this.answer(frame.tap === 'settings:answer:yes' ? 'yes' : 'no');
      else takeOne(applyButtonMode(frame, this.deps.buttonMode()).pressed, (b) => this.answer(b), () => this.asking?.cursor);
      return this.kept(frame);
    }
    if (this.choosing) {
      // The sheet takes every button (B closes it, not the screen) and its taps.
      const picked = /^settings:choose:(close|\d)$/.exec(frame.tap ?? '')?.[1];
      if (picked !== undefined) this.pickAction(picked === 'close' ? 'close' : Number(picked));
      else takeOne(applyButtonMode(frame, this.deps.buttonMode()).pressed, (b) => this.pickAction(b), () => this.choosing?.cursor);
      return this.kept(frame);
    }
    const mode = applyButtonMode(frame, this.deps.buttonMode());
    // One tap or button a tick, as the app's own stack takes (takeOne): the rest of the tick's are dropped, the app's too.
    const own = frame.tap?.startsWith('settings:') ? frame.tap.slice('settings:'.length) : null;
    // A row's tap only moves the cursor there: a key pressed on a focused row comes with one, and is for that row (index.ts).
    // B, and a tap beside the window, leave a page of its own for the one before it.
    const back = !!this.sub && (frame.tap === 'back' || mode.pressed.includes('b'));
    const button = !back && (own === null || own.startsWith('row:')) ? mode.pressed.find((b) => TAKEN.includes(b)) : undefined;
    const taken = own !== null || back || button !== undefined;
    if (own !== null) this.tap(env, own);
    if (back) this.back(env);
    if (button) this.button(env, button);
    const dir = DIRS.find((d) => mode.held.includes(d)) ?? null;
    if (dir !== this.held || (dir && mode.pressed.includes(dir))) {
      this.held = dir;
      this.heldFor = 0;
    } else if (dir && ++this.heldFor >= REPEAT_DELAY && (this.heldFor - REPEAT_DELAY) % REPEAT_EVERY === 0 && !taken) this.button(env, dir, true);
    // The frame without what the screen takes (B, and the app's own taps, go on).
    const keep = (list: Button[]) => list.filter((b) => !TAKEN.includes(b));
    if (taken) return this.kept(frame, keep(frame.held));
    const out: InputFrame = { held: keep(frame.held), pressed: keep(frame.pressed), touch: frame.touch };
    if (frame.tap !== undefined) out.tap = frame.tap;
    return out;
  }

  /** A tick the screen has taken, without its buttons and taps; what the Cheats page asked of the game still gets there. */
  private kept(frame: InputFrame, held: Button[] = []): InputFrame {
    return { held, pressed: [], touch: frame.touch, ...(frame.tap?.startsWith('cheat:') ? { tap: frame.tap } : {}) };
  }

  /** `repeat`: a held direction's repeat, which steps and walks but never jumps a column (it would step the row it lands on). */
  private button(env: SettingsEnv, b: Button, repeat = false): void {
    this.tapped = false;
    if (this.sub === 'items') return this.picker.button(env, b, repeat);
    const slots = this.slots(env);
    const slot = slots[this.cursor]!;
    if (b === 'up' || b === 'down') this.moveTo((this.cursor + (b === 'up' ? slots.length - 1 : 1)) % slots.length);
    else if (b === 'l' || b === 'r') this.turn(env, b === 'l' ? -1 : 1);
    else if (b === 'left' || b === 'right') {
      if (slot.kind === 'tabs') this.turn(env, b === 'left' ? -1 : 1);
      else if (slot.kind === 'setting') {
        if (slot.setting.kind === 'action' || slot.setting.disabled?.(env)) {
          if (!repeat) this.across(b);
        } else if (!slot.setting.run) stepSetting(env, slot.setting, b === 'left' ? -1 : 1);
        else if (!repeat) this.activate(env, slot.setting);
      }
    } else if (b === 'a') {
      if (slot.kind === 'close') {
        if (this.sub) this.back(env);
        else env.tap('close');
      } else if (slot.kind === 'tabs') this.turn(env, 1);
      else if (slot.setting.run) this.activate(env, slot.setting);
      else stepSetting(env, slot.setting, 1);
    }
  }

  /** To the row beside the cursor in the column that way, if there is one. */
  private across(dir: 'left' | 'right'): void {
    const rows = [...(this.drawn?.querySelectorAll<HTMLElement>('.options-row') ?? [])];
    const from = rows.find((r) => r.classList.contains('is-cursor'));
    if (!from) return;
    const others = rows.filter((r) => r !== from);
    const to = nearest(from.getBoundingClientRect(), others.map((r) => r.getBoundingClientRect()), dir);
    if (to >= 0) this.moveTo(Number(others[to]!.dataset.slot));
  }

  /** The next or previous page (wrapping); the cursor stays on the tabs, else goes to the page's own row. */
  private turn(env: SettingsEnv, delta: 1 | -1): void {
    if (this.sub) return;
    const n = pages(env).length;
    this.page = (this.page + delta + n) % n;
    this.status = '';
    if (this.cursor > 0) this.toRow(env);
  }

  /** To the row this page was left on, or its first. */
  private toRow(env: SettingsEnv): void {
    this.cursor = this.sub ? 0 : 1;
    this.row = left.rows.get(this.place(env)) ?? null;
  }

  /** A `settings:` tap of the DOM: `page:<i>`, `turn:<±1>`, `row:<slot>`, `value:<id>:<v>`, `step:<id>:<±1>`, `back`, `items:<what>:<i>`. */
  private tap(env: SettingsEnv, id: string): void {
    this.tapped = true;
    const [what, a, b] = id.split(':');
    // Pressed twice before the page before it was drawn: once is enough.
    if (what === 'back') return this.sub ? this.back(env) : undefined;
    if (what === 'items') return this.sub === 'items' ? this.picker.tap(env, a!, Number(b)) : undefined;
    if (what === 'page') {
      this.page = Number(a);
      this.moveTo(0);
      this.status = '';
      return;
    }
    if (what === 'turn') {
      this.turn(env, Number(a) as 1 | -1);
      return;
    }
    // A row pressed before the page of an earlier press was drawn (one tap a tick): it is not on this one.
    const slots = this.slots(env);
    if (what === 'row') {
      if (Number(a) < slots.length) this.moveTo(Number(a));
      return;
    }
    const i = slots.findIndex((s) => s.kind === 'setting' && s.setting.id === a);
    if (i < 0) return;
    this.moveTo(i);
    const setting = (slots[i] as { setting: Setting }).setting;
    // Kept here: the change may take away a row above it.
    this.row = setting.id;
    if (what !== 'value' && what !== 'step') throw new Error(`ui: unknown options tap ${id}`);
    if (setting.run) this.activate(env, setting);
    else if (setting.disabled?.(env)) return;
    else if (what === 'value') setting.set(env, Number(b));
    else stepSetting(env, setting, Number(b) as 1 | -1);
  }

  /** Moves the cursor of the screen on the page: a step does not draw all its rows again. */
  private point(root: HTMLElement, slots: readonly Slot[], speed: number): void {
    for (const e of root.querySelectorAll('.is-cursor')) {
      e.classList.remove('is-cursor');
      e.removeAttribute('aria-current');
    }
    const { kind } = slots[this.cursor]!;
    const at = root.querySelector(kind === 'tabs' ? '.options-tab[aria-selected="true"]' : kind === 'close' ? '.options-close' : `[data-slot="${this.cursor}"]`)!;
    at.classList.add('is-cursor');
    if (kind !== 'tabs') at.setAttribute('aria-current', 'true');
    this.describe(this.cursor, speed);
    const desc = root.querySelector('.options-desc')!;
    desc.classList.toggle('is-status', !!this.status);
    desc.classList.toggle('is-idle', !this.typed);
    const list = root.querySelector<HTMLElement>('.options-rows')!;
    list.style.scrollPadding = this.tapped ? '0' : '';
    // The list stays where it is until the cursor is out of view (focus.ts scrollToCursor).
    list.dataset.scrollTop = String(list.scrollTop);
  }

  /** The screen for the app's view: the root fills the room; its window places itself. The one on the page when only the cursor has moved. */
  draw(d: DrawContext, view: OptionsView): HTMLElement {
    const env = this.env(view);
    this.enter(env);
    const phone = phoneRoom(d.size ?? { width: innerWidth, height: innerHeight });
    if (this.sub === 'items') {
      this.drawnPage = this.still = '';
      return (this.drawn = this.picker.draw(d, env, phone));
    }
    const all = pages(env);
    const page = all[this.page]!;
    const settings = this.settings(env);
    const slots = this.slots(env);
    const speed = view.rows.find((r) => r.key === 'textSpeed')!.value;
    const still = this.asking || this.choosing ? '' : JSON.stringify([this.sub, this.page, view, d.size, d.scale, d.unit, d.compact, d.frame, all.map((p) => p.section.label), settings.map((s) => [s.id, s.label(env), s.description(env), s.get(env), s.values(env), s.state?.(env), s.disabled?.(env), s.muted?.(env), s.kind === 'action' && s.danger?.(env)])]);
    if (still && still === this.still && this.drawn?.isConnected) {
      this.point(this.drawn, slots, speed);
      return this.drawn;
    }
    this.still = still;
    const root = h('div', 'os os-screen os-options');
    root.setAttribute('aria-label', this.sub ? S.cheats.title : view.title);
    if (phone) root.dataset.layout = 'phone';
    const panel = h('section', `os-win os-panel${this.sub ? ' cheats-page' : ''}`);
    root.append(panel);

    panel.append(this.sub ? titleTab(S.cheats.title, { icon: 'cheat', tone: 'system' }) : titleTab(S.options.tab, { icon: 'gear', tone: 'system' }));

    const pointed = (setting: Setting, slot: number) => {
      const row = settingRow(d, env, setting, slot, this.cursor === slot);
      // The mouse reads a row by pointing at it; off the rows the box is the cursor's again. A mouse that rests while
      // the keys or a redraw move the rows under it sends its old place again: that is not pointing.
      row.addEventListener('pointermove', (e) => {
        const mouse = `${e.screenX},${e.screenY}`;
        if (e.pointerType !== 'mouse' || mouse === this.mouse) return;
        this.mouse = mouse;
        describe(slot);
      });
      row.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && describe(this.cursor));
      return row;
    };
    // The sections; on the tab row the cursor is on the open page's tab. The Cheats page has its main switch there.
    if (this.sub) panel.append(h('div', 'cheats-main', pointed(settings[0]!, 0)));
    else {
      const strip = tabs(
        all.map((p) => ({ id: p.section.id, label: labelCase(p.section.label), icon: SECTION_ICONS[p.section.id] })),
        page.section.id,
        { label: S.options.sections, keyboard: false },
      );
      strip.classList.add('options-tabs');
      for (const [i, t] of [...strip.querySelectorAll<HTMLButtonElement>('[role="tab"]')].entries()) {
        t.classList.add('options-tab');
        t.dataset.section = all[i]!.section.id;
        tapOn(d, t, `settings:page:${i}`);
        if (this.cursor === 0 && i === this.page) t.classList.add('is-cursor');
      }
      panel.append(strip);
    }

    const list = scrolls(h('div', 'options-rows'));
    list.setAttribute('role', this.sub ? 'group' : 'tabpanel');
    list.setAttribute('aria-label', this.sub ? S.cheats.title : labelCase(page.section.label));
    // The list is a new element on every change: it stands where the last one was (focus.ts scrollToCursor).
    const place = this.place(env);
    if (place === this.drawnPage) list.dataset.scrollTop = String(this.drawn!.querySelector('.options-rows')!.scrollTop);
    if (this.tapped) list.style.scrollPadding = '0';
    this.drawnPage = place;
    // Slots count the tab strip (or the main switch) first, so the list's first setting is slot 1.
    let at = 1;
    const flow = h('div', 'options-flow');
    grouped(this.sub ? settings.slice(1) : settings).forEach((group, i) => {
      const box = h('section', 'os-list options-group');
      if (group.label) {
        const heading = h('h3', 'options-heading', group.label);
        heading.id = `options-group-${i}`;
        box.setAttribute('aria-labelledby', heading.id);
        box.append(heading);
      }
      if (group.note) {
        const note = h('p', 'options-note', group.note);
        note.id = `options-note-${i}`;
        box.setAttribute('aria-describedby', note.id);
        box.append(note);
      }
      for (const setting of group.settings) {
        const slot = at++;
        box.append(pointed(setting, slot));
      }
      flow.append(box);
    });
    list.append(flow);
    panel.append(list);

    // The description box: an action's result, a muted row's reason, or the row's help, typed at the Text speed; a
    // hovered row's at once, and on a phone, where the box is reading text (options.css).
    const desc = h('p', `os-win os-desc options-desc${this.status ? ' is-status' : ''}`);
    desc.dataset.frame = 'slim';
    desc.setAttribute('aria-live', 'polite');
    const help = (s: Slot) => (s.kind === 'setting' ? spokenText(s.setting.disabled?.(env) ?? s.setting.muted?.(env) ?? s.setting.description(env)) : s.kind === 'close' && !this.sub ? view.closeDescription : '');
    const describe = (at: number, speed?: number) => {
      const text = oneLine(this.status || help(slots[at]!));
      if (speed === undefined || phone || text === this.typed) desc.textContent = text;
      else typeText(desc, text, speed);
      this.typed = text;
    };
    this.describe = describe;
    describe(this.cursor, speed);
    // Nothing to say (the cursor on the tabs): a phone's list takes the box's room by touch.
    desc.classList.toggle('is-idle', !this.typed);
    panel.append(desc);

    // The footer: Back (the CLOSE slot).
    const back = backButton();
    back.classList.add('options-close');
    tapOn(d, back, this.sub ? 'settings:back' : 'close');
    if (slots[this.cursor]!.kind === 'close') {
      back.classList.add('is-cursor');
      back.setAttribute('aria-current', 'true');
    }
    panel.append(footer(back));

    if (this.asking) {
      const q = this.asking;
      const answer = (i: 0 | 1, text: string) => {
        const b = button(text, i === 0 ? { variant: q.danger ? 'solid-danger' : 'primary' } : {});
        b.classList.add('options-answer');
        tapOn(d, b, `settings:answer:${i === 0 ? 'yes' : 'no'}`);
        if (q.cursor === i) {
          b.classList.add('is-cursor');
          b.setAttribute('aria-current', 'true');
        }
        return b;
      };
      const { title, text = '', yes, no } = q.question;
      const layer = dialog(title, text, [answer(1, no), answer(0, yes)], q.question);
      layer.classList.add('options-question');
      // It opens once; later draws (the cursor moving) do not open it again.
      if (this.drawnQuestion !== q) layer.firstElementChild!.classList.add('os-enter');
      this.drawnQuestion = q;
      panel.append(layer);
    }
    if (this.choosing) {
      const c = this.choosing;
      const actions = c.actions.map((a, i) => {
        const b = button(a.label, a.danger ? { variant: 'danger' } : i === 0 ? { variant: 'primary' } : {});
        b.classList.add('options-sheet-action');
        tapOn(d, b, `settings:choose:${i}`);
        if (c.cursor === i) {
          b.classList.add('is-cursor');
          b.setAttribute('aria-current', 'true');
        }
        return b;
      });
      const [scrim, win] = sheet(c.title, [h('p', 'options-sheet-text', oneLine(c.text)), ...(c.facts ? factsBody(c.facts) : [])], actions, { icon: c.icon ?? 'mods' });
      win!.classList.add('options-sheet');
      const close = win!.querySelector<HTMLElement>('.os-tab .os-btn')!;
      tapOn(d, close, 'settings:choose:close');
      tapOn(d, scrim!, 'settings:choose:close');
      // It slides in once; later draws (the cursor moving) stand still.
      if (this.drawnSheet === c) win!.classList.add('is-drawn');
      this.drawnSheet = c;
      panel.append(scrim!, win!);
    }
    this.drawn = root;
    return root;
  }
}

/** German words a label in capitals keeps in lower case (all others are nouns, as in the ROM's KAMPFSTIL or TEXT-TEMPO). */
const GERMAN_LOWER = new Set(['der', 'die', 'das', 'des', 'dem', 'den', 'und', 'oder', 'im', 'in', 'am', 'an', 'auf', 'aus', 'bei', 'mit', 'von', 'vom', 'zu', 'zum', 'zur', 'für']);

/**
 * A label in capitals (ours, or the ROM's) in the game's casing; any other label is shown as written. All but German
 * are sentence case ("BATTLE STYLE" → "Battle style"); German capitalises each word and each part after a hyphen, as
 * its nouns are ("TEXT-TEMPO" → "Text-Tempo"), except the small words. ROM, HGSS, EV and IV stay in capitals. A Japanese
 * label is written as it shows.
 */
export const labelCase = (s: string): string => {
  if (language() === 'ja' || s !== s.toUpperCase()) return s;
  const lower = s.toLowerCase();
  const cased =
    language() === 'de'
      ? lower.replace(/(^|[\s-])([^\s-]+)/g, (_, sep: string, word: string) => sep + (sep !== '' && GERMAN_LOWER.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
      : lower.charAt(0).toUpperCase() + lower.slice(1);
  return cased.replace(/\b(rom|hgss|ev|iv)\b/gi, (word) => word.toUpperCase());
};

/** A sheet's named values and its titled lists. */
function factsBody({ rows, lists }: SheetFacts): HTMLElement[] {
  const value = (v: string | string[]) => (typeof v === 'string' ? h('dd', '', v) : h('dd', '', ...v.map((line) => h('div', '', line))));
  return [h('dl', 'options-facts', ...rows.flatMap(([label, v]) => [h('dt', '', label), value(v)])), ...lists.flatMap(({ title, items }) => [h('h4', 'options-facts-title', title), h('ul', 'options-facts-list', ...items.map((line) => h('li', '', line)))])];
}

/** The DS descriptions break lines for its window; ours wrap. */
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ');

/** A control's tap (`settings:` or the app's), never also the row's under it. */
function tapOn(d: DrawContext, e: HTMLElement, id: string): void {
  e.dataset.tap = id;
  e.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (e.getAttribute('aria-disabled') !== 'true') d.tap(id);
  });
}

/** One setting's row: its label, description and its control by kind. A tap on the row moves the cursor there. */
function settingRow(d: DrawContext, env: SettingsEnv, s: Setting, slot: number, cursor: boolean): HTMLElement {
  const off = s.disabled?.(env) ?? null;
  const muted = off ? null : (s.muted?.(env) ?? null);
  const label = labelCase(spokenText(s.label(env)));
  const v = s.get(env);
  const values = s.values(env).map(spokenText);
  const id = s.id;
  const pick = (value: number) => d.tap(`settings:value:${id}:${value}`);
  let control: HTMLElement;
  if (s.storage === 'save' && !env.hasSave) {
    // No save yet, so nothing is set: a new game would answer with its own.
    control = h('span', 'options-none', '–');
    control.setAttribute('aria-hidden', 'true');
  } else if (s.kind === 'slider') {
    const r = s.range!;
    control = slider(v, r.max, { label, min: r.min, step: r.step, keyboard: false, disabled: !!off, onSet: pick });
  } else if (s.kind === 'stepper') {
    control = cycle(values, v, { label, disabled: !!off, onStep: (delta) => d.tap(`settings:step:${id}:${delta}`) });
    for (const a of control.querySelectorAll<HTMLElement>('.arr')) {
      a.classList.add('options-step');
      a.dataset.tap = `settings:step:${id}:${a.classList.contains('prev') ? -1 : 1}`;
    }
    control.querySelector('.cv')!.classList.add('options-value', 'on');
  } else if (s.kind === 'toggle') {
    // The pack's ON and OFF (index 0 is ON).
    control = toggle(v === 0, { label, words: [values[0]!, values[1]!], disabled: !!off, onChange: (on) => pick(on ? 0 : 1) });
    control.classList.add('options-value');
  } else if (s.kind === 'action') {
    control = button(values[0]!, s.danger?.(env) ? { variant: 'danger' } : {});
    control.classList.add('options-value', 'action');
    if (off) control.setAttribute('aria-disabled', 'true');
    tapOn(d, control, `settings:value:${id}:0`);
    if (s.state) control = h('div', 'options-managed', h('span', 'options-state os-px', s.state(env)), control);
  } else {
    control = osPick(values, v, { label, keyboard: false, disabled: !!off, onPick: pick });
    for (const [i, b] of [...control.querySelectorAll<HTMLElement>('button')].entries()) {
      b.classList.add('options-value');
      b.dataset.tap = `settings:value:${id}:${i}`;
    }
  }
  // A working control's click is its own; a muted one's moves the cursor to the row and shows why.
  if (!off) control.addEventListener('click', (e) => e.stopPropagation());
  const told = s.told?.(env);
  const r = osRow(label, told ?? oneLine(spokenText(off ?? muted ?? s.description(env))), control, { disabled: !!off, muted: !!muted, cursor });
  r.classList.add('options-row', `kind-${s.kind}`);
  if (told) {
    r.classList.add('is-told');
    control.setAttribute('aria-describedby', r.querySelector('.desc')!.id);
  }
  r.querySelector('.lab')!.classList.add('options-label');
  r.dataset.setting = id;
  r.dataset.storage = s.storage;
  r.dataset.tap = `settings:row:${slot}`;
  r.dataset.slot = String(slot);
  r.setAttribute('role', 'group');
  r.setAttribute('aria-label', label);
  if (cursor) r.setAttribute('aria-current', 'true');
  r.addEventListener('click', () => d.tap(`settings:row:${slot}`));
  return r;
}
