/**
 * The Modern party (modern.ts): the members as a list, the one under the cursor large on the stage, its facts (stats,
 * ability, item, moves) beside it, the action window in the plate's place. On a phone the six rows are the screen and the
 * action window is a sheet. A form change's particles play over the large picture, on a phone over the row's icon. The same `PartyView`, modes and taps as party.ts.
 *
 * The game's cursor walks a 2-column grid; this list is one column, so `partyListInput` turns up and down into the
 * presses that reach the next stop. What reaches the game is ordinary presses.
 */
import { genderMark, h, hpBar, icon, scrolls } from '@opensinnoh/ui';
import type { InputFrame, PartySlotView, PartyView } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import { ICON_ANIM, MARK_COUNT, hpColor, markCell, marksLabel } from './art.ts';
import type { DrawContext } from './apps.ts';
import { actions, footButton, frameOf, heldMark, item, line, plate, promptLine, prompts, screen, sheetFacts, stageScale, typeMark, type Frame } from './modern.ts';
import { burstCanvas } from './particles.ts';
import { STATUS_CELLS } from './party.ts';
import { baseText } from './strings.ts';
import { S } from '../strings/index.ts';

/** The status picture's name for a screen reader: the ROM's word. It has none for fainted; HP 0 says that. */
const STATUS_WORD: Partial<Record<PartySlotView['status'], string>> = {
  paralysis: 'MenuEntries_Text_Status_Paralyzed',
  freeze: 'MenuEntries_Text_Status_Frozen',
  sleep: 'MenuEntries_Text_Status_Asleep',
  poison: 'MenuEntries_Text_Status_Poisoned',
  toxic: 'MenuEntries_Text_Status_Poisoned',
  burn: 'MenuEntries_Text_Status_Burned',
};
const BAND = { max: 'high', green: 'high', yellow: 'mid', red: 'low' } as const;

/** The small pictures' scale (the status, a ball, the marks): a DS px is 2 CSS px, one dot. */
export const DOT_SCALE = 2;

const hp = (m: PartySlotView) => hpBar(m.hp, m.maxHp, BAND[hpColor(m.hp, m.maxHp)]);

/** The status as the game draws it: the build's own picture, its word and colour (packs without the sheet: nothing). */
export function statusMark(d: DrawContext, status: PartySlotView['status'], egg: boolean): HTMLElement | null {
  if (status === 'none' || egg) return null;
  const picture = d.art.cells('summary/status', [STATUS_CELLS[status]], DOT_SCALE);
  if (!picture) return null;
  const s = h('span', 'mm-status', picture);
  const word = STATUS_WORD[status];
  if (word) {
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', baseText(d.registries, word));
  } else s.setAttribute('aria-hidden', 'true');
  return s;
}

/** The six marks as the game draws them (`box/markings`), named for a screen reader; squares without the art. */
export function marks(d: DrawContext, markings: number): HTMLElement {
  const row = h(
    'span',
    'mm-marks',
    ...Array.from({ length: MARK_COUNT }, (_, i) => d.art.cells('box/markings', [markCell(markings, i)], DOT_SCALE) ?? h('span', `mm-markcss${(markings >> i) & 1 ? ' on' : ''}`)),
  );
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', marksLabel(markings));
  return row;
}

const level = (m: PartySlotView) => (m.egg ? null : h('span', 'os-num mm-lv', `${m.levelLabel}${m.level}`));
/** A name with the symbol in it (NIDORAN♂) says it already. */
const gender = (m: PartySlotView) => (m.gender === 'none' || /[♂♀]/.test(m.name) ? null : genderMark(m.gender));

function iconAnim(m: PartySlotView): number {
  if (m.egg) return ICON_ANIM.hpMax;
  if (m.status === 'fainted') return ICON_ANIM.fainted;
  if (m.status !== 'none') return ICON_ANIM.statused;
  return { max: ICON_ANIM.hpMax, green: ICON_ANIM.hpGreen, yellow: ICON_ANIM.hpYellow, red: ICON_ANIM.hpRed }[hpColor(m.hp, m.maxHp)];
}

function row(d: DrawContext, v: PartyView, f: Frame, i: number, m: PartySlotView): HTMLElement {
  const held = m.heldItem ? heldMark(d, m.heldItem) : null;
  const note = v.notes[i];
  const marks = [statusMark(d, m.status, m.egg), held].filter((n) => n !== null);
  const b = item(
    d,
    `slot:${i}`,
    [
      v.burst?.slot === i && f.layout === 'phone' ? h('span', 'mm-changing', d.art.pokemonIcon(m.species, m.form, iconAnim(m), m.egg), burstCanvas(d, v.burst, DOT_SCALE)) : d.art.pokemonIcon(m.species, m.form, iconAnim(m), m.egg),
      h('span', 'mm-st', h('span', 'mm-nl', line('lab', m.name), gender(m), level(m)), h('span', 'mm-nl', note ? line('mm-note', note) : m.egg ? null : hp(m), ...marks)),
    ],
    `mm-slot${v.moving === i ? ' is-moving' : ''}`,
    v.cursor === i && !v.menu,
    v.cursor === i,
  );
  b.dataset.species = m.species;
  return b;
}

