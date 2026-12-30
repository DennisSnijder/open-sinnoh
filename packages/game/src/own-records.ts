/**
 * What OpenSinnoh itself wrote into the base games, not read from a ROM: the words of its options and additions in the
 * game's own screens, the start menu's objectives (own-objectives.ts), and the menu words HeartGold has no message for.
 * They are laid over the player's import as it loads (`loadGamePacks`), before any mod: correcting one is a normal
 * update, and an import that has the old ones, or none, plays with these. Ids never change: saves, mods and scripts use
 * them, and the `Lantern_` ones are the pre-rename names, kept.
 */
import { asId, ENGLISH, forLanguage, GERMAN, type PackData, type RegistryRecord } from '@opensinnoh/core';
import { OBJECTIVES, objectiveTexts } from './own-objectives.ts';

export { OBJECTIVES };

/** The options' rows and descriptions, and the words the quality-of-life additions show. */
const ADDITIONS_EN = {
  Lantern_Options_TradeEvolution: 'TRADE EVOS',
  Lantern_Options_TradeEvolutionDescription: 'Pokémon that evolve by trading\nevolve by leveling up instead.',
  Lantern_Options_FollowerStyle: 'FOLLOWER STYLE',
  Lantern_Options_FollowerStyleDescription: 'When you stop, your follower stands\nstill or walks in place.',
  Lantern_Options_FollowerStill: 'Still',
  Lantern_Options_FollowerWalk: 'Walk in place',
  Lantern_Options_Followers: 'FOLLOWING',
  Lantern_Options_AutoLowercase: 'AUTO LOWERCASE',
  Lantern_Options_AutoLowercaseDescription: 'The naming keyboard switches to\nlowercase after the first letter.',
  Lantern_Options_FollowersDescription: 'The first Pokémon in your party\nwalks behind you.',
  Lantern_Options_AutoRun: 'AUTO-RUN',
  Lantern_Options_AutoRunDescription: 'With the Running Shoes you run\nwithout holding B. Hold B to walk.',
  Lantern_Options_RepelPrompt: 'REPEL PROMPT',
  Lantern_Options_RepelPromptDescription: 'When a Repel wears off, asks to\nuse another one from the Bag.',
  Lantern_Options_ItemWheel: 'ITEM WHEEL',
  Lantern_Options_ItemWheelDescription: 'REGISTER up to four items. Hold Y\nto choose one; a tap uses the last.',
  Lantern_Options_FollowerTalk: 'FOLLOWER TALK',
  Lantern_Options_FollowerTalkDescription: 'Talk to the Pokémon following you.\nNeeds the HGSS add-on.',
  Lantern_Options_StatView: 'EV/IV VIEW',
  Lantern_Options_StatViewDescription: 'A on the summary\'s SKILLS page\nshows effort and individual values.',
  Lantern_Options_Rename: 'RENAME',
  Lantern_Options_RenameDescription: 'Rename your own Pokémon from\nthe summary\'s INFO page.',
  Lantern_Options_DexNameSearch: 'NAME SEARCH',
  Lantern_Options_DexNameSearchDescription: 'The Pokédex search can look for\na name you type.',
  Lantern_Options_Character: 'CHARACTER',
  Lantern_Options_CharacterDescription: 'Your look in the field. HGSS uses\nthe add-on\'s Ethan or Lyra.',
  Lantern_Options_CharacterPlatinum: 'PLATINUM',
  Lantern_Options_CharacterHgss: 'HGSS',
  Lantern_Repel_UseAnother: 'Use another {var 0}?',
  Lantern_Pokedex_ByName: 'TYPE A NAME',
  Lantern_Naming_DexSearch: 'Look for which name?',
  Lantern_Summary_Rename: 'RENAME',
  Lantern_Summary_CantRename: '{var 0} came from another\nTrainer, so it can\'t be renamed.',
  Lantern_Summary_Stats: 'STATS',
  Lantern_Summary_Evs: 'EV',
  Lantern_Summary_Ivs: 'IV',
  Lantern_Options_SpiritombVendors: 'SPIRITOMB',
  Lantern_Options_SpiritombVendorsDescription: 'Underground vendors you talk to\ncount as people met for Spiritomb.',
  Lantern_Contest_Placeholder: '{var 0}\nPlaceholder: scored by condition.',
  Lantern_Contest_Visual: 'VISUAL',
  Lantern_Contest_Dance: 'DANCE',
  Lantern_Contest_Acting: 'ACTING',
  Lantern_Contest_Total: 'TOTAL',
  Lantern_StartMenu_QuitAsk: 'Return to the title screen?',
  OpenSinnoh_Summary_Evolves: 'Evolves at next level.',
  OpenSinnoh_Summary_EvolvesHolding: 'Evolves at next level\nwith {var 0}.',
  OpenSinnoh_TownMap_Elsewhere: 'This is a map of Sinnoh.\n{var 0} isn’t on it.',
};

