/** The battle's own sounds (decomp SEQ_SE_DP_*), by Platinum's sequence numbers, for `engineSe`. */
export const SE = {
  /** SE_CONFIRM: the cursor moves, or a press ends a message's wait. */
  confirm: 1500,
  /** A button of the card is pressed. */
  decide: 1501,
  /** The command card slides in. */
  cardIn: 1806,
  /** A move hits (KOUKA_M), super effective (KOUKA_H), or not very (KOUKA_L). */
  hit: 1790,
  hitStrong: 1788,
  hitWeak: 1789,
  /** A battle starts: the two waves of its terrain's particles (PASA2, PASA3). */
  terrainFlash: 2127,
  terrainFlash2: 2128,
  /** A Pokémon falls (POKE_DEAD3). */
  faint: 1795,
  /** The Exp. bar fills (EXP; stopped when it is full), and the level-up (EXPMAX). */
  exp: 1803,
  levelUp: 1804,
  /** An item is used (KAIFUKU). */
  item: 1516,
  /** Someone runs away (NIGERU2). */
  escape: 1791,
  /** The announcer's chime: "You're out of Safari Balls!" (PINPON). */
  chime: 1521,
  /** A ball is thrown (NAGERU), hits the wild Pokémon (BOWA4), and rocks (BOWA). */
  throw: 1802,
  ballHit: 1800,
  ballRock: 1534,
  /** A ball on the ground: each bounce lower (KON, KON2, KON3, KON4); the first is also the trainer's block. */
  bounce: [1510, 1511, 1512, 1513],
  /** The ball clicks shut for good (GETTING). */
  caught: 1801,
  /**
   * A ball opens (SEQ_SE_DP_SLOT01_sseq_1: the second sequence on SEQ_SE_DP_SLOT01.sseq, which in the US ROM's SDAT is
   * 1798 SEQ_SE_DP_BOWA2; 1744 SEQ_SE_DP_SLOT01 is the first).
   */
  ballOpen: 1798,
  /** "1, 2, and… Poof!" (KON). */
  poof: 1510,
} as const;

/** The fanfares in the battle's texts (SEQ_FANFA1: a new level, a learned move; SEQ_FANFA5: "Gotcha!"), by Platinum's numbers. */
export const FANFARE = { levelUp: 1155, caught: 1156 } as const;

/** Decomp BATTLE_SOUND_PAN_RIGHT, the enemy's side; the player's is as far left. */
export const SOUND_PAN = 117;
