// AI 명령창: 모델 고르기 규칙, 오류 문구, 웹뷰와 주고받는 메시지 검사
import { EMPTY_STATE } from '@erd-js/ai';
import { describe, expect, it } from 'vitest';
import {
  defaultModel,
  EFFORTS,
  modelErrorText,
  modelKey,
  modelOption,
  requestConfiguration,
  usableModels,
} from '../src/logic/ai-models.ts';
import { ActionRouter } from '../src/logic/actions.ts';
import { readDocument, writeDocument } from '../src/logic/convert.ts';
import { parseHostMessage, parseWebviewMessage } from '../src/logic/protocol.ts';

const model = (id: string, maxInputTokens = 130_000, vendor = 'copilot') => ({
  vendor,
  id,
  name: id,
  maxInputTokens,
});

describe('AI models', () => {
  it('starts with Copilot, its automatic choice first, and never with another vendor', () => {
    expect(defaultModel(['other/auto', 'copilot/big', 'copilot/auto'])).toBe('copilot/auto');
    expect(defaultModel(['other/auto', 'copilot/big'])).toBe('copilot/big');
    expect(defaultModel(['other/auto'])).toBeUndefined();
  });

  it('hides models that read too little and the helper models Copilot uses itself', () => {
    const models = [
      model('auto'),
      model('gpt-4o-mini', 12_078),
      model('copilot-utility'),
      model('copilot-like', 130_000, 'other'),
    ];
    expect(usableModels(models).map(modelKey)).toEqual(['copilot/auto', 'other/copilot-like']);
  });

  it('offers the effort and the context size', () => {
    expect(modelOption(model('big', 936_000))).toEqual({
      id: 'copilot/big',
      name: 'big',
      service: 'GitHub Copilot',
      efforts: EFFORTS,
      contexts: [200_000, 936_000],
    });
    expect(modelOption(model('small')).contexts).toEqual([130_000]);
    expect(modelOption(model('auto', 936_000))).toMatchObject({
      efforts: [],
      contexts: [936_000],
    });
  });

  it('sends only the settings that were chosen', () => {
    expect(requestConfiguration({ effort: null, context: null })).toBeUndefined();
    expect(requestConfiguration({ effort: 'max', context: null })).toEqual({
      reasoningEffort: 'max',
    });
    expect(requestConfiguration({ effort: null, context: 200_000 })).toEqual({
      contextSize: 200_000,
    });
  });

  it('explains the known errors and passes the others on', () => {
    expect(modelErrorText(Object.assign(new Error('x'), { code: 'Blocked' }))).toContain('한도');
    expect(modelErrorText(new Error('Message exceeds token limit.'))).toContain('다 쓴 것은 아니');
    const quota = Object.assign(new Error('used up'), { name: 'ChatQuotaExceeded' });
    expect(modelErrorText(quota)).toBe('GitHub Copilot 사용량을 다 썼어요. (used up)');
    expect(modelErrorText(new Error('network down'))).toBe('network down');
    expect(modelErrorText(null)).toBe('null');
  });
});

describe('AI messages', () => {
  it('accepts every action of the command window and drops extra fields', () => {
    const actions = [
      { action: 'ask', request: '도서관', selection: ['t'] },
      { action: 'select', selection: [] },
      { action: 'answer', text: '가' },
      { action: 'setModel', id: 'copilot/a', effort: 'high', context: 200_000 },
      { action: 'setModel', id: 'copilot/a', effort: null, context: null },
      ...['open', 'forget', 'connect', 'disconnect'].map((action) => ({ action, id: 'a' })),
      ...['stop', 'undo', 'reset', 'models'].map((action) => ({ action })),
    ];
    for (const action of actions) {
      expect(parseWebviewMessage({ type: 'ai', action: { ...action, extra: 1 } })).toEqual({
        type: 'ai',
        action,
      });
    }
  });

  it('refuses malformed actions', () => {
    for (const action of [
      null,
      { action: 'shell' },
      { action: 'ask', request: 1, selection: [] },
      { action: 'ask', request: 'x', selection: [1] },
      { action: 'select' },
      { action: 'answer' },
      { action: 'open' },
      { action: 'connect', id: 1 },
      { action: 'setModel', id: 'a' },
      { action: 'setModel', id: 'a', effort: 1, context: null },
      { action: 'setModel', id: 'a', effort: null, context: -1 },
    ]) {
      expect(parseWebviewMessage({ type: 'ai', action })).toBeNull();
    }
  });

  it('passes the toggle and the state to the webview', () => {
    const state = EMPTY_STATE;
    expect(parseHostMessage({ type: 'aiToggle' })).toEqual({ type: 'aiToggle' });
    expect(parseHostMessage({ type: 'aiState', state })).toEqual({ type: 'aiState', state });
    expect(parseHostMessage({ type: 'aiState', state: {} })).toBeNull();
  });

  it('sends a message only to the active panel', () => {
    const router = new ActionRouter();
    const got: unknown[] = [];
    router.add('a', { active: false, post: (m) => got.push(['a', m]) });
    expect(router.post({ type: 'aiToggle' })).toBe(false);
    router.add('b', { active: true, post: (m) => got.push(['b', m]) });
    expect(router.post({ type: 'aiToggle' })).toBe(true);
    expect(got).toEqual([['b', { type: 'aiToggle' }]]);
  });
});

describe('AI document access', () => {
  it('reads and writes every document format and refuses a file with errors', () => {
    const read = readDocument('erd 1\ntable a "가" {\n  id "번호" BIGINT [pk]\n}\n', 'erd');
    if (!read.ok) throw new Error(read.reason);
    for (const format of ['erd', 'json', 'yaml'] as const) {
      expect(readDocument(writeDocument(read.schema, format), format).ok).toBe(true);
    }
    expect(readDocument('erd 1\nnonsense\n', 'erd').ok).toBe(false);
  });
});
