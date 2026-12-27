/** The browser's audio output against a page with no, a failing or a slow synth: who waits for what, and what the player is told. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetSource, AudioCommand, Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

vi.mock('@opensinnoh/audio/worklet?worker&url', () => ({ default: 'worklet.js' }));
import { openAudio, type AudioEvents } from './audio.ts';

const id = (s: string) => s as Id;
const map = (ids: string[], record: (n: string) => object) => new Map(ids.map((n) => [n, { id: n, ...record(n) }]));
const registries = {
  sequences: map(['song', 'click', 'other'], (n) => ({ player: 'player', bank: `${n}-bank`, data: `${n}-data` })),
  soundPlayers: map(['player'], () => ({})),
  soundBanks: map(['song-bank', 'click-bank', 'other-bank'], () => ({ waveArchives: ['waves', null] })),
  waveArchives: map(['waves'], () => ({ data: 'waves-data' })),
} as unknown as Registries;

/** Assets that arrive when the test says so (or not at all). */
class SlowAssets {
  readonly asked: string[] = [];
  private readonly waiting = new Map<string, { give: () => void; fail: () => void }>();
  constructor(private readonly slow: readonly string[] = []) {}
  get = (ref: Id) =>
    new Promise<{ arrayBuffer: () => Promise<ArrayBuffer> }>((resolve, reject) => {
      this.asked.push(ref);
      const give = () => resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) });
      if (this.slow.includes(ref)) this.waiting.set(ref, { give, fail: () => reject(new Error(`${ref}: gone`)) });
      else give();
    });
  arrive = (ref: string) => this.waiting.get(ref)!.give();
  fail = (ref: string) => this.waiting.get(ref)!.fail();
}

let page: EventTarget;
/** What reached the worklet. */
let posted: { type: string; id?: string; command?: AudioCommand; record?: { id: string } }[];
/** The next answers of `addModule`; true once it runs out. */
let modules: boolean[];
let context: { state: string };

const commands = () => posted.flatMap((m) => (m.type === 'command' && m.command!.op !== 'stop-all' ? [`${m.command!.op} ${'handle' in m.command! ? m.command!.handle : ''}`] : []));
const settled = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

beforeEach(() => {
  page = new EventTarget();
  posted = [];
  modules = [];
  const node = { connect: () => node };
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  vi.stubGlobal(
    'AudioContext',
    class extends EventTarget {
      state = 'running';
      audioWorklet = { addModule: () => ((modules.shift() ?? true) ? Promise.resolve() : Promise.reject(new Error('offline'))) };
      destination = {};
      constructor() {
        super();
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the test's hand on the page's one context
        context = this;
      }
      createGain = () => ({ ...node, gain: { value: 1 } });
      createAnalyser = () => ({ ...node, fftSize: 0 });
    },
  );
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = { postMessage: (m: (typeof posted)[number]) => void posted.push(m), onmessage: null };
      connect = () => {};
    },
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(assets = new SlowAssets(), events: Partial<AudioEvents> = {}) {
  const told: string[] = [];
  const audio = openAudio(assets as unknown as AssetSource, { silent: (why) => void told.push(why), back: () => void told.push('back'), ...events });
  audio.bind(registries, { stub: () => {} } as never);
  return { audio, told };
}
const start = (handle: string, seq: string): AudioCommand => ({ op: 'start', handle, seq: id(seq) });

describe('a browser without sound', () => {
  it.each([
    ['no AudioContext', () => vi.stubGlobal('AudioContext', undefined)],
    ['no AudioWorklet', () => vi.stubGlobal('AudioContext', class {})],
  ])('%s: the game has a silent output and the player is told once', (_what, take) => {
    take();
    const { audio, told } = open();
    audio.send(start('bgm', 'song'));
    audio.setSpeed(4);
    audio.setMono(true);
    audio.suspend();
    audio.resume();
    audio.unlock();
    audio.setSettings({ volume: 30, muted: true });
    expect(audio.settings()).toEqual({ volume: 30, muted: true });
    expect(told).toEqual(['unsupported']);
  });
});

describe('a synth that did not load', () => {
  it('is tried again at each gesture until it loads, then has the music sent anew; no sound from the silence is kept', async () => {
    modules = [false, false, false, false];
    const { audio, told } = open(new SlowAssets(), { back: () => audio.send(start('bgm', 'song')) });
    await settled();
    expect(told).toEqual(['failed']);
    audio.send(start('se', 'click'));
    page.dispatchEvent(new Event('keydown'));
    await settled();
    // Told once, however often it fails.
    expect(told).toEqual(['failed']);
    expect(posted).toEqual([]);
    page.dispatchEvent(new Event('pointerdown'));
    await settled();
    expect(commands()).toEqual(['start bgm']);
    audio.send(start('se', 'click'));
    await settled();
    expect(commands()).toEqual(['start bgm', 'start se']);
  });

  it("a pad's press tries it too", async () => {
    modules = [false, false];
    const { audio, told } = open();
    await settled();
    audio.unlock();
    await settled();
    expect(told).toEqual(['failed', 'back']);
    expect(context.state).toBe('running');
  });
});

describe('the order of commands', () => {
  it('a sound effect does not wait for a song that still loads, and each handle keeps its order', async () => {
    const assets = new SlowAssets(['song-data']);
    const { audio } = open(assets);
    audio.send(start('bgm', 'song'));
    audio.send({ op: 'volume', handle: 'bgm', volume: 0, ticks: 0 });
    audio.send(start('se', 'click'));
    audio.send({ op: 'pan', handle: 'se', pan: 20 });
    await settled();
    expect(commands()).toEqual(['start se', 'pan se']);
    assets.arrive('song-data');
    await settled();
    expect(commands()).toEqual(['start se', 'pan se', 'start bgm', 'volume bgm']);
  });

  it('a command for the whole output comes after all before it and before all after it', async () => {
    const assets = new SlowAssets(['song-data']);
    const { audio } = open(assets);
    audio.send(start('bgm', 'song'));
    audio.send({ op: 'effect', effect: { kind: 'reverb', volume: 3 } });
    audio.send(start('se', 'click'));
    await settled();
    expect(commands()).toEqual([]);
    assets.arrive('song-data');
    await settled();
    expect(commands()).toEqual(['start bgm', 'effect ', 'start se']);
  });

  it('two songs at once ask for the waves they share once, and both come after them', async () => {
    const assets = new SlowAssets(['waves-data']);
    const { audio } = open(assets);
    audio.send(start('a', 'song'));
    audio.send(start('b', 'other'));
    await settled();
    expect(commands()).toEqual([]);
    assets.arrive('waves-data');
    await settled();
    expect(commands().sort()).toEqual(['start a', 'start b']);
    expect(assets.asked.filter((a) => a === 'waves-data')).toHaveLength(1);
    expect(posted.findIndex((m) => m.type === 'waves')).toBeLessThan(posted.findIndex((m) => m.type === 'bank'));
  });

  it('what could not be read is asked for again by the next start', async () => {
    const assets = new SlowAssets(['song-data']);
    const { audio } = open(assets);
    audio.send(start('bgm', 'song'));
    await settled();
    assets.fail('song-data');
    await settled();
    expect(audio.errors).toEqual(['song-data: gone']);
    audio.send(start('bgm', 'song'));
    await settled();
    assets.arrive('song-data');
    await settled();
    expect(commands()).toEqual(['start bgm']);
  });
});
