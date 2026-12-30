/**
 * The original game's own save code, run out of the player's ROM (tests/nds-cpu.ts), to check our cartridge files against:
 * what a new game's save holds, which blocks of a file it loads, and what it reads there. The routines are found from the
 * save table and by who calls whom (the decompilation's `src/savedata.c` in its order), so every build of the game works.
 */
import { NitroFs } from '@opensinnoh/nds';
import { NdsCpu } from './nds-cpu.ts';

const TABLE = 38;
/** The save's parts by their number in the table. */
export const TABLE_PARTS = ['system', 'player', 'party', 'bag', 'varsFlags', 'poketch', 'field', 'pokedex', 'daycare', 'palPad', 'misc', 'objects', 'underground', 'regulation', 'imageClips', 'mailbox', 'poffins', 'mixedRng', 'journal', 'trainerCase', 'records', 'seals', 'chatot', 'frontier', 'ribbons', 'encounters', 'globalTrade', 'tv', 'rankings', 'wifiList', 'wifiHistory', 'mysteryGift', 'palPark', 'linkContest', 'words', 'email', 'plaza', 'boxes'] as const;
const BODY_AT = 20;
const BODY_SIZE = 0x20000;

export class OriginalSave {
  readonly cpu: NdsCpu;
  /** 512 KiB of flash, as the card has it. */
  flash: Uint8Array = new Uint8Array(0x80000).fill(0xff);
  /** The game's SaveData in memory. */
  private data = 0;
  private readonly table: number;
  private readonly routine: { init: number; clear: number; save: number; extra: number; getValue: number };

  constructor(rom: Uint8Array) {
    const fs = new NitroFs(rom);
    const cpu = (this.cpu = new NdsCpu(fs));
    const base = fs.header.arm9RamAddress;
    const end = base + fs.arm9Code().length - TABLE * 16;
    const isTable = (at: number) => Array.from({ length: TABLE }, (_, i) => cpu.u32(at + i * 16) === i && cpu.u32(at + i * 16 + 4) === (i === TABLE - 1 ? 1 : 0)).every(Boolean);
    this.table = base;
    while (this.table < end && !isTable(this.table)) this.table += 4;
    if (this.table >= end) throw new Error('no save table in this ROM');

    const calls = (at: number) => cpu.callsOf(at);
    /** The routine that starts nearest before or after an address (each starts with one push of the return address). */
    const beside = (at: number, step: 2 | -2) => {
      let a = at & ~1;
      do a += step;
      while (cpu.u16(a) >> 8 !== 0xb5);
      return a | 1;
    };
    // TVBroadcast_Init ends in SaveData_SetChecksum, whose first call is SaveData_Ptr; SaveData_Init stands before that.
    const init = beside(calls(calls(this.initOf('tv'))[1]!)[0]!, -2);
    const [heapAlloc, , backupType, , , , loadCheck, load, extraLoadCheck, clear] = calls(init) as number[] & { length: 10 };
    const [allocAtEnd, , cardLoad, , , , , , , , , , heapFree] = calls(loadCheck!);
    // SaveData_Load is the first after it that starts by loading; SaveData_Save the next.
    let loads = init;
    do loads = beside(loads, 2);
    while (calls(loads)[0] !== load);
    // SaveDataExtra_LoadCheck reads the extra blocks with SaveDataExtra_Mirror; SaveDataExtra_Get stands before that.
    this.routine = { init, clear: clear!, save: beside(loads, 2), extra: beside(calls(extraLoadCheck!)[3]!, -2), getValue: calls(this.initOf('palPark'))[2]! };
    // SaveData_Save erases the footers of a card never saved on with SaveData_CardSave: that starts a write and waits for its end.
    const [startWrite, waitWrite] = calls(calls(calls(this.routine.save)[1]!)[2]!);

    cpu.hook(heapAlloc!, () => cpu.alloc(cpu.r[1]!));
    cpu.hook(allocAtEnd!, () => cpu.alloc(cpu.r[1]!));
    cpu.hook(heapFree!, () => {});
    cpu.hook(backupType!, () => 1);
    cpu.hook(cardLoad!, () => {
      const [from, to, size] = cpu.r as unknown as [number, number, number];
      cpu.bytes(to, size).set(this.flash.subarray(from, from + size));
      return 1;
    });
    cpu.hook(startWrite!, () => {
      const [to, from, size] = cpu.r as unknown as [number, number, number];
      this.flash.set(cpu.bytes(from, size), to);
      return 1;
    });
    cpu.hook(waitWrite!, () => {
      cpu.w32(cpu.r[2]!, 1);
      return 1;
    });
    // GameTime_Clear asks the clock first: 1 June 2009, 12:00, as RTCDate (year, month, day, weekday) and RTCTime.
    cpu.hook(calls(calls(this.initOf('system'))[1]!)[0]!, () => {
      [9, 6, 1, 1].forEach((v, i) => cpu.w32(cpu.r[0]! + i * 4, v));
      [12, 0, 0].forEach((v, i) => cpu.w32(cpu.r[1]! + i * 4, v));
    });
    // PCBoxes_Init reads the boxes' names from the text files: left out.
    cpu.hook(calls(calls(this.initOf('boxes'))[0]!)[1]!, () => 0);
    // The table of the game's CRC-16, made at start-up by the routine after CalcCRC16Checksum.
    cpu.call(beside(calls(calls(this.initOf('tv'))[1]!)[3]!, 2), 0);
    cpu.keep();
    this.start(this.flash);
  }

  private initOf = (part: (typeof TABLE_PARTS)[number]): number => this.cpu.u32(this.table + TABLE_PARTS.indexOf(part) * 16 + 12);

  /** Turns the game on with this card in: 0 when it loads the newest save whole, else its own bits for what is damaged; null when it finds no save. */
  start(flash: Uint8Array): number | null {
    this.flash = flash;
    this.cpu.reset();
    this.data = this.cpu.call(this.routine.init);
    return this.cpu.u32(this.data + 4) ? this.cpu.u32(this.data + 16) : null;
  }

  /** The save as the game holds it in memory: the general block, then the boxes'. */
  body = (): Uint8Array => this.cpu.bytes(this.data + BODY_AT, BODY_SIZE).slice();

  /** Starts a new game's save (what NEW GAME clears it to, before the introduction writes its own). */
  newGame(): Uint8Array {
    this.cpu.call(this.routine.clear, this.data);
    return this.body();
  }

  /** Saves, as the player's SAVE does: a new general block, and the boxes' when they changed since. 2: done. */
  save = (): number => this.cpu.call(this.routine.save, this.data);

  /** The Hall of Fame as the game finds it, null when it starts an empty one. */
  hallOfFame = (): Uint8Array | null => this.extra(0, 0x2ab0);
  /** The Battle Hall's list of streaks, the same way. */
  battleHall = (): Uint8Array | null => this.extra(1, 0xba0);

  private extra(id: number, size: number): Uint8Array | null {
    const result = this.cpu.alloc(4);
    const at = this.cpu.call(this.routine.extra, this.data, 0, id, result);
    return this.cpu.u32(result) === 1 ? this.cpu.bytes(at, size).slice() : null;
  }

  /** What the game reads of a Pokémon (Pokemon_GetValue with a MON_DATA_* number); `at` its place in the body. */
  value = (at: number, what: number, into = 0): number => this.cpu.call(this.routine.getValue, this.data + BODY_AT + at, what, into);
}
