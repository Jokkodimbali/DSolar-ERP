/** TVA nette d'un mois, en centimes : collectée moins avoirs et déductible. */
export interface VatMonth {
  month: string;
  net: bigint;
}

function walk(history: VatMonth[], before: string) {
  let credit = 0n;
  let due = 0n;
  for (const { month, net } of [...history].sort((a, b) => a.month.localeCompare(b.month))) {
    if (month >= before) break;
    const balance = net - credit;
    due += balance > 0n ? balance : 0n;
    credit = balance < 0n ? -balance : 0n;
  }
  return { credit, due };
}

/** Situation d'un mois, crédit de TVA des mois précédents reporté. */
export function vatPosition(history: VatMonth[], month: string) {
  const previousCredit = walk(history, month).credit;
  const net = history.find((row) => row.month === month)?.net ?? 0n;
  const balance = net - previousCredit;
  return {
    previousCredit,
    net,
    payable: balance > 0n ? balance : 0n,
    credit: balance < 0n ? -balance : 0n,
  };
}

/** TVA exigible cumulée des mois terminés avant `month`. */
export const vatDueBefore = (history: VatMonth[], month: string) => walk(history, month).due;
