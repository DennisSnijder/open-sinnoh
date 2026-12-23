/**
 * Easy Chat (decomp easy_chat_words.c): the word banks in the order their entries are numbered across, as the script
 * vars and the ROM's word lists count them.
 */

/** Decomp sTextBanks. */
export const EASY_CHAT_BANKS = [
  'TEXT_BANK_SPECIES_NAME',
  'TEXT_BANK_MOVE_NAMES_UPPERCASE',
  'TEXT_BANK_POKEMON_TYPE_NAMES',
  'TEXT_BANK_ABILITY_NAMES_UPPERCASE',
  'TEXT_BANK_TRAINER_WORDS',
  'TEXT_BANK_PEOPLE_WORDS',
  'TEXT_BANK_GREETINGS',
  'TEXT_BANK_LIFESTYLE_WORDS',
  'TEXT_BANK_FEELINGS',
  'TEXT_BANK_TOUGH_WORDS',
  'TEXT_BANK_UNION_WORDS',
] as const;
export type EasyChatBank = (typeof EASY_CHAT_BANKS)[number];
