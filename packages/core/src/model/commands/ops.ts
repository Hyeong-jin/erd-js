// 기본 변경(primitive op)과 그 적용 (design.md §5.1, D-2).
//
// 기본 변경은 네 가지다: 요소 추가, 요소 삭제, 필드 설정, 배열 순서 변경. 각각 반대 변경을 계산할 수 있다.
// 저장소의 스키마는 바꾸지 않는 값으로 다룬다. Draft는 적용할 때 건드린 경로의 객체만 한 번씩 복사하고
// (copy-on-write), 건드리지 않은 객체는 그대로 둔다. 그래서 바뀌지 않은 테이블은 객체 식별이 유지된다(D-3).
import type { Schema } from '../types.js';

/** ID로 찾는 배열 요소 */
export interface Identified {
  readonly id: string;
}

/** 요소가 들어 있는 배열. 컬럼·인덱스 배열은 테이블 ID로 찾는다 */
export type CollectionRef =
  | { readonly kind: 'tables' | 'relationships' | 'groups' | 'subjectAreas' | 'canvasObjects' }
  | { readonly kind: 'columns' | 'indexes'; readonly tableId: string };

/** 필드 설정의 대상 */
export type ElementRef =
  | { readonly kind: 'schema' }
  | {
      readonly kind: 'table' | 'relationship' | 'group' | 'subjectArea' | 'canvasObject';
      readonly id: string;
    }
  | { readonly kind: 'column' | 'index'; readonly tableId: string; readonly id: string };

/**
 * 기본 변경. 값은 바꾸지 않는 값으로 다루며, 필드 설정의 `undefined`는 "필드 없음"이다.
 * 추가·삭제의 `value`는 반대 변경을 만들 때 쓴다.
 */
export type PrimitiveOp =
  | {
      readonly type: 'add' | 'remove';
      readonly collection: CollectionRef;
      readonly index: number;
      readonly value: Identified;
    }
  | {
      readonly type: 'set';
      readonly target: ElementRef;
      readonly field: string;
      readonly before: unknown;
      readonly after: unknown;
    }
  | {
      readonly type: 'move';
      readonly collection: CollectionRef;
      readonly id: string;
      readonly from: number;
      readonly to: number;
    };

/** 반대 변경 */
export function invertOp(op: PrimitiveOp): PrimitiveOp {
  switch (op.type) {
    case 'add':
      return { ...op, type: 'remove' };
    case 'remove':
      return { ...op, type: 'add' };
    case 'set':
      return { ...op, before: op.after, after: op.before };
    case 'move':
      return { ...op, from: op.to, to: op.from };
  }
}

/** 기본 변경 목록 전체의 반대(역순) */
export function invertOps(ops: readonly PrimitiveOp[]): PrimitiveOp[] {
  const out: PrimitiveOp[] = [];
  for (let i = ops.length - 1; i >= 0; i--) out.push(invertOp(ops[i] as PrimitiveOp));
  return out;
}

/**
 * 배열 → (ID → 첫 위치) 색인. 저장소 하나가 하나를 갖는다(모듈 전역 상태 없음).
 * 배열을 복사하면 같은 색인을 넘겨 주고, 구조가 바뀐 배열의 색인은 버린다. 색인 객체 자체는 바꾸지 않는다.
 */
export class IdPositions {
  private readonly maps = new WeakMap<readonly Identified[], Map<string, number>>();

  indexOf(array: readonly Identified[], id: string): number {
    let map = this.maps.get(array);
    if (map === undefined) {
      map = new Map();
      for (let i = 0; i < array.length; i++) {
        const key = (array[i] as Identified).id;
        // ID가 겹친 불러온 데이터에서는 첫 요소를 가리킨다(선형 탐색과 같은 결과).
        if (!map.has(key)) map.set(key, i);
      }
      this.maps.set(array, map);
    }
    return map.get(id) ?? -1;
  }

  transfer(from: readonly Identified[], to: readonly Identified[]): void {
    const map = this.maps.get(from);
    if (map !== undefined) this.maps.set(to, map);
  }

  invalidate(array: readonly Identified[]): void {
    this.maps.delete(array);
  }
}

type Mutable = Record<string, unknown>;

