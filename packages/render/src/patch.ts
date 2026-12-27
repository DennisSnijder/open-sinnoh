/**
 * Puts `replacement` in place of `find` in a shader of three.js (`onBeforeCompile`). The field's depth, fog and polygon IDs
 * hang on these: text that a new three.js no longer has is an error, not a shader without its patch.
 */
export function patch(source: string, find: string | RegExp, replacement: string): string {
  if (typeof find === 'string' ? !source.includes(find) : !find.test(source)) throw new Error(`render: a shader of three.js has no "${String(find)}" to patch`);
  // As a function: `$` in GLSL is no pattern.
  return source.replace(find, () => replacement);
}
