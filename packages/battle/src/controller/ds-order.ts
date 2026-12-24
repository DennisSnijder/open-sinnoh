/**
 * The order in which the DS tells a move (decomp battle_controller_player.c AfterMoveMessage … MoveEnd), made from the
 * sim's log, which resolves a move for all its targets at once and lets the fallen faint before recoil:
 *
 *   for each target, the fastest first: the hit, "A critical hit!", the effectiveness, what the hit caused, "Hit N
 *   time(s)!", recoil, then who fainted; after the last target the user of Explosion faints; then Life Orb and Shell
 *   Bell; and last the experience for every foe that fainted (`EXP_DUE`).
 *
 * A move that hits several times tells its effectiveness once, after its last hit.
 */

/** Added after the faints of a move, or of one check at the turn's end: the experience for the foes that fell is due. */
export const EXP_DUE = '-opensinnohexp';

/** Lines that end a move's own: another action, a Pokémon coming out, the blank line before the turn's end, the result. */
export const ENDS = new Set(['move', '', 'cant', 'switch', 'drag', 'win', 'tie', '-opensinnohescape', '-opensinnohdisobey', 'upkeep', 'turn']);
const EFFECTIVENESS = new Set(['-supereffective', '-resisted']);

const source = (l: string[]) => l.find((x) => x.startsWith('[from] '))?.slice(7);

/** A line told after the hit it belongs to, though the sim logs it before: 0 the critical hit, 1 the effectiveness, 2 hanging on. */
export function afterHit(l: string[]): number | null {
  if (l[1] === '-crit') return 0;
  if (EFFECTIVENESS.has(l[1]!)) return 1;
  const hungOn = (l[1] === '-enditem' && l[3] === 'Focus Sash' && !source(l)) || (l[1] === '-activate' && (l[3] === 'item: Focus Band' || l[3] === 'move: Endure'));
  return hungOn ? 2 : null;
}

/** A move's hit on a Pokémon, or on its substitute. */
export const isHit = (l: string[]) => (l[1] === '-damage' && !source(l)) || (l[1] === '-activate' && /Substitute$/.test(l[3] ?? '') && l.includes('[damage]')) || (l[1] === '-end' && l[3] === 'Substitute');

/** A line that says a move does nothing to a target: missed, immune, protected. */
export const isBlocked = (l: string[]) => l[1] === '-immune' || l[1] === '-miss' || (l[1] === '-activate' && /Protect|Detect/.test(l[3] ?? ''));

/** The target a move's line is about. */
export const targetOf = (l: string[]) => (l[1] === '-miss' ? l[3]! : l[2]!);

/** Each hit's own lines right after it. */
function hitsFirst(lines: string[][]): string[][] {
  const out: string[][] = [];
  let held: string[][] = [];
  const release = (of: (l: string[]) => boolean) => {
    out.push(...held.filter(of).sort((a, b) => afterHit(a)! - afterHit(b)!));
    held = held.filter((l) => !of(l));
  };
  for (const l of lines) {
    if (afterHit(l) !== null) {
      held.push(l);
      continue;
    }
    if (ENDS.has(l[1]!)) release(() => true);
    out.push(l);
    if (isHit(l)) release((h) => h[2] === l[2]);
  }
  release(() => true);
  return out;
}

/** What a Pokémon goes through before its own move (confusion, love, waking up): no longer the move before. */
const beforeMove = (l: string[], move: string) =>
  (l[1] === '-activate' && (l[3] === 'confusion' || l[3] === 'move: Attract')) ||
  (l[1] === '-end' && l[3] === 'confusion') ||
  (l[1] === '-damage' && source(l) === 'confusion') ||
  (l[1] === '-curestatus' && (l[3] === 'slp' || l[3] === 'frz') && l.includes('[msg]') && move !== 'Wake-Up Slap');

