/**
 * 0.64.0. The Battle Frontier's Scratch-Off Cards (decomp applications/scratch_off_cards/main.c, scripts_scratch_off_cards.s,
 * ScrCmd_OpenScratchOffCardsApp / GetScratchOffCardsWonItem): the prize table read from the player's ROM, the app's
 * request, result and view. The rules and their timing are services `ScratchOffGame`; the app (packages/menus) draws
 * nothing itself.
 */
import type { Id } from '@opensinnoh/core';

/** Decomp NUM_CARDS_TO_PLAY, NUM_CARDS_TO_PICK, NUM_SCRATCH_CELLS, NUM_WINNABLE_ITEMS, NUM_CELLS_TO_SCRATCH; Ditto's cell value. */
export const SCRATCH_OFF = { cards: 3, choices: 4, cells: 9, items: 4, toScratch: 3, ditto: 4 } as const;

/**
 * 0.64.0. The prizes (`NewGame.scratchOff`): `berries` is sAvailableItems (overlay 111), the berries a card draws its
 * other three prizes from; `nugget` the prize every card has once (ITEM_NUGGET, a constant of the app's code). A won
 * Nugget is 1, a won berry 3.
 */
export interface ScratchOffTables {
  berries: Id[];
  nugget: Id;
}

/** 0.64.0. ScrCmd_OpenScratchOffCardsApp: the app with its own LCRNG seeded by `seed` (one draw of the main stream). */
export interface ScratchOffRequest {
  app: 'scratch-off';
  seed: number;
}

/** 0.64.0. ScratchOffCardsAppArgs.wonItems / wonItemsCount per card: null and 0 for a card that won nothing. */
export interface ScratchOffResult {
  app: 'scratch-off';
  won: { item: Id | null; count: number }[];
}

/**
 * 0.64.0. The app, one 30 Hz frame per view, in DS px. `board` things are on the DS top screen (the prizes), `card` things
 * on the bottom one (the cards, the scratch card); the screen folds the two into one composition.
 * - `phase`, `t`: the step of the flow and the frames spent in it (the screen derives the slides from them): `deal` the
 *   four cards slide in (8 frames each, the last first), `pick` waits for one, `pull` the picked card grows (8) and the
 *   row slides off (16); `card-in` the scratch card slides in (16), `start` "Start card no. n!" (30), `scratch` waits on
 *   the stylus, `confirm` asks to stop the card, `win` / `lose` the card's end, `card-out` the card slides off (16).
 * - `card`: the card being picked or played (0–2); `picks`: the card colours picked (0–3, blue, pink, orange, green).
 * - `cursor`: the keys' card (pick) or cell (scratch). `cells`: the card's cell values (0–3 the prizes' Pokémon, 4 Ditto);
 *   `items` the four prizes in board order with their names; `revealed` the cells revealed in order; `pair` the first two
 *   revealed match (their boxes flash); `erased`: the stylus samples that cleared the cover (x, y pairs; each clears the
 *   6×6 square from (x − 3, y − 3) inside its cell).
 * - `win`: the matched value and the three revealed cells' values (Ditto turns into the match); `confirm`: YES selected.
 * - `fade`: the screens' brightness fade (0 shown … 16 black).
 * Taps: `card:<0–3>`, `scratch:<x>,<y>` while the stylus is down on the card and `scratch-up` when it lifts, `skip` (NEXT
 * CARD, or CANCEL on the last card), `yes`, `no`.
 */
export interface ScratchOffView {
  app: 'scratch-off';
  tick: number;
  fade: number;
  phase: 'fade-in' | 'deal' | 'pick' | 'pull' | 'card-in' | 'start' | 'scratch' | 'confirm' | 'win' | 'lose' | 'card-out' | 'fade-out';
  t: number;
  card: number;
  picks: number[];
  cursor: number;
  cells: number[];
  items: { item: Id; name: string }[];
  revealed: number[];
  pair: boolean;
  erased: number[];
  win: { value: number; mons: number[] } | null;
  confirm: { yes: boolean } | null;
  /** The texts of the moment: the pick prompt, "Start card no. n!", "Too bad!", the stop question; the skip button's label. */
  text: { message: string | null; skip: string; stop: string; yes: string; no: string };
}
