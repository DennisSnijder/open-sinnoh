/** The game's language: its text, its `/resource/<dir>/` files and the language its Pokémon are from. */
export type RomLanguage = 'en' | 'de' | 'fr' | 'es' | 'it' | 'ja' | 'ko';

/** Where a release was sold; a release in a language of its own goes by the language. */
export type RomRegion = 'us' | 'eu' | 'de' | 'fr' | 'es' | 'it' | 'ja' | 'ko';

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
  /** What its own cartridge calls it. */
  title: string;
  region: RomRegion;
  /** Both and the revision, in English: the importers' messages and the docs. The app's screens say it in their language (`S.rom.release`). */
  name: string;
  gameCode: string;
  revision: number;
  language: RomLanguage;
  base: RomBase;
  /**
   * A build whose support is being made: the importer, the tests and the tools take it, the app refuses it as any other release
   * it does not have (app rom-check.ts) unless the page was opened with `?preview`. The last lane of the language removes the mark.
   */
  preview?: true;
}

const REGIONS: Record<RomRegion, string> = { us: 'US', eu: 'Europe', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', ja: 'Japan', ko: 'Korea' };
const named = <T extends Pick<SupportedRom, 'title' | 'region' | 'revision'>>(r: T): T & { name: string } => ({ ...r, name: `${r.title} (${REGIONS[r.region]}, rev ${r.revision})` });

const PLATINUM_EU: SupportedRom = named({ id: 'platinum-eu-rev10', title: 'Platinum', region: 'eu', gameCode: 'CPUE', revision: 10, language: 'en', base: 'platinum' });
const PLATINUM_DE: SupportedRom = named({ id: 'platinum-de-rev0', title: 'Platin-Edition', region: 'de', gameCode: 'CPUD', revision: 0, language: 'de', base: 'platinum' });
const PLATINUM_FR: SupportedRom = named({ id: 'platinum-fr-rev0', title: 'Version Platine', region: 'fr', gameCode: 'CPUF', revision: 0, language: 'fr', base: 'platinum' });
const PLATINUM_ES: SupportedRom = named({ id: 'platinum-es-rev0', title: 'Edición Platino', region: 'es', gameCode: 'CPUS', revision: 0, language: 'es', base: 'platinum' });
const PLATINUM_IT: SupportedRom = named({ id: 'platinum-it-rev0', title: 'Versione Platino', region: 'it', gameCode: 'CPUI', revision: 0, language: 'it', base: 'platinum' });
const PLATINUM_JA: SupportedRom = named({ id: 'platinum-ja-rev0', title: 'プラチナ', region: 'ja', gameCode: 'CPUJ', revision: 0, language: 'ja', base: 'platinum', preview: true });
const PLATINUM_KO: SupportedRom = named({ id: 'platinum-ko-rev0', title: 'Pt 기라티나', region: 'ko', gameCode: 'CPUK', revision: 0, language: 'ko', base: 'platinum', preview: true });

export const SUPPORTED_ROMS: Readonly<Record<string, SupportedRom>> = {
  ce81046eda7d232513069519cb2085349896dec7: named({ id: 'platinum-us-rev0', title: 'Platinum', region: 'us', gameCode: 'CPUE', revision: 0, language: 'en', base: 'platinum' }),
  '0862ec35b24de5c7e2dcb88c9eea0873110d755c': named({ id: 'platinum-us-rev1', title: 'Platinum', region: 'us', gameCode: 'CPUE', revision: 1, language: 'en', base: 'platinum' }),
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
  '5b460ab10358fba74d14a704db0d9517172ee3b6': PLATINUM_JA,
  f811d9c7ab5262f593012da794c2fa81dbcdbcc1: PLATINUM_KO,
  '4fcded0e2713dc03929845de631d0932ea2b5a37': named({ id: 'heartgold-us-rev0', title: 'HeartGold', region: 'us', gameCode: 'IPKE', revision: 0, language: 'en', base: 'heartgold' }),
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
  '4fcded0e2713dc03929845de631d0932ea2b5a37': named({ id: 'heartgold-us-rev0', title: 'HeartGold', region: 'us', gameCode: 'IPKE', revision: 0, language: 'en', edition: 'heartgold' }),
  f8dc38ea20c17541a43b58c5e6d18c1732c7e582: named({ id: 'soulsilver-us-rev0', title: 'SoulSilver', region: 'us', gameCode: 'IPGE', revision: 0, language: 'en', edition: 'soulsilver' }),
};

/** The ROMs of one base pack that a player can use (not the `preview` ones). */
export const romsOfBase = (base: RomBase): [string, SupportedRom][] => Object.entries(SUPPORTED_ROMS).filter(([, r]) => r.base === base && !r.preview);
