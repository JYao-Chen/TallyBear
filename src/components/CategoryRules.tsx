'use client';
import { useResource } from '@/hooks/useResource';
import { useState } from 'react';
import { Button, Card, Input, Select, Sheet, ConfirmDialog } from '@/ui';
import { useI18n } from './LanguageProvider';
import { PagedList } from './PagedList';
import type { CategoryRule, RuleCandidate } from '@/lib/category-rules';
import s from './CategoryRules.module.css';

type Data = { rules: CategoryRule[]; enabled: boolean; candidates: RuleCandidate[] };
type Editor = { merchant: string; category: string; version?: number; enabled: boolean };
export function CategoryRules({ categories }: { categories: string[] }) {
  const { t } = useI18n();
  const [showHistory, openHistory] = useState<string>();
  const [editor, edit] = useState<Editor | null>(null),
    [removing, remove] = useState<CategoryRule | null>(null);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [revision, reload] = useState(0);
  const { data, error: loadError } = useResource<Data>('category-rules', revision);
  async function change(method: 'PUT' | 'DELETE', body: Editor) {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      const result = await fetch('/api/category-rules', {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const value = await result.json();
      if (!result.ok) throw Error(value.error);
      edit(null);
      remove(null);
      reload(n => n + 1);
    } catch (e) {
      fail(e instanceof Error ? e.message : t('操作失败'));
    } finally {
      setBusy(false);
    }
  }
  const alert = (error || loadError) && <p role="alert">{t(error || loadError!)}</p>;
  return (
    <Card
      title={t('自定义商家规则')}
      action={
        <Button
          variant="primary"
          disabled={!categories.length || busy}
          onClick={() => {
            fail('');
            edit({ merchant: '', category: categories[0], enabled: true });
          }}
        >
          {t('添加规则')}
        </Button>
      }
    >
      <p>{t('仅在启用个人习惯时为商家名称完全相同的支出草稿预选分类。不会改动历史账目。')}</p>
      {!editor && !removing && alert}
      {!data && loadError && (
        <Button
          onClick={() => {
            fail('');
            reload(n => n + 1);
          }}
        >
          {t('重试')}
        </Button>
      )}
      {data && (
        <>
          <Button size="sm" variant="ghost" onClick={() => openHistory('')}>
            {t('查看规则应用历史')}
          </Button>
          {showHistory !== undefined && (
            <RuleHistory merchant={showHistory} close={() => openHistory(undefined)} />
          )}
          {!data.enabled && <p role="status">{t('财务记忆已关闭，规则暂停生效。')}</p>}
          <PagedList items={data.rules}>
            {rule => (
              <div className={s.rule}>
                <strong>{rule.merchant}</strong> <span>→</span>
                <span>
                  {rule.category}
                  {!categories.includes(rule.category) && ' · ' + t('分类已停用')}
                </span>
                <Button size="sm" variant="ghost" onClick={() => openHistory(rule.merchant)}>
                  {t('应用记录')}
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    fail('');
                    edit(rule);
                  }}
                >
                  {t('编辑')}
                </Button>
                <Button
                  size="sm"
                  disabled={busy || (!rule.enabled && !categories.includes(rule.category))}
                  onClick={() => change('PUT', { ...rule, enabled: !rule.enabled })}
                >
                  {t(rule.enabled ? '暂停' : '启用')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    fail('');
                    remove(rule);
                  }}
                >
                  {t('删除')}
                </Button>
              </div>
            )}
          </PagedList>
          {!!data.candidates.length && (
            <>
              <h3>{t('根据重复修正推荐')}</h3>
              <PagedList items={data.candidates}>
                {candidate => (
                  <div className={s.rule}>
                    <strong>{candidate.merchant}</strong>
                    <span>
                      {candidate.category} · {t('修正 {0} 次', [candidate.count])}
                    </span>
                    <Button
                      size="sm"
                      onClick={() =>
                        edit({ merchant: candidate.merchant, category: candidate.category, enabled: true })
                      }
                    >
                      {t('检查并添加')}
                    </Button>
                  </div>
                )}
              </PagedList>
            </>
          )}
        </>
      )}
      {editor && (
        <Sheet
          open
          onClose={() => edit(null)}
          title={t(editor.version ? '编辑规则' : '添加规则')}
          footer={
            <Button
              variant="primary"
              disabled={busy || !editor.merchant.trim() || !categories.includes(editor.category)}
              onClick={() => change('PUT', editor)}
            >
              {t('保存')}
            </Button>
          }
        >
          <div className={s.fields}>
            <label>
              {t('商家全名')}
              <Input
                disabled={!!editor.version}
                value={editor.merchant}
                maxLength={120}
                onChange={e => edit({ ...editor, merchant: e.target.value })}
              />
            </label>
            <label>
              {t('支出分类')}
              <Select value={editor.category} onChange={e => edit({ ...editor, category: e.target.value })}>
                {!categories.includes(editor.category) && (
                  <option disabled value={editor.category}>
                    {t('请选择分类')}
                  </option>
                )}
                {categories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </label>
            {alert}
          </div>
        </Sheet>
      )}
      {removing && (
        <ConfirmDialog
          open
          title={t('删除规则')}
          busy={busy}
          onCancel={() => remove(null)}
          onConfirm={() => change('DELETE', removing)}
          confirmLabel={t('删除')}
        >
          {t('删除商家「{0}」的分类规则？', [removing.merchant])}
          {alert}
        </ConfirmDialog>
      )}
    </Card>
  );
}

function RuleHistory({ merchant, close }: { merchant: string; close: () => void }) {
  const { t } = useI18n();
  const [offset, setPage] = useState(0);
  const query = new URLSearchParams({ view: 'history', merchant, offset: String(offset) });
  const { data, error, retry } = useResource<{
    items: { id: string; payee: string; date: string; proposed: string; final: string; corrected: boolean }[];
    more: boolean;
  }>('category-rules?' + query);
  return (
    <Sheet title={merchant || t('应用记录')} open onClose={close}>
      {error ? (
        <Button onClick={retry}>{t('读取失败，点击重试')}</Button>
      ) : !data ? (
        <p role="status">{t('读取中…')}</p>
      ) : !data.items.length ? (
        <p>{t('暂无已确认的规则记录')}</p>
      ) : (
        data.items.map(row => (
          <div className={s.rule} key={row.id}>
            <strong>{row.payee}</strong>
            <span>
              {row.date} · {row.proposed} → {row.final}
            </span>
            <span>{t(row.corrected ? '已手动修正' : '已采用')}</span>
          </div>
        ))
      )}
      {(offset > 0 || data?.more) && (
        <nav className={s.rule}>
          <Button disabled={!offset} onClick={() => setPage(offset - 20)}>
            {t('上一页')}
          </Button>
          <Button disabled={!data?.more} onClick={() => setPage(offset + 20)}>
            {t('下一页')}
          </Button>
        </nav>
      )}
    </Sheet>
  );
}