// @MX:NOTE: [AUTO] copy-on-write 계약 — Draft는 바탕 스키마를 절대 바꾸지 않는다. 처음 건드리는 객체·배열만 얕게 복사해
// `fresh`에 등록하고, 그 뒤로는 복사본을 직접 고친다. 그래서 (1) 거부된 명령은 Draft를 버리기만 하면 되고
// (부분 적용 상태 없음, design.md §5.1), (2) 바뀌지 않은 객체는 식별이 유지된다(AC-CORE-010 `===`).
// 필드 이름은 명령 처리기와 차이 계산기가 알려진 필드 목록에서만 고른다. 입력에서 온 키로 쓰지 않는다.
export class Draft {
  private current: Schema;
  private readonly fresh = new Set<object>();

  constructor(
    base: Schema,
    private readonly positions: IdPositions,
  ) {
    this.current = base;
  }

  get schema(): Schema {
    return this.current;
  }

  /** 기본 변경 하나를 적용한다. 대상이 없거나 위치가 맞지 않으면 내부 오류다(처리기가 먼저 확인한다). */
  apply(op: PrimitiveOp): void {
    switch (op.type) {
      case 'set': {
        const element = this.ownElement(op.target);
        // 필드 이름은 처리기·차이 계산기가 알려진 필드 목록에서만 고른다(입력에서 온 키가 아님).
        if (op.after === undefined) Reflect.deleteProperty(element, op.field);
        else element[op.field] = op.after;
        return;
      }
      case 'add': {
        const array = this.ownCollection(op.collection);
        if (op.index < 0 || op.index > array.length) throw internal(`add index ${op.index}`);
        array.splice(op.index, 0, op.value);
        this.positions.invalidate(array);
        return;
      }
      case 'remove': {
        const array = this.ownCollection(op.collection);
        if (array[op.index]?.id !== op.value.id) throw internal(`remove ${op.value.id}`);
        array.splice(op.index, 1);
        this.positions.invalidate(array);
        return;
      }
      case 'move': {
        const array = this.ownCollection(op.collection);
        const [item] = array.splice(op.from, 1);
        if (item?.id !== op.id) throw internal(`move ${op.id}`);
        array.splice(op.to, 0, item);
        this.positions.invalidate(array);
        return;
      }
    }
  }

  private ownSchema(): Mutable {
    if (!this.fresh.has(this.current)) {
      this.current = { ...this.current };
      this.fresh.add(this.current);
    }
    return this.current as unknown as Mutable;
  }

  private ownArray(parent: Mutable, key: string): Identified[] {
    const array = parent[key];
    if (!Array.isArray(array)) throw internal(`missing collection ${key}`);
    if (this.fresh.has(array)) return array as Identified[];
    const copy = array.slice() as Identified[];
    this.positions.transfer(array as Identified[], copy);
    this.fresh.add(copy);
    parent[key] = copy;
    return copy;
  }

  private ownItem(array: Identified[], id: string): Mutable {
    const index = this.positions.indexOf(array, id);
    if (index < 0) throw internal(`missing element ${id}`);
    const item = array[index] as Identified;
    if (this.fresh.has(item)) return item as unknown as Mutable;
    const copy = { ...item };
    this.fresh.add(copy);
    array[index] = copy;
    return copy as unknown as Mutable;
  }

  private ownTable(tableId: string): Mutable {
    return this.ownItem(this.ownArray(this.ownSchema(), 'tables'), tableId);
  }

  private ownCollection(ref: CollectionRef): Identified[] {
    if (ref.kind === 'columns' || ref.kind === 'indexes') {
      return this.ownArray(this.ownTable(ref.tableId), ref.kind);
    }
    return this.ownArray(this.ownSchema(), ref.kind);
  }

  private ownElement(ref: ElementRef): Mutable {
    switch (ref.kind) {
      case 'schema':
        return this.ownSchema();
      case 'table':
        return this.ownTable(ref.id);
      case 'column':
      case 'index':
        return this.ownItem(
          this.ownArray(this.ownTable(ref.tableId), ref.kind === 'column' ? 'columns' : 'indexes'),
          ref.id,
        );
      default:
        return this.ownItem(this.ownArray(this.ownSchema(), COLLECTION_OF[ref.kind]), ref.id);
    }
  }
}

const COLLECTION_OF = {
  relationship: 'relationships',
  group: 'groups',
  subjectArea: 'subjectAreas',
  canvasObject: 'canvasObjects',
} as const;

function internal(message: string): Error {
  return new Error(`erd-js internal error: ${message}`);
}
