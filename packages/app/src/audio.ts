/**
 * The browser's audio output (contracts `AudioOutput`): an AudioContext with the DS synth in an
 * AudioWorklet (packages/audio worklet.ts). Commands go through a queue per handle: before a `start`, the
 * sequence bytecode, its bank, the bank's wave archives and its player are sent to the worklet (once).
 * iOS and the autoplay policies keep the context suspended until a user gesture: the first pointer, key
 * or touch resumes it. The volume and mute settings are the app's own (this device, localStorage); the
 * DS STEREO/MONO option mixes to mono. Output only: nothing here feeds back into the game.
 */
import workletUrl from '@opensinnoh/audio/worklet?worker&url';
import type { WorkletMessage, WorkletReply } from '@opensinnoh/audio/worklet';
import { readStored, store } from './device-store.ts';
import { unlessLeaving } from './leaving.ts';
import { captureError } from './telemetry/index.ts';
import type { AssetSource, AudioCommand, AudioOutput, Registries, StubLog } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

export const AUDIO_SETTINGS_KEY = 'lantern-nds:audio'; // pre-rename name, kept: players' stored data uses it

export interface AudioSettings {
  /** 0–100. */
  volume: number;
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = { volume: 80, muted: false };

/** Stored settings, validated (device data): anything unreadable gives the defaults. */
export function readAudioSettings(): AudioSettings {
  try {
    const v = JSON.parse(readStored(AUDIO_SETTINGS_KEY) ?? 'null') as Partial<AudioSettings> | null;
    if (v && Number.isInteger(v.volume) && v.volume! >= 0 && v.volume! <= 100 && typeof v.muted === 'boolean') return { volume: v.volume!, muted: v.muted };
  } catch {
    // Not JSON: the defaults.
  }
  return { ...DEFAULT_AUDIO_SETTINGS };
}

export type SynthStatus = Omit<Extract<WorkletReply, { type: 'status' }>, 'type'>;

export interface WebAudio extends GameAudio {
  readonly context: AudioContext;
  /** After the synth's output gain: tests measure the RMS here. */
  readonly analyser: AnalyserNode;
}

export interface GameAudio extends AudioOutput {
  settings(): AudioSettings;
  setSettings(s: AudioSettings): void;
  /** The DS STEREO (0) / MONO (1) option. */
  setMono(mono: boolean): void;
  /** A gesture the page's events do not show (a gamepad press): starts the context if it waits for one. */
  unlock(): void;
  /** Rebinds to a new game's registries (mods change the records): stops everything and forgets loads. */
  bind(registries: Registries, log: StubLog): void;
  /** The page is hidden: stops the audio clock (the music holds its place). */
  suspend(): void;
  /** The page is shown again: starts the audio clock, or waits for the next gesture where the browser demands one. */
  resume(): void;
  /** The game's speed (fast-forward): the synth's sequencer follows it, at the same pitch. */
  setSpeed(speed: number): void;
  /** The worklet's sounding channels and handles, its speed and render timing (tests). */
  status(): Promise<SynthStatus>;
  /** Errors reported by the worklet so far. */
  readonly errors: string[];
}

export interface AudioEvents {
  /** There is no sound: this browser has none (`unsupported`), or the synth did not load (`failed`, the next gesture tries again). Told once. */
  silent(why: 'unsupported' | 'failed'): void;
  /** The synth loaded after it had failed: the music that should sound is wanted again. */
  back(): void;
}

/** The game's sound, or its silence where the browser has none: the game plays on either way. */
export function openAudio(assets: AssetSource, events: AudioEvents): GameAudio {
  let context: AudioContext;
  try {
    context = new AudioContext({ latencyHint: 'interactive' });
    if (!(context.audioWorklet as AudioWorklet | undefined)) throw new Error('no AudioWorklet');
  } catch (e) {
    console.warn(`audio: this browser plays no sound here (${(e as Error).message})`);
    events.silent('unsupported');
    return silentAudio();
  }
  return createWebAudio(context, assets, events);
}

function silentAudio(): GameAudio {
  let settings = readAudioSettings();
  const nothing = () => {};
  return {
    errors: [],
    send: nothing,
    unlock: nothing,
    suspend: nothing,
    resume: nothing,
    setSpeed: nothing,
    setMono: nothing,
    bind: nothing,
    settings: () => ({ ...settings }),
    setSettings(s) {
      settings = { ...s };
      store(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
    },
    status: () => Promise.reject(new Error('audio: this browser plays no sound')),
  };
}

function createWebAudio(context: AudioContext, assets: AssetSource, events: AudioEvents): WebAudio {
  const gain = context.createGain();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  gain.connect(analyser).connect(context.destination);
  let settings = readAudioSettings();
  let mono = false;
  let speed = 1;
  let registries: Registries | null = null;
  let log: StubLog | null = null;
  const errors: string[] = [];
  /** What the synth has or is being sent, by id. */
  const loads = new Map<string, Promise<void>>();
  let statusWaiter: ((s: SynthStatus) => void) | null = null;

  // Asked for once more when the connection dropped: without it the whole session is silent.
  const addWorklet = () => context.audioWorklet.addModule(workletUrl).catch(() => context.audioWorklet.addModule(workletUrl));
  const connect = (): Promise<AudioWorkletNode> => addWorklet().then(() => {
    const node = new AudioWorkletNode(context, 'opensinnoh-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    node.connect(gain);
    // The processor threw out of process(): it is silent from now on.
    node.onprocessorerror = () => captureError(new Error('audio: the synth processor stopped'), 'audio.worklet');
    node.port.onmessage = (e: MessageEvent<WorkletReply>) => {
      const m = e.data;
      if (m.type === 'error') {
        errors.push(m.message);
        console.error(`audio: ${m.message}`);
        captureError(new Error(`audio: ${m.message}`), 'audio.worklet');
        log?.stub('audio:synth-error', m.message);
      } else if (m.type === 'status') statusWaiter?.(m);
    };
    return node;
  });
  const gestures = ['pointerdown', 'keydown', 'touchend'] as const;
  /** The synth did not load: nothing is sent, until a gesture has it load after all. */
  let failed = false;
  let trying = false;
  const lost = (e: Error): null => {
    if (!failed) {
      failed = true;
      console.error(`audio: the synth did not load: ${e.message}`);
      unlessLeaving(() => captureError(e, 'audio.worklet'));
      events.silent('failed');
    }
    trying = false;
    for (const type of gestures) addEventListener(type, again, { capture: true, passive: true });
    return null;
  };
  const again = () => {
    if (trying) return;
    trying = true;
    for (const type of gestures) removeEventListener(type, again, { capture: true });
    ready = connect().catch(lost);
    void ready.then((node) => {
      if (!node) return;
      failed = trying = false;
      apply();
      post(node, { type: 'speed', speed });
      events.back();
    });
  };
  let ready: Promise<AudioWorkletNode | null> = connect().catch(lost);
  /**
   * The commands of one handle keep their order, and wait for no other handle's: a sound effect does not wait for a song
   * that still loads. One for the whole output (`stop-all`, an effect, a player's volume) waits for all before it, and all after for it.
   */
  const queues = new Map<string, Promise<void>>();
  let all: Promise<void> = Promise.resolve();
  const enqueue = (handle: string | null, run: (node: AudioWorkletNode) => void | Promise<void>) => {
    const before = handle === null ? Promise.all([all, ...queues.values()]) : queues.get(handle) ?? all;
    const done = before
      .then(async () => {
        const node = await ready;
        if (node) await run(node);
      })
      .catch((e: Error) => {
        errors.push(e.message);
        console.error(`audio: ${e.message}`);
        unlessLeaving(() => captureError(e, 'audio.output'));
        log?.stub('audio:output-error', e.message);
      });
    if (handle !== null) queues.set(handle, done);
    else {
      all = done;
      queues.clear();
    }
  };
  const post = (node: AudioWorkletNode, m: WorkletMessage, transfer: Transferable[] = []) => node.port.postMessage(m, transfer);
  const apply = () => {
    const volume = settings.muted ? 0 : (settings.volume / 100) ** 2;
    gain.gain.value = volume;
    // Nothing to hear: the synth keeps its place without mixing.
    void ready.then((node) => node && post(node, { type: 'output', silent: volume === 0, mono }));
  };
  apply();

  /** Sends something once; what could not be read is asked for again by the next command that needs it. */
  const once = (id: string, sendIt: () => Promise<void>): Promise<void> => {
    let load = loads.get(id);
    if (!load) {
      loads.set(id, (load = sendIt()));
      load.catch(() => loads.delete(id));
    }
    return load;
  };
  const bytes = async (ref: Id) => (await assets.get(ref)).arrayBuffer();
  /** Sends a sequence and everything it plays with (bank override for cries) to the worklet. */
  const load = async (node: AudioWorkletNode, seqId: Id, bankOverride?: Id) => {
    const r = registries;
    if (!r) throw new Error('audio: no registries bound');
    const seq = r.sequences.get(seqId);
    if (!seq) throw new Error(`audio: unknown sequence ${seqId}`);
    const player = r.soundPlayers.get(seq.player);
    if (!player) throw new Error(`audio: ${seqId} has no player ${seq.player}`);
    await once(player.id, async () => post(node, { type: 'player', record: player }));
    for (const bankId of [seq.bank, ...(bankOverride ? [bankOverride] : [])])
      await once(bankId, async () => {
        const bank = r.soundBanks.get(bankId);
        if (!bank) throw new Error(`audio: unknown bank ${bankId}`);
        for (const w of bank.waveArchives) {
          if (w === null) continue;
          await once(w, async () => {
            const archive = r.waveArchives.get(w);
            if (!archive) throw new Error(`audio: unknown wave archive ${w}`);
            const data = await bytes(archive.data);
            post(node, { type: 'waves', id: w, data }, [data]);
          });
        }
        post(node, { type: 'bank', record: bank });
      });
    await once(seqId, async () => {
      const data = await bytes(seq.data);
      post(node, { type: 'sequence', record: seq, data }, [data]);
    });
  };

  // iOS Safari and autoplay policies: resume on the first gesture (and keep trying until it runs).
  const unlock = () => {
    // A pad's press is a gesture the listeners do not see.
    if (failed) again();
    if (context.state === 'running') return;
    void context.resume().catch(() => {});
    // iOS needs a sound started inside the gesture.
    const silent = context.createBufferSource();
    silent.buffer = context.createBuffer(1, 1, context.sampleRate);
    silent.connect(context.destination);
    silent.start();
  };
  const listen = () => {
    for (const type of gestures) addEventListener(type, unlock, { capture: true, passive: true });
  };
  listen();
  // Whenever the context is not running (autoplay, an iOS interruption, a suspend the browser did) the next gesture resumes it.
  context.addEventListener('statechange', () => {
    if (context.state === 'running') for (const type of gestures) removeEventListener(type, unlock, { capture: true });
    else if (!hiddenSuspend) listen();
  });
  let hiddenSuspend = false;

  return {
    context,
    analyser,
    errors,
    send(command: AudioCommand) {
      // Nothing is kept for later: `events.back` has the music sent again, and old sounds stay unheard.
      if (failed) return;
      enqueue('handle' in command ? command.handle : null, async (node) => {
        if (command.op === 'start') await load(node, command.seq, command.bank);
        post(node, { type: 'command', command });
      });
    },
    unlock,
    settings: () => ({ ...settings }),
    setSettings(s) {
      settings = { ...s };
      const err = store(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
      if (err) log?.stub('ui:audio-settings-storage', `audio settings are kept for this visit only: ${err}`);
      apply();
    },
    suspend() {
      hiddenSuspend = true;
      void context.suspend();
    },
    resume() {
      hiddenSuspend = false;
      // A browser that wants a gesture first (iOS) leaves it suspended: the next touch resumes it.
      void context.resume().catch(() => {});
      if (context.state !== 'running') listen();
    },
    setSpeed(next) {
      if (next === speed) return;
      speed = next;
      void ready.then((node) => node && post(node, { type: 'speed', speed }));
    },
    setMono(m) {
      if (m === mono) return;
      mono = m;
      apply();
    },
    bind(next, nextLog) {
      registries = next;
      log = nextLog;
      enqueue(null, (node) => {
        loads.clear();
        post(node, { type: 'command', command: { op: 'stop-all' } });
      });
    },
    async status() {
      const node = await ready;
      if (!node) throw new Error('audio: the synth did not load');
      await Promise.all([all, ...queues.values()]);
      return new Promise((resolve) => {
        statusWaiter = resolve;
        post(node, { type: 'status' });
      });
    },
  };
}
