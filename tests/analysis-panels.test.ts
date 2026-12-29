import test from 'node:test';
import assert from 'node:assert/strict';
import { createParser, createStreamingParser } from '@openuidev/react-lang';
import { analysisProgram } from '../src/lib/analysis-panels';
import { analysisLibrary } from '../src/components/AnalysisExplorer';
test('only allow listed components and limit scenarios to expense metrics', () => {
  const program = analysisProgram(['table', 'scenario', 'table', 'Mutation()' as never], false);
  assert.equal(program, 'root = Analysis([Plot(), Breakdown()])');
  const parser = createParser(analysisLibrary.toJSONSchema(), analysisLibrary.root);
  assert.deepEqual(parser.parse(program).meta.errors, []);
  assert.ok(parser.parse('root = Unapproved()').meta.errors.length);
});
test('streamed OpenUI references resolve after the final fragment', () => {
  const parser = createStreamingParser(analysisLibrary.toJSONSchema(), analysisLibrary.root);
  const text = analysisProgram(['scenario', 'table'], true);
  const cut = text.indexOf('Savings') + 3;
  parser.push(text.slice(0, cut));
  const result = parser.push(text.slice(cut));
  assert.deepEqual(result.meta.errors, []);
  assert.match(text, /Savings\(\), Breakdown\(\)/);
});
import { analysisPanels, viewSchema } from '../src/lib/analysis-panels';
import { taskLibrary, taskProgram } from '../src/features/analysis/TaskPanels';
test('chart panels and action fields parse only for enabled capabilities without accepting user code', () => {
  const charts = createParser(analysisLibrary.toJSONSchema(), analysisLibrary.root);
  const program = analysisProgram([...analysisPanels, 'constructor' as never, 'toString' as never], true);
  assert.deepEqual(charts.parse(program).meta.errors, []);
  assert.ok(!program.includes('constructor'));
  assert.equal(viewSchema.safeParse({ panels: ['table'], operation: 'save' }).success, false);
  assert.equal(
    viewSchema.safeParse({
      panels: ['table'],
      range: { from: '2025-02-30', to: '2025-03-01', categories: [] },
    }).success,
    false,
  );
  const tasks = createParser(taskLibrary.toJSONSchema(), taskLibrary.root);
  for (const program of [taskProgram(0, true, true), taskProgram(8, false, false)])
    assert.deepEqual(tasks.parse(program).meta.errors, []);
});
