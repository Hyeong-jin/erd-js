import { describe, expect, it } from 'vitest';
import { ROW_KIND_DROP_NO, ROW_KIND_DROP_OK } from '../../src/render/render-data/rows.js';
import { createStore } from '../../src/model/store.js';
import { rel013Schema, s0Schema, setupInteraction } from '../support/rel-m2.js';

// SPEC-REL-001 M2 작업 4 (REQ-REL-013, design.md §9.4, AC-REL-013 (2)·(3)): 놓을 수 있음·없음 행 종류 비트와 놓기 전 거부 이유.
// 판정은 명령과 같은 사전 검사(precheckChildColumns)다. 표시는 포인터 아래 맨 위 테이블의 보이는 행에만 둔다.

type M = ReturnType<typeof setupInteraction>;

const kindOf = (m: M, tableId: string, columnId: string): number => {
  const i = m.data.tables.indexOf(tableId);
  const k = m.data.rowColumns(i).findIndex((c) => c.id === columnId);
  const range = m.data.rows.rangeOf(i);
  if (k < 0 || !range) throw new Error(`no row ${columnId}`);
  return m.data.rows.kind.array[range.start + k] as number;
};

/** p1 오른쪽 손잡이를 누르고 문턱을 넘긴 상태 */
const startFromP1 = (m: M) => {
  const start = m.grab('p1');
  m.ui.pointerDown(m.p(start));
  m.ui.pointerMove(m.p({ x: start.x + 200, y: start.y + 20 }));
};

describe('AC-REL-013 (2) 행 종류 비트', () => {
  it('보이는 행은 FK로 쓸 수 없는 컬럼(자식 PK c.cid, 타입이 다른 t.name)도 관계를 만들므로 모두 놓을 수 있음이고, 식별 자기 참조만 놓을 수 없음이다', () => {
    const m = setupInteraction(rel013Schema());
    expect(ROW_KIND_DROP_OK).not.toBe(ROW_KIND_DROP_NO);
    startFromP1(m);
    m.ui.pointerMove(m.p(m.rowPoint('c', 1, 30)));
    const cid = kindOf(m, 'c', 'c.id');
    expect(cid & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    expect(cid & ROW_KIND_DROP_NO).toBe(0);
    expect(kindOf(m, 'c', 'c.cid') & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    m.ui.pointerMove(m.p(m.rowPoint('t', 1, 30)));
    const tname = kindOf(m, 't', 't.name');
    expect(tname & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    // 포인터가 떠난 테이블의 표시는 지운다
    expect(kindOf(m, 'c', 'c.id') & (ROW_KIND_DROP_OK | ROW_KIND_DROP_NO)).toBe(0);
    // 드래그가 끝나면 모든 표시가 지워진다
    m.ui.cancel();
    expect(kindOf(m, 't', 't.name') & (ROW_KIND_DROP_OK | ROW_KIND_DROP_NO)).toBe(0);
    // 식별 종류로 자기 테이블에 돌아오면 놓을 수 없다
    m.ui.setConnectPreset('identifying');
    startFromP1(m);
    m.ui.pointerMove(m.p(m.headerPoint('p1')));
    const own = m.data.rowColumns(m.data.tables.indexOf('p1'))[0]?.id ?? '';
    expect(kindOf(m, 'p1', own) & ROW_KIND_DROP_NO).toBe(ROW_KIND_DROP_NO);
  });

  it('부모 키가 2컬럼이거나 접힌 테이블이면 보이는 행이 모두 놓을 수 있음이다(규칙)', () => {
    const m = setupInteraction(rel013Schema());
    const start = m.grab('cp');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 60, y: start.y + 60 }));
    m.ui.pointerMove(m.p(m.rowPoint('t', 1, 30)));
    expect(kindOf(m, 't', 't.tid') & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    expect(kindOf(m, 't', 't.name') & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    const cz = m.rect('cz');
    m.ui.pointerMove(m.p(m.s(cz.x + 20, cz.y + 10)));
    expect(kindOf(m, 'cz', 'cz.zid') & ROW_KIND_DROP_OK).toBe(ROW_KIND_DROP_OK);
    m.ui.cancel();
  });

  it('원본 테이블은 벗어나기 전에는 표시가 없다', () => {
    const m = setupInteraction(s0Schema());
    const start = m.grab('c');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p(m.rowPoint('c', 0, 30)));
    expect(kindOf(m, 'c', 'c.cid') & (ROW_KIND_DROP_OK | ROW_KIND_DROP_NO)).toBe(0);
    m.ui.cancel();
  });
});

describe('AC-REL-013 (3) 놓기 전 거부 이유', () => {
  it('식별 종류로 자기 테이블에 돌아와 머물면 포인터 옆에 같은 인자의 addRelationship이 돌려주는 거부 이유를 한 번 띄운다', () => {
    const m = setupInteraction(rel013Schema());
    m.ui.setConnectPreset('identifying');
    startFromP1(m);
    const at = m.headerPoint('p1');
    m.ui.pointerMove(m.p(at));
    m.ui.pointerMove(m.p({ x: at.x + 3, y: at.y + 1 }));
    const store = createStore(rel013Schema());
    const result = store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'p1',
        childTableId: 'p1',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(result.ok).toBe(false);
    expect(m.rejections).toEqual([
      {
        message: result.ok ? '' : result.reason.message,
        anchor: { kind: 'pointer', x: at.x, y: at.y },
      },
    ]);
    expect(m.ui.connectDrop?.rejection).toBe(result.ok ? '' : result.reason.message);
    m.ui.pointerUp(m.p(at));
    expect(m.relationships()).toEqual([]);
  });
});
