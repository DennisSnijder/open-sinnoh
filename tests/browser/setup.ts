/** Playwright global setup: the shared ROM imports (tests/rom.ts, tests/hgss-rom.ts), slice and full, once per run; nothing without their ROMs. */
import { prepareHgssCache } from '../hgss-rom.ts';
import { prepareRomCache } from '../rom.ts';

export default async function setup(): Promise<void> {
  await prepareRomCache({ full: true });
  await prepareHgssCache({ full: true });
}
