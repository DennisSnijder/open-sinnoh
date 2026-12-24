/**
 * HeartGold's move animations (docs/research/heartgold-1.md, H3) through Platinum's import (battle/anim.ts): the formats
 * are Platinum's, measured on HeartGold US 1.0.
 * - `/a/0/1/0` (501 members, as `we.arc`): move n's script. Platinum's commands 0–84 with their operand counts (the
 *   command table in overlay 7, `ov07_02234DE8`, keeps their order); HeartGold adds three after WaitForLRX: 85 a
 *   brightness flash (1 operand), 86 SwitchBg with a start offset (3), 87 a jump on a battle flag (1). Five move scripts
 *   use them (192, 224, 226, 231, 276): left out, in the report (they play the generic hit, counted).
 * - `/a/0/6/1`: the 50 common animations, in Platinum's BATTLE_ANIMATION_* order.
 * - `/a/0/2/9`: the 486 SPA particle files (version `12_1`, as Platinum's): every emitter and texture reads.
 * - `/a/0/2/2`–`/a/0/2/5`: the effect sprites' characters, palettes, cells and cell animations (byte for byte Platinum's).
 * - `/a/0/0/7`: the battle BG archive the switched backgrounds and stat change patterns are drawn from.
 * - `/a/0/9/0`: the 143 scripts a Pokémon's picture moves by when it enters (`pl_poke_anm`; script 10 differs).
 * - overlay 7 rodata (compressed; read decompressed): the position and emitter axis tables (Platinum's bytes), the
 *   switched backgrounds (59 rows, one more than Platinum's) and the stat change patterns, each checked by SHA-1.
 * No ball or frontier particles: the send-out effect and the Frontier scenes are not HeartGold's here.
 */
import type { NitroFs } from '@opensinnoh/nds';
import { readNarc } from '@opensinnoh/nds';
import { scriptUse } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { animData, animScripts, animSpriteSheets, animTable, particleSystem, pokemonAnims, scriptWords, type AnimImport } from '../battle/anim.ts';
import type { Sheets } from '../ui2d/sheets.ts';

const PATHS = {
  moves: '/a/0/1/0',
  common: '/a/0/6/1',
  particles: '/a/0/2/9',
  clact: ['/a/0/2/2', '/a/0/2/3', '/a/0/2/4', '/a/0/2/5'],
  battBg: '/a/0/0/7',
  pokemonAnims: '/a/0/9/0',
};
/** Moves 1–467 and `none` (the members after are unused test scripts, as on Platinum). */
const MOVE_SCRIPTS = 468;
const OVERLAY = 7;
/** Overlay 7 rodata by RAM address. */
const TABLES = {
  positions: { ram: 0x0223687c, size: 8 * 24 * 12, sha1: '96f4facda81df99113442719b639870d8f7d541c' },
  axes: { ram: 0x02235620, size: 8 * 36 * 12, sha1: '9b4f6412313b30a035c418bdc5152130e5457394' },
  /** 59 × {NCGR, NCLR, NSCR, NSCR mirrored, NSCR contest} in /a/0/0/7. */
  backgrounds: { ram: 0x02234f48, size: 59 * 5 * 4, sha1: '9b5fd8f4c2b9e33a241f9d40d68060595d3ebc38' },
  statChange: { ram: 0x0223680c, size: 4 * 4 * 4, sha1: '90ee9a11010cc15a992d37c298af386c431f83a2' },
} as const;
/** The commands HeartGold adds after Platinum's last (WaitForLRX, 84). */
const HEARTGOLD_ONLY = /^battle anim: unknown opcode (85|86|87) /;

/** `moveIds[n]`: the id of move n. `unknown`: the report's; the scripts left out land there. */
export async function importHgssBattleAnims(fs: NitroFs, moveIds: Map<number, Id>, sheets: Sheets, unknown: (kind: string, what: string) => void): Promise<AnimImport> {
  const ns = 'heartgold';
  const moves = readNarc(fs.file(PATHS.moves));
  if (moves.length < MOVE_SCRIPTS) throw new Error(`${PATHS.moves}: ${moves.length} members, expected at least ${MOVE_SCRIPTS}`);
  const members = moves.slice(0, MOVE_SCRIPTS).map((m, n) => {
    const code = scriptWords(m, `${PATHS.moves} member ${n}`);
    try {
      if (code.length) for (const friendly of [false, true]) scriptUse(code, friendly);
      return m;
    } catch (e) {
      const message = (e as Error).message;
      if (!HEARTGOLD_ONLY.test(message)) throw new Error(`${PATHS.moves} member ${n}: ${message}`, { cause: e });
      unknown('battle-anim', `move ${n}: ${message.slice('battle anim: '.length)} (HeartGold's own command): not imported`);
      return null;
    }
  });
  const battleAnimations = animScripts(ns, { path: PATHS.moves, members }, { path: PATHS.common, members: readNarc(fs.file(PATHS.common)) }, moveIds);
  animSpriteSheets(
    battleAnimations,
    PATHS.clact.map((p) => readNarc(fs.file(p))),
    sheets,
  );
  const particleSystems = readNarc(fs.file(PATHS.particles)).map((bytes, n) => particleSystem(ns, PATHS.particles, bytes, n, sheets));
  const code = fs.overlayCode(OVERLAY);
  const ram = fs.overlays().find((o) => o.id === OVERLAY)!.ramAddress;
  const table = (key: keyof typeof TABLES) => animTable(key, code, OVERLAY, TABLES[key].ram - ram, TABLES[key].size, TABLES[key].sha1);
  const data = animData(ns, { positions: await table('positions'), axes: await table('axes'), backgrounds: await table('backgrounds'), statChange: await table('statChange') }, PATHS.battBg, readNarc(fs.file(PATHS.battBg)), pokemonAnims(fs, PATHS.pokemonAnims), sheets);
  return { battleAnimations, particleSystems, battleAnimData: [data] };
}
