/**
 * The Cheats page (Options › Game › Cheats): its rows as settings (settings.ts), which the Options screen draws in place of
 * its sections (options-screen.ts), and the picker that puts an item in the bag. A change goes to the game as a `cheat:`
 * tap of the OPTIONS app (contracts `CheatTap`), so a recording has it.
 */
import { canGiveItem, cheatItem, CHEAT_ITEMS_MAX, cheatsNow, cheatsPaused, cheatTapId, itemCount, MONEY_MAX, newGameRecord, type CheatSwitch, type GameState, type Item, type Registries } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import { lastCenterCheck } from '@opensinnoh/game';
import { backButton, button, footer, h, icon, pick, rail, scrolls, textInput, titleTab, type IconName } from '@opensinnoh/ui';
import { S, wordsLanguage } from '../strings/index.ts';
import type { DrawContext } from './apps.ts';
import { action, onOff, type Setting, type SettingsEnv } from './settings.ts';
import './cheats.css';

const number = (n: number) => n.toLocaleString(wordsLanguage());
const now = (env: SettingsEnv) => env.cheats!.state();

/** Why a row of the page does nothing now, or null. */
const off = (env: SettingsEnv): string | null => (cheatsPaused(now(env)) ? S.cheats.paused : now(env).cheats?.on ? null : S.cheats.turnOnFirst);

function cheatSwitch(key: CheatSwitch, group: 'cheatField' | 'cheatBattle', label: () => string, description: () => string): Setting {
  return {
    id: `cheat/${key}`,
    section: 'game',
    group,
    kind: 'toggle',
    storage: 'save',
    available: () => true,
    label,
    description,
    values: onOff,
    get: (env) => (now(env).cheats?.[key] ? 0 : 1),
    set: (env, v) => {
      // Someone in a wall is told how to get out before the way back in is gone.
      env.say(key === 'walls' && v === 1 && env.cheats!.inWall() ? S.cheats.inWall : '');
      env.tap(cheatTapId({ do: 'set', key, on: v === 0 }));
    },
    disabled: off,
  };
}

const EXP = [1, 2, 4] as const;

const cheatAction = (id: string, label: () => string, words: () => string, description: () => string, run: NonNullable<Setting['run']>, extra: Partial<Setting> = {}): Setting =>
  action(`cheat/${id}`, label, words, description, run, { section: 'game', group: 'cheatNow', disabled: off, ...extra });

/** The main switch: the first time, a sheet asks about a backup, and a copy of the last save is kept either way. */
async function turnOn(env: SettingsEnv): Promise<string> {
  const cheats = env.cheats!;
  let said = S.cheats.started;
  if (!now(env).cheats) {
    const saved = await cheats.lastSave();
    const actions = saved ? [{ label: S.cheats.startBackup }, { label: S.cheats.startOnly }] : [{ label: S.cheats.startOnly }];
    const picked = await env.choose(S.cheats.startTitle, saved ? S.cheats.startText : S.cheats.startNoSave, actions, { icon: 'cheat' });
    if (picked === null) return '';
    if (saved) {
      const download = picked === 0;
      if (download) await env.data.exportSave();
      const kept = await cheats.keepSave();
      said = download ? S.cheats.startedBackup : kept ? S.cheats.startedKept : S.cheats.startedNoRoom;
    }
  }
  env.tap('cheat:on');
  return said;
}

const MAIN: Setting = {
  id: 'cheat/on',
  section: 'game',
  kind: 'toggle',
  storage: 'save',
  available: () => true,
  label: () => S.cheats.row,
  description: (env) => (now(env).cheats?.on ? S.cheats.mainOn : now(env).cheats ? S.cheats.mainAgain : S.cheats.mainOff),
  values: onOff,
  get: (env) => (now(env).cheats?.on ? 0 : 1),
  set: () => {},
  run: async (env) => {
    if (!now(env).cheats?.on) return turnOn(env);
    env.tap('cheat:off');
    return env.cheats!.inWall() ? S.cheats.inWall : '';
  },
  disabled: (env) => (cheatsPaused(now(env)) ? S.cheats.paused : null),
};

