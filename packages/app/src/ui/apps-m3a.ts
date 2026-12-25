/**
 * The trainer card on its DS screens (decomp applications/trainer_case): the card (the top screen: the ROM card
 * with its rows, the portrait and the signature at their DS places) and the badge case (the touch screen: the
 * case's art, the badges at sBadgeCoordinates, its button closing the card), two boards at the UI unit side by
 * side or stacked, as compare mode's. Signing puts the prompt, DONE, the message and YES/NO on the case. A phone held
 * sideways, with no room for both, shows one at a time (`cardTurn`), and signing's windows on the card's upper half. As in
 * apps.ts nothing else here keeps state: each view is redrawn when it changes and every control sends its tap id.
 * Without the art (the fixture) our own CSS stands in at the same places.
 */
import { decodeSignature, SIGNATURE_HEIGHT, SIGNATURE_WIDTH, type AppView, type AppYesNo, type InputFrame, type TrainerCardView } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import { framed, messageBox, stop, type DrawContext } from './apps.ts';
import { at, atTiles, board, boardContext, dsPair, pairTooSmall } from './board.ts';
import { el } from './core.ts';
import type { Palette } from './pixel-font.ts';
import { bgPicture, playing, sprite, tapButton } from './sprites.ts';
import { S } from '../strings/index.ts';

/** Front: ID, name, money, Pokédex, score (17 tiles wide), time, adventure started (28 tiles) at card_text.c's windows; `started` is the last. */
const FRONT_ROWS: [y: number, w: number][] = [[32, 136], [48, 136], [72, 136], [96, 136], [120, 136], [144, 224], [160, 224]];
/** Back: Hall of Fame debut, times linked, link battles, link trades. */
const BACK_ROWS: [y: number, w: number][] = [[16, 224], [56, 224], [72, 224], [88, 224]];
/** Decomp TrainerCase_DisplaySignature: the signature's tiles at tile (4, 14). */
const SIGNATURE_AT = { x: 32, y: 112 };
/** The signature's colour: index 1 of the card BG palette (trainer_card_normal colour 1, the same in every card level). */
const SIGNATURE_INK = '#737373';
/** sprites.c sBadgeCoordinates (decomp BADGE_ID_* order). */
const BADGES: [number, number][] = [[24, 40], [80, 40], [136, 40], [192, 40], [24, 72], [80, 72], [136, 72], [192, 72]];
/** Sixteen badges (HeartGold: Johto's eight over Kanto's), each row of eight 28 px apart; no ROM art for them yet. */
const BADGES_16: [number, number][] = Array.from({ length: 16 }, (_, i) => [16 + (i % 8) * 28, i < 8 ? 40 : 96]);
/** An expansion's page of the case, drawn by us (but the badges, from its own ROM's sheet): four columns, each badge over its name; the title; the page button. */
const EXTRA = { badge: (i: number) => [22 + (i % 4) * 60, i < 4 ? 40 : 92] as const, title: [12, 12, 150, 16], turn: [172, 4, 80, 30] } as const;
/** The case's button (the badge_case art's bottom centre), which closes the card. */
const CASE_BUTTON = [112, 152, 32, 32] as const;
type Place = [x: number, y: number, w: number, h: number];
interface SignPlaces {
  done: Place;
  yesNo: Place;
  message: Place;
}
/** Signing on the case: DONE, YES/NO (the standard YES/NO window), the prompt or message box along the bottom. */
const SIGN: SignPlaces = { done: [184, 120, 64, 20], yesNo: [22, 12, 9, 6], message: [0, 18, 32, 6] };
/** The same on the card shown alone, clear of the signature's box. */
const SIGN_ALONE: SignPlaces = { done: [184, 60, 64, 20], yesNo: [22, 6, 9, 6], message: [0, 0, 32, 6] };
/** The arrow between the card and the case where they show one at a time, on the edge they turn over. */
const TURN = { card: [236, 72, 20, 48], case: [0, 72, 20, 48] } as const;

/** Where the card and the case show one at a time, which one does. */
const turn = { alone: false, side: 'card' as 'card' | 'case' };

/** What the drawing adds to the view (ui/index.ts redraws when it changes). */
export const cardShown = () => (turn.alone ? turn.side : '');

/**
 * One tick while the card may be open: shown one at a time, right goes from the card to the case and left back (an
 * expansion's page of the case comes after it, the model's own turn), and A on the case goes back to the card.
 */
