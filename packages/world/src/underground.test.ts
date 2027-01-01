/** What the Digger Drill shows over its prompt (SecretBases_ProcessBaseCreateRequest's drill states). */
import { expect, it } from 'vitest';
import { f, newState, registries } from './testing.ts';
import { UndergroundField, type UndergroundHost } from './underground.ts';

/** The player below a wall, and what the field is asked to show. */
function drilling() {
  const shown: string[] = [];
  const goods = Object.assign([], { [130]: { prop: f('PROP_HOUSE') } });
  const host = {
    reg: registries,
    state: newState('GROTTO', 110, 210, 'up'),
    tables: { zone: f('GROTTO'), goods },
    hero: () => ({ x: 110, z: 210, facing: 'up' }),
    blocked: (_x: number, z: number) => z === 209,
    groundY: () => 0,
    playSe: (name: string) => shown.push(name),
    smoke: (x: number, z: number) => shown.push(`smoke ${x},${z}`),
    drillSparks: (x: number, z: number) => shown.push(`sparks ${x},${z}`),
  } as unknown as UndergroundHost;
  const field = new UndergroundField(host);
  const entrances = () => field.props().map((p) => [p.prop, p.position]);
  return { field, shown, entrances };
}

it('sparks fly first; the hole comes in a puff of smoke, and goes in another when the player fills it again', () => {
  const { field, shown, entrances } = drilling();
  field.drill(0);
  expect(entrances()).toEqual([]);
  expect(shown).toEqual(['SEQ_SE_DP_DORIRU', 'sparks 110,209']);
  field.cavernFound();
  expect(shown.splice(0)).toEqual(['SEQ_SE_DP_DORIRU', 'sparks 110,209', 'smoke 110,209']);
  expect(entrances()).toEqual([[f('PROP_HOUSE'), [1768, 0, 3352]]]);
  field.appDone({ app: 'ug-base', prompt: 'drill', answer: 'no' });
  expect([shown, entrances()]).toEqual([['smoke 110,209'], []]);
});

it('no cavern is found without the drill', () => {
  expect(() => drilling().field.cavernFound()).toThrow(/without the drill/);
});
