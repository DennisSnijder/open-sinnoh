/**
 * OPTIONS > DATA (ui/settings.ts `DataActions`): the save file's export and import, the imported game and its HGSS add-on,
 * and the mods. Each action answers with the line the row shows, or throws the player's line.
 */
import { nsOf, PackError, resolvePackOrder, type PackData } from '@opensinnoh/core';
import { baseNs, type SaveEnvelope } from '@opensinnoh/contracts';
import { checkSave, ENGINE_VERSION, loadGamePacks, PackMismatchError, SaveError, saveFromJson, saveToJson, SaveStorageFullError, type IndexedDbSaveStore, type PackChange } from '@opensinnoh/game';
import { isCartFile, readCartSave, writeCart } from './cart-save.ts';
import { DialogRefused, openFileDialog } from './file-dialog.ts';
import type { GameOptions } from './game-view.ts';
import { JOHTO, storeJohto } from './johto.ts';
import { reopen } from './leave-guard.ts';
import { addonRefErrors, folderFiles, MAX_MOD_MB, ModRefused, zipFiles, type CheckedMod, type ModFiles } from './mod-install.ts';
import { alsoChanged, packProblem } from './mod-words.ts';
import { randomSeed } from './new-game.ts';
import { moveMod, toggleMod, type PackSource } from './pack-source.ts';
import { formatBytes, requestPersistence, storageLine, storageStatus, type StorageStatus } from './platform.ts';
import { agreeToLoss, packNames, type CopyInfo, type SaveCopy } from './save-copy.ts';
import { saveImportMessage, whereUsed } from './save-errors.ts';
import { downloadSave, otherAdventure, readSave } from './saved-game.ts';
import type { Session } from './boot.ts';
import { feature } from './telemetry/analytics.ts';
import { storageRefused } from './store.ts';
import { S, wordsLanguage } from './strings/index.ts';
import { suspendOn } from './suspend.ts';
import type { AppSettings, AskLoss, DataActions, ModRow, ShowFacts } from './ui/settings.ts';

/** The pack of the player's HeartGold ROM (importer `HGSS_PACK`). */
const HEARTGOLD = 'hgss';
const MAX_SAVE_FILE = 2 * 1024 * 1024;

export interface DataHost extends Pick<GameOptions, 'imported' | 'demo'> {
  source: PackSource;
  saves: IndexedDbSaveStore;
  saveSlot: string;
  /** What CONTINUE may load: the save, and at the title the suspend point, as JSON. */
  stored(): Promise<string[]>;
  session(): Session;
  /** The mods that are on. */
  mods(): readonly string[];
  atTitle(): boolean;
  /** The earlier saves (save-copy.ts), and the mods' names by id. */
  copy: SaveCopy;
  modNames(): ReadonlyMap<string, string>;
  /** Opens the page again at the title. */
  openAgain(): void;
  /** Says it over the game: a load or a rebuild closed the OPTIONS app that asked. */
  notice(text: string): void;
  /** The player's save took the game's place: the suspend point goes. */
  loadedSave(): Promise<void>;
  /** The game's last idle moment as JSON, or null. */
  place(): string | null;
  /** A new game with these mods on, and that game put in the old one's place. */
  open(mods: readonly string[]): Promise<Session>;
  swapIn(fresh: Session, mods: readonly string[]): Promise<void>;
}

/** The browser's file dialog: the chosen file, or null when it is cancelled. Rejects, with words for the player, when the browser refuses to open it. */
function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
    const done = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => done(null));
    document.body.append(input);
    if (!openFileDialog(input)) {
      input.remove();
      reject(new DialogRefused(S.rom.dialogRefused));
    }
  });
}

/** Opens the system's folder dialog (`webkitdirectory`): the folder's files, or null when the player cancels. */
function pickFolder(): Promise<File[] | null> {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true, hidden: true });
    const done = (files: File[] | null) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => done(input.files?.length ? [...input.files] : null));
    input.addEventListener('cancel', () => done(null));
    document.body.append(input);
    if (!openFileDialog(input)) {
      input.remove();
      reject(new DialogRefused(S.rom.dialogRefused));
    }
  });
}

