/**
 * The Battle Frontier's script VM (decomp overlay 104: battle_frontier.c's app loop, frontier_script_manager.c,
 * frontier_script_context.c, frscrcmd*.c). It runs inside the field VM (`Runner.frontier`) while a field script waits
 * on `launch_battle_frontier_scene`: the field's message box, menus and yes/no box are the frontier's too
 * (`Runner.ui`), and its battles go through the field host as the field's do.
 *
 * Execution model, as the decomp's:
 * - A script manager holds up to 8 contexts (FrontierScriptManager ctx[8]), run in order each frame; a context runs
 *   commands until one returns TRUE (yields), a wait resumes on a later frame without running a command that frame.
 * - Vars: 0x8000–0x8007 are the context's own, 0x8008–0x800F the manager's (kept across a ChangeScript), 0x8010–0x8013
 *   the context's data words (commands use them as scratch too); any other value read as a var is that value.
 * - ChangeScript ends the context and changes the scene on the next frames (the app's states 5 and 6), ExitFrontier
 *   ends the frontier; a battle (a sub-app) suspends the scripts until it is done.
 * - Unimplemented commands log once (`frontier:<op>`) and do nothing, as the field VM's.
 *
 * The kept place (contracts `FrontierRun`): before a command that asks the player something, and once it is answered, the
 * script stands between two commands, so all there is to it is plain data (`kept`). A battle and an app that cannot be
 * taken back are kept as if they had closed while they still run.
 */
import { bySource, type Arg, type Command, type Id } from '@opensinnoh/core';
import { SplRandom } from '@opensinnoh/battle/particles';
import { baseNs, type AppRequest, type AppResult, type BattleRequest, type FrontierRun, type FrontierSceneData, type FrontierTables, type FrontierView, type InputFrame, type ParticleSystem, type Ui2dAnimation } from '@opensinnoh/contracts';
import { BattleArcade, BattleCastle, BattleFactory, BattleHall, type BattleTower } from '@opensinnoh/services';
import { TEXT_SPEED, TextPrinter, toPrintOps } from '@opensinnoh/text';
import { keptContext, type Runner } from '../runner.ts';
import { FRONTIER_VARS } from './commands.ts';
import { FrontierScene, type KeptRoom } from './scene.ts';
import { FrontierParticles } from './effects.ts';
import { frontierHandlers } from './ops.ts';
import { towerFrontierHandlers } from './tower-ops.ts';
import { factoryFrontierHandlers, lcrng, rentalOtName } from './factory-ops.ts';
import { hallFrontierHandlers } from './hall-ops.ts';
import { castleFrontierHandlers } from './castle-ops.ts';
import { arcadeFrontierHandlers } from './arcade-ops.ts';

export type FrontierResult = 'continue' | 'yield';
export type FrontierWait = (input: InputFrame) => boolean;
export type FrontierHandler = (f: FrontierRunner, c: FrontierContext, args: Arg[]) => FrontierResult;

/** Decomp FrontierScriptContext. */
export interface FrontierContext {
  label: Id;
  cmds: Command[];
  pc: number;
  /** Decomp stack[20]: a push onto 19 entries is dropped, as the field's. */
  stack: { label: Id; cmds: Command[]; pc: number }[];
  state: 'running' | 'waiting' | 'stopped';
  wait: FrontierWait | null;
  cmp: number;
  /** Decomp unk_08[8]: vars 0x8000–0x8007. */
  locals: number[];
  /** Decomp data[4]: vars 0x8010–0x8013, also the commands' scratch. */
  data: number[];
  /** The text bank its messages and local menus read (decomp ctx->msgLoader: its scene's FR_SCENE_BANK_ID). */
  textBank: Id;
}

/** The commands that start a battle, or open an app or the yes/no box. */
const ASKS = /^fr_(open_battle_\w+_app\w*|show_yes_no_menu|battle_\w+_start_battle)$/;
/** A menu asks from its first command on: its entries follow it. */
const MENU_ASKS = /^fr_init_\w+_menu$/;
const MENU_ANSWERS = /^fr_show_(list_)?menu$/;
const BATTLE = /_start_battle$/;

const CONTEXTS = 8;
const STACK_SLOTS = 20;
const MANAGER_VARS = 8;
/** Commands per context per frame before we call it a loop. */
const MAX_COMMANDS = 100_000;
/** Decomp FRONTIER_SCENE_FACTORY_CORRIDOR, _FACTORY_BATTLE_ROOM, _HALL_BATTLE_ROOM: the scenes whose setup runs here. */
const SCENE = { factoryCorridor: 3, factoryBattleRoom: 4, hallBattleRoom: 10, castleBattleRoom: 12, arcadeCorridor: 15, arcadeBattleRoom: 16 } as const;

