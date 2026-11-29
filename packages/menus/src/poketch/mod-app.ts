/**
 * A mod's Pokétch app (contracts `PoketchAppRecord`, 0.54.0): its module runs in the mod sandbox (the game's
 * `PoketchModHost`) with explicit JSON state kept in `PoketchState.appState`: `init() → state` the first time it
 * runs, `step(state, input) → state` each tick it is the running app, `view(state) → PoketchModView`. The input is
 * the LCD touch and a read-only snapshot (`PoketchModInput`). What the mod returns is checked here, at the boundary:
 * a call that fails or returns something else turns the app off (the host tells the player), and the LCD says so.
 */
import { RECORD_STEPS, type Id, type JsonValue } from '@opensinnoh/core';
import type { PoketchAppRecord, PoketchModCode, PoketchModHost, PoketchModInput, PoketchModView, PoketchRect } from '@opensinnoh/contracts';
import { layers, type AppCtx, type AppLayers, type AppTick, type PoketchApp } from './common.ts';

const namespaceOf = (id: string) => id.slice(0, id.indexOf(':'));

/** The mod's own flags, vars and objects in the current zone, and the rest of the snapshot (`PoketchModInput`). */
export function modInput(ctx: AppCtx, app: PoketchAppRecord, tick: AppTick): PoketchModInput {
  const { state, registries } = ctx.deps;
  const ns = namespaceOf(app.id);
  const flag = (id: Id) => state.flags[id] ?? registries.flags.get(id)?.initial ?? false;
  const flags: Record<string, boolean> = {};
  for (const f of registries.flags.values()) if (namespaceOf(f.id) === ns) flags[f.id] = flag(f.id);
  const vars: Record<string, number> = {};
  for (const v of registries.vars.values()) if (namespaceOf(v.id) === ns) vars[v.id] = state.vars[v.id] ?? v.initial;
  const zone = registries.zones.get(state.player.zone);
  if (!zone) throw new Error(`Pokétch: the player's zone ${state.player.zone} is not loaded`);
  const own = namespaceOf(zone.id) === ns;
  const objects = zone.events.objects
    .filter((o) => own || (o.label !== undefined && namespaceOf(o.label) === ns))
    .map((o) => {
      const live = state.objects.find((s) => s.zone === zone.id && s.localId === o.localId && !s.cloneOf);
      return { localId: o.localId, x: live?.x ?? o.x, z: live?.z ?? o.z, shown: !(o.hideFlag && flag(o.hideFlag)) };
    });
  const clock = ctx.deps.clock();
  return {
    touch: tick.touch.held,
    tapped: tick.touch.tapped,
    busy: tick.busy,
    clock: { date: clock.date, hour: clock.hour, minute: clock.minute, second: clock.second },
    steps: state.records.counts[RECORD_STEPS] ?? 0,
    party: state.party.map((m) => ({ species: m.species, form: m.form, egg: m.isEgg, hp: m.hp, maxHp: m.stats.hp })),
    zone: zone.id,
    player: { x: state.player.x, z: state.player.z, facing: state.player.facing },
    flags,
    vars,
    objects,
  };
}

export function modApp(id: Id, ctx: AppCtx): PoketchApp {
  const host = ctx.deps.modApps;
  if (!host) throw new Error(`Pokétch: ${id} is a mod app, but the game has no mod app host`);
  const app = ctx.deps.registries.poketchApps.get(id);
  if (!app) throw new Error(`Pokétch: unknown mod app ${id}`);
  return new ModApp(app, ctx, host);
}

class ModApp implements PoketchApp {
  /** The last view and the state it shows (a view is a function of the state). */
  private shown: { state: JsonValue | undefined; layers: AppLayers } | null = null;

  constructor(
    private readonly app: PoketchAppRecord,
    private readonly ctx: AppCtx,
    private readonly host: PoketchModHost,
  ) {}

  private get saved(): JsonValue | undefined {
    return this.ctx.deps.state.poketch.appState?.[this.app.id] as JsonValue | undefined;
  }

