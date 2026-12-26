/**
 * A mod's own shop and its own music, started by its TypeScript scripts by id (contracts 0.99.0): end to end on the fixture
 * with the real world, script runner, menus and sound system, and what `opensinnoh check` says of a sound that cannot play.
 */
import { describe, expect, it } from 'vitest';
import { printIR, type Id, type PackData } from '@opensinnoh/core';
import type { MartView } from '@opensinnoh/contracts';
import { checkReferences, createGame, loadGamePacks } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { compile, label, mart, sequence, type Script } from '@opensinnoh/script';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { readPack } from '../../packages/game/test/packs.ts';
import { momentMod } from '../fixtures/moment-mod.ts';

const f = (name: string) => `fixture:${name}` as Id;
const m = (name: string) => `club:${name}` as Id;
const base = readPack('fixture');
const recordOf = (registry: 'sequences' | 'items', id: Id) => base.registries[registry]!.find((r) => r.id === id)!;

/** The club: its song, its jingle, and a clerk who sells its badge polish and a tonic to who has a badge. */
function club(body: (s: Script) => void): PackData {
  const own = (id: string, from: string) => ({ ...recordOf('sequences', f(from)), id: m(id), sourceIndex: undefined });
  return momentMod({
    id: 'club',
    moments: [],
    sequences: [own('SEQ_CLUB', 'SEQ_ROUTE'), own('SEQ_WELCOME', 'SEQ_JINGLE'), own('SEQ_BELL', 'SEQ_SE_BLIP')],
    items: [{ ...recordOf('items', f('ITEM_TONIC')), id: m('ITEM_POLISH'), sourceIndex: undefined, name: 'Polish', price: 50 }],
    marts: [{ id: m('MART_CLUB'), items: [{ item: m('ITEM_POLISH'), minBadges: 0 }, { item: f('ITEM_TONIC'), minBadges: 1 }] }],
    ir: printIR(compile([label(m('Club'), body)])),
  });
}

function run(body: (s: Script) => void) {
  const g = createGame({ packs: [base, club(body)], createWorld, createScriptRunner, createApp, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
  for (let i = 0; i < 300 && !g.canSave(); i++) {
    g.press('a');
    g.advance(2);
    g.release('a');
    g.advance(2);
  }
  expect(g.canSave()).toBe(true);
  g.scripts.start({ label: m('Club'), zone: g.state.player.zone, source: 'test' });
  return g;
}

describe('a script of a mod', () => {
  it('plays its music, its fanfare and its sound by id', () => {
    const g = run((s) => (s.playMusic(sequence(m('SEQ_CLUB'))), s.playSe(sequence(m('SEQ_BELL'))), s.waitSe(sequence(m('SEQ_BELL'))), s.playFanfare(sequence(m('SEQ_WELCOME'))), s.waitFanfare(), s.end()));
    g.advance(1);
    expect(g.sound.currentBgm()).toBe(m('SEQ_CLUB'));
    expect(g.sound.sePlaying(m('SEQ_BELL'))).toBe(true);
    for (let i = 0; i < 900 && g.scripts.running(); i++) g.advance(1);
    expect(g.scripts.running()).toBe(false);
    // The fanfare over, the club's song goes on.
    expect(g.sound.currentBgm()).toBe(m('SEQ_CLUB'));
  });

  it('opens its own shop by id: what it sells, by the badges, bought with the money', () => {
    const g = run((s) => (s.pokeMartSpecialties(mart(m('MART_CLUB'))), s.end()));
    const { money } = g.state;
    const view = () => g.app() as MartView;
    const press = () => (g.press('a'), g.advance(2), g.release('a'), g.advance(2));
    for (let i = 0; i < 60 && view()?.app !== 'mart'; i++) g.advance(1);
    for (let i = 0; i < 20 && !view().rows.length; i++) press();
    expect(view().rows.map((r) => r.label)).toEqual(['Polish']);
    for (let i = 0; i < 200 && g.state.money === money; i++) press();
    expect(g.state.money).toBe(money - 50);
    expect(Object.values(g.state.bag).flat()).toContainEqual({ item: m('ITEM_POLISH'), count: 1 });
  });
});

describe('the check', () => {
  const errors = (body: (s: Script) => void, edit: (mod: PackData) => void = () => {}) => {
    const mod = club(body);
    edit(mod);
    return checkReferences(loadGamePacks([base, mod])).filter((d) => d.severity === 'error').map((d) => d.message);
  };
  const loops = (mod: PackData) => mod.registries.sequences!.forEach((s) => Object.assign(s, { frames: null }));

  it('says when an op cannot play what it names, and when a script would wait for ever', () => {
    const fine = (s: Script) => (s.playMusic(sequence(m('SEQ_CLUB'))), s.playSe(sequence(m('SEQ_BELL'))), s.waitSe(sequence(m('SEQ_BELL'))), s.playFanfare(sequence(m('SEQ_WELCOME'))), s.pokeMartSpecialties(mart(m('MART_CLUB'))), s.end());
    expect(errors(fine)).toEqual([]);
    expect(errors(fine, loops)).toEqual([expect.stringContaining('club:SEQ_BELL never ends'), expect.stringContaining('club:SEQ_WELCOME never ends')]);
    expect(errors((s) => (s.playMusic(sequence(m('SEQ_BELL'))), s.playSe(sequence(m('SEQ_CLUB'))), s.playFanfare(sequence(m('SEQ_CLUB'))), s.end()))).toEqual([
      expect.stringContaining('club:SEQ_BELL is no music'),
      expect.stringContaining('club:SEQ_CLUB is no sound effect'),
      expect.stringContaining('club:SEQ_CLUB is no fanfare'),
    ]);
    expect(errors((s) => (s.pokeMartSpecialties(mart(m('MART_NONE'))), s.playMusic(sequence(m('SEQ_NONE'))), s.end()))).toEqual(['unknown marts club:MART_NONE', 'unknown sequences club:SEQ_NONE']);
  });
});
