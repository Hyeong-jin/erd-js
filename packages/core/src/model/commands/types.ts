// 명령 계층의 공개 타입 (REQ-CORE-010·011·012, design.md §5).
import type { DerivedIndex } from '../derived-index.js';
import type {
  CanvasBoxObject,
  CanvasLineObject,
  CanvasObject,
  Column,
  Group,
  Index,
  JsonValue,
  Relationship,
  Schema,
  SubjectArea,
  Table,
  UnknownFields,
  ViewSettings,
} from '../types.js';

/**
 * 부분 변경. 적은 키만 바꾼다. 선택 필드에 `undefined`를 주면 그 필드를 지운다.
 * 필수 필드에는 `undefined`를 줄 수 없다.
 */
export type Patch<T, K extends keyof T> = {
  [P in K]?: undefined extends T[P] ? T[P] | undefined : T[P];
};

export type TablePatch = Patch<
  Table,
  | 'logicalName'
  | 'physicalName'
  | 'comment'
  | 'position'
  | 'color'
  | 'collapsed'
  | 'groupId'
  | 'extra'
>;
export type ColumnPatch = Patch<Column, Exclude<keyof Column, 'id'>>;
export type IndexPatch = Patch<Index, 'name' | 'columnIds' | 'unique' | 'extra'>;
export type RelationshipPatch = Patch<
  Relationship,
  | 'name'
  | 'identifying'
  | 'parentCardinality'
  | 'childCardinality'
  | 'onDelete'
  | 'onUpdate'
  | 'constraintName'
  | 'phrase'
  | 'route'
  | 'extra'
>;
export type GroupPatch = Patch<Group, 'name' | 'color' | 'fill' | 'collapsed' | 'extra'>;
// positions: 탭 자리(SPEC-AREA-001). tableIds에서 빠지는 테이블의 자리는 같은 명령에서 함께 빠진다
export type SubjectAreaPatch = Patch<
  SubjectArea,
  'name' | 'tableIds' | 'positions' | 'collapsedTables' | 'collapsedGroups' | 'extra'
>;
/**
 * 캔버스 물건 부분 변경(SPEC-CANVAS-001 design.md §3). id·kind는 바꾸지 않는다. 종류가 받지 않는 필드는 거부한다.
 * 빈 글(`text: ""`)·거짓 깃발(`false`)은 키를 지운다
 */
export type CanvasObjectPatch = Patch<
  CanvasBoxObject,
  | 'shape'
  | 'area'
  | 'layer'
  | 'locked'
  | 'x'
  | 'y'
  | 'w'
  | 'h'
  | 'text'
  | 'fill'
  | 'color'
  | 'borderWidth'
  | 'dashed'
  | 'fontSize'
  | 'textColor'
  | 'bold'
  | 'italic'
  | 'align'
  | 'extra'
> &
  Patch<CanvasLineObject, 'from' | 'to' | 'arrow' | 'route'>;
export interface SchemaPatch {
  /** 대상 DB(SPEC-DB-001). 새로 넣거나 바꾸는 값은 다섯 DB 중 하나여야 한다. `undefined`는 지우기(검사 없음) */
  target?: string | undefined;
  meta?: Record<string, JsonValue> | undefined;
  extra?: UnknownFields | undefined;
}

/**
 * 새 관계. 자식 컬럼은 관계 만들기 규칙이 정한다(REQ-CORE-013). `childColumnIds`를 주면 그 선택을 따른다(SPEC-REL-001 REQ-REL-005).
 * `id`가 없으면 기본 규칙(`부모ID(컬럼…)-자식ID(컬럼…)`, 같은 끝점이면 `#N`, design.md §4.3)으로 만든다.
 * `parentColumnIds`가 없으면 부모 PK 컬럼 전부다. 빈 목록이거나, 부모에 PK가 없거나, 부모 끝이 여럿(다대다)이면
 * 컬럼 쌍 없이 테이블끼리만 잇는다.
 */
