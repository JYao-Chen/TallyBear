'use client';
import { ModelUsage } from './ModelUsage';
import { useState, useEffect } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Button, Card, CheckboxRow, Field, IconButton, Select, ConfirmDialog } from '@/ui';
import type { dataCenter, DataPreferences } from '@/server/data-center';
import { api } from '@/lib/client-api';
import { useResource } from '@/hooks/useResource';
import { useI18n } from './LanguageProvider';
import { useTheme } from './ThemeProvider';
import s from './DataCenter.module.css';

const operations: Record<string, string> = {
  'entry.new': '新增账目',
  'entry.edit': '修改账目',
  'entry.delete': '删除账目',
  'entry.restore': '恢复账目',
  'entry.move': '移动账目',
  'access.owner': '设置账本所有者',
  'access.editor': '授予编辑权限',
  'access.viewer': '授予只读权限',
  'access.remove': '移除账本成员',
  'family.join': '加入家庭',
  'family.leave': '退出家庭',
  'access.disable': '停用账号',
  'access.enable': '启用账号',
  'wallet.opening': '修改期初余额',
  'wallet.adjust': '调整钱包余额',
};
const exportsStatus: Record<string, string> = {
  complete: '已生成',
  failed: '生成失败',
  requested: '等待下载',
  running: '正在生成',
};
type Center = Awaited<ReturnType<typeof dataCenter>>;
export default function DataCenter() {
  const { t, locale } = useI18n();
  const { display, setDisplay } = useTheme();
  const [offset, page] = useState(0);
  const [ticket, follow] = useState('');
  const [files, include] = useState(true),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [confirm, ask] = useState<'export' | 'preferences'>();
  const [choice, edit] = useState<DataPreferences>();
  const [saved, setSaved] = useState(false);
  const { data, error: failure, retry, pending } = useResource<Center>('data?offset=' + offset);
  const match = data?.exports.find(row => row.id === ticket);
  useEffect(() => {
    if (!ticket || pending || failure || (match && ['complete', 'failed'].includes(match.status))) return;
    const timer = setTimeout(retry, 1600);
    return () => clearTimeout(timer);
  }, [data, ticket, retry, pending, failure, match]);
  if (!data)
    return failure ? (
      <p role="alert">
        {t(failure)} <Button onClick={retry}>{t('重试')}</Button>
      </p>
    ) : (
      <p role="status">{t('读取中…')}</p>
    );
  const prefs = choice ?? data.prefs;
  const format = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  function update(value: Partial<DataPreferences>) {
    edit({ ...prefs, ...value });
    setSaved(false);
    fail('');
  }
  async function submit() {
    if (busy) return;
    fail('');
    lock(true);
    try {
      if (confirm === 'preferences') {
        await api('data', 'PUT', { ...prefs, confirmed: true });
        setSaved(true);
      } else {
        const { id } = await api<{ id: string }>('data/export', 'POST', { files });
        const link = document.createElement('a');
        link.href = '/api/data/export/' + id;
        link.download = '';
        document.body.append(link);
        link.click();
        link.remove();
        follow(id);
      }
      ask(undefined);
      retry();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const period = (
    label: string,
    key: 'temporaryDays' | 'materialDays' | 'conversationDays',
    options: number[],
  ) => (
    <Field label={t(label)}>
      {ctrl => (
        <Select
          {...ctrl}
          value={prefs[key] ?? 0}
          onChange={e => update({ [key]: Number(e.target.value) || null })}
        >
          {options.map(n => (
            <option key={n} value={n}>
              {n ? t('{0} 天', [n]) : t('不自动清理')}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
  return (
    <div className={s.grid}>
      <Card
        title={t('个人数据备份')}
        action={
          <IconButton label={t('刷新备份记录')} onClick={retry}>
            <RefreshCw size={16} />
          </IconButton>
        }
      >
        <div className={s.options}>
          <strong>{t('{0} 个账本 · {1} 笔有效交易', [data.counts.books, data.counts.entries])}</strong>
          <div>{t('交易、钱包、分类、商品、预算、活动与关联记录')}</div>
          <CheckboxRow
            title={t('包含已保存的凭证、发票和附图')}
            checked={files}
            onChange={e => include(e.target.checked)}
          />
          <Button
            variant="primary"
            onClick={() => {
              fail('');
              ask('export');
            }}
          >
            <Download size={16} />
            {t('下载个人备份')}
          </Button>
          {data.exports.map(row => (
            <div className={s.line} key={row.id}>
              <span>
                {format(row.created_at)} · {t(row.files ? '含附件' : '仅数据')}
              </span>
              <span role="status">
                {t(exportsStatus[row.status])}
                {row.status === 'complete' &&
                  ' · ' + t('{0} 笔 · {1} 个附件', [row.entries, row.attachments])}
              </span>
            </div>
          ))}
        </div>
      </Card>
      <Card title={t('隐私与数据保留')}>
        <div className={s.options}>
          <CheckboxRow
            title={t('本机隐藏卡号尾号、订单号、流水号和个人署名')}
            checked={display.mask}
            onChange={e => setDisplay({ ...display, mask: e.target.checked })}
          />
          <CheckboxRow
            title={t('识别后默认勾选保存凭证')}
            checked={prefs.keepVouchers}
            onChange={e => update({ keepVouchers: e.target.checked })}
          />
          {period('临时图片', 'temporaryDays', [1, 7, 30])}
          {period('识别任务及原始素材', 'materialDays', [0, 7, 30, 90, 365])}
          {period('未活跃的历史对话', 'conversationDays', [0, 30, 90, 365])}
          <Button
            disabled={!choice || saved}
            onClick={() => {
              fail('');
              ask('preferences');
            }}
          >
            {t(saved ? '已保存' : '保存保留设置')}
          </Button>
        </div>
      </Card>
      {data.backups !== undefined && (
        <Card title={t('服务器备份')}>
          {!data.backups?.length ? (
            <p>{t('未找到本机备份记录')}</p>
          ) : (
            <>
              <p>{t('数据库与长期保存的附件')}</p>
              {data.backups.map(b => (
                <div key={b.time} className={s.line}>
                  <span>
                    {b.time.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3 $4:$5:$6')}
                  </span>
                  <strong>{t(b.complete ? '归档文件齐全' : '归档文件缺失')}</strong>
                </div>
              ))}
            </>
          )}
        </Card>
      )}
      {!!data.checks.length && (
        <Card title={t('识别结果确认率')} className={s.log}>
          <p>{t('已入账且未删除的识别草稿中，确认时未改动的字段数与可比较字段数。')}</p>
          {data.checks.map(v => (
            <div className={s.line} key={v.field}>
              <span>
                {t(
                  (
                    { amount: '金额', items: '商品明细', order: '订单号', category: '分类' } as Record<
                      string,
                      string
                    >
                  )[v.field],
                )}
              </span>
              <strong>
                {v.accepted} / {v.sample} · {Math.round((1000 * v.accepted) / v.sample) / 10}%
              </strong>
            </div>
          ))}
        </Card>
      )}
      <ModelUsage />
      <Card title={t('操作记录')} className={s.log}>
        {data.events.length ? (
          data.events.map(row => (
            <div className={s.line} key={row.id}>
              <span>
                {t(operations[row.operation])} · {row.book || t('个人账号')} ·{' '}
                {String(row.entity_id).slice(0, 8)}
              </span>
              <span>
                {display.mask ? '••••' : row.actor} · {format(row.occurred_at)}
              </span>
            </div>
          ))
        ) : (
          <p>{t('暂无操作记录')}</p>
        )}
        {(!!offset || data.more) && (
          <nav className={s.line}>
            <Button disabled={!offset} onClick={() => page(offset - 20)}>
              {t('上一页')}
            </Button>
            <Button disabled={!data.more} onClick={() => page(offset + 20)}>
              {t('下一页')}
            </Button>
          </nav>
        )}
      </Card>
      {confirm && (
        <ConfirmDialog
          open
          danger={confirm === 'preferences'}
          title={t(confirm === 'export' ? '下载个人备份' : '确认数据保留期限')}
          busy={busy}
          confirmLabel={t(confirm === 'export' ? '下载 ZIP' : '确认并保存')}
          onCancel={() => ask(undefined)}
          onConfirm={submit}
        >
          <p>
            {t(
              confirm === 'export'
                ? '备份包含你有权访问的账本原始信息，未做显示脱敏，请妥善保管。'
                : '到期后将自动清理对应资料，无法撤销。账目、保存的凭证、草稿和独立报告会保留。',
            )}
          </p>
          {error && <p role="alert">{t(error)}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
