/**
 * HeartGold's text banks (every msg member), shared by the hidden base (base.ts) and the `hgss` add-on (content.ts):
 * each message under its decomp id in the names' namespace (`hgss:msg_0542_T20_00003`), and one `TextBank` per member.
 */
import type { Text, TextBank } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { decodeMessageBank, readNarc, type NitroFs } from '@opensinnoh/nds';
import charmapFile from '../../data/charmap.json' with { type: 'json' };
import { decodeText } from '../formats/text.ts';
import { charTable, type CharmapFile } from '../names.ts';
import type { ImportProgress } from '../platinum.ts';
import { HGSS_PATHS } from './field.ts';
import type { HgssNames } from './names.ts';

export interface HgssTexts {
  texts: Text[];
  textBanks: TextBank[];
  textById: Map<Id, string>;
  /** Message `msg` of bank `bank`, or a loud failure. */
  bankText: (bank: number, msg: number) => string;
}

export function importHgssTexts(fs: NitroFs, names: HgssNames, onProgress: ImportProgress, unknown: (kind: string, what: string) => void): HgssTexts {
  const ns = names.ns;
  const chars = charTable(charmapFile as CharmapFile);
  const bankMembers = readNarc(fs.file(HGSS_PATHS.text));
  if (bankMembers.length !== names.file.textBanks.length) throw new Error(`msg has ${bankMembers.length} members, hgss-names.json lists ${names.file.textBanks.length}`);
  const texts: Text[] = [];
  const textBanks: TextBank[] = [];
  const textById = new Map<Id, string>();
  const textStats = { unknownChars: new Map<number, number>() };
  bankMembers.forEach((member, b) => {
    const ids: Id[] = [];
    decodeMessageBank(member).forEach((codes, m) => {
      let text: string;
      try {
        text = decodeText(codes, chars, textStats);
      } catch (e) {
        throw new Error(`text bank ${b} message ${m}: ${(e as Error).message}`, { cause: e });
      }
      // HeartGold's month name (STRVAR_34 16, a group the decoder keeps raw) is a template slot, as Platinum's.
      text = text.replace(/\{raw 3410 (\d+),0\}/g, '{var $1}');
      const id = names.text(b, m);
      ids.push(id);
      textById.set(id, text);
      texts.push({ id, text });
    });
    textBanks.push({ id: asId(`${ns}:${names.file.textBanks[b]!.stem}`), sourceIndex: b, messages: ids });
    if (b % 50 === 0) onProgress('text', b, bankMembers.length);
  });
  for (const [c, n] of textStats.unknownChars) unknown('char', `0x${c.toString(16)} ×${n}`);
  const bankText = (bank: number, msg: number) => {
    const t = textById.get(names.text(bank, msg));
    if (t === undefined) throw new Error(`text bank ${bank} has no message ${msg}`);
    return t;
  };
  return { texts, textBanks, textById, bankText };
}
