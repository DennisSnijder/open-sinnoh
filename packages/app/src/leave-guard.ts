/**
 * Leaving the page while a game is played asks first. Closing, reloading and another address ask through the browser's own
 * question (`beforeunload`; its words are the browser's). Back asks ours: the game stands on a history entry of its own
 * (`ENTRY`) above the page's, so Back only steps down to the page, which steps up again and asks. "Leave" goes back past both.
 *
 * The entry is put there at a key, a tap or a pad's press in play: browsers skip one that a page made by itself. It is taken
 * away when the page opens again, so the title has one entry, and one Back leaves it. With nothing to go back to there is
 * none, but on Android, whose Back closes the app.
 *
 * OpenSinnoh's own reloads (an update, a mod turned on, EXIT) go through `reopen`, which asks nobody.
 *
 * What no page can ask about: an iPhone's or iPad's Safari has no `beforeunload` question, so a closed tab, a reload or a
 * typed address leaves at once there, as an app swiped away does on every phone. The suspend point (suspend.ts) is for those.
 */
const ENTRY = 'opensinnohPlay';
/** A step in the page's own history takes milliseconds: a browser that says nothing of it is not waited for longer. */
const STEP_MS = 500;
/** After "Leave" the game stands still this long: the page before is on its way. */
const LEAVE_MS = 3000;

const onEntry = (): boolean => (history.state as Record<string, unknown> | null)?.[ENTRY] === true;

/** OpenSinnoh itself leaves the page, or the player said so. */
let meant = false;

/** Opens the page again, at `url` when one is given (in the place of this one, with no way back to it). Nobody is asked. */
export function reopen(url?: string | URL): void {
  meant = true;
  const go = () => (url === undefined ? location.reload() : location.replace(url));
  if (!onEntry()) return go();
  const timer = setTimeout(go, STEP_MS);
  addEventListener('popstate', () => (clearTimeout(timer), go()), { once: true });
  history.back();
}

/** At the start of a page, before `guardPlay` listens: one reloaded in play still stands on the game's entry. The step down is no Back of the player's. */
export function dropPlayEntry(): void {
  if (!onEntry()) return;
  addEventListener('popstate', (e) => e.stopImmediatePropagation(), { once: true });
  history.back();
}

export interface PlayGuardDeps {
  /** A game is played: leaving would stop it. */
  playing(): boolean;
  /** Our question; true to leave. `signal`: Back once more, which puts the question away. */
  ask(signal: AbortSignal): Promise<boolean>;
  /** The game stands still while our question is open. */
  hold(on: boolean): void;
  /** The browser is about to ask, which stops the page: what is held down is let go of unheard. */
  stopping(): void;
  /** "Leave" with no page before this one: the title, where the next Back closes the app. */
  toTitle(): void;
}

/** Asks from now on whenever `playing`. Returns what a pad's press calls: the page gets no event for one. */
export function guardPlay(deps: PlayGuardDeps): () => void {
  let question: AbortController | null = null;
  addEventListener('beforeunload', (e) => {
    if (meant || !deps.playing()) return;
    e.preventDefault();
    deps.stopping();
  });
  const arm = () => {
    if (meant || onEntry() || !deps.playing() || navigator.userActivation?.isActive === false) return;
    if (history.length > 1 || navigator.userAgent.includes('Android')) history.pushState({ [ENTRY]: true }, '');
  };
  addEventListener('keydown', arm, true);
  addEventListener('pointerup', arm, true);

  const leave = async () => {
    meant = true;
    // The page's own entry and the game's; more than those, and one is before them.
    if (history.length > 2) history.go(onEntry() ? -2 : -1);
    else deps.toTitle();
    await new Promise((r) => setTimeout(r, LEAVE_MS));
    meant = false;
  };
  const askToLeave = async () => {
    question = new AbortController();
    deps.hold(true);
    if (await deps.ask(question.signal)) await leave();
    question = null;
    deps.hold(false);
  };
  addEventListener('popstate', () => {
    if (meant || onEntry()) return;
    // The game stopped meanwhile (a crash, an import that took its place): this Back is for the page before.
    if (!deps.playing()) return history.back();
    history.forward();
    if (question) question.abort();
    else void askToLeave();
  });
  // The dev server's reload after an edit.
  import.meta.hot?.on('vite:beforeFullReload', () => (meant = true));
  return arm;
}