/** One move's lines, from its `move` line on. `rank`: a battler's place in the turn's speed order. */
function moveOrder(lines: string[][], rank: (ident: string) => number): string[][] {
  const [move, ...rest] = lines as [string[], ...string[][]];
  const user = move[2]!;
  const hits = rest.filter((l) => isHit(l) && l[2] !== user);
  const targets = [...new Set([...hits, ...rest.filter(isBlocked)].map(targetOf))].filter((t) => t && t !== user);
  const faints = new Map(rest.filter((l) => l[1] === 'faint').map((l) => [l[2]!, l]));
  if (targets.length < 2 && !faints.size && hits.length < 2) return lines;

  // Several hits on one target: only the last says how effective it was.
  const last = new Map(rest.filter((l) => EFFECTIVENESS.has(l[1]!)).map((l) => [l[2]!, l]));
  const told = rest.filter((l) => l[1] !== 'faint' && (!EFFECTIVENESS.has(l[1]!) || last.get(l[2]!) === l));
  const orb = (l: string[]) => l[2] === user && (source(l) === 'item: Life Orb' || source(l) === 'item: Shell Bell');
  // Destiny Bond's line names its holder, Grudge's the attacker.
  const fate = (l: string[]) => l[1] === '-activate' && (l[3] === 'move: Destiny Bond' || l[3] === 'move: Grudge');
  const bonds = told.filter((l) => fate(l) && l[3] === 'move: Destiny Bond');
  const grudges = told.filter((l) => fate(l) && l[3] === 'move: Grudge');
  const body = told.filter((l) => !orb(l) && !fate(l));

  const out = [move];
  /** A Pokémon faints: its Destiny Bond takes the attacker first (decomp subscript_faint_check_destiny_bond), then its Grudge. */
  const faint = (who: string) => {
    const line = faints.get(who);
    if (!line) return;
    faints.delete(who);
    const bond = bonds.find((l) => l[2] === who);
    if (bond) {
      out.push(bond);
      faint(user);
    }
    if (who !== user) out.push(...grudges.splice(0));
    out.push(line);
  };
  const bySpeed = (a: string, b: string) => rank(a) - rank(b);
  if (targets.length < 2) {
    out.push(...body);
    // Recoil or the target's ability may fell the user beside the target; Explosion's user falls after it.
    const struck = body.some((l) => l[1] === '-damage' && l[2] === user && source(l));
    for (const who of [...faints.keys()].filter((w) => w !== user || struck).sort(bySpeed)) faint(who);
  } else {
    // A line is its target's (or of what the target's ability or item did to the user); the rest frame them.
    const group = (l: string[]) => [targetOf(l), l.find((x) => x.startsWith('[of] '))?.slice(5)].find((t) => t && targets.includes(t)) ?? null;
    const first = body.findIndex((l) => group(l) !== null);
    out.push(...body.slice(0, first));
    for (const t of targets.sort(bySpeed)) {
      out.push(...body.filter((l) => group(l) === t));
      faint(t);
    }
    out.push(...body.slice(first).filter((l) => group(l) === null));
  }
  out.push(...told.filter(orb));
  const fell = rest.some((l) => l[1] === 'faint');
  for (const who of [...faints.keys()].sort(bySpeed)) faint(who);
  if (fell) out.push(['', EXP_DUE]);
  return out;
}

/** The sim's log lines in the DS's order, without the log's private copies (`split`: the line comes twice, both exact). */
export function dsOrder(log: string[][], rank: (ident: string) => number): string[][] {
  const lines = hitsFirst(log.filter((l, i) => l[1] !== 'split' && log[i - 1]?.[1] !== 'split'));
  const out: string[][] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i]![1] === 'move') {
      const move = lines[i]![3]!;
      let end = i + 1;
      while (end < lines.length && !ENDS.has(lines[end]![1]!)) end++;
      let struck = i;
      for (let k = i + 1; k < end; k++) if (isHit(lines[k]!)) struck = k;
      const next = lines.slice(struck + 1, end).findIndex((l) => beforeMove(l, move));
      if (next >= 0) end = struck + 1 + next;
      out.push(...moveOrder(lines.slice(i, end), rank));
      i = end;
      continue;
    }
    const line = lines[i++]!;
    out.push(line);
    if (line[1] === 'faint' && lines[i]?.[1] !== 'faint') out.push(['', EXP_DUE]);
  }
  return out;
}
