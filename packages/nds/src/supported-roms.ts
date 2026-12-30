/** The game's language: its text, its `/resource/<dir>/` files and the language its Pokémon are from. */
export type RomLanguage = 'en' | 'de' | 'fr' | 'es' | 'it';

/** The base pack a supported ROM imports as (docs/research/heartgold-1.md decision 1: one base pack per edition). */
export type RomBase = 'platinum' | 'heartgold';

/**
 * Supported ROMs, keyed by whole-file SHA-1: US rev 0 from pret/pokeplatinum platinum.us/rom_rev0.sha1; US rev 1, the German,
 * French, Spanish and Italian rev 0 and the European English build (game code CPUE like the US one, header revision 10) measured
 * on dumps (docs/research/<language>-rom.md, docs/research/european-rom.md). All but the US ones have two dumps each: a whole
 * one, and one whose tool left the signature in the header's rest (0x378 on, 168 bytes) empty; the game is the same. Each Platinum id has a table layout in the importer
 * (importer/src/layout.ts). HeartGold US 1.0 (pret/pokeheartgold heartgold.us/rom.sha1) is the `heartgold` base
 * (importer/src/hgss/base.ts).
 */
export interface SupportedRom {
  id: string;
  name: string;
  gameCode: string;
  revision: number;
  language: RomLanguage;
  base: RomBase;
}

const PLATINUM_EU: SupportedRom = { id: 'platinum-eu-rev10', name: 'Platinum (Europe, rev 10)', gameCode: 'CPUE', revision: 10, language: 'en', base: 'platinum' };
const PLATINUM_DE: SupportedRom = { id: 'platinum-de-rev0', name: 'Platin-Edition (German, rev 0)', gameCode: 'CPUD', revision: 0, language: 'de', base: 'platinum' };
const PLATINUM_FR: SupportedRom = { id: 'platinum-fr-rev0', name: 'Version Platine (French, rev 0)', gameCode: 'CPUF', revision: 0, language: 'fr', base: 'platinum' };
const PLATINUM_ES: SupportedRom = { id: 'platinum-es-rev0', name: 'Edición Platino (Spanish, rev 0)', gameCode: 'CPUS', revision: 0, language: 'es', base: 'platinum' };
const PLATINUM_IT: SupportedRom = { id: 'platinum-it-rev0', name: 'Versione Platino (Italian, rev 0)', gameCode: 'CPUI', revision: 0, language: 'it', base: 'platinum' };

export const SUPPORTED_ROMS: Readonly<Record<string, SupportedRom>> = {
  ce81046eda7d232513069519cb2085349896dec7: { id: 'platinum-us-rev0', name: 'Platinum (US, rev 0)', gameCode: 'CPUE', revision: 0, language: 'en', base: 'platinum' },
  '0862ec35b24de5c7e2dcb88c9eea0873110d755c': { id: 'platinum-us-rev1', name: 'Platinum (US, rev 1)', gameCode: 'CPUE', revision: 1, language: 'en', base: 'platinum' },
  '8d15cd443d4e83e20493c79d3f9dc408c4f51ae0': PLATINUM_EU,
  '6b1bd310a0f7293b0d6b260cc6684183146270cc': PLATINUM_EU,
  d40f19ac24d67c721a4ab25e1c013154443d75b4: PLATINUM_DE,
  '5d009a175c77d4387cde26d34efb71aee825a938': PLATINUM_DE,
  '41ea92f794560e347cd9509f5ec9e9d479a4bbf1': PLATINUM_FR,
  '62f9ec7a412d06bd518f7dc065e4612812e327b9': PLATINUM_FR,
  '12faf0dbcf0fb558438e464afbfe7c5b5e79e8c6': PLATINUM_ES,
  d30289ddffc5a5f91cdf72dc26fb66c8e9f17c4e: PLATINUM_ES,
  '19148e7a38e731680fb2a045ed112b115be90fc2': PLATINUM_IT,
  '7b888e056042b9018f9ea6903706c75dcabf37ad': PLATINUM_IT,
  '4fcded0e2713dc03929845de631d0932ea2b5a37': { id: 'heartgold-us-rev0', name: 'HeartGold (US, rev 0)', gameCode: 'IPKE', revision: 0, language: 'en', base: 'heartgold' },
};

/**
 * HeartGold/SoulSilver, the sources of the optional follower add-on for a Platinum game (docs/decisions.md): US 1.0
 * (header revision 0), keyed by whole-file SHA-1 from pret/pokeheartgold heartgold.us/rom.sha1 and soulsilver.us/rom.sha1
 * (docs/research/hgss-import.md §1). HeartGold is also a base game (`SUPPORTED_ROMS`); SoulSilver is the add-on only.
 */
export interface HgssRom extends Omit<SupportedRom, 'base'> {
  edition: 'heartgold' | 'soulsilver';
}

export const HGSS_ROMS: Readonly<Record<string, HgssRom>> = {
  '4fcded0e2713dc03929845de631d0932ea2b5a37': { id: 'heartgold-us-rev0', name: 'HeartGold (US, rev 0)', gameCode: 'IPKE', revision: 0, language: 'en', edition: 'heartgold' },
  f8dc38ea20c17541a43b58c5e6d18c1732c7e582: { id: 'soulsilver-us-rev0', name: 'SoulSilver (US, rev 0)', gameCode: 'IPGE', revision: 0, language: 'en', edition: 'soulsilver' },
};

/** The supported ROMs of one base pack. */
export const romsOfBase = (base: RomBase): [string, SupportedRom][] => Object.entries(SUPPORTED_ROMS).filter(([, r]) => r.base === base);
