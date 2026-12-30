/**
 * What OpenSinnoh itself wrote into the base games, not read from a ROM: the words of its options, additions and objectives in the
 * game's own screens (own-words/, a file per language), the start menu's objectives (own-objectives.ts), and the menu words HeartGold has no message for.
 * They are laid over the player's import as it loads (`loadGamePacks`), before any mod: correcting one is a normal
 * update, and an import that has the old ones, or none, plays with these. Ids never change: saves, mods and scripts use
 * them, and the `Lantern_` ones are the pre-rename names, kept.
 */
import { asId, ENGLISH, forLanguage, type PackData, type RegistryRecord } from '@opensinnoh/core';
import { OBJECTIVES } from './own-objectives.ts';
import { OWN_WORDS } from './own-words/index.ts';

export { OBJECTIVES };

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
    ...forLanguage(language, OWN_WORDS),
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