/** The page's rows: the main switch, which stands where Options has its tabs, and the cheats under their headings. */
export const CHEAT_SETTINGS: readonly Setting[] = [
  MAIN,
  cheatSwitch('walls', 'cheatField', () => S.cheats.walls, () => S.cheats.wallsText),
  cheatSwitch('noWild', 'cheatField', () => S.cheats.noWild, () => S.cheats.noWildText),
  cheatSwitch('catch', 'cheatBattle', () => S.cheats.catch, () => S.cheats.catchText),
  cheatSwitch('shiny', 'cheatBattle', () => S.cheats.shiny, () => S.cheats.shinyText),
  {
    id: 'cheat/exp',
    section: 'game',
    group: 'cheatBattle',
    kind: 'choice',
    storage: 'save',
    available: () => true,
    label: () => S.cheats.exp,
    description: () => S.cheats.expText,
    values: () => EXP.map((n) => `${n}x`),
    get: (env) => EXP.indexOf(now(env).cheats?.exp ?? 1),
    set: (env, v) => env.tap(cheatTapId({ do: 'exp', times: EXP[v]! })),
    disabled: off,
  },
  cheatAction('heal', () => S.cheats.heal, () => S.cheats.healButton, () => S.cheats.healText, async (env) => {
    env.tap('cheat:heal');
    return S.cheats.healed;
  }),
  cheatAction('money', () => S.cheats.money, () => S.cheats.moneyButton, () => S.cheats.moneyText(number(MONEY_MAX)), addMoney, { state: (env) => number(now(env).money) }),
  cheatAction('items', () => S.cheats.items, () => S.cheats.itemsButton, () => S.cheats.itemsText, async (env) => {
    env.goTo('items');
    return '';
  }),
  cheatAction('center', () => S.cheats.center, () => S.cheats.centerButton, () => S.cheats.centerText, async (env) => {
    env.tap('cheat:center');
    return '';
  }, {
    confirm: () => S.cheats.centerAsk,
    disabled: (env) => {
      const no = off(env);
      if (no) return no;
      const { state, registries } = env.cheats!;
      const why = lastCenterCheck(registries(), state());
      return why === 'partner' ? S.cheats.centerPartner : why === 'location' ? S.cheats.centerLocation : null;
    },
  }),
];

async function addMoney(env: SettingsEnv): Promise<string> {
  const { money } = now(env);
  if (money >= MONEY_MAX) return S.cheats.moneyFull;
  const amounts = [10_000, 100_000, MONEY_MAX];
  const picked = await env.choose(S.cheats.moneyTitle, S.cheats.moneyAsk(number(money), number(MONEY_MAX)), [{ label: number(amounts[0]!) }, { label: number(amounts[1]!) }, { label: S.cheats.moneyFill }], { icon: 'coin' });
  if (picked === null) return '';
  env.tap(cheatTapId({ do: 'money', amount: amounts[picked]! }));
  return S.cheats.moneyNow(number(Math.min(MONEY_MAX, now(env).money + amounts[picked]!)));
}

/** The names of the cheats that work now, for the line a game opens with; empty for none. */
export function cheatNames(state: GameState): string[] {
  const c = cheatsNow(state);
  if (!c) return [];
  return [c.walls && S.cheats.walls, c.noWild && S.cheats.noWild, c.catch && S.cheats.catch, c.shiny && S.cheats.shiny, c.exp && S.cheats.expTimes(c.exp)].filter((n) => typeof n === 'string');
}