export function cardTurn(frame: InputFrame, v: AppView | null): InputFrame {
  if (v?.app !== 'trainer-card' || v.signing) {
    turn.side = 'card';
    return frame;
  }
  if (!turn.alone) return frame;
  const has = (b: Button) => frame.pressed.includes(b);
  const without = (...taken: Button[]) => ({ ...frame, pressed: frame.pressed.filter((b) => !taken.includes(b)) });
  if (turn.side === 'card') {
    if (has('right')) turn.side = 'case';
    return without('left', 'right');
  }
  if (!has('a') && (!has('left') || v.extra?.open)) return frame;
  turn.side = 'card';
  return without('a', 'left');
}

function turnButton(to: 'card' | 'case'): HTMLElement {
  const b = el('button', `card-turn ${to === 'case' ? 'next' : 'prev'}`);
  b.type = 'button';
  b.dataset.focus = 'card-turn';
  b.setAttribute('aria-label', to === 'case' ? S.aria.next : S.aria.previous);
  b.addEventListener('click', () => { turn.side = to; });
  return b;
}

function signatureCanvas(hex: string | null, u: number): HTMLCanvasElement {
  const dpr = devicePixelRatio || 1;
  const k = Math.round(u * dpr);
  const canvas = el('canvas', 'signature-art');
  canvas.width = SIGNATURE_WIDTH * k;
  canvas.height = SIGNATURE_HEIGHT * k;
  canvas.style.width = `${(SIGNATURE_WIDTH * k) / dpr}px`;
  canvas.style.height = `${(SIGNATURE_HEIGHT * k) / dpr}px`;
  canvas.setAttribute('aria-hidden', 'true');
  const g = canvas.getContext('2d')!;
  g.fillStyle = SIGNATURE_INK;
  const px = decodeSignature(hex);
  for (let y = 0; y < SIGNATURE_HEIGHT; y++) for (let x = 0; x < SIGNATURE_WIDTH; x++) if (px[y * SIGNATURE_WIDTH + x]) g.fillRect(x * k, y * k, k, k);
  return canvas;
}

/**
 * The live pen stroke. Every pen tap changes the view and redraws the card, so the stroke follows the
 * pointer on the document and maps it onto whichever `.signature-pad` is current.
 */
let stroke: { pointer: number; tap: (id: string) => void } | null = null;

function penTap(e: PointerEvent): string | null {
  const pad = document.querySelector<HTMLElement>('.signature-pad');
  if (!pad) return null;
  const r = pad.getBoundingClientRect();
  return `pen:${Math.floor(((e.clientX - r.left) / r.width) * SIGNATURE_WIDTH)},${Math.floor(((e.clientY - r.top) / r.height) * SIGNATURE_HEIGHT)}`;
}

/** A drag over the badge case, rubbing the badges: the case's place as it started, for the document's listeners. */
let cloth: { pointer: number; case: DOMRect; tap(id: string): void } | null = null;
function onRub(e: PointerEvent): void {
  if (e.pointerId !== cloth?.pointer) return;
  const r = cloth.case;
  cloth.tap(`rub:${Math.floor(((e.clientX - r.left) / r.width) * 256)},${Math.floor(((e.clientY - r.top) / r.height) * 192)}`);
}
function onRubEnd(e: PointerEvent): void {
  if (e.pointerId !== cloth?.pointer) return;
  cloth.tap('rub-end');
  cloth = null;
  document.removeEventListener('pointermove', onRub);
  document.removeEventListener('pointerup', onRubEnd);
  document.removeEventListener('pointercancel', onRubEnd);
}

function onPenMove(e: PointerEvent): void {
  if (e.pointerId !== stroke?.pointer) return;
  const t = penTap(e);
  if (t) stroke.tap(t);
}

function onPenUp(e: PointerEvent): void {
  if (e.pointerId !== stroke?.pointer) return;
  stroke.tap('pen-up');
  stroke = null;
  document.removeEventListener('pointermove', onPenMove);
  document.removeEventListener('pointerup', onPenUp);
  document.removeEventListener('pointercancel', onPenUp);
}

function signaturePad(d: DrawContext, hex: string | null): HTMLElement {
  const pad = el('div', 'signature-pad', signatureCanvas(hex, d.unit));
  pad.setAttribute('aria-label', S.aria.signature);
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (stroke) return;
    stroke = { pointer: e.pointerId, tap: d.tap };
    document.addEventListener('pointermove', onPenMove);
    document.addEventListener('pointerup', onPenUp);
    document.addEventListener('pointercancel', onPenUp);
    onPenMove(e);
  });
  return pad;
}

