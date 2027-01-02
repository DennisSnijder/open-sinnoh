/**
 * THE composition file: the only place the app wires the engine together.
 *   game     packages/game createGame with the world (packages/world), the VM (packages/vm), the menu apps
 *            (packages/menus) and the battle engine (packages/battle, loaded lazily)
 *   renderer packages/render mountFieldRenderer on the main canvas
 *   overlay  packages/text drawScriptOverlay with the newGame record's message font
 * The importer (packages/importer) is wired in importer.ts, so the import worker does not load the engine.
 * The rest of the app sees `Session`.
 */
import type { ClockTime, Id, PackData } from '@opensinnoh/core';
import { baseNs, storyOnField, WAIT_DIAL, type ArrowArt, type AssetRef, type AssetSource, type PoketchAppRecord, type FieldRenderer, type Font, type InputFrame, type LoadedFont, type MapEntry, type NineSliceArt, type OverlayFrames } from '@opensinnoh/contracts';
import { createGame, saveFromJson, saveToJson, type Game, type GameDevice, type NewGameOptions, type PackChange } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { mountFieldRenderer } from '@opensinnoh/render';
import { drawScriptOverlay } from '@opensinnoh/text';
import { cutInView } from './battle/cut-ins.ts';
import { drawBlackOut } from './black-out.ts';
import { calmFade, calmView } from './calm-view.ts';
import { readFont, tint } from './tint.ts';
import { PALETTES, UNDERGROUND_INKS } from './ui/pixel-font.ts';
import type { Corner } from './layout.ts';
import { createRadarDrawer, drawTrapCover } from './underground-radar.ts';
import { loadChunk } from './chunk.ts';
import { createFrontierDrawer } from './frontier-scene.ts';
import type { LookPreview } from './look-preview.ts';
import { bottomFrame, type DsFrame } from './panel.ts';
import { createLookoutDrawer, createPreviewDrawer } from './pokemon-preview.ts';
import { createScreenFade } from './screen-fade.ts';
import { createFlyDrawer } from './fly-scene.ts';
import { createUndergroundTransitionDrawer } from './underground-transition.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';

/** The battle engine (packages/battle with @pkmn/sim): a lazy chunk, and with mods the sim's data of later games beside it. */
async function battleEngine(game: Game) {
  const battle = await loadChunk(() => import('@opensinnoh/battle'));
  await loadChunk(() => battle.loadBattleData(game.registries));
  return battle;
}

/** The browser compiled the engine as it came in (V8's compile hint, tools/battle-sim.ts), so no code of it waits to be compiled. */
const compilesAhead = () => {
  const { userAgentData } = navigator as { userAgentData?: { brands: { brand: string; version: string }[] } };
  return userAgentData?.brands.some((b) => b.brand === 'Chromium' && Number(b.version) >= 136) ?? false;
};

/**
 * Warms the battle engine while the browser is idle (packages/battle `warmBattleEngine`), so the session's first battle
 * starts without a hitch. Normal play only; replays keep the cold path.
 */
export function warmBattleEngine(game: Game): void {
  const idle = globalThis.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1000));
  idle(() => void battleEngine(game).then((m) => m.warmBattleEngine(game.registries, game.log, compilesAhead())));
}

export interface Session {
  /** The live game. Its world and state objects are replaced on reset and load. */
  readonly game: Game;
  readonly renderer: FieldRenderer;
  /** Characters the message font can draw (what names may use). */
  readonly messageChars: string;
  /** The message font (the in-game UI draws its labels with it). */
  readonly font: LoadedFont;
  /** One 30 Hz tick with the app's input frame. */
  tick(input: InputFrame): void;
  /**
   * Draws the message/yes-no boxes on the overlay canvas, which the caller has cleared, in `frame` (`bottomFrame` on the field, the scene's
   * frame while a frontier scene runs; its scale is device px per DS px, an integer).
   * `fieldScale`: device px per DS px of the field (Fly's cut-in stands over the player).
   */
  drawOverlay(ctx: CanvasRenderingContext2D, frame: DsFrame, fieldScale: number, corner: Corner): void;
  /** The screen's fade over the field and all that is on the overlay, drawn after it (screen-fade.ts); takes `drawOverlay`'s arguments. */
  drawFade(ctx: CanvasRenderingContext2D, frame: DsFrame, fieldScale: number): void;
  /** The field boxes' frames as the options have them now; undefined for a base without them. */
  frames(): OverlayFrames | undefined;
  /** What Rowan shows while he asks how the game should look (look-preview.ts), on the field's canvas while no field is drawn there. */
  lookPreview(): Promise<LookPreview>;
  /** SaveEnvelope JSON; throws while a script runs or the world is busy. */
  save(): string;
  /** Validates strictly; throws an Error whose message is shown to the player. Says which mods the save took on or left. */
  load(json: string, entry?: MapEntry): Promise<PackChange>;
  /** New game; new names/gender, when given, are kept for later resets. */
  reset(seed: number, newGame?: NewGameOptions): Promise<void>;
  dispose(): void;
}

