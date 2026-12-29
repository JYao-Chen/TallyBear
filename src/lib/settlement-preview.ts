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
