/**
 * The contest app (contracts `ContestView`; packages/menus contest/ owns the flow): DS windows on one 256×192 board over
 * the faded field, in the ROM's field frame and font. The heading window (rank and type), the round's own view (the
 * placeholder rounds: a message box; the round lanes add theirs here) and the message box. The final results are a scene
 * of their own (contest-results.ts). Taps: `next`.
 */
import type { ContestPlaceholderRoundView, ContestView } from '@opensinnoh/contracts';
import { framed, messageBox, type DrawContext, type Drawn } from './apps.ts';
import { actingScene } from './contest-acting.ts';
import { resultsScene } from './contest-results.ts';
import { atTiles, board, boardContext } from './board.ts';
import { el } from './core.ts';
import { contestVisual } from './contest-visual.ts';
import './contest.css';

/** The message box's tiles, as the field's (decomp 2, 19, 27 × 4 in its frame). */
const MESSAGE_TILES = [1, 18, 30, 6] as const;

export function contest(wide: DrawContext, v: ContestView): HTMLElement {
  // The visual round draws its own screens (contest-visual.ts).
  if (v.round && !v.round.placeholder && v.round.round === 'visual') return contestVisual(wide, v.round);
  const d = boardContext(wide);
  const root = board('mart mart-board contest-board');
  root.append(atTiles(framed(d, 'contest-heading', el('div', 'contest-rank', d.text(v.heading.rank)), el('div', 'contest-type', d.text(v.heading.type))), 1, 1, 30, 4));
  if (v.round?.placeholder) root.append(round(d, v.round));
  if (v.message) root.append(atTiles(messageBox(d, v.message.text, v.message.waiting), ...MESSAGE_TILES));
  return root;
}

/** A placeholder round's view: a message box only (the rounds with their own screens draw them: contest-dance.ts). */
function round(d: DrawContext, r: ContestPlaceholderRoundView): HTMLElement {
  const box = atTiles(messageBox(d, r.message.text, r.message.waiting), ...MESSAGE_TILES);
  box.dataset.round = r.round;
  box.dataset.placeholder = '';
  return box;
}

/** The contest app's layer: the acting round's stage and the final results are scenes, the rest the board. */
export function contestApp(d: DrawContext, v: ContestView): Drawn {
  if (v.round && !v.round.placeholder && v.round.round === 'acting') return { kind: 'scene', root: actingScene(d, v.round) };
  if (v.results) return { kind: 'scene', root: resultsScene(d, v) };
  return { kind: 'mart', root: contest(d, v) };
}
