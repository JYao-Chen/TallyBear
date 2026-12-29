'use client';
import { useI18n } from './LanguageProvider';
import { Button } from '@/ui';
import type { useSavedDraft } from '@/hooks/useSavedDraft';
import entryStyles from './WorkspaceEntry.module.css';
type PendingDraft = Pick<
  ReturnType<typeof useSavedDraft>,
  'error' | 'conflict' | 'saving' | 'dirty' | 'flush' | 'reload' | 'overwrite'
>;
export function DraftSync({
  drafts,
  setError,
  confirmEntryAction,
}: {
  drafts: PendingDraft[];
  setError: (message: string) => void;
  confirmEntryAction: (title: string, message: string) => Promise<boolean>;
}) {
  const { t: tr } = useI18n();
  if (!drafts.some(d => d.error || d.dirty || d.saving)) return null;
  return (
    <div className={entryStyles.status} role="status">
      {drafts.some(d => d.error) ? (
        <>
          <span>
            {tr('草稿尚未同步：')}
            {tr(drafts.find(d => d.error)?.error)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => Promise.all([...drafts.map(d => d.flush())]).catch(e => setError(e.message))}
          >
            {tr('重试保存')}
          </Button>
          {drafts.some(d => d.conflict) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                if (await confirmEntryAction(tr('保留本机草稿？'), tr('有冲突的云端草稿将替换为当前输入。')))
                  await Promise.all(drafts.filter(d => d.conflict).map(d => d.overwrite()));
              }}
            >
              {tr('保留本机版本')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              if (await confirmEntryAction(tr('读取云端草稿？'), tr('未同步的本机输入会被云端草稿替换。')))
                await Promise.all(drafts.filter(d => d.error).map(d => d.reload()));
            }}
          >
            {tr('用云端草稿替换当前输入')}
          </Button>
        </>
      ) : drafts.some(d => d.saving || d.dirty) ? (
        tr('正在保存草稿…')
      ) : null}
    </div>
  );
}
