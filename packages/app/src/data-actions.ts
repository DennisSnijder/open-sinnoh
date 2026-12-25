/**
 * OPTIONS > DATA (ui/settings.ts `DataActions`): the save file's export and import, the imported game and its HGSS add-on,
 * and the mods. Each action answers with the line the row shows, or throws the player's line.
 */
import { PackError } from '@opensinnoh/core';
import { baseNs, type SaveEnvelope } from '@opensinnoh/contracts';
import { checkSave, loadGamePacks, PackMismatchError, saveFromJson, type IndexedDbSaveStore, type PackChange } from '@opensinnoh/game';
import { isCartFile, readCartSave } from './cart-save.ts';
import { DialogRefused, openFileDialog } from './file-dialog.ts';
import type { GameOptions } from './game-view.ts';
import { JOHTO, storeJohto } from './johto.ts';
import { addonRefErrors, folderFiles, MAX_MOD_MB, ModRefused, zipFiles, type ModFiles } from './mod-install.ts';
import { randomSeed } from './new-game.ts';
import { toggleMod, type PackSource } from './pack-source.ts';
import { requestPersistence, storageLine, storageStatus, type StorageStatus } from './platform.ts';
import { agreeToLoss, packNames, type CopyInfo, type SaveCopy } from './save-copy.ts';
import { saveImportMessage } from './save-errors.ts';
import type { Session } from './boot.ts';
import { storageRefused } from './store.ts';
import { language, S } from './strings/index.ts';
import type { AskLoss, DataActions, ModRow } from './ui/settings.ts';

const MAX_SAVE_FILE = 2 * 1024 * 1024;

