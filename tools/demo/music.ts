/**
 * The demo pack's music and sounds, composed here (original): SSEQ bytecode from our own writer (`Seq`), one bank
 * of our own instruments (three soft PCM waves synthesized below, PSG squares and noise), and the players. Field
 * themes loop; fanfares, cries and sound effects end. Sequence numbers (`sourceIndex`) are the decomp's where the
 * engine plays a sequence by number (the title 1173, wild and trainer battles 1116/1119, their victories
 * 1127/1128, the talk blip 1500) and names where it plays one by name (`SEQ_ASA`, the healing jingle).
 */
import type { Cry, InstrumentRegion, Sequence, SoundBank, SoundPlayer, WaveArchive } from '../../packages/contracts/src/index.ts';
import { measureSequence } from '../../packages/audio/src/engine.ts';
import { recordsSource } from '../../packages/audio/src/records-source.ts';
import { readWaveArchive } from '../../packages/audio/src/wave.ts';
import { Seq, swarFile } from '../../packages/audio/src/writer.ts';

type Id = `${string}:${string}`;
const id = (s: string) => `demo:${s}` as Id;

// ---------- instruments ----------

/** One cycle of a wave from harmonic amplitudes, 32 signed 8-bit samples (played at C4 with rate 8372 Hz). */
function cycle(harmonics: number[]): number[] {
  const n = 32;
  const raw = Array.from({ length: n }, (_, i) => harmonics.reduce((s, a, h) => s + a * Math.sin((2 * Math.PI * (h + 1) * i) / n), 0));
  const peak = Math.max(...raw.map(Math.abs));
  return raw.map((v) => Math.round((v / peak) * 100) & 0xff);
}
const WAVES = [
  cycle([1, 0.28, 0.1, 0.04]), // a flute-like tone
  cycle([1, 0, 0.11, 0, 0.04, 0, 0.02]), // a soft, round bass (near a triangle)
  cycle([1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.12]), // a mellow saw for pads and plucks
];
const pcm = (wave: number, attack: number, decay: number, sustain: number, release: number): InstrumentRegion => ({ low: 0, high: 127, type: 'pcm', archive: 0, wave, baseKey: 60, attack, decay, sustain, release, pan: 64 });
const psg = (duty: number, decay: number, sustain: number, release = 112): InstrumentRegion => ({ low: 0, high: 127, type: 'psg', duty, baseKey: 60, attack: 127, decay, sustain, release, pan: 64 });
const noise = (decay: number): InstrumentRegion => ({ low: 0, high: 127, type: 'noise', baseKey: 60, attack: 127, decay, sustain: 0, release: 120, pan: 64 });

/** Programs: 0 flute, 1 bass, 2 pluck, 3 pad, 4 hat, 5 snare, 6 square lead, 7 square back, 8 kick. */
const INSTRUMENTS: InstrumentRegion[][] = [
  [pcm(0, 118, 80, 110, 108)],
  [pcm(1, 127, 90, 100, 115)],
  [pcm(2, 127, 112, 0, 110)],
  [pcm(2, 106, 60, 112, 100)],
  [noise(123)],
  [noise(116)],
  [psg(2, 100, 96)],
  [psg(1, 106, 80)],
  [pcm(1, 127, 117, 0, 120)],
];
const [FLUTE, BASS, PLUCK, PAD, HAT, SNARE, LEAD, BACK, KICK] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

// ---------- notation ----------