/** The slot on the stage: the cursor's, and on CONFIRM and CANCEL the one it came from. */
let staged = 0;

/** That Pokémon on the stage: its picture on the plate, or the action window in the plate's place. */
function stage(d: DrawContext, v: PartyView, f: Frame, m: PartySlotView | null | undefined): Node[] {
  const menu = v.menu ? actions(d, v.menu, v.prompt).onStage() : null;
  if (!m) return menu ? [menu] : [];
  const scale = f.layout === 'side' ? SIDE_SCALE : stageScale(f, FRONT_PX);
  const front = d.art.pokemonFront(m.species, m.form, !!m.shiny, m.gender === 'female', scale, m.egg);
  const note = v.notes[staged];
  const types = m.sheet ? h('div', 'mm-nl mm-wrap', ...m.sheet.types.map((t) => typeMark(d, t.id, t.name)), statusMark(d, m.status, m.egg), m.capsule ? h('span', 'mm-heldname', icon('ball'), S.modern.capsule) : null) : null;
  return [
    h('span', 'mm-pic', front ?? d.art.pokemonIcon(m.species, m.form, ICON_ANIM.hpMax, m.egg), v.burst ? burstCanvas(d, v.burst, scale) : null),
    plate([line('lab', m.name), gender(m), level(m)].filter((n) => n !== null), [types, note ? line('mm-note', note) : m.egg ? null : hp(m)], !!menu),
    ...(menu ? [menu] : []),
  ];
}
/** A front picture's side in DS px. */
export const FRONT_PX = 80;
/** On a phone's side the picture stands in the narrow column, beside its facts. */
const SIDE_SCALE = 1;

export function modernParty(d: DrawContext, v: PartyView): HTMLElement {
  const f = frameOf(d);
  const phone = f.layout === 'phone';
  const rows = v.slots.map((m, i) => (m ? row(d, v, f, i, m) : h('div', 'mm-slot-empty')));
  const list = scrolls(h('div', 'os-list mm-list mm-party-list', ...rows));
  const foot: HTMLElement[] = [];
  if (v.confirm) foot.push(footButton(d, 'confirm', v.confirm, v.cursor === 6 && !v.menu, true, false));
  if (v.cancel) foot.push(footButton(d, 'cancel', v.cancel, v.cursor === (v.confirm ? 7 : 6) && !v.menu));
  if (v.cursor < 6) staged = v.cursor;
  const m = v.slots[staged];
  return screen({
    className: `mm-party mm-${v.mode}`,
    title: v.title,
    tone: 'team',
    icon: 'party',
    frame: f,
    main: [list],
    line: promptLine(v.menu ? '' : v.prompt),
    foot,
    ...(phone ? {} : { stage: stage(d, v, f, m), ...(m?.sheet ? { info: sheetFacts(d, m.sheet, m.heldItem) } : {}) }),
    extras: [...(v.menu && phone ? actions(d, v.menu, v.prompt).asSheet() : []), ...prompts(d, v)],
  });
}

/**
 * Up and down on the one-column list while the list has the cursor: the press or presses that move the game's
 * 2-column cursor one stop. Left and right do nothing here; held directions do not repeat (six rows).
 */
export function partyListInput(frame: InputFrame, v: PartyView): InputFrame {
  if (v.menu || v.message || v.yesNo) return frame;
  const members = v.slots.filter(Boolean).length;
  const stops = members + (v.confirm ? 2 : 1);
  const at = v.cursor < 6 ? v.cursor : v.confirm ? members + v.cursor - 6 : members;
  const moves = (b: Button): Button[] => {
    if (b === 'left' || b === 'right') return [];
    if (b === 'down') {
      if (at + 1 >= stops) return [];
      if (at % 2 === 0) return ['right'];
      return at + 2 < stops ? ['down', 'left'] : ['down'];
    }
    if (b === 'up') {
      if (at === 0) return [];
      return at % 2 === 1 ? ['left'] : ['up', 'right'];
    }
    return [b];
  };
  const dpad = (b: Button) => b === 'up' || b === 'down' || b === 'left' || b === 'right';
  return { ...frame, held: frame.held.filter((b) => !dpad(b)), pressed: frame.pressed.flatMap(moves) };
}
