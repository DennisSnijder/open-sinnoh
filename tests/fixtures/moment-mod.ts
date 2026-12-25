/**
 * Original test mods for the fixture base whose scripts run by themselves at a moment of the field (`moments` records,
 * contracts 0.95.0). `momentMod` makes any; the Catch Club counts every catch and speaks at the third, and pays a prize
 * after each battle won.
 */
import { strToU8 } from 'fflate';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import type { Moment } from '@opensinnoh/contracts';

export interface MomentMod {
  id: string;
  /** `[on, label, when?]`, ids without the namespace. */
  moments: [Moment['on'], string, [string, number]?][];
  vars?: string[];
  texts?: Record<string, string>;
  /** Script IR; `~` stands for the mod's namespace. */
  ir: string;
  [registry: string]: unknown;
}

/** The mod's files (for `modZip`). */
export function momentModFiles({ id, moments, vars = [], texts = {}, ir, ...rest }: MomentMod): Record<string, Uint8Array> {
  const manifest = { id, name: id.replace('-', ' '), version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] };
  const data = {
    moments: moments.map(([on, label, when], i) => ({ id: `${id}:MOMENT_${i}`, on, label: `${id}:${label}`, ...(when ? { when: { var: `${id}:${when[0]}`, equals: when[1] } } : {}) })),
    vars: vars.map((v) => ({ id: `${id}:${v}`, initial: 0, scope: 'saved' })),
    texts: Object.entries(texts).map(([name, text]) => ({ id: `${id}:${name}`, text })),
    ...rest,
  };
  return { 'pack.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(data)), 'scripts.ir': strToU8(ir.replaceAll('~', id)) };
}

/** The mod as a loaded pack; a fresh one each time, to edit. */
export function momentMod(mod: MomentMod): PackData {
  const files = momentModFiles(mod);
  return readPackFolder((path) => files[path] && new TextDecoder().decode(files[path]), mod.id);
}

/** A script that shows one line. */
export const says = (label: string, text: string) => `~:${label}::
  lock_all
  message text(~:${text})
  wait_button
  close_message
  release_all
  end
`;

/** VAR_0x8000, VAR_0x8001 and VAR_0x8002 of the fixture. */
export const PARAMS = ['fixture:VAR_MSG_PRE', 'fixture:VAR_MSG_POST', 'fixture:VAR_MSG_FEW'] as const;

export const CLUB = 'catch-club';
export const CATCH_CLUB: MomentMod = {
  id: CLUB,
  moments: [['caught', 'Caught'], ['battle-end', 'BattleEnd']],
  vars: ['VAR_CAUGHT', 'VAR_SPECIES', 'VAR_WHERE', 'VAR_RESULT', 'VAR_FOE', 'VAR_TRAINER'],
  texts: { Text_Third: 'The Catch Club:\nthat makes three!' },
  ir: `~:Caught::
  set_var_from_var var(~:VAR_SPECIES), var(${PARAMS[0]})
  set_var_from_var var(~:VAR_WHERE), var(${PARAMS[1]})
  add_var var(~:VAR_CAUGHT), 1
  compare_var_to_value var(~:VAR_CAUGHT), 3
  go_to_if "eq", label(~:Caught_Third)
  end

${says('Caught_Third', 'Text_Third')}
~:BattleEnd::
  set_var_from_var var(~:VAR_RESULT), var(${PARAMS[0]})
  set_var_from_var var(~:VAR_FOE), var(${PARAMS[1]})
  set_var_from_var var(~:VAR_TRAINER), var(${PARAMS[2]})
  compare_var_to_value var(${PARAMS[0]}), 1
  go_to_if "eq", label(~:BattleEnd_Won)
  end

~:BattleEnd_Won::
  give_money 100
  end
`,
};