/** What most players come for, in this order; those the game does not have are left out. */
const POPULAR = ['RARE_CANDY', 'MASTER_BALL', 'ULTRA_BALL', 'FULL_RESTORE', 'MAX_REVIVE', 'MAX_ELIXIR', 'PP_MAX', 'MAX_REPEL', 'ESCAPE_ROPE', 'EXP_SHARE', 'LUCKY_EGG', 'LEFTOVERS', 'HEART_SCALE', 'NUGGET', 'FIRE_STONE', 'WATER_STONE', 'THUNDERSTONE', 'LEAF_STONE', 'MOON_STONE', 'SUN_STONE', 'SHINY_STONE', 'DUSK_STONE', 'DAWN_STONE'];
const POCKET_ICONS: Record<string, IconName> = { items: 'bag', medicine: 'heart', balls: 'ball', tmhms: 'disc', berries: 'berry', battle_items: 'spark' };
const AMOUNTS = [1, 5, 10, CHEAT_ITEMS_MAX];

interface Pocket {
  label: string;
  icon: IconName;
  items: readonly Item[];
}
const shelves = new WeakMap<Registries, readonly Pocket[]>();
/** The picker's pockets: the popular items, then the bag's with what may be given (a mod's items stand in theirs). */
function pocketsOf(registries: Registries): readonly Pocket[] {
  let all = shelves.get(registries);
  if (!all) {
    const items = [...registries.items.values()].filter(cheatItem).sort((a, b) => (a.sourceIndex ?? Infinity) - (b.sourceIndex ?? Infinity) || 0);
    const popular = POPULAR.flatMap((name) => items.filter((i) => i.id.endsWith(`:ITEM_${name}`)));
    all = [
      { label: S.cheats.popular, icon: 'cheat' as const, items: popular },
      ...newGameRecord(registries).pockets.map((p) => ({ label: S.cheats.pocket[p.name] ?? p.name, icon: POCKET_ICONS[p.name] ?? ('bag' as const), items: items.filter((i) => i.pocket === p.name) })),
    ].filter((p) => p.items.length);
    shelves.set(registries, all);
  }
  return all;
}
/** A name as the search compares it: without case and accents ("poke" finds Poké Ball). */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * "Get an item": a pocket's items or those a search finds, and the one under the cursor with how many to get. Up and down
 * walk the items, L and R turn the pockets, left and right change how many, A gets them. It stays on the page while it
 * is used (the search field keeps its focus); only its parts are drawn again.
 */
export class ItemPicker {
  private pocket = 0;
  private cursor = 0;
  private amount = 0;
  private query = '';
  private said = '';
  private page: { root: HTMLElement; for: string; parts: { rail: HTMLElement; list: HTMLElement; one: HTMLElement; said: HTMLElement | null } } | null = null;
  private drawnList = '';

  /** Opens at the popular items; how many stays as it was. */
  open(): void {
    this.pocket = this.cursor = 0;
    this.query = this.said = '';
    this.page = null;
  }

  private items(env: SettingsEnv): readonly Item[] {
    const pockets = pocketsOf(env.cheats!.registries());
    const q = plain(this.query.trim());
    return q ? [...new Set(pockets.slice(1).flatMap((p) => p.items))].filter((i) => plain(i.name).includes(q)) : pockets[this.pocket]!.items;
  }

  key(env: SettingsEnv): string {
    const item = this.items(env)[this.cursor];
    return JSON.stringify([this.pocket, this.cursor, this.amount, this.query, this.said, item && itemCount(now(env), item.id)]);
  }

  /** `repeat`: a held direction's. */
  button(env: SettingsEnv, b: Button, repeat: boolean): void {
    const n = this.items(env).length;
    if (b === 'up' || b === 'down') {
      if (n) this.to(repeat ? Math.max(0, Math.min(n - 1, this.cursor + (b === 'up' ? -1 : 1))) : (this.cursor + (b === 'up' ? n - 1 : 1)) % n);
    } else if (b === 'left' || b === 'right') this.count(Math.max(0, Math.min(AMOUNTS.length - 1, this.amount + (b === 'left' ? -1 : 1))));
    else if (b === 'l' || b === 'r') {
      const pockets = pocketsOf(env.cheats!.registries()).length;
      this.turn((this.pocket + (b === 'l' ? pockets - 1 : 1)) % pockets);
    } else if (b === 'a') this.get(env);
  }

