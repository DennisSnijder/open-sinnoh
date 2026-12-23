/**
 * Mail (decomp mail.c, party_menu/context_menu.c, unk_020722AC.c): writing on a Pokémon's stationery, sending it to the PC's
 * mailbox, and back. The message is on its holder (`Pokemon.mail`, next to the held item) or in `GameState.mailbox`.
 * Stationery nobody wrote on (given before mail could be written; a base without `NewGame.mail`) is a plain held item.
 */
import { giveItem, MAIL, newGameRecord, takeItem, type GameState, type Registries, type Stationery } from '@opensinnoh/contracts';
import type { Id, Mail, Pokemon } from '@opensinnoh/core';
import { heldItemChanged } from './forms.ts';
import { itemRecord } from './items.ts';
import { addToGameRecord, incrementTrainerScore } from './score.ts';

/** Decomp RECORD_TIMES_MAIL_WRITTEN (generated/game_records.txt). */
const RECORD_MAIL_WRITTEN = 45;

/** Decomp Item_IsMail: the mail pocket's items. */
export const isMail = (registries: Registries, item: Id | null): boolean => item !== null && itemRecord(registries, item).pocket === 'mail';

/** The stationery of a mail item and its row, or null when the base has none (nothing can be written on it). */
export function stationeryOf(registries: Registries, item: Id): { row: number; stationery: Stationery } | null {
  const rows = newGameRecord(registries).mail;
  if (!rows) return null;
  const row = rows.findIndex((s) => s.item === item);
  if (row < 0) throw new Error(`mail: ${item} is no stationery`);
  return { row, stationery: rows[row]! };
}

/** Whether a Pokémon's held item is stationery this base can write on (the PC and the party keep it apart from other items). */
export const holdsStationery = (registries: Registries, mon: Pokemon): boolean => isMail(registries, mon.heldItem) && newGameRecord(registries).mail !== undefined;

/** Decomp Mail_SetTrainerAndIconData: the player's name, and the party from `slot` on as its icons. */
export function newMail(state: GameState, item: Id, slot: number): Mail {
  return {
    item,
    writer: { name: state.names.player, id: state.trainerId, gender: state.gender },
    icons: state.party.slice(slot, slot + MAIL.icons).map((m) => ({ species: m.species, form: m.form, ...(m.isEgg ? { egg: true as const } : {}) })),
    sentences: [null, null, null],
  };
}

/** A Mail was written (decomp MailApp_Main MAIL_STATE_EXIT): the record and the trainer score. */
export function countMailWritten(state: GameState, registries: Registries): void {
  incrementTrainerScore(state, registries, 'MAIL_WRITTEN');
  addToGameRecord(state, registries, RECORD_MAIL_WRITTEN, 1);
}

/**
 * Gives party member `slot` its written Mail, on paper from the Bag or from the mailbox entry whose message was erased; an
 * item it held goes to the Bag, which has room (`canGiveItem`; decomp ProcessPokemonItemSwap asks before the writing).
 */
export function giveWrittenMail(state: GameState, registries: Registries, slot: number, mail: Mail, paper: 'bag' | { mailbox: number }): { formChanged: boolean } {
  const mon = state.party[slot];
  if (!mon || mon.isEgg || mon.mail) throw new Error(`mail: party slot ${slot} cannot take Mail`);
  if (paper === 'bag') {
    if (!takeItem(state, mail.item, 1)) throw new Error(`mail: the bag has no ${mail.item}`);
  } else if (state.mailbox.splice(paper.mailbox, 1)[0]?.item !== mail.item) throw new Error(`mail: the mailbox has no ${mail.item} at ${paper.mailbox}`);
  const previous = mon.heldItem;
  if (previous && !giveItem(state, registries, previous, 1)) throw new Error(`mail: the bag has no room for ${previous}`);
  mon.heldItem = mail.item;
  mon.mail = mail;
  return { formChanged: heldItemChanged(state, registries, mon, previous ? 'swap' : 'give') };
}

/** Decomp Mail_TransferFromMonToMailbox: false when the mailbox is full. */
export function sendMailToPc(state: GameState, registries: Registries, mon: Pokemon): boolean {
  if (!mon.mail) throw new Error('mail: the Pokémon holds no written Mail');
  if (state.mailbox.length >= MAIL.mailbox) return false;
  state.mailbox.push(mon.mail);
  delete mon.mail;
  mon.heldItem = null;
  heldItemChanged(state, registries, mon, 'take');
  return true;
}

/** The mailbox's GIVE (decomp Mail_TransferFromMailboxToMon): Mail `index` to party member `slot`; false when it holds an item. */
export function giveMailFromPc(state: GameState, index: number, slot: number): boolean {
  const mail = state.mailbox[index];
  const mon = state.party[slot];
  if (!mail || !mon) throw new Error(`mail: mailbox ${index} to party slot ${slot}`);
  if (mon.heldItem !== null) return false;
  if (mon.isEgg) throw new Error('mail: an Egg holds no Mail');
  mon.heldItem = mail.item;
  mon.mail = mail;
  state.mailbox.splice(index, 1);
  return true;
}

/** The mailbox's ERASE: the message goes, the stationery to the Bag; false when it does not fit (it is thrown away). */
export function eraseMail(state: GameState, registries: Registries, index: number): boolean {
  const [mail] = state.mailbox.splice(index, 1);
  if (!mail) throw new Error(`mail: the mailbox has no Mail ${index}`);
  return giveItem(state, registries, mail.item, 1);
}
