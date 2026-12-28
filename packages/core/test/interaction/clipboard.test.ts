import { describe, expect, it } from 'vitest';
import { copyPayload, selectionTableIds } from '../../src/interaction/clipboard.js';
import { parseErd } from '../../src/formats/erd/index.js';
import { pasteClipboard } from '../../src/clipboard/index.js';
import { createStore } from '../../src/model/store.js';
import { keyboardSchema } from '../support/keyboard-schema.js';
import { selectionSchema } from '../support/selection-schema.js';

// T-045 시스템 클립보드의 내용 (design.md §6.4, REQ-ENG-015). 선택 → SPEC-CORE-001 클립보드 조각(text/plain, JSON 봉투).

describe('복사할 테이블', () => {
  it('선택한 테이블과 선택한 그룹의 소속 테이블(중복 없이 선택 순서). 컬럼·관계만으로는 없음', () => {
    const schema = selectionSchema();
    expect(
      selectionTableIds(schema, [
        { kind: 'table', id: 't2' },
        { kind: 'group', id: 'g1' },
        { kind: 'table', id: 't6' },
        { kind: 'column', id: 't9.id', tableId: 't9' },
        { kind: 'relationship', id: 'x' },
      ]),
    ).toEqual(['t2', 't6', 't7', 't8']);
    expect(selectionTableIds(schema, [{ kind: 'column', id: 't9.id', tableId: 't9' }])).toEqual([]);
  });
});

describe('복사 내용', () => {
  it('text는 erd 블록 텍스트, json은 봉투. 다른 저장소에 붙이면 새 테이블이 생긴다', () => {
    const schema = keyboardSchema();
    const payload = copyPayload(schema, [{ kind: 'table', id: 'T3' }]);
    if (!payload) throw new Error('expected payload');
    expect(parseErd(payload.text).errors).toEqual([]);
    expect(parseErd(payload.text).schema.tables.map((t) => t.physicalName)).toEqual(['t3']);
    expect(JSON.parse(payload.json)).toMatchObject({ format: 'erd-js/clipboard' });
    const target = createStore(keyboardSchema());
    const pasted = pasteClipboard(target, payload);
    expect(pasted.ok).toBe(true);
    expect(target.getSchema().tables).toHaveLength(4);
  });

  it('복사할 테이블이 없으면 null', () => {
    expect(copyPayload(keyboardSchema(), [])).toBeNull();
  });
});