export interface NewRelationship {
  id?: string;
  name?: string;
  parentTableId: string;
  parentColumnIds?: string[];
  childTableId: string;
  /**
   * 부모 컬럼마다 자식 컬럼 선택(SPEC-REL-001 REQ-REL-005). 문자열은 그 컬럼 연결(소유 아님), `null`은 늘 새 소유 컬럼
   * (이름은 관계 만들기 규칙의 새 FK 이름: 부모 고유 키는 `<부모 테이블>_<부모 컬럼>`(이미 `<부모 테이블>_`로 시작하면 그대로),
   * 부모가 받은 키는 그 이름, 자기 참조는
   * `parent_<이름>`, 있으면 `_N`). 없으면 관계 만들기 규칙. 개수 불일치·없는 컬럼·중복·타입 다름·
   * 자기 참조의 자기 자신·비식별의 자식 PK는 INVALID_VALUE로 거부한다
   */
  childColumnIds?: (string | null)[];
  identifying: boolean;
  parentCardinality: Relationship['parentCardinality'];
  childCardinality: Relationship['childCardinality'];
  onDelete?: string;
  onUpdate?: string;
  /** FK 제약 이름(SPEC-REL-001 REQ-REL-006) */
  constraintName?: string;
  phrase?: Relationship['phrase'];
  route?: Relationship['route'];
  extra?: UnknownFields;
}

/** 대응 변경의 쌍 하나(SPEC-REL-001 REQ-REL-008). `childColumnId: null`은 늘 새 소유 컬럼(REQ-REL-005의 빈 선택) */
export interface RelationshipPair {
  parentColumnId: string;
  childColumnId: string | null;
}

