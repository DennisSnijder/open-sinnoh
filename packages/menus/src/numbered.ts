import { newGameRecord, type Item, type NumberedName, type Registries } from '@opensinnoh/contracts';

/** How a list writes a TM, an HM or a berry (`NumberedName`): a machine's number is its item's, a berry's its place in the berry table. */
export function numbered(reg: Registries, item: Item): NumberedName | undefined {
  const machine = /:ITEM_(TM|HM)(\d+)$/.exec(item.id);
  if (item.tm && machine) {
    const hm = machine[1] === 'HM';
    return { kind: hm ? 'hm' : 'tm', number: hm ? String(Number(machine[2])) : machine[2]!, name: reg.moves.get(item.tm)!.name };
  }
  const berry = item.pocket === 'berries' ? (newGameRecord(reg).berries?.berries ?? []).findIndex((b) => b.item === item.id) : -1;
  return berry < 0 ? undefined : { kind: 'berry', number: String(berry + 1).padStart(2, '0'), name: item.name };
}
