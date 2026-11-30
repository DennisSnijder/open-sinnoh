import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import { Driver, loadFixture, newState } from './test-support.ts';

/** A driver running `body` as the script `test:S` over the fixture. */
function run(body: string[], edit: (s: ReturnType<typeof newState>) => void = () => {}) {
  const fixture = loadFixture();
  const ir = parseIR(['test:S::', ...body.map((l) => `  ${l}`), '  end', ''].join('\n'));
  const labels = new Map([...fixture.labels, ...Object.entries(ir.labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
  const state = newState();
  edit(state);
  const d = new Driver(fixture.registries, labels, state);
  d.vm.start({ label: 'test:S' as Id, zone: 'fixture:TOWN' as Id, source: 'test' });
  return d;
}

describe("HeartGold's own ops", () => {
  it('gender_msg_box shows the male or the female message', () => {
    const male = run(['gender_msg_box text(fixture:Text_HelperAgain), text(fixture:Text_RoomIntro)', 'wait_button']);
    male.readMessage('Go on, the guide is east of here.');
    const female = run(['gender_msg_box text(fixture:Text_HelperAgain), text(fixture:Text_RoomIntro)', 'wait_button'], (s) => (s.gender = 'female'));
    female.readMessage('Morning light fills the room.');
  });

  it("get_menu_choice is the YES/NO window (0 yes, 1 no); the touch screen's menu ops do not wait", () => {
    const d = run(['touchscreen_menu_hide', 'get_menu_choice var(fixture:VAR_SCENE)', 'touchscreen_menu_show']);
    d.until(() => d.vm.view().yesNo !== null && d.vm.view().yesNo !== undefined, 5);
    d.press('down');
    d.press('a');
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
  });

  it("registers the Pokégear's cards and phone numbers once each", () => {
    const d = run([
      'register_gear_number 1',
      'register_gear_number 0',
      'register_gear_number 1',
      'register_gear_number 75',
      'register_pokegear_card 2',
      'register_pokegear_card 1',
      'check_registered_phone_number 0, var(fixture:VAR_SCENE)',
    ]);
    d.until(() => !d.vm.running(), 5);
    expect(d.state.pokegear).toEqual({ cards: 3, contacts: [1, 0] });
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
    // The phone card clears the others' bits (SavePokegear_RegisterCard).
    const e = run(['register_pokegear_card 2', 'register_pokegear_card 0']);
    e.until(() => !e.vm.running(), 5);
    expect(e.state.pokegear).toEqual({ cards: 0, contacts: [] });
  });

  it("plays the following Pokémon's one action and holds nothing up", () => {
    const d = run(['hg_cmd_609', 'toggle_following_pokemon_movement 0', 'following_pokemon_movement 55', 'wait_following_pokemon_movement', 'hg_cmd_605 3, 2', 'hg_cmd_608']);
    expect(d.until(() => !d.vm.running(), 3)).toBeLessThanOrEqual(1);
    expect(d.field.calls).toContain('partyFollowerAction jump_near_fast_east');
    expect(d.log.keys.size).toBe(0);
  });
});
