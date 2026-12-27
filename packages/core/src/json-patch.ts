/**
 * RFC 6902 JSON Patch over plain JSON values. Returns a new value; the input is not mutated.
 * Packs are a boundary: a patch that does not apply throws with the failing op and path.
 */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Whether lists and objects are nested more than `max` deep in a value (it looks no deeper, so any depth is safe to ask about). */
export function deeperThan(value: unknown, max: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return max === 0 || Object.values(value).some((v) => deeperThan(v, max - 1));
}

export type PatchOp =
  | { op: 'add' | 'replace' | 'test'; path: string; value: JsonValue }
  | { op: 'remove'; path: string }
  | { op: 'move' | 'copy'; from: string; path: string };

export class PatchError extends Error {}

/** What one patch may do, far above any real mod: a few `copy` operations can double a list again and again. */
export const PATCH_LIMITS = {
  operations: 10_000,
  /** The patched record once something is copied in it: its values and the characters of its texts and names, together. */
  size: 2_000_000,
} as const;

/** How many values a value holds (itself included), and characters in its texts and names. */
function sizeOf(value: JsonValue): number {
  if (typeof value === 'string') return 1 + value.length;
  if (typeof value !== 'object' || value === null) return 1;
  if (Array.isArray(value)) return value.reduce<number>((n, v) => n + sizeOf(v), 1);
  return Object.entries(value).reduce((n, [k, v]) => n + k.length + sizeOf(v), 1);
}

function parsePointer(pointer: string): string[] {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) throw new PatchError(`invalid JSON pointer "${pointer}"`);
  const tokens = pointer
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (tokens.includes('__proto__')) throw new PatchError(`"${pointer}" names __proto__, which no record has`);
  return tokens;
}

export function deepEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i] as JsonValue));
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k] as JsonValue, b[k] as JsonValue));
  }
  return false;
}

function clone<T extends JsonValue>(v: T): T {
  return structuredClone(v);
}

function isObject(v: JsonValue | undefined): v is { [key: string]: JsonValue } {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function getAt(doc: JsonValue, tokens: string[], pointer: string): JsonValue {
  let cur: JsonValue = doc;
  for (const t of tokens) {
    if (Array.isArray(cur)) {
      const i = arrayIndex(t, cur.length - 1, pointer);
      cur = cur[i] as JsonValue;
    } else if (isObject(cur) && Object.hasOwn(cur, t)) {
      cur = cur[t] as JsonValue;
    } else {
      throw new PatchError(`path "${pointer}" does not exist`);
    }
  }
  return cur;
}

function arrayIndex(token: string, max: number, pointer: string): number {
  if (!/^(0|[1-9][0-9]*)$/.test(token)) throw new PatchError(`bad array index in "${pointer}"`);
  const i = Number(token);
  if (i > max) throw new PatchError(`array index out of range in "${pointer}"`);
  return i;
}

function parentOf(doc: JsonValue, pointer: string): { parent: JsonValue; key: string } {
  const tokens = parsePointer(pointer);
  const key = tokens.pop();
  if (key === undefined) throw new PatchError('cannot target the document root here');
  return { parent: getAt(doc, tokens, pointer), key };
}

function add(doc: JsonValue, pointer: string, value: JsonValue): JsonValue {
  if (pointer === '') return value;
  const { parent, key } = parentOf(doc, pointer);
  if (Array.isArray(parent)) {
    if (key === '-') parent.push(value);
    else parent.splice(arrayIndex(key, parent.length, pointer), 0, value);
  } else if (isObject(parent)) {
    parent[key] = value;
  } else {
    throw new PatchError(`parent of "${pointer}" is not a container`);
  }
  return doc;
}

function remove(doc: JsonValue, pointer: string): { doc: JsonValue; removed: JsonValue } {
  const { parent, key } = parentOf(doc, pointer);
  if (Array.isArray(parent)) {
    const [removed] = parent.splice(arrayIndex(key, parent.length - 1, pointer), 1);
    return { doc, removed: removed as JsonValue };
  }
  if (isObject(parent) && Object.hasOwn(parent, key)) {
    const removed = parent[key] as JsonValue;
    delete parent[key];
    return { doc, removed };
  }
  throw new PatchError(`path "${pointer}" does not exist`);
}

export function applyPatch(input: JsonValue, ops: readonly PatchOp[]): JsonValue {
  if (ops.length > PATCH_LIMITS.operations) throw new PatchError(`a patch has ${ops.length} operations, and ${PATCH_LIMITS.operations} is the most`);
  let doc = clone(input);
  /** At least the record's size: measured at the first copy, each copied value added (what is removed after it still counts). */
  let size = 0;
  ops.forEach((op, index) => {
    if (typeof op !== 'object' || op === null || typeof op.op !== 'string' || typeof op.path !== 'string' || ((op.op === 'move' || op.op === 'copy') && typeof (op as { from?: unknown }).from !== 'string'))
      throw new PatchError(`patch op #${index} must be an object with a string op and path (and from for move and copy)`);
    try {
      switch (op.op) {
        case 'add':
          doc = add(doc, op.path, clone(op.value));
          break;
        case 'remove':
          doc = remove(doc, op.path).doc;
          break;
        case 'replace':
          getAt(doc, parsePointer(op.path), op.path);
          doc = op.path === '' ? clone(op.value) : add(remove(doc, op.path).doc, op.path, clone(op.value));
          break;
        case 'move': {
          if (op.path.startsWith(op.from + '/')) throw new PatchError('cannot move a value into itself');
          const r = remove(doc, op.from);
          doc = add(r.doc, op.path, r.removed);
          break;
        }
        case 'copy': {
          const value = getAt(doc, parsePointer(op.from), op.from);
          size = (size || sizeOf(doc)) + sizeOf(value);
          if (size > PATCH_LIMITS.size) throw new PatchError('the record grows too large');
          doc = add(doc, op.path, clone(value));
          break;
        }
        case 'test': {
          const actual = getAt(doc, parsePointer(op.path), op.path);
          if (!deepEqual(actual, op.value)) throw new PatchError(`test failed at "${op.path}"`);
          break;
        }
        default:
          throw new PatchError(`unknown op ${JSON.stringify(op)}`);
      }
    } catch (e) {
      if (e instanceof PatchError) throw new PatchError(`patch op #${index} (${op.op} ${op.path}): ${e.message}`);
      throw e;
    }
  });
  return doc;
}