export interface DataHost extends Pick<GameOptions, 'imported' | 'demo'> {
  source: PackSource;
  saves: IndexedDbSaveStore;
  saveSlot: string;
  session(): Session;
  /** The mods that are on. */
  mods(): readonly string[];
  atTitle(): boolean;
  /** The save from before the mods changed (save-copy.ts), and the mods' names by id. */
  copy: SaveCopy;
  modNames(): ReadonlyMap<string, string>;
  /** Opens the page again at the title. */
  openAgain(): void;
  /** Says it over the game: a load or a rebuild closed the OPTIONS app that asked. */
  notice(text: string): void;
  /** The player's save took the game's place: the suspend point goes. */
  loadedSave(): Promise<void>;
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

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createDataActions(host: DataHost): { actions: DataActions; refresh(): Promise<void> } {
  const { source, saves, saveSlot, copy, imported, demo, session, mods, open, swapIn } = host;
  /** The mods the packs offer, with whether each is on (read when the game starts and after a change). */
  let modList: ModRow[] = [];
  const refreshMods = async () => {
    modList = (await source.mods()).map((m) => ({ ...m, on: mods().includes(m.id) }));
  };
  let earlier: CopyInfo | null = null;
  const refreshCopy = async () => {
    earlier = await copy.info();
  };
  /** The mods in the copy (the base game left out: it is always there). */
  const earlierMods = () => earlier!.packs.map((p) => p.slice(0, p.lastIndexOf('@'))).filter((id) => id !== baseNs(session().game.registries));
  const agree = (json: string, change: PackChange, to: Session, ask: AskLoss, o: { copied: boolean; asked?: string }) =>
    agreeToLoss({ change, json, packs: to.game.loadOrder.map((p) => `${p.id}@${p.version}`), copy: o.copied ? copy : null, names: host.modNames(), ask, ...(o.asked === undefined ? {} : { asked: o.asked }) });
  /** At the title: `next` are on when the page opens again. The save is not touched (CONTINUE asks). */
  const setModsAtTitle = async (next: readonly string[], kept: (why: string) => string): Promise<string> => {
    try {
      loadGamePacks(await source.load(next));
    } catch (e) {
      if (e instanceof PackError) throw new Error(kept(e.message), { cause: e });
      throw e;
    }
    const err = source.remember!(next);
    if (err) throw new Error(kept(S.game.notRemembered(err)));
    return S.game.restarting;
  };
  /**
   * Rebuilds the game from the new pack set at the last save (a new game without one). When the save cannot take the
   * new set (it still uses a mod turned off: game save.ts `savePackChange`), nothing changes and the error says why
   * (`kept`: the player's line, given the reason). Null when the save would lose something of another mod than `asked`
   * (the one being turned off) and the player said no.
   */
  const setMods = async (next: readonly string[], asked: string, kept: (why: string) => string, ask: AskLoss): Promise<string | null> => {
    const save = (await saves.get(saveSlot)) ?? null;
    let fresh: Session;
    try {
      fresh = await open(next);
    } catch (e) {
      // The packs do not load together (two mods put an object with one localId into a zone): nothing changes.
      if (e instanceof PackError) throw new Error(kept(e.message), { cause: e });
      throw e;
    }
    let result = S.game.newGameStarted;
    if (save !== null) {
      try {
        const { change } = checkSave(saveFromJson(save), fresh.game.registries, fresh.game.loadOrder, fresh.game.labels);
        if (!(await agree(save, change, fresh, ask, { copied: true, asked }))) {
          fresh.dispose();
          return null;
        }
        await fresh.load(save);
        result = change.dropped ? S.game.backAtSaveDropped(change.dropped) : S.game.backAtSave;
      } catch (e) {
        fresh.dispose();
        if (e instanceof PackMismatchError) throw new Error(kept(saveImportMessage(e)), { cause: e });
        throw e;
      }
    }
    await swapIn(fresh, next);
    return result;
  };
  const refresh = async () => {
    await refreshMods();
    await refreshCopy();
  };
  /** What the browser says about its storage, for Options > Data (an imported game only). */
  let storage: StorageStatus | null = null;
  const refreshStorage = async () => {
    storage = await storageStatus();
  };
  if (imported) void refreshStorage();
  const actions: DataActions = {
    async exportSave() {
      const json = await saves.get(saveSlot);
      if (json === undefined) throw new Error(S.game.saveFirst);
      download(`opensinnoh-${source.scope === null ? '' : `${source.scope}-`}save-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
      return S.game.exported;
    },
    async importSave(ask, review, askLoss) {
      const file = await pickFile('.json,.sav,.dsv,application/json,application/octet-stream');
      if (!file) return '';
      if (file.size > MAX_SAVE_FILE) throw new Error(S.game.saveTooLarge);
      const bytes = new Uint8Array(await file.arrayBuffer());
      // A cartridge's save (told by its content) is turned into one of ours, shown, and then goes the same way.
      const cart = isCartFile(bytes) ? await readCartSave(bytes, session().game, randomSeed()) : null;
      if (cart && !(await review(cart.facts))) return '';
      if (!(await ask(host.atTitle() ? S.game.replaceSaved : S.game.replaceGame))) return '';
      const text = cart ? JSON.stringify(cart.save) : new TextDecoder().decode(bytes);
      // Loading validates it (strictly: shape, packs, ids) before anything is kept.
      try {
        const { game } = session();
        // At the title the file is stored as it is: CONTINUE asks.
        if (!host.atTitle() && !(await agree(text, checkSave(saveFromJson(text), game.registries, game.loadOrder, game.labels).change, session(), askLoss, { copied: false }))) return '';
        await session().load(text);
      } catch (e) {
        throw new Error(saveImportMessage(e), { cause: e });
      }
      await host.loadedSave();
      if (!host.atTitle()) {
        // The load closes the OPTIONS app that asked, so the line goes where it is still read.
        const text = S.game.loadedSave;
        host.notice(text);
        return text;
      }
      await copy.replace(saveFromJson(text) as SaveEnvelope);
      // The title read its save when it opened: start again so CONTINUE shows this one.
      location.reload();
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
        const file = await pickFile('.nds,application/octet-stream');
        if (file) await imported.importRom(file, true);
        return '';
      },
      async removeAddon() {
        await imported.removeAddon();
        return '';
      },
      async remove() {
        await imported.remove();
        return '';
      },
    },
    get earlier() {
      if (!earlier || !source.remember) return null;
      const when = earlier.savedAt.toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'short' });
      return {
        when,
        mods: packNames(earlierMods(), host.modNames()),
        async restore() {
          // Its mods, those this browser still has, in the order it was made with; the page opens with them.
          const ids = earlierMods().filter((id) => modList.some((m) => m.id === id && !m.needs.length));
          await copy.restore();
          const err = source.remember!(ids);
          if (err) console.warn(`the mods of the earlier save are not on: ${err}`);
          host.openAgain();
          return S.game.restarting;
        },
      };
    },
    mods: {
      list: () => modList,
      atTitle: source.remember !== undefined,
      async set(id, on, ask) {
        const name = modList.find((m) => m.id === id)!.name;
        const lacks = on ? await addonProblem(source, mods(), id) : null;
        if (lacks) throw new Error(S.game.modKept(true, name, lacks));
        const next = toggleMod(mods(), id, on);
        const kept = (why: string) => S.game.modKept(on, name, why);
        if (host.atTitle()) {
          const text = await setModsAtTitle(next, kept);
          if (id === JOHTO) storeJohto(on);
          host.openAgain();
          return text;
        }
        const result = await setMods(next, id, kept, ask);
        if (result === null) return S.modSaves.stayed;
        if (id === JOHTO) storeJohto(on);
        await refresh();
        const hint = on && earlier?.packs.some((p) => p.startsWith(`${id}@`)) ? ` ${S.modSaves.copyHasIt(name)}` : '';
        const text = `${S.game.modToggled(on, name, result)}${hint}`;
        // The restart closes the OPTIONS app that asked.
        host.notice(text);
        return text;
      },
      folders: FOLDER_PICKER,
      async install(from) {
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
          if (mods().includes(id)) throw new ModRefused(S.mods.isOn(name));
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
        const result = !mod.on ? '' : host.atTitle() ? await setModsAtTitle(next, kept) : await setMods(next, id, kept, ask);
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
  return { actions, refresh };
}