  /** A `settings:items:` tap: `pocket:<i>`, `item:<i>`, `amount:<i>`, `get:0`. */
  tap(env: SettingsEnv, what: string, i: number): void {
    if (what === 'pocket') this.turn(i);
    else if (what === 'item') this.to(Math.min(i, this.items(env).length - 1));
    else if (what === 'amount') this.count(i);
    else if (what === 'get') this.get(env);
    else throw new Error(`ui: unknown item picker tap ${what}`);
  }

  private to(cursor: number): void {
    this.cursor = cursor;
    this.said = '';
  }
  private count(amount: number): void {
    this.amount = amount;
    this.said = '';
  }
  private turn(pocket: number): void {
    this.pocket = pocket;
    this.query = '';
    this.to(0);
  }

  private get(env: SettingsEnv): void {
    const item = this.items(env)[this.cursor];
    if (!item) return;
    const count = AMOUNTS[this.amount]!;
    const fits = (n: number) => canGiveItem(now(env), env.cheats!.registries(), item.id, n);
    if (!fits(count)) {
      let room = count - 1;
      while (room > 0 && !fits(room)) room--;
      this.said = S.cheats.full(room);
      return;
    }
    env.tap(cheatTapId({ do: 'item', item: item.id, count }));
    this.said = S.cheats.got(count, item.name);
  }

  /** The screen, the one on the page when it can stay. */
  draw(d: DrawContext, env: SettingsEnv, phone: boolean): HTMLElement {
    const registries = env.cheats!.registries();
    const pockets = pocketsOf(registries);
    const drawnFor = JSON.stringify([phone, d.scale, d.unit, d.frame, devicePixelRatio]);
    if (!this.page?.root.isConnected || this.page.for !== drawnFor) this.build(d, phone, drawnFor, pockets);
    const { rail: tabs, list, one, said } = this.page!.parts;
    const items = this.items(env);
    const input = this.page!.root.querySelector('input')!;
    if (input.value !== this.query) input.value = this.query;

    // A search is in every pocket.
    for (const [i, t] of [...tabs.children].entries()) {
      const on = i === this.pocket && !this.query.trim();
      t.setAttribute('aria-selected', String(on));
      (t as HTMLElement).tabIndex = i === this.pocket ? 0 : -1;
    }
    const drawnList = JSON.stringify([this.pocket, this.query]);
    if (this.drawnList !== drawnList) {
      this.drawnList = drawnList;
      list.replaceChildren(...(items.length ? items.map((item, i) => itemRow(d, item, i, itemCount(now(env), item.id))) : [h('p', 'cheats-nothing', S.cheats.nothing)]));
      list.scrollTop = 0;
    }
    const item = items[this.cursor];
    const have = item ? itemCount(now(env), item.id) : 0;
    for (const [i, r] of [...list.querySelectorAll<HTMLElement>('.os-item')].entries()) {
      const on = i === this.cursor;
      r.classList.toggle('is-cursor', on);
      if (on) {
        r.setAttribute('aria-current', 'true');
        r.querySelector('.cheats-have')!.textContent = have ? number(have) : '';
      } else r.removeAttribute('aria-current');
    }
    if (said) said.textContent = this.said;
    one.hidden = !item;
    if (item) {
      const [words, count] = [one.querySelector<HTMLElement>('.have')!, one.querySelector<HTMLElement>('.count')!];
      if (one.dataset.item !== item.id) {
        one.dataset.item = item.id;
        one.querySelector('.cheats-pic')!.replaceChildren(d.art.itemPicture(item.id, phone ? 1 : 3));
        one.querySelector('.lab')!.textContent = item.name;
        one.querySelector('.about')!.textContent = registries.texts.get(item.description)!.text.replace(/\s*\n\s*/g, ' ');
      }
      // A phone has no line beside Back: the result stands where the count was.
      words.textContent = (phone && this.said) || S.cheats.have(number(have));
      for (const [i, b] of [...count.querySelectorAll<HTMLElement>('.os-pick button')].entries()) {
        b.classList.toggle('on', i === this.amount);
        b.setAttribute('aria-pressed', String(i === this.amount));
      }
      one.querySelector('.cheats-get')!.textContent = S.cheats.get(AMOUNTS[this.amount]!);
    }
    return this.page!.root;
  }

