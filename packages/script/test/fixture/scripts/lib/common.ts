// Shared by the fixture's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { flag, label, text, variable, type Script, type Text } from '@opensinnoh/script';

export const t = (name: string) => text(`fixture:${name}`);
export const v = (name: string) => variable(`fixture:${name}`);
export const f = (name: string) => flag(`fixture:${name}`);
export const RESULT = v('VAR_RESULT');

/** A line in the message box, waited on and closed. */
export function say(s: Script, line: Text): void {
  s.message(line);
  s.waitButton();
  s.closeMessage();
}

/** The most common label: lock, (face the player,) say one line, release. */
export const talk = (id: string, line: Text, opts: { face?: boolean } = {}) =>
  label(`fixture:${id}`, (s) => {
    s.lockAll();
    if (opts.face) s.facePlayer();
    say(s, line);
    s.releaseAll();
    s.end();
  });
