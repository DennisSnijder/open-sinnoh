/**
 * An original test mod for the fixture base: two items that run a script of their own (`useLabel`, contracts 0.94.0).
 * The Bell is a key item that can be registered; it says a line and counts its rings. The Cracker goes with each use
 * (`useConsumes`) and can be registered too, so its last use must take it off Y.
 */
import { strToU8 } from 'fflate';
import { readPackFolder, type PackData } from '@opensinnoh/core';

export const ITEM_MOD = 'small-tools';
export const BELL = `${ITEM_MOD}:ITEM_BELL`;
export const CRACKER = `${ITEM_MOD}:ITEM_CRACKER`;
export const RINGS = `${ITEM_MOD}:VAR_RINGS`;
export const POPS = `${ITEM_MOD}:VAR_POPS`;

const item = (name: string, label: string, plural: string, icon: string, extra: Record<string, unknown>) => ({
  id: `${ITEM_MOD}:ITEM_${name.toUpperCase()}`, name, plural: `${ITEM_MOD}:Text_${plural}`, description: `${ITEM_MOD}:Text_${name}Desc`, icon: `fixture:sprites/items/${icon}.png`,
  price: 0, holdEffect: 'NONE', holdParam: 0, pluckEffect: 0, fling: { effect: 0, power: 0 }, battlePocket: 0, battleUse: 0, fieldUse: 0, canRegister: true, useLabel: `${ITEM_MOD}:${label}`, ...extra,
});
const text = (name: string, line: string) => ({ id: `${ITEM_MOD}:Text_${name}`, text: line });

const DATA = {
  items: [item('Bell', 'Bell_Use', 'Bells', 'town_guide', { pocket: 'key_items', preventToss: true }), item('Cracker', 'Cracker_Use', 'Crackers', 'lamp_oil', { pocket: 'items', preventToss: false, useConsumes: true })],
  texts: [text('Bells', 'Bells'), text('BellDesc', 'A small brass bell.'), text('Rang', 'The bell rings clear.'), text('Crackers', 'Crackers'), text('CrackerDesc', 'Pops once.'), text('Popped', 'The cracker pops!')],
  vars: [RINGS, POPS].map((id) => ({ id, initial: 0, scope: 'saved' })),
};

const use = (label: string, variable: string, line: string) => `${ITEM_MOD}:${label}::
  lock_all
  add_var var(${variable}), 1
  message text(${ITEM_MOD}:Text_${line})
  wait_button
  close_message
  release_all
  end
`;

/** The mod's files (for `modZip`). */
export function itemModFiles(): Record<string, Uint8Array> {
  const manifest = { id: ITEM_MOD, name: 'Small tools', version: '1.0.0', engine: '^1.0.0', base: 'fixture', author: 'The OpenSinnoh tests', description: 'A bell and a cracker.', dependencies: { fixture: '^0.1.0' }, loadAfter: ['fixture'] };
  return { 'pack.json': strToU8(JSON.stringify(manifest)), 'data.json': strToU8(JSON.stringify(DATA)), 'scripts.ir': strToU8(`${use('Bell_Use', RINGS, 'Rang')}\n${use('Cracker_Use', POPS, 'Popped')}`) };
}

/** The mod as a loaded pack; a fresh one each time, to edit. */
export function itemMod(): PackData {
  const files = itemModFiles();
  return readPackFolder((path) => files[path] && new TextDecoder().decode(files[path]), ITEM_MOD);
}