  private build(d: DrawContext, phone: boolean, drawnFor: string, pockets: readonly Pocket[]): void {
    const root = h('div', 'os os-screen os-options');
    root.setAttribute('aria-label', S.cheats.itemsTitle);
    if (phone) root.dataset.layout = 'phone';
    const panel = h('section', 'os-win os-panel cheats-items');
    root.append(panel);

    const find = textInput({ label: S.cheats.find, placeholder: S.cheats.find, value: this.query });
    find.querySelector('label')!.className = 'os-sr';
    const input = find.querySelector('input')!;
    input.type = 'search';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.enterKeyHint = 'search';
    input.dataset.focus = 'items:find';
    input.addEventListener('input', () => {
      this.query = input.value;
      this.to(0);
    });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || !['Enter', 'ArrowDown', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Escape' && this.query) {
        this.query = '';
        this.to(0);
      } else {
        const to = panel.querySelector<HTMLElement>('.cheats-list .is-cursor');
        if (to) to.focus();
        else input.blur();
      }
    });

    const tabs = rail([...pockets], this.pocket, { label: S.cheats.pockets, onPick: (i) => d.tap(`settings:items:pocket:${i}`) });
    [...tabs.children].forEach((t, i) => ((t as HTMLElement).dataset.tap = `settings:items:pocket:${i}`));
    const list = scrolls(h('div', 'cheats-list os-list'));
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', S.cheats.items);

    const amounts = pick(AMOUNTS.map(String), this.amount, { label: S.cheats.howMany, keyboard: false, onPick: (i) => d.tap(`settings:items:amount:${i}`) });
    [...amounts.querySelectorAll('button')].forEach((b, i) => (b.dataset.tap = `settings:items:amount:${i}`));
    const get = button('', { variant: 'primary', onClick: () => d.tap('settings:items:get:0') });
    get.classList.add('cheats-get');
    get.dataset.tap = 'settings:items:get:0';
    const have = h('p', 'words have');
    const one = h('div', 'cheats-one', h('span', 'cheats-pic'), h('span', 'lab'), have, h('p', 'words about'), h('div', 'count', h('span', 'q', S.cheats.howMany), amounts), get);

    const back = backButton(() => d.tap('settings:back'));
    back.classList.add('options-close');
    back.dataset.tap = 'settings:back';
    const said = phone ? null : h('p', 'cheats-said');
    (said ?? have).setAttribute('aria-live', 'polite');
    panel.append(titleTab(S.cheats.itemsTitle, { icon: 'bag', tone: 'items' }), h('div', 'cheats-find', find), tabs, list, one, footer(back, said ?? undefined));
    this.drawnList = '';
    this.page = { root, for: drawnFor, parts: { rail: tabs, list, one, said } };
  }
}

function itemRow(d: DrawContext, item: Item, i: number, have: number): HTMLElement {
  const r = h('button', 'os-item', h('span', 'cur', icon('cursor')), d.art.itemIcon(item.id), h('span', 'lab', item.name), h('span', 'cheats-have', have ? number(have) : ''));
  r.type = 'button';
  r.dataset.tap = `settings:items:item:${i}`;
  r.addEventListener('click', () => d.tap(`settings:items:item:${i}`));
  return r;
}
