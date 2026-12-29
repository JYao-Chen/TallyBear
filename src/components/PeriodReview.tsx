'use client';
import { useEffect, useState } from 'react';
import { Button, Card, Money, Segmented, Stat, EmptyState } from '@/ui';
import { type ReportRange } from '@/lib/report-period';
import { categoryChanges, expenseDrivers, priorRange } from '@/lib/period-insights';
import type { LedgerReport, LedgerRow, ReportGroup } from '@/lib/ledger-types';
import { useI18n } from './LanguageProvider';
import { ReportEvidence } from './ReportEvidence';
import { ReportPeriodPicker } from './ReportPeriodPicker';
import { PagedList } from './PagedList';
import s from './PeriodReview.module.css';

type Props = {
  book: string;
  query: string;
  report: LedgerReport;
  range: ReportRange;
  onSelect: (row: LedgerRow) => void;
};
function Difference({ value }: { value: number }) {
  return (
    <strong className={value > 0 ? s.higher : value < 0 ? s.lower : undefined}>
      {value > 0 ? '+' : ''}
      <Money value={value} />
    </strong>
  );
}
const zero = { purchases: 0, gross: 0, expense: 0 };
export function PeriodReview({ book, query, report, range, onSelect }: Props) {
  const { t } = useI18n();
  const [kind, changeKind] = useState<'last' | 'year' | 'custom'>('last');
  const [custom, changeCustom] = useState(() => priorRange(range));
  const [dimension, group] = useState<'category' | 'payee'>('category');
  const [prior, setPrior] = useState<LedgerReport | null>(null),
    [error, fail] = useState(false),
    [retry, reload] = useState(0);
  const [detail, showDetail] = useState<{ title: string; query: string } | null>(null);
  const previous = kind === 'custom' ? custom : priorRange(range, kind === 'year');
  const p = new URLSearchParams(query);
  p.set('from', previous.from);
  p.set('to', previous.to);
  p.set('limit', '1');
  p.set('offset', '0');
  const endpoint = '/api/books/' + book + '/report?' + p;
  useEffect(() => {
    const controller = new AbortController();
    setPrior(null);
    fail(false);
    fetch(endpoint, { signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!controller.signal.aborted) setPrior(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [endpoint, retry, report]);
  function sources(range: ReportRange, name: string) {
    const params = new URLSearchParams(query);
    params.set('from', range.from);
    params.set('to', range.to);
    params.set('groupField', dimension);
    params.set('groupValue', name);
    showDetail({
      title: (name || t('未命名')) + ' · ' + range.from + ' – ' + range.to,
      query: params.toString(),
    });
  }
  const byName = (rows?: ReportGroup[]) =>
    new Map(rows?.filter(row => row.dimension === dimension).map(row => [row.name, row]));
  const current = byName(report.groups),
    priorGroups = byName(prior?.groups);
  const values = (groups: Map<string, ReportGroup>) =>
    Array.from(groups, ([name, item]) => ({ name, value: item.expense }));
  const changes = categoryChanges(values(current), values(priorGroups));
  const net = (r: LedgerReport) => r.totals.expense - r.totals.refund;
  return (
    <Card className={s.review}>
      <Segmented
        label={t('比较时段')}
        options={[
          { value: 'last', label: t('上期') },
          { value: 'year', label: t('去年同期') },
          { value: 'custom', label: t('自定义') },
        ]}
        value={kind}
        onChange={changeKind}
      />
      {kind === 'custom' && <ReportPeriodPicker value={custom} onChange={changeCustom} />}
      {error ? (
        <Button onClick={() => reload(n => n + 1)}>{t('读取失败，点击重试')}</Button>
      ) : !prior ? (
        <p role="status">{t('读取中…')}</p>
      ) : (
        <>
          <div className={s.totals}>
            <Stat label={range.from + ' – ' + range.to}>
              <Money value={net(report)} />
            </Stat>
            <Stat label={previous.from + ' – ' + previous.to}>
              <Money value={net(prior)} />
            </Stat>
            <Stat label={t('净支出变化')}>
              <Difference value={net(report) - net(prior)} />
            </Stat>
          </div>
          {(prior.excludedCosts?.length ?? 0) > 0 && <p role="alert">{t('部分分摊需要重新核对')}</p>}
          <Segmented
            value={dimension}
            onChange={group}
            label={t('分析维度')}
            options={[
              { value: 'category', label: t('分类') },
              { value: 'payee', label: t('商家') },
            ]}
          />
          {!prior.totals.count && <p>{t('对比时段没有记录，无法判断消费趋势。')}</p>}
          {changes.length ? (
            <PagedList items={changes} resetKey={dimension + endpoint}>
              {item => {
                const now = current.get(item.name) ?? zero,
                  before = priorGroups.get(item.name) ?? zero;
                const drivers = expenseDrivers(now, before);
                return (
                  <details className={s.line}>
                    <summary>
                      <span>{item.name || t('未命名')}</span>
                      <Difference value={drivers.change} />
                    </summary>
                    <div className={s.drivers}>
                      <div>
                        <span>{t('支出笔数')}</span>
                        <strong>
                          {before.purchases} → {now.purchases}
                        </strong>
                      </div>
                      {!!drivers.volume && (
                        <div>
                          <span>{t('笔数变化贡献')}</span>
                          <Difference value={drivers.volume} />
                        </div>
                      )}
                      {!!drivers.average && (
                        <div>
                          <span>{t('每笔均额变化贡献')}</span>
                          <Difference value={drivers.average} />
                        </div>
                      )}
                      {!!drivers.refunds && (
                        <div>
                          <span>{t('退款变化贡献')}</span>
                          <Difference value={drivers.refunds} />
                        </div>
                      )}
                      <div>
                        <Button size="sm" onClick={() => sources(previous, item.name)}>
                          {t('对比期')} <Money value={item.before} />
                        </Button>
                        <Button size="sm" onClick={() => sources(range, item.name)}>
                          {t('本期')} <Money value={item.value} />
                        </Button>
                      </div>
                    </div>
                  </details>
                );
              }}
            </PagedList>
          ) : (
            <EmptyState title={t('各项净支出没有变化')} />
          )}
          <details>
            <summary>{t('计算依据')}</summary>
            <p>
              {t(
                '按对比期每笔均额计算笔数变化的影响，剩余支出变化归入每笔均额。新增项目计入笔数变化，退款单列。',
              )}
            </p>
          </details>
        </>
      )}
      {detail && (
        <ReportEvidence {...detail} book={book} onSelect={onSelect} onClose={() => showDetail(null)} />
      )}
    </Card>
  );
}
