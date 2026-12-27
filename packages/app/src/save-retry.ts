/**
 * The save a reset goes back to the title with (the credits', the Battle Tower's REST) was not written: a dialog over the
 * stopped game says why and waits for "Try again". There is nothing to go on to without it: a reload would lose it.
 * Its shell also asks the title's one question: whether to go on with a save that would lose something (save-copy.ts).
 */
import { button, dialog, h, snapPixels } from '@opensinnoh/ui';
import { controls } from './input.ts';
import type { Question } from './question.ts';
import { S } from './strings/index.ts';

/**
 * A question over the title (OPTIONS asks its own): opens on its safe answer, which Escape is too; a gamepad moves in it as in any of
 * our screens (pad-nav.ts). The keys stay with it: the menu behind does not see them.
 */
export function askOver(q: Question): Promise<boolean> {
  return new Promise((resolve) => {
    const answer = (yes: boolean) => () => {
      box.remove();
      resolve(yes);
    };
    const no = button(q.no, { onClick: answer(false) });
    const yes = button(q.yes, { variant: 'solid-danger', onClick: answer(true) });
    const box = h('section', 'os os-screen save-retry', dialog(q.title, q.text ?? '', [no, yes], q));
    // Every key is the question's: Tab and the arrows go to the other answer, the player's own A and B answer as they do in OPTIONS.
    box.addEventListener('keydown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const key = controls.keyMap()[e.code];
      if (e.key === 'Escape' || key === 'b') answer(false)();
      else if (e.key === 'Enter' || e.key === ' ' || key === 'a' || key === 'start') (document.activeElement as HTMLElement).click();
      else if (e.key === 'Tab' || key === 'up' || key === 'down' || key === 'left' || key === 'right') (document.activeElement === no ? yes : no).focus();
    });
    document.body.append(box);
    no.focus();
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
