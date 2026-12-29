import type { BattleChoice, BattleView } from '@opensinnoh/contracts';

/** What the buttons of the battle's card (packages/app/src/battle/card.ts) answer for the question that waits. */
export function cardChoices(view: BattleView): BattleChoice[] {
  const p = view.prompt;
  if (!p || view.kind === 'tutorial') return [];
  switch (p.kind) {
    case 'command': {
      const run: BattleChoice = p.canRewind ? { kind: 'cancel' } : { kind: 'run' };
      const buttons: BattleChoice[] = view.kind === 'safari' ? [{ kind: 'safari', action: 'ball' }, { kind: 'safari', action: 'bait' }, { kind: 'safari', action: 'mud' }, run] : [{ kind: 'fight' }, { kind: 'bag' }, { kind: 'party' }, run];
      return buttons.filter((_, i) => p.enabled[i]);
    }
    case 'fight':
      return p.moves.map((_, slot) => ({ kind: 'move', slot }));
    case 'target': {
      const { targets, group } = p.move.aim!;
      return [{ kind: 'cancel' }, ...targets.map((target): BattleChoice => ({ kind: 'move', slot: p.slot, ...(group ? {} : { target }) }))];
    }
    case 'learn-ask':
    case 'forfeit':
      return [{ kind: 'answer', yes: true }, { kind: 'answer', yes: false }];
    case 'nickname':
      return [{ kind: 'nickname', give: true }, { kind: 'nickname', give: false }];
    case 'shift':
      return [{ kind: 'party' }, { kind: 'keep' }];
    case 'next':
      return [{ kind: 'party' }, { kind: 'run' }];
    default:
      return [];
  }
}
