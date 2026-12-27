/**
 * The game's sound system on the fixture pack's original sound records: what it sends to the output,
 * and the tick timing of fades, fanfares and BGM changes (decomp sound_system.c / field_bgm.c rules).
 */
import { describe, expect, it } from 'vitest';
import { soundFramesToTicks, type AudioCommand, type Registries, type Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks } from './packs.ts';
import { SoundSystem } from './sound.ts';
import { CountingStubLog } from './stub-log.ts';
import { createGame } from './game.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const F = (s: string) => `fixture:${s}` as Id;

function system(extra: Partial<Registries> = {}) {
  const registries = { ...loadGamePacks([readPack('fixture')]).registries, ...extra } as Registries;
  const sent: AudioCommand[] = [];
  const log = new CountingStubLog(() => {});
  const field = { surfing: false, cycling: false, radar: false };
  let hour = 12;
  const flags = new Set<Id>();
  const sound = new SoundSystem({ registries, log, hour: () => hour, field: () => field, flag: (id) => flags.has(id), output: { send: (c) => void sent.push(c) } });
  return { sound, sent, log, registries, field, flags, setHour: (h: number) => (hour = h) };
}

const ticks = (sound: SoundSystem, n: number) => {
  for (let i = 0; i < n; i++) sound.tick();
};

