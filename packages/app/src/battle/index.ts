/**
 * The battle in the app: the scene canvas over the field and the command card, both driven by the
 * running battle's `BattleView` (packages/battle owns all timing; this only draws). The encounter
 * transition cuts up the field view; then, on big landscape views, the battle is a framed window over the
 * dimmed field (which keeps being drawn, frozen); elsewhere the scene fills the view and the field is not
 * drawn under it, and after the battle the field comes back out of black.
 */
import { isShiny, type Id } from '@opensinnoh/core';
import { baseNs, inHgssLook, type AssetSource, type BattleSetup, type BattleView, type DeviceOptions } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { enhancedVisuals, placeOf, type EnhancedConfig } from '@opensinnoh/render';
import type { Layout, Rect } from '../layout.ts';
import { hgssCutInSheet } from '../player-picture.ts';
import type { PixelFont } from '../ui/pixel-font.ts';
import type { CardStrings } from './strings.ts';
import { BattleCard } from './card.ts';
import { cutInEnded } from './cut-ins.ts';
import { LessonHand } from './hand.ts';
import { battleLight, type BattleLight } from './light.ts';
import { BattleScene, SCENE } from './scene.ts';
import './battle.css';

/**
 * Landscape: the card is a band under the player's healthboxes (LANDSCAPE_CARD), the scene and band one
 * composition, so the healthboxes stay in view while a choice is open. Portrait: the card fills the deck under the
 * stage (stage.ts). Either way it covers the textbox and carries its prompt.
 */
/** Ticks the field takes to come back out of black after a battle that filled the view, or an evolution in its window. */
const RETURN_TICKS = 8;

/** The light where and when the player stands. */
function lightOf({ registries: reg, world }: Game, { background }: BattleSetup): BattleLight {
  const v = world.view();
  const zone = reg.zones.get(v.zone)!;
  const weather = reg.weathers.get(v.weather)!;
  return battleLight({ zone, place: placeOf(zone, reg.lights.get(reg.areas.get(v.area)!.light)!, weather), weather, hour: v.clock.seconds / 3600, background });
}

export interface BattleUi {
  /** True while the battle scene covers the whole field (skip the field render). Asked before the field renders. */
  covers(): boolean;
  /**
   * Per rendered frame, after the field rendered (when it was not covered). `fresh`: a tick ran or the layout changed
   * since the last call. A battle's picture follows its view and its art alone, so a stale frame keeps the canvas.
   */
  frame(fresh: boolean): void;
  /** The battle runs in its window and the transition is over: the field around it does not change. */
  fieldFrozen(): boolean;
  layout(layout: Layout): void;
  /** Images of the battle on screen still loading. */
  loading(): boolean;
  /**
   * The game should not tick: the encounter cut-in has left the screen black and the battle's art is not in
   * yet (the DS loads it during the encounter flash). Only the wall-clock loop holds; replays never do.
   */
  holding(): boolean;
  /** What the hold waits for (the art not in yet), for the hold watchdog's error. */
  holdReason(): string;
  /** Where the scene is (for tests, and for the Pokédex entry of a catch, whose picture goes to `caught`). */
  scene(): BattleSceneInfo;
}

/**
 * The scene's rect in CSS px of the page (portrait: the stage over the deck), its device px per DS px, whether it is a window over the field,
 * and how many placeholder draws it has made (packs without art; 0 for a pack that has the art).
 */
export interface BattleSceneInfo {
  rect: { x: number; y: number; width: number; height: number };
  scale: number;
  windowed: boolean;
  placeholders: number;
  healthboxes: { battler: number; rect: BattleSceneInfo['rect']; hpDisplay: 'bar' | 'numbers' | 'both' }[];
  /** Where what the DS has at (x, y) is drawn, in CSS px of the page (portrait moves the two sides apart: stage.ts). */
  drawnAt(x: number, y: number): { x: number; y: number };
  /** Where the caught Pokémon stands alone (`BattleView.caught`): its picture. */
  caught: Rect;
}

/**
 * The canvas's place in the page: the part clear of the notch and the home indicator, to whose edges the scene
 * composes. In portrait the full height, with the backdrop running on under them (stage.ts).
 */
function area({ mode, main, safe }: Layout): Rect {
  return mode === 'portrait' ? { x: safe.x, y: main.y, width: safe.width, height: main.height } : safe;
}

