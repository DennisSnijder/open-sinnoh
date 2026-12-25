/** The scene's words (pure, unit-tested): the question's text markup as lines of coloured runs. */
import { parseTextMarkup } from '@opensinnoh/contracts';

/** A run of characters in one message colour (0 = the default ink; n = palette colours 1 + 2n, 2 + 2n). */
export interface Run {
  text: string;
  color: number;
}

/** Markup → lines of colour runs; other control codes ({clear}, {var}, …) are not shown. */
export function colourLines(markup: string): Run[][] {
  const lines: Run[][] = [[]];
  let color = 0;
  for (const t of parseTextMarkup(markup)) {
    if (t.kind === 'newline') lines.push([]);
    else if (t.kind === 'color') color = t.value;
    else if (t.kind === 'chars') lines[lines.length - 1]!.push({ text: t.value, color });
  }
  return lines;
}