/** The card: the ROM card picture (by side and level), its rows, the portrait or the signature; a tap flips it. */
function cardBoard(d: DrawContext, v: TrainerCardView): HTMLElement {
  const cell = `${v.side}_${v.pokedex ? v.stars : 'nodex'}`;
  const art = d.art.sheet('trainer_case/card');
  const colors = art?.textColors?.[art.names!.indexOf(cell)];
  const ink: Palette = colors ? [colors.fg, colors.shadow] : 'ink';
  const root = board(`trainer-card ${v.side} stars-${v.stars}${art ? ' rom' : ''}`);
  const screen = bgPicture(d, 'trainer_case/top_screen', 0, 0, 'card-screen');
  if (screen) root.append(screen);
  if (art) root.append(at(el('span', 'card-art', d.art.cells('trainer_case/card', [cell], d.unit)!), 0, 0, 256, 192));
  if (!v.signing) root.append(at(tapButton(d, 'flip', 'card-flip', [], S.aria.flipCard), 0, 0, 256, 192));
  const fields = v.side === 'front' ? [...v.fields, v.started] : v.back;
  const rows = v.side === 'front' ? FRONT_ROWS : BACK_ROWS;
  fields.forEach((f, i) => {
    const [y, w] = rows[i]!;
    root.append(at(el('div', 'card-row', d.text(f.label, ink), d.text(f.value, ink)), 16, y, w, 16));
  });
  if (v.side === 'front') {
    const p = d.art.sheet(`trainer_case/portrait_${v.gender}`)?.cells[0];
    const pic = p && d.art.cells(`trainer_case/portrait_${v.gender}`, [0], d.unit);
    if (pic) root.append(at(el('div', 'card-portrait-art', pic), -p.ox, -p.oy, p.w, p.h));
  } else {
    const sig = v.signing ? signaturePad(d, v.signature) : tapButton(d, 'sign', 'card-sign', [signatureCanvas(v.signature, d.unit)], S.aria.signCard);
    root.append(at(sig, SIGNATURE_AT.x, SIGNATURE_AT.y, SIGNATURE_WIDTH, SIGNATURE_HEIGHT));
  }
  return root;
}

function yesNoWindow(d: DrawContext, yn: AppYesNo): HTMLElement {
  return framed(d, 'yes-no', stop(d, 'yes', [d.text(yn.yes)], 'menu-entry', yn.cursor === 0), stop(d, 'no', [d.text(yn.no)], 'menu-entry', yn.cursor === 1));
}

/** The button that turns the case to an expansion's page and back. */
function turnCase(d: DrawContext, open: boolean, title: string): HTMLElement {
  return at(tapButton(d, 'case', 'case-turn', [d.text(open ? S.aria.back : title)]), ...EXTRA.turn);
}

/** An expansion's page of the case (Johto's badges): its title, the eight with their names, the case's button. */
function extraCaseBoard(d: DrawContext, v: TrainerCardView, page: NonNullable<TrainerCardView['extra']>): HTMLElement {
  const root = board('badge-case extra');
  root.setAttribute('aria-label', `${page.title}: ${page.badges.filter((b) => b.got).length} / ${page.badges.length}`);
  root.append(at(el('span', 'case-css'), 0, 0, 256, 192), at(el('div', 'case-title', d.text(page.title)), ...EXTRA.title), turnCase(d, true, page.title));
  page.badges.forEach((b, i) => {
    const [x, y] = EXTRA.badge(i);
    const picture = b.got && page.art ? sprite(d, page.art, i, x + 16, y + 16, 'badge-slot got rom') : null;
    root.append(picture ?? at(el('span', `badge-slot css ${b.got ? 'got' : 'empty'}`), x, y, 32, 32));
    if (b.got) root.append(at(el('div', 'badge-name', d.text(b.name)), x - 14, y + 33, 60, 16));
  });
  root.append(at(tapButton(d, 'done', 'case-button plain', [d.text(v.done)], v.done), 88, 160, 80, 28));
  return root;
}

/** The polish level that sparkles, and with it the badge's brightest palette (sprites.c: 3 − level: cell row 0). */
const BRIGHT = 3;
/** A badge's touch rectangle (main.c), its sparkles at its corner. */
const TOUCH = 40;
const touchAt = (i: number): [number, number] => [BADGES[i]![0], i < 4 ? 40 : 96];
/** The sparkles over a bright badge: two, or four (`trainer_case/sparkles`' animations), as they turn. */
function sparkles(d: DrawContext, anim: number, x: number, y: number): HTMLElement[] {
  return playing(d, 'trainer_case/sparkles', anim, x, y, 'badge-sparkles');
}

