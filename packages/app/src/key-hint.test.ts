import type { AppView } from '@opensinnoh/contracts';
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { buttonName, defaultBindings, type Device, type PadKind } from './controls.ts';
import { messageHint, nameTyped, typeHint } from './key-hint.ts';

describe("the naming screen's hint", () => {
  const naming = (text: string) => ({ app: 'naming', text }) as AppView;

  it('says that the keyboard types while the name is empty, until a name was typed once', () => {
    expect(typeHint(naming(''))).toBe('Type the name, then press Enter');
    expect(typeHint(naming('A'))).toBeNull();
    expect(typeHint({ app: 'bag' } as AppView)).toBeNull();
    expect(typeHint(null)).toBeNull();
    nameTyped();
    expect(typeHint(naming(''))).toBeNull();
  });
});

describe("a message that names a DS button", () => {
  const SHOES = 'platinum:TwinleafTownPlayerHouse1F_Text_LetMeReadTheInstructions' as Id;
  const NOTICE = 'platinum:TwinleafTownPlayerHouse2F_Text_XButtonOpensMenu' as Id;
  const bindings = defaultBindings();
  const say = (text: Id, device: Device, autoRun = false, kind: PadKind = 'xbox') => messageHint(text, { device, autoRun, name: (b: Button) => buttonName(bindings, b, device, false, kind) })?.words ?? null;

  it('is followed by the button of the device in use, unless it has the same name there', () => {
    expect([say(SHOES, 'keys'), say(NOTICE, 'keys')]).toEqual(['Hold X to run', 'Press Enter for the menu']);
    expect([say(SHOES, 'touch'), say(NOTICE, 'touch')]).toEqual([null, null]);
    expect(say('platinum:Route209_Text_TrainerTipsRegisterKeyItems' as Id, 'keys')).toBe('Press V for the registered item');
    expect(say(SHOES, 'pad', false, 'playstation')).toMatch(/^Hold (?!B )/);
    expect(say(SHOES, 'pad', false, 'nintendo')).toBeNull();
    expect(say('platinum:Route203_Text_TrainerTipsMovesUsePowerPoints' as Id, 'keys')).toBeNull();
  });

  it('with auto-run says that B walks, on every device', () => {
    expect([say(SHOES, 'touch', true), say(SHOES, 'keys', true)]).toEqual(['You run by yourself. Hold B to walk', 'You run by yourself. Hold X to walk']);
    expect(say(NOTICE, 'touch', true)).toBeNull();
  });

  it('follows the player’s own keys, and says nothing for a button without one', () => {
    bindings.keys.b = ['KeyB'];
    expect(say(SHOES, 'keys')).toBeNull();
    bindings.keys.b = ['KeyN'];
    expect(say(SHOES, 'keys')).toBe('Hold N to run');
    bindings.keys.b = [];
    expect(say(SHOES, 'keys')).toBeNull();
  });
});
