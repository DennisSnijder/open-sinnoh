/** SHA-1 hex digest via WebCrypto (browser and Node). */
export async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * SHA-1 of bytes that come in pieces, which WebCrypto cannot do: a whole ROM in memory for its hash, with the browser's
 * own copies of it, was the import's memory peak in Safari. About 0.6 s for a 128 MB cartridge.
 */
export async function sha1OfPieces(pieces: Iterable<Uint8Array> | AsyncIterable<Uint8Array>): Promise<string> {
  const state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0);
  const words = new Int32Array(80);
  /** What is left of the pieces so far: less than a block. */
  const block = new Uint8Array(64);
  let left = 0;
  let length = 0;
  for await (const piece of pieces) {
    length += piece.length;
    let at = 0;
    if (left) {
      at = Math.min(64 - left, piece.length);
      block.set(piece.subarray(0, at), left);
      left += at;
      if (left < 64) continue;
      addBlocks(state, words, block);
    }
    const rest = piece.subarray(at);
    addBlocks(state, words, rest);
    left = rest.length % 64;
    block.set(rest.subarray(rest.length - left));
  }
  // The last bytes with the padding: a 1 bit, zeros, and the length in bits.
  const last = new Uint8Array(left < 56 ? 64 : 128);
  last.set(block.subarray(0, left));
  last[left] = 0x80;
  new DataView(last.buffer).setBigUint64(last.length - 8, BigInt(length) * 8n);
  addBlocks(state, words, last);
  return [...state].map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
}

/** The whole 64-byte blocks of `bytes`. `w`: room for the message schedule. */
function addBlocks(s: Int32Array, w: Int32Array, bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 64 <= bytes.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!;
      w[i] = (x << 1) | (x >>> 31);
    }
    let a = s[0]!;
    let b = s[1]!;
    let c = s[2]!;
    let d = s[3]!;
    let e = s[4]!;
    for (let i = 0; i < 80; i++) {
      const mix = i < 20 ? (((b & c) | (~b & d)) + 0x5a827999) | 0 : i < 40 ? ((b ^ c ^ d) + 0x6ed9eba1) | 0 : i < 60 ? (((b & c) | (b & d) | (c & d)) - 0x70e44324) | 0 : ((b ^ c ^ d) - 0x359d3e2a) | 0;
      const t = (((((a << 5) | (a >>> 27)) + mix) | 0) + ((e + w[i]!) | 0)) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = t;
    }
    s[0]! += a;
    s[1]! += b;
    s[2]! += c;
    s[3]! += d;
    s[4]! += e;
  }
}
