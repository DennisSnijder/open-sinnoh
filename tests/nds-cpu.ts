/**
 * A small interpreter of the DS's main processor (ARMv5TE, ARM and Thumb), for tests that run a game's own code out of the
 * player's ROM: no hardware, no timing. What a routine needs of the system (memory, the card, the clock) a test puts in
 * its place with `hook`. An instruction it does not know throws, so a wrong turn never passes for a result.
 */
import type { NitroFs } from '@opensinnoh/nds';

const RAM = 0x02000000;
const RAM_SIZE = 0x1000000;
const ITCM = 0x01ff8000;
const ITCM_SIZE = 0x8000;
/** Returning here ends a `call`. */
const DONE = 0x00000fff;
const STACK = 0x027e3f00;
const HEAP = 0x02600000;

export class NdsCpu {
  readonly r = new Uint32Array(16);
  private readonly ram = new Uint8Array(RAM_SIZE);
  private readonly itcm = new Uint8Array(ITCM_SIZE);
  private readonly ramView = new DataView(this.ram.buffer);
  private readonly itcmView = new DataView(this.itcm.buffer);
  private n = false;
  private z = false;
  private c = false;
  private v = false;
  private thumb = false;
  private readonly hooks = new Map<number, (cpu: NdsCpu) => number | void>();
  private heap = HEAP;
  private kept = HEAP;
  steps = 0;

  /** The game's main program in memory as its start-up code leaves it (the fast memory's part copied there). */
  constructor(fs: NitroFs) {
    const code = fs.arm9Code();
    const base = fs.header.arm9RamAddress;
    this.ram.set(code, base - RAM);
    const view = new DataView(code.buffer, code.byteOffset, code.byteLength);
    // The SDK's module parameters end in its two marks; before them: the autoload list's start and end, the autoloads' data.
    let at = 0;
    while (view.getUint32(at, true) !== 0xdec00621 || view.getUint32(at + 4, true) !== 0x2106c0de) at += 4;
    const word = (i: number) => view.getUint32(at - 28 + i * 4, true);
    let from = word(2) - base;
    for (let p = word(0) - base; p < word(1) - base; p += 12) {
      const [to, size] = [view.getUint32(p, true), view.getUint32(p + 4, true)];
      const [mem, start] = this.where(to);
      new Uint8Array(mem.buffer).set(code.subarray(from, from + size), start);
      from += size;
    }
  }

  private where(address: number): [DataView, number] {
    const a = address >>> 0;
    if (a >= RAM && a < RAM + RAM_SIZE) return [this.ramView, a - RAM];
    if (a >= ITCM && a < ITCM + ITCM_SIZE) return [this.itcmView, a - ITCM];
    throw new Error(`no memory at ${a.toString(16)} (pc ${this.r[15]!.toString(16)})`);
  }

  private io = (a: number): boolean => a >>> 24 === 4;
  u8 = (a: number): number => (this.io(a) ? 0 : ((m) => m[0].getUint8(m[1]))(this.where(a)));
  u16 = (a: number): number => (this.io(a) ? 0 : ((m) => m[0].getUint16(m[1], true))(this.where(a & ~1)));
  u32 = (a: number): number => (this.io(a) ? 0 : ((m) => m[0].getUint32(m[1], true))(this.where(a & ~3)));
  w8 = (a: number, x: number): void => void (this.io(a) || ((m) => m[0].setUint8(m[1], x))(this.where(a)));
  w16 = (a: number, x: number): void => void (this.io(a) || ((m) => m[0].setUint16(m[1], x, true))(this.where(a & ~1)));
  w32 = (a: number, x: number): void => void (this.io(a) || ((m) => m[0].setUint32(m[1], x, true))(this.where(a & ~3)));
  /** The memory itself at an address: writes go through. */
  bytes = (a: number, size: number): Uint8Array => ((m) => new Uint8Array(m[0].buffer, m[1], size))(this.where(a));