export function mountBattle(deps: {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  /** The field view's canvas (the transition draws it cut up). */
  field: HTMLCanvasElement;
  game(): Game;
  options(): DeviceOptions;
  assets: AssetSource;
  font(): import('@opensinnoh/contracts').LoadedFont;
  pixelFont(): PixelFont;
  strings(): CardStrings;
  pressB(): void;
}): BattleUi {
  const playerCutIn = (): Id => {
    const { registries, state } = deps.game();
    return inHgssLook(registries, deps.options()) ? hgssCutInSheet(state.gender, 'cut_in') : (`${baseNs(registries)}:ui2d/cut_in/player_${state.gender}` as Id);
  };
  const scene = new BattleScene(deps.canvas, { registries: () => deps.game().registries, assets: deps.assets, font: deps.font, frame: () => deps.game().state.options.frame, playerCutIn });
  const card = new BattleCard({ game: deps.game, font: deps.pixelFont, strings: deps.strings, assets: deps.assets, pressB: deps.pressB });
  const hand = new LessonHand(deps.root, card.pictures);
  deps.root.append(card.el, hand.el);
  let layout: Layout | null = null;
  let shown = false;

  /** An encounter cut-in covers the whole field, the battle after it only the part clear of the notch. */
  let overField = false;
  const placeCanvas = (l: Layout) => {
    const m = overField ? l.main : area(l);
    Object.assign(deps.canvas.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.width}px`, height: `${m.height}px` });
    scene.resize(m.width, m.height, devicePixelRatio || 1, l.mode === 'portrait' ? { top: l.safe.y - m.y, bottom: m.y + m.height - l.safe.y - l.safe.height } : null);
  };

  const placeCard = () => {
    if (!layout) return;
    const r = scene.rect;
    const main = area(layout);
    const s = card.el.style;
    const portrait = layout.mode === 'portrait';
    card.el.classList.toggle('is-band', !portrait);
    // A window spans its width; a scene filling the view, the view's width between the touch controls.
    const inset = portrait || scene.windowed || !layout.controls ? 0 : layout.room.left;
    const { top, height } = scene.cardPlace;
    s.left = `${scene.windowed ? main.x + r.x : main.x + inset}px`;
    s.width = `${scene.windowed ? r.width : main.width - 2 * inset}px`;
    s.top = `${main.y + top}px`;
    s.height = `${height}px`;
  };

  /** The DS screens a battle opens (bag, party, Pokédex, naming) lie on its window, frame on frame (ui.css `.ui-sheet`). */
  let sheets = '';
  const placeSheets = (battle: boolean, evolution: boolean) => {
    let next: readonly string[] = ['', '', ''];
    if (layout && (battle || evolution) && scene.windowed) {
      const { main } = layout;
      const { rect } = scene;
      const [left, top] = [area(layout).x - main.x + rect.x, area(layout).y - main.y + rect.y];
      // The battle dims the field around its window itself; an evolution's black does not.
      next = [`${top}px`, `${main.height - top - rect.height}px`, battle ? `${left}px ${top}px / ${rect.width}px ${rect.height}px` : ''];
    }
    if (String(next) === sheets) return;
    sheets = String(next);
    for (const [i, name] of ['--window-top', '--window-bottom', '--window-scrim'].entries()) deps.root.style.setProperty(name, next[i]!);
  };

  /** After a battle that left black: the tick the field came back, which fades in from it. */
  let ended: number | null = null;
  /** What the battle on screen, or just over, leads to (`Game.afterBattle`). */
  let next: ReturnType<Game['afterBattle']> = null;
  const view = (): BattleView | null => deps.game().battle?.view() ?? null;
  /** The battle whose art `scene.preload` is loading. */
  let preloaded: BattleSetup | null = null;
  /** The visual style the battle on screen is lit for. */
  let look: EnhancedConfig | null = null;
  /** From the battle's first view: its art and every Pokémon that can come out (both parties). */
  const preload = (v: BattleView) => {
    const game = deps.game();
    const setup = game.battleSetup();
    const visuals = enhancedVisuals();
    if (setup && (setup !== preloaded || visuals !== look)) scene.setLight(visuals?.battles ? lightOf(game, setup) : null);
    look = visuals;
    if (!setup || setup === preloaded) return;
    preloaded = setup;
    const reg = game.registries;
    // The enemy trainers and an AI partner (its party and its back picture).
    const trainers = [...setup.trainers, ...(setup.partner ? [setup.partner] : [])].map((id) => reg.trainers.get(id)!);
    const own = setup.kind === 'tutorial' ? [] : game.state.party.filter((m) => !m.isEgg).map((m) => ({ species: m.species, form: m.form, shiny: isShiny(m.otId, m.pid) }));
    // A frontier battle's trainers are its own (contracts `FrontierBattle`): their parties and classes.
    const frontier = setup.frontier ? [...setup.frontier.trainers, ...(setup.frontier.partner ? [setup.frontier.partner] : [])] : [];
    const foes = [...trainers.flatMap((t) => t.party), ...frontier.flatMap((t) => t.party)].map((m) => ({ species: m.species, form: m.form ?? 0, shiny: isShiny(m.otId, m.pid) }));
    const shown = v.battlers.map((b) => ({ species: b.species, form: b.form, shiny: b.shiny }));
    const classes = [...trainers.map((t) => t.class), ...frontier.map((t) => t.class), ...(v.trainer ? [v.trainer.class] : [])];
    scene.preload(v, [...shown, ...own, ...foes], classes);
  };
  /** The largest scale of the card's font and art, CSS px a DS px. */
  const maxDot = () => (scene.windowed ? (scene.rect.width / SCENE.width >= 4 ? 3 : 2) : Math.min(window.innerWidth, window.innerHeight) >= 900 ? 3 : 2);
  /** The catching lesson's hand over the card's button or the bag's (contracts `PointingHand`). */
  const placeHand = (v: BattleView | null) => {
    const game = deps.game();
    const app = game.app();
    if (app?.app === 'bag' && app.hand) hand.show(`[data-screen="bag"] [data-tap="${app.hand.on}"]`, game.state.tick - app.hand.from, maxDot());
    else if (v?.hand) hand.show(`.battle-card .bc-${v.hand.on}`, v.tick - v.hand.from, maxDot());
    else hand.hide();
  };
  const show = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    deps.canvas.hidden = !on;
    if (!on) {
      preloaded = null;
      scene.release();
      card.release();
    }
  };

  return {
    covers() {
      const v = view();
      return v !== null && v.transition === null && !scene.windowed;
    },
    fieldFrozen() {
      const v = view();
      return v !== null && v.transition === null && scene.windowed;
    },
    frame(fresh) {
      const game = deps.game();
      const v = view();
      // Art that comes in while the game holds (no ticks) is drawn as it arrives; the transition cuts up the field's
      // canvas, which holds a picture only in a frame that drew it.
      if (!fresh && v && shown && (v.transition || (!scene.loading() && !card.loading()))) return;
      if (v) scene.setDoubles(v.topology !== 'single');
      if (overField !== !!v?.transition && layout) {
        overField = !overField;
        placeCanvas(layout);
      }
      // The card is placed first: it fits its text to its box.
      placeCard();
      const after = game.afterBattle();
      // The evolution scene and its move screens lie on the battle's window too.
      placeSheets(v !== null, after === 'evolution');
      card.update(v, maxDot(), layout?.mode === 'portrait');
      placeHand(v);
      if (!v) {
        if (!shown) return;
        const window = scene.windowed && next !== 'blackout';
        // Black waits for what follows: under an evolution's scene, until the blackout's screen stands.
        if (after) {
          next = after;
          ended = null;
          return scene.black(1, scene.windowed && after === 'evolution', false);
        }
        // Then the field fades in from it. A window that led to the field has faded out by itself.
        if (!game.blackOutScreen() && (!window || next === 'evolution')) ended ??= game.state.tick;
        const left = ended === null ? 0 : RETURN_TICKS - (game.state.tick - ended);
        if (left > 0) scene.black(left / RETURN_TICKS, window);
        else {
          ended = null;
          show(false);
        }
        return;
      }
      ended = null;
      next = after;
      show(true);
      preload(v);
      scene.draw(v, deps.field, next);
    },
    layout(next) {
      layout = next;
      placeCanvas(next);
      placeCard();
    },
    loading() {
      // A replay's ticks can start a battle with no frame in between: its art is not asked for yet, but it is still to load.
      const setup = deps.game().battleSetup();
      return (setup !== null && setup !== preloaded) || (shown && (scene.loading() || card.loading()));
    },
    holding() {
      const v = view();
      if (!v || preloaded !== deps.game().battleSetup()) return false;
      // A battle without a cut-in (the Frontier's) waits on its first, black picture.
      if (!v.transition) return !scene.ready() || (v.fade === 1 && card.loading());
      return scene.waits(v.transition) || (cutInEnded(v.transition) && card.loading());
    },
    holdReason: () => [...scene.missing(), ...card.loadingArt()].join(', ') || 'nothing',
    scene: () => {
      const m = layout ? area(layout) : { x: 0, y: 0 };
      const r = scene.rect;
      return {
        rect: { x: m.x + r.x, y: m.y + r.y, width: r.width, height: r.height },
        scale: Math.round(scene.cardPlace.k * (devicePixelRatio || 1)),
        windowed: scene.windowed,
        placeholders: scene.placeholders,
        healthboxes: scene.healthboxes.map((b) => ({
          battler: b.battler,
          hpDisplay: b.hpDisplay,
          rect: { x: m.x + b.x, y: m.y + b.y, width: b.width, height: b.height },
        })),
        drawnAt: (x, y) => {
          const p = scene.drawnAt(x, y);
          return { x: m.x + p.x, y: m.y + p.y };
        },
        caught: { ...scene.caughtRect, x: m.x + scene.caughtRect.x, y: m.y + scene.caughtRect.y },
      };
    },
  };
}
