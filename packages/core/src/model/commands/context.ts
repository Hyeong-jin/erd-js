// 명령 처리 문맥: 현재 상태 읽기, 기본 변경 기록·적용, 값 검사, 거부.
import { decodeSchemaObject, encodeSchemaObject } from '../../formats/object-codec.js';
import type { TargetBox } from '../../render/canvas-geometry.js';
import { canonicalCanvasObjects } from '../canvas-objects.js';
import { canonicalColumnStyles } from '../column-style.js';
import { dropEmptyPhysicalTypes } from '../data-types.js';
import { buildDerivedIndex } from '../derived-index.js';
import { cleanRelationships } from '../normalize.js';
import type { DerivedIndex } from '../derived-index.js';
import { ErdError } from '../errors.js';
import type {
  CanvasObject,
  Column,
  Group,
  Index,
  Relationship,
  Schema,
  SubjectArea,
  Table,
} from '../types.js';
import type {
  CollectionRef,
  Draft,
  ElementRef,
  Identified,
  IdPositions,
  PrimitiveOp,
} from './ops.js';
import type { CommandRejection, RejectionCode } from './types.js';

/** 선의 탭(area)에서 대상 ID의 지금 그린 외곽. 모르면 null(모델 값으로 어림) */
export type LineTargetBoxes = (id: string, area: string | undefined) => TargetBox | null;

/** 명령 거부 신호. 저장소 경계에서 잡아 CommandResult로 바꾼다 */
export class Rejected extends Error {
  constructor(readonly reason: CommandRejection) {
    super(reason.message);
    this.name = 'Rejected';
  }
}

export function reject(code: RejectionCode, message: string): never {
  throw new Rejected({ code, message });
}

/** 파생 색인 캐시. 색인은 관계 배열에서만 계산하므로, 관계 배열이 바뀐 때만 다시 만든다 */
export class IndexCache {
  private relationships: readonly Relationship[] | null = null;
  private index: DerivedIndex | null = null;

  get(schema: Schema): DerivedIndex {
    if (this.index === null || this.relationships !== schema.relationships) {
      this.index = buildDerivedIndex(schema);
      this.relationships = schema.relationships;
    }
    return this.index;
  }
}

/** JSON 같은 값의 깊은 비교(키 순서 무관). 바뀌지 않은 값은 기본 변경을 만들지 않는다 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameValue(item, b[i]))
    );
  }
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) return false;
  return keysA.every(
    (key) =>
      Object.hasOwn(b, key) &&
      sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

const EMPTY: readonly Identified[] = [];

function shell(parts: Partial<Schema>): Schema {
  return { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [], ...parts };
}

function holder(parts: Partial<Table>): Table {
  return { id: '', physicalName: '', columns: [], ...parts };
}

/**
 * 명령 입력 값을 모델 타입 규칙으로 검사하고 복사한다. JSON 어댑터와 같은 필드 목록 검사(object-codec)를 쓴다.
 * 복사본은 자기 속성만 가지며(프로토타입 오염 방지), 호출자가 나중에 입력 객체를 고쳐도 저장소에 새지 않는다.
 * 규칙에 맞지 않으면 INVALID_VALUE로 거부한다.
 * 빈 재정의 묶음은 키 없음으로 바꾼다(SPEC-DB-001 REQ-DB-007, design.md §5.1): 명령 경로는 normalizeSchema를 지나지 않으므로 여기서 따로 한다.
 * 관계 새 필드의 빈 값과 컬럼 꾸밈의 정규형(SPEC-STYLE-001 design.md §3.2)도 같은 이유로 여기서 정리한다(SPEC-REL-001 design.md §1.1).
 * 정리된 값의 `undefined`는 patch의 ctx.set으로 키 삭제가 된다.
 */
function sanitized(parts: Partial<Schema>, what: string): Schema {
  try {
    // 캔버스 물건의 바른 꼴(빈 글·거짓 깃발은 키 없음, SPEC-CANVAS-001 design.md §2.3.2)도 같은 이유로 여기서 맞춘다
    return canonicalCanvasObjects(
      cleanRelationships(
        canonicalColumnStyles(
          dropEmptyPhysicalTypes(decodeSchemaObject(encodeSchemaObject(shell(parts)))),
        ),
      ),
    );
  } catch (error) {
    if (error instanceof ErdError) reject('INVALID_VALUE', `Invalid ${what}: ${error.message}`);
    throw error;
  }
}

export const sanitize = {
  table: (value: unknown): Table => first(sanitized({ tables: [value as Table] }, 'table').tables),
  column: (value: unknown): Column =>
    first(
      first(sanitized({ tables: [holder({ columns: [value as Column] })] }, 'column').tables)
        .columns,
    ),
  index: (value: unknown): Index =>
    first(
      first(sanitized({ tables: [holder({ indexes: [value as Index] })] }, 'index').tables)
        .indexes ?? [],
    ),
  relationship: (value: unknown): Relationship =>
    first(sanitized({ relationships: [value as Relationship] }, 'relationship').relationships),
  group: (value: unknown): Group => first(sanitized({ groups: [value as Group] }, 'group').groups),
  subjectArea: (value: unknown): SubjectArea =>
    first(sanitized({ subjectAreas: [value as SubjectArea] }, 'subject area').subjectAreas),
  canvasObject: (value: unknown): CanvasObject =>
    first(
      sanitized({ canvasObjects: [value as CanvasObject] }, 'canvas object').canvasObjects ?? [],
    ),
  schemaFields: (value: Partial<Schema>): Schema => sanitized(value, 'schema field'),
};

