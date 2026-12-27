/**
 * Audio (contracts 0.18.0; docs/research/audio.md). Two seams:
 * - `AudioHost`: the game's sound system (decomp sound_system.c, sound.c, sound_playback.c, field_bgm.c),
 *   which the VM, the world, battles and menus call. It is deterministic and runs headless: it knows what
 *   plays from the records (sequence lengths in `Sequence.frames`), never from the audio clock. Waits on
 *   sound (fanfares, cries, sound effects, fades) are counted in game ticks.
 * - `AudioOutput`: where the host sends what to play (the browser's AudioWorklet synth). Output only:
 *   nothing comes back, so game timing never depends on it. Headless games have none.
 *
 * Records (registries `sequences`, `soundBanks`, `waveArchives`, `soundPlayers`, `cries`) keep the DS
 * sound data procedural: sequences are SSEQ bytecode, banks are instrument tables, wave archives are
 * the SWAR samples (PCM8/PCM16/IMA-ADPCM). Nothing is pre-rendered.
 */
import { nsOf, type Id } from '@opensinnoh/core';
import type { AssetRef } from './records.ts';
import type { Registries } from './runtime.ts';
import { baseNs } from './script-games.ts';

const engineSounds = new WeakMap<Registries, { table: Record<string, Id> | null; bySource: Map<number, Id>; byName: Map<string, Id> }>();

/**
 * 0.61.0. The sequence the engine means by `sound`, Platinum's sequence number or SDAT name (its own menu, field,
 * battle and title sounds; not a script's or an animation's operand, which are the base's own numbers: `sourceIndex`).
 * A base with a `NewGame.sounds` table answers a number from it (`role` first, when given and in the table: a sound the
 * base plays where Platinum plays that number, as HeartGold's start menu closing with its own cancel), and a name from
 * it or else by the base's own sequence of that name; without a table, the base's sequence whose `sourceIndex` is the
 * number, or whose id ends in the name. Undefined when the packs have none.
 */
export function engineSequence(registries: Registries, sound: number | string, role?: string): Id | undefined {
  let e = engineSounds.get(registries);
  if (!e) {
    const tables = [...registries.newGame.values()].flatMap((g) => (g.sounds ? [g.sounds] : []));
    const bySource = new Map<number, Id>();
    const byName = new Map<string, Id>();
    const base = baseNs(registries);
    for (const s of registries.sequences.values()) {
      if (nsOf(s.id) !== base) continue;
      if (s.sourceIndex !== undefined) bySource.set(s.sourceIndex, s.id);
      const name = s.id.slice(s.id.indexOf(':') + 1);
      if (!byName.has(name)) byName.set(name, s.id);
    }
    engineSounds.set(registries, (e = { table: tables[0] ?? null, bySource, byName }));
  }
  if (typeof sound === 'string') return e.table?.[sound] ?? e.byName.get(sound);
  if (!e.table) return e.bySource.get(sound);
  return (role !== undefined ? e.table[role] : undefined) ?? e.table[String(sound)];
}

/** One sound frame: the DS sound library updates every 2728 × 64 ARM7 cycles (≈ 5.2095 ms). */
export const SOUND_FRAME_CYCLES = 2728 * 64;
/** One 30 Hz game tick: two vblanks of 355 × 263 dots at 6 ARM7 cycles each (≈ 33.43 ms). */
export const GAME_TICK_CYCLES = 2 * 6 * 355 * 263;

/** Sound frames → whole game ticks, rounded up (the game sees a sequence end on the next tick). */
export function soundFramesToTicks(frames: number): number {
  return Math.ceil((frames * SOUND_FRAME_CYCLES) / GAME_TICK_CYCLES);
}

/**
 * A sound player (SDAT PLAYER, decomp PLAYER_*): sequences at once and the hardware channels it may take. */
export interface SoundPlayer {
  id: Id;
  /** The decomp PLAYER_* number: 0 PV (cries), 1 FIELD, 2 ME (fanfares), 3–6 SE_1–4, 7 BGM. The game picks the handle by it. */
  sourceIndex: number;
  maxSequences: number;
  /** Bit n = hardware channel n (0–15). */
  channels: number;
}

