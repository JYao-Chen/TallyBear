// Preview only. No ledger mutations or inferred payment sources.
export function splitExpense(total: number, people: { paid: number; weight: number }[]) {
  if (
    !Number.isSafeInteger(total) ||
    total <= 0 ||
    people.length < 2 ||
    people.some(
      p => !Number.isSafeInteger(p.paid) || p.paid < 0 || !Number.isSafeInteger(p.weight) || p.weight < 0,
    )
  )
    return null;
  if (people.reduce((n, p) => n + p.paid, 0) !== total) return null;
  const weights = people.reduce((n, p) => n + BigInt(p.weight), 0n);
  if (!weights) return null;
  const shares = people.map(p => Number((BigInt(p.weight) * BigInt(total)) / weights));
  const remaining = total - shares.reduce((a, b) => a + b, 0);
  const rank = people
    .map((p, i) => ({ i, part: (BigInt(total) * BigInt(p.weight)) % weights }))
    .sort((a, b) => Number(b.part - a.part));
  for (const { i } of rank.slice(0, remaining)) shares[i]++;
  const balances = people.map((p, i) => p.paid - shares[i]);
  const transfers: { from: number; to: number; amount: number }[] = [];
  let to = 0;
  for (let from = 0; from < people.length; from++) {
    while (balances[from] < 0) {
      while (balances[to] <= 0) to++;
      const amount = Math.min(-balances[from], balances[to]);
      transfers.push({ from, to, amount });
      balances[from] += amount;
      balances[to] -= amount;
    }
  }
  return { shares, transfers };
}

export type ShareMode = 'equal' | 'weight' | 'fixed';
export type ActivityPart = { name: string; paid: number; weight: number };
export type ActivitySplit = { total: number; mode: ShareMode; people: ActivityPart[]; settled: string[] };
export type ActivityPlan = { split: ActivitySplit | null; rule: string; version: number };
export type ActivitySuggestion = {
  id: string;
  date: string;
  amount: number;
  title: string;
  payee: string;
  category: string;
  rule: boolean;
  similar: boolean;
};

export function allocation(total: number, people: { paid: number; weight: number }[], mode: ShareMode) {
  if (mode === 'fixed' && people.reduce((sum, x) => sum + x.weight, 0) !== total) return null;
  return splitExpense(total, mode === 'equal' ? people.map(x => ({ ...x, weight: 1 })) : people);
}
export function transferKey(t: { from: number; to: number }) {
  return t.from + '-' + t.to;
}