function first<T>(items: readonly T[]): T {
  return items[0] as T;
}

// @MX:NOTE: [AUTO] 기록 계약 — 처리기는 상태를 이 문맥으로만 바꾼다. set/add/remove/move가 기본 변경을 만들어 Draft에 바로 적용하고
// ops에 쌓으므로, 같은 명령 안의 다음 읽기(연쇄)는 이미 바뀐 상태를 본다. 같은 값을 쓰는 set은 기본 변경을 만들지 않는다.
// 처리기가 reject()로 던지면 저장소는 Draft와 ops를 함께 버린다(부분 적용 없음).
export class CommandContext {
  readonly ops: PrimitiveOp[] = [];

  constructor(
    private readonly draft: Draft,
    private readonly positions: IdPositions,
    private readonly indexCache: IndexCache,
    /** 선 끝 대상의 지금 그린 외곽(엔진이 렌더 데이터로 준다, SPEC-CANVAS-001 M6). 없으면 모델 값으로 어림한다 */
    readonly drawnBox: LineTargetBoxes | null = null,
  ) {}

  get schema(): Schema {
    return this.draft.schema;
  }

  derivedIndex(): DerivedIndex {
    return this.indexCache.get(this.draft.schema);
  }

  collection(ref: CollectionRef): readonly Identified[] {
    if (ref.kind === 'columns' || ref.kind === 'indexes') {
      return this.findTable(ref.tableId)?.[ref.kind] ?? EMPTY;
    }
    // 캔버스 물건 배열은 선택 필드다(0개이면 키 없음, SPEC-CANVAS-001 design.md §2.3.2)
    return this.draft.schema[ref.kind] ?? EMPTY;
  }

  indexIn(ref: CollectionRef, id: string): number {
    return this.positions.indexOf(this.collection(ref), id);
  }

  find(ref: CollectionRef, id: string): Identified | undefined {
    const index = this.indexIn(ref, id);
    return index < 0 ? undefined : this.collection(ref)[index];
  }

  findTable(id: string): Table | undefined {
    const index = this.positions.indexOf(this.draft.schema.tables, id);
    return index < 0 ? undefined : this.draft.schema.tables[index];
  }

  findColumn(tableId: string, id: string): Column | undefined {
    return this.find({ kind: 'columns', tableId }, id) as Column | undefined;
  }

  findRelationship(id: string): Relationship | undefined {
    return this.find({ kind: 'relationships' }, id) as Relationship | undefined;
  }

  element(ref: ElementRef): Record<string, unknown> | undefined {
    switch (ref.kind) {
      case 'schema':
        return this.draft.schema as unknown as Record<string, unknown>;
      case 'table':
        return this.findTable(ref.id) as Record<string, unknown> | undefined;
      case 'column':
      case 'index':
        return this.find(
          { kind: ref.kind === 'column' ? 'columns' : 'indexes', tableId: ref.tableId },
          ref.id,
        ) as Record<string, unknown> | undefined;
      default:
        return this.find({ kind: COLLECTION_OF[ref.kind] }, ref.id) as
          Record<string, unknown> | undefined;
    }
  }

  /** 필드를 설정한다. `undefined`는 필드 삭제. 같은 값이면 아무것도 하지 않는다 */
  set(target: ElementRef, field: string, value: unknown): void {
    const element = this.element(target);
    if (element === undefined) throw new Error(`erd-js internal error: set on missing element`);
    const before = element[field];
    if (sameValue(before, value)) return;
    this.record({ type: 'set', target, field, before, after: value });
  }

  add(ref: CollectionRef, index: number, value: Identified): void {
    this.record({ type: 'add', collection: ref, index, value });
  }

  remove(ref: CollectionRef, id: string): void {
    const index = this.indexIn(ref, id);
    const value = this.collection(ref)[index];
    if (value === undefined) throw new Error(`erd-js internal error: remove missing ${id}`);
    this.record({ type: 'remove', collection: ref, index, value });
  }

  move(ref: CollectionRef, id: string, to: number): void {
    const from = this.indexIn(ref, id);
    if (from < 0) throw new Error(`erd-js internal error: move missing ${id}`);
    if (from !== to) this.record({ type: 'move', collection: ref, id, from, to });
  }

  private record(op: PrimitiveOp): void {
    this.draft.apply(op);
    this.ops.push(op);
  }
}

const COLLECTION_OF = {
  relationship: 'relationships',
  group: 'groups',
  subjectArea: 'subjectAreas',
  canvasObject: 'canvasObjects',
} as const;