/** The same in German (labels in capitals and terms as the German game has them). */
const ADDITIONS_DE: Record<keyof typeof ADDITIONS_EN, string> = {
  Lantern_Options_TradeEvolution: 'TAUSCH-ENTW.',
  Lantern_Options_TradeEvolutionDescription: 'Tausch-Entwicklungen geschehen\nstattdessen durch Level-Aufstieg.',
  Lantern_Options_FollowerStyle: 'BEGLEITSTIL',
  Lantern_Options_FollowerStyleDescription: 'Wenn du stehst, steht dein Begleiter\nstill oder läuft auf der Stelle.',
  Lantern_Options_FollowerStill: 'Stehen',
  Lantern_Options_FollowerWalk: 'Auf der Stelle',
  Lantern_Options_Followers: 'BEGLEITER',
  Lantern_Options_AutoLowercase: 'KLEINSCHREIBUNG',
  Lantern_Options_AutoLowercaseDescription: 'Nach dem ersten Buchstaben schreibt\ndie Tastatur klein weiter.',
  Lantern_Options_FollowersDescription: 'Das erste Pokémon in deinem Team\nläuft hinter dir her.',
  Lantern_Options_AutoRun: 'AUTO-RENNEN',
  Lantern_Options_AutoRunDescription: 'Mit Turbotretern rennst du, ohne B\nzu halten. Halte B, um zu gehen.',
  Lantern_Options_RepelPrompt: 'SCHUTZ-FRAGE',
  Lantern_Options_RepelPromptDescription: 'Wirkt Schutz nicht mehr, kannst du\ngleich einen neuen einsetzen.',
  Lantern_Options_ItemWheel: 'ITEM-RAD',
  Lantern_Options_ItemWheelDescription: 'Registriere bis zu vier Items. Halte\nY zum Wählen, tippe für das letzte.',
  Lantern_Options_FollowerTalk: 'ANSPRECHEN',
  Lantern_Options_FollowerTalkDescription: 'Sprich dein folgendes Pokémon an.\nBraucht das HGSS-Add-on.',
  Lantern_Options_StatView: 'EV/IV-ANSICHT',
  Lantern_Options_StatViewDescription: 'A auf der Seite POKéMON-FÄHIG. zeigt\nFleißpunkte und Individualwerte.',
  Lantern_Options_Rename: 'UMBENENNEN',
  Lantern_Options_RenameDescription: 'Benenne deine eigenen Pokémon auf\nder Seite POKéMON-INFO um.',
  Lantern_Options_DexNameSearch: 'NAMENSSUCHE',
  Lantern_Options_DexNameSearchDescription: 'Die Pokédex-Suche findet auch\neinen Namen, den du eingibst.',
  Lantern_Options_Character: 'FIGUR',
  Lantern_Options_CharacterDescription: 'Dein Aussehen im Feld. HGSS nutzt\ndie Figuren aus dem Add-on.',
  Lantern_Options_CharacterPlatinum: 'PLATIN',
  Lantern_Options_CharacterHgss: 'HGSS',
  Lantern_Repel_UseAnother: 'Noch einmal {var 0} einsetzen?',
  Lantern_Pokedex_ByName: 'NAME EINGEBEN',
  Lantern_Naming_DexSearch: 'Nach welchem Namen suchen?',
  Lantern_Summary_Rename: 'UMBENENNEN',
  Lantern_Summary_CantRename: '{var 0} stammt von einem anderen\nTrainer und behält seinen Namen.',
  Lantern_Summary_Stats: 'WERTE',
  Lantern_Summary_Evs: 'EV',
  Lantern_Summary_Ivs: 'IV',
  Lantern_Options_SpiritombVendors: 'KRYPPUK',
  Lantern_Options_SpiritombVendorsDescription: 'Händler im Untergrund, die du\nansprichst, zählen für Kryppuk.',
  Lantern_Contest_Placeholder: '{var 0}\nPlatzhalter: nach Zustand bewertet.',
  Lantern_Contest_Visual: 'MODEL',
  Lantern_Contest_Dance: 'TANZ',
  Lantern_Contest_Acting: 'AKTION',
  Lantern_Contest_Total: 'GESAMT',
  Lantern_StartMenu_QuitAsk: 'Zurück zum Titelbildschirm?',
  OpenSinnoh_Summary_Evolves: 'Entwicklung beim\nnächsten Level.',
  OpenSinnoh_Summary_EvolvesHolding: 'Entwicklung beim nächsten\nLevel mit {var 0}.',
  OpenSinnoh_TownMap_Elsewhere: 'Das ist eine Karte von Sinnoh.\n{var 0} ist nicht darauf.',
};