export class FrontierRunner {
  readonly tables: FrontierTables;
  readonly handlers: Record<string, FrontierHandler>;
  scene!: FrontierScene;
  /** The scene's text bank (decomp scriptMan->msgLoader), for contexts that load with it. */
  textBank!: Id;
  readonly contexts: (FrontierContext | null)[] = Array(CONTEXTS).fill(null);
  /** Decomp unk_24: vars 0x8008–0x800F. */
  readonly managerVars: number[] = Array(MANAGER_VARS).fill(0);
  /** Decomp scriptMan->strTemplate (8 slots). */
  readonly slots: (string | undefined)[] = [];
  /** Decomp exitBattleFrontier. */
  exited = false;
  /** Contexts waiting in FrontierScrCmd_WaitABPress (`FrontierView.waitsForAB`). */
  abWaits = 0;
  /** The facility the scripts run (decomp BattleFrontier_SetFacilityStruct): the Factory's or the Hall's challenge. */
  factory: BattleFactory | null = null;
  hall: BattleHall | null = null;
  castle: BattleCastle | null = null;
  arcade: BattleArcade | null = null;
  /** Decomp a facility's opponents[2]: the trainers LOAD_TRAINERS read for their intros. */
  trainers: number[] | null = null;
  /** The text of the message box and the slots it was printed with (`say`). */
  private said: { text: Id; slots: (string | null)[] } | null = null;
  /** What the open app's result does (`openApp`). */
  private appResult: ((result: AppResult) => void) | null = null;
  /** Decomp changeScript and the app's states 5–6: the scene to load and its entry label (null: keep the scripts). */
  private change: { scene: number; entry: Id | null; frames: number } | null = null;
  /** The SPL random state (decomp gSPLRandomState: one stream, never seeded, so 0 at boot). */
  private readonly splRandom = new SplRandom(0);
  /** The Battle Tower the challenge runs (decomp FieldFrontierDTO facilityData), shared with the field VM. */
  constructor(
    readonly r: Runner,
    start: { scene: number; entry: Id } | NonNullable<FrontierRun['scene']>,
    readonly tower: () => BattleTower | null,
  ) {
    const tables = r.tables().frontier;
    if (!tables) throw new Error('launch_battle_frontier_scene: the packs have no Battle Frontier (NewGame.frontier)');
    this.tables = tables;
    this.handlers = { ...frontierHandlers(), ...towerFrontierHandlers(), ...factoryFrontierHandlers(), ...hallFrontierHandlers(), ...castleFrontierHandlers(), ...arcadeFrontierHandlers() };
    if ('entry' in start) {
      // The field faded out before the scene (decomp: the frontier app starts on a black screen).
      this.loadScene(start.scene, { color: 'black', alpha: 1 });
      this.load(start.entry);
    } else this.goOn(start);
  }

  /** The scene for the kept place: the one script there is, the room, the facility and the message box. */
  kept(): NonNullable<FrontierRun['scene']> {
    const [c, other] = this.contexts.filter((x) => x !== null);
    if (!c || other) throw new Error('frontier: a challenge is kept with one script context');
    const name = (['factory', 'hall', 'castle', 'arcade'] as const).find((n) => this[n]);
    return {
      id: this.scene.id,
      context: { ...keptContext(c), locals: c.locals, data: c.data, textBank: c.textBank },
      vars: this.managerVars,
      slots: Array.from(this.slots, (s) => s ?? null),
      said: this.r.ui.message && this.said,
      trainers: this.trainers,
      room: this.scene,
      ...(name ? { facility: { name, challenge: this[name] } } : {}),
    };
  }

