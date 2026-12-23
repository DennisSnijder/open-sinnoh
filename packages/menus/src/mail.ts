/**
 * The mail screen (decomp applications/mail.c, mail_viewer.c), reading or writing.
 * - Reading: the stationery, the three sentences, the writer's name and Pokémon; A or B closes it.
 * - Writing: the three lines, CONFIRM and CANCEL. A on a line opens Easy Chat's sentences for it; CONFIRM needs one line at
 *   least; B or CANCEL asks "Stop giving the Pokémon Mail?".
 */
import { MAIL, type MailView, type Registries } from '@opensinnoh/contracts';
import type { Button, Id, Mail } from '@opensinnoh/core';
import { countMailWritten, newMail, stationeryOf } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import { Dialog } from './dialog.ts';
import { easyChatSentenceScreen, sentenceText } from './easy-chat.ts';
import { tapIndex, type Screen, type Step } from './stack.ts';
import { MenuText } from './strings.ts';

const TEXT = { confirm: 'Mail_Text_Confirm', cancel: 'Mail_Text_Cancel', empty: 'Mail_Text_EnterPhraseOrWord', stop: 'Mail_Text_StopGivingMailPrompt' } as const;
/** The texts mail needs, here and in the party, the bag, the PC and the MAILBOX. A base without stationery may lack them, so they are checked when mail is first used. */
export const MAIL_MESSAGES: readonly string[] = [
  ...Object.values(TEXT),
  'Bag_Text_Check',
  'BoxText_CantTakeMail',
  ...['Mail', 'MailRead', 'MailTake', 'DoWhatWithMail', 'SendMailToPC', 'MailWasSentToYourPC', 'MailboxIsFull', 'IfMailIsRemovedMessageWillBeLostConfirm', 'MailWasTakenFromMon', 'MustRemoveMail', 'MailWasTransferredFromMailbox', 'MonHoldingItemCannotHoldMail'].map((n) => `PartyMenu_Text_${n}`),
];

const texts = new WeakMap<Registries, MenuText>();
export function mailText(registries: Registries): MenuText {
  let t = texts.get(registries);
  if (!t) texts.set(registries, (t = new MenuText(registries, MAIL_MESSAGES)));
  return t;
}

const CONFIRM: number = MAIL.sentences;
const CANCEL = CONFIRM + 1;
/** SEQ_SE_DP_PIRORIRO2: the letter closes. */
const SE_CLOSE = 1507;

type Input = { button: Button } | { tap: string };

function mailView(ctx: MenuContext, mail: Mail, write: boolean, cursor: number, dialog: Dialog): MailView {
  const t = mailText(ctx.registries);
  const paper = stationeryOf(ctx.registries, mail.item);
  if (!paper) throw new Error(`mail: no stationery for ${mail.item}`);
  return {
    app: 'mail',
    write,
    paper: paper.row,
    ink: write ? paper.stationery.writeInk : paper.stationery.ink,
    sentences: mail.sentences.map((s) => (s ? sentenceText(t, s) : '')),
    writer: mail.writer.name,
    icons: mail.icons,
    cursor,
    confirm: t.message(TEXT.confirm),
    cancel: t.message(TEXT.cancel),
    message: dialog.message(),
    yesNo: dialog.yesNo(),
  };
}

export function readMailScreen(ctx: MenuContext, mail: Mail): Screen {
  const dialog = new Dialog('', '', () => {});
  return {
    view: () => mailView(ctx, mail, false, -1, dialog),
    input(i: Input): Step {
      const close = 'tap' in i ? i.tap === 'back' : i.button === 'a' || i.button === 'b';
      if (!close) return;
      menuSe(ctx, SE_CLOSE);
      return 'pop';
    },
  };
}

/** The bag's CHECK: the stationery with nothing on it. */
export const checkMailScreen = (ctx: MenuContext, item: Id): Screen => readMailScreen(ctx, { item, writer: { name: '', id: 0, gender: 'male' }, icons: [], sentences: [null, null, null] });

/** Writing on `item` for party member `slot`: `done` gets the Mail, or null when the player stopped. */
export function writeMailScreen(ctx: MenuContext, item: Id, slot: number, done: (mail: Mail | null) => Step): Screen {
  const t = mailText(ctx.registries);
  const dialog = new Dialog(ctx.text.t('yes'), ctx.text.t('no'), (n) => menuSe(ctx, n));
  const mail = newMail(ctx.state, item, slot);
  let cursor = 0;
  /** CONFIRM or CANCEL, whichever the row was left on. */
  let lastButton: number = CONFIRM;
  const stop = (): Step => dialog.confirm(t.messagePages(TEXT.stop), (yes) => (yes ? done(null) : undefined));
  const select = (at: number): Step => {
    cursor = at;
    menuSe(ctx, 1500);
    if (at === CANCEL) return stop();
    if (at === CONFIRM) {
      if (mail.sentences.every((s) => s === null)) return dialog.say(t.messagePages(TEXT.empty));
      countMailWritten(ctx.state, ctx.registries);
      return done(mail);
    }
    return {
      push: easyChatSentenceScreen(ctx.registries, ctx.state, mail.sentences[at]!, (sentence) => {
        if (sentence) mail.sentences[at] = sentence;
        return 'pop';
      }),
    };
  };
  const move = (to: number) => {
    if (to === cursor) return;
    menuSe(ctx, 1500);
    cursor = to;
    if (to >= CONFIRM) lastButton = to;
  };
  return {
    view: () => mailView(ctx, mail, true, cursor, dialog),
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if ('tap' in i) {
        if (i.tap === 'back') return stop();
        if (i.tap === 'confirm') return select(CONFIRM);
        if (i.tap === 'cancel') return select(CANCEL);
        const f = tapIndex(i.tap, 'field');
        return f !== null && f >= 0 && f < MAIL.sentences ? select(f) : undefined;
      }
      const b = i.button;
      if (b === 'a') return select(cursor);
      if (b === 'b') return stop();
      if (b === 'start') move(CONFIRM);
      else if (b === 'up') move(cursor === 0 ? lastButton : cursor >= CONFIRM ? CONFIRM - 1 : cursor - 1);
      else if (b === 'down') move(cursor >= CONFIRM ? 0 : cursor === CONFIRM - 1 ? lastButton : cursor + 1);
      else if ((b === 'left' || b === 'right') && cursor >= CONFIRM) move(cursor === CONFIRM ? CANCEL : CONFIRM);
      return;
    },
  };
}
