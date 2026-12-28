// SPEC-STYLE-001 M1 — 클립보드 조각이 컬럼 꾸밈을 나른다 (REQ-STY-005, design.md §4.5, AC-STY-005 (1)).
import { describe, expect, it } from 'vitest';
import { createClipboardFragment, createStore, pasteClipboard } from '../../src/model/index.js';
import { columnOf, s0, s0Styled } from '../support/style-schema.js';

describe('AC-STY-005 클립보드', () => {
  it.each([
    ['봉투(json)', (f: { json: string; text: string }) => ({ json: f.json, text: f.text })],
    ['text/plain(.erd 조각)', (f: { json: string; text: string }) => f.text],
  ])('(1) orders를 복사해 %s로 붙이면 붙인 memo의 style이 원본과 같다', (_, input) => {
    const source = s0Styled();
    const fragment = createClipboardFragment(source, ['orders']);
    const store = createStore(s0());
    const result = pasteClipboard(store, input(fragment));
    if (!result.ok) throw new Error(result.reason.message);
    const pasted = store.getSchema().tables.at(-1);
    const memo = pasted?.columns.find((c) => c.physicalName === 'memo');
    expect(memo?.style).toEqual(columnOf(source, 'orders', 'orders.memo').style);
  });
});
