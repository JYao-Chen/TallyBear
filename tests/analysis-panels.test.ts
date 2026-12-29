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