describe('SoundSystem', () => {
  it('a cutscene BGM (the title, the intro) stops everything first, the paused field BGM too: one BGM plays', () => {
    const sequences = new Map(loadGamePacks([readPack('fixture')]).registries.sequences);
    const title = F('SEQ_TITLE');
    sequences.set(title, { ...sequences.get(F('SEQ_ROUTE'))!, id: title, sourceIndex: 1173, player: F('PLAYER_BGM') });
    const { sound, sent } = system({ sequences });
    // The session's map load behind the title started the zone's BGM; a fanfare left it paused.
    sound.playForZone(F('TOWN'));
    sound.playFanfare(F('SEQ_JINGLE'));
    sent.length = 0;
    sound.playCutsceneBgm(title);
    expect(sent).toEqual([{ op: 'stop-all' }, { op: 'start', handle: 'bgm', seq: title }]);
    expect(sound.bgmHandles()).toEqual([{ handle: 'bgm', seq: title }]);
    expect(sound.currentBgm()).toBe(title);
    // Leaving the title stops it: nothing plays (the main menu has no BGM).
    sound.stopBgm();
    expect(sound.bgmHandles()).toEqual([]);
    // The intro's start, then its BGM: still one.
    sound.playCutsceneBgm(title);
    sound.stopAllSequences();
    expect(sound.bgmHandles()).toEqual([]);
    expect(sound.currentBgm()).toBeNull();
    // A map load afterwards plays the zone's BGM alone (not resumed from a pause).
    sent.length = 0;
    sound.playForZone(F('TOWN'));
    expect(sent.at(-1)).toEqual({ op: 'start', handle: 'field-bgm', seq: F('SEQ_TOWN') });
    expect(sound.bgmHandles()).toEqual([{ handle: 'field-bgm', seq: F('SEQ_TOWN') }]);
  });

  describe('one song at a time', () => {
    const songs = () => {
      const sequences = new Map(loadGamePacks([readPack('fixture')]).registries.sequences);
      for (const name of ['SEQ_BATTLE', 'SEQ_WIN', 'SEQ_SCENE']) sequences.set(F(name), { ...sequences.get(F('SEQ_ROUTE'))!, id: F(name), sourceIndex: 2000 + sequences.size, player: F('PLAYER_BGM') });
      return sequences;
    };
    const town = { handle: 'field-bgm', seq: F('SEQ_TOWN') };

    it("a scene of its own (a trade, an egg) stops the field's song, which starts again as the field comes back", () => {
      const { sound, sent } = system({ sequences: songs() });
      sound.playForZone(F('TOWN'));
      sound.playCutsceneBgm(F('SEQ_SCENE'));
      expect(sound.songs()).toEqual([F('SEQ_SCENE')]);
      sent.length = 0;
      sound.playEffectiveForZone(F('TOWN'));
      expect(sound.bgmHandles()).toEqual([town]);
      expect(sent).toContainEqual({ op: 'stop', handle: 'bgm', ticks: 0 });
      expect(sent.at(-1)).toEqual({ op: 'start', ...town });
    });

    it("the field's scene goes on where it is: a screen without music, the Frontier's next room", () => {
      const { sound, sent } = system({ sequences: songs() });
      sound.playForZone(F('TOWN'));
      sent.length = 0;
      sound.playFieldBgm(F('SEQ_TOWN'));
      sound.playEffectiveForZone(F('TOWN'));
      // A song a script has put on stays as well.
      sound.playBgm(F('SEQ_ROUTE'));
      sent.length = 0;
      sound.playEffectiveForZone(F('TOWN'));
      expect(sent).toEqual([]);
    });

    it("a battle's song stops and the field's fades back in over 40 ticks, after an evolution too", () => {
      const { sound, sent } = system({ sequences: songs() });
      sound.playForZone(F('TOWN'));
      ticks(sound, 5);
      sound.playBattleBgm(F('SEQ_BATTLE'));
      expect(sound.songs()).toEqual([F('SEQ_BATTLE')]);
      // The Brain's cut-in has started the battle's song: the battle lets it go on.
      sent.length = 0;
      sound.playBattleBgm(F('SEQ_BATTLE'));
      expect(sent).toEqual([]);
      sound.replaceBgm(F('SEQ_WIN'));
      sound.replaceBgm(F('SEQ_SCENE'));
      expect(sound.songs()).toEqual([F('SEQ_SCENE')]);
      sent.length = 0;
      sound.playFieldBgm(F('SEQ_TOWN'));
      expect(sound.bgmHandles()).toEqual([town]);
      expect(sent.filter((c) => 'handle' in c && c.handle === 'field-bgm')).toEqual([
        { op: 'pause', handle: 'field-bgm', paused: false },
        { op: 'volume', handle: 'field-bgm', volume: 0, ticks: 0 },
        { op: 'volume', handle: 'field-bgm', volume: 127, ticks: 40 },
      ]);
    });

    it("a mod's song for either music player takes the place of the one that sounds; a paused one waits", () => {
      const { sound } = system({ sequences: songs() });
      sound.playForZone(F('TOWN'));
      sound.replaceBgm(F('SEQ_SCENE'));
      expect(sound.bgmHandles()).toEqual([{ handle: 'bgm', seq: F('SEQ_SCENE') }]);
      sound.replaceBgm(F('SEQ_ROUTE'));
      expect(sound.bgmHandles()).toEqual([{ handle: 'field-bgm', seq: F('SEQ_ROUTE') }]);
      sound.setBgmPaused('field', true);
      sound.replaceBgm(F('SEQ_SCENE'));
      expect(sound.songs()).toEqual([F('SEQ_SCENE')]);
      expect(sound.bgmHandles()).toHaveLength(2);
      sound.replaceBgm(null);
      expect(sound.songs()).toEqual([]);
    });

    it('two songs show as two, but not one that fades out for the next', () => {
      const { sound } = system({ sequences: songs() });
      sound.playForZone(F('TOWN'));
      sound.playBgm(F('SEQ_SCENE'));
      expect(sound.songs()).toEqual([F('SEQ_TOWN'), F('SEQ_SCENE')]);
      sound.playCutsceneBgm(F('SEQ_TOWN'));
      sound.fadeOutBgm(0, 30);
      sound.playBgm(F('SEQ_SCENE'));
      expect(sound.songs()).toEqual([F('SEQ_SCENE')]);
    });

    it("the title's and the ending's reverb goes with their song, whatever ends it", () => {
      const ways: Record<string, (s: SoundSystem) => void> = {
        stopped: (s) => s.stopBgm(),
        'another song': (s) => s.playBgm(F('SEQ_WIN')),
        'a battle': (s) => s.playBattleBgm(F('SEQ_BATTLE')),
        'the field': (s) => s.playForZone(F('TOWN')),
        'another scene': (s) => s.playCutsceneBgm(F('SEQ_WIN')),
        'everything stops': (s) => s.stopAllSequences(),
      };
      for (const [way, leave] of Object.entries(ways)) {
        const { sound, sent } = system({ sequences: songs() });
        sound.playCutsceneBgm(F('SEQ_SCENE'), 30);
        expect(sent.at(-1), way).toEqual({ op: 'effect', effect: { kind: 'reverb', volume: 30 } });
        sent.length = 0;
        leave(sound);
        // `stop-all` ends the synth's effect as well.
        expect(sent.some((c) => c.op === 'stop-all' || (c.op === 'effect' && c.effect === null)), way).toBe(true);
        expect(sent.some((c) => c.op === 'effect' && c.effect !== null), way).toBe(false);
        // Another screen's own effect (the Pokédex cry page) is left alone from then on.
        sound.setOutputEffect({ kind: 'filter', size: 4 });
        sent.length = 0;
        sound.stopBgm();
        expect(sent.some((c) => c.op === 'effect'), way).toBe(false);
      }
    });

    it('an output attached late gets what is on: the paused song too, and the reverb', () => {
      const { sound } = system({ sequences: songs() });
      const attach = () => {
        const sent: AudioCommand[] = [];
        sound.attach({ send: (c) => void sent.push(c) });
        return sent;
      };
      sound.playForZone(F('TOWN'));
      sound.playBattleBgm(F('SEQ_BATTLE'));
      expect(attach()).toEqual([
        { op: 'start', ...town },
        { op: 'pause', handle: 'field-bgm', paused: true },
        { op: 'start', handle: 'bgm', seq: F('SEQ_BATTLE') },
      ]);
      sound.playCutsceneBgm(F('SEQ_SCENE'), 15);
      expect(attach()).toEqual([
        { op: 'start', handle: 'bgm', seq: F('SEQ_SCENE') },
        { op: 'effect', effect: { kind: 'reverb', volume: 15 } },
      ]);
    });
  });

  it('a map load plays the zone BGM on the field player; the same BGM keeps playing on the next load', () => {
    const { sound, sent } = system();
    sound.playForZone(F('TOWN'));
    // Sound_Impl_PlayFieldBGM: a new field BGM unpauses the field player, stops everything, then starts.
    expect(sent).toEqual([{ op: 'pause', handle: 'field-bgm', paused: false }, { op: 'stop-all' }, { op: 'start', handle: 'field-bgm', seq: F('SEQ_TOWN') }]);
    expect(sound.currentBgm()).toBe(F('SEQ_TOWN'));
    sent.length = 0;
    sound.playForZone(F('ROOM'));
    expect(sent).toEqual([]);
  });

  it('night music comes from the hour (decomp IsNight: 20:00–3:59)', () => {
    const night = F('SEQ_ROUTE');
    const zones = new Map(loadGamePacks([readPack('fixture')]).registries.zones);
    zones.set(F('TOWN'), { ...zones.get(F('TOWN'))!, music: { day: F('SEQ_TOWN'), night } } as Zone);
    const { sound, setHour } = system({ zones });
    expect(sound.fieldBgm(F('TOWN'))).toBe(F('SEQ_TOWN'));
    setHour(20);
    expect(sound.fieldBgm(F('TOWN'))).toBe(night);
    setHour(3);
    expect(sound.fieldBgm(F('TOWN'))).toBe(night);
    setHour(4);
    expect(sound.fieldBgm(F('TOWN'))).toBe(F('SEQ_TOWN'));
  });

  it("a zone's alternative music plays day and night while its flag is set (SystemFlag_GetAltMusicForHeader)", () => {
    const zones = new Map(loadGamePacks([readPack('fixture')]).registries.zones);
    zones.set(F('TOWN'), { ...zones.get(F('TOWN'))!, altMusic: { flag: F('FLAG_TALKED_TO_HELPER'), music: F('SEQ_ROUTE') } } as Zone);
    const { sound, flags, setHour } = system({ zones });
    expect(sound.fieldBgm(F('TOWN'))).toBe(F('SEQ_TOWN'));
    flags.add(F('FLAG_TALKED_TO_HELPER'));
    expect(sound.fieldBgm(F('TOWN'))).toBe(F('SEQ_ROUTE'));
    setHour(22);
    expect(sound.fieldBgm(F('TOWN'))).toBe(F('SEQ_ROUTE'));
  });

  it('a zone connection fades the BGM out over 60 ticks, then starts the new zone BGM', () => {
    const { sound, sent } = system();
    sound.playForZone(F('TOWN'));
    sent.length = 0;
    sound.zoneChanged(F('ROUTE_W'));
    expect(sent).toEqual([{ op: 'volume', handle: 'field-bgm', volume: 0, ticks: 60 }]);
    expect(sound.currentBgm()).toBeNull();
    ticks(sound, 59);
    expect(sent).toHaveLength(1);
    ticks(sound, 1);
    expect(sent.slice(1)).toEqual([{ op: 'start', handle: 'field-bgm', seq: F('SEQ_ROUTE') }]);
    expect(sound.currentBgm()).toBe(F('SEQ_ROUTE'));
    // On the bike the new BGM fades in over 30 ticks.
    const bike = system();
    bike.sound.playForZone(F('TOWN'));
    bike.field.cycling = true;
    bike.sound.zoneChanged(F('ROUTE_W'));
    ticks(bike.sound, 60);
    expect(bike.sent.slice(-3)).toEqual([
      { op: 'start', handle: 'field-bgm', seq: F('SEQ_ROUTE') },
      { op: 'volume', handle: 'field-bgm', volume: 0, ticks: 0 },
      { op: 'volume', handle: 'field-bgm', volume: 127, ticks: 30 },
    ]);
  });

  /** The fixture's sequences with the rides' themes: the base's by number, a Johto add-on's own by name. */
  const rides = () => {
    const sequences = new Map(loadGamePacks([readPack('fixture')]).registries.sequences);
    const route = sequences.get(F('SEQ_ROUTE'))!;
    const add = (id: string, sourceIndex: number) => sequences.set(id as Id, { ...route, id: id as Id, sourceIndex });
    add('fixture:SEQ_SURF', 1151);
    add('fixture:SEQ_BIKE', 1152);
    add('hgss:SEQ_GS_NAMINORI', 1014);
    add('hgss:SEQ_GS_BICYCLE', 1013);
    return sequences;
  };

  it("the Bicycle's theme ends at a zone connection (FieldMapChange_UpdateGameData); Surf's goes on", () => {
    const { sound, field } = system({ sequences: rides() });
    sound.playForZone(F('TOWN'));
    sound.setSpecialBgm(sound.rideBgm('cycle', F('TOWN')));
    expect(sound.effectiveBgm(F('TOWN'))).toBe('fixture:SEQ_BIKE');
    sound.zoneChanged(F('ROUTE_W'));
    ticks(sound, 60);
    expect(sound.currentBgm()).toBe(F('SEQ_ROUTE'));
    field.surfing = true;
    sound.fadeToBgm(sound.rideBgm('surf', F('ROUTE_W')));
    ticks(sound, 60);
    sound.zoneChanged(F('TOWN'));
    ticks(sound, 60);
    expect(sound.currentBgm()).toBe('fixture:SEQ_SURF');
  });

  it("after a battle or a script's own music, the ride's theme plays on; a fanfare only pauses it", () => {
    for (const ride of ['surf', 'cycle'] as const) {
      const { sound, field } = system({ sequences: rides() });
      const theme = sound.rideBgm(ride, F('TOWN'));
      if (ride === 'surf') field.surfing = true;
      else sound.setSpecialBgm(theme);
      sound.playForZone(F('TOWN'));
      expect(sound.currentBgm()).toBe(theme);
      sound.playBattleBgm(F('SEQ_TOWN'));
      expect(sound.currentBgm()).toBe(F('SEQ_TOWN'));
      sound.playEffectiveForZone(F('TOWN'));
      expect(sound.currentBgm()).toBe(theme);
      sound.playBgm(F('SEQ_TOWN'));
      sound.fadeToBgm(sound.effectiveBgm(F('TOWN')));
      ticks(sound, 60);
      expect(sound.currentBgm()).toBe(theme);
      sound.playFanfare(F('SEQ_JINGLE'));
      for (let i = 0; i < 1000 && (sound.tick(), sound.waitFanfare()); i++);
      expect(sound.bgmHandles()).toEqual([{ handle: 'field-bgm', seq: theme }]);
    }
  });

  it("a live Poké Radar chain keeps its music over the zone's and the special one, but not over Surf's", () => {
    const sequences = rides();
    const radar = 'fixture:SEQ_RADAR' as Id;
    sequences.set(radar, { ...sequences.get(F('SEQ_ROUTE'))!, id: radar, sourceIndex: 1150 });
    const { sound, field } = system({ sequences });
    field.radar = true;
    sound.playBgm(radar);
    sound.playBattleBgm(F('SEQ_TOWN'));
    sound.playEffectiveForZone(F('TOWN'));
    expect(sound.currentBgm()).toBe(radar);
    sound.setSpecialBgm(F('SEQ_ROUTE'));
    expect(sound.effectiveBgm(F('TOWN'))).toBe(radar);
    field.surfing = true;
    expect(sound.effectiveBgm(F('TOWN'))).toBe('fixture:SEQ_SURF');
  });

  it("Johto's zones have HeartGold's own themes for the rides", () => {
    const { sound } = system({ sequences: rides() });
    expect(sound.rideBgm('surf', 'hgss:MAP_ROUTE_40' as Id)).toBe('hgss:SEQ_GS_NAMINORI');
    expect(sound.rideBgm('cycle', 'hgss:MAP_ROUTE_40' as Id)).toBe('hgss:SEQ_GS_BICYCLE');
    expect(sound.rideBgm('cycle', F('TOWN'))).toBe('fixture:SEQ_BIKE');
  });

  it('a map load while the music fades out for another starts the zone BGM again', () => {
    const { sound, sent } = system({ sequences: rides() });
    sound.playForZone(F('TOWN'));
    sound.fadeToBgm(sound.rideBgm('cycle', F('TOWN')));
    ticks(sound, 20);
    sent.length = 0;
    // Through a door into a room with the town's music, before the Bicycle's has started.
    sound.playForZone(F('ROOM'));
    expect(sent.at(-1)).toEqual({ op: 'start', handle: 'field-bgm', seq: F('SEQ_TOWN') });
    ticks(sound, 60);
    expect(sound.currentBgm()).toBe(F('SEQ_TOWN'));
  });

  it('fade_out_bgm: the fade is active for its ticks', () => {
    const { sound } = system();
    sound.playForZone(F('TOWN'));
    sound.fadeOutBgm(0, 10);
    ticks(sound, 9);
    expect(sound.fadeActive()).toBe(true);
    ticks(sound, 1);
    expect(sound.fadeActive()).toBe(false);
  });

  it('a map change fades the music out over 40 ticks, unless the next map plays the same, it is fixed or nothing plays', () => {
    const { sound, sent } = system();
    sound.playForZone(F('TOWN'));
    sent.length = 0;
    sound.fadeOutForMap(F('ROOM'));
    expect(sound.fadeActive()).toBe(false);
    sound.setBgmFixed(true);
    sound.fadeOutForMap(F('TERRAIN'));
    expect(sound.fadeActive()).toBe(false);
    sound.setBgmFixed(false);
    sound.fadeOutForMap(F('TERRAIN'));
    expect(sent).toEqual([{ op: 'volume', handle: 'field-bgm', volume: 0, ticks: 40 }]);
    ticks(sound, 39);
    expect(sound.fadeActive()).toBe(true);
    ticks(sound, 1);
    expect(sound.fadeActive()).toBe(false);
    sound.playForZone(F('TERRAIN'));
    expect(sent.at(-1)).toEqual({ op: 'start', handle: 'field-bgm', seq: F('SEQ_ROUTE') });
    sound.stopBgm();
    sound.fadeOutForMap(F('TOWN'));
    expect(sound.fadeActive()).toBe(false);
  });

  it('a map change just after a zone crossing waits out its fade, and the song left behind starts afresh', () => {
    const { sound, sent } = system();
    sound.playForZone(F('TOWN'));
    sound.zoneChanged(F('TERRAIN'));
    ticks(sound, 10);
    sent.length = 0;
    // Back into the town's own room, the route's song not started yet.
    sound.fadeOutForMap(F('ROOM'));
    ticks(sound, 60);
    expect(sound.fadeActive()).toBe(false);
    expect(sent).toEqual([]);
    sound.playForZone(F('ROOM'));
    expect(sent.at(-1)).toEqual({ op: 'start', handle: 'field-bgm', seq: F('SEQ_TOWN') });
  });

  it('a fanfare pauses the BGM, plays for its measured length, then 15 checks, and the BGM resumes', () => {
    const { sound, sent, registries } = system();
    sound.playForZone(F('TOWN'));
    sent.length = 0;
    sound.playFanfare(F('SEQ_JINGLE'));
    expect(sent).toEqual([
      { op: 'pause', handle: 'field-bgm', paused: true },
      { op: 'start', handle: 'fanfare', seq: F('SEQ_JINGLE') },
    ]);
    const length = soundFramesToTicks(registries.sequences.get(F('SEQ_JINGLE'))!.frames!);
    let waited = 0;
    // wait_fanfare checks once per tick, after the tick's sound update.
    for (; waited < 1000; waited++) {
      sound.tick();
      if (!sound.waitFanfare()) break;
    }
    expect(waited).toBe(length + 15 - 1);
    expect(sent.at(-1)).toEqual({ op: 'pause', handle: 'field-bgm', paused: false });
    expect(sound.currentBgm()).toBe(F('SEQ_TOWN'));
  });

  it('sound effects play on their player for their length; a missing cry is logged', () => {
    const { sound, registries, log } = system();
    sound.playSe(F('SEQ_SE_BLIP'));
    expect(sound.sePlaying(F('SEQ_SE_BLIP'))).toBe(true);
    ticks(sound, soundFramesToTicks(registries.sequences.get(F('SEQ_SE_BLIP'))!.frames!));
    expect(sound.sePlaying(F('SEQ_SE_BLIP'))).toBe(false);
    sound.playCry(F('SPECIES_MOSSLET'));
    expect(sound.cryPlaying()).toBe(false);
    expect(log.counts.get('audio:cry-missing')).toBe(1);
  });

  it('a sound effect may name its player and pitch (the badges polished on the trainer card)', () => {
    const { sound, sent } = system();
    sound.playSe(F('SEQ_SE_BLIP'), 0, { player: 2, pitch: 192 });
    const start = sent.find((c) => c.op === 'start')!;
    expect(sent).toContainEqual({ op: 'pitch', handle: start.handle, pitch: 192 });
  });

  it('cries: the species bank on the cry sequence, its length scaled by the pitch; the echo and short cries', () => {
    const cries = new Map([[F('SPECIES_MOSSLET'), { id: F('SPECIES_MOSSLET'), sequence: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE'), frames: 192 }]]);
    const { sound, sent } = system({ cries } as Partial<Registries>);
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'faint');
    expect(sent).toContainEqual({ op: 'start', handle: 'cry', seq: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE') });
    expect(sent).toContainEqual({ op: 'pitch', handle: 'cry', pitch: -224 });
    // 192 frames ≈ 1 s; 3.5 semitones lower plays 2^(224/768) longer.
    ticks(sound, soundFramesToTicks(Math.ceil(192 * 2 ** (224 / 768))) - 1);
    expect(sound.cryPlaying()).toBe(true);
    sound.tick();
    expect(sound.cryPlaying()).toBe(false);
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'half');
    ticks(sound, 20);
    expect(sound.cryPlaying()).toBe(false);
    expect(sent).toContainEqual({ op: 'volume', handle: 'cry', volume: 0, ticks: 10 });
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'field-event');
    expect(sent.filter((c) => c.op === 'start').map((c) => (c as { handle: string }).handle)).toEqual(['cry', 'echo']);
  });

  it('the Pokédex bends a cry as it plays: both handles, the rest of it longer the lower it is', () => {
    const cries = new Map([[F('SPECIES_MOSSLET'), { id: F('SPECIES_MOSSLET'), sequence: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE'), frames: 192 }]]);
    const { sound, sent } = system({ cries } as Partial<Registries>);
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'pokedex-chorus');
    const whole = soundFramesToTicks(192);
    ticks(sound, 10);
    sent.length = 0;
    sound.bendCry({ pitch: -1536, pan: 63, echo: 100 });
    expect(sent).toEqual([
      { op: 'pitch', handle: 'cry', pitch: -1536 },
      { op: 'pan', handle: 'cry', pan: 63 },
      { op: 'pitch', handle: 'echo', pitch: -1516 },
      { op: 'volume', handle: 'echo', volume: 100, ticks: 0 },
    ]);
    // Two octaves down, a quarter of the speed: what was left takes four times as long.
    ticks(sound, (whole - 10) * 4 - 1);
    expect(sound.cryPlaying()).toBe(true);
    sound.tick();
    expect(sound.cryPlaying()).toBe(false);
    sound.setOutputEffect({ kind: 'filter', size: 3 });
    expect(sent.at(-1)).toEqual({ op: 'effect', effect: { kind: 'filter', size: 3 } });
  });

  it('Hyper Voice and Growl play the cry backwards, cut at their length without a fade', () => {
    const cries = new Map([[F('SPECIES_MOSSLET'), { id: F('SPECIES_MOSSLET'), sequence: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE'), frames: 192 }]]);
    const { sound, sent } = system({ cries } as Partial<Registries>);
    const start = { op: 'start', seq: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE') };
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'hyper-voice-1', 0, 100);
    expect(sent.filter((c) => c.op === 'start')).toEqual([{ ...start, handle: 'cry', reversed: 14006 }, { ...start, handle: 'echo', reversed: 14006 }]);
    expect(sent).toContainEqual({ op: 'initial-volume', handle: 'echo', volume: 70 });
    ticks(sound, 14);
    expect(sound.cryPlaying()).toBe(true);
    sound.tick();
    expect(sound.cryPlaying()).toBe(false);
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'uproar-1');
    expect(sent.filter((c) => c.op === 'start')).toEqual([{ ...start, handle: 'cry', reversed: 10870 }]);
    ticks(sound, 13);
    expect(sound.cryPlaying()).toBe(false);
    expect(sent.some((c) => c.op === 'volume')).toBe(false);
  });

  it('Spear Pillar permits two cry handles, then restores ordinary single-cry playback', () => {
    const cries = new Map([[F('SPECIES_MOSSLET'), { id: F('SPECIES_MOSSLET'), sequence: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE'), frames: 192 }]]);
    const { sound, sent } = system({ cries } as Partial<Registries>);
    sound.setDualCry(true);
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'normal', -80, 80);
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'normal', 80, 40);
    expect(sent).toContainEqual({ op: 'start', handle: 'cry-2', seq: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE') });
    expect(sent).not.toContainEqual({ op: 'stop', handle: 'cry' });
    sound.setDualCry(false);
    expect(sound.cryPlaying()).toBe(false);
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'));
    expect(sent).toContainEqual({ op: 'start', handle: 'cry', seq: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE') });
  });

  it('two Pokémon that come in cry together; any other cry stops them', () => {
    const cries = new Map([[F('SPECIES_MOSSLET'), { id: F('SPECIES_MOSSLET'), sequence: F('SEQ_SE_BLIP'), bank: F('BANK_CHIPTUNE'), frames: 192 }]]);
    const { sound, sent } = system({ cries } as Partial<Registries>);
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'normal', 117, 127, true);
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'normal', 117, 127, true);
    expect(sent.filter((c) => c.op === 'start' || c.op === 'stop').map((c) => `${c.op} ${c.handle}`)).toEqual(['start cry', 'start cry-2']);
    sent.length = 0;
    sound.playCry(F('SPECIES_MOSSLET'), 0, 'faint');
    expect(sent.filter((c) => c.op === 'start' || c.op === 'stop').map((c) => `${c.op} ${c.handle}`)).toEqual(['stop cry', 'stop cry-2', 'start cry']);
  });

  it('the game plays the zone BGM on a new game and when a save loads, and sends nothing without an output', () => {
    const sent: AudioCommand[] = [];
    const game = createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}), audio: { send: (c) => void sent.push(c) } });
    expect(sent.filter((c) => c.op === 'start')).toEqual([{ op: 'start', handle: 'field-bgm', seq: game.sound.fieldBgm(game.state.player.zone) }]);
    const save = game.save();
    sent.length = 0;
    game.load(save);
    expect(sent.filter((c) => c.op === 'start')).toHaveLength(1);
    const silent = createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner: createFakeScriptRunner, seed: 1, log: new CountingStubLog(() => {}) });
    silent.advance(5);
    expect(silent.sound.currentBgm()).toBe(game.sound.currentBgm());
  });
});