/** 편집 명령. 모든 상태 변경은 이 명령을 지난다(design.md §1). `index`는 넣을 배열 위치(없으면 맨 뒤) */
export type Command =
  | { type: 'addTable'; table: Table; index?: number }
  | { type: 'removeTable'; tableId: string }
  | { type: 'updateTable'; tableId: string; set: TablePatch }
  | { type: 'addColumn'; tableId: string; column: Column; index?: number }
  | { type: 'removeColumn'; tableId: string; columnId: string }
  | { type: 'updateColumn'; tableId: string; columnId: string; set: ColumnPatch }
  | { type: 'moveColumn'; tableId: string; columnId: string; index: number }
  | { type: 'addIndex'; tableId: string; index: Index; at?: number }
  | { type: 'removeIndex'; tableId: string; indexId: string }
  | { type: 'updateIndex'; tableId: string; indexId: string; set: IndexPatch }
  | { type: 'addRelationship'; relationship: NewRelationship; index?: number }
  /**
   * 관계를 적힌 그대로 넣는다(붙여넣기용, plan.md §D.2). 자식 컬럼·소유 목록을 입력대로 쓰고, 관계 만들기 규칙·NULL 동기화·PK 연쇄를
   * 하지 않는다. 일관성 규칙 가운데 식별 고리·식별 자기 참조 검사(REQ-CORE-019)만 한다. 참조하는 테이블·컬럼은 있어야 한다
   */
  | { type: 'insertRelationship'; relationship: Relationship; index?: number }
  | { type: 'removeRelationship'; relationshipId: string }
  | { type: 'updateRelationship'; relationshipId: string; set: RelationshipPatch }
  /**
   * 관계 한쪽 끝을 다른 테이블로 옮긴다(SPEC-REL-001 REQ-REL-007, design.md §4.3). 같은 레코드의 끝점·쌍·소유 목록만 다시 쓰고
   * ID와 배열 위치는 그대로다. 자식 끝의 `columnIds`는 부모 컬럼마다 자식 컬럼 선택(`null`은 새 소유 컬럼, 없으면 관계 만들기 규칙),
   * 부모 끝의 `columnIds`는 새 부모 키(없으면 새 부모 PK)다
   */
  | {
      type: 'reconnectRelationship';
      id: string;
      end: 'parent' | 'child';
      tableId: string;
      columnIds?: (string | null)[];
    }
  /** 관계의 컬럼 쌍을 바꾼다(REQ-REL-008, design.md §4.4). `childColumnId: null`은 새 소유 컬럼 */
  | { type: 'remapRelationship'; id: string; pairs: RelationshipPair[] }
  /** 관계의 부모·자식을 맞바꾼다(REQ-REL-009, design.md §4.5). 비식별 관계만 */
  | { type: 'reverseRelationship'; id: string }
  | { type: 'addGroup'; group: Group; index?: number }
  | { type: 'removeGroup'; groupId: string }
  | { type: 'updateGroup'; groupId: string; set: GroupPatch }
  | { type: 'addSubjectArea'; subjectArea: SubjectArea; index?: number }
  | { type: 'removeSubjectArea'; subjectAreaId: string }
  | { type: 'updateSubjectArea'; subjectAreaId: string; set: SubjectAreaPatch }
  /** 영역(탭) 차례를 옮긴다. `index`는 옮긴 뒤의 자리(0부터). 소속 테이블·탭 자리·물건·활성 탭은 그대로다 */
  | { type: 'moveSubjectArea'; subjectAreaId: string; index: number }
  /**
   * 캔버스 물건(SPEC-CANVAS-001 design.md §3). `index`는 그리는 차례 자리다. 층 안 차례 바꾸기는 batch[remove, add(index)].
   * 마지막 물건을 지우면 `canvasObjects` 키가 사라진다
   */
  | { type: 'addCanvasObject'; object: CanvasObject; index?: number }
  | { type: 'updateCanvasObject'; objectId: string; set: CanvasObjectPatch }
  | { type: 'removeCanvasObject'; objectId: string }
  | { type: 'setView'; view: ViewSettings | undefined }
  | { type: 'updateSchema'; set: SchemaPatch }
  /**
   * 스키마를 통째로 바꾼다. 요소를 ID로 견줘 다른 것만 바꾸고, 실행 취소 한 단계로 남는다(에디터 `load`는 기록을 지운다).
   * 연쇄 규칙 없이 받은 그대로 두므로, 다른 곳에서 고친 사본을 다시 넣을 때 쓴다. 보고 있는 주제 영역 탭은 그대로다
   */
  | { type: 'replaceSchema'; schema: Schema }
  /** 여러 명령을 한 명령으로 묶는다. 하나라도 거부되면 아무것도 적용하지 않는다(붙여넣기 등) */
  | { type: 'batch'; commands: Command[] };

/**
 * 거부 이유 코드. 식별 규칙 거부 세 가지(REQ-CORE-019): `IDENTIFYING_CYCLE`(식별 관계 고리),
 * `IDENTIFYING_SELF_REFERENCE`(자기 참조 관계를 식별로), `IDENTIFYING_FK_NULLABLE`(식별 관계 FK 컬럼을 NULL 허용으로).
 */
export type RejectionCode =
  | 'NOT_FOUND'
  | 'DUPLICATE_ID'
  | 'INVALID_VALUE'
  | 'IN_USE'
  | 'TRANSACTION_CLOSED'
  | 'IDENTIFYING_CYCLE'
  | 'IDENTIFYING_SELF_REFERENCE'
  | 'IDENTIFYING_FK_NULLABLE';

/** 명령 거부 이유(REQ-CORE-019). 거부된 명령은 모델을 바꾸지 않는다 */
export interface CommandRejection {
  readonly code: RejectionCode;
  readonly message: string;
}

export type CommandResult =
  | {
      readonly ok: true;
      /** 이 명령으로 낸 변경 이벤트. 바뀐 것이 없거나 열린 트랜잭션 안이면 null */
      readonly event: ChangeEvent | null;
    }
  | { readonly ok: false; readonly reason: CommandRejection };

/** 테이블 안 요소(컬럼·인덱스)의 주소 */
export interface TableChildRef {
  readonly tableId: string;
  readonly id: string;
}

