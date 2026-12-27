import type { AppView } from '@opensinnoh/contracts';
import { describe, expect, it } from 'vitest';
import { nameTyped, typeHint } from './key-hint.ts';

describe("the naming screen's hint", () => {
  const naming = (text: string) => ({ app: 'naming', text }) as AppView;

  it('says that the keyboard types while the name is empty, until a name was typed once', () => {
    expect(typeHint(naming(''))).toBe('Type the name, then press Enter');
    expect(typeHint(naming('A'))).toBeNull();
    expect(typeHint({ app: 'bag' } as AppView)).toBeNull();
    expect(typeHint(null)).toBeNull();
    nameTyped();
    expect(typeHint(naming(''))).toBeNull();
  });
});