/** A sequence (SDAT SEQ, decomp SEQ_*): BGM, fanfares, sound effects and the cry sequence. */
export interface Sequence {
  id: Id;
  sourceIndex?: number;
  /** The SSEQ event bytecode (the DS sequence format, docs/research/audio.md §2). */
  data: AssetRef;
  bank: Id;
  /** Initial player volume, 0–127. */
  volume: number;
  /** Added to every track's priority when allocating channels. */
  channelPriority: number;
  playerPriority: number;
  player: Id;
  /**
   * Sound frames (2728 × 64 ARM7 cycles, ≈ 5.21 ms) until every track has reached its end, computed by
   * the sequencer at import; null when the sequence never ends (it loops). The game times waits on it.
   */
  frames: number | null;
}

/** One key range of an instrument (SBNK; drum sets and key splits have several). */
export interface InstrumentRegion {
  /** Keys played by this region, inclusive. */
  low: number;
  high: number;
  type: 'pcm' | 'psg' | 'noise';
  /** pcm: the bank's wave archive slot (0–3) and the wave in that archive. */
  archive?: number;
  wave?: number;
  /** psg: duty cycle 0–7 (high for (duty + 1) / 8 of the period). */
  duty?: number;
  /** The key that plays the wave at its own rate (psg and noise: at C4). */
  baseKey: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  /** 0–127, 64 = centre. */
  pan: number;
}

/** An instrument bank (SDAT BANK / SBNK). `instruments[program]`: null = no instrument. */
export interface SoundBank {
  id: Id;
  sourceIndex?: number;
  /** Up to 4 wave archive slots. */
  waveArchives: (Id | null)[];
  instruments: (InstrumentRegion[] | null)[];
}

/** A wave archive (SDAT WAVEARC): the SWAR file. */
export interface WaveArchive {
  id: Id;
  sourceIndex?: number;
  data: AssetRef;
}

/**
 * A Pokémon's cry (decomp Sound_PlayPokemonCry): the cry sequence played with the species' bank. Keyed
 * by species id. `forms` maps a form number to its own bank (Shaymin Sky); other forms use `bank`.
 */
export interface Cry {
  id: Id;
  sequence: Id;
  bank: Id;
  /** Sound frames the plain cry plays (the cry sequence with this bank, measured at import). */
  frames: number;
  forms?: Record<string, { bank: Id; frames: number }>;
}

/**
 * Cry variations (decomp enum PokemonCryMod, Sound_PlayPokemonCryEx): pitch, length and the echo
 * (chorus) by use. `pokedex` is the plain cry; `pokedex-chorus` adds the echo. `hyper-voice-1` (Hyper Voice) and
 * `uproar-1` (Growl) play the cry backwards (0.66.1).
 */
export type CryMod =
  | 'normal'
  | 'half'
  | 'field-event'
  | 'faint'
  | 'pinch'
  | 'pinch-half'
  | 'mid-move'
  | 'howl-1'
  | 'howl-2'
  | 'hyper-voice-1'
  | 'hyper-voice-2'
  | 'uproar-1'
  | 'uproar-2'
  | 'pokedex'
  | 'pokedex-chorus';

