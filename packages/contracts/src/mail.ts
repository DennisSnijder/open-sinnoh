/**
 * Mail (decomp mail.c, applications/mail_viewer.c, unk_020722AC.c the PC's MAILBOX): the message itself is core `Mail` (on
 * its holder, or in `GameState.mailbox`); here are the imported stationery and the two screens' views.
 */
import type { Id, Mail } from '@opensinnoh/core';
import type { AppMenu, AppMessage, AppYesNo } from './apps.ts';

export type { Mail, MailIcon, MailSentence } from '@opensinnoh/core';

/** Decomp MAILBOX_SIZE, MAIL_MAX_SENTENCES, MAIL_MAX_ICONS, MAX_EASY_CHAT_SENTENCE_WORD_SLOTS. */
export const MAIL = { mailbox: 20, sentences: 3, icons: 3, words: 2 } as const;

/**
 * `NewGame.mail`: one row per stationery (decomp mail types, the mail items in order). Row i's art is `mail/paper_<ii>`
 * (reading) and `mail/write_<ii>` (writing, with the field panels blended in), `mail/fields` the five panels' shapes.
 * `ink` and `writeInk` are the text and its shadow (CSS colours) in each. Absent (HeartGold; a build whose file was not
 * found): mail is a plain held item.
 */
export interface Stationery {
  item: Id;
  ink: [string, string];
  writeInk: [string, string];
}

/** The mail viewer: `write` with the panels, or reading. Taps: `field:0`–`field:2`, `confirm`, `cancel`, `back`. */
export interface MailView {
  app: 'mail';
  write: boolean;
  /** The stationery's row, and the text's colours in this mode. */
  paper: number;
  ink: [string, string];
  /** Each line's text; empty for none. */
  sentences: string[];
  /** Reading: the writer's name and icons, the first at the right (the DS places icon i at x 128 − 40·i). */
  writer: string;
  icons: Mail['icons'];
  /** Writing: 0–2 a line, 3 CONFIRM, 4 CANCEL. */
  cursor: number;
  confirm: string;
  cancel: string;
  message: AppMessage | null;
  yesNo: AppYesNo | null;
}

/** The PC's MAILBOX over the field. Taps: `row:<i>`, `cancel`, `menu:<i>`, `up`, `down`, `next`, `yes`, `no`, `back`. */
export interface MailboxView {
  app: 'mailbox';
  title: string;
  /** The writers, in the mailbox's order. */
  rows: { name: string; gender: 'male' | 'female' }[];
  cancel: string;
  /** The row, or `rows.length` CANCEL; the first shown and how many show. */
  cursor: number;
  top: number;
  visible: number;
  menu: AppMenu | null;
  message: AppMessage | null;
  yesNo: AppYesNo | null;
}