/** Where the browser picks a folder: desktop browsers (phones offer files only, whatever the input asks). */
const FOLDER_PICKER = 'webkitdirectory' in HTMLInputElement.prototype && !matchMedia('(pointer: coarse)').matches;

/**
 * Why the mod `id` cannot be turned on beside the `on` ones for want of an add-on, or null: an add-on it needs is missing
 * or at another version, or (added after the mod was installed) lacks what the mod names of it.
 */
async function addonProblem(source: Pick<PackSource, 'load' | 'mods'>, on: readonly string[], id: string): Promise<string | null> {
  const mod = (await source.mods()).find((m) => m.id === id)!;
  if (mod.needs.length) return S.mods.needsAddon(mod.name, mod.needs[0]!);
  const packs = await source.load(toggleMod(on, id, true));
  const manifest = packs.find((p) => p.manifest.id === id)!.manifest;
  if (!Object.keys(manifest.dependencies).some((d) => d !== manifest.base)) return null;
  let broken: string[];
  try {
    broken = addonRefErrors(loadGamePacks(packs), manifest);
  } catch (e) {
    // The packs do not load together: turning it on says why.
    if (e instanceof PackError) return null;
    throw e;
  }
  return broken.length ? S.mods.brokenRefs(mod.name, broken.slice(0, 3).join('; ')) : null;
}

