import type { CategoryEvidence, CategoryInput, CategorySuggestion } from './category-learning';

export type CategoryRule = { merchant: string; category: string; enabled: boolean; version: number };
export type RuleCandidate = { merchant: string; category: string; count: number };
export function candidateRules(rows: CategoryEvidence[], rules: CategoryRule[], active: Set<string>) {
  const existing = new Set(rules.map(r => r.merchant));
  const groups = new Map<string, RuleCandidate>();
  for (const row of rows) {
    const merchant = row.payee?.trim();
    if (
      !merchant ||
      existing.has(merchant) ||
      row.kind !== 'expense' ||
      row.source !== 'correction' ||
      !active.has(row.category)
    )
      continue;
    const prior = groups.get(merchant);
    if (!prior) groups.set(merchant, { merchant, category: row.category, count: 1 });
    else if (prior.category === row.category) prior.count++;
    else existing.add(merchant);
  }
  return [...groups.values()]
    .filter(r => r.count >= 2 && !existing.has(r.merchant))
    .sort((a, b) => b.count - a.count);
}
export function merchantRule(
  entry: CategoryInput,
  rules: Map<string, string>,
  active: Set<string>,
): CategorySuggestion | null {
  if (entry.kind !== 'expense' || entry.categorySource === 'explicit') return null;
  const category = rules.get(entry.payee?.trim());
  if (!category || !active.has(category)) return null;
  return { originalCategory: entry.category, category, basis: 'rule', confidence: 1, evidenceCount: 0 };
}