/** What the VM, world, battles and menus ask of the game's sound system. Every method is deterministic. */
export interface AudioHost {
  /** Sound_PlayBGM: start a BGM now (field BGM on the field player, others on the BGM player). Null stops. */
  playBgm(seq: Id | null): void;
  /** Sound_StopBGM(current): stop the current BGM. */
  stopBgm(): void;
  /**
   * 0.109.0. `playBgm` in place of the song that sounds now, whichever music player that is on (a mod's song may use either):
   * scripts and the victory music. A paused song waits as before. Null stops.
   */
  replaceBgm(seq: Id | null): void;
  /**
   * 0.109.0. Sound_SetSceneAndPlayBGM for a scene with music of its own (a trade, an egg, a contest, the credits …):
   * everything stops, the field's music too, then `seq` plays alone (null: silence). `reverb` (0–127): over it until it
   * ends (Sound_ConfigureBGMChannelsAndReverb: the title 30, the ending 15). The game brings the field's music back as the
   * field comes back.
   */
  playCutsceneBgm(seq: Id | null, reverb?: number): void;
  /** 0.109.0. Sound_SetSceneAndPlayBGM for the battle scene: the field's music pauses under `seq`. */
  playBattleBgm(seq: Id | null): void;
  /**
   * 0.109.0. Sound_SetSceneAndPlayBGM for the field scene: nothing while the field scene is on (its song goes on), else the
   * song that a battle paused fades back in over 40 ticks, or `seq` starts.
   */
  playFieldBgm(seq: Id | null): void;
  /** 0.109.0. FieldBGM_PlayEffectiveForMapHeader: `playFieldBgm` of the zone's effective BGM. */
  playEffectiveForZone(zone: Id): void;
  /** Sound_FadeOutBGM: move the BGM volume to `volume` (0–127) over `ticks`. */
  fadeOutBgm(volume: number, ticks: number): void;
  /**
   * 0.90.0. Sound_TryFadeOutToBGM, as a map change to `zone` starts: the BGM fades out over 40 ticks, unless it is fixed or
   * the zone's own already.
   */
  fadeOutForMap(zone: Id): void;
  /** Sound_FadeInBGM(127, ticks, from zero). */
  fadeInBgm(ticks: number): void;
  /** Sound_IsFadeActive: a fade started by the two above (or a BGM change) is still running. */
  fadeActive(): boolean;
  /** The BGM playing now (Sound_GetCurrentBGM), or null. */
  currentBgm(): Id | null;
  /** FieldBGM_GetForMapHeader: the zone's BGM for the time of day (and the special BGM override rules). */
  fieldBgm(zone: Id): Id | null;
  /** FieldBGM_GetEffective: surfing music, then the special BGM, over the zone's BGM. */
  effectiveBgm(zone: Id): Id | null;
  /**
   * FieldBGM_TryFadeOut(mode 1): unless the BGM is fixed or already `seq`, the BGM fades out over 60 ticks
   * and `seq` starts (on the bike it fades in over 30). Zone connections and the bike use it.
   */
  fadeToBgm(seq: Id | null): void;
  /** 0.86.0. The theme of surfing or the Bicycle in a zone (Johto's own in Johto), or null when the packs have none. */
  rideBgm(ride: 'surf' | 'cycle', zone: Id): Id | null;
  /** FieldBGM_SetOverride (`set_special_bgm`, the bike): null clears it. A map load and a zone connection clear it too. */
  setSpecialBgm(seq: Id | null): void;
  /** Sound_SetBGMFixed: while fixed, zone changes do not change the BGM. */
  setBgmFixed(fixed: boolean): void;
  /** Sound_SetBGMPlayerPaused. */
  setBgmPaused(player: 'field' | 'bgm', paused: boolean): void;
  /** Sound_SwapBGM: pause the field BGM and play another (trainer eyes-meet themes). */
  swapBgm(seq: Id): void;
  /**
   * Sound_PlayEffect; `pan`: Sound_PlayPannedEffect (-128 left to 127 right). 0.71.0: `on` plays it on another effect player
   * (0–3: PLAYER_SE_1–4) at a pitch (1/64 semitones), as the badges chime.
   */
  playSe(seq: Id, pan?: number, on?: { player: number; pitch: number }): void;
  /** Sound_StopEffect. */
  stopSe(seq: Id): void;
  /** Sound_IsEffectPlaying: a sequence plays on that sound effect's player. */
  sePlaying(seq: Id): boolean;
  /** Sound_IsSequencePlaying (`is_sequence_playing`): any sequence plays on its player. */
  sequencePlaying(seq: Id): boolean;
  /** Sound_SetInitialVolumeForSequence: the volume (0–127) of that sequence's player. */
  setPlayerVolume(seq: Id, volume: number): void;
  /**
   * 0.28.1. Sound_SetPlayerVolume(PLAYER_FIELD, volume) (`set_player_volume`, Route 224's tablet scene): the field
   * player's own volume (0–127, NNS_SndPlayerSetPlayerVolume), kept for every sequence it plays until set again.
   */
  setFieldVolume(volume: number): void;
  /** Sound_PlayFanfare: pauses the BGM and plays the fanfare on the ME player. */
  playFanfare(seq: Id): void;
  /**
   * Sound_IsBGMPausedByFanfare (`wait_fanfare`): true while the fanfare plays and for 15 checks after;
   * each call counts one check. When it returns false the BGM has resumed.
   */
  waitFanfare(): boolean;
  /** Spear Pillar's two panned cry handles (0.27.20): on stops the cries and alternates handles; off restores one. */
  setDualCry(enabled: boolean): void;
  /** Sound_PlayPokemonCryEx (default `normal`). `pan` −127..127 is halved to the channel pan, `volume` 0–127. */
  playCry(species: Id, form?: number, mod?: CryMod, pan?: number, volume?: number): void;
  /** Sound_IsPokemonCryPlaying. */
  cryPlaying(): boolean;
  /** 0.73.0. Sound_StopPokemonCries. */
  stopCries(): void;
  /** 0.73.0. The playing cry bent (crysub.c): its pitch in 1/64 semitones (the echo's with it), its pan (−128..127) and its echo's volume (0–127). */
  bendCry(bend: { pitch: number; pan: number; echo: number }): void;
  /** 0.73.0. An effect over everything that sounds, until set again (null: none). */
  setOutputEffect(effect: OutputEffect | null): void;
}