  /** The scene the kept place had: nothing of its script runs again. */
  private goOn(kept: NonNullable<FrontierRun['scene']>): void {
    this.loadScene(kept.id, { color: 'black', alpha: 1 });
    this.scene.restore(kept.room as KeptRoom);
    const { context: c, facility } = kept;
    this.contexts[0] = { ...this.r.context(c), locals: c.locals, data: c.data, textBank: c.textBank, wait: null };
    kept.vars.forEach((v, i) => (this.managerVars[i] = v));
    this.trainers = kept.trainers;
    if (facility) {
      const [challenge, { state, registries }, rand] = [facility.challenge as object, this.r, lcrng(this)] as const;
      if (facility.name === 'factory') this.factory = BattleFactory.fromKept(challenge, state, registries, rand, rentalOtName(this));
      else if (facility.name === 'hall') this.hall = BattleHall.fromKept(challenge, state, registries, rand);
      else if (facility.name === 'castle') this.castle = BattleCastle.fromKept(challenge, state, registries, rand);
      else this.arcade = BattleArcade.fromKept(challenge, state, registries, rand);
    }
    const slots = (of: (string | null)[]) => of.map((s) => s ?? undefined);
    // The message stood in its box, read to its end.
    if (kept.said) {
      this.slots.splice(0, this.slots.length, ...slots(kept.said.slots));
      const printer = this.say(kept.said.text, TEXT_SPEED.instant);
      while (!printer.done) printer.subStep({ pressed: true, held: true });
    }
    this.slots.splice(0, this.slots.length, ...slots(kept.slots));
  }

  /** Prints a text in the message box, with the manager's slots. */
  say(text: Id, speed: number): TextPrinter {
    const printer = new TextPrinter(toPrintOps(this.r.textOf(text), this.slots), { speed, canSpeedUp: true });
    this.said = { text, slots: Array.from(this.slots, (s) => s ?? null) };
    this.r.ui.message = { printer };
    return printer;
  }

  /** Decomp FrontierGraphics_New: the scene's room and music (Sound_SetSceneAndPlayBGM: the field scene's, so a song that plays goes on). */
  loadScene(sceneId: number, screen: { color: 'black' | 'white'; alpha: number }): void {
    const data = this.sceneData(sceneId);
    // Decomp BattleFrontier unk_24: the loaded 2D characters outlive the scene (FrontierGraphics is rebuilt).
    const particles = new FrontierParticles(this.splRandom, (n) => this.particleSystem(n));
    this.scene = new FrontierScene(sceneId, data, this.tables, (sheet) => this.animations(sheet), screen, particles, this.scene?.loaded);
    this.textBank = data.textBank;
    if (data.setup) this.setupScene(sceneId);
    if (data.bgm) this.r.audio.playFieldBgm(data.bgm);
  }

  /**
   * Decomp sFrontierScenes' setupFunc: the Factory corridor's BG2 under BG3 (BattleFactoryCorridorSceneSetup); the Hall
   * battle room's BG2 off and blended 8:9 over the room (G2_SetBlendAlpha) and its light animation (ov104_0223D9E4: BG3's
   * two frames; its palette task swaps BG palette 6, which no layer here reads: BG3 and BG2 use extended palettes); the
   * Arcade battle room's BG2 off until an effect shows; the Castle battle room's BG2 and particles under the characters. The
   * BG0 blends of the Factory, Castle and Arcade battle rooms (G2_SetBlendAlpha with BG0 first) are the particles' own
   * translucency. The Arcade corridor's setup is empty; the Wi-Fi facility selector's effects are not built (no Wi-Fi).
   */
  private setupScene(sceneId: number): void {
    switch (sceneId) {
      case SCENE.factoryCorridor:
        this.scene.fgBelow = true;
        return;
      case SCENE.hallBattleRoom: {
        this.scene.fgHidden = true;
        this.scene.fgBlend = { a: 8, b: 9 };
        const lights = this.tables.effects?.hallLights;
        if (lights) this.scene.startHallLights(lights);
        else this.r.log.stub('frontier:hall-lights', 'the pack has no Hall battle room light frames (FrontierTables.effects)');
        return;
      }
      case SCENE.arcadeBattleRoom:
        this.scene.fgHidden = true;
        return;
      case SCENE.castleBattleRoom:
        this.scene.spritesOnTop = true;
        return;
      case SCENE.factoryBattleRoom:
      case SCENE.arcadeCorridor:
        return;
      default:
        this.r.log.stub(`frontier:scene-setup:${sceneId}`, `frontier scene ${sceneId}'s setup effects are not built`);
    }
  }

  /** A frontier_particle.narc particle system (decomp FrontierScrCmd_InitParticleSystem's narcIdx). */
  private particleSystem(narcIdx: number): ParticleSystem {
    const p = bySource(this.r.registries.particleSystems, narcIdx, baseNs(this.r.registries), 'frontier');
    if (p) return p;
    throw new Error(`frontier: no frontier particle system ${narcIdx} in the packs`);
  }

  /** Decomp BattleFrontier_RunSubApp with an application (the Factory's and the Hall's apps): the script waits for it. */
  openApp(c: FrontierContext, request: AppRequest, done: (result: AppResult) => void): FrontierResult {
    if (this.r.app) throw new Error(`frontier: open ${request.app} while ${this.r.app.request.app} is open`);
    this.r.app = { request, result: null };
    this.appResult = done;
    return this.pause(c, () => {
      const result = this.r.app?.result;
      if (!result) return false;
      this.r.app = null;
      this.appResult = null;
      done(result);
      this.afterSubApp();
      return true;
    });
  }

