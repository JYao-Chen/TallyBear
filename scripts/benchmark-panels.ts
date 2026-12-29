// Isolate the local UI work: same twelve verified data points, no external
// requests and no price assumptions about a particular model subscription.
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEncoding } from 'js-tiktoken';
import { FinanceChart } from '../src/components/InteractiveFinanceChart';
import AnalysisExplorer from '../src/components/AnalysisExplorer';
import { analysisLibrary } from '../src/components/AnalysisExplorer';
import { analysisProgram } from '../src/lib/analysis-panels';
import type { ChartArtifact } from '../src/server/finance-agent';
import { createStreamingParser } from '@openuidev/react-lang';

const chart: ChartArtifact = {
  id: 'test',
  from: '2026-01-01',
  to: '2026-12-31',
  title: 'Monthly spend',
  unit: 'CNY',
  metric: 'net_expense',
  type: 'bar',
  dimension: 'monthly_expense',
  data: Array.from({ length: 12 }, (_, i) => ({
    name: '2026-' + String(i + 1).padStart(2, '0'),
    value: 200 + i * 10,
  })),
};
const withPanels: ChartArtifact = { ...chart, panels: ['table', 'scenario'] };
const render = {
  fixed: () => renderToStaticMarkup(h(FinanceChart, { chart })),
  registered: () => renderToStaticMarkup(h(AnalysisExplorer, { chart })),
  interactive: () => renderToStaticMarkup(h(AnalysisExplorer, { chart: withPanels })),
};
for (const renderUI of Object.values(render)) assert.ok(renderUI().includes('Monthly spend'));
assert.ok(render.interactive().includes('type="range"'));
const names = Object.keys(render) as (keyof typeof render)[];
const observations = { fixed: [] as number[], registered: [] as number[], interactive: [] as number[] };
for (let round = 0; round < 125; round++) {
  for (let j = 0; j < names.length; j++) {
    const name = names[(j + round) % names.length];
    const start = performance.now();
    render[name]();
    if (round >= 25) observations[name].push(performance.now() - start);
  }
}
const schema = analysisLibrary.toJSONSchema(),
  program = analysisProgram(withPanels.panels!, true);
const parser = createStreamingParser(schema, analysisLibrary.root);
for (let index = 0; index < program.length; index += 8) parser.push(program.slice(index, index + 8));
const encoding = getEncoding('o200k_base');
const input = {
  from: chart.from,
  to: chart.to,
  title: chart.title,
  type: chart.type,
  dimension: chart.dimension,
  metric: chart.metric,
};
const tokens = (payload: object) => encoding.encode(JSON.stringify(payload)).length;
const summary = Object.fromEntries(
  names.map(name => {
    const sorted = observations[name].sort((a, b) => a - b);
    return [name, { samples: sorted.length, p50ms: sorted[49], p95ms: sorted[94] }];
  }),
);
console.log(
  JSON.stringify(
    {
      node: process.version,
      renderToStaticMarkup: summary,
      toolArguments: {
        encoding: 'o200k_base',
        fixed: tokens(input),
        interactive: tokens({ ...input, panels: withPanels.panels }),
      },
      providerCalls: 0,
    },
    null,
    2,
  ),
);