/** Decomp: the options' FRAME 1–20 pick the message box frame. */
const MESSAGE_BOX_FRAMES = 20;

/** The field boxes' art (`loadFrames`); the message frames by the FRAME option, as `arrows`' rows. */
interface FrameArt {
  message: NineSliceArt[];
  window: NineSliceArt;
  arrows: ((row: number) => ArrowArt) | undefined;
  dials: ((row: number) => ArrowArt) | undefined;
  signs: NonNullable<OverlayFrames['signs']>;
  underground: { message: NineSliceArt; window: NineSliceArt; arrow: ArrowArt; text: { fg: string; shadow: string } } | null;
}

/**
 * The field boxes' ROM window frames (the base pack's `ui2d/windows/*` nine-slice sheets): all 20 message
 * box frames and the standard field frame, the waiting arrow, the signposts' boards, and the Underground's own two with their text colours (Platinum), decoded once.
 * Null when the base pack has none (the fixture).
 */
async function loadFrames(game: Game, assets: AssetSource, font: LoadedFont): Promise<FrameArt | null> {
  const ns = baseNs(game.registries);
  const art = async (path: string): Promise<NineSliceArt | null> => {
    const sheet = game.registries.ui2d.get(`${ns}:ui2d/${path}` as Id);
    if (!sheet) return null;
    if (!sheet.nineSlice) throw new Error(`${sheet.id}: a window frame sheet without nineSlice`);
    const image = await createImageBitmap(await assets.get(sheet.atlas));
    return { image, width: image.width, height: image.height, slice: sheet.nineSlice };
  };
  const window = await art('windows/standard_field');
  if (!window) return null;
  const message = await Promise.all(Array.from({ length: MESSAGE_BOX_FRAMES }, (_, f) => art(`windows/message_box_${String(f).padStart(2, '0')}`)));
  if (message.some((m) => !m)) throw new Error('the base pack has the standard window frame but not all 20 message box frames');
  /** The waiting arrow's (3) or dial's (8) pictures by palette row of its sheet; undefined for packs without it (HeartGold's). */
  const waiting = async (path: string, pictures: number) => {
    const sheet = game.registries.ui2d.get(`${ns}:ui2d/${path}` as Id);
    if (!sheet) return undefined;
    const image = await createImageBitmap(await assets.get(sheet.atlas));
    return (row: number): ArrowArt => ({ image, cells: sheet.cells.slice(row * pictures, (row + 1) * pictures) });
  };
  const [arrows, signArrows, ugArrow] = [await waiting('windows/scroll_cursor', 3), await waiting('signpost/scroll_cursor', 3), await waiting('windows/scroll_cursor_underground', 3)];
  const dials = await waiting('windows/wait_dial', WAIT_DIAL.pictures);
  const [ugMessage, ugWindow] = [await art('windows/message_box_underground'), await art('windows/standard_underground')];
  const underground = ugMessage && ugWindow ? { message: ugMessage, window: ugWindow, arrow: ugArrow!(0), text: game.registries.ui2d.get(`${ns}:ui2d/windows/message_box_underground` as Id)!.textColors![0]! } : null;
  const signs: NonNullable<OverlayFrames['signs']> = {};
  for (const [row, kind] of (['map', 'arrow', 'landmark', 'scrolling'] as const).entries()) {
    const board = await art(`signpost/${kind}`);
    if (!board) continue;
    const own = game.registries.ui2d.get(`${ns}:ui2d/signpost/${kind}` as Id)!.textColors![0]!;
    const pictures = game.registries.ui2d.get(`${ns}:ui2d/signpost/${kind}_pictures` as Id);
    signs[kind] = {
      board,
      font: tint(font, [own.fg, own.shadow]),
      arrow: signArrows!(row),
      ...(pictures ? { pictures: { image: await createImageBitmap(await assets.get(pictures.atlas)), cells: pictures.cells } } : {}),
    };
  }
  return { message: message as NineSliceArt[], window, arrows, dials, signs, underground };
}

function messageFontRecord(game: Game): Font {
  const newGame = [...game.registries.newGame.values()][0]!;
  const record = game.registries.fonts.get(newGame.messageFont);
  if (!record) throw new Error(`newGame.messageFont ${newGame.messageFont} is not a font record`);
  return record;
}

