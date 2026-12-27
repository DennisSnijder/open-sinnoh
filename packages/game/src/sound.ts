import { baseNs, engineSequence, soundFramesToTicks, type AudioHost, type AudioOutput, type CryMod, type OutputEffect, type Registries, type Sequence, type StubLog } from '@opensinnoh/contracts';
import { bySource, dayPeriod, isNight, nsOf, type Id } from '@opensinnoh/core';
import { ALT_MUSIC } from './alt-music.ts';

/**
 * The game's sound system (contracts `AudioHost`): the decomp's sound_system.c state machine, the BGM
 * rules of sound.c and field_bgm.c, fanfares and cries of sound_playback.c. It runs on the 30 Hz tick
 * (SoundSystem_Tick runs once per main-loop pass) and is deterministic: what plays, and for how long,
 * comes from the records (`Sequence.frames`, `Cry.frames`), never from the synth. It sends what to play
 * to the `AudioOutput` (none headless). Not saved: a loaded game starts its zone's BGM, or the ride's (game.ts `load`).
 */

/** decomp SoundHandleType by SDAT player number (SoundSystem_GetSoundHandleTypeFromPlayerID). */
const HANDLES = ['cry', 'field-bgm', 'fanfare', 'se-1', 'se-2', 'se-3', 'se-4', 'bgm'];
const PLAYER_PV = 0;
const PLAYER_FIELD = 1;
const PLAYER_ME = 2;
const PLAYER_SE_1 = 3;
const PLAYER_BGM = 7;
/** decomp SEQ_NAMINORI (surfing) and SEQ_BICYCLE, and HeartGold's own of each. */
const RIDES = { surf: { source: 1151, heartgold: 'SEQ_GS_NAMINORI' }, cycle: { source: 1152, heartgold: 'SEQ_GS_BICYCLE' } };
/** decomp SEQ_KUSAGASA (the Poké Radar): its sequence number (`sourceIndex`). */
const SEQ_KUSAGASA = 1150;
/** sound_playback.c DEFAULT_FANFARE_DELAY: checks after the fanfare ends before the BGM resumes. */
const FANFARE_DELAY = 15;
/** Sound_TryFadeOutToBGM: Sound_FadeOutBGM(0, 40). */
const MAP_FADE = 40;

/** Why a script's op cannot play the sequence it names (a mod's `sequence(...)` ref), or undefined (`checkReferences`). */
export function cannotPlay(reg: Registries, op: string, id: Id): string | undefined {
  const seq = reg.sequences.get(id);
  const player = seq && reg.soundPlayers.get(seq.player)?.sourceIndex;
  if (!seq || player === undefined) return undefined;
  if (op === 'play_music') return player === PLAYER_FIELD || player === PLAYER_BGM ? undefined : `${id} is no music: its player is ${seq.player}, not PLAYER_FIELD or PLAYER_BGM`;
  if (op === 'play_fanfare' && player !== PLAYER_ME) return `${id} is no fanfare: its player is ${seq.player}, not PLAYER_ME`;
  if (op !== 'play_fanfare' && (player < PLAYER_SE_1 || player >= PLAYER_BGM)) return `${id} is no sound effect: its player is ${seq.player}, not PLAYER_SE_1 to PLAYER_SE_4`;
  if (seq.frames === null && (op === 'play_fanfare' || op === 'wait_se')) return `${id} never ends ("frames": null), so a script waits for it for ever: give it its length in frames`;
  return undefined;
}

type State = 'idle' | 'play' | 'playing' | 'fade-in' | 'fade-out' | 'fade-out-play' | 'fade-out-fade-in';

/** The sample rate Sound_PlayWaveOutReversed plays a cry's wave at (before its speed). */
const WAVE_OUT_RATE = 13379;
/**
 * Pitch (1/64 semitones), duration (ticks) and echo of each cry variation (Sound_PlayPokemonCryEx). `reversed`: the cry
 * backwards at that speed, on the DS's wave-out channel: it stops at its duration without the fade.
 */
