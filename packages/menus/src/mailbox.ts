/**
 * The player's PC's MAILBOX (decomp unk_020722AC.c, ScrCmd_1B3), over the field: the writers' names and CANCEL, then per Mail
 * READ, ERASE, GIVE, CANCEL.
 * - ERASE loses the message, then asks whether a Pokémon should hold the stationery (a new Mail is written on it); else it
 *   goes to the Bag, or is thrown away when that is full.
 * - GIVE hands the written Mail to a party member with empty hands.
 * The app closes on CANCEL and once the mailbox is empty.
 */
import type { MailboxView } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import { eraseMail } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import { Dialog } from './dialog.ts';
import { readMailScreen } from './mail.ts';
import { partyScreen } from './party.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';
import { MenuText } from './strings.ts';

type Input = { button: Button } | { tap: string };

const message = (n: number) => `pl_msg_00000408_${String(n).padStart(5, '0')}`;
const TEXT = { title: message(0), read: message(1), erase: message(2), give: message(3), cancel: message(4), what: message(6), lost: message(7), erased: message(8), toBag: message(9), discarded: message(10), stopped: message(11) } as const;
/** The names shown at once. */
const VISIBLE = 7;

export function mailboxScreen(ctx: MenuContext): Screen {
  const t = new MenuText(ctx.registries, Object.values(TEXT));
  const dialog = new Dialog(ctx.text.t('yes'), ctx.text.t('no'), (n) => menuSe(ctx, n));
  const mails = () => ctx.state.mailbox;
  let cursor = 0;
  let top = 0;
  /** The open Mail's actions. */
  let menu: { cursor: number } | null = null;
  const show = (row: number) => {
    cursor = Math.max(0, Math.min(mails().length, row));
    top = Math.max(0, Math.min(Math.max(0, mails().length + 1 - VISIBLE), cursor < top ? cursor : cursor >= top + VISIBLE ? cursor - VISIBLE + 1 : top));
  };
  const say = (name: string, then?: () => Step): Step => dialog.say(t.messagePages(name), then);
  /** Back to the names after a Mail left (or closed: none is left). */
  const list = (): Step => {
    if (!mails().length) return 'pop';
    show(Math.min(cursor, mails().length - 1));
    return;
  };
  const toBag = (index: number): Step => say(eraseMail(ctx.state, ctx.registries, index) ? TEXT.toBag : TEXT.discarded, list);

  const read = (index: number): Step => ({ push: readMailScreen(ctx, mails()[index]!) });
  const erase = (index: number): Step =>
    dialog.confirm(t.messagePages(TEXT.lost), (sure) => {
      if (!sure) return;
      return dialog.confirm(t.messagePages(TEXT.erased), (hold) => {
        if (!hold) return toBag(index);
        const given = (ok: boolean): Step => (then = () => (ok ? list() : toBag(index)), 'pop');
        return { push: partyScreen(ctx, { kind: 'paper', item: mails()[index]!.item, mailbox: index, done: given }) };
      });
    });
  const give = (index: number): Step => ({
    push: partyScreen(ctx, { kind: 'mailbox', index, done: (ok) => ((then = () => (ok ? list() : say(TEXT.stopped))), 'pop') }),
  });
  /** What the party's answer does here once it closed. */
  let then: (() => Step) | null = null;

  const ACTIONS: { label: string; run: (index: number) => Step }[] = [
    { label: t.message(TEXT.read), run: read },
    { label: t.message(TEXT.erase), run: erase },
    { label: t.message(TEXT.give), run: give },
    { label: t.message(TEXT.cancel), run: () => undefined },
  ];
  const act = (n: number): Step => {
    menuSe(ctx, 1500);
    menu = null;
    return ACTIONS[n]!.run(cursor);
  };
  const select = (row: number): Step => {
    menuSe(ctx, 1500);
    show(row);
    if (row === mails().length) return 'pop';
    menu = { cursor: 0 };
    return;
  };

  return {
    view: (): MailboxView => ({
      app: 'mailbox',
      title: t.message(TEXT.title),
      rows: mails().map((m) => ({ name: m.writer.name, gender: m.writer.gender })),
      cancel: t.message(TEXT.cancel),
      cursor,
      top,
      visible: VISIBLE,
      menu: menu ? { entries: ACTIONS.map((a) => ({ label: a.label })), cursor: menu.cursor } : null,
      message: dialog.message() ?? (menu ? { text: t.message(TEXT.what, mails()[cursor]!.writer.name), waiting: false } : null),
      yesNo: dialog.yesNo(),
    }),
    resume(): Step {
      const next = then;
      then = null;
      return next?.();
    },
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if (menu) {
        if ('tap' in i) {
          if (i.tap === 'back') return act(ACTIONS.length - 1);
          const n = tapIndex(i.tap, 'menu');
          return n !== null && n >= 0 && n < ACTIONS.length ? act(n) : undefined;
        }
        if (i.button === 'a') return act(menu.cursor);
        if (i.button === 'b') return act(ACTIONS.length - 1);
        if (i.button === 'up' || i.button === 'down') {
          menuSe(ctx, 1500);
          menu.cursor = moveCursor(menu.cursor, ACTIONS.length, 1, i.button);
        }
        return;
      }
      if ('tap' in i) {
        if (i.tap === 'cancel' || i.tap === 'back') return select(mails().length);
        if (i.tap === 'up' || i.tap === 'down') return void show(i.tap === 'up' ? top - 1 : top + VISIBLE);
        const n = tapIndex(i.tap, 'row');
        return n !== null && n >= 0 && n < mails().length ? select(n) : undefined;
      }
      const b = i.button;
      if (b === 'a') return select(cursor);
      if (b === 'b') return select(mails().length);
      const to = b === 'up' ? cursor - 1 : b === 'down' ? cursor + 1 : cursor;
      if (to === cursor || to < 0 || to > mails().length) return;
      menuSe(ctx, 1500);
      show(to);
      return;
    },
  };
}