  /** The open app cannot take this back any more (contracts `AppModel.settled`): its result counts now, and again when it closes. */
  appSettled(result: AppResult): void {
    if (!this.appResult) throw new Error(`frontier: ${result.app} has settled, but no app is open`);
    this.appResult(result);
    this.r.keep();
  }

  /**
   * Decomp BattleFrontier_RunSubApp with the battle (every facility's StartBattle): it has no cut-in of the field's, and
   * the room is black when it is over, also after a Brain's banner, which ends in white.
   */
  startBattle(c: FrontierContext, setup: Pick<BattleRequest, 'topology' | 'frontier'>): FrontierResult {
    this.r.field.startBattle({ kind: 'trainer', trainers: [], wild: [], ...setup });
    this.scene.blackOut();
    return this.pause(c, () => {
      if (!this.r.field.battleDone()) return false;
      this.afterSubApp();
      return true;
    });
  }

  /** Decomp BattleFrontier_RunSubApp's return: the scene's music again, faded back in after a battle (the room and its characters are kept). */
  afterSubApp(): void {
    const bgm = this.sceneData(this.scene.id).bgm;
    if (bgm) this.r.audio.playFieldBgm(bgm);
  }

  sceneData(sceneId: number): FrontierSceneData {
    const data = this.tables.scenes[sceneId];
    if (!data) throw new Error(`frontier: no scene ${sceneId}`);
    return data;
  }

  private animations(sheet: Id): readonly Ui2dAnimation[] {
    const s = this.r.registries.ui2d.get(sheet);
    if (!s?.animations) throw new Error(`frontier: sheet ${sheet} has no animations`);
    return s.animations;
  }

  /** Decomp FrontierScriptManager_Load: a new context at `label`, with the scene's text bank. */
  load(label: Id): void {
    const i = this.contexts.findIndex((c) => !c);
    if (i < 0) throw new Error(`frontier: no free script context for ${label}`);
    this.contexts[i] = { label, cmds: this.commands(label), pc: 0, stack: [], state: 'running', wait: null, cmp: 0, locals: Array(8).fill(0), data: Array(4).fill(0), textBank: this.textBank };
  }

  commands(label: Id): Command[] {
    const l = this.r.labels.get(label);
    if (!l) throw new Error(`frontier: script label ${label} does not exist`);
    return l.commands;
  }

  /** Decomp FrontierScrCmd_ChangeScript / ChangeSceneWithinScript (BattleFrontier_ChangeScene). */
  changeScene(scene: number, entry: Id | null): void {
    this.change = { scene, entry, frames: 0 };
  }

  get done(): boolean {
    return this.exited;
  }

  /** One frame of BattleFrontier_Main (state 1, or a scene change's states 5–6), then the room's tasks. */
  step(input: InputFrame): void {
    if (this.exited) return;
    if (this.change) {
      // State 5 frees the graphics; state 6 builds the new scene (and its script manager, unless the scripts stay).
      if (++this.change.frames < 2) return;
      const { scene, entry } = this.change;
      this.change = null;
      this.loadScene(scene, this.scene.screen);
      if (entry !== null) {
        // ov104_0222E8C8/E8E8: the manager's vars survive the new script manager; its contexts are gone.
        this.contexts.fill(null);
        this.abWaits = 0;
        this.slots.length = 0;
        this.load(entry);
      } else for (const c of this.contexts) if (c) c.textBank = this.textBank;
      this.scene.step();
      return;
    }
    for (let i = 0; i < this.contexts.length; i++) {
      const c = this.contexts[i];
      if (c && !this.run(c, input)) this.contexts[i] = null;
      if (this.exited || this.change) break;
    }
    this.scene.step();
  }

