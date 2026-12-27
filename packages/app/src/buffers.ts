/**
 * Gives the buffers' memory back at once: transferred to a buffer of no bytes, they are empty here. Browsers without
 * `transfer` (before Safari 17.4 and Chrome 114) leave it to the garbage collector.
 */
export function release(buffers: ArrayBufferLike[]): void {
  for (const b of buffers as { transfer?(size: number): ArrayBuffer }[]) b.transfer?.(0);
}
