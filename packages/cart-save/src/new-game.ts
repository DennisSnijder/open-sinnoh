/**
 * What a new game of the original starts its save with (decomp src/savedata/save_table.c, each part's init routine): the
 * ground the writer puts our state on, so that what we do not keep (friend codes, the Battle Hall's list, others' records
 * and so on) reads as unused. tests/integration/cart-save-export.rom.test.ts holds it against the ROM's own code.
 */
import { ACCESSORIES, MAIL, POFFIN_CASE_SIZE, POKETCH_DEFAULT_MARKERS } from '@opensinnoh/contracts';
import { HONEY_TREES, KOREAN } from '@opensinnoh/core';
import { BADGE_POLISH, WORD_NONE } from '@opensinnoh/services';
import { crc16, GENERAL, STORAGE, Writer } from './file.ts';
import {
  BOXES, CHECKED_PARTS, CLIP, CLIPS, DAYCARE, ENCOUNTERS, FIELD, FRONTIER, GREETING_LANGUAGES, MAIL_AT, MISC, MIXED_RNG, NAME_LENGTH, NO_ICON, NO_MAIL, PART, PARTY, PLATINUM, PLAYER, POFFIN, POKEDEX, POKETCH, range, RANKING, RECORDS, SYSTEM, TRAINER_CASE,
  UNDERGROUND, WIFI_LIST, WORDS,
} from './layout.ts';
import { BOX_MON, crypt, PARTY_MON, writeEmptyMon } from './mon.ts';
import { writeName } from './text.ts';

const BOXES_COUNT = 18;

export function writeSentence(w: Writer, at: number, kind: number, id: number, words: readonly number[]): void {
  [kind, id, words[0] ?? WORD_NONE, words[1] ?? WORD_NONE].forEach((v, i) => w.w16(at + i * 2, v));
}

/** Nobody's Mail. */
export function writeNoMail(w: Writer, at: number, language: number): void {
  w.put(at, new Uint8Array(MAIL_AT.size));
  w.w8(at + MAIL_AT.language, language);
  w.w8(at + MAIL_AT.game, PLATINUM);
  w.w8(at + MAIL_AT.kind, NO_MAIL);
  writeName(w, at + MAIL_AT.name, '', NAME_LENGTH);
  for (const i of range(MAIL.icons)) w.w16(at + MAIL_AT.icons + i * 2, NO_ICON);
  for (const i of range(3)) writeSentence(w, at + MAIL_AT.sentences + i * 8, 0xffff, 0, []);
}

/** The records after the first, encrypted from the sum of their bytes. */
export function writeRecords(g: Writer, open: Uint8Array): void {
  const hidden = open.subarray(RECORDS.hidden, RECORDS.sum);
  const sum = hidden.reduce((a, b) => a + b, 0) & 0xffff;
  g.put(PART.records, open);
  g.put(PART.records + RECORDS.hidden, crypt(hidden, sum));
  g.w16(PART.records + RECORDS.sum, sum);
  g.w16(PART.records + RECORDS.key, 0);
}

/** The parts' own checksums: the last thing to write in the general block. */
export function closeParts(g: Writer): void {
  for (const [part, next] of CHECKED_PARTS) {
    const size = PART[next] - PART[part] - 4;
    g.w16(PART[next] - 4, crc16(g.slice(PART[part], size)));
  }
}