  /** Runs a call of the mod; on any failure the app is off and null comes back. */
  private run<T>(call: (code: PoketchModCode) => T): T | null {
    const code = this.host.code(this.app.id);
    if (!code) return null;
    try {
      return call(code);
    } catch (e) {
      this.host.failed(this.app.id, e instanceof Error ? e : new Error(String(e)));
      return null;
    }
  }

  step(tick: AppTick): void {
    const next = this.run((code) => {
      const state = this.saved ?? returned(code.call('init'), 'init');
      return returned(code.call('step', state, modInput(this.ctx, this.app, tick) as unknown as JsonValue), 'step');
    });
    if (next === null) return;
    (this.ctx.deps.state.poketch.appState ??= {})[this.app.id] = next;
  }

  view(): AppLayers {
    const state = this.saved;
    if (this.shown && this.shown.state === state && this.host.code(this.app.id)) return this.shown.layers;
    // Before its first step the app shows its initial state, which is stored only when it steps.
    const l = this.run((code) => toLayers(code.call('view', state ?? returned(code.call('init'), 'init')), this.app));
    if (l === null) return this.off();
    this.shown = { state, layers: l };
    return l;
  }

  /** The LCD of an app that is off: its name and why, as data. */
  private off(): AppLayers {
    const l = layers();
    l.text = [{ text: this.app.name, x: 112, y: 80, align: 'center' }];
    l.info = { app: this.app.name, off: true };
    return l;
  }
}

function returned(v: JsonValue | undefined, fn: string): JsonValue {
  if (v === undefined) throw new Error(`${fn} returned nothing: it must return the app's state (JSON)`);
  return v;
}

// ---------- the view, checked ----------

class ViewError extends Error {}
const fail = (path: string, what: string): never => {
  throw new ViewError(`view() returned a bad ${path}: expected ${what}`);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, path: string, min = -4096, max = 4096): number => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fail(path, `an integer ${min}–${max}`));
const num = (v: unknown, path: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : fail(path, 'a number'));
const str = (v: unknown, path: string, max = 256): string => (typeof v === 'string' && v.length <= max ? v : fail(path, `a string of at most ${max} characters`));
const list = (v: unknown, path: string, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : fail(path, `an array of at most ${max} entries`));
const fields = (v: unknown, path: string, allowed: readonly string[]): Record<string, unknown> => {
  if (!isObj(v)) return fail(path, 'an object');
  const extra = Object.keys(v).find((k) => !allowed.includes(k));
  return extra ? fail(`${path}.${extra}`, `one of the fields ${allowed.join(', ')}`) : v;
};
const rectOf = (v: unknown, path: string): PoketchRect => {
  const r = fields(v, path, ['x', 'y', 'width', 'height']);
  return { x: int(r.x, `${path}.x`), y: int(r.y, `${path}.y`), width: int(r.width, `${path}.width`, 0), height: int(r.height, `${path}.height`, 0) };
};
const flips = (o: Record<string, unknown>, path: string) => ({
  ...(o.hFlip === undefined ? {} : { hFlip: o.hFlip === true || fail(`${path}.hFlip`, 'true') }),
  ...(o.vFlip === undefined ? {} : { vFlip: o.vFlip === true || fail(`${path}.vFlip`, 'true') }),
});

