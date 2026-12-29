'use client';
import { useState, useEffect } from 'react';
import { Button, Card, Input, Select, Sheet, ConfirmDialog } from '@/ui';
import { useI18n } from './LanguageProvider';
import { PagedList } from './PagedList';
import type { CategoryRule, RuleCandidate } from '@/lib/category-rules';
import s from './CategoryRules.module.css';

type Data = { rules: CategoryRule[]; enabled: boolean; candidates: RuleCandidate[] };
type Editor = { merchant: string; category: string; version?: number; enabled: boolean };
export function CategoryRules({ categories }: { categories: string[] }) {
  const { t } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [editor, edit] = useState<Editor | null>(null),
    [removing, remove] = useState<CategoryRule | null>(null);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/category-rules', { signal: controller.signal })
      .then(async r => {
        const value = await r.json();
        if (!r.ok) throw Error(value.error);
        if (!controller.signal.aborted) setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail('读取失败，点击重试');
      });
    return () => controller.abort();
  }, [revision]);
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
  const alert = error && <p role="alert">{t(error)}</p>;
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
      {!data && error && (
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
          {!data.enabled && <p role="status">{t('财务记忆已关闭，规则暂停生效。')}</p>}
          <PagedList items={data.rules}>
            {rule => (
              <div className={s.rule}>
                <strong>{rule.merchant}</strong>
                <span>
                  {rule.category}
                  {!categories.includes(rule.category) && ' · ' + t('分类已停用')}
                </span>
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