const Q = 48;
const S = Q / 4;
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** `C#5` → MIDI key; `r` → 0 (a rest). */
function key(n: string): number {
  if (n === 'r') return 0;
  const m = /^([A-G])(#|b)?(\d)$/.exec(n);
  if (!m) throw new Error(`music: bad note ${n}`);
  return 12 * (Number(m[3]) + 1) + PITCH[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
/** "E5:4 G5:2 r:2" → [key, ticks] (lengths in sixteenths). */
function line(s: string): [number, number][] {
  return s.trim().split(/\s+/).map((tok) => {
    const [n, l] = tok.split(':');
    return [key(n!), Number(l) * S];
  });
}
const bars = (notes: [number, number][]) => notes.reduce((t, [, l]) => t + l, 0) / (16 * S);

/** Chord symbols → [root, third, fifth] in octave 4, plus a seventh for `7`. */
function chord(sym: string): number[] {
  const m = /^([A-G][#b]?)(m?)(7?)$/.exec(sym);
  if (!m) throw new Error(`music: bad chord ${sym}`);
  const root = key(`${m[1]}4`);
  const notes = [root, root + (m[2] ? 3 : 4), root + 7];
  if (m[3]) notes.push(root + (m[2] ? 10 : 10));
  return notes;
}

interface Voice {
  program: number;
  volume: number;
  pan?: number;
  /** Vibrato depth (0 none). */
  vibrato?: number;
  notes: [number, number][];
  /** Note length as a share of its slot. */
  gate?: number;
  velocity?: number;
  /** Semitones added to every note. */
  shift?: number;
}

/** Arpeggios over chords, one chord a bar: `pattern` indexes the chord tones (+3 an octave up), every `step` sixteenths. */
function arp(chords: string[], pattern: number[], step: number, octave = 0): [number, number][] {
  const out: [number, number][] = [];
  for (const c of chords) {
    const tones = chord(c);
    for (let i = 0; i < 16 / step; i++) {
      const k = pattern[i % pattern.length]!;
      out.push([tones[k % tones.length]! + 12 * (Math.floor(k / tones.length) + octave), step * S]);
    }
  }
  return out;
}
/** Bass: the chord's root, `rhythm` lengths in sixteenths per bar, alternating octaves when `bounce`. */
function bass(chords: string[], rhythm: number[], bounce = false): [number, number][] {
  return chords.flatMap((c) => rhythm.map((l, i) => [chord(c)[0]! - 24 + (bounce && i % 2 ? 12 : 0), l * S] as [number, number]));
}
/** Sustained chords, one a bar, each tone its own voice: returns the tones as separate lines. */
function pads(chords: string[], octave = 0): [number, number][][] {
  return [0, 1, 2].map((t) => chords.map((c) => [chord(c)[t]! + 12 * octave, 16 * S] as [number, number]));
}
/** A drum bar from a pattern string over sixteenths: k kick, s snare, h hat, x kick+hat, - rest. */
function drums(pattern: string, count: number): { kick: [number, number][]; snare: [number, number][]; hat: [number, number][] } {
  const lane = (chars: string): [number, number][] => {
    const out: [number, number][] = [];
    for (let b = 0; b < count; b++) for (const ch of pattern) out.push([chars.includes(ch) ? 1 : 0, S]);
    return out;
  };
  return { kick: lane('kx'), snare: lane('s'), hat: lane('hx') };
}

/** A song: every voice loops (or ends, for a fanfare) on its own track. */
function song(tempo: number, voices: Voice[], loop: boolean): Uint8Array {
  const s = new Seq();
  const mask = (1 << voices.length) - 1;
  s.allocateTracks(mask);
  voices.forEach((_, i) => i > 0 && s.openTrack(i, `t${i}`));
  s.tempo(tempo);
  voices.forEach((v, i) => {
    if (i > 0) s.label(`t${i}`);
    s.noteWait(false).program(v.program).volume(v.volume).pan(v.pan ?? 64);
    if (v.vibrato) s.bytes(0xca, v.vibrato, 0xcb, 20);
    s.label(`l${i}`);
    for (const [k, len] of v.notes) {
      if (k) {
        const note = v.program === HAT || v.program === SNARE ? (v.program === HAT ? 84 : 64) : v.program === KICK ? 36 : k + (v.shift ?? 0);
        s.note(note, v.velocity ?? 100, Math.max(1, Math.round(len * (v.gate ?? 0.9))));
      }
      s.wait(len);
    }
    if (loop) s.jump(`l${i}`);
    else s.end();
  });
  return s.build();
}

const drumVoices = (d: ReturnType<typeof drums>, volume = 70): Voice[] => [
  { program: KICK, volume: volume + 20, notes: d.kick, gate: 0.5 },
  { program: SNARE, volume, notes: d.snare, gate: 0.5, velocity: 90 },
  { program: HAT, volume: volume - 15, notes: d.hat, gate: 0.3, velocity: 70 },
];

// ---------- the themes ----------

const VILLAGE_CHORDS = ['G', 'Em', 'C', 'D', 'G', 'Em', 'Am7', 'D', 'C', 'D', 'Bm', 'Em', 'C', 'D', 'G', 'G'];
const VILLAGE_TUNE = line(`
  B4:4 D5:4 G5:6 F#5:2  E5:4 G5:4 B4:8  C5:4 E5:4 G5:4 E5:4  F#5:8 D5:4 r:4
  B4:4 D5:4 G5:6 A5:2   B5:4 A5:4 G5:8  E5:4 G5:4 F#5:4 E5:4  D5:12 r:4
  E5:6 F#5:2 G5:8  A5:6 G5:2 F#5:8  F#5:4 D5:4 B4:8  G5:4 F#5:4 E5:8
  E5:4 G5:4 C6:6 B5:2  A5:4 F#5:4 D5:8  G5:4 D5:4 B4:4 D5:4  G5:12 r:4`);

const village = song(104, [
  { program: FLUTE, volume: 100, vibrato: 12, notes: VILLAGE_TUNE },
  { program: PLUCK, volume: 70, pan: 44, notes: arp(VILLAGE_CHORDS, [0, 1, 2, 1], 2) },
  { program: BASS, volume: 96, notes: bass(VILLAGE_CHORDS, [6, 2, 8]) },
  { program: HAT, volume: 40, notes: drums('h-h-h-h-h-h-h-h-', 16).hat, gate: 0.3, velocity: 60 },
], true);

const villageNight = song(80, [
  { program: FLUTE, volume: 84, vibrato: 18, notes: VILLAGE_TUNE, shift: -12 },
  ...pads(VILLAGE_CHORDS).map((n, i) => ({ program: PAD, volume: 52, pan: 40 + i * 24, notes: n, gate: 0.98 })),
  { program: BASS, volume: 80, notes: bass(VILLAGE_CHORDS, [16]) },
], true);

const festival = song(128, [
  { program: LEAD, volume: 86, notes: VILLAGE_TUNE },
  { program: PLUCK, volume: 70, pan: 40, notes: arp(VILLAGE_CHORDS, [0, 1, 2, 3, 2, 1], 1, 1) },
  { program: BASS, volume: 96, notes: bass(VILLAGE_CHORDS, [2, 2, 2, 2, 2, 2, 2, 2], true) },
  ...drumVoices(drums('k-h-s-h-k-k-s-hh', 16), 64),
], true);

const ROUTE_CHORDS = ['D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A', 'G', 'A', 'F#m', 'Bm', 'G', 'A', 'D', 'D'];
const routeTune = line(`
  A4:2 D5:2 F#5:4 A5:4 F#5:4  E5:4 C#5:4 A4:8  B4:2 D5:2 F#5:4 B5:4 A5:4  G5:6 F#5:2 E5:8
  A4:2 D5:2 F#5:4 A5:4 D6:4  C#6:4 B5:4 A5:8  B5:4 G5:4 E5:4 G5:4  A5:12 r:4
  B5:4 A5:4 G5:4 D5:4  C#6:4 B5:4 A5:4 E5:4  F#5:4 A5:4 C#6:6 B5:2  B5:8 F#5:8
  G5:4 B5:4 D6:4 B5:4  A5:4 C#6:4 E6:4 C#6:4  D6:6 C#6:2 A5:8  D6:12 r:4`);
const route = song(132, [
  { program: LEAD, volume: 80, notes: routeTune },
  { program: BACK, volume: 52, pan: 40, notes: arp(ROUTE_CHORDS, [0, 2, 1, 2], 2), gate: 0.5 },
  { program: BASS, volume: 100, notes: bass(ROUTE_CHORDS, [2, 2, 2, 2, 2, 2, 2, 2], true), gate: 0.7 },
  ...drumVoices(drums('k-h-s-h-k-h-s-hh', 16)),
], true);

const GROVE_CHORDS = ['Am', 'G', 'F', 'Em', 'Am', 'G', 'Dm', 'E'];
const grove = song(76, [
  { program: FLUTE, volume: 88, vibrato: 22, notes: line(`E5:8 A5:4 B5:4  C6:6 B5:2 G5:8  A5:8 F5:4 E5:4  E5:16  A4:4 C5:4 E5:8  D5:4 E5:4 G5:8  F5:6 E5:2 D5:8  E5:12 r:4`) },
  { program: PLUCK, volume: 66, pan: 88, notes: arp(GROVE_CHORDS, [0, 1, 2, 3, 4, 3, 2, 1], 2, -1) },
  ...pads(GROVE_CHORDS).map((n, i) => ({ program: PAD, volume: 44, pan: 30 + i * 30, notes: n, gate: 0.98 })),
  { program: BASS, volume: 76, notes: bass(GROVE_CHORDS, [16]) },
], true);

const TITLE_CHORDS = ['F', 'Dm', 'Bb', 'C', 'F', 'Dm', 'Gm', 'C'];
const title = song(92, [
  { program: FLUTE, volume: 96, vibrato: 14, notes: line(`C5:4 F5:4 A5:6 G5:2  F5:4 D5:4 A4:8  Bb4:4 D5:4 F5:4 Bb5:4  A5:6 G5:2 E5:8  C5:4 F5:4 A5:4 C6:4  D6:6 C6:2 A5:8  Bb5:4 A5:4 G5:4 D5:4  E5:4 G5:4 C6:8`) },
  { program: PLUCK, volume: 66, pan: 40, notes: arp(TITLE_CHORDS, [0, 1, 2, 3, 2, 1], 2) },
  ...pads(TITLE_CHORDS, -1).map((n, i) => ({ program: PAD, volume: 40, pan: 40 + i * 24, notes: n, gate: 0.98 })),
  { program: BASS, volume: 86, notes: bass(TITLE_CHORDS, [8, 8]) },
], true);

const WILD_CHORDS = ['Em', 'C', 'D', 'B', 'Em', 'C', 'Am', 'B'];
const wild = song(152, [
  { program: LEAD, volume: 84, notes: line(`E5:2 r:2 E5:2 G5:2 B5:4 A5:2 G5:2  E5:2 r:2 E5:2 G5:2 C6:4 B5:2 G5:2  F#5:4 A5:4 D6:4 C6:2 A5:2  B5:8 D#5:4 F#5:4
    G5:2 r:2 G5:2 B5:2 E6:4 D6:2 B5:2  C6:4 G5:4 E5:4 G5:4  A5:4 C6:4 E6:4 D6:2 C6:2  B5:12 D#6:4`) },
  { program: BACK, volume: 50, pan: 44, notes: arp(WILD_CHORDS, [0, 1, 2, 1], 1), gate: 0.6 },
  { program: BASS, volume: 100, notes: bass(WILD_CHORDS, [2, 2, 2, 2, 2, 2, 2, 2], true), gate: 0.6 },
  ...drumVoices(drums('k-hsk-h-k-hsk-hs', 8)),
], true);

const TRAINER_CHORDS = ['Am', 'F', 'G', 'E', 'Am', 'F', 'Dm', 'E'];
const trainer = song(158, [
  { program: LEAD, volume: 84, notes: line(`A4:2 C5:2 E5:2 A5:2 G5:4 E5:4  F5:2 A5:2 C6:4 A5:4 F5:4  G5:2 B5:2 D6:4 B5:2 G5:2 D5:4  E5:4 G#5:4 B5:4 E6:4
    C6:4 B5:2 A5:2 E5:8  F5:4 A5:2 C6:2 F6:8  D6:4 C6:2 A5:2 F5:4 D5:4  E5:4 G#5:4 B5:8`) },
  { program: BACK, volume: 50, pan: 84, notes: arp(TRAINER_CHORDS, [0, 2, 1, 2], 1), gate: 0.6 },
  { program: BASS, volume: 100, notes: bass(TRAINER_CHORDS, [2, 2, 2, 2, 2, 2, 2, 2], true), gate: 0.6 },
  ...drumVoices(drums('k-hsk-hsk-hsk-ss', 8)),
], true);

const GUARDIAN_CHORDS = ['Dm', 'Bb', 'C', 'A', 'Dm', 'Bb', 'Gm', 'A'];
const guardian = song(136, [
  { program: LEAD, volume: 80, notes: line(`D5:6 F5:2 A5:8  Bb5:6 A5:2 F5:8  G5:4 A5:4 C6:4 E5:4  A5:8 C#6:8  D6:6 C6:2 A5:8  F5:4 G5:4 Bb5:8  G5:4 Bb5:4 D6:4 C6:2 Bb5:2  A5:12 r:4`) },
  { program: FLUTE, volume: 60, vibrato: 16, notes: line(`D5:6 F5:2 A5:8  Bb5:6 A5:2 F5:8  G5:4 A5:4 C6:4 E5:4  A5:8 C#6:8  D6:6 C6:2 A5:8  F5:4 G5:4 Bb5:8  G5:4 Bb5:4 D6:4 C6:2 Bb5:2  A5:12 r:4`), shift: -12 },
  ...pads(GUARDIAN_CHORDS, -1).map((n, i) => ({ program: PAD, volume: 46, pan: 40 + i * 24, notes: n, gate: 0.98 })),
  { program: BASS, volume: 100, notes: bass(GUARDIAN_CHORDS, [3, 3, 2, 3, 3, 2], true), gate: 0.6 },
  ...drumVoices(drums('k--k--k-k--k-sss', 8), 66),
], true);

/** A trainer's eyes meet the player's: a bright, bouncing two-bar loop. */
const eyesMeet = song(150, [
  { program: LEAD, volume: 84, notes: line('E5:2 G5:2 B5:2 E6:2 D6:2 B5:2 G5:4  F#5:2 A5:2 C6:2 F#6:2 E6:2 C6:2 A5:4') },
  { program: BASS, volume: 96, notes: bass(['Em', 'D'], [2, 2, 2, 2, 2, 2, 2, 2], true), gate: 0.6 },
  ...drumVoices(drums('k-hsk-hs', 4), 60),
], true);

const VICTORY_CHORDS = ['C', 'F', 'G', 'C'];
const victoryTune = line(`C5:2 E5:2 G5:2 C6:6 G5:4  A5:4 F5:4 C6:8  B5:4 D6:4 G5:4 B5:4  C6:12 r:4`);
const victory = (shift: number) =>
  song(140, [
    { program: LEAD, volume: 84, notes: victoryTune, shift },
    { program: PLUCK, volume: 66, pan: 40, notes: arp(VICTORY_CHORDS, [0, 1, 2, 1], 2), shift },
    { program: BASS, volume: 96, notes: bass(VICTORY_CHORDS, [4, 4, 4, 4], true), shift },
    ...drumVoices(drums('k-h-s-h-k-h-s-h-', 4), 60),
  ], true);

const fanfare = (tempo: number, tune: string, chords: string[], last = 16) =>
  song(tempo, [
    { program: LEAD, volume: 96, notes: line(tune) },
    { program: PLUCK, volume: 76, pan: 40, notes: arp(chords, [0, 1, 2, 3], 2).slice(0, Math.round(bars(line(tune)) * 8)) },
    { program: BASS, volume: 96, notes: bass(chords, [8, 8]).slice(0, Math.round(bars(line(tune)) * 2)) },
  ].map((v) => ({ ...v, notes: v.notes.length ? v.notes : [[0, last * S] as [number, number]] })), false);

const companion = fanfare(132, 'C5:2 E5:2 G5:2 C6:6 r:4  A5:2 B5:2 C6:2 D6:2 E6:8', ['C', 'G']);
const itemGet = fanfare(140, 'G5:2 C6:2 E6:4 D6:2 E6:6', ['C']);
const heal = fanfare(110, 'E5:2 G5:2 C6:4 B5:2 G5:2 C6:4', ['C']);
const lanternLit = song(96, [
  { program: FLUTE, volume: 100, vibrato: 10, notes: line('F5:2 A5:2 C6:2 F6:6 E6:2 F6:2 A6:16') },
  { program: PLUCK, volume: 80, pan: 90, notes: line('C6:1 F6:1 A6:1 C7:1 A6:1 F6:1 C6:2 F6:1 A6:1 C7:1 F7:1 C7:1 A6:1 F6:2 C7:16') },
  ...pads(['F', 'F'], 0).map((n) => ({ program: PAD, volume: 60, notes: n })),
], false);

// ---------- sound effects and cries ----------

const blip = new Seq().tempo(240).noteWait(false).program(LEAD).volume(70).note(84, 90, 5).wait(5).note(91, 90, 8).wait(8).end().build();
const healBall = new Seq().tempo(200).noteWait(false).program(PLUCK).volume(90).note(84, 100, 6).wait(6).note(88, 100, 6).wait(6).note(96, 100, 10).wait(10).end().build();
const door = new Seq().tempo(180).noteWait(false).program(SNARE).volume(70).note(60, 80, 10).wait(12).end().build();

/** A cry: a short phrase on one program, its notes as `key:length` in sixteenths at tempo 180. */
const cry = (program: number, phrase: string) => song(180, [{ program, volume: 110, notes: line(phrase), gate: 0.95 }], false);
const CRIES: Record<string, Uint8Array> = {
  MOSSLET: cry(FLUTE, 'G5:1 B5:1 D6:2 B5:2'),
  EMBERKIT: cry(LEAD, 'E6:1 G6:1 E6:1 C6:3'),
  DRIPLING: cry(PLUCK, 'C6:1 E6:1 G6:1 C7:1 G6:2'),
  SKYLET: cry(LEAD, 'A6:1 E7:1 A6:1 E7:1'),
  BURROWBIT: cry(BACK, 'D5:1 F5:1 D5:2'),
  GLIMMIT: cry(PLUCK, 'E7:1 B6:1 G#6:1 E6:2'),
  WICKWING: cry(FLUTE, 'D5:2 A5:2 D6:2 F6:2 E6:6'),
};

// ---------- records ----------

const PLAYERS: [string, number, number][] = [
  ['PLAYER_PV', 2, 0xc000],
  ['PLAYER_FIELD', 1, 0xffff],
  ['PLAYER_ME', 1, 0xffff],
  ['PLAYER_SE_1', 1, 0xf000],
  ['PLAYER_SE_2', 1, 0xf000],
  ['PLAYER_SE_3', 1, 0xf000],
  ['PLAYER_SE_4', 1, 0xf000],
  ['PLAYER_BGM', 1, 0xffff],
];

/** Sequence id → [sourceIndex, file, player, volume]. */
const SEQUENCES: Record<string, [number, string, Uint8Array, string, number]> = {
  SEQ_TITLE: [1173, 'title', title, 'PLAYER_BGM', 100],
  SEQ_VILLAGE: [1201, 'village', village, 'PLAYER_FIELD', 100],
  SEQ_VILLAGE_NIGHT: [1202, 'village-night', villageNight, 'PLAYER_FIELD', 100],
  SEQ_FESTIVAL: [1203, 'festival', festival, 'PLAYER_FIELD', 100],
  SEQ_ROUTE: [1204, 'route', route, 'PLAYER_FIELD', 100],
  SEQ_GROVE: [1205, 'grove', grove, 'PLAYER_FIELD', 100],
  SEQ_BATTLE_WILD: [1116, 'battle-wild', wild, 'PLAYER_BGM', 100],
  SEQ_BATTLE_TRAINER: [1119, 'battle-trainer', trainer, 'PLAYER_BGM', 100],
  SEQ_BATTLE_GUARDIAN: [1206, 'battle-guardian', guardian, 'PLAYER_BGM', 100],
  SEQ_EYES_MEET: [1207, 'eyes-meet', eyesMeet, 'PLAYER_BGM', 100],
  SEQ_WIN_WILD: [1127, 'win-wild', victory(0), 'PLAYER_BGM', 100],
  SEQ_WIN_TRAINER: [1128, 'win-trainer', victory(5), 'PLAYER_BGM', 100],
  SEQ_FANFARE_COMPANION: [1210, 'fanfare-companion', companion, 'PLAYER_ME', 110],
  SEQ_FANFARE_ITEM: [1211, 'fanfare-item', itemGet, 'PLAYER_ME', 110],
  SEQ_ASA: [1212, 'fanfare-heal', heal, 'PLAYER_ME', 110],
  SEQ_FANFARE_LANTERN: [1213, 'fanfare-lantern', lanternLit, 'PLAYER_ME', 110],
  SEQ_SE_DP_SELECT: [1500, 'se-blip', blip, 'PLAYER_SE_1', 100],
  SEQ_SE_DP_BOWA: [1501, 'se-heal-ball', healBall, 'PLAYER_SE_2', 100],
  SEQ_SE_DP_DOOR_OPEN: [1539, 'se-door', door, 'PLAYER_SE_1', 90],
  ...Object.fromEntries(Object.entries(CRIES).map(([name, data], i) => [`SEQ_CRY_${name}`, [1600 + i, `cry-${name.toLowerCase()}`, data, 'PLAYER_PV', 110]])),
};

/** The demo's sound numbers that scripts play (`sourceIndex`). */
export const SOUND = { FANFARE_COMPANION: 1210, FANFARE_ITEM: 1211, FANFARE_LANTERN: 1213, SE_SELECT: 1500 } as const;

export function demoSound() {
  const soundPlayers: SoundPlayer[] = PLAYERS.map(([name, maxSequences, channels], i) => ({ id: id(name), sourceIndex: i, maxSequences, channels }));
  const waveArchives: WaveArchive[] = [{ id: id('WAVES_DEMO'), sourceIndex: 1, data: id('sound/waves.swar') }];
  const soundBanks: SoundBank[] = [{ id: id('BANK_DEMO'), sourceIndex: 1, waveArchives: [id('WAVES_DEMO')], instruments: INSTRUMENTS }];
  const swar = swarFile(WAVES.map((samples) => ({ format: 0, rate: 8372, loop: true, loopStart: 0, samples })));
  const files: Record<string, Uint8Array> = { 'sound/waves.swar': swar };
  const sequences: Sequence[] = Object.entries(SEQUENCES).map(([name, [sourceIndex, file, data, player, volume]]) => {
    files[`sound/${file}.sseq`] = data;
    return { id: id(name), sourceIndex, data: id(`sound/${file}.sseq`), bank: id('BANK_DEMO'), volume, channelPriority: player === 'PLAYER_ME' ? 127 : 30, playerPriority: 64, player: id(player), frames: null };
  });
  const waves = readWaveArchive(swar);
  const source = recordsSource(
    { sequences: new Map(sequences.map((s) => [s.id, s])), soundBanks: new Map(soundBanks.map((b) => [b.id, b])), soundPlayers: new Map(soundPlayers.map((p) => [p.id, p])) },
    (asset) => files[asset.slice('demo:'.length)]!,
    () => waves,
  );
  for (const s of sequences) s.frames = measureSequence(source, s.id, 60 * 192);
  const cries: Cry[] = Object.keys(CRIES).map((name) => ({ id: id(`SPECIES_${name}`), sequence: id(`SEQ_CRY_${name}`), bank: id('BANK_DEMO'), frames: sequences.find((s) => s.id === id(`SEQ_CRY_${name}`))!.frames! }));
  return { records: { soundPlayers, soundBanks, waveArchives, sequences, cries }, files };
}
