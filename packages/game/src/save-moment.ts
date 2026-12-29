/**
 * A moment of the game on its way to its save file, a little each tick, for the place that is kept while the game is
 * played (app suspend.ts). Late in the game a save is most of a megabyte, nearly all of it Pokémon in the PC, and from one
 * minute to the next almost nothing of it changes.
 *
 * Read: each part (a field of the state, a Pokémon in a box) as its JSON text. What the field changes by itself is read at
 * once. What only an app, a script or a battle can change (LATER) follows over the next ticks: the game reads the rest
 * before it runs any of those, so it is still one moment (`Game.readMoment`). For the same reason a moment that is only
 * kept, not written, may take those parts from the one before it, when none has run since.
 *
 * Written: a part whose text has passed before is good. A new one is checked as a load will check it, from its text: its
 * schema, and that the packs have what it names. The limits between the parts are checked every time. This only ever says
 * that a save is good: `checkSave` decides about any other, and says what is wrong.
 */
import type { GameState, Labels, PcBox, Registries, SaveEnvelope } from '@opensinnoh/contracts';
import type { LoadedPacks, Pokemon } from '@opensinnoh/core';
import { savedPacks } from './packs.ts';
import { canonicalSave, checkSave, knownRefs, unknownApp } from './save.ts';
import { GAME_STATE_SCHEMA } from './save-schema.ts';
import { valid, type Schema } from './schema.ts';

type Field = keyof GameState;
type Of<T extends Schema['t']> = Schema & { t: T };

/** Large, and changed by apps, scripts and battles alone. The boxes are too, each a part of the reading by itself. */
const LATER: ReadonlySet<string> = new Set<Field>(['hallOfFame', 'leagues', 'pokedex', 'mailbox', 'contestPhotos', 'dressUpPhotos', 'poffins', 'sealCase']);
/** Records of a flag or a number by id, which `canonicalSave` sorts by id. */
const SORTED: ReadonlySet<string> = new Set<Field>(['flags', 'vars']);
/** How much a tick checks: so many values, an object checked in one go (a Pokémon) or a field counting as more. */
const A_TICK = 120;
const AN_OBJECT = 30;
const A_FIELD = 10;

const STATE = GAME_STATE_SCHEMA as Of<'obj'>;
const BOX = (STATE.fields.boxes as Of<'arr'>).of as Of<'obj'>;
const SLOT = (BOX.fields.slots as Of<'arr'>).of;
/** Where a box's Pokémon go in the text of the box without them. Inside a string its quotes would be escaped. */
const SLOTS = '"slots":[]';

export interface SaveMoment {
  readonly savedAt: string;
  readonly tick: number;
  /** Reads one tick's share. True once it is whole. */
  read(): boolean;
  /** Reads what is left, then checks and writes one tick's share. The text once it is whole, else null. Throws as `checkSave` does. */
  write(): string | null;
  /** The save itself, not checked, with what is left read at once. */
  save(): SaveEnvelope;
  /** The text, `JSON.stringify(canonicalSave(save))`, with all that is left done at once. Throws as `checkSave` does. */
  text(): string;
}

/** A field that passed: its text, how the save has it, and what it says (a record of SORTED: its entries' texts, in order). */
interface PassedField {
  text: string;
  written: string;
  value: unknown;
  entries?: ReadonlySet<string>;
}
/** A box that passed: its text without its Pokémon, theirs, how the save has it, and what it says. */
interface PassedBox {
  head: string;
  slots: readonly string[];
  written: string;
  value: PcBox;
}
const boxText = (head: string, slots: readonly string[]): string => head.replace(SLOTS, () => `"slots":[${slots.join()}]`);

/**
 * The moments of one game: each uses again what the last one found out. `still`: a moment of the same state since which
 * no app, script or battle has run.
 */
