// 보기 설정 (SPEC-ENGINE-001 T-049, design.md §3.3·§8.1, REQ-ENG-017·021).
// 보기 설정은 모델의 Schema.view(SPEC-CORE-001 ViewSettings)에 있다. 엔진은 그 값을 읽어 그리기에 쓰고(resolveView),
// 바꿀 때는 SPEC-CORE-001 setView 명령 하나를 낸다(viewCommand, 공개 API setView). 순수 계산만 둔다.
import { physicalTypeText } from '../dialects/index.js';
import type { Command, CommandRejection } from '../model/commands/types.js';
import { isDatabaseId, type DatabaseId } from '../model/data-types.js';
import type {
  Column,
  NameDisplay,
  Notation,
  Schema,
  SubjectArea,
  ViewSettings,
} from '../model/types.js';
import {
  DEFAULT_NAMES,
  DEFAULT_VISIBLE_FIELDS,
  sizeViewOf,
  type VisibleField,
} from './table-metrics.js';

// 항목 이름·기본값·이름 표시 규칙은 공유 표 크기 모듈(table-metrics.ts)에 있다: @erd-js/core/layout이 dialects 없이 같은 규칙을 쓴다(SPEC-LAYOUT-001 REQ-LAY-025)
export {
  DEFAULT_NAMES,
  DEFAULT_VISIBLE_FIELDS,
  VISIBLE_FIELD_NAMES,
  displayNames,
} from './table-metrics.js';
export type { VisibleField } from './table-metrics.js';
export const DEFAULT_NOTATION: Notation = 'ie';

const NAMES: readonly NameDisplay[] = ['logical', 'physical', 'both'];
const NOTATIONS: readonly Notation[] = ['ie', 'idef1x'];

/** 그리기가 쓰는 보기 설정 */
export interface ResolvedView {
  readonly names: NameDisplay;
  readonly notation: Notation;
  readonly fields: Readonly<Record<VisibleField, boolean>>;
  readonly subjectAreaId: string | null;
  /** 주제 영역 필터의 테이블 ID. 필터가 없거나 영역이 없으면 null */
  readonly areaTables: ReadonlySet<string> | null;
  /** 활성 주제 영역(탭). 보이는 자리(area.positions, SPEC-AREA-001 design.md §3.2)를 읽는다. "전체"이거나 영역이 없으면 undefined */
  readonly area: SubjectArea | undefined;
  /** 테이블 그림자(T-081). 모델에 키가 없으면 false(기본값 끔, 사용자 확인 대기 T-074) */
  readonly tableShadow: boolean;
  /** 관계 라벨(SPEC-REL-001 REQ-REL-021). 모델에 키가 없으면 true(2026-12-31 사용자 결정) */
  readonly relationshipLabels: boolean;
  /** 관계선을 네 변에 나눠 붙임. 모델에 키가 없으면 true(2026-12-31 사용자 결정), false면 컬럼 행에 붙임 */
  readonly relationshipSides: boolean;
  /**
   * 실효 대상 DB(SPEC-DB-001 design.md §6.2): 모델 Schema.target이 다섯 DB 중 하나면 그 값, 없거나 다섯 밖의 값이면 null(지정 안 함).
   * 모델 보기 설정(ViewSettings)이 아니라 그리기용 값이다. 타입 칸 표시 글자가 이 값과 이름 표시로 정해진다
   */
  readonly target: DatabaseId | null;
}

/** 공개 API getView·setView의 값(design.md §8.1). subjectAreaId null = 필터 없음 */
export interface EngineView {
  readonly names: NameDisplay;
  readonly visibleFields: readonly string[];
  readonly notation: Notation;
  readonly subjectAreaId: string | null;
  /** 그리기에 쓰는 테이블 그림자 값(모델에 키가 없으면 false, design.md §8.2) */
  readonly tableShadow: boolean;
  /** 관계 라벨(SPEC-REL-001 REQ-REL-021, 개정 A9). 모델에 키가 없으면 true */
  readonly relationshipLabels: boolean;
  /** 관계선을 컬럼 행 대신 테이블 네 변에 나눠 붙임. 모델에 키가 없으면 true */
  readonly relationshipSides: boolean;
}

/**
 * 공개 API setView의 값. 준 키만 바꾼다.
 * visibleFields: 배열 = 그 목록(빈 배열 = 모두 숨김), null = 목록을 지워 "정하지 않음"(모든 항목 보임)으로 돌린다.
 * tableShadow: true·false = 그 값, null = 모델 키를 지워 기본값(켬)으로 돌린다(T-081).
 */
