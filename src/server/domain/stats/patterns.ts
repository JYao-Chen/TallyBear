/** Shared SQL expressions keep the profile and the transaction drill-down
 * identical even with cross-book copies or partial category matches. */
export function spendingBucket(field: 'hour' | 'week' | 'fixed' | 'habit', alias: string, period: boolean) {
  const allocated = period ? `${alias}.cost_row_key IS NOT NULL` : 'false';
  if (field === 'hour')
    return `CASE WHEN ${allocated} THEN 'allocation' WHEN ${alias}.occurred_at ~ '^[0-2]?[0-9]:[0-5][0-9]' THEN lpad(split_part(${alias}.occurred_at,':',1),2,'0') ELSE 'unknown' END`;
  if (field === 'week')
    return `CASE WHEN ${allocated} THEN 'allocation' WHEN extract(isodow FROM ${alias}.date)>5 THEN 'weekend' ELSE 'weekday' END`;
  if (field === 'fixed')
    return `CASE WHEN ${allocated} OR EXISTS(SELECT 1 FROM schedule_occurrences occurrence WHERE occurrence.transaction_id=${alias}.id)
  OR EXISTS(SELECT 1 FROM expense_allocations ea WHERE ea.transaction_id=${alias}.id)
  THEN 'fixed' ELSE 'other' END`;
  return `CASE WHEN ${alias}.scene->>'diningMode'='delivery' THEN 'delivery'
 WHEN ${alias}.scene->>'type' IN ('dining','groceries','transport','shopping') THEN ${alias}.scene->>'type' ELSE 'other' END`;
}

export function patternSql(period: boolean) {
  const values = (['hour', 'week', 'fixed', 'habit'] as const)
    .map(key => `('${key}',${spendingBucket(key, 'p', period)})`)
    .join(',');
  return `'patterns',(SELECT json_build_object(
  'buckets',(SELECT COALESCE(json_agg(b ORDER BY dimension,name),'[]') FROM (
     SELECT dimension,name,count(*)::int AS count,sum(p.matched_amount)::bigint AS amount
     FROM filtered p CROSS JOIN LATERAL (VALUES ${values}) v(dimension,name)
     WHERE p.kind='expense' GROUP BY dimension,name
  ) b),
  'amounts',(SELECT COALESCE(json_agg(a ORDER BY amount),'[]') FROM (
     SELECT matched_amount AS amount,count(*)::int AS count FROM filtered WHERE kind='expense' GROUP BY matched_amount
  ) a)
  )),`;
}
