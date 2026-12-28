// SPEC-CANVAS-001 시험 문서 C0(acceptance.md §0, design.md §2.2).
// 테이블 customer·orders·item, 관계 orders → customer, 그룹 g1 { orders, item }, 영역 sales { customer, orders },
// 물건 note_1(전체 탭)·shape_1(전체 탭, 뒤, 원통)·text_1(영역 sales)·line_1(shape_1 → 자유 점 (400, 300)).
import { canonicalCanvasObject } from '../../src/model/canvas-objects.js';
import type { CanvasObject, Schema, Store } from '../../src/model/index.js';

/** C0의 물건 넷(배열 차례 = 그리는 차례) */
export function c0Objects(): CanvasObject[] {
  return [
    {
      id: 'note_1',
      kind: 'note',
      x: 120,
      y: 80,
      w: 200,
      h: 120,
      text: '할 일\n색인 보기',
      fontSize: 16,
      bold: true,
      fill: 'yellow',
    },
    {
      id: 'shape_1',
      kind: 'shape',
      shape: 'cylinder',
      layer: 'back',
      x: 400,
      y: 60,
      w: 160,
      h: 100,
      text: '주문 DB',
      borderWidth: 2,
      dashed: true,
    },
    {
      id: 'text_1',
      kind: 'text',
      area: 'sales',
      x: 40,
      y: 20,
      w: 240,
      text: '1단계 — 주문 받기',
      fontSize: 24,
      align: 'center',
    },
    { id: 'line_1', kind: 'line', from: { ref: 'shape_1' }, to: { x: 400, y: 300 }, arrow: 'both' },
  ];
}

/** C0 문서. withLine이 거짓이면 line_1 없는 C0(plan.md §F.1) */
export function canvasFixture(withLine = true): Schema {
  const objects = c0Objects().filter((o) => withLine || o.kind !== 'line');
  return {
    version: 1,
    tables: [
      {
        id: 'customer',
        physicalName: 'customer',
        position: { x: 0, y: 400 },
        columns: [
          {
            id: 'customer.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
      {
        id: 'orders',
        physicalName: 'orders',
        groupId: 'g1',
        position: { x: 300, y: 400 },
        columns: [
          {
            id: 'orders.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'orders.customer_id',
            physicalName: 'customer_id',
            dataType: 'BIGINT',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'item',
        physicalName: 'item',
        groupId: 'g1',
        position: { x: 600, y: 400 },
        columns: [
          {
            id: 'item.id',
            physicalName: 'id',
            dataType: 'BIGINT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [
      {
        id: 'orders_customer',
        parentTableId: 'customer',
        parentColumnIds: ['customer.id'],
        childTableId: 'orders',
        childColumnIds: ['orders.customer_id'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [{ id: 'g1', name: 'g1' }],
    subjectAreas: [{ id: 'sales', name: 'sales', tableIds: ['customer', 'orders'] }],
    canvasObjects: objects,
  };
}

/** 되돌리기 쌓임의 단계 수(acceptance.md §0 commandSteps). 모두 되돌려 세고 다시 실행해 원래대로 둔다 */
export function commandSteps(store: Store): number {
  let n = 0;
  while (store.canUndo()) {
    store.undo();
    n += 1;
  }
  for (let i = 0; i < n; i += 1) store.redo();
  return n;
}

/** 문서의 물건이 모두 바른 꼴인가(design.md §2.3.2): 빈 글·거짓 깃발 키 없음, shape는 shape 있음 */
export function isCanonical(schema: Schema): boolean {
  if (schema.canvasObjects !== undefined && schema.canvasObjects.length === 0) return false;
  return (schema.canvasObjects ?? []).every((o) => canonicalCanvasObject(o) === o);
}
