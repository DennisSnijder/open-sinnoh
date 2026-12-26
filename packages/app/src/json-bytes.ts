/**
 * `JSON.stringify(value)` as UTF-8 bytes, built piece by piece: the members of the top `depth` levels of plain
 * objects and arrays are stringified one at a time and encoded in about 1 MB runs. The base pack's JSON is 28 MB,
 * and stringifying it whole (the string, its builder and the encoder's copy) set the import's memory peak.
 * It is written twice, first only to count the bytes, then into an array of that size: the runs are never held beside it.
 * The bytes are the same as `new TextEncoder().encode(JSON.stringify(value))` (json-bytes.test.ts).
 */
export function jsonBytes(value: unknown, depth = 2): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const scratch = new Uint8Array(1 << 20);
  let size = 0;
  eachRun(value, depth, (text) => {
    for (let from = 0; from < text.length; ) {
      const { read, written } = encoder.encodeInto(from ? text.slice(from) : text, scratch);
      from += read;
      size += written;
    }
  });
  const out = new Uint8Array(size);
  let at = 0;
  eachRun(value, depth, (text) => {
    at += encoder.encodeInto(text, out.subarray(at)).written;
  });
  return out;
}

/** The JSON text of `value` in runs of about 1 MB (a member below `depth` is never split). */
function eachRun(value: unknown, depth: number, run: (text: string) => void): void {
  let text = '';
  const put = (s: string) => {
    text += s;
    if (text.length >= 1 << 20) {
      run(text);
      text = '';
    }
  };
  const plain = (v: unknown): v is object => v !== null && typeof v === 'object' && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype) && typeof (v as { toJSON?: unknown }).toJSON !== 'function';
  // JSON.stringify drops object members it cannot write (undefined, functions, symbols) and writes them as null in arrays.
  const skipped = (v: unknown) => v === undefined || typeof v === 'function' || typeof v === 'symbol';
  const walk = (v: unknown, levels: number): void => {
    if (levels === 0 || !plain(v)) return put(JSON.stringify(v) ?? 'null');
    if (Array.isArray(v)) {
      put('[');
      v.forEach((x, i) => {
        if (i) put(',');
        walk(skipped(x) ? null : x, levels - 1);
      });
      return put(']');
    }
    put('{');
    let first = true;
    for (const [k, x] of Object.entries(v)) {
      if (skipped(x)) continue;
      put(`${first ? '' : ','}${JSON.stringify(k)}:`);
      first = false;
      walk(x, levels - 1);
    }
    put('}');
  };
  walk(value, depth);
  run(text);
}