export function newGameSave(language: number): { general: Writer; storage: Writer } {
  const g = new Writer(new Uint8Array(GENERAL.size));
  const part = (at: number): Writer => g.part(at, GENERAL.size - at);
  /** A name of no letters whose end alone is set. */
  const noNames = (at: number, stride: number, count: number) => range(count).forEach((i) => g.w16(at + i * stride, 0xffff));

  g.w32(PART.system + SYSTEM.clock, 1);
  const player = part(PART.player);
  player.w16(PLAYER.options, 1); // the middle text speed
  player.w8(PLAYER.language, language);
  player.w8(PLAYER.game, PLATINUM);
  g.w32(PART.party + PARTY.capacity, PARTY.slots);
  for (const i of range(PARTY.slots)) writeEmptyMon(g, PART.party + PARTY.mons + i * PARTY_MON, true);

  const poketch = part(PART.poketch);
  poketch.w8(POKETCH.appCount, 1);
  poketch.w8(POKETCH.apps, 1);
  poketch.w8(POKETCH.month, 1);
  POKETCH_DEFAULT_MARKERS.forEach(({ x, y }, i) => {
    poketch.w8(POKETCH.markers + i * 2, x);
    poketch.w8(POKETCH.markers + 1 + i * 2, y);
  });
  g.w16(PART.field + FIELD.blackOut, 1);

  const dex = part(PART.pokedex);
  dex.w32(POKEDEX.magic, 0xbeefcafe);
  for (const at of POKEDEX.deoxys) dex.w8(at, 0xff);
  dex.data.fill(0xff, POKEDEX.shellos, POKEDEX.languages);
  dex.data.fill(0xff, POKEDEX.rotom, POKEDEX.giratina + 1);

  for (const i of range(2)) writeEmptyMon(g, PART.daycare + i * DAYCARE.stride, false);
  noNames(PART.palPad, 136, 16);
  const misc = part(PART.misc);
  // As the game does it: the ends of the two names stop halfway through their room.
  misc.data.fill(0xff, MISC.rival, MISC.rival + 8);
  misc.data.fill(0xff, MISC.tablet, MISC.tablet + 12);
  writeSentence(misc, MISC.greeting, 4, 0, [0x501]);
  misc.data.fill(0xff, MISC.extraKeys, MISC.extraKeys + 40);
  g.w8(PART.underground + UNDERGROUND.dug, 1);

  const clips = part(PART.imageClips);
  for (const i of range(CLIPS.dressUps)) clips.w32(CLIPS.dressUp + i * CLIPS.dressUpSize, CLIP.free);
  for (const i of range(CLIPS.contests)) clips.w32(CLIPS.contest + i * CLIPS.contestSize, CLIP.free);
  clips.data.fill(ACCESSORIES.backdrops, CLIPS.backdrops, CLIPS.backdrops + ACCESSORIES.backdrops);
  for (const i of range(MAIL.mailbox)) writeNoMail(g, PART.mailbox + i * MAIL_AT.size, language);
  for (const i of range(POFFIN_CASE_SIZE)) g.w8(PART.poffins + i * POFFIN.size, POFFIN.none);
  noNames(PART.mixedRng + MIXED_RNG.group, MIXED_RNG.size, MIXED_RNG.players);
  noNames(PART.mixedRng + MIXED_RNG.name, MIXED_RNG.size, MIXED_RNG.players);
  for (const i of range(TRAINER_CASE.badges)) g.w32(PART.trainerCase + TRAINER_CASE.polish + i * 4, BADGE_POLISH.start);
  writeRecords(g, new Uint8Array(RECORDS.size));

  const frontier = part(PART.frontier);
  frontier.w8(FRONTIER.towerNew, 1);
  // What the player's trainer says before a battle, winning and losing, and as a leader of the Battle Tower.
  [[0, 0, 0x459], [1, 0, 0x473], [2, 0, 0x57b], [1, 4, 0x453]].forEach(([kind, id, word], i) => writeSentence(frontier, FRONTIER.sentences + i * 8, kind!, id!, [word!]));
  g.w32(PART.encounters + ENCOUNTERS.trophy, 0xffffffff);
  g.w8(PART.encounters + ENCOUNTERS.lastTree, HONEY_TREES);

  for (const i of range(RANKING.places)) g.data.fill(0xff, PART.rankings + i * RANKING.size + RANKING.name, PART.rankings + i * RANKING.size + RANKING.name + RANKING.nameSize);
  const wifi = part(PART.wifiList);
  wifi.w32(WIFI_LIST.userSize, 64);
  wifi.w32(WIFI_LIST.userFlags, 0x800);
  // The network's name for the game, and the check of these fields.
  wifi.w32(WIFI_LIST.userGame, language === KOREAN ? 0x4144414b : 0x4144414a);
  wifi.w32(WIFI_LIST.userCheck, language === KOREAN ? 0x6c53b54a : 0xed76d06d);
  noNames(PART.wifiList + WIFI_LIST.friends, WIFI_LIST.friendSize, 32);
  noNames(PART.wifiList + WIFI_LIST.friends + 16, WIFI_LIST.friendSize, 32);
  for (const i of range(32)) wifi.w8(WIFI_LIST.friends + i * WIFI_LIST.friendSize + 46, 2);
  for (const i of range(PARTY.slots)) writeEmptyMon(g, PART.palPark + i * PARTY_MON, true);
  // The Korean game has no greeting of its own among them.
  if (language !== KOREAN) g.w32(PART.words + WORDS.greetings, 1 << GREETING_LANGUAGES.findIndex((l) => l === language));
  g.w8(PART.email + 0x34, 1);
  g.w32(PART.plaza, 0xffffffff);
  closeParts(g);

  const s = new Writer(new Uint8Array(STORAGE.size));
  for (const box of range(BOXES_COUNT)) {
    s.w8(BOXES.wallpapers + box, box % 16);
    for (const slot of range(30)) writeEmptyMon(s, BOXES.mons + (box * 30 + slot) * BOX_MON, false);
  }
  return { general: g, storage: s };
}