  /** Decomp FrontierScriptContext_Run: false once the context has stopped. */
  private run(c: FrontierContext, input: InputFrame): boolean {
    if (c.state === 'stopped') return false;
    if (c.state === 'waiting') {
      if (c.wait!(input)) {
        c.state = 'running';
        c.wait = null;
        const { op } = c.cmds[c.pc - 1]!;
        if (BATTLE.test(op)) this.r.keep(this.r.field.battleDone()!);
        else if (ASKS.test(op) || MENU_ANSWERS.test(op)) this.r.keep();
      }
      return true;
    }
    for (let n = 0; n < MAX_COMMANDS; n++) {
      const cmd = c.cmds[c.pc];
      if (!cmd) throw new Error(`frontier script ${c.label} ran past its last command`);
      if (ASKS.test(cmd.op) || MENU_ASKS.test(cmd.op)) this.r.keep();
      c.pc++;
      this.r.seen.add(cmd.op);
      const h = this.handlers[cmd.op];
      let result: FrontierResult;
      if (!h) {
        this.r.log.stub(`frontier:${cmd.op}`, `unimplemented frontier command ${cmd.op} (no-op)`);
        result = 'continue';
      } else {
        try {
          result = h(this, c, cmd.args);
        } catch (e) {
          throw new Error(`frontier script ${c.label}[${c.pc - 1}] ${cmd.op}: ${(e as Error).message}`, { cause: e });
        }
      }
      if ((c.state as FrontierContext['state']) === 'stopped') return false;
      if (result === 'yield') return true;
    }
    throw new Error(`frontier script ${c.label}: more than ${MAX_COMMANDS} commands without yielding`);
  }

  pause(c: FrontierContext, wait: FrontierWait): FrontierResult {
    c.state = 'waiting';
    c.wait = wait;
    return 'yield';
  }

  stop(c: FrontierContext): void {
    c.state = 'stopped';
  }

  jump(c: FrontierContext, label: Id): void {
    c.label = label;
    c.cmds = this.commands(label);
    c.pc = 0;
  }

  call(c: FrontierContext, label: Id): void {
    if (c.stack.length + 1 < STACK_SLOTS) c.stack.push({ label: c.label, cmds: c.cmds, pc: c.pc });
    else this.r.log.stub('frontier:call-stack-overflow', `frontier call to ${label} from ${c.label}: the return frame is dropped, as on the DS`);
    this.jump(c, label);
  }

  /** Decomp FrontierScriptContext_Return: an empty stack stops the context (scriptPtr NULL). */
  ret(c: FrontierContext): void {
    const top = c.stack.pop();
    if (!top) {
      this.stop(c);
      return;
    }
    c.label = top.label;
    c.cmds = top.cmds;
    c.pc = top.pc;
  }

  // ---------------------------------------------------------------- vars (decomp FrontierScriptContext_GetVarPointer)

  private cell(c: FrontierContext, id: number): { get(): number; set(v: number): void } | null {
    if (id < FRONTIER_VARS.first || id > FRONTIER_VARS.last) return null;
    const i = id - FRONTIER_VARS.first;
    if (i < 8) return { get: () => c.locals[i]!, set: (v) => void (c.locals[i] = v & 0xffff) };
    if (i < 16) return { get: () => this.managerVars[i - 8]!, set: (v) => void (this.managerVars[i - 8] = v & 0xffff) };
    return { get: () => c.data[i - 16]!, set: (v) => void (c.data[i - 16] = v & 0xffff) };
  }

  /** Decomp FrontierScriptContext_GetVar: a var's value, or the operand itself. */
  val(c: FrontierContext, a: Arg | undefined): number {
    const raw = this.int(a);
    return this.cell(c, raw)?.get() ?? raw;
  }

  /** Decomp FrontierScriptContext_TryGetVarPointer's write. */
  set(c: FrontierContext, a: Arg | undefined, value: number): void {
    const raw = this.int(a);
    const v = this.cell(c, raw);
    if (!v) throw new Error(`0x${raw.toString(16)} is not a frontier var`);
    v.set(value);
  }

  /** A var's value by its id, which must be a var (a pointer the command keeps, as in ctx->data[0]). */
  getVar(c: FrontierContext, id: number): number {
    const v = this.cell(c, id);
    if (!v) throw new Error(`0x${id.toString(16)} is not a frontier var`);
    return v.get();
  }

  setVar(c: FrontierContext, id: number, value: number): void {
    const v = this.cell(c, id);
    if (!v) throw new Error(`0x${id.toString(16)} is not a frontier var`);
    v.set(value);
  }

  int(a: Arg | undefined): number {
    if (a?.kind === 'int') return a.value;
    throw new Error(`expected an int operand, got ${JSON.stringify(a)}`);
  }

  ref(a: Arg | undefined, kind: Arg['kind']): Id {
    if (a && a.kind === kind && 'id' in a) return a.id;
    throw new Error(`expected a ${kind}(...) operand, got ${JSON.stringify(a)}`);
  }

  view(): FrontierView {
    return { ...this.scene.view(), ...(this.abWaits ? { waitsForAB: true as const } : {}) };
  }
}
