/**
 * The save a reset goes back to the title with (the credits', the Battle Tower's REST) was not written: a dialog over the
 * stopped game says why and waits for "Try again". There is nothing to go on to without it: a reload would lose it.
 * Its shell also asks the title's questions: whether to go on with a save that would lose something (save-copy.ts), and
 * whether to turn on a mod the save was made with (mods-start.ts). And, over the game, whether to leave it (leave-guard.ts).
 */
import { button, dialog, h, snapPixels } from '@opensinnoh/ui';
import { controls } from './input.ts';
import type { Question } from './question.ts';
import { S } from './strings/index.ts';

/**
 * A question over the title (OPTIONS asks its own): opens on its safe answer, which Escape is too; a gamepad moves in it as in any of
 * our screens (pad-nav.ts). The keys stay with it: the menu behind does not see them.
 */
export const askOver = async (q: Question): Promise<boolean> => (await ask(q, false)) === true;

/** A question over the title with nothing to lose: opens on yes; null when the player goes back without an answer. */
export const askCalmly = (q: Question): Promise<boolean | null> => ask(q, true);

/** Whether to leave the game, over it: opens on staying, and red only when something is lost. `signal` answers no. */
export const askLeave = async (q: Question, signal: AbortSignal): Promise<boolean> => (await ask(q, false, signal)) === true;

function ask(q: Question, calm: boolean, signal?: AbortSignal): Promise<boolean | null> {
  return new Promise((resolve) => {
    const answer = (a: boolean | null) => () => {
      box.remove();
      resolve(a);
    };
    signal?.addEventListener('abort', answer(null));
    const no = button(q.no, { ...(calm || q.loss ? {} : { variant: 'primary' }), onClick: answer(false) });
    // A pad's B answers no, but where no is an answer of its own.
    if (!calm) no.dataset.padBack = '';
    const yes = button(q.yes, { ...(calm ? { variant: 'primary' } : q.loss ? { variant: 'solid-danger' } : {}), onClick: answer(true) });
    const box = h('section', 'os os-screen save-retry', dialog(q.title, q.text ?? '', [no, yes], q));
    // Every key is the question's: Tab and the arrows go to the other answer, the player's own A and B answer as they do in OPTIONS.
    box.addEventListener('keydown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const key = controls.keyMap()[e.code];
      if (e.key === 'Escape' || key === 'b') answer(null)();
      else if (e.key === 'Enter' || e.key === ' ' || key === 'a' || key === 'start') (document.activeElement as HTMLElement).click();
      else if (e.key === 'Tab' || key === 'up' || key === 'down' || key === 'left' || key === 'right') (document.activeElement === no ? yes : no).focus();
    });
    // A press beside the answers would take the focus off them, and every key with it.
    box.addEventListener('mousedown', (e) => {
      if (!(e.target as HTMLElement).closest('button')) e.preventDefault();
    });
    document.body.append(box);
    (calm ? yes : no).focus();
    snapPixels(box);
  });
}

/** Shows `message` until the player asks to try again. */
export function askRetry(message: string): Promise<void> {
  return new Promise((resolve) => {
    const again = button(S.storage.tryAgain, {
      icon: 'reset',
      variant: 'primary',
      onClick: () => {
        box.remove();
        resolve();
      },
    });
    const box = h('section', 'os os-screen save-retry', dialog(S.storage.notSaved, message, [again]));
    document.body.append(box);
    again.focus();
    snapPixels(box);
  });
}