/** Checks a mod view strictly and makes it the app's layers. Sheets: the base pack's `poketch/…` or the record's `sheets`. */
export function toLayers(v: JsonValue | undefined, app: PoketchAppRecord): AppLayers {
  const view = fields(v, 'view', ['fill', 'bg', 'blits', 'bitmap', 'sprites', 'text', 'targets', 'info', 'backlight'] satisfies (keyof PoketchModView)[]);
  const sheet = (s: unknown, path: string) => {
    const name = str(s, path, 128);
    return name.startsWith('poketch/') || app.sheets?.includes(name as Id) ? name : fail(path, `a poketch/… sheet or one of the app's sheets (${(app.sheets ?? []).join(', ') || 'none'})`);
  };
  const l = layers();
  if (view.fill !== undefined && view.fill !== null) l.fill = int(view.fill, 'fill', 0, 15);
  if (view.backlight !== undefined) l.backlight = typeof view.backlight === 'boolean' ? view.backlight : fail('backlight', 'a boolean');
  if (view.bg !== undefined) l.bg = list(view.bg, 'bg', 4).map((s, i) => sheet(s, `bg[${i}]`));
  if (view.blits !== undefined)
    l.blits = list(view.blits, 'blits', 1024).map((b, i) => {
      const p = `blits[${i}]`;
      const o = fields(b, p, ['sheet', 'from', 'x', 'y', 'hFlip', 'vFlip']);
      return { sheet: sheet(o.sheet, `${p}.sheet`), from: rectOf(o.from, `${p}.from`), x: int(o.x, `${p}.x`), y: int(o.y, `${p}.y`), ...flips(o, p) };
    });
  if (view.bitmap !== undefined && view.bitmap !== null) {
    const b = fields(view.bitmap, 'bitmap', ['x', 'y', 'width', 'height', 'scale', 'data']);
    const width = int(b.width, 'bitmap.width', 1, 256);
    const height = int(b.height, 'bitmap.height', 1, 192);
    const data = str(b.data, 'bitmap.data', width * height);
    if (data.length !== width * height || !/^[0-9a-f]*$/.test(data)) fail('bitmap.data', `${width * height} hex digits (one LCD palette index per pixel)`);
    l.bitmap = { x: int(b.x, 'bitmap.x'), y: int(b.y, 'bitmap.y'), width, height, scale: int(b.scale, 'bitmap.scale', 1, 8), data };
  }
  if (view.sprites !== undefined)
    l.sprites = list(view.sprites, 'sprites', 128).map((s, i) => {
      const p = `sprites[${i}]`;
      const o = fields(s, p, ['sheet', 'cell', 'anim', 'x', 'y', 'hFlip', 'vFlip', 'angle', 'scale']);
      const anim = o.anim === undefined ? undefined : fields(o.anim, `${p}.anim`, ['seq', 't']);
      if ((o.cell === undefined) === (anim === undefined)) fail(p, 'a cell or an anim');
      return {
        sheet: sheet(o.sheet, `${p}.sheet`),
        ...(o.cell === undefined ? {} : { cell: int(o.cell, `${p}.cell`, 0) }),
        ...(anim ? { anim: { seq: int(anim.seq, `${p}.anim.seq`, 0), t: int(anim.t, `${p}.anim.t`, 0, 1 << 30) } } : {}),
        x: int(o.x, `${p}.x`),
        y: int(o.y, `${p}.y`),
        ...flips(o, p),
        ...(o.angle === undefined ? {} : { angle: num(o.angle, `${p}.angle`) }),
        ...(o.scale === undefined ? {} : { scale: num(o.scale, `${p}.scale`) }),
      };
    });
  if (view.text !== undefined)
    l.text = list(view.text, 'text', 32).map((t, i) => {
      const p = `text[${i}]`;
      const o = fields(t, p, ['text', 'x', 'y', 'align']);
      if (o.align !== undefined && o.align !== 'left' && o.align !== 'center') fail(`${p}.align`, '"left" or "center"');
      return { text: str(o.text, `${p}.text`, 64), x: int(o.x, `${p}.x`), y: int(o.y, `${p}.y`), ...(o.align ? { align: o.align as 'left' | 'center' } : {}) };
    });
  if (view.targets !== undefined) l.targets = list(view.targets, 'targets', 64).map((r, i) => rectOf(r, `targets[${i}]`));
  if (view.info !== undefined) {
    const info = fields(view.info, 'info', Object.keys(isObj(view.info) ? view.info : {}));
    const keys = Object.keys(info);
    if (keys.length > 32) fail('info', 'at most 32 fields');
    const scalar = (x: unknown) => x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x));
    for (const k of keys) {
      const x = info[k];
      if (!(scalar(x) || (Array.isArray(x) && x.length <= 64 && x.every((e) => e === null || typeof e === 'string' || (typeof e === 'number' && Number.isFinite(e)))))) fail(`info.${k}`, 'a string, number, boolean, null or an array of strings, numbers and nulls');
    }
    l.info = info as AppLayers['info'];
  }
  return l;
}
