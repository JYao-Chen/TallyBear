'use client';
import { lazy, Suspense } from 'react';
import { useResource } from '@/hooks/useResource';
import { LoadingRows, ReadFailure } from '@/ui/LoadState';
import { api } from '@/lib/client-api';
import { useI18n } from './LanguageProvider';
import { SectionTabs } from './SectionTabs';
import { CategoryPanel, type Category } from './CategoryPanel';
import { CategoryRules } from './CategoryRules';
import { QueueSettings } from './JobPanel';
import { ModelSettingsPanel, type ModelConfig } from './ManagementPages';
import styles from './ManagementPages.module.css';
const DataCenter = lazy(() => import('./DataCenter'));

function SettingsModel({
  scope,
  notify,
}: {
  scope: 'recognition' | 'assistant';
  notify: (s: string) => void;
}) {
  const assistant = scope === 'assistant';
  const path = assistant ? 'assistant-ai-settings' : 'ai-settings';
  const { data, error, retry } = useResource<Partial<ModelConfig>>(path);
  if (error) return <ReadFailure error={error} retry={retry} />;
  if (!data) return <LoadingRows count={1} />;
  return (
    <ModelSettingsPanel
      scope={scope}
      config={{
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: '',
        visionModel: '',
        hasKey: false,
        thinkingEnabled: false,
        ...data,
        key: '',
      }}
      onSave={async value => {
        await api(path, 'PUT', value);
        retry();
        notify(assistant ? 'AI 助手模型配置已保存' : '账单识别模型配置已保存');
      }}
      onTest={async () => {
        await api(path, 'POST', { background: true });
        notify(
          assistant
            ? 'AI 助手模型连接测试已提交，请在后台任务查看结果'
            : '账单识别模型连接测试已提交，请在后台任务查看结果',
        );
      }}
    />
  );
}

export default function BookSettings({
  book,
  admin,
  categories,
  value,
  onChange,
  refresh,
  notify,
}: {
  book: string;
  admin: boolean;
  categories: Category[];
  value: string;
  onChange: (key: string) => void;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const { t } = useI18n();
  const tab = !admin && ['models', 'queue'].includes(value) ? 'categories' : value;
  return (
    <section className={styles.settingsSections}>
      <SectionTabs
        label={t('账本设置')}
        value={tab}
        onChange={onChange}
        items={[
          {
            key: 'categories',
            label: t('分类管理'),
            content: tab === 'categories' && (
              <CategoryPanel
                items={categories}
                canWrite
                onSave={async value => {
                  await api('books/' + book + '/categories', 'PUT', value);
                  await refresh();
                  notify('个人分类已更新，并应用到你的所有账本；如有未同步草稿，请重新读取云端版本。');
                }}
              />
            ),
          },
          {
            key: 'rules',
            label: t('分类规则'),
            content: tab === 'rules' && (
              <CategoryRules categories={categories.filter(c => !c.archived).map(c => c.name)} />
            ),
          },
          {
            key: 'data',
            label: t('数据与隐私'),
            content: tab === 'data' && (
              <Suspense fallback={<LoadingRows />}>
                <DataCenter />
              </Suspense>
            ),
          },
          ...(admin
            ? [
                {
                  key: 'models',
                  label: t('AI 配置'),
                  content: tab === 'models' && (
                    <div className={styles.settingsGrid}>
                      <SettingsModel scope="recognition" notify={notify} />
                      <SettingsModel scope="assistant" notify={notify} />
                    </div>
                  ),
                },
                { key: 'queue', label: t('任务队列'), content: tab === 'queue' && <QueueSettings /> },
              ]
            : []),
        ]}
      />
    </section>
  );
}
