// 기본 변경 목록 → 변경 이벤트 (design.md §5.2).
import type { CollectionRef, ElementRef, Identified, PrimitiveOp } from './ops.js';
import type { ChangeCause, ChangeEvent, ElementChanges, TableChildRef } from './types.js';

type Kind =
  'table' | 'column' | 'index' | 'relationship' | 'group' | 'subjectArea' | 'canvasObject';

interface Entry {
  readonly kind: Kind;
  readonly id: string;
  readonly tableId: string;
  /** 트랜잭션 시작 때 있었는가 */
  readonly before: boolean;
  /** 지금 있는가 */
  after: boolean;
}

const KIND_OF_COLLECTION = {
  tables: 'table',
  relationships: 'relationship',
  groups: 'group',
  subjectAreas: 'subjectArea',
  canvasObjects: 'canvasObject',
  columns: 'column',
  indexes: 'index',
} as const satisfies Record<CollectionRef['kind'], Kind>;

/** 필드 이름이 요소 배열인 경우(통째로 바꾼 컨테이너 필드) */
const CONTAINER_FIELDS: Record<string, Partial<Record<string, Kind>>> = {
  schema: {
    tables: 'table',
    relationships: 'relationship',
    groups: 'group',
    subjectAreas: 'subjectArea',
    // 첫 물건 추가·마지막 물건 삭제는 배열 필드를 통째로 둔다·지운다(SPEC-CANVAS-001 design.md §2.3.2)
    canvasObjects: 'canvasObject',
  },
  table: { columns: 'column', indexes: 'index' },
};

// @MX:NOTE: [AUTO] 이벤트 계산 규칙 — 요소마다 "처음 있었는가"(첫 기본 변경이 추가면 없었음)와 "지금 있는가"를 따라가
// 추가(없었음→있음)·삭제(있었음→없음)·변경(있었음→있음)으로 나눈다. 없었다가 없어진 요소는 빠진다.
// 목록 순서는 기본 변경에서 처음 나온 순서다. 삭제된 테이블 안의 컬럼·인덱스 항목은 지운다(테이블 항목이 대신한다).
export function summarizeOps(cause: ChangeCause, ops: readonly PrimitiveOp[]): ChangeEvent {
  const entries = new Map<string, Entry>();
  let view = false;
  let schema = false;

  const touch = (kind: Kind, id: string, tableId: string, existed: boolean, exists: boolean) => {
    const key = `${kind}\u0000${tableId}\u0000${id}`;
    const entry = entries.get(key);
    if (entry === undefined)
      entries.set(key, { kind, id, tableId, before: existed, after: exists });
    else entry.after = exists;
  };

  for (const op of ops) {
    switch (op.type) {
      case 'add':
      case 'remove': {
        const kind = KIND_OF_COLLECTION[op.collection.kind];
        const added = op.type === 'add';
        touch(kind, op.value.id, tableIdOf(op.collection), !added, added);
        break;
      }
      case 'move':
        touch(KIND_OF_COLLECTION[op.collection.kind], op.id, tableIdOf(op.collection), true, true);
        break;
      case 'set': {
        const target = op.target;
        const container = CONTAINER_FIELDS[target.kind]?.[op.field];
        if (container !== undefined) {
          const tableId = target.kind === 'table' ? target.id : '';
          diffContainer(op.before, op.after, (id, existed, exists) =>
            touch(container, id, tableId, existed, exists),
          );
        } else if (target.kind === 'schema') {
          if (op.field === 'view') view = true;
          else schema = true;
        } else {
          touch(target.kind, target.id, tableIdOfElement(target), true, true);
        }
        break;
      }
    }
  }

  const removedTables = new Set<string>();
  for (const e of entries.values())
    if (e.kind === 'table' && e.before && !e.after) removedTables.add(e.id);

  const lists = {
    table: emptyLists<string>(),
    column: emptyLists<TableChildRef>(),
    index: emptyLists<TableChildRef>(),
    relationship: emptyLists<string>(),
    group: emptyLists<string>(),
    subjectArea: emptyLists<string>(),
    canvasObject: emptyLists<string>(),
  };
  for (const e of entries.values()) {
    const bucket = e.before ? (e.after ? 'updated' : 'removed') : e.after ? 'added' : null;
    if (bucket === null) continue;
    if (e.kind === 'column' || e.kind === 'index') {
      if (removedTables.has(e.tableId)) continue;
      lists[e.kind][bucket].push({ tableId: e.tableId, id: e.id });
    } else {
      lists[e.kind][bucket].push(e.id);
    }
  }

  return {
    cause,
    tables: lists.table,
    columns: lists.column,
    indexes: lists.index,
    relationships: lists.relationship,
    groups: lists.group,
    subjectAreas: lists.subjectArea,
    canvasObjects: lists.canvasObject,
    view,
    schema,
  };
}

function emptyLists<T>(): { added: T[]; updated: T[]; removed: T[] } & ElementChanges<T> {
  return { added: [], updated: [], removed: [] };
}

function tableIdOf(ref: CollectionRef): string {
  return ref.kind === 'columns' || ref.kind === 'indexes' ? ref.tableId : '';
}

function tableIdOfElement(ref: ElementRef): string {
  return ref.kind === 'column' || ref.kind === 'index' ? ref.tableId : '';
}

/**
 * 통째로 바꾼 요소 배열의 전후를 ID별로 비교한다. 같은 ID가 여러 번 나올 수 있으므로(불러온 데이터)
 * ID별 객체 목록이 하나라도 다르면(객체 식별 기준) 변경으로 본다.
 */
function diffContainer(
  before: unknown,
  after: unknown,
  report: (id: string, existed: boolean, exists: boolean) => void,
): void {
  const a = groupById(before);
  const b = groupById(after);
  for (const [id, items] of a) {
    const next = b.get(id);
    if (next === undefined) report(id, true, false);
    else if (next.length !== items.length || next.some((item, i) => item !== items[i])) {
      report(id, true, true);
    }
  }
  for (const id of b.keys()) if (!a.has(id)) report(id, false, true);
}

function groupById(value: unknown): Map<string, Identified[]> {
  const map = new Map<string, Identified[]>();
  if (!Array.isArray(value)) return map;
  for (const item of value as Identified[]) {
    const list = map.get(item.id);
    if (list === undefined) map.set(item.id, [item]);
    else list.push(item);
  }
  return map;
}