export interface ViewPatch {
  readonly names?: NameDisplay;
  readonly visibleFields?: readonly string[] | null;
  readonly notation?: Notation;
  readonly subjectAreaId?: string | null;
  readonly tableShadow?: boolean | null;
  /** 관계 라벨: true·false = 그 값, null = 모델 키를 지워 기본값(켬)으로(SPEC-REL-001 개정 A9) */
  readonly relationshipLabels?: boolean | null;
  /** 관계선을 네 변에 나눠 붙임: true·false = 그 값, null = 모델 키를 지워 기본값(켬)으로 */
  readonly relationshipSides?: boolean | null;
}

export type ViewCommandResult =
  | { readonly ok: true; readonly command: Command | null }
  | { readonly ok: false; readonly reason: CommandRejection };

/** 공개 API getView 값(사본) */
export function viewOf(schema: Schema): EngineView {
  const v = schema.view;
  return {
    names: v?.names ?? DEFAULT_NAMES,
    visibleFields: [...(v?.visibleFields ?? DEFAULT_VISIBLE_FIELDS)],
    notation: v?.notation ?? DEFAULT_NOTATION,
    subjectAreaId: v?.subjectAreaId ?? null,
    // 그림자는 기본으로 켠다. 모델에 shadow=off(false)라고 적혀 있을 때만 끈다
    tableShadow: v?.tableShadow !== false,
    // 관계 라벨과 네 변에 나눠 붙이기는 기본으로 켠다. 모델에 false라고 적혀 있을 때만 끈다
    relationshipLabels: v?.relationshipLabels !== false,
    relationshipSides: v?.relationshipSides !== false,
  };
}

export function resolveView(schema: Schema): ResolvedView {
  const view = viewOf(schema);
  // 이름 표시·항목 보이기는 크기 모듈과 같은 규칙으로 푼다(배치·검사 크기와 그림 크기가 같다)
  const { names, fields } = sizeViewOf(schema);
  const area =
    view.subjectAreaId === null
      ? undefined
      : schema.subjectAreas.find((a) => a.id === view.subjectAreaId);
  return {
    names,
    notation: NOTATIONS.includes(view.notation) ? view.notation : DEFAULT_NOTATION,
    fields,
    subjectAreaId: view.subjectAreaId,
    areaTables: area ? new Set(area.tableIds) : null,
    area,
    tableShadow: view.tableShadow,
    relationshipLabels: view.relationshipLabels,
    relationshipSides: view.relationshipSides,
    target: effectiveTarget(schema),
  };
}

/** 실효 대상 DB: 다섯 DB 중 하나면 그 값, 없거나 다섯 밖의 값(예: mariadb, REQ-DB-009)이면 null */
export function effectiveTarget(schema: Schema): DatabaseId | null {
  return isDatabaseId(schema.target) ? schema.target : null;
}

// @MX:ANCHOR: [AUTO] 타입 칸 표시 글자 — 글리프 수집·그리기(instances.ts), 타입 칸 너비(table-size.ts), 툴팁 displayType·접근성 문구(api-overlay.ts)가 부른다.
// @MX:REASON: REQ-DB-015 다섯 곳 일관성의 유일한 규칙이다(design.md §6.1). 논리 보기·지정 안 함은 저장 dataType 글자 그대로(결정 17)여야
// engine-ci 지표와 시각 기준 이미지 19장이 그대로다(REQ-DB-016). 해석·별칭 정규화를 여기 넣으면 기존 그림이 바뀐다
// @MX:NOTE: [AUTO] 배치 추정(layout/input.ts estimateTableSize)은 이 함수를 쓰지 않고 저장 dataType으로 잰다(design.md §6.2).
// 배치 워커 입력이 대상·이름 표시에 따라 바뀌지 않아 워커에 대상을 넘길 필요가 없고 layout 번들이 그대로다(REQ-DB-016, 위험 R-6)
/** 컬럼 타입 칸에 그리는 글자. 이름 표시가 논리이거나 대상이 없으면 저장 dataType 그대로, 아니면 그 DB의 물리 타입 글자 */
export function columnTypeText(
  column: Column,
  names: NameDisplay,
  target: DatabaseId | null,
): string {
  return names === 'logical' || target === null
    ? column.dataType
    : physicalTypeText(column, target);
}

const invalid = (message: string): ViewCommandResult => ({
  ok: false,
  reason: { code: 'INVALID_VALUE', message },
});

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 공개 API setView의 명령. 준 키만 바꾸고 나머지(화면 위치 viewport, 모르는 필드 extra)는 지킨다.
 * 바뀌는 것이 없으면 command null. 값이 맞지 않으면 거부 이유(INVALID_VALUE).
 * 영역 ID가 모델에 있는지는 SPEC-CORE-001 setView 명령이 검사한다(NOT_FOUND).
 */
