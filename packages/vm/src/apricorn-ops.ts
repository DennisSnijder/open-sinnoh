/**
 * HeartGold's Apricorns (pokeheartgold scrcmd_apricorn_tree.c, scrcmd_c.c; docs/research/johto-expansion.md J4): the
 * trees, the Apricorn Box and Kurt, who makes one kind of ball a day of the Apricorns he is given. The box's own screen
 * (touch) is asked here with the scripts' lists, in its words: which Apricorns, how many, and the check.
 */
import type { InputFrame } from '@opensinnoh/contracts';
import { TextPrinter, toPrintOps } from '@opensinnoh/text';
import { MENU_RESULT, ScriptMenu } from './menu.ts';
import { measureText } from './ops.ts';
import type { Handler, Runner, Thread } from './runner.ts';

/** The Apricorn Box's words (msg_0021), and a CANCEL (msg_0001). */
const TEXT = { bank: 21, which: 37, howMany: 38, check: 39 } as const;
const CANCEL = { bank: 1, entry: 0 } as const;
/** ApricornBox: at most 99 of each. */
const BOX_MAX = 99;
const LIST = { x: 1, y: 1 } as const;
const SE_CONFIRM = 1500;
const FADE_TICKS = 6;

export function apricornHandlers(r: Runner): Record<string, Handler> {
  const apricorns = () => {
    const t = r.tables().apricorns;
    if (!t) throw new Error(`apricorns: ${r.game.ns}'s tables have none`);
    return t;
  };
  const state = () => (r.state.apricorns ??= { box: apricorns().types.map(() => 0), picked: [], kurt: null });
  const box = () => r.state.apricorns?.box ?? [];
  const kurt = () => r.state.apricorns?.kurt ?? null;
  const itemOf = (type: number) => {
    const t = apricorns().types[type];
    if (!t) throw new Error(`apricorns: no type ${type}`);
    return r.registries.items.get(t.item)!;
  };
  /** The talked-to tree's number and its type. */
  const treeOf = (t: Thread) => {
    const tree = r.registries.zones.get(t.zone)?.events.objects.find((o) => o.localId === t.lastTalked)?.data[0];
    const type = tree === undefined ? undefined : apricorns().trees[tree];
    if (tree === undefined || type === undefined) throw new Error(`apricorns: object ${t.lastTalked ?? '(none)'} of ${t.zone} is no Apricorn tree`);
    return { tree, type };
  };
  const text = (bank: number, n: number) => r.textOf(r.bankText(bank, n));
  return {
    anim_apricorn_tree: (t, c, a) => {
      const { tree, type } = treeOf(t);
      const bears = !state().picked.includes(tree);
      r.setVar(t, r.ref(a[0], 'var'), bears ? 1 : 0);
      if (!bears) return 'continue';
      state().picked.push(tree);
      r.field.shakeApricornTree(t.lastTalked!, type);
      return r.pause(c, () => r.field.apricornTreeDone());
    },
    apricorn_tree_get_apricorn: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), treeOf(t).type), 'continue'),
    buffer_apricorn_name: (t, _c, a) => ((t.slots[r.val(t, a[0])] = itemOf(r.val(t, a[1])).name), 'continue'),
    give_apricorn_from_tree: (t, _c, a) => {
      const [type, count] = [r.val(t, a[0]), r.val(t, a[1])];
      const fits = state().box[type]! + count <= BOX_MAX;
      if (fits) state().box[type]! += count;
      r.setVar(t, r.ref(a[2], 'var'), fits ? 1 : 0);
      return 'continue';
    },
    get_total_apricorn_count: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), box().reduce((n, x) => n + x, 0)), 'continue'),
    // ScrCmd_735 and 737: how many balls Kurt has to give, and which.
    hg_cmd_735: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), kurt()?.count ?? 0), 'continue'),
    hg_cmd_737: (t, _c, a) => {
      const order = kurt();
      if (!order) throw new Error('apricorns: Kurt has no balls to give');
      r.setVar(t, r.ref(a[0], 'var'), r.registries.items.get(apricorns().types[order.type]!.ball)!.sourceIndex!);
      return 'continue';
    },
    clear_kurt_apricorn: () => ((state().kurt = null), 'continue'),
    // ScrCmd_739: the Apricorn Box, to give Kurt some of one kind (ApricornBox_LaunchApp, mode 2). B goes back. The
    // script opens it on a black screen, as an app: the field shows again while it asks.
    hg_cmd_739: (_t, c) => {
      const fade = (way: 'in' | 'out') => r.field.fade(way, FADE_TICKS, 'black');
      const say = (n: number, slots: string[] = []) => (r.ui.message = { printer: new TextPrinter(toPrintOps(text(TEXT.bank, n), slots), { speed: r.textSpeed(), canSpeedUp: true }) });
      const open = (entries: { text: string; index: number }[]) => {
        const list = new ScriptMenu(LIST, 0, true, TEXT.bank);
        for (const e of entries) list.add(e);
        list.add({ text: text(CANCEL.bank, CANCEL.entry), index: MENU_RESULT.cancel });
        list.show('list', (s) => measureText(r, s));
        return (r.ui.menu = list);
      };
      type Step = (input: InputFrame) => Step | true | null;
      const pick = (list: ScriptMenu, chosen: (n: number) => Step, back: () => Step | true): Step => (input) => {
        const tap = input.touch?.screen === 'main' && !r.lastTouch ? input.touch : null;
        const before = list.current;
        const n = list.step(input, tap);
        if (n !== null || list.current !== before) r.playFieldSe(SE_CONFIRM);
        if (n === null) return null;
        r.ui.menu = null;
        return n === MENU_RESULT.cancel ? back() : chosen(n);
      };
      const which = (): Step => {
        say(TEXT.which);
        const held = box().flatMap((count, type) => (count ? [{ text: `${itemOf(type).name} ×${count}`, index: type }] : []));
        return pick(open(held), howMany, () => {
          r.ui.message = null;
          return true;
        });
      };
      const howMany = (type: number): Step => {
        say(TEXT.howMany);
        return pick(open(Array.from({ length: box()[type]! }, (_, i) => ({ text: `×${i + 1}`, index: i + 1 }))), (count) => check(type, count), which);
      };
      const check = (type: number, count: number): Step => {
        say(TEXT.check, [itemOf(type).name, String(count)]);
        let asked: { cursor: 0 | 1 } | null = null;
        return (input) => {
          if (!r.ui.message!.printer.done) return null;
          if (!asked) {
            asked = r.ui.yesNo = { cursor: 0 };
            return null;
          }
          const before = asked.cursor;
          let yes: boolean | null = null;
          if (input.pressed.includes('a')) yes = asked.cursor === 0;
          else if (input.pressed.includes('b')) yes = false;
          else if (input.pressed.includes('up')) asked.cursor = 0;
          else if (input.pressed.includes('down')) asked.cursor = 1;
          if (yes !== null || asked.cursor !== before) r.playFieldSe(SE_CONFIRM);
          if (yes === null) return null;
          r.ui.yesNo = null;
          if (!yes) return howMany(type);
          state().box[type]! -= count;
          state().kurt = { type, count };
          r.ui.message = null;
          return true;
        };
      };
      fade('in');
      let step: Step | null = which();
      return r.pause(c, (input) => {
        if (!r.field.fadeDone()) return false;
        if (!step) return true;
        const next = step(input);
        if (next === true) fade('out');
        if (next) step = next === true ? null : next;
        return false;
      });
    },
  };
}
