import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeChatResponse, thinkingRequestParams, withReasoningPassback } from '../src/server/ai';
import { updateThinking } from '../src/lib/thinking';
import { runFinanceAgent } from '../src/server/finance-agent';
import type { chatCompletion } from '../src/server/ai';
import { db } from '../src/server/db';
test('reasoning_content 独立流式输出，正文和工具参数不混入思考', async () => {
  const events = [
    { choices: [{ delta: { reasoning_content: '核对' } }] },
    { choices: [{ delta: { reasoning_content: '账目', content: '结果' } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 't', function: { name: 'financial_summary', arguments: '{"from":' } },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: { tool_calls: [{ index: 0, function: { arguments: '"2026-09-01"}' } }] },
          finish_reason: 'tool_calls',
        },
      ],
    },
  ];
  const bytes = new TextEncoder().encode(
    events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n',
  );
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
      c.close();
    },
  });
  let answer = '',
    thinking = '';
  const result = await consumeChatResponse(
    new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    s => (answer += s),
    s => (thinking += s),
  );
  assert.equal(thinking, '核对账目');
  assert.equal(answer, '结果');
  assert.equal(result.content, '结果');
  assert.equal(result.reasoning_content, '核对账目');
  assert.equal(result.tool_calls?.[0].function.arguments, '{"from":"2026-09-01"}');
});
test('模型未返回思考时不生成假的思考内容', async () => {
  let calls = 0;
  const result = await consumeChatResponse(
    Response.json({ choices: [{ message: { content: '直接回答' } }] }),
    () => {},
    () => calls++,
  );
  assert.equal(calls, 0);
  assert.equal(result.reasoning_content, undefined);
});
test('思考按轮次追加，结束事件不重复文本', () => {
  let blocks = updateThinking([], { id: '1', label: '总助手', delta: '甲', status: 'running' });
  blocks = updateThinking(blocks, { id: '2', label: '专业助手', delta: '乙', status: 'running' });
  blocks = updateThinking(blocks, { id: '1', label: '总助手', delta: '丙', status: 'running' });
  blocks = updateThinking(blocks, { id: '1', label: '总助手', status: 'complete' });
  assert.equal(blocks[0].text, '甲丙');
  assert.equal(blocks[1].text, '乙');
  assert.equal(blocks[0].status, 'complete');
});
test('模型流中断时保留思考片段并标记中断，不放入正文', async () => {
  const originalQuery = db.query;
  (db as any).query = async () => ({ rows: [{ id: 'fixed', name: '测试账本' }], rowCount: 1 });
  const model: typeof chatCompletion = async (_m, _t, _d, _s, _v, reasoning) => {
    reasoning?.('已收到测试片段');
    throw new Error('网络中断');
  };
  const emitted: any[] = [];
  try {
    await runFinanceAgent(
      {
        book: 'fixed',
        user: { id: 'u', name: '测试', username: 'u', admin: false, avatar: '', theme: 'minimal' },
        question: '测试',
        month: '2026-09',
        history: [],
        images: [],
        signal: new AbortController().signal,
        emit: (event, data) => emitted.push({ event, data }),
      },
      model,
      async () => ({}),
    );
    assert.fail();
  } catch (e) {
    assert.equal((e as any).partial.text, '');
    assert.equal((e as any).partial.artifacts.thinking[0].text, '已收到测试片段');
    assert.equal((e as any).partial.artifacts.thinking[0].status, 'stopped');
    assert.equal(emitted.filter(e => e.event === 'thinking').length, 2);
  } finally {
    db.query = originalQuery;
  }
});

test('thinkingRequestParams 按接口地址与模型家族映射思考参数', () => {
  assert.deepEqual(thinkingRequestParams('https://api.tu-zi.com/v1', 'deepseek-v4.1-flash-1017', true), {
    thinking: { type: 'enabled' },
  });
  assert.deepEqual(thinkingRequestParams('https://api.tu-zi.com/v1', 'deepseek-v4.1-flash-1017', false), {
    thinking: { type: 'disabled' },
  });
  assert.deepEqual(
    thinkingRequestParams('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen3.5-plus', false),
    { enable_thinking: false },
  );
  assert.deepEqual(thinkingRequestParams('https://api.openai.com/v1', 'gpt-5.4', true), {
    reasoning_effort: 'medium',
  });
  assert.deepEqual(thinkingRequestParams('https://api.tu-zi.com/v1', 'gpt-6-luna', false), {
    reasoning_effort: 'none',
  });
});

test('runFinanceAgent 将上下文 thinking 标志透传给对话模型', async () => {
  const originalQuery = db.query;
  (db as any).query = async () => ({ rows: [{ id: 'fixed', name: '测试账本' }], rowCount: 1 });
  const received: (boolean | undefined)[] = [];
  const model: typeof chatCompletion = async (_m, _t, _d, _s, _v, _r, thinking) => {
    received.push(thinking);
    return { message: { role: 'assistant', content: 'ok' }, model: 'test-model' };
  };
  try {
    for (const thinking of [false, true]) {
      await runFinanceAgent(
        {
          book: 'fixed',
          user: { id: 'u', name: '测试', username: 'u', admin: false, avatar: '', theme: 'minimal' },
          question: '测试',
          month: '2026-09',
          history: [],
          images: [],
          thinking,
          signal: new AbortController().signal,
          emit: () => {},
        },
        model,
        async () => ({}),
      );
    }
    assert.deepEqual(received, [false, true]);
  } finally {
    db.query = originalQuery;
  }
});

test('思考模式下为缺少 reasoning_content 的工具调用消息补空串，其余消息不变', () => {
  const call = {
    id: 'initial_summary',
    type: 'function',
    function: { name: 'financial_summary', arguments: '{}' },
  };
  const messages = [
    { role: 'system' as const, content: 's' },
    { role: 'assistant' as const, content: null, tool_calls: [call] },
    { role: 'tool' as const, tool_call_id: 'initial_summary', content: '{}' },
    { role: 'assistant' as const, content: null, reasoning_content: '已有', tool_calls: [call] },
    { role: 'assistant' as const, content: '普通回答' },
  ];
  const on = withReasoningPassback(messages, { thinking: { type: 'enabled' } });
  assert.equal(on[1].reasoning_content, '');
  assert.equal(on[3].reasoning_content, '已有');
  assert.equal('reasoning_content' in on[4], false);
  assert.equal('reasoning_content' in messages[1], false);
  assert.equal(withReasoningPassback(messages, { thinking: { type: 'disabled' } }), messages);
  assert.equal(withReasoningPassback(messages, { reasoning_effort: 'medium' }), messages);
  assert.equal(withReasoningPassback(messages, { enable_thinking: true }), messages);
});
