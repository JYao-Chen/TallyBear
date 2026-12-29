'use client';
import { useState } from 'react';
import { Button, Card, Sheet, Input, Segmented, Select, CheckboxRow, Field, Money } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { api } from '@/lib/client-api';
import {
  productPack,
  type Basket,
  type CatalogLabel,
  type LabelKind,
  type Unit,
} from '@/lib/product-catalog';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import s from './ProductPrices.module.css';

export function ProductCatalog({
  book,
  query,
  revision,
  edit,
  onSaved,
  onOpen,
}: {
  book: string;
  query: string;
  revision: string;
  edit: boolean;
  onSaved: () => void;
  onOpen: (name: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false),
    [index, setIndex] = useState(false);
  const endpoint = 'books/' + book + '/products?' + query;
  const basket = useResource<{ basket: Basket | null }>(index ? endpoint + '&view=index' : null, revision);
  const data = basket.data?.basket;
  return (
    <>
      <div className={s.tools}>
        {edit && <Button onClick={() => setOpen(true)}>{t('商品与商家纠错')}</Button>}
        <Button aria-expanded={index} onClick={() => setIndex(!index)}>
          {t('生活成本指数')}
        </Button>
      </div>
      {open && (
        <LabelEditor
          book={book}
          endpoint={endpoint}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
      {index && (
        <Card title={t('生活成本指数')}>
          {basket.error ? (
            <Button onClick={basket.retry}>{t('读取失败，点击重试')}</Button>
          ) : basket.pending ? (
            <p role="status">{t('读取中…')}</p>
          ) : !data ? (
            <p>{t('需要至少两种在首尾月都买过、且有三个月有效价格的商品。')}</p>
          ) : (
            <>
              <div className={s.stats}>
                <div>
                  {data.first} · 100
                  <br />
                  <Money value={Math.round(data.base)} />
                </div>
                <div>
                  {data.last} · <strong>{data.index}</strong>
                  <br />
                  <Money value={Math.round(data.current)} />
                </div>
              </div>
              <p>{t('按首月购买量比较商品小计，整单优惠和运费不参与计算。')}</p>
              <PagedList items={data.items}>
                {item => (
                  <button type="button" className={s.row} onClick={() => onOpen(item.name)}>
                    <span>
                      {item.name}
                      <small>
                        {Number(item.quantity.toFixed(4))} {item.unit === 'piece' ? t('件') : item.unit}
                      </small>
                    </span>
                    <span>
                      <Money value={Math.round(item.base)} /> → <Money value={Math.round(item.current)} />
                    </span>
                  </button>
                )}
              </PagedList>
            </>
          )}
        </Card>
      )}
    </>
  );
}

function LabelEditor({
  book,
  endpoint,
  onClose,
  onSaved,
}: {
  book: string;
  endpoint: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const source = useResource<{ rows: CatalogLabel[] }>(endpoint + '&view=labels');
  const [kind, setKind] = useState<LabelKind>('product');
  const [q, search] = useState(''),
    [selected, pick] = useState<CatalogLabel[]>([]);
  const [label, rename] = useState(''),
    [size, changeSize] = useState(''),
    [unit, changeUnit] = useState<Unit>('kg');
  const [error, fail] = useState(''),
    [saving, save] = useState(false);
  const choices = (source.data?.rows ?? []).filter(x => x.kind === kind);
  const match = choices.filter(row =>
    [row.label, row.source].some(n => n.toLowerCase().includes(q.trim().toLowerCase())),
  );
  function choose(values: CatalogLabel[]) {
    const first = values[0];
    pick(values);
    fail('');
    if (!first || first.source !== selected[0]?.source) rename(first?.label ?? '');
    const pack = first?.pack ?? (first ? productPack(first.source) : null);
    changeSize(first?.pack ? String(first.pack.size) : '');
    changeUnit(pack?.unit ?? 'kg');
  }
  const single = selected.length === 1 && kind === 'product';
  const standard = single ? productPack(selected[0].source) : null;
  const valid =
    label.trim() &&
    selected.length > 0 &&
    selected.length <= 200 &&
    (!single || !size || (Number(size) > 0 && Number(size) <= 1e6));
  async function apply(reset: boolean) {
    if (!reset && !valid) return;
    const changes = selected.map(item => ({
      ...item,
      label: reset ? item.source : label.trim(),
      pack: reset ? null : single ? (size ? { size: Number(size), unit } : null) : item.pack,
    }));
    save(true);
    fail('');
    try {
      await api('books/' + book + '/products', 'PUT', { changes });
      onSaved();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      save(false);
    }
  }
  return (
    <Sheet
      open
      title={t('商品与商家纠错')}
      onClose={onClose}
      footer={
        <>
          {selected.some(x => x.source !== x.label || x.pack) && (
            <Button disabled={saving || selected.length > 200} onClick={() => apply(true)}>
              {t('恢复原名和规格')}
            </Button>
          )}
          <Button variant="primary" disabled={saving || !valid} onClick={() => apply(false)}>
            {t('保存纠错')}
          </Button>
        </>
      }
    >
      <div className={s.editor}>
        <Segmented
          label={t('纠错类型')}
          value={kind}
          onChange={key => {
            setKind(key);
            choose([]);
            search('');
          }}
          options={[
            { value: 'product', label: t('商品名称与规格') },
            { value: 'merchant', label: t('商家别名') },
          ]}
        />
        <Input
          value={q}
          placeholder={t('搜索原名或别名')}
          aria-label={t('搜索原名或别名')}
          onChange={e => search(e.target.value)}
        />
        {source.error ? (
          <Button onClick={source.retry}>{t('读取失败，点击重试')}</Button>
        ) : source.pending ? (
          <p role="status">{t('读取中…')}</p>
        ) : !match.length ? (
          <p>{t('没有匹配结果')}</p>
        ) : (
          <PagedList items={match} pageSize={6} resetKey={kind + q}>
            {item => {
              const checked = selected.some(x => x.source === item.source);
              return (
                <CheckboxRow
                  title={item.source}
                  checked={checked}
                  description={[
                    item.label === item.source ? '' : '→ ' + item.label,
                    item.pack
                      ? item.pack.size + ' ' + (item.pack.unit === 'piece' ? t('件') : item.pack.unit)
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onChange={() =>
                    choose(checked ? selected.filter(x => x.source !== item.source) : [...selected, item])
                  }
                />
              );
            }}
          </PagedList>
        )}
        {!!selected.length && (
          <>
            <Field label={t('合并显示名称 · 已选 {0} 个', [selected.length])}>
              {control => (
                <Input {...control} value={label} maxLength={240} onChange={e => rename(e.target.value)} />
              )}
            </Field>
            {single && (
              <div className={s.pack}>
                <Field label={t('每份规格')}>
                  {control => (
                    <Input
                      {...control}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={size}
                      placeholder={standard && standard.unit === unit ? String(standard.size) : t('自动识别')}
                      onChange={e => changeSize(e.target.value)}
                    />
                  )}
                </Field>
                <Field label={t('规格单位')}>
                  {control => (
                    <Select {...control} value={unit} onChange={e => changeUnit(e.target.value as Unit)}>
                      <option value="kg">kg</option>
                      <option value="L">L</option>
                      <option value="piece">{t('件')}</option>
                    </Select>
                  )}
                </Field>
              </div>
            )}
            {selected.length > 200 && <p role="alert">{t('每次最多合并 200 个名称')}</p>}
          </>
        )}
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </Sheet>
  );
}