/**
 * OpenSinnoh's own words for the menus' labels HeartGold has no message for (H4): pocket names it draws as pictures,
 * the bag's close row, the FORGET of the move screen, three of the Box's questions,
 * the options' descriptions (its options screen has none), the mart's count in the bag (two messages there) and the
 * trainer card's date layout.
 */
const HEARTGOLD_TEXTS: Record<string, string> = {
  pl_msg_00000395_00001: 'MEDICINE',
  pl_msg_00000395_00003: 'TMs & HMs',
  pl_msg_00000395_00007: 'KEY ITEMS',
  BattleParty_Text_ForgetMoveButton: 'FORGET',
  Bag_Text_CloseBag: 'CLOSE BAG',
  Bag_Text_CloseBagDescription: 'Close the Bag.',
  Bag_Text_CannotUseNoFishing: 'Nothing seems to be biting here.',
  BoxText_JumpToBox: 'Go to which Box?',
  BoxText_PickTheme: 'Pick a theme.',
  BoxText_GiveToMon: 'Give it to a Pokémon?',
  OptionsMenu_Text_TextSpeedDescription: 'How fast messages are printed.',
  OptionsMenu_Text_BattleSceneDescription: 'Show or skip the move animations\nin battle.',
  OptionsMenu_Text_BattleStyleDescription: 'SHIFT asks whether to switch when\na foe’s next Pokémon comes out.',
  OptionsMenu_Text_SoundModeDescription: 'Stereo or mono sound.',
  OptionsMenu_Text_ButtonModeDescription: 'How the buttons are assigned.',
  OptionsMenu_Text_ButtonModeStartIs_x: 'START = X',
  OptionsMenu_Text_MessageBoxStyleDescription: 'The message window’s frame.',
  OptionsMenu_Text_CloseDescription: 'Back to the game.',
  pl_msg_00000543_00020: 'In Bag: {var 0}',
  TrainerCard_Text_Format_MMDD20YY: '{var 3} {var 4}, 20{var 2}',
};

/** Messages the menus name that an import made before does not name yet, by HeartGold's own: named as it loads, so nobody imports again. */
const HEARTGOLD_NAMES: Record<string, string> = { BattleBag_Text_CantUseBallPokemonHidden: 'msg_0005_00047' };

/** Our texts in a base game (text id without its namespace → words), in the game's language (decomp `LANGUAGE_*`). */
export function ownTexts(base: 'platinum' | 'heartgold', language: number): Record<string, string> {
  return {
    ...forLanguage(language, { [ENGLISH]: ADDITIONS_EN, [GERMAN]: ADDITIONS_DE }),
    ...objectiveTexts(language),
    ...(base === 'heartgold' ? HEARTGOLD_TEXTS : {}),
  };
}

/** Laid once per pack: the same records again, for the loader's own checks (`validateRecord`). */
const laid = new WeakMap<PackData, PackData>();

/** The pack with our own records in place of the import's, or added to them; any pack but an imported base game as it is. */
export function withOwnRecords(pack: PackData): PackData {
  const { id } = pack.manifest;
  if (id !== 'platinum' && id !== 'heartgold') return pack;
  let out = laid.get(pack);
  if (!out) {
    const { texts = [], newGame = [] } = pack.registries;
    const words = ownTexts(id, (newGame[0]?.language as number | undefined) ?? ENGLISH);
    for (const [name, hg] of id === 'heartgold' ? Object.entries(HEARTGOLD_NAMES) : []) {
      const from = texts.find((t) => t.id === `heartgold:${hg}`);
      if (!from) throw new Error(`the heartgold pack has no ${hg} for ${name}`);
      words[name] = from.text as string;
    }
    const own = new Map(Object.entries(words).map(([name, text]) => [`${id}:${name}`, { id: asId(`${id}:${name}`), text }]));
    const imported = new Set<string>(texts.filter((t) => own.has(t.id)).map((t) => t.id));
    out = {
      ...pack,
      registries: {
        ...pack.registries,
        texts: [...texts.map((t) => own.get(t.id) ?? t), ...[...own.values()].filter((t) => !imported.has(t.id))],
        ...(id === 'platinum' ? { newGame: newGame.map((n) => ({ ...n, objectives: OBJECTIVES }) as unknown as RegistryRecord) } : {}),
      },
    };
    laid.set(pack, out);
  }
  return out;
}
