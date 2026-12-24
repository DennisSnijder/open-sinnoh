/**
 * The save a reset goes back to the title with (the credits', the Battle Tower's REST) was not written: a dialog over the
 * stopped game says why and waits for "Try again". There is nothing to go on to without it: a reload would lose it.
 */
import { button, dialog, h, snapPixels } from '@opensinnoh/ui';
import { S } from './strings/index.ts';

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