/**
 * 0.73.0. The DS's sound capture effects: `reverb` (Sound_StartReverb: what sounded 64 ms ago again at `volume`, 0–127) and
 * `filter` (Sound_StartFilter: the average of the last `size` samples at 22 kHz, 1–8).
 */
export type OutputEffect = { kind: 'reverb'; volume: number } | { kind: 'filter'; size: number };

/**
 * One instruction to the synth. `handle` names an NNS sound handle (decomp SoundHandleType: 'field-bgm',
 * 'bgm', 'fanfare', 'se-1'..'se-4', 'cry', 'echo'); each plays one sequence at a time and starting
 * another stops it. Tick counts are the game's 30 Hz ticks (one NNS_SndMain call each).
 */
export type AudioCommand =
  /**
   * Start `seq` on `handle` (with `bank` instead of the sequence's own: cries). `reversed` (0.66.1): its waves play
   * backwards, once, at this many samples a second (Sound_PlayWaveOutReversed).
   */
  | { op: 'start'; handle: string; seq: Id; bank?: Id; reversed?: number }
  /** Stop, after a fade to silence over `ticks` (0 = now, the notes release). */
  | { op: 'stop'; handle: string; ticks: number }
  /** NNS_SndPlayerMoveVolume: the handle's volume to `volume` (0–127) over `ticks`. */
  | { op: 'volume'; handle: string; volume: number; ticks: number }
  /** NNS_SndPlayerSetInitialVolume (0–127). */
  | { op: 'initial-volume'; handle: string; volume: number }
  /** 0.28.1. NNS_SndPlayerSetPlayerVolume: the volume (0–127) of every sequence on the sound player `player` (a `soundPlayers` id), now and later. */
  | { op: 'player-volume'; player: Id; volume: number }
  | { op: 'pause'; handle: string; paused: boolean }
  /** NNS_SndPlayerSetTrackPitch on every track: 1/64 semitones. */
  | { op: 'pitch'; handle: string; pitch: number }
  /** NNS_SndPlayerSetTrackPan on every track: −128..127. */
  | { op: 'pan'; handle: string; pan: number }
  /** 0.73.0. The effect over the whole output (null: none). */
  | { op: 'effect'; effect: OutputEffect | null }
  /** Stop every handle now, and the effect. */
  | { op: 'stop-all' };

export interface AudioOutput {
  send(command: AudioCommand): void;
}
