/**
 * Screen-reader announcements for what the game draws on its canvas: the field's and the battle's message
 * boxes, the field's YES/NO and scripted menus, the battle card's cursor and the healthboxes, a place's name and the
 * blackout's words. One polite live region; the text is the game's own decoded text (never read from pixels). A message
 * page is announced once it has finished typing, never letter by letter. The DOM menu apps need none of this: their
 * cursor is the browser's focus.
 */
import type { BattleView } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { withoutColumns } from '@opensinnoh/text';
import { S } from '../strings/index.ts';
import { HP_BAR_PIXELS, hpPixels } from './art.ts';
import { el } from './core.ts';

/** A page that is not waiting for a key (it closes by itself) counts as finished after this long unchanged. */
const STABLE_MS = 1500;
/** Announcements kept in the region (older ones are dropped, so it never grows). */
const KEEP = 4;

const lines = (text: string) => text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** The live region (visually hidden). Each announcement is added as its own paragraph, and the browser reads what is added. */
export function liveRegion(): { el: HTMLElement; say(text: string): void } {
  const region = el('div', 'sr-only');
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-relevant', 'additions');
  return {
    el: region,
    say(text) {
      region.append(el('p', '', text));
      while (region.children.length > KEEP) region.firstElementChild!.remove();
    },
  };
}

/** The healthboxes on screen in words, the player's first. A foe's HP is no nearer than its bar shows it: to 5 %. */
export function healthLines({ battlers }: Pick<BattleView, 'battlers'>): string[] {
  return battlers
    .filter((b) => b.healthbox.visible)
    .sort((a, b) => (a.side === b.side ? a.battler - b.battler : a.side === 'player' ? -1 : 1))
    .map((b) => {
      const condition = b.hp === 0 ? S.aria.condition.fainted : b.status === 'none' ? null : S.aria.condition[b.status];
      const about = Math.min(95, Math.max(5, Math.round((hpPixels(b.hp, b.maxHp) / HP_BAR_PIXELS) * 20) * 5));
      const hp = b.side === 'player' ? S.aria.hpExact(b.hp, b.maxHp) : b.hp === b.maxHp ? S.aria.hpFull : S.aria.hpAbout(about);
      return `${[b.side === 'player' ? b.name : S.aria.foe(b.name), ...(b.hp ? [hp] : []), ...(condition ? [condition] : [])].join(', ')}.`;
    });
}

/** What the battle asks with the healthboxes in view: they are read out as one of these opens. */
const HEALTH_AT = new Set(['command', 'next', 'shift']);

export class Announcer {
  /** The message box's text now, when it last changed, and the text last announced. */
  private text = '';
  private changedAt = 0;
  private spoken = '';
  /** The lines of the page announced last while the same message stayed open (a scrolling page repeats its last line). */
  private previous: string[] = [];
  private choiceKey = '';
  /** The battle's prompts since its last turn have had the healthboxes read out. */
  private healthSaid = false;
  private readonly lastSaid = new Map<string, string>();

  /** `health`: the healthboxes' lines beside the canvas, to read again (none: no battle). */
  constructor(private readonly say: (text: string) => void, private readonly health: (lines: string[]) => void = () => {}) {}

  /** The healthboxes, once a turn: as the first of its prompts opens. Null: no battle. */
  healthboxes(view: BattleView | null): void {
    if (!view?.prompt) {
      this.healthSaid = false;
      if (!view) this.health([]);
      return;
    }
    if (this.healthSaid || !HEALTH_AT.has(view.prompt.kind)) return;
    this.healthSaid = true;
    const lines = healthLines(view);
    this.health(lines);
    this.say(lines.join(' '));
  }

  /** A line said when it changes: `what` names it (a place's name, the objective). Null: it is gone, and is said again when it is back. */
  line(what: string, text: string | null): void {
    if (text === null) return void this.lastSaid.delete(what);
    if (this.lastSaid.get(what) === text) return;
    this.lastSaid.set(what, text);
    this.say(text);
  }

  /** The message box's decoded text now (null: none is open) and whether the page waits for a key or is complete. Call every frame. */
  message(text: string | null, finished: boolean, now: number): void {
    if (text === null || text === '') {
      this.text = '';
      this.spoken = '';
      this.previous = [];
      return;
    }
    if (text !== this.text) {
      this.text = text;
      this.changedAt = now;
      this.spoken = '';
    }
    if (this.spoken === text || !(finished || now - this.changedAt >= STABLE_MS)) return;
    this.spoken = text;
    const page = lines(text);
    // A page that scrolls keeps its last line: only the new lines are read.
    let skip = 0;
    for (let k = Math.min(this.previous.length, page.length - 1); k > 0; k--) {
      if (this.previous.slice(-k).every((l, i) => l === page[i])) {
        skip = k;
        break;
      }
    }
    this.previous = page;
    this.say(page.slice(skip).join(' '));
  }

  /** The row the cursor is on in a choice (a YES/NO, a menu): announced when it changes; null when none is open. */
  choice(key: string, text: string | null): void {
    if (text === null) {
      this.choiceKey = '';
      return;
    }
    const next = `${key}|${text}`;
    if (next === this.choiceKey) return;
    this.choiceKey = next;
    this.say(text);
  }
}

/** A button's name as a screen reader says it. */
export const spokenName = (e: Element | null): string | null => e?.getAttribute('aria-label') ?? (e?.textContent?.trim() || null);

/** What the game shows now that needs announcing: the message page (decoded text) and the cursor row, if any. */
export function announceFrame(a: Announcer, game: Game, battleCursor: string | null, now: number): void {
  const battle = game.inBattle() ? game.battle?.view() : null;
  if (battle) {
    a.message(battle.message?.text ?? null, battle.message?.done ?? false, now);
    a.healthboxes(battle);
    a.choice('battle', battleCursor);
    return;
  }
  a.healthboxes(null);
  a.line('place', game.mapPopup()?.name ?? null);
  a.line('blackout', game.blackOutScreen()?.text.replace(/\s+/g, ' ').trim() ?? null);
  const view = game.scripts.view();
  a.message(view.message ? withoutColumns(view.message.text) : null, view.message?.waitingForInput ?? false, now);
  if (view.yesNo) a.choice('yesno', view.yesNo.cursor === 0 ? view.yesNo.yes : view.yesNo.no);
  else if (view.menu) a.choice('menu', S.aria.entryOf(withoutColumns(view.menu.entries[view.menu.cursor]!), view.menu.cursor + 1, view.menu.entries.length));
  else a.choice('', null);
}
