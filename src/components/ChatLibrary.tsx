'use client';
import { useState } from 'react';
import { FileText, MessagesSquare, Plus, Trash2 } from 'lucide-react';
import { Button, Chip, Input, ListRow } from '@/ui';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import { useTheme } from './ThemeProvider';
import { themes } from '@/lib/themes';
import { getLocale } from '@/lib/i18n';
import { useResource } from '@/hooks/useResource';
import type { AgentArtifact } from '@/server/finance-agent';
import styles from './FinanceChat.module.css';

export type ActionLog = {
  id: string;
  title: string;
  created_at: string;
  status: 'success' | 'failed' | 'undone';
  canUndo: boolean;
};
export type Report = {
  id: string;
  title: string;
  content: string;
  artifacts: AgentArtifact;
  model: string;
  version: number;
  created_at: string;
};

type Props = {
  book: string;
  id: string;
  list: { id: string; title: string; updated_at: string }[];
  reports: Report[];
  report: Report | null;
  history: ActionLog[];
  busy: boolean;
  undoBusy: boolean;
  tab: string;
  setUndoId: (id: string) => void;
  setTab: (value: string) => void;
  setReport: (v: Report | null) => void;
  setDeleteTarget: (target: { id: string; title: string; version?: number; kind: 'report' | 'chat' }) => void;
  startConversation: () => void;
  load: (id: string, turn?: string) => void;
  setLibraryOpen: (open: boolean) => void;
};
export function ChatLibrary({
  book,
  id,
  list,
  reports,
  report,
  history,
  busy,
  undoBusy,
  tab,
  setUndoId,
  setTab,
  setReport,
  setDeleteTarget,
  startConversation,
  load,
  setLibraryOpen,
}: Props) {
  const { t: tr } = useI18n();
  const { theme } = useTheme();
  const [libraryQuery, searchLibrary] = useState('');
  const searchTerm = libraryQuery.trim().toLowerCase();
  const lookup = useResource<{ matches: { id: string; turn: string }[] }>(
    tab === 'chat' && searchTerm ? 'books/' + book + '/chat?search=' + encodeURIComponent(searchTerm) : null,
    list,
    200,
  );
  const matchIds = new Map(lookup.data?.matches.map(m => [m.id, m.turn]));
  const matches = (tab === 'chat' ? list : reports).filter(
    item =>
      (tab === 'chat' && matchIds.has(item.id)) ||
      item.title.toLowerCase().includes(searchTerm) ||
      ('content' in item &&
        typeof item.content === 'string' &&
        item.content.toLowerCase().includes(searchTerm)),
  );
  return (
    <div className={styles.financeLibrary}>
      <div className={styles.panelTitle}>
        <h2>{tr(themes[theme].assistant)}</h2>
        <Button
          variant="ghost"
          title={tr('新对话')}
          aria-label={tr('新对话')}
          disabled={busy}
          onClick={() => {
            startConversation();
            setLibraryOpen(false);
          }}
        >
          <Plus size={20} />
        </Button>
      </div>
      <div className={styles.tabs}>
        <Button
          size="sm"
          aria-pressed={tab === 'chat'}
          disabled={busy}
          onClick={() => {
            setTab('chat');
            setReport(null);
          }}
        >
          <MessagesSquare size={16} />
          {tr('对话')}
        </Button>
        <Button size="sm" aria-pressed={tab === 'reports'} disabled={busy} onClick={() => setTab('reports')}>
          <FileText size={16} />
          {tr('报告')}
        </Button>
        <Button size="sm" aria-pressed={tab === 'actions'} onClick={() => setTab('actions')}>
          {tr('助手操作记录')}
        </Button>
      </div>
      {tab !== 'actions' && (
        <Input
          type="search"
          placeholder={tr('搜索对话或报告')}
          aria-label={tr('搜索对话或报告')}
          maxLength={200}
          value={libraryQuery}
          onChange={e => searchLibrary(e.target.value)}
        />
      )}
      {lookup.error && <Button onClick={lookup.retry}>{tr('读取失败，点击重试')}</Button>}
      {tab !== 'actions' && !matches.length && !lookup.pending && !lookup.error && searchTerm && (
        <p>{tr('没有匹配结果')}</p>
      )}
      <div className={styles.financeHistory}>
        {tab === 'actions' ? (
          history.length ? (
            history.map(row => (
              <ListRow
                key={row.id}
                title={tr(row.title)}
                meta={new Date(row.created_at).toLocaleString(getLocale())}
                leading={
                  <Chip>
                    {tr(row.status === 'undone' ? '已撤销' : row.status === 'failed' ? '失败' : '已执行')}
                  </Chip>
                }
                end={
                  row.canUndo ? (
                    <Button size="sm" disabled={undoBusy} onClick={() => setUndoId(row.id)}>
                      {tr('撤销')}
                    </Button>
                  ) : (
                    row.status !== 'undone' && tr('不可撤销')
                  )
                }
              />
            ))
          ) : (
            <p>{tr('暂无操作记录')}</p>
          )
        ) : (
          <PagedList<(typeof list)[number] | Report> items={matches} resetKey={tab + searchTerm}>
            {item => (
              <div className={styles.financeHistoryRow} key={item.id}>
                <Button
                  aria-pressed={tab === 'chat' ? item.id === id : item.id === report?.id}
                  disabled={busy}
                  onClick={() => {
                    if (tab === 'chat') load(item.id, matchIds.get(item.id));
                    else setReport(item as Report);
                    setLibraryOpen(false);
                  }}
                >
                  <strong>{item.title}</strong>
                  <small>
                    {new Date('updated_at' in item ? item.updated_at : item.created_at).toLocaleDateString(
                      getLocale(),
                    )}
                  </small>
                </Button>
                <Button
                  className={styles.historyDelete}
                  disabled={busy}
                  title={tr(tab === 'chat' ? '删除对话' : '删除报告')}
                  aria-label={tr('删除') + ' ' + item.title}
                  onClick={() =>
                    setDeleteTarget({
                      kind: tab === 'chat' ? 'chat' : 'report',
                      id: item.id,
                      title: item.title,
                      version: 'version' in item ? item.version : undefined,
                    })
                  }
                >
                  <Trash2 size={17} />
                </Button>
              </div>
            )}
          </PagedList>
        )}
      </div>
    </div>
  );
}