/** The badge case: its art, the badges got, its button (closes); while signing, the prompt, DONE and the confirmation. */
function caseBoard(d: DrawContext, v: TrainerCardView): HTMLElement {
  if (v.extra?.open && !v.signing) return extraCaseBoard(d, v, v.extra);
  const root = board('badge-case');
  const bg = bgPicture(d, 'trainer_case/case', 0, 0, 'case-art');
  root.append(bg ?? at(el('span', 'case-css'), 0, 0, 256, 192));
  root.setAttribute('aria-label', `${v.badges.filter(Boolean).length} / ${v.badges.length}`);
  const slots = v.badges.length === 16 ? BADGES_16 : BADGES;
  v.badges.forEach((got, i) => {
    if (!got) return;
    const [x, y] = slots[i]!;
    const level = v.polish?.[i] ?? BRIGHT - 1;
    const badge = v.badges.length === 16 ? null : sprite(d, 'trainer_case/badges', 8 * Math.max(0, BRIGHT - level) + i, x, y, 'badge-slot got rom');
    root.append(badge ?? at(el('span', 'badge-slot got css'), x, y, v.badges.length === 16 ? 24 : 32, v.badges.length === 16 ? 24 : 32));
    if (level >= BRIGHT) root.append(...sparkles(d, level - BRIGHT, ...touchAt(i)));
  });
  if (v.polish && !v.signing) {
    root.classList.add('polishing');
    root.addEventListener('pointerdown', (e) => {
      if (cloth || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const r = root.getBoundingClientRect();
      const [px, py] = [((e.clientX - r.left) / r.width) * 256, ((e.clientY - r.top) / r.height) * 192];
      const i = BADGES.findIndex((_, n) => { const [x, y] = touchAt(n); return px >= x && px < x + TOUCH && py >= y && py < y + TOUCH; });
      if (v.badges[i]) d.tap(`badge:${i}`);
      cloth = { pointer: e.pointerId, case: r, tap: d.tap };
      document.addEventListener('pointermove', onRub);
      document.addEventListener('pointerup', onRubEnd);
      document.addEventListener('pointercancel', onRubEnd);
      onRub(e);
    });
  }
  if (v.signing) {
    root.append(...signing(d, v.signing, SIGN));
    return root;
  }
  if (v.extra) root.append(turnCase(d, false, v.extra.title));
  root.append(at(tapButton(d, 'done', 'case-button', [el('span', 'sr-only', v.done)], v.done), ...CASE_BUTTON));
  return root;
}

/** Signing's DONE, YES/NO and prompt or message. */
function signing(d: DrawContext, s: NonNullable<TrainerCardView['signing']>, places: SignPlaces): HTMLElement[] {
  return [
    at(stop(d, 'done', [d.text(s.done)], 'card-done', true), ...places.done),
    ...(s.yesNo ? [atTiles(yesNoWindow(d, s.yesNo), ...places.yesNo)] : []),
    atTiles(messageBox(d, s.message ?? { text: s.prompt, waiting: false }), ...places.message),
  ];
}

export function trainerCard(wide: DrawContext, v: TrainerCardView): HTMLElement {
  const d = boardContext(wide);
  turn.alone = pairTooSmall(d);
  const root = turn.alone ? cardAlone(d, v) : dsPair(d, `card-sheet${v.signing ? ' signing' : ''}`, cardBoard(d, v), caseBoard(d, v));
  if (d.art.sheet('trainer_case/top_screen')) Object.assign(root.dataset, turn.alone ? { backdrop: `trainer_case/${turn.side === 'case' ? 'case' : 'top_screen'}` } : { backdrop: 'trainer_case/top_screen', backdropBottom: 'trainer_case/case' });
  root.setAttribute('aria-label', v.title);
  return root;
}

/** The card or the case at the full unit, with the arrow to the other. */
function cardAlone(d: DrawContext, v: TrainerCardView): HTMLElement {
  if (turn.side === 'case') {
    const root = caseBoard(d, v);
    root.classList.add('ds-screen', 'card-sheet');
    root.append(at(turnButton('card'), ...TURN.case));
    return root;
  }
  const root = cardBoard(d, v);
  root.classList.add('ds-screen', 'card-sheet');
  if (v.signing) root.append(...signing(d, v.signing, SIGN_ALONE));
  else root.append(at(turnButton('case'), ...TURN.card));
  return root;
}