export function createDataActions(host: DataHost): { actions: DataActions; refresh(): Promise<void>; refreshCopies(): Promise<void>; cheatSave: Pick<NonNullable<AppSettings['cheats']>, 'lastSave' | 'keepSave'> } {
  const { source, saves, saveSlot, copy, imported, demo, session, mods, open, swapIn } = host;
  /** The mods the packs offer (read when the game starts and after a change): those that are on first, in load order. */
  let modList: ModRow[] = [];
  const refreshMods = async () => {
    const all = await source.mods();
    // Its `loadAfter` may put a mod later than the player did.
    const packs = mods().length ? resolvePackOrder(await source.load(mods()), ENGINE_VERSION).filter((p) => mods().includes(p.manifest.id)) : [];
    const info = (p: PackData) => all.find((m) => m.id === p.manifest.id)!;
    // The bundled ones load first and stand in no order for the player (pack-source.ts `load`).
    const own = packs.filter((p) => info(p).source !== 'bundled');
    const free = (a: PackData | undefined, b: PackData | undefined) => !!a && !!b && !b.manifest.loadAfter.includes(a.manifest.id);
    modList = [
      ...packs.map((p) => {
        const i = own.indexOf(p);
        return { ...info(p), on: true, ...(i < 0 ? {} : { order: { at: i + 1, of: own.length, up: free(own[i - 1], p), down: free(p, own[i + 1]) } }), also: alsoChanged(p, packs) };
      }),
      ...all.filter((m) => !mods().includes(m.id)).map((m) => ({ ...m, on: false })),
    ];
  };
  const also = (id: string) => (modList.find((m) => m.id === id)?.also ?? []).map((line) => ` ${line}`).join('');
  let earlier: CopyInfo[] = [];
  const refreshCopies = async () => {
    earlier = await copy.info();
  };
  /** Whether an earlier save was made with the mod. */
  const inEarlier = (id: string) => earlier.some((c) => c.save?.packs.some((p) => p.startsWith(`${id}@`)));
  /** The mods in a copy (the base game left out: it is always there). */
  const modsIn = (c: CopyInfo) => (c.save?.packs ?? []).map((p) => p.slice(0, p.lastIndexOf('@'))).filter((id) => id !== baseNs(session().game.registries));
  const agree = (json: string, change: PackChange, to: Session, ask: AskLoss, o: { copied: boolean; asked?: string }) =>
    agreeToLoss({ change, json, packs: to.game.loadOrder.map((p) => `${p.id}@${p.version}`), copy: o.copied ? copy : null, names: host.modNames(), ask, ...(o.asked === undefined ? {} : { asked: o.asked }) });
  /** At the title: `next` are on when the page opens again. The save is not touched (CONTINUE asks). */
  const setModsAtTitle = async (next: readonly string[], kept: (why: string) => string): Promise<string> => {
    try {
      loadGamePacks(await source.load(next));
    } catch (e) {
      if (e instanceof PackError) throw new Error(kept(packProblem(e, host.modNames())), { cause: e });
      throw e;
    }
    const err = source.remember!(next);
    if (err) throw new Error(kept(S.game.notRemembered(err)));
    return S.game.restarting;
  };
  /**
   * Rebuilds the game from the new pack set at the last save (one never saved: at its last idle moment). When the save cannot take the
   * new set (it still uses a mod turned off: game save.ts `savePackChange`), nothing changes and the error says why
   * (`kept`: the player's line, given the reason). Null when the save would lose something of another mod than `asked`
   * (the one with a new version, whose own question said it) and the player said no. `restored`: a mod has back what it kept in this save.
   */
  const setMods = async (next: readonly string[], asked: string, kept: (why: string) => string, ask: AskLoss): Promise<{ text: string; restored: boolean } | null> => {
    const saved = await saves.get(saveSlot);
    const save = saved ?? host.place();
    let fresh: Session;
    try {
      fresh = await open(next);
    } catch (e) {
      // The packs do not load together (two mods put an object with one localId into a zone): nothing changes.
      if (e instanceof PackError) throw new Error(kept(packProblem(e, host.modNames())), { cause: e });
      throw e;
    }
    const result = { text: S.game.newGameStarted, restored: false };
    if (save !== null) {
      try {
        const { change } = checkSave(saveFromJson(save), fresh.game.registries, fresh.game.loadOrder, fresh.game.labels);
        if (!(await agree(save, change, fresh, ask, { copied: true, asked }))) {
          fresh.dispose();
          return null;
        }
        await fresh.load(save);
        result.restored = change.restored.length > 0;
        result.text = change.dropped ? S.game.backAtSaveDropped(change.dropped) : result.restored ? S.game.backAtSaveRestored : saved === undefined ? S.game.backAtPlace : S.game.backAtSave;
      } catch (e) {
        fresh.dispose();
        if (e instanceof PackMismatchError) throw new Error(kept(e.closed ? S.johtoSave.turnOff(e.closed.place) : saveImportMessage(e, host.modNames())), { cause: e });
        throw e;
      }
    }
    await swapIn(fresh, next);
    return result;
  };
  /**
   * A new version of a mod that is on, in the old one's place: checked against the stored save first, then its files take
   * the old ones' and the game starts again. Whatever fails after that puts the old version back, which goes on. Null
   * when the player said no.
   */
  const update = async (mod: CheckedMod, was: string, ask: AskLoss): Promise<string | null> => {
    const { id, name, version } = mod.pack.manifest;
    const kept = (why: string) => S.mods.updateKept(name, was, why);
    let dropped = 0;
    try {
      const { registries, loaded, labels } = loadGamePacks((await source.load(mods())).map((p) => (p.manifest.id === id ? mod.pack : p)));
      for (const json of await host.stored()) dropped = Math.max(dropped, checkSave(saveFromJson(json), registries, loaded.order, labels).change.dropped);
    } catch (e) {
      if (e instanceof PackError) throw new Error(kept(packProblem(e, host.modNames())), { cause: e });
      if (e instanceof PackMismatchError) {
        const saved = e.needed.find((p) => p.startsWith(`${id}@`))?.slice(id.length + 1);
        throw new Error(kept(e.uses.length ? S.mods.updateInUse(whereUsed(e.uses, e.pokemon)) : saved ? S.mods.updateMajor(saved, version) : saveImportMessage(e, host.modNames())), { cause: e });
      }
      throw e;
    }
    // At the title the save is not touched: CONTINUE asks.
    const q = S.mods.updateAsk(name, was, version);
    if (!host.atTitle() && !(await ask(dropped ? { ...q, text: `${q.text} ${S.modSaves.leaveText(dropped)} ${S.modSaves.copied}`, loss: `${q.loss} ${S.modSaves.leaveLoss}` } : q))) return null;
    const old = (await source.installs.read(id))!;
    await source.installs.put(mod);
    let result: string | null = null;
    try {
      if (host.atTitle()) {
        (await open(mods())).dispose();
        result = S.game.restarting;
      } else result = (await setMods(mods(), id, (why) => why, ask))?.text ?? null;
    } catch (e) {
      // What the check at install did not find too (a picture this browser does not decode).
      throw new Error(kept((e as Error).message), { cause: e });
    } finally {
      if (result === null) await source.installs.put(old);
    }
    return result;
  };
  /** Whose saves were made with the mod: the one CONTINUE loads, else an earlier save, or neither. */
  const savedWith = async (id: string): Promise<'save' | 'earlier' | null> => {
    const has = (packs: readonly string[]) => packs.some((p) => p.startsWith(`${id}@`));
    if ((await host.stored()).some((json) => has(readSave(json)?.packs ?? []))) return 'save';
    return inEarlier(id) ? 'earlier' : null;
  };
  /** What the HeartGold import holds up (`DataActions` `addonHolds`): the packs without it and what needs it, and the save CONTINUE would load tried on them. */
  const addonHolds = async (): Promise<{ mods: string[]; save: { place: string } | { uses: string } | null }> => {
    const all = await source.load(mods());
    const needing = all.filter((p) => HEARTGOLD in p.manifest.dependencies);
    const held = { mods: needing.map((p) => p.manifest.name), save: null };
    const json = host.atTitle() ? await copy.latest() : ((suspendOn() ? host.place() : null) ?? (await saves.get(saveSlot)));
    if (json === undefined) return held;
    const { registries, loaded, labels } = loadGamePacks(all.filter((p) => p.manifest.id !== HEARTGOLD && !needing.includes(p)));
    try {
      checkSave(saveFromJson(json), registries, loaded.order, labels);
      return held;
    } catch (e) {
      if (!(e instanceof SaveError)) throw e;
      // What else a save may have wrong is not for this question.
      if (!(e instanceof PackMismatchError) || !e.uses.length) return held;
      const zone = nsOf((saveFromJson(json) as SaveEnvelope).state.player.zone);
      const place = zone === HEARTGOLD ? 'Johto' : needing.find((p) => p.manifest.id === zone)?.manifest.name;
      return { ...held, save: place ? { place } : { uses: whereUsed(e.uses, e.pokemon) } };
    }
  };
  const refresh = async () => {
    await refreshMods();
    await refreshCopies();
  };
  /** What the browser says about its storage, for Options > Data (an imported game only). */
  let storage: StorageStatus | null = null;
  const refreshStorage = async () => {
    storage = await storageStatus();
  };
  if (imported) void refreshStorage();
  let keptRom = imported?.keptRom ?? null;
  let keptHeartGold = imported?.keptHeartGold ?? null;
  /** The player's save. At the title nothing is played: what CONTINUE goes on from, a place never saved too. */
  const mine = () => (host.atTitle() ? copy.latest() : saves.get(saveSlot));
  const actions: DataActions = {
    async exportSave() {
      const json = await mine();
      if (json === undefined) throw new Error(S.game.saveFirst);
      downloadSave(json, source.scope);
      feature('save_export');
      return S.game.exported;
    },
    get exportCart() {
      if (baseNs(session().game.registries) !== 'platinum') return null;
      return async (sheet: ShowFacts) => {
        const json = await mine();
        if (json === undefined) throw new Error(S.game.saveFirst);
        const { file, facts } = await writeCart(json, session().game).catch((e: unknown) => {
          throw e instanceof SaveError ? new Error(saveImportMessage(e, host.modNames()), { cause: e }) : e;
        });
        if ((await sheet(S.cartExport.title, S.cartExport.text, [S.cartExport.download], facts)) === null) return '';
        downloadSave(file, source.scope);
        feature('sav_export');
        return S.cartExport.done;
      };
    },
    async importSave(ask, sheet, askLoss) {
      const file = await pickFile('.json,.sav,.dsv,.duc,.srm,.SaveRAM,.bin,application/json,application/octet-stream');
      if (!file) return '';
      if (file.size > MAX_SAVE_FILE) throw new Error(S.game.saveTooLarge);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let updating = false;
      // A cartridge's save (told by its content) is turned into one of ours, shown, and then goes the same way.
      const cart = isCartFile(bytes) ? await readCartSave(bytes, session().game, randomSeed(), await mine()) : null;
      const update = cart && typeof cart.update === 'object' ? cart.update : null;
      let text = cart ? JSON.stringify(cart.save) : new TextDecoder().decode(bytes);
      if (cart) {
        // Of the save here: into it, or in its place.
        const why = typeof cart.update === 'string' ? ` ${S.cartUpdate.refused[cart.update]}` : '';
        const choice = update ? await sheet(S.cartSave.title, S.cartUpdate.text, [S.cartUpdate.update, S.cartUpdate.replace], update.facts) : await sheet(S.cartSave.title, S.cartSave.text + why, [S.cartSave.use], cart.facts);
        if (choice === null) return '';
        updating = update !== null && choice === 0;
        if (updating) text = JSON.stringify(update!.save);
      }
      const refused = (e: unknown) => new Error(e instanceof SaveStorageFullError ? S.storage.importFull : saveImportMessage(e, host.modNames()), { cause: e });
      // Validated (strictly: shape, packs, ids) before the player is asked to give anything up for it.
      let change: PackChange;
      try {
        const { game } = session();
        change = checkSave(saveFromJson(text), game.registries, game.loadOrder, game.labels).change;
      } catch (e) {
        throw refused(e);
      }
      if (!(await ask(updating ? (host.atTitle() ? S.cartUpdate.askSaved : S.cartUpdate.askGame) : host.atTitle() ? S.game.replaceSaved : S.game.replaceGame))) return '';
      try {
        // At the title the file is stored as it is: CONTINUE asks. Then the player's game is kept, as the earlier save.
        if (host.atTitle()) await session().load(text);
        else if (!(await agree(text, change, session(), askLoss, { copied: false }))) return '';
        await copy.importing(saveToJson(saveFromJson(text) as SaveEnvelope), host.atTitle(), updating);
        if (!host.atTitle()) {
          await refreshCopies();
          await session().load(text);
        }
      } catch (e) {
        throw refused(e);
      }
      feature(cart ? 'sav_import' : 'save_import');
      if (!host.atTitle()) {
        await host.loadedSave();
        // The load closes the OPTIONS app that asked, so the line goes where it is still read.
        const text = S.game.loadedSave;
        host.notice(text);
        return text;
      }
      // The title read its save when it opened: start again so CONTINUE shows this one.
      reopen();
      return S.game.savedRestarting;
    },
    demo: demo
      ? {
          async leave() {
            demo.leave();
            return '';
          },
        }
      : null,
    rom: imported && {
      addon: imported.addon,
      storage: {
        line: () => (storage ? storageLine(storage) : S.game.checkingStorage),
        async keep() {
          const kept = await requestPersistence();
          await refreshStorage();
          return kept ? S.game.keepDone : S.game.keepRefused;
        },
      },
      async reimport() {
        const file = await pickFile('.nds,application/octet-stream');
        if (file) await imported.importRom(file, false);
        return '';
      },
      async addAddon() {
        if (keptHeartGold !== null) return imported.convertHeartGold(), '';
        const file = await pickFile('.nds,application/octet-stream');
        if (file) await imported.importRom(file, true);
        return '';
      },
      addonHolds,
      async removeAddon() {
        await imported.removeAddon();
        return '';
      },
      kept: {
        size: () => (keptRom === null ? null : formatBytes(keptRom)),
        async remove() {
          await imported.forgetRom();
          keptRom = null;
          await refreshStorage();
          return S.game.romForgotten;
        },
      },
      keptHeartGold: {
        size: () => (keptHeartGold === null ? null : formatBytes(keptHeartGold)),
        async remove() {
          await imported.forgetHeartGold();
          keptHeartGold = null;
          await refreshStorage();
          return S.heartGoldCopy.forgotten;
        },
      },
      async remove() {
        await imported.remove();
        return '';
      },
    },
    get earlier() {
      if (!source.remember) return [];
      return earlier.map((c) => ({
        save: c.save && {
          when: c.save.savedAt.toLocaleString(wordsLanguage(), { dateStyle: 'medium', timeStyle: 'short' }),
          player: c.save.player,
          mods: packNames(modsIn(c), new Map([...c.save.names, ...host.modNames()])),
        },
        async restore() {
          // Its mods, those this browser still has, in the order it was made with; the page opens with them. One that
          // cannot be read names none: the mods stay as they are.
          const ids = c.save ? modsIn(c).filter((id) => modList.some((m) => m.id === id && !m.needs.length)) : mods();
          await copy.restore(c.slot);
          const err = source.remember!(ids);
          if (err) console.warn(`the mods of the earlier save are not on: ${err}`);
          host.openAgain();
          return S.game.restarting;
        },
      }));
    },
    mods: {
      list: () => modList,
      atTitle: source.remember !== undefined,
      async set(id, on, ask) {
        const { name, source: from } = modList.find((m) => m.id === id)!;
        // A mod that does not come with OpenSinnoh is the player's own business.
        const count = () => on && from === 'bundled' && feature('adventure', id);
        const lacks = on ? await addonProblem(source, mods(), id) : null;
        if (lacks) throw new Error(S.game.modKept(true, name, lacks));
        const next = toggleMod(mods(), id, on);
        const kept = (why: string) => S.game.modKept(on, name, why);
        if (host.atTitle()) {
          const text = await setModsAtTitle(next, kept);
          if (id === JOHTO) storeJohto(on);
          count();
          host.openAgain();
          return text;
        }
        const result = await setMods(next, '', kept, ask);
        if (result === null) return S.modSaves.stayed;
        if (id === JOHTO) storeJohto(on);
        count();
        await refresh();
        const hint = on && !result.restored && inEarlier(id) ? ` ${S.modSaves.copyHasIt(name)}` : '';
        const text = `${S.game.modToggled(on, name, result.text)}${also(id)}${hint}`;
        // The restart closes the OPTIONS app that asked.
        host.notice(text);
        return text;
      },
      async move(id, up, ask) {
        const row = modList.find((m) => m.id === id)!;
        const own = moveMod(modList.filter((m) => m.order).map((m) => m.id), id, up);
        const next = [...modList.filter((m) => m.on && !m.order).map((m) => m.id), ...own];
        const kept = (why: string) => S.mods.moveKept(row.name, why);
        if (host.atTitle()) {
          const text = await setModsAtTitle(next, kept);
          host.openAgain();
          return text;
        }
        const result = await setMods(next, '', kept, ask);
        if (result === null) return S.modSaves.stayed;
        await refresh();
        const text = `${S.mods.moved(row.name, own.indexOf(id) + 1, own.length)} ${result.text}${also(id)}`;
        host.notice(text);
        return text;
      },
      savedWith,
      folders: FOLDER_PICKER,
      async install(from, ask) {
        try {
          let files: ModFiles;
          if (from === 'zip') {
            const file = await pickFile('.zip,application/zip');
            if (!file) return '';
            if (file.size > MAX_MOD_MB * 1024 * 1024) throw new ModRefused(S.mods.tooLarge(MAX_MOD_MB));
            files = zipFiles(new Uint8Array(await file.arrayBuffer()));
          } else {
            const picked = await pickFolder();
            if (!picked) return '';
            files = await folderFiles(picked);
          }
          const mod = await source.installs.check(files);
          const { id, name, version } = mod.pack.manifest;
          const before = modList.find((m) => m.id === id);
          if (before?.on && before.source === 'installed') {
            const title = host.atTitle();
            const result = await update(mod, before.version, ask);
            if (result === null) return S.modSaves.stayed;
            if (title) {
              host.openAgain();
              return result;
            }
            await refresh();
            const text = `${S.mods.updated(name, before.version, version)} ${result}`;
            host.notice(text);
            return text;
          }
          // Another major than the save's: the save takes the old one only, and this is where it goes.
          const saved = before && !before.on ? (await host.stored()).flatMap((json) => readSave(json)?.packs ?? []).find((p) => p.startsWith(`${id}@`)) : undefined;
          const savedVersion = saved?.slice(id.length + 1);
          if (savedVersion && savedVersion.split('.')[0] !== version.split('.')[0] && !(await ask(S.mods.newMajor(name, savedVersion, version)))) return S.modSaves.stayed;
          const was = await source.installs.put(mod);
          await refreshMods();
          const row = modList.find((m) => m.id === id)!;
          const need = row.needs[0];
          const done = was !== null ? S.mods.updated(name, was, version) : need ? S.mods.installedNeeds(name, version, S.mods.addonName(need.id)) : S.mods.installed(name, version);
          // A running dev server's mod with this id wins over the installed one (pack-source.ts): said, not hidden.
          return row.source === 'dev' ? `${done} ${S.mods.devServed(name)}` : done;
        } catch (e) {
          if (e instanceof ModRefused) throw new Error(S.mods.refused(e.message), { cause: e });
          if (storageRefused(e)) throw new Error(S.mods.noRoom, { cause: e });
          throw e;
        }
      },
      async remove(id, ask) {
        const mod = modList.find((m) => m.id === id)!;
        const next = toggleMod(mods(), id, false);
        const kept = (why: string) => S.mods.removeKept(mod.name, why);
        // An enabled mod is turned off first, by the save rules (refused while the save still uses it); at the title for the next start.
        const result = !mod.on ? '' : host.atTitle() ? await setModsAtTitle(next, kept) : ((await setMods(next, '', kept, ask))?.text ?? null);
        if (result === null) return S.modSaves.stayed;
        try {
          await source.installs.remove(id);
        } finally {
          await refresh();
        }
        const text = mod.on ? `${S.mods.removed(mod.name)} ${result}` : S.mods.removed(mod.name);
        // Turning it off restarted the game, which closed the OPTIONS app that asked.
        if (mod.on && host.atTitle()) host.openAgain();
        else if (mod.on) host.notice(text);
        return text;
      },
    },
  };
  /** This adventure's save, or undefined: a new game not saved yet may stand over another one's. */
  const ownSave = async () => {
    const json = await saves.get(saveSlot);
    const { tick, seed, trainerId } = session().game.state;
    return json === undefined || otherAdventure(json, JSON.stringify({ state: { tick, seed, trainerId } })) ? undefined : json;
  };
  /** What the Cheats page asks about the save before cheats are turned on (ui/cheats.ts). */
  const cheatSave = {
    lastSave: async () => (await ownSave()) !== undefined,
    async keepSave() {
      const json = await ownSave();
      const kept = json !== undefined && (await copy.keep(json, readSave(json)?.packs ?? []));
      await refreshCopies();
      return kept;
    },
  };
  return { actions, refresh, refreshCopies, cheatSave };
}