export interface ElementChanges<T> {
  readonly added: readonly T[];
  readonly updated: readonly T[];
  readonly removed: readonly T[];
}

/** 'view': 실행 취소 기록 밖에서 활성 주제 영역(탭)만 바뀜(SPEC-AREA-001 design.md §3.1) */
export type ChangeCause = 'command' | 'undo' | 'redo' | 'replace' | 'view';

/**
 * 변경 이벤트 (design.md §5.2). 트랜잭션 하나에 하나를 낸다.
 * 목록은 트랜잭션 전체의 순 변화다(추가 뒤 삭제한 요소는 빠진다). 테이블을 추가·삭제하면 그 안의 컬럼·인덱스는 따로 적지 않는다.
 */
export interface ChangeEvent {
  readonly cause: ChangeCause;
  readonly tables: ElementChanges<string>;
  readonly columns: ElementChanges<TableChildRef>;
  readonly indexes: ElementChanges<TableChildRef>;
  readonly relationships: ElementChanges<string>;
  readonly groups: ElementChanges<string>;
  readonly subjectAreas: ElementChanges<string>;
  /** 캔버스 물건(SPEC-CANVAS-001) */
  readonly canvasObjects: ElementChanges<string>;
  /** 보기 설정이 바뀌었는가 */
  readonly view: boolean;
  /** 스키마 수준 필드(`meta`, 모르는 필드, `version`)가 바뀌었는가 */
  readonly schema: boolean;
}

export type ChangeListener = (event: ChangeEvent) => void;

/** 자동 위치 설정 경로의 입력 (design.md §9.3) */
export interface AutoPosition {
  readonly tableId: string;
  readonly x: number;
  readonly y: number;
}

/**
 * 드래그처럼 나뉘어 들어오는 동작을 묶는 열린 트랜잭션 (design.md §5.1).
 * 안에서 실행한 명령은 저장소에 바로 적용되지만, 닫을 때(commit) 이벤트 하나와 실행 취소 한 단계가 된다.
 */
export interface Transaction {
  readonly open: boolean;
  execute(command: Command): CommandResult;
  /** 닫고 이벤트를 낸다. 바뀐 것이 없거나 이미 닫혔으면 null */
  commit(): ChangeEvent | null;
  /** 지금까지 바꾼 것을 되돌리고 닫는다. 이벤트와 기록을 남기지 않는다 */
  cancel(): void;
}

export interface Store {
  /** 현재 스키마. 바꾸지 않는 값이며, 저장소가 다음에 바뀌어도 이 객체는 그대로다. 호출자가 고치면 안 된다 */
  getSchema(): Schema;
  getIndex(): DerivedIndex;
  execute(command: Command): CommandResult;
  /**
   * 트랜잭션을 연다. live면 명령마다 이벤트를 내고(다시 실행 목록을 비움), commit은 이벤트 없이 기록만, cancel은 되돌린 것이 있으면
   * 이벤트 하나를 낸다(SPEC-EDIT-001 design.md §5.2, 에디터 beginTransaction이 쓴다)
   */
  beginTransaction(live?: boolean): Transaction;
  undo(): ChangeEvent | null;
  redo(): ChangeEvent | null;
  canUndo(): boolean;
  canRedo(): boolean;
  /**
   * 외부 스키마 교체 (REQ-CORE-011). 차이가 없으면 아무것도 하지 않고 null.
   * `keepPositions`면 새 스키마에 위치가 없는 테이블은 손으로 옮긴 자리도 지킨다(위치를 담지 못하는 형식)
   */
  setSchema(schema: Schema, keepPositions?: boolean): ChangeEvent | null;
  /** 자동 위치 설정 (REQ-CORE-012). 적용한 테이블 ID 목록을 돌려준다. 이벤트와 기록을 남기지 않는다 */
  setAutoPositions(positions: Iterable<AutoPosition>): string[];
  subscribe(listener: ChangeListener): () => void;
}
