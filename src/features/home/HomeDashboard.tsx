'use client';
import { useMask } from '@/components/ThemeProvider';
import { useState, type ComponentProps, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { ChevronRight, Plus } from 'lucide-react';
import { Button, Card } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { FormSelect } from '@/components/FormSelect';
import { useResource } from '@/hooks/useResource';
import type { LedgerReport } from '@/lib/ledger-types';
import type { Forecast } from '@/lib/forecast';
import type { Activity } from '@/components/ActivitySelect';
import type { Schedule } from '@/components/SchedulesPanel';
import { HomeGrid, HomeSettings, useHomeSettings } from './HomeSettings';
import { HomeInsight, TodayBrief } from './TodayBrief';
import { Greeting } from './Greeting';
import { MonthCard } from './MonthCard';
import { SpendingTrend } from './SpendingTrend';
import homeStyles from './home.module.css';

const ForecastPanel = dynamic(() => import('@/components/CashForecast').then(m => m.ForecastPanel));

type Props = {
  user: { id: string; name: string };
  book: string;
  bookName?: string;
  readOnly: boolean;
  month: string;
  today: string;
  revision: number;
  monthlyReport: LedgerReport | null;
  budgets: { category: string; amount: number }[];
  activities: Activity[];
  scheduled: Schedule[];
  entries: number;
  canRecord: boolean;
  capture: ReactNode;
  family: ReactNode;
  recent: ReactNode;
  onMonth: (month: string) => void;
  onInsights: () => void;
  onEntries: () => void;
  onActivities: () => void;
  onRecord: (id: string) => void;
  onOpen: ComponentProps<typeof TodayBrief>['onOpen'];
};

export function HomeDashboard({
  user,
  book,
  bookName,
  readOnly,
  month,
  today,
  revision,
  monthlyReport,
  budgets,
  activities,
  scheduled,
  entries,
  canRecord,
  capture,
  family,
  recent,
  onMonth,
  onInsights,
  onEntries,
  onActivities,
  onRecord,
  onOpen,
}: Props) {
  const { t: tr } = useI18n();
  const mask = useMask();
  const home = useHomeSettings(user.id);
  const forecast = useResource<Forecast>(
    home.prefs.forecast || home.prefs.brief ? 'assets/forecast' : null,
    revision,
  );
  const [homeActivityChoice, setHomeActivityChoice] = useState('');
  const chosenHomeActivity =
    activities.find(a => a.id === homeActivityChoice && !a.archived)?.id ||
    activities.find(a => !a.archived)?.id ||
    '';
  return (
    <>
      <div className={homeStyles.welcome}>
        <Greeting day={today} name={mask(user.name)} book={bookName} readOnly={readOnly} />
        <HomeSettings settings={home} />
      </div>
      <HomeGrid
        settings={home}
        sections={{
          overview: (
            <MonthCard
              month={month}
              today={today}
              onMonth={onMonth}
              revision={revision}
              income={monthlyReport?.totals.income || 0}
              netExpense={(monthlyReport?.totals.expense || 0) - (monthlyReport?.totals.refund || 0)}
              budget={
                budgets.length
                  ? {
                      amount: budgets.reduce((n, b) => n + b.amount, 0),
                      spent: budgets.reduce(
                        (n, b) =>
                          n +
                          ((monthlyReport?.categories || []).find(c => c.name === b.category)?.value || 0),
                        0,
                      ),
                    }
                  : undefined
              }
            />
          ),
          trend: monthlyReport && (
            <SpendingTrend
              key={book + month}
              month={month}
              today={today}
              report={monthlyReport}
              book={book}
              onOpen={onInsights}
            />
          ),
          activities: activities.some(a => !a.archived) && (
            <Card
              title={tr('进行中的活动')}
              action={
                <Button variant="ghost" size="sm" onClick={onActivities}>
                  {tr('查看全部活动')}
                  <ChevronRight size={16} />
                </Button>
              }
              className={homeStyles.homeSection}
            >
              <div className={homeStyles.activityPicker}>
                <label>
                  {tr('选择活动')}
                  <FormSelect value={chosenHomeActivity} onChange={setHomeActivityChoice}>
                    {activities
                      .filter(a => !a.archived)
                      .map(a => (
                        <option key={a.id} value={a.id}>
                          {a.familyName ? `${a.familyName} · ` : ''}
                          {a.name} · {a.category}
                        </option>
                      ))}
                  </FormSelect>
                </label>
                <Button variant="primary" disabled={!canRecord} onClick={() => onRecord(chosenHomeActivity)}>
                  <Plus size={17} />
                  {tr('记一笔到活动')}
                </Button>
              </div>
            </Card>
          ),
          quick: capture,
          recent: (
            <Card
              title={tr('最近的记录')}
              action={
                <Button variant="ghost" size="sm" onClick={onEntries}>
                  {tr('查看全部流水')}
                  <ChevronRight size={15} />
                </Button>
              }
            >
              {recent}
            </Card>
          ),
          family: <div className={homeStyles.pending}>{family}</div>,
          forecast: <ForecastPanel resource={forecast} />,
          brief: (
            <TodayBrief
              book={book}
              today={today}
              revision={revision}
              scheduled={scheduled}
              entries={entries}
              forecast={forecast}
              onOpen={onOpen}
            />
          ),
          insight: monthlyReport && (
            <HomeInsight
              key={book + month}
              report={monthlyReport}
              topics={home.prefs}
              user={user.id}
              book={book}
              month={month}
              onOpen={onInsights}
            />
          ),
        }}
      />
    </>
  );
}
