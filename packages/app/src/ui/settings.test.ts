import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DEVICE_OPTIONS, DEVICE_OPTION_COUNTS, type DeviceOptions, type OptionsView } from '@opensinnoh/contracts';
import { DialogRefused } from '../file-dialog.ts';
import type { RenderScale } from '../layout.ts';
import { DISCORD, ISSUES } from '../links.ts';
import { setLanguage, WRITTEN } from '../strings/all.ts';
import { UNWRITTEN } from '../strings/index.ts';
import type { Visuals } from '../visuals.ts';
import { controls } from '../input.ts';
import type { Question } from '../question.ts';
import { zoomChoices, type Zoom } from '../zoom.ts';
import { DEFAULT_OPTIONS, OPENSINNOH_OPTIONS, playerDefaults } from './options.ts';
import { savedOptions } from './options-store.ts';
import { OptionsScreen } from './options-screen.ts';
import { allSettings, grouped, pages, SECTIONS, SETTINGS, stepSetting, type DataActions, type ModRow, type SettingsEnv } from './settings.ts';

// The bindings are listed (a touch screen folds them until then: tested below with its own modules).
controls.physical = true;

/** What `savedWith` answers. */
let saved: 'save' | 'earlier' | null = null;

/** A question as it is read out: its title, its text and what is lost. */
const said = (q: Question) => [q.title, q.text, q.loss].filter(Boolean).join(' ');

/** An env over a fake OPTIONS view (rows in the app's order) and in-memory app settings; taps and data calls are recorded. */
function fakeEnv(opts: { app?: boolean; where?: 'title' | 'game'; rom?: boolean; demo?: boolean } = {}) {
  const { app: withApp = true, where = 'game', rom = true, demo = false } = opts;
  const keys = Object.keys(DEVICE_OPTION_COUNTS) as (keyof DeviceOptions)[];
  const view: OptionsView = {
    app: 'options',
    title: 'OPTIONS',
    rows: keys.map((key) => ({ key, label: key.toUpperCase(), values: Array.from({ length: DEVICE_OPTION_COUNTS[key] }, (_, i) => (key === 'followers' ? ['ON', 'OFF'][i]! : `${key}${i}`)), value: DEFAULT_DEVICE_OPTIONS[key], description: `${key} help` })),
    close: 'CLOSE',
    closeDescription: 'close help',
    description: '',
    cursor: 0,
  };
  const taps: string[] = [];
  const calls: string[] = [];
  /** The answers to the questions and sheets, in turn (YES and the first action when none is left); each is recorded in `calls`. */
  const answers: (boolean | number | null)[] = [];
  const app = { audio: { volume: 80, muted: false }, zoom: 'auto' as Zoom, renderScale: 'auto' as RenderScale, visuals: { style: 'ds', angledCamera: false, roomCamera: false } as Visuals, speed: 2, sharper: true, heartGold: true, reports: true, links: false, addon: 'HeartGold (US, rev 0)' as string | null, holds: { mods: [], save: null } as Awaited<ReturnType<NonNullable<DataActions['rom']>['addonHolds']>>, keptRom: '105.0 MB' as string | null, keptHeartGold: '120.8 MB' as string | null, phone: { size: 1, opacity: 100, haptics: true, keepAwake: true } };
  const mods: ModRow[] = [
    { id: 'demo', name: 'Demo', version: '0.1.0', author: 'OpenSinnoh', description: 'A demo.', source: 'bundled', on: false, needs: [] },
    { id: 'folk', name: 'Lantern folk', version: '1.2.0', source: 'installed', on: false, needs: [] },
  ];
  const data: DataActions = {
    exportSave: async () => (calls.push('export'), 'Exported.'),
    exportCart: async () => (calls.push('cart'), 'Exported.'),
    importSave: async () => (calls.push('import'), 'Loaded.'),
    demo: demo ? { leave: async () => (calls.push('leave'), '') } : null,
    rom: rom
      ? {
          get addon() {
            return app.addon;
          },
          storage: { line: () => 'The browser keeps your game.\n10 MB used.', keep: async () => (calls.push('keep'), 'Done.') },
          kept: { size: () => app.keptRom, remove: async () => (calls.push('forgetRom'), '') },
          keptHeartGold: { size: () => app.keptHeartGold, remove: async () => (calls.push('forgetHeartGold'), '') },
          reimport: async () => (calls.push('reimport'), ''),
          addAddon: async () => (calls.push('addAddon'), ''),
          addonHolds: async () => app.holds,
          removeAddon: async () => (calls.push('removeAddon'), ''),
          remove: async () => (calls.push('remove'), ''),
        }
      : null,
    mods: {
      list: () => mods,
      atTitle: true,
      set: async (id, on) => (calls.push(`mod ${id} ${on}`), 'ok'),
      install: async (from) => (calls.push(`install ${from}`), 'Installed.'),
      move: async (id, up) => (calls.push(`move ${id} ${up ? 'up' : 'down'}`), 'Moved.'),
      savedWith: async () => saved,
      folders: true,
      remove: async (id) => (calls.push(`remove ${id}`), 'Removed.'),
    },
    earlier: [{ save: { player: 'Ari', when: '24 Dec 2026, 14:05', mods: 'Demo' }, restore: async () => (calls.push('restore'), 'Restarting…') }],
  };
  const env: SettingsEnv = {
    where,
    hasSave: true,
    view,
    tap: (id) => taps.push(id),
    ask: async (q, danger) => {
      calls.push(`ask${danger ? ' (danger)' : ''}: ${said(q)}`);
      return (answers.shift() ?? true) as boolean;
    },
    choose: async (title, _text, actions, { facts } = {}) => {
      if (facts) calls.push(`facts ${facts.rows.length} ${facts.lists.map((l) => l.items.join(', ')).join('; ')}`);
      calls.push(`choose ${title}: ${actions.map((a) => `${a.label}${a.danger ? ' (danger)' : ''}`).join(', ')}`);
      return answers.length ? (answers.shift() as number | null) : 0;
    },
    say: (text) => void calls.push(`say: ${text}`),
    goTo: (page) => void calls.push(`page ${page}`),
    // Only whether a game is open: cheats.test.ts has its page.
    cheats: where === 'title' ? null : ({} as NonNullable<SettingsEnv['cheats']>),
    audio: withApp ? { get: () => ({ volume: app.audio.volume, muted: app.audio.muted }), set: (s) => (app.audio = s) } : null,
    zoom: withApp ? { get: () => app.zoom, choices: () => zoomChoices(1280, 960, app.zoom), set: (z) => (app.zoom = z) } : null,
    renderScale: withApp ? { get: () => app.renderScale, set: (s) => (app.renderScale = s), matters: () => app.sharper } : null,
    visuals: withApp ? { get: () => app.visuals, pick: (style) => (app.visuals = { ...app.visuals, style }), setAngled: (angledCamera) => (app.visuals = { ...app.visuals, angledCamera }), setRoom: (roomCamera) => (app.visuals = { ...app.visuals, roomCamera }), phone: true, eased: () => false } : null,
    heartGold: () => app.heartGold,
    speed: withApp ? { get: () => app.speed, choices: () => [2, 3, 4, 8], set: (n) => (app.speed = n) } : null,
    data,
    reports: withApp ? { get: () => app.reports, set: (on) => (app.reports = on) } : null,
    links: withApp ? { get: () => app.links, set: (on) => (app.links = on) } : null,
    phone: withApp ? { get: () => app.phone, set: (p) => (app.phone = p), touch: true, haptics: true, wakeLock: true } : null,
    install: null,
    update: null,
    fullscreen: null,
    photo: withApp ? { open: async () => void calls.push('photo'), blocked: () => null } : null,
  };
  return { env, taps, calls, answers, app, view };
}