const CRY_MODS: Record<CryMod, { pitch: number; duration?: number; echo?: number; reversed?: number }> = {
  normal: { pitch: 0 },
  half: { pitch: 0, duration: 20 },
  'field-event': { pitch: 64, echo: 20 },
  'mid-move': { pitch: 192, duration: 30, echo: 16 },
  faint: { pitch: -224 },
  'hyper-voice-1': { pitch: 0, duration: 15, echo: 0, reversed: 1.046875 },
  'hyper-voice-2': { pitch: 44, echo: -64 },
  'howl-1': { pitch: -128, duration: 11 },
  'howl-2': { pitch: 60, duration: 60 },
  'uproar-1': { pitch: 0, duration: 13, reversed: 0.8125 },
  'uproar-2': { pitch: -44, duration: 100 },
  pinch: { pitch: -96 },
  'pinch-half': { pitch: -96, duration: 20 },
  pokedex: { pitch: 0 },
  'pokedex-chorus': { pitch: 0, echo: 20 },
};

interface Playing {
  seq: Id;
  player: number;
  /** Ticks left (null: until stopped). */
  left: number | null;
  paused: boolean;
  /** Game ticks it has played (not paused). */
  played: number;
  /** A cry's pitch (1/64 semitones): its length goes by it. */
  pitch: number;
  /** On its way to silence, or silent: faded to 0, or stopped over some ticks. */
  out: boolean;
}

export interface SoundOptions {
  registries: Registries;
  log: StubLog;
  /** The game clock's hour (0–23; `state.gameTime.now`) for day and night BGM. */
  hour: () => number;
  /** The player's avatar state and the Poké Radar's chain (decomp FieldBGM_GetEffective: their music; FieldBGM_TryFadeOut: the bike). */
  field: () => { surfing: boolean; cycling: boolean; radar: boolean };
  /** A flag's value (`Zone.altMusic`). */
  flag: (id: Id) => boolean;
  output?: AudioOutput | null;
}

export class SoundSystem implements AudioHost {
  private readonly handles = new Map<string, Playing>();
  private state: State = 'idle';
  private current: Id | null = null;
  private next: Id | null = null;
  private fieldBgmId: Id | null = null;
  private fadeCounter = 0;
  private followUpWait = 0;
  private followUpFade = 0;
  private fanfareDelay = 0;
  /** fadeOutForMap has faded the music out, and no field music has started since. */
  private fadedForMap = false;
  private fixed = false;
  private fieldPaused = false;
  private bgmPaused = false;
  private scene: 'none' | 'field' | 'battle' | 'cutscene' = 'none';
  /** The song's own reverb (playCutsceneBgm), or 0: it ends with the song. */
  private reverb = 0;
  private special: Id | null = null;
  /** The cry-duration task (Sound_SetPokemonCryDuration): ticks left. */
  private dualCry = false;
  private nextCry = 0;
  private cryDuration: number | null = null;
  private cryReversed = false;
  output: AudioOutput | null;

  constructor(private readonly o: SoundOptions) {
    this.output = o.output ?? null;
  }

  /** The base's own sequence numbers (`sourceIndex`: what its move animations name). */
  private native(n: number): Id | undefined {
    return bySource(this.o.registries.sequences, n, baseNs(this.o.registries))?.id;
  }