  /** Memory nothing else uses, zeroed. */
  alloc(size: number): number {
    const at = this.heap;
    this.heap += (size + 31) & ~31;
    this.bytes(at, size).fill(0);
    return at;
  }

  /** Gives the memory of `alloc` back, but what was there at the last `keep`. */
  reset(): void {
    this.heap = this.kept;
  }
  keep(): void {
    this.kept = this.heap;
  }

  /** Runs `f` in a routine's place; what it returns is the routine's answer. */
  hook(address: number, f: (cpu: NdsCpu) => number | void): void {
    this.hooks.set(address & ~1, f);
  }

  /** Calls a routine (bit 0 set: Thumb) with up to four arguments, more on the stack. */
  call(address: number, ...args: number[]): number {
    const saved = this.r.slice();
    const r = this.r;
    r[13] = (saved[13] || STACK) - 64;
    args.slice(4).forEach((a, i) => this.w32(r[13]! + i * 4, a));
    args.slice(0, 4).forEach((a, i) => (r[i] = a));
    r[14] = DONE;
    const was = this.thumb;
    this.jump(address);
    while (r[15] !== (DONE & ~1)) this.step();
    const result = r[0]!;
    r.set(saved);
    this.thumb = was;
    return result;
  }

  private jump(address: number): void {
    this.thumb = (address & 1) === 1;
    this.r[15] = address & (this.thumb ? ~1 : ~3);
  }

  private step(): void {
    const pc = this.r[15]!;
    const hook = this.hooks.get(pc);
    if (hook) {
      const back = this.r[14]!;
      const answer = hook(this);
      if (answer !== undefined) this.r[0] = answer;
      return this.jump(back);
    }
    if (++this.steps > 4e9) throw new Error('runs for ever');
    if (this.thumb) this.stepThumb(this.u16(pc), pc);
    else this.stepArm(this.u32(pc), pc);
  }

  // ---------------------------------------------------------------- arithmetic

  private nz(x: number): number {
    const v = x >>> 0;
    this.n = v >>> 31 === 1;
    this.z = v === 0;
    return v;
  }
  private add(a: number, b: number, carry: 0 | 1, flags: boolean): number {
    const sum = (a >>> 0) + (b >>> 0) + carry;
    const v = sum >>> 0;
    if (flags) {
      this.nz(v);
      this.c = sum > 0xffffffff;
      this.v = ((a ^ v) & (b ^ v)) >>> 31 === 1;
    }
    return v;
  }
  private sub = (a: number, b: number, flags: boolean, carry: 0 | 1 = 1): number => this.add(a, ~b >>> 0, carry, flags);

  /** A shift with its carry out; `byRegister` keeps an amount of 0 as none (an immediate 0 means 32 for the right shifts). */
  private shift(type: number, x: number, amount: number, byRegister: boolean): [number, boolean] {
    if (byRegister && amount === 0) return [x >>> 0, this.c];
    if (type === 0) return amount === 0 ? [x >>> 0, this.c] : amount < 32 ? [(x << amount) >>> 0, ((x >>> (32 - amount)) & 1) === 1] : [0, amount === 32 && (x & 1) === 1];
    if (type === 1) {
      const by = amount || 32;
      return by < 32 ? [x >>> by, ((x >>> (by - 1)) & 1) === 1] : [0, by === 32 && x >>> 31 === 1];
    }
    if (type === 2) {
      const by = amount || 32;
      return by < 32 ? [(x >> by) >>> 0, ((x >>> (by - 1)) & 1) === 1] : [(x >> 31) >>> 0, x >>> 31 === 1];
    }
    if (amount === 0) return [((this.c ? 0x80000000 : 0) | (x >>> 1)) >>> 0, (x & 1) === 1];
    const by = amount & 31;
    const v = by ? ((x >>> by) | (x << (32 - by))) >>> 0 : x >>> 0;
    return [v, v >>> 31 === 1];
  }

