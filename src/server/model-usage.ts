import { z } from 'zod';
import { db, currentActor } from './db';
import { validEntryDate } from '@/lib/entry-time';

function number(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function readUsage(input: unknown) {
  const u = input as Record<string, unknown> | undefined;
  const prompt = number(u?.prompt_tokens ?? u?.input_tokens),
    completion = number(u?.completion_tokens ?? u?.output_tokens);
  const total =
    number(u?.total_tokens) ?? (prompt !== null && completion !== null ? prompt + completion : null);
  const currency = typeof u?.currency === 'string' && /^[A-Z]{3}$/.test(u.currency) ? u.currency : null;
  const cost =
    currency && typeof u?.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null;
  return { prompt, completion, total, cost, currency: cost === null ? null : currency };
}

export async function recordUsage(
  model: string,
  feature: string,
  start: number,
  ok: boolean,
  usage: unknown,
) {
  const actor = currentActor();
  if (!actor) return;
  const { prompt, completion, total, cost, currency } = readUsage(usage);
  // A failed accounting write must never cause a provider request to be replayed.
  try {
    await db.query(
      `INSERT INTO model_usage(user_id,feature,model,started_at,elapsed_ms,succeeded,input_tokens,output_tokens,total_tokens,cost,currency)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        actor,
        feature,
        model,
        new Date(start),
        Math.max(0, Date.now() - start),
        ok,
        prompt,
        completion,
        total,
        cost,
        currency,
      ],
    );
  } catch {
    console.error('Could not record model usage');
  }
}
export async function metered<T>(
  model: string,
  feature: string,
  work: (capture: (usage: unknown) => void) => Promise<T>,
) {
  const start = Date.now();
  let ok = false,
    usage: unknown;
  try {
    const value = await work(value => {
      if (value) usage = value;
    });
    ok = true;
    return value;
  } finally {
    await recordUsage(model, feature, start, ok, usage);
  }
}
export type UsageSummary = {
  day: string;
  feature: string;
  model: string;
  calls: number;
  failures: number;
  latency: number;
  observed: number;
  input: number | null;
  output: number | null;
  total: number | null;
  cost: string | null;
  currency: string | null;
};
export async function modelUsage(user: string, params: URLSearchParams) {
  const day = z.string().refine(validEntryDate);
  const { from, to } = z
    .object({ from: day, to: day })
    .refine(p => p.from <= p.to)
    .parse(Object.fromEntries(params));
  return (
    await db.query<UsageSummary>(
      `
 SELECT (started_at AT TIME ZONE 'Asia/Shanghai')::date::text AS day,feature,model,
   count(*)::int AS calls,count(*) FILTER(WHERE NOT succeeded)::int AS failures,
   round(avg(elapsed_ms))::int AS latency,count(total_tokens)::int AS observed,
   sum(input_tokens)::float8 AS input,sum(output_tokens)::float8 AS output,sum(total_tokens)::float8 AS total,
   sum(cost)::text AS cost,currency
 FROM model_usage WHERE user_id=$1 AND started_at>=($2::date::timestamp AT TIME ZONE 'Asia/Shanghai')
   AND started_at<(($3::date+1)::timestamp AT TIME ZONE 'Asia/Shanghai')
 GROUP BY 1,2,3,currency ORDER BY day DESC,feature,model,currency`,
      [user, from, to],
    )
  ).rows;
}