  /**
   * The engine's own sound by Platinum's sequence number (contracts `engineSequence`: the base's equivalent); a pack
   * without one plays nothing (logged).
   */
  sequenceBySource(n: number, role?: string): Id | null {
    const id = engineSequence(this.o.registries, n, role);
    if (!id) this.o.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${n} in the packs (the engine's own sound): not played`);
    return id ?? null;
  }

  /** Sound_PlayEffect of the engine's own sound (UI and field sounds the game plays itself), by Platinum's number. */
  playSeBySource(n: number, role?: string, pan = 0): void {
    const seq = this.sequenceBySource(n, role);
    if (seq) this.playSe(seq, pan);
  }

  stopSeBySource(n: number): void {
    const seq = engineSequence(this.o.registries, n);
    if (seq) this.stopSe(seq);
  }

  sePlayingBySource(n: number): boolean {
    const seq = engineSequence(this.o.registries, n);
    return seq !== undefined && this.sePlaying(seq);
  }

  /** Sound_PlayEffect of the base's own sequence number (`sourceIndex`: a move animation's operand); a miss is logged. */
  playSeNative(n: number): void {
    const seq = this.native(n);
    if (seq) this.playSe(seq);
    else this.o.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${n} in the packs: not played`);
  }

  stopSeNative(n: number): void {
    const seq = this.native(n);
    if (seq) this.stopSe(seq);
  }

  sePlayingNative(n: number): boolean {
    const seq = this.native(n);
    return seq !== undefined && this.sePlaying(seq);
  }

  private sequence(seq: Id): Sequence {
    const s = this.o.registries.sequences.get(seq);
    if (!s) throw new Error(`sound: unknown sequence ${seq}`);
    return s;
  }

  private playerOf(seq: Id): number {
    const p = this.o.registries.soundPlayers.get(this.sequence(seq).player);
    if (!p) throw new Error(`sound: ${seq} has no player`);
    return p.sourceIndex;
  }

  /** An output attached late plays what is on now: each song on its handle (a paused one waits there), and its reverb. */
  attach(output: AudioOutput | null): void {
    this.output = output;
    for (const { handle, seq } of this.bgmHandles()) {
      const h = this.handles.get(handle)!;
      this.send({ op: 'start', handle, seq });
      if (h.out) this.send({ op: 'volume', handle, volume: 0, ticks: 0 });
      if (h.paused) this.send({ op: 'pause', handle, paused: true });
    }
    if (this.reverb) this.send({ op: 'effect', effect: { kind: 'reverb', volume: this.reverb } });
  }

  private send(command: Parameters<AudioOutput['send']>[0]): void {
    this.output?.send(command);
  }

  private start(handle: string, seq: Id, frames: number | null, bank?: Id, reversed?: number): void {
    this.handles.set(handle, { seq, player: this.playerOf(seq), left: frames === null ? null : soundFramesToTicks(frames), paused: false, played: 0, pitch: 0, out: false });
    this.send({ op: 'start', handle, seq, ...(bank ? { bank } : {}), ...(reversed ? { reversed } : {}) });
  }

  private stopHandle(handle: string, ticks = 0): void {
    const h = this.handles.get(handle);
    if (!h) return;
    if (ticks > 0) {
      h.left = h.left === null ? ticks : Math.min(h.left, ticks);
      h.out = true;
    } else this.handles.delete(handle);
    this.send({ op: 'stop', handle, ticks });
  }

  /** NNS_SndPlayerCountPlayingSeqByPlayerNo. */
  private playingOn(player: number): number {
    let n = 0;
    for (const h of this.handles.values()) if (h.player === player) n++;
    return n;
  }

  private handleFor(player: number): string {
    const h = HANDLES[player];
    if (!h) throw new Error(`sound: no handle for player ${player}`);
    return h;
  }

  // ------------------------------------------------------------------ the tick

  /** SoundSystem_Tick, once per game tick (after the field and the VM). */
  tick(): void {
    for (const [handle, h] of this.handles) {
      if (h.paused) continue;
      h.played++;
      if (h.left !== null && --h.left <= 0) this.handles.delete(handle);
    }
    if (!this.fanfarePlaying()) {
      if (this.fadeCounter > 0) this.fadeCounter--;
      this.updateState();
    }
    if (this.cryDuration !== null) {
      // Sound_Impl_CryDurationTask.
      if (this.cryDuration === 10 && !this.cryReversed) for (const h of ['cry', 'echo']) this.send({ op: 'volume', handle: h, volume: 0, ticks: 10 });
      this.cryDuration--;
      if (!this.cryPlaying()) this.cryDuration = 0;
      if (this.cryDuration <= 0) {
        this.stopCries();
        this.cryDuration = null;
      }
    }
  }

  private fanfarePlaying(): boolean {
    return this.playingOn(PLAYER_ME) !== 0 || this.fanfareDelay !== 0;
  }

  private updateState(): void {
    switch (this.state) {
      case 'play':
        this.state = 'playing';
        break;
      case 'fade-in':
      case 'fade-out':
        if (!this.fadeActive()) this.state = 'playing';
        break;
      case 'fade-out-play':
      case 'fade-out-fade-in':
        if (!this.fadeActive() && !this.followUpWaitTick()) {
          const fadeIn = this.state === 'fade-out-fade-in';
          this.stopHandle('bgm');
          this.playBgm(this.next);
          if (fadeIn) this.fadeInBgm(this.followUpFade);
        }
        break;
    }
  }

  /** Sound_UpdateFollowUpWaitFrames. */
  private followUpWaitTick(): boolean {
    if (this.followUpWait <= 0) {
      this.followUpWait = 0;
      return false;
    }
    return --this.followUpWait > 0;
  }

  // ------------------------------------------------------------------ BGM

  playBgm(seq: Id | null): void {
    if (seq === null) {
      this.stopBgm();
      return;
    }
    const player = this.playerOf(seq);
    if (player !== PLAYER_BGM && player !== PLAYER_FIELD) throw new Error(`sound: ${seq} is not a BGM (player ${player})`);
    const s = this.sequence(seq);
    this.endReverb();
    this.start(this.handleFor(player), seq, s.frames);
    this.current = seq;
    this.next = null;
    this.state = 'play';
  }

  /** The song that sounds on the other music player stops, as this one's own would by its start; a paused one waits. */
  replaceBgm(seq: Id | null): void {
    if (seq === null) return this.stopBgm();
    const handle = this.handleFor(this.playerOf(seq));
    for (const { handle: other } of this.bgmHandles()) {
      const h = this.handles.get(other)!;
      if (other !== handle && !h.paused && !h.out) this.stopHandle(other);
    }
    this.playBgm(seq);
  }

  private endReverb(): void {
    if (!this.reverb) return;
    this.reverb = 0;
    this.setOutputEffect(null);
  }

  stopBgm(): void {
    this.endReverb();
    const seq = this.current;
    if (seq !== null) for (const [handle, h] of this.handles) if (h.seq === seq) this.stopHandle(handle);
    this.current = null;
    this.next = null;
    this.state = 'idle';
  }

  /** The music on its handles (field BGM, BGM; fanfares, sounds and cries left out), a paused or faded-out song too. */
  bgmHandles(): { handle: string; seq: Id }[] {
    return [...this.handles].filter(([, h]) => h.player === PLAYER_FIELD || h.player === PLAYER_BGM).map(([handle, h]) => ({ handle, seq: h.seq }));
  }

  /** The songs heard now: one at most (the replay runner checks it), as one that fades out for the next no longer counts. */
  songs(): Id[] {
    return [...this.handles.values()].filter((h) => (h.player === PLAYER_FIELD || h.player === PLAYER_BGM) && !h.paused && !h.out).map((h) => h.seq);
  }

  private currentHandle(): string | null {
    if (this.current === null) return null;
    return this.handleFor(this.playerOf(this.current));
  }

  fadeOutBgm(volume: number, ticks: number): void {
    const handle = this.currentHandle();
    if (handle === null) return;
    if (!this.fadeActive()) {
      this.send({ op: 'volume', handle, volume, ticks });
      this.fadeCounter = ticks;
      const h = this.handles.get(handle);
      if (h) h.out = volume === 0;
    }
    this.state = 'fade-out';
  }

  fadeOutForMap(zone: Id): void {
    if (this.fixed || (this.current !== null && this.fieldBgm(zone) === this.current)) return;
    if (this.current === null && !this.fadeActive()) return;
    // A fanfare left to itself holds its music back until a script asks (waitFanfare), which none does during a map change.
    this.fanfareDelay = 0;
    // A fade between two songs just walked across (fadeToBgm) runs out, and the next one no longer starts.
    if (this.current === null) [this.state, this.next] = ['fade-out', null];
    else this.fadeOutBgm(0, MAP_FADE);
    this.fadedForMap = true;
  }

  fadeInBgm(ticks: number): void {
    const handle = this.currentHandle();
    if (handle === null) return;
    this.send({ op: 'volume', handle, volume: 0, ticks: 0 });
    this.send({ op: 'volume', handle, volume: 127, ticks });
    const h = this.handles.get(handle);
    if (h) h.out = false;
    this.fadeCounter = ticks;
    this.state = 'fade-in';
  }

  fadeActive(): boolean {
    return this.fadeCounter > 0;
  }

  currentBgm(): Id | null {
    return this.current;
  }

  fieldBgm(zone: Id): Id | null {
    const z = this.o.registries.zones.get(zone);
    if (!z) throw new Error(`sound: unknown zone ${zone}`);
    // decomp IsNight: TimeOfDayForHour is night or late night.
    const time = isNight(dayPeriod(this.o.hour())) ? 'night' : 'day';
    // SystemFlag_GetAltMusicForHeader: the zone's alternative while its flag is set, a mod's own first. The Cycling Road's
    // (FieldBGM_GetAltMusicForCyclingRoad) is the special BGM Route 206's own script sets on the same tiles.
    if (z.altMusic && this.o.flag(z.altMusic.flag)) return z.altMusic.music;
    return ALT_MUSIC.get(zone)?.find((alt) => this.o.flag(alt.flag))?.[time] ?? z.music[time];
  }

  /** FieldBGM_GetEffective: surfing (not in the Distortion World), a live Poké Radar chain, then the special BGM, over the zone's own. */
  effectiveBgm(zone: Id): Id | null {
    const { surfing, radar } = this.o.field();
    const surf = surfing && !this.o.registries.distortionRooms.has(zone) ? this.rideBgm('surf', zone) : null;
    return surf ?? (radar ? this.sequenceBySource(SEQ_KUSAGASA) : null) ?? this.special ?? this.fieldBgm(zone);
  }

  /** The theme of a ride: the zone's own game's (Johto's in a Platinum game), else the base's. */
  rideBgm(ride: 'surf' | 'cycle', zone: Id): Id | null {
    const { source, heartgold } = RIDES[ride];
    const own = `${nsOf(zone)}:${heartgold}` as Id;
    return this.o.registries.sequences.has(own) ? own : this.sequenceBySource(source);
  }

  setSpecialBgm(seq: Id | null): void {
    this.special = seq;
  }

  setBgmFixed(fixed: boolean): void {
    this.fixed = fixed;
  }

  setBgmPaused(player: 'field' | 'bgm', paused: boolean): void {
    const handle = player === 'field' ? 'field-bgm' : 'bgm';
    if (!paused) this.current = this.handles.get(handle)?.seq ?? null;
    const h = this.handles.get(handle);
    if (h) h.paused = paused;
    this.send({ op: 'pause', handle, paused });
    if (player === 'field') this.fieldPaused = paused;
    else this.bgmPaused = paused;
  }

  swapBgm(seq: Id): void {
    this.pauseOrStopFieldBgm();
    this.playBgm(seq);
  }

  /** Sound_Impl_PauseOrStopFieldBGM. */
  private pauseOrStopFieldBgm(): void {
    if (!this.fadeActive() && this.handles.has('field-bgm') && this.current !== engineSequence(this.o.registries, SEQ_KUSAGASA)) {
      this.stopAll();
      this.setBgmPaused('field', true);
    } else this.stopAllSequences();
  }

  /** Sound_StopAll: the BGM player, sound effects and cries (the paused field BGM stays). */
  private stopAll(): void {
    this.stopHandle('bgm');
    this.current = null;
    this.next = null;
    this.state = 'idle';
    for (const h of ['se-1', 'se-2', 'se-3', 'se-4']) this.stopHandle(h);
    this.stopCries();
  }

  /** Sound_StopWaveOutAndSequences: every handle stops, the paused field BGM too. */
  stopAllSequences(): void {
    this.handles.clear();
    this.send({ op: 'stop-all' });
    this.current = null;
    this.next = null;
    this.fieldPaused = this.bgmPaused = false;
    this.state = 'idle';
    this.reverb = 0;
  }

  /**
   * Sound_SetSceneAndPlayBGM for a scene with music of its own (Sound_Impl_PlayCutsceneBGM, Sound_Impl_PlayContestBGM):
   * everything stops, then `seq` plays alone, with Sound_ConfigureBGMChannelsAndReverb's reverb on the title and the ending.
   */
  playCutsceneBgm(seq: Id | null, reverb = 0): void {
    this.stopAllSequences();
    this.scene = 'cutscene';
    if (!seq) return;
    this.playBgm(seq);
    this.reverb = reverb;
    if (reverb) this.setOutputEffect({ kind: 'reverb', volume: reverb });
  }

  // ------------------------------------------------------------------ the field (field_bgm.c)

  /**
   * A map load's BGM (it keeps playing when unchanged): FieldBGM_PlayForMapHeader, then FieldMap_Init's effective one. A
   * warp has cleared the special BGM and ended surfing, so it is the zone's own, but the Bicycle's on the Cycling Road
   * and the ride's on CONTINUE.
   */
  playForZone(zone: Id): void {
    if (this.fixed) return;
    this.scene = 'none';
    this.playEffectiveForZone(zone);
  }

  /** FieldBGM_PlayEffectiveForMapHeader, as the field map comes back (after a battle or a screen of its own). */
  playEffectiveForZone(zone: Id): void {
    this.fieldBgmId = this.fieldBgm(zone);
    this.playFieldBgm(this.effectiveBgm(zone));
  }

  /** Sound_SetSceneAndPlayBGM(SOUND_SCENE_FIELD) → Sound_Impl_PlayFieldBGM. */
  playFieldBgm(bgm: Id | null): void {
    if (this.scene === 'field') return;
    this.scene = 'field';
    // The map's own scripts may bring back the song that has just faded out for it.
    const faded = this.fadedForMap;
    this.fadedForMap = false;
    this.fanfareDelay = 0;
    const current = this.handles.get('field-bgm')?.seq ?? null;
    // One that is fading out for another (the bike's, just before a door) starts again.
    if (!this.fieldPaused && current === bgm && current !== null && !faded && (this.next === null || this.next === bgm)) return;
    this.stopAll();
    if (current !== bgm) {
      this.setBgmPaused('field', false);
      this.stopAllSequences();
    }
    if (this.fieldPaused) {
      // Sound_Impl_ResumeAndSwitchFieldBGM: the paused field BGM resumes, fading in over 40 frames.
      this.setBgmPaused('field', false);
      this.fadeInBgm(40);
      return;
    }
    this.playBgm(bgm);
  }

  /**
   * A zone connection (FieldMap_ChangeZone): the special BGM ends (FieldMapChange_UpdateGameData: on the bike the new
   * zone's own music plays), then FieldBGM_TryFadeOut(mode 1) to the new zone's effective BGM.
   */
  zoneChanged(zone: Id): void {
    this.special = null;
    this.fadeToBgm(this.effectiveBgm(zone));
  }

  fadeToBgm(bgm: Id | null): void {
    if (this.fixed || bgm === this.current) return;
    this.fieldPaused = this.bgmPaused = false;
    // Sound_Impl_FadeToBGM.
    this.fadeOutBgm(0, 60);
    this.current = null;
    this.next = bgm;
    this.followUpWait = 0;
    this.state = this.o.field().cycling ? 'fade-out-fade-in' : 'fade-out-play';
    this.followUpFade = 30;
  }

  /** The battle scene (Sound_Impl_PlayBattleBGM): the field BGM pauses and the battle BGM plays. */
  playBattleBgm(seq: Id | null): void {
    this.scene = 'battle';
    // The Frontier Brain cut-in started the battle's music already (Sound_SetSceneAndPlayBGM in its frontier command).
    if (seq !== null && seq === this.current) return;
    this.pauseOrStopFieldBgm();
    if (seq) this.playBgm(seq);
  }

  // ------------------------------------------------------------------ sound effects and fanfares

  /** `pan`: Sound_PlayPannedEffect (-128 left to 127 right). `on`: the effect player and its pitch, as the badges chime. */
  playSe(seq: Id, pan = 0, on?: { player: number; pitch: number }): void {
    const s = this.sequence(seq);
    const player = on ? PLAYER_SE_1 + on.player : this.playerOf(seq);
    const handle = this.handleFor(player);
    this.start(handle, seq, s.frames);
    if (pan) this.send({ op: 'pan', handle, pan });
    if (!on) return;
    this.handles.get(handle)!.player = player;
    this.send({ op: 'pitch', handle, pitch: on.pitch });
  }

  stopSe(seq: Id): void {
    for (const [handle, h] of this.handles) if (h.seq === seq) this.stopHandle(handle);
  }

  sePlaying(seq: Id): boolean {
    return this.playingOn(this.playerOf(seq)) !== 0;
  }

  /** Sound_IsAnyEffectPlaying: a sequence plays on one of the sound effect players (SE_1–SE_4). */
  anySePlaying(): boolean {
    return [3, 4, 5, 6].some((p) => this.playingOn(p) !== 0);
  }

    sequencePlaying(seq: Id): boolean {
    return this.playingOn(this.playerOf(seq)) !== 0;
  }

  setPlayerVolume(seq: Id, volume: number): void {
    this.send({ op: 'initial-volume', handle: this.handleFor(this.playerOf(seq)), volume: Math.max(0, Math.min(127, volume)) });
  }

  setFieldVolume(volume: number): void {
    const player = bySource(this.o.registries.soundPlayers, PLAYER_FIELD, baseNs(this.o.registries));
    if (!player) throw new Error(`sound: no sound player ${PLAYER_FIELD} (PLAYER_FIELD)`);
    this.send({ op: 'player-volume', player: player.id, volume: Math.max(0, Math.min(127, volume)) });
  }

  playFanfare(seq: Id): void {
    const s = this.sequence(seq);
    this.fanfareDelay = FANFARE_DELAY;
    if (this.current !== null) {
      const player = this.playerOf(this.current);
      if (player === PLAYER_FIELD || player === PLAYER_BGM) this.setBgmPaused(player === PLAYER_FIELD ? 'field' : 'bgm', true);
    }
    this.start('fanfare', seq, s.frames);
  }

  waitFanfare(): boolean {
    if (this.playingOn(PLAYER_ME) !== 0) return true;
    if (this.fanfareDelay > 0) {
      this.fanfareDelay--;
      return true;
    }
    this.stopHandle('fanfare');
    if (this.current !== null) {
      const player = this.playerOf(this.current);
      if (player === PLAYER_FIELD || player === PLAYER_BGM) this.setBgmPaused(player === PLAYER_FIELD ? 'field' : 'bgm', false);
    }
    return false;
  }

  // ------------------------------------------------------------------ cries

  setDualCry(enabled: boolean): void {
    this.stopCries();
    this.dualCry = enabled;
    this.nextCry = 0;
  }

  /** `beside`: a cry that plays goes on beside this one (two at most: a third takes the second's place). */
  playCry(species: Id, form = 0, mod: CryMod = 'normal', pan = 0, volume = 127, beside = false): void {
    const cry = this.o.registries.cries.get(species);
    if (!cry) {
      this.o.log.stub('audio:cry-missing', `${species} has no cry record`);
      return;
    }
    const variant = cry.forms?.[String(form)] ?? cry;
    const m = CRY_MODS[mod];
    if (!this.dualCry && !beside) this.stopCries();
    const primary = (this.dualCry ? this.nextCry++ % 2 : beside && this.handles.has('cry')) ? 'cry-2' : 'cry';
    const scale = (pitch: number) => Math.ceil(variant.frames * Math.pow(2, -pitch / 768));
    // Both handles count as the cry player (Sound_IsPokemonCryPlaying counts PLAYER_PV).
    const reversed = m.reversed && Math.round(WAVE_OUT_RATE * m.reversed);
    this.start(primary, cry.sequence, scale(m.pitch), variant.bank, reversed);
    this.handles.get(primary)!.player = PLAYER_PV;
    const handles = [primary];
    if (m.echo !== undefined) {
      this.start('echo', cry.sequence, scale(m.echo), variant.bank, reversed);
      this.handles.get('echo')!.player = PLAYER_PV;
      handles.push('echo');
    }
    for (const handle of handles) {
      const pitch = handle === primary ? m.pitch : m.echo!;
      this.handles.get(handle)!.pitch = pitch;
      if (pitch) this.send({ op: 'pitch', handle, pitch });
      if (pan && mod !== 'pokedex-chorus') this.send({ op: 'pan', handle, pan });
    }
    if (mod === 'pokedex-chorus') {
      this.send({ op: 'initial-volume', handle: primary, volume: 127 });
      this.send({ op: 'pan', handle: 'echo', pan });
      this.send({ op: 'volume', handle: 'echo', volume, ticks: 0 });
    } else {
      this.send({ op: 'initial-volume', handle: primary, volume });
      if (m.echo !== undefined) this.send({ op: 'initial-volume', handle: 'echo', volume: Math.max(1, volume - 30) });
    }
    this.cryDuration = m.duration ?? null;
    this.cryReversed = reversed !== undefined;
  }

  cryPlaying(): boolean {
    return this.playingOn(PLAYER_PV) !== 0;
  }

  /** The game ticks the cry handle has played, or null when no cry plays on it (the Pokédex cry page's waveform). */
  cryTicks(): number | null {
    return this.handles.get('cry')?.played ?? null;
  }

  bendCry(bend: { pitch: number; pan: number; echo: number }): void {
    for (const [handle, detune] of [['cry', 0], ['echo', CRY_MODS['pokedex-chorus'].echo!]] as const) {
      const h = this.handles.get(handle);
      if (!h) continue;
      const pitch = bend.pitch + detune;
      // The rest of it takes as much longer as it plays slower.
      h.left = Math.ceil(h.left! * Math.pow(2, (h.pitch - pitch) / 768));
      h.pitch = pitch;
      this.send({ op: 'pitch', handle, pitch });
      this.send(handle === 'cry' ? { op: 'pan', handle, pan: bend.pan } : { op: 'volume', handle, volume: bend.echo, ticks: 0 });
    }
  }

  setOutputEffect(effect: OutputEffect | null): void {
    this.send({ op: 'effect', effect });
  }

  /** Sound_StopPokemonCries. */
  stopCries(): void {
    this.stopHandle('cry');
    this.stopHandle('cry-2');
    this.stopHandle('echo');
  }
}