export function viewCommand(schema: Schema, patch: ViewPatch): ViewCommandResult {
  if (patch.names !== undefined && !NAMES.includes(patch.names)) {
    return invalid(`names must be one of ${NAMES.join(', ')}`);
  }
  if (patch.notation !== undefined && !NOTATIONS.includes(patch.notation)) {
    return invalid(`notation must be one of ${NOTATIONS.join(', ')}`);
  }
  if (
    patch.visibleFields !== undefined &&
    patch.visibleFields !== null &&
    (!Array.isArray(patch.visibleFields) || patch.visibleFields.some((f) => typeof f !== 'string'))
  ) {
    return invalid('visibleFields must be an array of strings or null');
  }
  if (
    patch.subjectAreaId !== undefined &&
    patch.subjectAreaId !== null &&
    typeof patch.subjectAreaId !== 'string'
  ) {
    return invalid('subjectAreaId must be a string or null');
  }
  if (
    patch.tableShadow !== undefined &&
    patch.tableShadow !== null &&
    typeof patch.tableShadow !== 'boolean'
  ) {
    return invalid('tableShadow must be true, false or null');
  }
  const labels = patch.relationshipLabels;
  if (labels !== undefined && labels !== null && typeof labels !== 'boolean') {
    return invalid('relationshipLabels must be true, false or null');
  }
  const sides = patch.relationshipSides;
  if (sides !== undefined && sides !== null && typeof sides !== 'boolean') {
    return invalid('relationshipSides must be true, false or null');
  }
  const current = viewOf(schema);
  // 항목 목록은 모델에 적힌 상태(undefined = 정하지 않음)로 비교한다. 해석한 목록으로 바꾸면 "정하지 않음"이 사라진다
  const currentFields = schema.view?.visibleFields;
  const nextFields =
    patch.visibleFields === undefined
      ? currentFields
      : patch.visibleFields === null
        ? undefined
        : [...patch.visibleFields];
  // 그림자도 모델에 적힌 상태(undefined = 키 없음)로 비교한다. false와 키 없음은 다른 상태다(.erd shadow=off 대 없음)
  const currentShadow = schema.view?.tableShadow;
  const nextShadow =
    patch.tableShadow === undefined
      ? currentShadow
      : patch.tableShadow === null
        ? undefined
        : patch.tableShadow;
  // 라벨도 모델에 적힌 상태로 비교한다(false와 키 없음은 다른 상태)
  const currentLabels = schema.view?.relationshipLabels;
  const nextLabels = labels === undefined ? currentLabels : (labels ?? undefined);
  const currentSides = schema.view?.relationshipSides;
  const nextSides = sides === undefined ? currentSides : (sides ?? undefined);
  const next = {
    names: patch.names ?? current.names,
    notation: patch.notation ?? current.notation,
    subjectAreaId: patch.subjectAreaId === undefined ? current.subjectAreaId : patch.subjectAreaId,
  };
  const sameFields =
    nextFields === undefined || currentFields === undefined
      ? nextFields === currentFields
      : sameList(nextFields, currentFields);
  if (
    next.names === current.names &&
    next.notation === current.notation &&
    sameFields &&
    next.subjectAreaId === current.subjectAreaId &&
    nextShadow === currentShadow &&
    nextLabels === currentLabels &&
    nextSides === currentSides
  ) {
    return { ok: true, command: null };
  }
  // 화면 위치(viewport)·모르는 필드(extra)는 그대로, 항목 목록·영역은 새 값으로(없음·null이면 키를 뺀다)
  const rest: Partial<ViewSettings> = { ...schema.view };
  delete rest.visibleFields;
  delete rest.subjectAreaId;
  delete rest.tableShadow;
  delete rest.relationshipLabels;
  delete rest.relationshipSides;
  const view: ViewSettings = {
    ...rest,
    names: next.names,
    notation: next.notation,
    ...(nextFields === undefined ? {} : { visibleFields: nextFields }),
    ...(next.subjectAreaId === null ? {} : { subjectAreaId: next.subjectAreaId }),
    ...(nextShadow === undefined ? {} : { tableShadow: nextShadow }),
    ...(nextLabels === undefined ? {} : { relationshipLabels: nextLabels }),
    ...(nextSides === undefined ? {} : { relationshipSides: nextSides }),
  };
  return { ok: true, command: { type: 'setView', view } };
}