/** The menus' font where the game has one of its own (`NewGame.menuFont`), or the Unown font of `message_unown` (undefined for packs without one). */
function otherFontRecord(game: Game, which: 'menuFont' | 'unownFont'): Font | undefined {
  const id = [...game.registries.newGame.values()][0]![which];
  if (!id) return undefined;
  const record = game.registries.fonts.get(id);
  if (!record) throw new Error(`newGame.${which} ${id} is not a font record`);
  return record;
}

/**
 * `newGame` picks the names and gender for the first game from the message font's characters
 * (undefined: the newGame record's defaults).
 */
export async function createSession(
  packs: readonly PackData[],
  assets: AssetSource,
  canvas: HTMLCanvasElement,
  seed: number,
  newGame: ((messageChars: string) => NewGameOptions | undefined) | undefined,
  device: GameDevice,
  /** The game clock: the device's (app `deviceClock`), or undefined for the game's frozen one (replays, where no mod app is timed either). */
  clock: (() => ClockTime) | undefined,
  /** A mod Pokétch app failed in the sandbox and is off (game `modAppFailed`). */
  modAppFailed: (app: PoketchAppRecord, error: Error, saved: boolean) => void,
): Promise<Session> {
  const game: Game = createGame({ packs, createWorld, createScriptRunner, createApp, createPoketch, loadBattle: () => battleEngine(game).then((m) => m.createBattle), loadContestAnimation: () => battleEngine(game).then((m) => m.createContestMoveAnimation), seed, device, ...(clock ? { clock, modClock: () => performance.now() } : {}), modFiles: (ref) => assets.get(ref).then((b) => b.text()), modSandbox: () => loadChunk(() => import('@opensinnoh/sandbox/worker')).then((m) => m.loadWorkerSandboxEngine()), modAppFailed });
  // Mod Pokétch apps' code (the sandbox's WebAssembly is a lazy chunk, fetched only when a mod has an app) loads before
  // the first tick, so a mod app runs from the same tick as headless.
  await game.loadModCode();
  const fontRecord = messageFontRecord(game);
  const chosen = newGame?.(fontRecord.chars);
  if (chosen) game.reset(seed, chosen);
  const unownRecord = otherFontRecord(game, 'unownFont');
  const menuRecord = otherFontRecord(game, 'menuFont');
  // Asked for together: the stored reads share one transaction (store.ts batchedReader).
  const bitmap = async (atlas: AssetRef) => createImageBitmap(await assets.get(atlas));
  const fontLoading = Promise.all([bitmap(fontRecord.atlas), menuRecord && bitmap(menuRecord.atlas)]).then(([image, menuImage]) =>
    ({ ...readFont(fontRecord, image, PALETTES.ink), ...(menuRecord ? { menu: readFont(menuRecord, menuImage!, PALETTES.ink) } : {}) }));
  const [font, unownImage, frameArt] = await Promise.all([fontLoading, unownRecord ? bitmap(unownRecord.atlas) : undefined, fontLoading.then((f) => loadFrames(game, assets, f))]);
  const unownFont = unownRecord ? readFont(unownRecord, unownImage!, PALETTES.ink) : undefined;
  const underground = frameArt?.underground;
  const undergroundFont = underground ? tint(font, [underground.text.fg, underground.text.shadow, ...UNDERGROUND_INKS]) : font;
  /** The FRAME option (saved with the game) picks the message box frame, but in the Underground, which has its own window style (UndergroundTextPrinter). */
  const frames = (): OverlayFrames | undefined => {
    if (!frameArt) return undefined;
    if (underground && game.world.undergroundView()) return { message: underground.message, window: underground.window, ink: underground.text.fg, arrow: underground.arrow };
    const { frame } = game.state.options;
    return { message: frameArt.message[frame]!, window: frameArt.window, signs: frameArt.signs, ...(frameArt.arrows ? { arrow: frameArt.arrows(frame) } : {}), ...(frameArt.dials ? { dial: frameArt.dials(frame) } : {}) };
  };
  const drawPreview = createPreviewDrawer(assets, () => game.registries);
  const drawFrontier = createFrontierDrawer(assets, () => game.registries);
  const drawLookout = createLookoutDrawer(assets, () => game.registries);
  const drawFly = createFlyDrawer(assets, () => game.registries);
  const drawUgTransition = createUndergroundTransitionDrawer(assets, () => game.registries);
  const screenFade = createScreenFade();
  const drawRadar = createRadarDrawer(assets, () => game.registries);
  /** The world the renderer draws: an encounter cut-in moves its camera; "reduce motion" keeps it still at doors. */
  const drawn = (world: typeof game.world) => ({ view: () => cutInView(calmView(world.view()), game.battle?.view().transition, game.registries), fadeState: () => world.fadeState() });
  const mount = () => mountFieldRenderer(canvas, { world: drawn(game.world), registries: game.registries, state: game.state, assets, log: game.log });
  let renderer = await mount();
  let size: [number, number, number, number | undefined] | null = null;
  /** The renderer holds the world and state it was mounted with; both are replaced on reset and load. */
  const remount = async () => {
    const next = await mount();
    renderer.dispose();
    renderer = next;
    if (size) renderer.resize(...size);
  };

  /** Stable handle over the current renderer. */
  const current: FieldRenderer = {
    render: (alpha, repeat) => renderer.render(alpha, repeat),
    tileAt: (x, y) => renderer.tileAt?.(x, y) ?? null,
    screenOf: (x, z) => renderer.screenOf?.(x, z) ?? null,
    loading: () => renderer.loading(),
    resize(width, height, pixelRatio, scale) {
      size = [width, height, pixelRatio, scale];
      renderer.resize(width, height, pixelRatio, scale);
    },
    dispose: () => renderer.dispose(),
  };

  /** Where the player is from the view's centre, in the overlay canvas's pixels: off it at a map's edge (render camera-hold.ts). */
  const playerOffset = ({ width, clientWidth, clientHeight }: HTMLCanvasElement): { x: number; y: number } => {
    const at = renderer.screenOf?.(game.state.player.x, game.state.player.z);
    const ratio = width / (clientWidth || width);
    return at ? { x: (at.x - clientWidth / 2) * ratio, y: (at.y - clientHeight / 2) * ratio } : { x: 0, y: 0 };
  };

  /** Whether a screen with fades of its own stands in the field's place, over the field's held fade: the blackout's, a ship's, a story scene's. */
  const ownScreen = (): boolean => {
    if (game.blackOutScreen()) return true;
    const { shipScene, storyScene } = game.world.view();
    return !!shipScene || (!!storyScene && !storyOnField(storyScene));
  };

  return {
    game,
    renderer: current,
    messageChars: fontRecord.chars,
    font,
    tick: (input) => game.step(input),
    frames,
    drawOverlay(ctx, frame, fieldScale, corner) {
      const player = playerOffset(ctx.canvas);
      drawFly(ctx, game.world.flyScene(), fieldScale, player);
      drawUgTransition(ctx, game.world.undergroundTransition(), fieldScale, player);
      drawTrapCover(ctx, game.app());
      drawRadar(ctx, game.world.undergroundView(), font, fieldScale, game.state.tick, (x, z) => renderer.screenOf?.(x, z) ?? null, corner);
      const view = game.scripts.view();
      const scale = frame.scale;
      drawFrontier(ctx, view.frontier, frame, font, game.inBattle());
      // drawScriptOverlay draws in the bottom frame: moved onto `frame`.
      const bottom = bottomFrame(ctx.canvas, scale);
      ctx.save();
      ctx.translate(frame.x - bottom.x, frame.y - bottom.y);
      drawScriptOverlay(ctx, view, game.world.undergroundView() ? undergroundFont : font, scale, frames(), unownFont);
      ctx.restore();
      drawPreview(ctx, view.pokemonPreview, scale);
      drawLookout(ctx, game.world.lookoutView(), scale);
      drawBlackOut(ctx, game.blackOutScreen(), font, scale);
    },
    drawFade(ctx, frame, fieldScale) {
      const { frontier } = game.scripts.view();
      if (frontier) {
        // The room stands in its DS frame, but the black around it is the DS's backdrop: a flash lights it too.
        screenFade(ctx, game.inBattle() ? null : frontier.fade, { x: 0, y: 0, width: ctx.canvas.width, height: ctx.canvas.height }, frame.scale);
        return;
      }
      screenFade(ctx, ownScreen() ? null : calmFade(game.world.fadeState()), { x: 0, y: 0, width: ctx.canvas.width, height: ctx.canvas.height }, fieldScale);
    },
    lookPreview: async () => {
      const { createLookPreview } = await loadChunk(() => import('./look-preview.ts'));
      return createLookPreview(game, assets, canvas, { createWorld, createScriptRunner, createApp, mountFieldRenderer });
    },
    save: () => saveToJson(game.save()),
    async load(json, entry) {
      const change = game.load(saveFromJson(json), entry);
      await remount();
      return change;
    },
    async reset(nextSeed, nextNewGame) {
      game.reset(nextSeed, nextNewGame);
      await remount();
    },
    dispose: () => renderer.dispose(),
  };
}
