'use client';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { createLibrary, defineComponent, Renderer, useRenderNode } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import { ReceiptInspector } from '@/components/ReceiptInspector';
import { StatementReconciliation } from '@/components/StatementReconciliation';
import type { AgentArtifact } from '@/server/finance-agent';
import { useI18n } from '@/components/LanguageProvider';

type Task = {
  fields?: ReactNode[];
  result?: AgentArtifact['reconciliation'];
  images?: string[];
  streaming?: boolean;
};
const TaskContext = createContext<Task>({});
const Field = defineComponent({
  name: 'FormField',
  description: 'Validated action field',
  props: z.object({ index: z.number().int().min(0) }),
  component: function FieldView({ props }) {
    return <>{useContext(TaskContext).fields?.[props.index]}</>;
  },
});
function SourceImages() {
  const { images, result } = useContext(TaskContext);
  const { t } = useI18n();
  if (!images?.length || !result) return null;
  const marks = [
    ...result.missing,
    ...result.ambiguous.map(x => x.statement),
    ...result.matched.map(x => x.statement),
  ].flatMap(v => (Array.isArray(v.marks) ? v.marks : []));
  return (
    <details>
      <summary>
        {t('对账原图')} · {images.length}
      </summary>
      <ReceiptInspector files={images} marks={marks} />
    </details>
  );
}
function Reconciliation() {
  const { result } = useContext(TaskContext);
  return result ? <StatementReconciliation result={result} /> : null;
}
const Evidence = defineComponent({
  name: 'SourceImages',
  description: 'Authorized statement images',
  props: z.object({}),
  component: SourceImages,
});
const Ledger = defineComponent({
  name: 'Statement',
  description: 'Compare ledger candidates',
  props: z.object({}),
  component: Reconciliation,
});
const Workspace = defineComponent({
  name: 'Tasks',
  description: 'Interactive financial tasks',
  props: z.object({ children: z.array(z.union([Evidence.ref, Ledger.ref, Field.ref])) }),
  component: function Tasks({ props }) {
    const render = useRenderNode();
    return <>{render(props.children)}</>;
  },
});
export const taskLibrary = createLibrary({ components: [Workspace, Evidence, Ledger, Field], root: 'Tasks' });
export function taskProgram(count: number, statement: boolean, photos: boolean) {
  const items = [
    ...(statement && photos ? ['SourceImages()'] : []),
    ...(statement ? ['Statement()'] : []),
    ...Array.from({ length: count }, (_, i) => 'FormField(' + i + ')'),
  ];
  return 'root = Tasks([' + items.join(', ') + '])';
}
export default function TaskPanels({ fields, result, images, streaming }: Task) {
  const [failed, fail] = useState(false);
  const files = images?.flatMap(url => {
    const id = /^\/api\/receipts\/([0-9a-f-]{36})$/.exec(url)?.[1];
    return id ? [id] : [];
  });
  const program = taskProgram(fields?.length ?? 0, !!result, !!files?.length);
  return (
    <TaskContext.Provider value={{ fields, result, images: files }}>
      {failed ? (
        <>
          <SourceImages />
          <Reconciliation />
          {fields}
        </>
      ) : (
        <Renderer
          library={taskLibrary}
          response={program}
          isStreaming={!!streaming}
          onError={errors => {
            if (errors.length) fail(true);
          }}
        />
      )}
    </TaskContext.Provider>
  );
}