export function createSaveMoments(registries: Registries, packs: readonly LoadedPacks['order'][number][], labels: Labels): (state: GameState, savedAt: string, still?: SaveMoment | null) => SaveMoment {
  const known = knownRefs(registries, labels);
  const loaded = JSON.stringify(savedPacks(packs));
  // Replaced, never changed: two moments may be on their way at once.
  const fields = new Map<string, PassedField>();
  const boxes: PassedBox[] = [];
  /** What each moment has read. */
  const readings = new WeakMap<SaveMoment, { texts: ReadonlyMap<string, string>; heads: string[]; slots: string[][] }>();

  /** Whether `v` passes, taken apart so far down that no tick checks much. */
  function* passes(s: Schema, v: unknown, depth: number, spent: { n: number }): Generator<undefined, boolean> {
    if (s.t === 'opt' || s.t === 'nullable') return (s.t === 'nullable' && v === null) || (yield* passes(s.of, v, depth, spent));
    if (typeof v !== 'object' || v === null || depth === 0 || (s.t !== 'arr' && s.t !== 'obj')) {
      if (!valid(s, v, known)) return false;
      spent.n += typeof v === 'object' ? AN_OBJECT : 1;
    } else if (s.t === 'arr') {
      if (!Array.isArray(v)) return false;
      for (const x of v as unknown[]) if (!(typeof x === 'object' ? yield* passes(s.of, x, depth - 1, spent) : (spent.n++, valid(s.of, x, known)))) return false;
    } else {
      if (Array.isArray(v)) return false;
      const o = v as Record<string, unknown>;
      for (const k in o) if (!Object.hasOwn(s.fields, k)) return false;
      for (const k in s.fields) {
        const of = s.fields[k]!;
        if (Object.hasOwn(o, k) ? !(yield* passes(of, o[k], depth - 1, spent)) : of.t !== 'opt') return false;
      }
      if (s.check?.(o)) return false;
    }
    if (spent.n >= A_TICK) {
      spent.n = 0;
      yield;
    }
    return true;
  }

  /**
   * A record of SORTED, or null when it does not pass. Making an object of a thousand flags takes longer than all else
   * here, so its text is cut into entries: no id, number or boolean has a comma in it, and an entry that is none of those
   * does not pass. An id's characters all come after the quote that ends it, so the entries sort as their ids do.
   */
  function* sorted(s: Schema, text: string, before?: ReadonlySet<string>): Generator<undefined, PassedField | null> {
    yield;
    const now = new Set(text === '{}' ? [] : text.slice(1, -1).split(','));
    yield;
    const fresh: string[] = [];
    for (const entry of now) {
      if (before?.has(entry)) continue;
      if (!/^"[^"\\]*":[^"{[]*$/.test(entry) || !valid(s, JSON.parse(`{${entry}}`), known)) return null;
      if (fresh.push(entry) % A_TICK === 0) yield;
    }
    // The old entries are in order already, which leaves little to sort.
    const list = [...(before ?? [])].filter((entry) => now.has(entry)).concat(fresh);
    yield;
    const entries = new Set(list.sort());
    yield;
    return { text, written: `{${list.join()}}`, value: null, entries };
  }

  return (state, savedAt, still) => {
    const before = still?.read() ? readings.get(still) : undefined;
    /** By field, in the state's order; the boxes' is empty. */
    const texts = new Map<string, string>();
    const later: Field[] = [];
    for (const k of Object.keys(state) as Field[]) {
      if (state[k] === undefined) continue;
      const same = LATER.has(k) ? before?.texts.get(k) : undefined;
      texts.set(k, same ?? (k === 'boxes' || LATER.has(k) ? '' : JSON.stringify(state[k])));
      if (LATER.has(k) && same === undefined) later.push(k);
    }
    const heads = before?.heads ?? state.boxes.map((b) => JSON.stringify({ ...b, slots: [] }));
    /** Which Pokémon is where, then what each is. */
    const live: (Pokemon | null)[][] = before ? [] : state.boxes.map((b) => b.slots.slice());
    const slots: string[][] = before?.slots ?? [];

    const read = (): boolean => {
      const k = later.pop();
      if (k) texts.set(k, JSON.stringify(state[k]));
      else if (slots.length < heads.length) {
        const was = boxes[slots.length]?.slots;
        // The same text as before is kept as the same string: comparing it again costs nothing.
        slots.push(live[slots.length]!.map((m, i) => {
          const text = JSON.stringify(m);
          return text === was?.[i] ? was[i] : text;
        }));
      }
      return !later.length && slots.length === heads.length;
    };
    const readAll = () => {
      while (!read());
    };

    /** The save's text, or null when a part does not pass. */
    function* parts(): Generator<undefined, string | null> {
      const spent = { n: 0 };
      if (texts.get('packs') !== loaded) return null;
      for (const k in STATE.fields) if (STATE.fields[k]!.t !== 'opt' && !texts.has(k)) return null;
      const pc: PassedBox[] = [];
      for (const [b, head] of heads.entries()) {
        const now = slots[b]!;
        const was = boxes[b];
        if (was?.head === head && was.slots.length === now.length && now.every((text, i) => text === was.slots[i])) {
          pc.push(was);
          continue;
        }
        const value = JSON.parse(head) as PcBox;
        if (was?.head !== head && !valid(BOX, value, known)) return null;
        for (const [i, text] of now.entries()) {
          const same = text === was?.slots[i];
          const mon = same ? was!.value.slots[i]! : (JSON.parse(text) as Pokemon | null);
          value.slots.push(mon);
          if (same || !mon) continue;
          if (!valid(SLOT, mon, known)) return null;
          if ((spent.n += AN_OBJECT) >= A_TICK) {
            spent.n = 0;
            yield;
          }
        }
        pc.push((boxes[b] = { head, slots: now, written: boxText(head, now), value }));
      }
      yield;
      const passed: Record<string, unknown> = {};
      // Put together with `+`, which copies nothing: the browser makes it one string when it stores it, and only once.
      let written = `{"format":"lantern-nds-save","version":1,"savedAt":${JSON.stringify(savedAt)},"state":{`;
      let comma = '';
      for (const [k, text] of texts) {
        written += `${comma}${JSON.stringify(k)}:`;
        comma = ',';
        if (k === 'boxes') {
          passed[k] = pc.map((b) => b.value);
          for (const [i, b] of pc.entries()) written += (i ? ',' : '[') + b.written;
          written += pc.length ? ']' : '[]';
          continue;
        }
        let part = fields.get(k);
        if (part?.text !== text) {
          const s = Object.hasOwn(STATE.fields, k) ? STATE.fields[k] : undefined;
          if (!s) return null;
          if (SORTED.has(k)) {
            const record = yield* sorted(s, text, part?.entries);
            if (!record) return null;
            part = record;
          } else {
            const value: unknown = JSON.parse(text);
            spent.n += A_FIELD;
            if (!(yield* passes(s, value, 3, spent))) return null;
            part = { text, written: text, value };
          }
          fields.set(k, part);
        }
        if (part.entries) Object.defineProperty(passed, k, { enumerable: true, get: () => JSON.parse(text) as unknown });
        else passed[k] = part.value;
        written += part.written;
      }
      yield;
      // What no part's own check sees.
      if (STATE.check?.(passed) || unknownApp(passed as unknown as GameState, registries)) return null;
      yield;
      return `${written}}}`;
    }

    const save = (): SaveEnvelope => {
      readAll();
      const own = [...texts].map(([k, text]) => `${JSON.stringify(k)}:${k === 'boxes' ? `[${heads.map((head, b) => boxText(head, slots[b]!)).join()}]` : text}`);
      return { format: 'lantern-nds-save', version: 1, savedAt, state: JSON.parse(`{${own.join()}}`) as GameState };
    };
    let writing: Generator<undefined, string | null> | null = null;
    let done: string | null = null;
    const write = (): string | null => {
      if (done !== null) return done;
      readAll();
      const { done: whole, value } = (writing ??= parts()).next();
      if (!whole) return null;
      return (done = value ?? refuse());
    };
    /** Something is not as it should be, or only looks so: the full check says what, or that it is good after all. */
    const refuse = (): string => {
      checkSave(save(), registries, packs, labels);
      return JSON.stringify(canonicalSave(save()));
    };
    const moment: SaveMoment = {
      savedAt,
      tick: state.tick,
      read,
      write,
      save,
      text() {
        for (;;) {
          const text = write();
          if (text !== null) return text;
        }
      },
    };
    readings.set(moment, { texts, heads, slots });
    return moment;
  };
}
