/**
 * The import as one bar: how far the whole of it is, and which of five steps it is at, from the importers' own stages.
 */
import type { ImportKind } from './import-kind.ts';
import type { Strings } from './strings/index.ts';

export type ImportStep = keyof Strings['rom']['steps'];
export function importProgress(_kind: ImportKind): (stage: string, share: number) => { step: ImportStep; value: number } {
  return () => ({ step: 'check', value: 0 });
}