  private met(cond: number): boolean {
    const { n, z, c, v } = this;
    switch (cond >> 1) {
      case 0: return (cond & 1) === 0 ? z : !z;
      case 1: return (cond & 1) === 0 ? c : !c;
      case 2: return (cond & 1) === 0 ? n : !n;
      case 3: return (cond & 1) === 0 ? v : !v;
      case 4: return (cond & 1) === 0 ? c && !z : !c || z;
      case 5: return (cond & 1) === 0 ? n === v : n !== v;
      case 6: return (cond & 1) === 0 ? !z && n === v : z || n !== v;
      default: return true;
    }
  }

  private unknown(op: number, pc: number): never {
    throw new Error(`${this.thumb ? 'thumb' : 'arm'} ${op.toString(16)} at ${pc.toString(16)}`);
  }

  // ---------------------------------------------------------------- Thumb

  private stepThumb(op: number, pc: number): void {
    const r = this.r;
    r[15] = pc + 2;
    const [d, s, m] = [op & 7, (op >> 3) & 7, (op >> 6) & 7];
    const d8 = (op >> 8) & 7;
    const imm8 = op & 0xff;
    switch (op >> 12) {
      case 0:
      case 1: {
        const kind = (op >> 11) & 3;
        if (kind < 3) {
          const [v, c] = this.shift(kind, r[s]!, (op >> 6) & 31, false);
          r[d] = this.nz(v);
          this.c = c;
          return;
        }
        const other = op & 0x400 ? m : r[m]!;
        r[d] = op & 0x200 ? this.sub(r[s]!, other, true) : this.add(r[s]!, other, 0, true);
        return;
      }
      case 2: {
        if (op & 0x800) this.sub(r[d8]!, imm8, true);
        else r[d8] = this.nz(imm8);
        return;
      }
      case 3:
        r[d8] = op & 0x800 ? this.sub(r[d8]!, imm8, true) : this.add(r[d8]!, imm8, 0, true);
        return;
      case 4: {
        if (op & 0x800) {
          r[d8] = this.u32(((pc + 4) & ~3) + imm8 * 4);
          return;
        }
        if (op & 0x400) {
          const [hd, hs] = [(op & 7) | ((op >> 4) & 8), (op >> 3) & 15];
          const value = hs === 15 ? pc + 4 : r[hs]!;
          const kind = (op >> 8) & 3;
          if (kind === 3) {
            if (op & 0x80) r[14] = (pc + 2) | 1;
            return this.jump(value);
          }
          const to = hd === 15 ? pc + 4 : r[hd]!;
          if (kind === 1) return void this.sub(to, value, true);
          const result = kind === 0 ? (to + value) >>> 0 : value;
          if (hd === 15) r[15] = result & ~1;
          else r[hd] = result;
          return;
        }
        return this.thumbAlu((op >> 6) & 15, d, s);
      }
      case 5: {
        const a = (r[s]! + r[m]!) >>> 0;
        switch ((op >> 9) & 7) {
          case 0: return this.w32(a, r[d]!);
          case 1: return this.w16(a, r[d]!);
          case 2: return this.w8(a, r[d]!);
          case 3: r[d] = (this.u8(a) << 24) >> 24; return;
          case 4: r[d] = this.u32(a); return;
          case 5: r[d] = this.u16(a); return;
          case 6: r[d] = this.u8(a); return;
          default: r[d] = (this.u16(a) << 16) >> 16; return;
        }
      }
      case 6:
      case 7:
      case 8: {
        const i = (op >> 6) & 31;
        const load = (op & 0x800) !== 0;
        const size = op >> 12;
        const a = r[s]! + i * (size === 6 ? 4 : size === 7 ? 1 : 2);
        if (load) r[d] = size === 6 ? this.u32(a) : size === 7 ? this.u8(a) : this.u16(a);
        else if (size === 6) this.w32(a, r[d]!);
        else if (size === 7) this.w8(a, r[d]!);
        else this.w16(a, r[d]!);
        return;
      }
      case 9: {
        const a = r[13]! + imm8 * 4;
        if (op & 0x800) r[d8] = this.u32(a);
        else this.w32(a, r[d8]!);
        return;
      }
      case 10:
        r[d8] = (op & 0x800 ? r[13]! : (pc + 4) & ~3) + imm8 * 4;
        return;
      case 11: {
        if ((op & 0xf00) === 0) {
          r[13] = r[13]! + (op & 0x80 ? -(op & 0x7f) * 4 : (op & 0x7f) * 4);
          return;
        }
        if ((op & 0x600) !== 0x400) return this.unknown(op, pc);
        const list = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => (op >> i) & 1);
        if (op & 0x800) {
          for (const i of list) {
            r[i] = this.u32(r[13]!);
            r[13] = r[13]! + 4;
          }
          if (op & 0x100) {
            const to = this.u32(r[13]!);
            r[13] = r[13]! + 4;
            this.jump(to);
          }
          return;
        }
        if (op & 0x100) list.push(14);
        r[13] = r[13]! - list.length * 4;
        list.forEach((i, k) => this.w32(r[13]! + k * 4, r[i]!));
        return;
      }
      case 12: {
        let a = r[d8]!;
        const inList = (op >> d8) & 1;
        for (let i = 0; i < 8; i++) {
          if (!((op >> i) & 1)) continue;
          if (op & 0x800) r[i] = this.u32(a);
          else this.w32(a, r[i]!);
          a += 4;
        }
        if (!(op & 0x800 && inList)) r[d8] = a;
        return;
      }
      case 13: {
        const cond = (op >> 8) & 15;
        if (cond >= 14) return this.unknown(op, pc);
        if (this.met(cond)) r[15] = pc + 4 + ((op << 24) >> 23);
        return;
      }
      case 14: {
        if (op & 0x800) {
          const to = r[14]! + (op & 0x7ff) * 2;
          r[14] = (pc + 2) | 1;
          return this.jump(to & ~3);
        }
        r[15] = pc + 4 + ((op << 21) >> 20);
        return;
      }
      default: {
        if (op & 0x800) {
          const to = r[14]! + (op & 0x7ff) * 2;
          r[14] = (pc + 2) | 1;
          r[15] = to & ~1;
        } else r[14] = pc + 4 + ((op << 21) >> 9);
      }
    }
  }

  private thumbAlu(kind: number, d: number, s: number): void {
    const r = this.r;
    const [a, b] = [r[d]!, r[s]!];
    const shifted = (type: number) => {
      const [v, c] = this.shift(type, a, b & 0xff, true);
      r[d] = this.nz(v);
      this.c = c;
    };
    switch (kind) {
      case 0: r[d] = this.nz(a & b); return;
      case 1: r[d] = this.nz(a ^ b); return;
      case 2: return shifted(0);
      case 3: return shifted(1);
      case 4: return shifted(2);
      case 5: r[d] = this.add(a, b, this.c ? 1 : 0, true); return;
      case 6: r[d] = this.sub(a, b, true, this.c ? 1 : 0); return;
      case 7: return shifted(3);
      case 8: this.nz(a & b); return;
      case 9: r[d] = this.sub(0, b, true); return;
      case 10: this.sub(a, b, true); return;
      case 11: this.add(a, b, 0, true); return;
      case 12: r[d] = this.nz(a | b); return;
      case 13: r[d] = this.nz(Math.imul(a, b)); return;
      case 14: r[d] = this.nz(a & ~b); return;
      default: r[d] = this.nz(~b);
    }
  }

  // ---------------------------------------------------------------- ARM

  private stepArm(op: number, pc: number): void {
    const r = this.r;
    r[15] = pc + 4;
    const cond = op >>> 28;
    if (cond === 15) {
      // blx with an address; the rest of this space (pld) does nothing.
      if (((op >>> 25) & 7) === 5) {
        r[14] = pc + 4;
        return this.jump((pc + 8 + ((op << 8) >> 6) + ((op >>> 23) & 2)) | 1);
      }
      if ((op & 0x0d70f000) === 0x0550f000) return;
      return this.unknown(op, pc);
    }
    if (!this.met(cond)) return;
    const reg = (i: number) => (i === 15 ? pc + 8 : r[i]!);
    const [n, d, s, m] = [(op >>> 16) & 15, (op >>> 12) & 15, (op >>> 8) & 15, op & 15];
    const set = (i: number, v: number) => (i === 15 ? this.jump(v) : void (r[i] = v));
    switch ((op >>> 25) & 7) {
      case 0:
        if ((op & 0x0ffffff0) === 0x012fff10) return this.jump(reg(m));
        if ((op & 0x0ffffff0) === 0x012fff30) {
          const to = reg(m);
          r[14] = pc + 4;
          return this.jump(to);
        }
        if ((op & 0x0fff0ff0) === 0x016f0f10) return void (r[d] = Math.clz32(reg(m)));
        if ((op & 0x0fb00ff0) === 0x01000090) {
          const a = reg(n);
          const old = op & 0x400000 ? this.u8(a) : this.u32(a);
          if (op & 0x400000) this.w8(a, reg(m));
          else this.w32(a, reg(m));
          r[d] = old;
          return;
        }
        if ((op & 0x0f0000f0) === 0x00000090) return this.multiply(op, n, d, s, m);
        if ((op & 0x0f900090) === 0x01000080) return this.halfMultiply(op, n, d, s, m);
        if ((op & 0x90) === 0x90) {
          const offset = op & 0x400000 ? (s << 4) | m : reg(m);
          const base = reg(n);
          const moved = (op & 0x800000 ? base + offset : base - offset) >>> 0;
          const pre = (op & 0x1000000) !== 0;
          const a = pre ? moved : base;
          const kind = (op >>> 5) & 3;
          const load = (op & 0x100000) !== 0;
          const wide: [number, number] | null = !load && kind === 2 ? [this.u32(a), this.u32(a + 4)] : null;
          if (!load && kind === 3) {
            this.w32(a, reg(d));
            this.w32(a + 4, reg(d + 1));
          } else if (!load && kind === 1) this.w16(a, reg(d));
          if (!pre || op & 0x200000) r[n] = moved;
          if (wide) [r[d], r[d + 1]] = wide;
          else if (load) set(d, kind === 1 ? this.u16(a) : kind === 2 ? (this.u8(a) << 24) >> 24 : (this.u16(a) << 16) >> 16);
          return;
        }
        return this.data(op, pc, n, d, reg, set);
      case 1:
        return this.data(op, pc, n, d, reg, set);
      case 2:
      case 3: {
        if (op & 0x2000010 && (op & 0x2000000) !== 0 && op & 0x10) return this.unknown(op, pc);
        const offset = op & 0x2000000 ? this.shift((op >>> 5) & 3, reg(m), (op >>> 7) & 31, false)[0] : op & 0xfff;
        const base = reg(n);
        const moved = (op & 0x800000 ? base + offset : base - offset) >>> 0;
        const pre = (op & 0x1000000) !== 0;
        const a = pre ? moved : base;
        const byte = (op & 0x400000) !== 0;
        if (op & 0x100000) {
          const raw = byte ? this.u8(a) : this.shift(3, this.u32(a), (a & 3) * 8, true)[0];
          if (!pre || op & 0x200000) r[n] = moved;
          set(d, raw);
        } else {
          const v = d === 15 ? pc + 12 : r[d]!;
          if (byte) this.w8(a, v);
          else this.w32(a, v);
          if (!pre || op & 0x200000) r[n] = moved;
        }
        return;
      }
      case 4: {
        const list = Array.from({ length: 16 }, (_, i) => i).filter((i) => (op >>> i) & 1);
        const base = r[n]!;
        const up = (op & 0x800000) !== 0;
        const pre = (op & 0x1000000) !== 0;
        const end = base + (up ? 4 : -4) * list.length;
        let a = (up ? base : end) + (pre === up ? 4 : 0);
        if (op & 0x100000) {
          if (op & 0x200000) r[n] = end;
          for (const i of list) {
            set(i, this.u32(a));
            a += 4;
          }
        } else {
          for (const i of list) {
            this.w32(a, i === 15 ? pc + 12 : r[i]!);
            a += 4;
          }
          if (op & 0x200000) r[n] = end;
        }
        return;
      }
      case 5:
        if (op & 0x1000000) r[14] = pc + 4;
        r[15] = pc + 8 + ((op << 8) >> 6);
        return;
      case 7:
        // The system coprocessor (caches): nothing to do.
        if (!(op & 0x1000000)) return void (op & 0x100000 && d !== 15 && (r[d] = 0));
        return this.unknown(op, pc);
      default:
        return this.unknown(op, pc);
    }
  }

  private multiply(op: number, hi: number, lo: number, s: number, m: number): void {
    const r = this.r;
    const flags = (op & 0x100000) !== 0;
    if (!(op & 0x800000)) {
      const v = (Math.imul(r[m]!, r[s]!) + (op & 0x200000 ? r[lo]! : 0)) >>> 0;
      r[hi] = v;
      if (flags) this.nz(v);
      return;
    }
    const signed = (op & 0x400000) !== 0;
    const big = (x: number) => BigInt(signed ? x | 0 : x >>> 0);
    let v = big(r[m]!) * big(r[s]!);
    if (op & 0x200000) v += (BigInt(r[hi]!) << 32n) | BigInt(r[lo]!);
    v = BigInt.asUintN(64, v);
    r[lo] = Number(v & 0xffffffffn);
    r[hi] = Number(v >> 32n);
    if (flags) {
      this.n = r[hi]! >>> 31 === 1;
      this.z = v === 0n;
    }
  }

  /** smlaxy, smlawy, smulwy, smlalxy, smulxy. */
  private halfMultiply(op: number, d: number, n: number, s: number, m: number): void {
    const r = this.r;
    const half = (x: number, top: boolean) => (top ? x >> 16 : (x << 16) >> 16);
    const y = half(r[s]!, (op & 0x40) !== 0);
    const x = half(r[m]!, (op & 0x20) !== 0);
    switch ((op >>> 21) & 3) {
      case 0: r[d] = (Math.imul(x, y) + r[n]!) >>> 0; return;
      case 1: {
        const v = Number(BigInt.asIntN(32, (BigInt(r[m]! | 0) * BigInt(y)) >> 16n));
        r[d] = (op & 0x20 ? v : v + r[n]!) >>> 0;
        return;
      }
      case 2: {
        const v = BigInt.asUintN(64, ((BigInt(r[d]!) << 32n) | BigInt(r[n]!)) + BigInt(Math.imul(x, y)));
        r[n] = Number(v & 0xffffffffn);
        r[d] = Number(v >> 32n);
        return;
      }
      default: r[d] = Math.imul(x, y) >>> 0;
    }
  }

  private data(op: number, pc: number, n: number, d: number, reg: (i: number) => number, set: (i: number, v: number) => void): void {
    const flags = (op & 0x100000) !== 0;
    const kind = (op >>> 21) & 15;
    if (!flags && kind >= 8 && kind <= 11) {
      // mrs, msr: the flags are all there is of the status register here.
      if ((op & 0x0fbf0fff) === 0x010f0000) return void (this.r[d] = ((this.n ? 8 : 0) + (this.z ? 4 : 0) + (this.c ? 2 : 0) + (this.v ? 1 : 0)) * 2 ** 28 + 0x1f);
      if ((op & 0x0db0f000) === 0x0120f000) {
        if (op & 0x80000) {
          const v = op & 0x2000000 ? this.shift(3, op & 0xff, ((op >>> 8) & 15) * 2, true)[0] : reg(op & 15);
          [this.n, this.z, this.c, this.v] = [31, 30, 29, 28].map((b) => ((v >>> b) & 1) === 1) as [boolean, boolean, boolean, boolean];
        }
        return;
      }
      return this.unknown(op, pc);
    }
    let b: number;
    let carry = this.c;
    if (op & 0x2000000) {
      const by = ((op >>> 8) & 15) * 2;
      [b, carry] = by ? this.shift(3, op & 0xff, by, true) : [op & 0xff, this.c];
    } else if (op & 0x10) {
      const m = op & 15;
      [b, carry] = this.shift((op >>> 5) & 3, m === 15 ? pc + 12 : reg(m), this.r[(op >>> 8) & 15]! & 0xff, true);
    } else [b, carry] = this.shift((op >>> 5) & 3, reg(op & 15), (op >>> 7) & 31, false);
    const a = n === 15 && !(op & 0x2000000) && op & 0x10 ? pc + 12 : reg(n);
    const logic = (v: number): number => {
      if (flags) {
        this.nz(v);
        this.c = carry;
      }
      return v >>> 0;
    };
    const c = this.c ? 1 : 0;
    switch (kind) {
      case 0: return set(d, logic(a & b));
      case 1: return set(d, logic(a ^ b));
      case 2: return set(d, this.sub(a, b, flags));
      case 3: return set(d, this.sub(b, a, flags));
      case 4: return set(d, this.add(a, b, 0, flags));
      case 5: return set(d, this.add(a, b, c, flags));
      case 6: return set(d, this.sub(a, b, flags, c));
      case 7: return set(d, this.sub(b, a, flags, c));
      case 8: return void logic(a & b);
      case 9: return void logic(a ^ b);
      case 10: return void this.sub(a, b, true);
      case 11: return void this.add(a, b, 0, true);
      case 12: return set(d, logic(a | b));
      case 13: return set(d, logic(b));
      case 14: return set(d, logic(a & ~b));
      default: return set(d, logic(~b));
    }
  }

  // ---------------------------------------------------------------- reading the code

  /** What a Thumb routine calls, in the order of its code (blx to ARM code without bit 0), up to the end of its last block. */
  callsOf(address: number): number[] {
    const out: number[] = [];
    let furthest = address & ~1;
    for (let at = furthest; ; at += 2) {
      const op = this.u16(at);
      if (op >> 11 === 0x1e && this.u16(at + 2) >> 13 === 7) {
        const low = this.u16(at + 2);
        const to = at + 4 + ((op << 21) >> 9) + (low & 0x7ff) * 2;
        out.push(low & 0x1000 ? to | 1 : to & ~3);
        at += 2;
        continue;
      }
      if (op >> 12 === 13 && ((op >> 8) & 15) < 14) furthest = Math.max(furthest, at + 4 + ((op << 24) >> 23));
      if (op >> 11 === 0x1c) {
        const to = at + 4 + ((op << 21) >> 20);
        furthest = Math.max(furthest, to);
        if (to <= at && at >= furthest) break;
      }
      // pop {…, pc} or bx: the end, when no branch goes past it.
      if ((op >> 8 === 0xbd || op >> 7 === 0x8e) && at >= furthest) break;
    }
    return out;
  }

  /** The constant a Thumb routine loads first (ldr rN, [pc, #n]). */
  literalOf(address: number, which = 0): number {
    for (let at = address & ~1; ; at += 2) {
      const op = this.u16(at);
      if (op >> 11 === 9 && which-- === 0) return this.u32(((at + 4) & ~3) + (op & 0xff) * 4);
    }
  }
}
