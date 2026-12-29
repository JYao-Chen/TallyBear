import { cycleStatus } from './planning';
import { db } from './db';
import { listAssets } from './accounts';
import { listInstallments } from './installments';
import { makeForecast, type ForecastSchedule } from '@/lib/forecast';
import { recordingDate } from '@/lib/entry-time';

export async function forecast(user: string) {
  const [accounts, installments, bills] = await Promise.all([
    listAssets(user),
    listInstallments(user),
    db.query<ForecastSchedule>(
      `SELECT s.name,s.value,s.frequency,s.interval_count,s.anchor_day,to_char(s.next_date,'YYYY-MM-DD') AS next_date
    FROM bill_schedules s JOIN members m ON m.book_id=s.book_id AND m.user_id=s.user_id
    WHERE s.user_id=$1 AND NOT s.paused`,
      [user],
    ),
  ]);
  const today = recordingDate();
  const cycles = await cycleStatus(user, accounts, today);
  return { ...makeForecast(today, user, accounts, installments.plans, bills.rows, cycles), cycles };
}
