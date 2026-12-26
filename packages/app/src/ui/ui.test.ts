import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { hpColor, hpPixels, runOn } from './art.ts';
import { DEFAULT_OPTIONS, parseOptions } from './options.ts';
import { fingerTouch } from './poketch.ts';
import { poketchAppIndex, UiStrings } from './strings.ts';

const fixture = JSON.parse(readFileSync(new URL('../../../../packs/fixture/data.json', import.meta.url), 'utf8')) as {
  texts: { id: Id; text: string }[];
};
const texts = new Map(fixture.texts.map((t) => [t.id, t]));

describe('UI strings', () => {
  it('reads the Pokétch app names from the base pack namespace (fixture has original strings)', () => {
    expect(new UiStrings({ texts, poketchApps: new Map() }, 'fixture').poketchApp('fixture:POKETCH_APPID_DIGITALWATCH' as Id)).toBe('CLOCK');
  });

  it('fails loudly when a pack lacks a name', () => {
    const partial = new Map([...texts].filter(([id]) => id !== 'fixture:pl_msg_00000457_00000'));
    expect(() => new UiStrings({ texts: partial, poketchApps: new Map() }, 'fixture')).toThrow(/fixture:pl_msg_00000457_00000/);
  });

  it('maps Pokétch app ids by decomp name', () => {
    expect(poketchAppIndex('platinum:POKETCH_APPID_PARTYSTATUS' as Id, new Map())).toBe(4);
    expect(() => poketchAppIndex('platinum:POKETCH_APPID_NOPE' as Id, new Map())).toThrow();
  });
});

describe('HP bar (decomp HealthBar_PixelCount / HealthBar_Color over 48 px)', () => {
  it('rounds down, keeps 1 px above 0 and colours by pixels', () => {
    expect(hpPixels(1, 200)).toBe(1);
    expect(hpPixels(0, 20)).toBe(0);
    expect(hpPixels(20, 20)).toBe(48);
    expect(hpColor(20, 20)).toBe('max');
    expect(hpColor(11, 20)).toBe('green');
    expect(hpColor(10, 20)).toBe('yellow');
    expect(hpColor(4, 20)).toBe('red');
  });
});

describe('stored options', () => {
  it('parse strictly: missing is the default; unreadable or out of range says why', () => {
    expect(parseOptions(null)).toEqual({ options: DEFAULT_OPTIONS, problem: null });
    expect(parseOptions(JSON.stringify({ ...DEFAULT_OPTIONS, textSpeed: 2 })).options.textSpeed).toBe(2);
    expect(parseOptions(JSON.stringify({ ...DEFAULT_OPTIONS, followerStyle: 2 })).problem).toBe('followerStyle is 2');
    expect(parseOptions('{"textSpeed": 2,').problem).toMatch(/^not JSON/);
    expect(parseOptions('[]').problem).toBe('not an object');
    expect(parseOptions(JSON.stringify({ ...DEFAULT_OPTIONS, frame: 20 }))).toEqual({ options: DEFAULT_OPTIONS, problem: 'frame is 20' });
    expect(parseOptions(JSON.stringify({ ...DEFAULT_OPTIONS, extra: 1 })).problem).toBe('unknown keys extra');
    // Older device settings gain new defaults without losing existing choices.
    const old: Record<string, number> = { ...DEFAULT_OPTIONS, textSpeed: 2, followers: 1, sound: 1 };
    delete old.tradeEvolution;
    delete old.followerStyle;
    delete old.autoLowercase;
    expect(parseOptions(JSON.stringify(old))).toEqual({ options: { ...DEFAULT_OPTIONS, textSpeed: 2, followers: 1, sound: 1 }, problem: null });
  });
});

describe('a finger on the Pokétch', () => {
  const arrows = [{ x: 64, y: 112, width: 16, height: 16 }, { x: 112, y: 112, width: 16, height: 16 }];
  it('lands in the target it is in, else in the nearest one within 44 CSS px, else where it is', () => {
    expect(fingerTouch({ x: 70, y: 120 }, arrows, 1)).toEqual({ x: 70, y: 120 });
    expect(fingerTouch({ x: 60, y: 100 }, arrows, 1)).toEqual({ x: 64, y: 112 });
    expect(fingerTouch({ x: 100, y: 130 }, arrows, 1)).toEqual({ x: 112, y: 127 });
    expect(fingerTouch({ x: 96, y: 60 }, arrows, 1)).toEqual({ x: 96, y: 60 });
    // On a card twice the size a 16 px arrow is 32 CSS px: 3 more each side.
    expect(fingerTouch({ x: 60, y: 120 }, arrows, 2)).toEqual({ x: 60, y: 120 });
    expect(fingerTouch({ x: 61, y: 120 }, arrows, 2)).toEqual({ x: 64, y: 120 });
  });
});

it("runs a board's edge colours on at the picture's rows, the last one's down a strip under it", () => {
  const colors = { top: 'red', bottom: 'blue', left: ['red', 'green'], right: ['red', 'green'] };
  expect(runOn(colors, 0, 20)).toContain('red 0px 10px, green 10px 20px, blue 20px 100%');
  expect(runOn(colors, 0, 40, 4)).toContain('red 0px 10px, green 10px 40px, blue 40px 100%');
});