const byId = (id: string) => allSettings(fakeEnv().env).find((s) => s.id === id)!;
const MOD_ROWS = ['mod/demo', 'installMod', 'installModFolder', 'mod/folk'];

describe('the settings registry', () => {
  it('has unique ids, a known section each, and every DS option once', () => {
    const ids = allSettings(fakeEnv().env).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SETTINGS) expect(SECTIONS.map((x) => x.id)).toContain(s.section);
    for (const key of Object.keys(DEVICE_OPTION_COUNTS)) expect(ids).toContain(key);
    // GAME is the DS's six options in its order, then the followers and the QoL additions that change what the game offers.
    expect(SETTINGS.filter((s) => s.section === 'game').map((s) => s.id)).toEqual(['textSpeed', 'sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'followers', 'followerStyle', 'followerTalk', 'repelPrompt', 'statView', 'summaryRename', 'dexNameSearch', 'spiritombVendors', 'objective', 'tradeEvolution', 'fieldHms', 'forgetHms', 'catchExp', 'expAll', 'levelCap', 'autoLowercase', 'introSkip', 'cheats']);
  });

  it('keeps where each setting is stored', () => {
    const storage = Object.fromEntries(SETTINGS.map((s) => [s.id, s.storage]));
    expect(storage).toEqual({
      textSpeed: 'device', sound: 'save', battleScene: 'save', battleStyle: 'save', buttonMode: 'save', frame: 'save',
      introSkip: 'device', suspend: 'device', repelPrompt: 'device', followerTalk: 'device', statView: 'device', summaryRename: 'device', dexNameSearch: 'device', spiritombVendors: 'device', objective: 'device', fieldHms: 'device', forgetHms: 'device', catchExp: 'device', expAll: 'device', levelCap: 'device', character: 'device', autoRun: 'device', itemWheel: 'device', padLayout: 'device',
      zoom: 'device', renderScale: 'device', visualStyle: 'device', menuStyle: 'device', angledCamera: 'device', roomCamera: 'device', speed: 'device', followers: 'device', followerStyle: 'device', autoLowercase: 'device', volume: 'device', mute: 'device', tradeEvolution: 'device', theme: 'device', uiFrame: 'device', reduceFlashing: 'device', reduceMotion: 'device', bindings: 'none',
      controlSize: 'device', controlOpacity: 'device', haptics: 'device', keepAwake: 'device', fullscreen: 'none', photo: 'none',
      ...Object.fromEntries(['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select', 'fast', 'poketch'].map((a) => [`bind/${a}`, 'device'])), deadZone: 'device', resetControls: 'none',
      exportSave: 'none', exportCart: 'none', importSave: 'none', install: 'none', update: 'none', ownGame: 'none', storage: 'none', keptRom: 'none', keptHeartGold: 'none', reimport: 'none', addon: 'none', deleteRom: 'none',
      reports: 'device', links: 'device', contact: 'none', cheats: 'none',
    });
  });

  it('grouped: each page in page order under its headings; a row without a group stays under the row before it', () => {
    const { env } = fakeEnv();
    const p = pages(env);
    expect(p.map((x) => grouped(x.settings).map((g) => g.label))).toEqual([['Platinum', 'Followers', 'Additions', 'Cheats'], ['Touch', 'Display', 'Sound', 'Play', 'Appearance'], ['Play', 'D-pad', 'Face buttons', 'Other buttons', 'Setup'], ['Saves', 'Game data', 'Extra adventures', 'Mods'], ['']]);
    for (const x of p) expect(grouped(x.settings).flatMap((g) => g.settings)).toEqual(x.settings);
    const rows = pages(env)[2]!.settings;
    expect(grouped(rows).find((g) => g.label === 'Other buttons')!.settings.map((s) => s.id)).toEqual(['l', 'r', 'start', 'select', 'fast', 'poketch'].map((a) => `bind/${a}`));
  });

  it('pages: the four sections in order; DEVICE is the one list longer than the DS window', () => {
    const { env } = fakeEnv();
    const p = pages(env);
    expect(p.map((x) => x.section.id)).toEqual(['game', 'device', 'controls', 'data', 'privacy']);
    expect(p.map((x) => x.settings.map((s) => s.id))).toEqual([
      ['textSpeed', 'sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'followers', 'followerStyle', 'followerTalk', 'repelPrompt', 'statView', 'summaryRename', 'dexNameSearch', 'spiritombVendors', 'objective', 'tradeEvolution', 'fieldHms', 'forgetHms', 'catchExp', 'expAll', 'levelCap', 'autoLowercase', 'introSkip', 'cheats'],
      ['controlSize', 'controlOpacity', 'haptics', 'zoom', 'renderScale', 'visualStyle', 'menuStyle', 'angledCamera', 'roomCamera', 'reduceMotion', 'reduceFlashing', 'keepAwake', 'photo', 'volume', 'mute', 'speed', 'character', 'theme', 'uiFrame'],
      ['autoRun', 'itemWheel', ...['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select', 'fast', 'poketch'].map((a) => `bind/${a}`), 'padLayout', 'deadZone', 'resetControls'],
      ['exportSave', 'exportCart', 'importSave', 'earlierSave', 'suspend', 'storage', 'keptRom', 'keptHeartGold', 'reimport', 'addon', 'deleteRom', ...MOD_ROWS],
      ['reports', 'links', 'contact'],
    ]);
    // The touch group is a touch screen's only, a desktop browser that says it can vibrate or not.
    const mouse = { ...env, phone: { ...env.phone!, touch: false } };
    expect(grouped(pages(mouse)[1]!.settings).map((g) => g.label)).toEqual(['Display', 'Sound', 'Play', 'Appearance']);
    // Without the app's hooks and the imported ROM only what does not need them is left, and the sections stay.
    expect(pages(fakeEnv({ app: false, rom: false }).env).map((x) => [x.section.id, x.settings.map((s) => s.id)])).toEqual([
      ['game', ['textSpeed', 'sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'followers', 'followerStyle', 'followerTalk', 'repelPrompt', 'statView', 'summaryRename', 'dexNameSearch', 'spiritombVendors', 'objective', 'tradeEvolution', 'fieldHms', 'forgetHms', 'catchExp', 'expAll', 'levelCap', 'autoLowercase', 'introSkip', 'cheats']],
      ['device', ['menuStyle', 'reduceMotion', 'reduceFlashing', 'character', 'theme', 'uiFrame']],
      ['controls', ['autoRun', 'itemWheel', ...['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select', 'fast', 'poketch'].map((a) => `bind/${a}`), 'padLayout', 'deadZone', 'resetControls']],
      ['data', ['exportSave', 'exportCart', 'importSave', 'earlierSave', 'suspend', ...MOD_ROWS]],
    ]);
  });

  it('DS options read the app view and change through its taps (relative steps)', () => {
    const { env, taps } = fakeEnv();
    const frame = byId('frame');
    expect([frame.label(env), frame.description(env), frame.get(env), frame.values(env).length]).toEqual(['FRAME', 'frame help', 0, 20]);
    frame.set(env, 7);
    stepSetting(env, frame, -1);
    stepSetting(env, byId('textSpeed'), 1);
    expect(taps).toEqual(['value:5:7', 'step:5:-1', 'step:0:1']);
  });

  it('Auto lowercase is a device row among the additions, taps a DS-model value, and defaults on for players only', () => {
    const { env, taps } = fakeEnv();
    const row = byId('autoLowercase');
    expect([row.section, row.group, row.storage, row.kind]).toEqual(['game', 'additions', 'device', 'toggle']);
    expect(row.label(env)).toBe('AUTOLOWERCASE');
    expect(row.values(env)).toHaveLength(2);
    stepSetting(env, row, 1);
    expect(taps.at(-1)).toMatch(/^step:\d+:1$/);
    // The app's stored default is on (0); the contract default, which replays and tests run, is off (1).
    expect([DEFAULT_OPTIONS.autoLowercase, DEFAULT_DEVICE_OPTIONS.autoLowercase]).toEqual([0, 1]);
  });

  it('the quality-of-life rows: DS-model device rows in their sections; contract default the DS, a separate player default', () => {
    const { env } = fakeEnv();
    const where = Object.fromEntries(['repelPrompt', 'followerTalk', 'statView', 'summaryRename', 'dexNameSearch', 'objective', 'character', 'autoRun', 'itemWheel'].map((id) => [id, [byId(id).section, byId(id).storage]]));
    expect(where).toEqual({
      repelPrompt: ['game', 'device'], followerTalk: ['game', 'device'], statView: ['game', 'device'], summaryRename: ['game', 'device'], dexNameSearch: ['game', 'device'], objective: ['game', 'device'],
      character: ['device', 'device'], autoRun: ['controls', 'device'], itemWheel: ['controls', 'device'],
    });
    expect(byId('repelPrompt').disabled?.(env)).toBeNull();
    // On for players: the repeat-Repel prompt, the item wheel, follower talk, the name search, the objective; auto-run on touch screens. Off: EV/IV, RENAME, the HGSS look.
    const on = (o: typeof DEFAULT_OPTIONS) => Object.entries(o).filter(([k, v]) => (OPENSINNOH_OPTIONS as readonly string[]).includes(k) && k !== 'character' && v === 0).map(([k]) => k);
    expect(on(DEFAULT_OPTIONS)).toEqual(['autoLowercase', 'repelPrompt', 'itemWheel', 'followerTalk', 'dexNameSearch', 'objective']);
    expect(on(playerDefaults(true))).toEqual(['autoLowercase', 'autoRun', 'repelPrompt', 'itemWheel', 'followerTalk', 'dexNameSearch', 'objective']);
    expect([DEFAULT_OPTIONS.character, DEFAULT_OPTIONS.statView, DEFAULT_OPTIONS.summaryRename]).toEqual([0, 1, 1]);
    for (const key of OPENSINNOH_OPTIONS) expect(DEFAULT_DEVICE_OPTIONS[key], key).toBe(key === 'character' ? 0 : 1);
  });

  it('Report a problem offers Discord and GitHub, and gives the address when the browser opens no page', async () => {
    const row = byId('contact');
    const opened: string[] = [];
    let page: { opener: unknown } | null = { opener: 'the game' };
    vi.stubGlobal('window', { open: (url: string) => (opened.push(url), page) });
    try {
      const pick = (i: number | null) => ({ ...fakeEnv().env, choose: async (_: string, _text: string, actions: readonly { label: string }[]) => (expect(actions.map((a) => a.label)).toEqual(['Discord', 'GitHub']), i) });
      expect(await row.run!(pick(0))).toBe('Opened in a new tab.');
      expect(page.opener).toBeNull();
      page = null;
      expect(await row.run!(pick(1))).toBe(`Go to ${ISSUES}`);
      expect(await row.run!(pick(null))).toBe('');
      expect(opened).toEqual([DISCORD, ISSUES]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ON and OFF are always a switch, never two words to pick from', () => {
    // The DS-model options with two values that are not ON and OFF (STEREO and MONO, SHIFT and SET…).
    const two = Object.entries(DEVICE_OPTION_COUNTS).filter(([, n]) => n === 2).map(([k]) => k);
    expect(two.filter((id) => byId(id).kind !== 'toggle').sort()).toEqual(['battleStyle', 'character', 'followerStyle', 'sound']);
    expect(['introSkip', 'angledCamera', 'roomCamera', 'reduceFlashing', 'fullscreen', 'mute', 'haptics', 'keepAwake', 'suspend', 'reports', 'links'].map((id) => SETTINGS.find((s) => s.id === id)!.kind)).toEqual(Array(11).fill('toggle'));
  });

  it('photo mode opens from its row, not at the title, and says why it cannot elsewhere', async () => {
    const row = byId('photo');
    const { env, calls } = fakeEnv();
    expect(row.disabled!({ ...env, where: 'game' })).toBeNull();
    await row.run!(env);
    expect(calls).toEqual(['photo']);
    expect(row.disabled!({ ...env, where: 'title' })).toBe('Start or continue a game first.');
    expect(row.disabled!({ ...env, where: 'game', photo: { open: async () => {}, blocked: () => 'not here' } })).toBe('not here');
  });

  it('fullscreen is a switch; a refusal is said', async () => {
    const { env, calls } = fakeEnv();
    let active = false;
    const refused = { ...env, fullscreen: { active: () => active, run: async () => Promise.reject(new Error('not allowed')) } };
    const allowed = { ...env, fullscreen: { active: () => active, run: async () => void (active = !active) } };
    const row = SETTINGS.find((s) => s.id === 'fullscreen')!;
    row.set(allowed, 0);
    expect(row.get(allowed)).toBe(0);
    row.set(refused, 1);
    await expect.poll(() => calls).toEqual(['say: not allowed']);
  });

  it('app settings apply at once: slider stops at its ends, choices and toggles wrap', () => {
    const { env, app } = fakeEnv();
    const volume = byId('volume');
    stepSetting(env, volume, 1);
    stepSetting(env, volume, 1);
    stepSetting(env, volume, 1);
    expect(app.audio.volume).toBe(100);
    volume.set(env, 0);
    stepSetting(env, volume, -1);
    expect(app.audio.volume).toBe(0);
    const mute = byId('mute');
    expect(mute.values(env)).toEqual(['ON', 'OFF']);
    expect(mute.get(env)).toBe(1);
    stepSetting(env, mute, 1);
    expect(app.audio.muted).toBe(true);
    const zoom = byId('zoom');
    expect(zoom.values(env)).toEqual(['2x', '3x', '4x', '5x', 'AUTO']);
    stepSetting(env, zoom, -1);
    expect(app.zoom).toBe(5);
    // A stored scale this window cannot show is listed as it is.
    app.zoom = 9;
    expect(zoom.values(env)).toEqual(['2x', '3x', '4x', '5x', 'AUTO', '9x']);
    expect(zoom.get(env)).toBe(5);
    const speed = byId('speed');
    stepSetting(env, speed, -1);
    expect(app.speed).toBe(8);
    const reports = byId('reports');
    stepSetting(env, reports, 1);
    expect(app.reports).toBe(false);
    // Links are a word of their own.
    stepSetting(env, byId('links'), 1);
    expect([app.reports, app.links]).toEqual([false, true]);
    expect(reports.get(env)).toBe(1);
  });

  it('every description fits the message window: at most two lines', () => {
    const { env } = fakeEnv();
    for (const where of ['game', 'title'] as const) {
      for (const s of allSettings({ ...env, where })) {
        expect(s.description(env).split('\n').length, s.id).toBeLessThanOrEqual(2);
        expect((s.disabled?.({ ...env, where }) ?? '').split('\n').length, s.id).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('rows that depend on the device and what was used', () => {
  it('what only HeartGold makes work is off without it, and says where to add it; Following says what it does without', () => {
    const { env, app } = fakeEnv();
    expect([byId('followerTalk').disabled!(env), byId('character').disabled!(env)]).toEqual([null, null]);
    expect(byId('character').values(env)).toEqual(['PLATINUM', 'JOHTO']);
    expect(byId('followers').description(env)).toBe('The first Pokémon in your party\nwalks behind you.');
    app.heartGold = false;
    for (const id of ['followerTalk', 'character']) expect(byId(id).disabled!(env)).toBe('Needs your HeartGold or SoulSilver ROM.\nAdd it under Data › Johto ROM.');
    expect(byId('followers').disabled!(env)).toBeNull();
    expect(byId('followers').description(env)).toMatch(/if\nPlatinum can draw it\. Your Johto ROM adds the rest\.$/);
    // The demo has no place to add one.
    const demo = fakeEnv({ rom: false, demo: true });
    demo.app.heartGold = false;
    expect(byId('character').disabled!(demo.env)).not.toContain('Add it');
    // No row names the add-on by an older name.
    for (const s of allSettings(env)) expect(`${s.description(env)} ${s.disabled?.(env)} ${s.values(env).join()}`, s.id).not.toMatch(/HGSS|asset pack/);
  });

  it('Render scale is listed only where it changes something', () => {
    const { env, app } = fakeEnv();
    const listed = () => pages(env)[1]!.settings.some((s) => s.id === 'renderScale');
    expect(listed()).toBe(true);
    app.sharper = false;
    expect(listed()).toBe(false);
  });

  it('every window frame has its name in every language', () => {
    const { env } = fakeEnv();
    const names = (Object.keys(WRITTEN) as (keyof typeof WRITTEN)[]).filter((l) => !UNWRITTEN.includes(l)).map((l) => {
      setLanguage(l);
      return byId('uiFrame').values(env);
    });
    setLanguage('en');
    expect(names[0]).toEqual(['DISTORTION', 'SLIM', 'DROP']);
    for (const n of names) expect(n.every(Boolean)).toBe(true);
    expect(new Set(names.map(String)).size).toBe(names.length);
  });

  it('Fast-forward says what turns it on in the controls used last', () => {
    const { env } = fakeEnv();
    const text = () => byId('speed').description(env).replace('\n', ' ');
    controls.device = 'keys';
    expect(text()).toBe('The speed of fast-forward: hold Tab, or press the key left of 1 to keep it on.');
    controls.device = 'pad';
    expect(text()).toBe('The speed of fast-forward: hold Right trigger.');
    controls.device = 'touch';
    expect(text()).toBe('The speed of fast-forward. Its button on the screen turns it on and off.');
  });

  it('Default controls asks only when something would be lost', async () => {
    const { env } = fakeEnv();
    const row = byId('resetControls');
    expect(row.confirm!(env)).toBeNull();
    controls.setDeadZone(70);
    expect(row.confirm!(env)).toMatchObject({ title: 'Reset the controls?', loss: 'Your own are lost.', yes: 'Reset', no: 'Keep mine' });
    await row.run!(env);
    expect(row.confirm!(env)).toBeNull();
  });

  it('the dead zone goes from end to end of what a stick may have', () => {
    const { env } = fakeEnv();
    const row = byId('deadZone');
    expect(row.range).toEqual({ min: 10, max: 90, step: 10 });
    for (let i = 0; i < 12; i++) stepSetting(env, row, -1);
    expect(row.get(env)).toBe(10);
    controls.reset();
  });

  it('a touch screen lists the bindings once a key or pad was used, one is changed or the player asks', async () => {
    const fresh = async () => {
      vi.resetModules();
      const [s, input] = [await import('./settings.ts'), await import('../input.ts')];
      input.controls.physical = false;
      const { env } = fakeEnv();
      const mouse = { ...env, phone: { ...env.phone!, touch: false } };
      return { controls: input.controls, env, mouse, ids: (e = env) => s.pages(e)[2]!.settings.map((x) => x.id), row: s.SETTINGS.find((x) => x.id === 'bindings')! };
    };
    const all = expect.arrayContaining(['bind/a', 'padLayout', 'deadZone', 'resetControls']);
    const folded = ['autoRun', 'itemWheel', 'bindings'];
    let page = await fresh();
    expect(page.ids()).toEqual(folded);
    expect(page.ids(page.mouse)).toEqual(all);
    expect(page.ids(page.mouse)).not.toContain('bindings');
    await page.row.run!(page.env);
    expect(page.ids()).toEqual(all);
    page = await fresh();
    page.controls.device = 'touch';
    expect(page.ids()).toEqual(folded);
    page.controls.device = 'pad';
    page.controls.device = 'touch';
    expect(page.ids()).toEqual(all);
    page = await fresh();
    page.controls.setDeadZone(70);
    expect(page.ids()).toEqual(all);
    // Back at the defaults they stay listed: the row pressed for it is among them.
    page.controls.reset();
    expect(page.ids()).toEqual(all);
  });

  it('a hidden mod has no row, unless it is on: then it can be turned off', () => {
    const { env } = fakeEnv();
    const demo = env.data.mods.list()[0]!;
    demo.hidden = true;
    const listed = () => pages(env).flatMap((p) => p.settings).some((s) => s.id === 'mod/demo');
    expect(listed()).toBe(false);
    demo.on = true;
    expect(listed()).toBe(true);
  });
});

describe('the title and the game share the screen', () => {
  it('the title lists every setting; what is kept in the save is muted there with a reason', () => {
    const game = fakeEnv({ where: 'game' }).env;
    const title = fakeEnv({ where: 'title' }).env;
    expect(pages(title).map((p) => p.settings.map((s) => s.id))).toEqual(pages(game).map((p) => p.settings.map((s) => s.id)));
    const off = (env: SettingsEnv) => allSettings(env).filter((s) => s.disabled?.(env)).map((s) => s.id);
    expect(off(game)).toEqual([]);
    expect(off(title)).toEqual(['sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'cheats', 'photo']);
    // A muted setting does not step.
    const { env, taps } = fakeEnv({ where: 'title' });
    stepSetting(env, byId('frame'), 1);
    stepSetting(env, byId('textSpeed'), 1);
    expect(taps).toEqual(['step:0:1']);
  });
});

it("the options a save holds: its own, and nothing it lacks or that is not valid", () => {
  expect(savedOptions({ sound: 1, battleScene: 0, battleStyle: 1, buttonMode: 2, frame: 6 })).toEqual({ sound: 1, battleScene: 0, battleStyle: 1, buttonMode: 2, frame: 6 });
  expect(savedOptions({ sound: 7, frame: '3', battleStyle: 1, textSpeed: 2 })).toEqual({ battleStyle: 1 });
  expect(savedOptions(undefined)).toEqual({});
});

it('Options: a row pressed as another page opens under it is not on that page, and does nothing', () => {
  const { env, view, taps } = fakeEnv();
  const screen = new OptionsScreen({ where: 'game', settings: () => env, tap: env.tap, buttonMode: () => 0 });
  const tap = (id: string) => screen.input({ held: [], pressed: [], touch: null, tap: `settings:${id}` }, view);
  tap('page:0');
  tap('value:buttonMode:2');
  expect(taps).toEqual(['value:4:2']);
  tap('page:4');
  const before = screen.key(view);
  tap('value:buttonMode:1');
  tap('row:12');
  expect(taps).toEqual(['value:4:2']);
  expect(screen.key(view)).toBe(before);
});

describe('the data actions', () => {
  it('the demo (no imported ROM) has one game data row: the way to the ROM page', async () => {
    const { env, calls } = fakeEnv({ rom: false, demo: true });
    expect(pages(env).find((p) => p.section.id === 'data')!.settings.map((s) => s.id)).toEqual(['exportSave', 'exportCart', 'importSave', 'earlierSave', 'suspend', 'ownGame', ...MOD_ROWS]);
    expect([byId('ownGame').label(env), byId('ownGame').values(env)]).toEqual(['YOUR GAME', ['ROM PAGE']]);
    await byId('ownGame').run!(env);
    expect(calls).toEqual(['leave']);
  });

  it('Import save shows what a cartridge save holds and takes the answer', async () => {
    const { env, calls, answers } = fakeEnv();
    const facts = { rows: [['Name', 'Ari']] as [string, string][], lists: [{ title: 'Not brought over', items: ['2 photos'] }] };
    env.data.importSave = async (ask, sheet) => ((await sheet('Cartridge save', '', ['Use this save'], facts)) !== null && (await ask({ title: 'Replace?', yes: 'Replace', no: 'Keep it' })) ? 'Loaded.' : '');
    answers.push(null);
    expect(await byId('importSave').run!(env)).toBe('');
    expect(await byId('importSave').run!(env)).toBe('Loaded.');
    expect(calls).toEqual(['facts 1 2 photos', 'choose Cartridge save: Use this save', 'facts 1 2 photos', 'choose Cartridge save: Use this save', 'ask: Replace?']);
  });

  it('Import save shows why a file cannot be used on a sheet, not in the help line', async () => {
    const { env, calls } = fakeEnv();
    env.data.importSave = async () => {
      throw new Error('This save is damaged.');
    };
    expect(await byId('importSave').run!(env)).toBe('');
    expect(calls).toEqual(['choose Save not imported: OK']);
    // No file was picked: the browser's refusal is said as every other row's.
    env.data.importSave = async () => {
      throw new DialogRefused('Press Enter.');
    };
    await expect(byId('importSave').run!(env)).rejects.toThrow('Press Enter.');
    expect(calls).toHaveLength(1);
  });

  it('each row runs its action; the add-on row adds or removes by what is imported', async () => {
    const { env, calls, app } = fakeEnv();
    for (const id of ['exportSave', 'exportCart', 'importSave', 'reimport', 'deleteRom']) await byId(id).run!(env);
    expect(calls).toEqual(['export', 'cart', 'import', 'reimport', 'remove']);
    const addon = byId('addon');
    expect(addon.values(env)).toEqual(['REMOVE']);
    // Whether Johto is on with it: a player who has it off is told where to turn it on.
    expect(addon.description(env)).toContain('Turn on Johto under Extra adventures');
    env.data.mods.list().push({ id: 'johto', name: 'Johto', version: '1.0.0', source: 'bundled', on: true, needs: [] });
    expect(addon.description(env)).toContain('Johto is on');
    env.data.mods.list().pop();
    await addon.run!(env);
    app.addon = null;
    expect(addon.values(env)).toEqual(['ADD']);
    await addon.run!(env);
    expect(calls.slice(5)).toEqual([expect.stringMatching(/^ask: Remove your Johto ROM\?/), 'removeAddon', 'addAddon']);
  });

  it('KEPT ROM says how large it is and deletes it after its question; without one it is listed, off, with why', async () => {
    const { env, calls, app } = fakeEnv();
    const row = byId('keptRom');
    expect(row.description(env)).toContain('105.0 MB');
    expect(row.disabled!(env)).toBeNull();
    expect(said(row.confirm!(env)!)).toMatch(/^Delete the kept ROM\? .* Your game and your saves stay/);
    await row.run!(env);
    expect(calls).toEqual(['forgetRom']);
    app.keptRom = null;
    expect(row.disabled!(env)).toMatch(/No ROM is kept/);
  });

  it("the kept HeartGold ROM has a row of its own, for a player who added HeartGold; without the add-on, ADD imports it", async () => {
    const { env, calls, app } = fakeEnv();
    const row = byId('keptHeartGold');
    expect(row.description(env)).toContain('120.8 MB');
    expect(said(row.confirm!(env)!)).toMatch(/^Delete the kept Johto ROM\? .* Your game and your saves stay/);
    await row.run!(env);
    expect(calls).toEqual(['forgetHeartGold']);
    app.addon = null;
    expect(byId('addon').description(env)).toMatch(/still has your Johto ROM/);
    expect(row.available!(env)).toBe(true);
    app.keptHeartGold = null;
    expect(row.available!(env)).toBe(false);
    expect(byId('addon').description(env)).toMatch(/^Adds HeartGold or SoulSilver/);
    // Added before it was kept.
    app.addon = 'HeartGold';
    expect([row.available!(env), row.disabled!(env)]).toEqual([true, expect.stringMatching(/None is kept/)]);
  });

  it('the destructive ones ask first; a mod flips by what is on', async () => {
    const { env, calls } = fakeEnv();
    expect(said(byId('deleteRom').confirm!(env)!)).toMatch(/^Delete the imported game\? .* and every kept ROM .* Your saves are kept/);
    expect(byId('exportSave').confirm).toBeUndefined();
    // A mod that comes with OpenSinnoh is a switch: a step of it does nothing on its own, its run asks first.
    const mod = byId('mod/demo');
    expect([mod.kind, mod.values(env), mod.get(env), mod.state]).toEqual(['toggle', ['ON', 'OFF'], 1, undefined]);
    stepSetting(env, mod, 1);
    expect(calls).toEqual([]);
    await mod.run!(env);
    expect(calls).toEqual([expect.stringMatching(/^ask: Turn this mod on\? The game restarts/), 'mod demo true']);
  });

  it('Remove your Johto ROM? says what goes for this player, and that a save that uses it waits', async () => {
    const { env, calls, answers, app } = fakeEnv();
    const asked = async (holds: typeof app.holds) => {
      app.holds = holds;
      answers.push(false);
      expect(await byId('addon').run!(env)).toBe('');
      return calls.splice(0);
    };
    const goes = 'ask: Remove your Johto ROM? It and what was made from it are deleted from this browser, and with them most followers and the looks of Ethan and Lyra.';
    expect(await asked({ mods: [], save: null })).toEqual([`${goes} Your saves are kept.`]);
    expect(await asked({ mods: ['Johto'], save: { place: 'Johto' } })).toEqual([`${goes} Johto turns off until you add it again. Your saves are kept. Your save is in Johto. You cannot continue it until you add it again.`]);
    expect(await asked({ mods: ['Johto', 'A mod'], save: { uses: 'Kong in your party' } })).toEqual([`${goes} Johto and A mod turn off until you add it again. Your saves are kept. Your save uses your Johto ROM (Kong in your party). You cannot continue it until you add it again.`]);
  });

  it('what comes with OpenSinnoh stands apart, in one order, each with what it is on its row; the group says they go together', () => {
    const { env } = fakeEnv();
    const mods = env.data.mods.list();
    const hgss = { id: 'hgss', range: '^1.0.0', have: null };
    mods.splice(0, 1, ...['johto', 'aurora-isle', 'fogbound-valley'].map((id, i): ModRow => ({ id, name: id, version: '1.0.0', source: 'bundled', on: i === 0, needs: id === 'aurora-isle' ? [] : [hgss] })));
    const groups = grouped(pages(env).find((p) => p.section.id === 'data')!.settings);
    const ours = groups.find((g) => g.label === 'Extra adventures')!;
    expect(ours.note).toBe('They come with OpenSinnoh, and all of them can be on together.');
    expect(ours.settings.map((s) => [s.id, s.kind, s.state])).toEqual([['mod/aurora-isle', 'toggle', undefined], ['mod/fogbound-valley', 'toggle', undefined], ['mod/johto', 'toggle', undefined]]);
    // Without HeartGold too: what it is stays on the row, how to add the ROM is its help.
    const johto = ours.settings[2]!;
    expect(johto.told!(env)).toMatch(/^The Johto region.* After the Hall of Fame.* Canalave City's dock\. Needs your HeartGold or SoulSilver ROM\.$/);
    expect(johto.disabled!(env)).toContain('Add it under Data › Johto ROM.');
    expect([groups.at(-1)!.label, groups.at(-1)!.note, groups.at(-1)!.settings.map((s) => [s.id, s.told])]).toEqual(['Mods', '', [['installMod', undefined], ['installModFolder', undefined], ['mod/folk', undefined]]]);
  });

  it('installs a mod from a .zip or a folder; each mod says what it is; an installed one opens a sheet to turn it on or off, or remove it', async () => {
    const { env, calls, answers } = fakeEnv();
    await byId('installMod').run!(env);
    await byId('installModFolder').run!(env);
    expect(calls.splice(0)).toEqual(['install zip', 'install folder']);
    expect(byId('mod/demo').label(env)).toBe('Demo');
    expect(byId('mod/demo').description(env)).toBe('Version 0.1.0. What you did in it stays in your save while it is off.');
    expect(byId('mod/folk').description(env)).toBe('Installed by you. Version 1.2.0.');
    const folk = byId('mod/folk');
    expect([folk.kind, folk.label(env), folk.state!(env), folk.values(env)]).toEqual(['action', 'Lantern folk', 'OFF', ['MANAGE']]);
    // TURN ON, after its question.
    await folk.run!(env);
    expect(calls.splice(0)).toEqual(['choose Lantern folk: TURN ON, REMOVE (danger)', expect.stringMatching(/^ask: Turn this mod on\?/), 'mod folk true']);
    // REMOVE, after its question (a danger YES); declined, nothing happens.
    answers.push(1, false);
    expect(await folk.run!(env)).toBe('');
    answers.push(1);
    await folk.run!(env);
    expect(calls.splice(0)).toEqual([
      'choose Lantern folk: TURN ON, REMOVE (danger)',
      'ask (danger): Remove Lantern folk? It is deleted from this browser.',
      'choose Lantern folk: TURN ON, REMOVE (danger)',
      'ask (danger): Remove Lantern folk? It is deleted from this browser.',
      'remove folk',
    ]);
    // The sheet closed: nothing.
    answers.push(null);
    expect(await folk.run!(env)).toBe('');
    expect(calls.splice(0)).toEqual(['choose Lantern folk: TURN ON, REMOVE (danger)']);
  });

  it('with two installed mods on, their rows say the order and their sheets move them; the sheet says what both change', async () => {
    const { env, calls, answers } = fakeEnv();
    const [demo, folk] = env.data.mods.list() as [ModRow, ModRow];
    demo.source = 'installed';
    Object.assign(demo, { on: true, order: { at: 1, of: 2, up: false, down: true }, also: ['It changes some of the same things as Lantern folk: 1 map.'] });
    Object.assign(folk, { on: true, order: { at: 2, of: 2, up: true, down: false }, also: [] });
    let text = '';
    const { choose } = env;
    env.choose = (title, t, ...rest) => ((text = t), choose(title, t, ...rest));
    const row = (id: string) => allSettings(env).find((s) => s.id === id)!;
    expect([row('mod/demo'), row('mod/folk')].map((r) => [r.kind, r.state!(env), r.values(env)])).toEqual([['action', 'ON, 1 OF 2', ['MANAGE']], ['action', 'ON, 2 OF 2', ['MANAGE']]]);
    answers.push(1);
    await row('mod/demo').run!(env);
    expect(text).toMatch(/ It loads 1 of 2: where mods change the same thing, the lower one in the list wins\. It changes some of the same things as Lantern folk: 1 map\.$/);
    answers.push(1);
    await row('mod/folk').run!(env);
    expect(calls).toEqual(['choose Demo: TURN OFF, MOVE DOWN, REMOVE (danger)', expect.stringMatching(/^ask: Move this mod\? The game restarts/), 'move demo down', 'choose Lantern folk: TURN OFF, MOVE UP, REMOVE (danger)', expect.stringMatching(/^ask: Move/), 'move folk up']);
    demo.order!.down = false;
    await row('mod/demo').run!(env);
    expect(text).toContain('Its place is set by the mods themselves.');
    // One alone among the player's own has no order; what it and one of ours both change is still said.
    delete demo.order;
    expect(row('mod/demo').state!(env)).toBe('ON');
    await row('mod/demo').run!(env);
    expect(text).toBe('Installed by you. Version 0.1.0 by OpenSinnoh. A demo. It changes some of the same things as Lantern folk: 1 map.');
  });

  it('removing a mod that is off says when a save was made with it', async () => {
    const { env, calls, answers } = fakeEnv();
    for (saved of ['save', 'earlier'] as const) {
      answers.push(1, false);
      expect(await byId('mod/folk').run!(env)).toBe('');
    }
    saved = null;
    expect(calls.filter((c) => c.startsWith('ask'))).toEqual([expect.stringMatching(/^ask \(danger\): Remove Lantern folk\? Your save was made with it, .* What you did in it cannot be played without the mod\.$/), expect.stringMatching(/^ask \(danger\): Remove Lantern folk\? Your earlier save was made/)]);
  });

  it('at the title a mod is turned on, off or removed for the next start, and the question says the save stays; dev packs keep theirs', async () => {
    const t = fakeEnv({ where: 'title' });
    const [demo, folk] = [byId('mod/demo'), byId('mod/folk')];
    expect([demo.disabled!(t.env), folk.disabled!(t.env)]).toEqual([null, null]);
    await demo.run!(t.env);
    for (const m of t.env.data.mods.list()) m.on = true;
    await folk.run!(t.env);
    t.answers.push(1);
    await folk.run!(t.env);
    expect(t.calls).toEqual([
      expect.stringMatching(/^ask: Turn this mod on\? OpenSinnoh opens again with it\. Your save is not changed\./),
      'mod demo true',
      'choose Lantern folk: TURN OFF, REMOVE (danger)',
      expect.stringMatching(/^ask: Turn this mod off\? .* Your save is not changed: CONTINUE asks you/),
      'mod folk false',
      'choose Lantern folk: TURN OFF, REMOVE (danger)',
      expect.stringMatching(/^ask \(danger\): Remove Lantern folk\? .* as it is on, .* CONTINUE asks you/),
      'remove folk',
    ]);
    // Dev packs: the page's address names the mods. One that is off can still be removed.
    t.env.data.mods.atTitle = false;
    expect([demo.disabled!(t.env), folk.disabled!(t.env)]).toEqual([expect.stringMatching(/open Options in a game/), expect.stringMatching(/open Options in a game/)]);
    t.env.data.mods.list()[1]!.on = false;
    expect(folk.disabled!(t.env)).toBeNull();
    t.calls.length = 0;
    t.answers.push(0);
    await folk.run!(t.env);
    expect(t.calls).toEqual(['choose Lantern folk: REMOVE (danger)', 'ask (danger): Remove Lantern folk? It is deleted from this browser.', 'remove folk']);
  });

  it('EARLIER SAVE is listed once there is one, and asks before it puts it back', async () => {
    const { env, calls } = fakeEnv();
    const row = allSettings(env).find((s) => s.id === 'earlierSave')!;
    expect(row.description(env)).toBe("Ari's save of 24 Dec 2026, 14:05, kept\nwhen another took its place. With Demo.");
    expect(said(row.confirm!(env)!)).toMatch(/^Go back to Ari's save\? It is of 24 Dec 2026, 14:05, with Demo on\. .* The save you have now is kept as an earlier save\. Progress since your last save is lost\.$/);
    await row.run!(env);
    expect(calls).toEqual(['restore']);
    // A row for each, in the list's order; one that cannot be read has its own words.
    env.data.earlier = [...env.data.earlier, { save: null, restore: async () => (calls.push('restore 2'), 'Restarting…') }];
    const rows = () => allSettings(env).filter((s) => s.id.startsWith('earlierSave'));
    expect(rows().map((s) => [s.id, s.label(env)])).toEqual([['earlierSave', 'EARLIER SAVE'], ['earlierSave/2', 'EARLIER SAVE 2']]);
    expect(rows()[1]!.description(env)).toBe('A save that could not be read, kept\nas it was.');
    expect(said(rows()[1]!.confirm!(env)!)).toMatch(/^Go back to the unreadable save\? .* Progress since your last save is lost\.$/);
    await rows()[1]!.run!(env);
    expect(calls).toEqual(['restore', 'restore 2']);
    env.data.earlier = [];
    expect(rows()).toEqual([]);
  });

  it('a mod that needs an add-on this game lacks is muted and says how to add it; an installed one can only be removed', async () => {
    const { env, calls } = fakeEnv();
    const hgss = { id: 'hgss', range: '^1.0.0', have: null };
    for (const m of env.data.mods.list()) m.needs = [hgss];
    const row = (id: string) => allSettings(env).find((s) => s.id === id)!;
    const needs = 'Needs your HeartGold or SoulSilver ROM.\nAdd it under Data › Johto ROM.';
    // A bundled one does nothing: the row is off, with the reason.
    expect(row('mod/demo').disabled!(env)).toBe(needs);
    // An installed one looks muted with the reason, and its sheet only removes it.
    const folk = row('mod/folk');
    expect([folk.disabled!(env), folk.muted!(env)]).toEqual([null, needs]);
    await folk.run!(env);
    expect(calls.splice(0)).toEqual(['choose Lantern folk: REMOVE (danger)', 'ask (danger): Remove Lantern folk? It is deleted from this browser.', 'remove folk']);
    // At another version: which one it needs, and which this game has.
    env.data.mods.list()[0]!.needs = [{ id: 'hgss', range: '^2.0.0', have: '1.0.0' }];
    expect(row('mod/demo').disabled!(env)).toBe('Needs HeartGold or SoulSilver ^2.0.0 (this one\nis 1.0.0): look for a newer mod version.');
    // Without needs, as before.
    for (const m of env.data.mods.list()) m.needs = [];
    expect([row('mod/demo').disabled!(env), row('mod/folk').muted!(env)]).toEqual([null, null]);
  });

  it('a mod that is not for players has no row', () => {
    const { env } = fakeEnv();
    const demo = env.data.mods.list()[0]!;
    demo.hidden = true;
    expect(allSettings(env).find((s) => s.id === 'mod/demo')!.available(env)).toBe(false);
    delete demo.hidden;
    expect(allSettings(env).find((s) => s.id === 'mod/demo')!.available(env)).toBe(true);
  });

  it('an action only runs on A: stepping does nothing', () => {
    const { env, calls } = fakeEnv();
    stepSetting(env, byId('exportSave'), 1);
    expect(calls).toEqual([]);
  });
});

describe('the visual style', () => {
  it('is the DS look by default, and Cinematic on a phone says it is heavier', () => {
    const { env, app } = fakeEnv();
    const style = allSettings(env).find((s) => s.id === 'visualStyle')!;
    const camera = allSettings(env).find((s) => s.id === 'angledCamera')!;
    expect(style.values(env)[style.get(env)]).toBe('DS');
    expect(camera.get(env)).toBe(1);
    style.set(env, 2);
    camera.set(env, 0);
    expect(app.visuals).toEqual({ style: 'cinematic', angledCamera: true, roomCamera: false });
    expect(style.description(env)).toMatch(/Heavier/);
  });
});
