'use client';
import { useResource } from '@/hooks/useResource';
import { ProductCatalog } from './ProductCatalog';
import type { Unit } from '@/lib/product-catalog';
import { useState } from 'react';
import { ChevronRight, ArrowLeft } from 'lucide-react';
import { Button, Card, Input, Money, Segmented, Stat, EmptyState } from '@/ui';
import { useI18n } from './LanguageProvider';
import { PagedList } from './PagedList';
import { ReportPeriodPicker } from './ReportPeriodPicker';
import { FinanceChart } from './InteractiveFinanceChart';
import { monthRange } from '@/lib/ledger-types';
import { shiftMonth } from '@/lib/period-insights';
import {
  purchaseRhythm,
  perUnit,
  priceSummary,
  type ProductSummary,
  type Purchase,
} from '@/lib/product-prices';
import s from './ProductPrices.module.css';

function Price({ value }: { value: number | null }) {
  return value === null ? <>—</> : <Money value={Math.round(value)} />;
}

export function PriceHistory({
  name,
  rows: raw,
  from,
  to,
  onOpen,
}: {
  name: string;
  rows: Purchase[];
  from: string;
  to: string;
  onOpen: (id: string) => void;
}) {
  const { t, currency } = useI18n();
  const [basis, setBasis] = useState<'price' | 'allocated'>('price');
  const units = [...new Set(raw.flatMap(r => (r.pack ? [r.pack.unit] : [])))];
  const [preference, setPreference] = useState<Unit | 'original'>();
  const unit =
    preference ??
    (units.length === 1 && new Set(raw.map(x => x.source)).size > 1 && raw.every(r => r.pack)
      ? units[0]
      : 'original');
  const rows = unit === 'original' ? raw : perUnit(raw, unit);
  const summary = priceSummary(rows, basis);
  const missing = raw.filter(r => r.subtotal === null).length;
  const unitsBought = rows.reduce((sum, r) => sum + (r.quantity ?? 0), 0);
  const total = raw.reduce((sum, r) => sum + (r.subtotal ?? 0), 0);
  const originalSize =
    unit === 'original' &&
    raw[0]?.pack &&
    raw.every(x => x.pack?.size === raw[0].pack?.size && x.pack?.unit === raw[0].pack?.unit)
      ? raw[0].pack
      : null;
  const measure = (u: Unit) => (u === 'piece' ? t('件') : u);
  const rhythm = purchaseRhythm(rows, basis);
  const groups = new Map<string, Purchase[]>(),
    daily = new Map<string, Purchase[]>();
  for (const row of rows) {
    const label = row.payee || row.platform || t('未识别交易对方');
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
    if (!daily.has(row.date)) daily.set(row.date, []);
    daily.get(row.date)!.push(row);
  }
  const points = [...daily].reverse().flatMap(([day, items]) => {
    const value = priceSummary(items, basis).average;
    return value === null ? [] : [{ name: day, value: value / 100 }];
  });
  const merchants = [...groups]
    .map(([label, items]) => ({ label, summary: priceSummary(items, basis) }))
    .sort((a, b) => (a.summary.average ?? Infinity) - (b.summary.average ?? Infinity));
  return (
    <>
      <Card>
        <div className={s.tools}>
          <Segmented
            label={t('价格口径')}
            value={basis}
            onChange={setBasis}
            options={[
              { value: 'price', label: t('记录单价') },
              { value: 'allocated', label: t('折后估算') },
            ]}
          />
          {!!units.length && (
            <Segmented
              label={t('比较单位')}
              value={unit}
              onChange={setPreference}
              options={[
                { value: 'original', label: t('原包装') },
                ...units.map(u => ({ value: u, label: t('每 {0}', [measure(u)]) })),
              ]}
            />
          )}
        </div>
        {rows.length !== raw.length && (
          <p>{t('另有 {0} 行规格不同或未知，未计入单位价格。', [raw.length - rows.length])}</p>
        )}
        <div className={s.stats}>
          <Stat label={t(missing ? '已知累计小计' : '累计商品支出')}>
            <Price value={missing === raw.length ? null : total} />
          </Stat>
          <Stat label={t('已知购买数量')}>
            {rows.some(r => r.quantity !== null) ? (
              <>
                {Number(unitsBought.toFixed(4))} {unit === 'original' ? t('份') : measure(unit)}
              </>
            ) : (
              '—'
            )}
          </Stat>
          <Stat label={t('最近已知单价')}>
            <Price value={summary.latest} />
          </Stat>
          <Stat label={t('最低单价')}>
            <Price value={summary.lowest} />
          </Stat>
          <Stat label={t('加权均价')}>
            <Price value={summary.average} />
          </Stat>
        </div>
        {rhythm && (
          <p>{t('购买间隔中位数 {0} 天，按此推算下次购买日期为 {1}。', [rhythm.typicalDays, rhythm.next])}</p>
        )}
        {rhythm?.aboveAverage && (
          <p className={s.increase}>
            {t('最近购买日均价')} <Price value={rhythm.aboveAverage.current} /> · {t('较此前加权均价')}{' '}
            <Price value={rhythm.aboveAverage.before} /> +{rhythm.aboveAverage.percent}%
          </p>
        )}
        {basis === 'allocated' && (
          <p>{t('按商品小计比例分摊整单优惠，不计附加费。仅使用明细与实付相符、数量已知的购买记录。')}</p>
        )}
        {rows.some(r => r[basis] === null || !r.quantity) && (
          <p>{t('缺少单价或数量的记录不参与均价计算。')}</p>
        )}
      </Card>
      <div className={s.columns}>
        {points.length > 1 && (
          <FinanceChart
            key={basis + unit}
            levelSeries
            valueLabel={
              t(basis === 'allocated' ? '折后估算' : '记录单价') +
              (unit === 'original' ? '' : ' / ' + measure(unit))
            }
            chart={{
              id: 'product-price',
              title: t('每日加权均价'),
              type: 'line',
              from,
              to,
              unit: currency,
              data: points,
            }}
          />
        )}
        <Card title={t('按商家比较')}>
          <PagedList items={merchants}>
            {merchant => (
              <div className={s.row}>
                <span>{merchant.label}</span>
                <span>
                  <Price value={merchant.summary.average} />
                  {originalSize && merchant.summary.average !== null && (
                    <small>
                      <Price value={merchant.summary.average / originalSize.size} /> /{' '}
                      {measure(originalSize.unit)}
                    </small>
                  )}
                </span>
              </div>
            )}
          </PagedList>
        </Card>
      </div>
      <Card title={t('购买记录')}>
        <PagedList items={raw}>
          {row => (
            <button type="button" className={s.row} onClick={() => onOpen(row.id)}>
              <span>
                {row.payee || row.platform || name}
                {row.source !== name && <small>{row.source}</small>}
                {row.merchant !== row.payee && <small>{row.merchant}</small>}
                {row.pack && (
                  <small>
                    {row.pack.size} {measure(row.pack.unit)}
                  </small>
                )}
                <small>
                  {row.date} · {t('数量')} {row.quantity ?? '—'}
                </small>
              </span>
              <span>
                <Price value={row[basis]} />
                <small>
                  {t('商品小计')} <Price value={row.subtotal} />
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          )}
        </PagedList>
      </Card>
    </>
  );
}
export function ProductPrices({
  book,
  canWrite,
  month,
  revision,
  onOpen,
}: {
  book: string;
  canWrite: boolean;
  month: string;
  revision: number;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const [range, setRange] = useState(() => ({
    from: shiftMonth(month, -11) + '-01',
    to: monthRange(month).to,
  }));
  const [q, setQuery] = useState(''),
    [name, select] = useState('');
  const [sort, setSort] = useState<'count' | 'latest' | 'total'>('count');
  const query = new URLSearchParams(range);
  if (name) query.set('name', name);
  const [edits, refresh] = useState(0);
  const refreshKey = revision + '/' + edits;
  const { data, error, retry } = useResource<{ rows: (Purchase | ProductSummary)[] }>(
    'books/' + book + '/products?' + query,
    refreshKey,
  );
  const rows = data?.rows;
  const items = name
    ? []
    : ((rows ?? []) as ProductSummary[]).filter(r =>
        [r.name, ...(r.sources || [])].some(x => x.toLowerCase().includes(q.toLowerCase().trim())),
      );
  if (sort === 'latest') items.sort((a, b) => b.latest.localeCompare(a.latest));
  if (sort === 'total') items.sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  return (
    <div className={s.products}>
      <div className={s.head}>
        {name && (
          <Button variant="ghost" onClick={() => select('')}>
            <ArrowLeft size={16} />
            {t('商品列表')}
          </Button>
        )}
        <h2>{name || t('商品价格')}</h2>
        <ReportPeriodPicker value={range} onChange={setRange} />
        <span>
          {range.from} – {range.to}
        </span>
      </div>
      {!name && (
        <ProductCatalog
          edit={canWrite}
          book={book}
          query={query.toString()}
          revision={refreshKey}
          onSaved={() => refresh(n => n + 1)}
          onOpen={select}
        />
      )}
      {error ? (
        <p role="alert">
          {t(error)} <Button onClick={retry}>{t('重试')}</Button>
        </p>
      ) : !rows ? (
        <p role="status">{t('读取中…')}</p>
      ) : name ? (
        rows.length ? (
          <PriceHistory
            key={name + range.from + range.to}
            name={name}
            rows={rows as Purchase[]}
            {...range}
            onOpen={onOpen}
          />
        ) : (
          <EmptyState title={t('所选日期没有购买记录')} />
        )
      ) : (
        <Card>
          <div className={s.tools}>
            <Input
              placeholder={t('搜索商品名称或规格')}
              aria-label={t('搜索商品名称或规格')}
              value={q}
              onChange={e => setQuery(e.target.value)}
            />
            <Segmented
              label={t('商品排序')}
              value={sort}
              onChange={setSort}
              options={[
                { value: 'count', label: t('常购') },
                { value: 'latest', label: t('最近购买') },
                { value: 'total', label: t('小计合计') },
              ]}
            />
          </div>
          {items.length ? (
            <PagedList items={items} resetKey={q + sort + range.from + range.to}>
              {item => (
                <button type="button" className={s.row} onClick={() => select(item.name)}>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {t('购买 {0} 笔', [item.count])} · {item.latest}
                    </small>
                  </span>
                  <span>
                    <Price value={item.total} />
                    <small>{item.missing ? t('部分小计缺失') : t('小计合计')}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              )}
            </PagedList>
          ) : (
            <EmptyState title={t(q ? '没有匹配结果' : '所选日期没有商品明细')} />
          )}
        </Card>
      )}
    </div>
  );
}
