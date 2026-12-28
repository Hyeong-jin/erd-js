// 탭 하나의 자리·크기·장애물(erd check 겹침 검사 lint.ts, erd layout --fix-overlaps layout-command.ts 공통, SPEC-AGENT-002 design.md §5,
// SPEC-LAYOUT-001 design.md §13.2). 탭은 전체(area 없음) 또는 주제 영역이다.
// 영역 탭 자리는 자기 속성(@apos)만 읽고, 없으면 바탕 자리(@pos)다(core area-position.ts와 같은 규칙).
import {
  canvasBoxHeight,
  canvasLayerOf,
  estimateTableSize,
  headlessTextMeasure,
  type SizeView,
} from '@erd-js/core/layout';
import type { CanvasBoxObject, Position, Schema, SubjectArea, Table } from '@erd-js/core/model';

// @MX:NOTE: [AUTO] 테이블 크기는 core 공유 표 크기 모듈(estimateTableSize, SPEC-LAYOUT-001 REQ-LAY-025)이 정한다:
// 렌더러와 같은 규칙(머리·행 높이, 접힌 테이블은 기본 키만, 보기 설정)에 Pretendard 폭 표(headlessTextMeasure, REQ-LAY-026)로 잰 폭이다.
// 그래서 erd layout 결과와 erd check 겹침 판정이 같은 크기를 쓴다. 그룹 상자는 core 그룹 상자 규칙(렌더러와 같은 여백)이다.
// 남은 상수: 글자 여백 4·줄 높이 1.3·글 크기 14는 render-data/canvas-objects.ts·model/canvas-objects.ts와 같은 값이다.
// 그 값이 바뀌면 여기를 함께 고친다. 표 밖 글자(한자 등)는 크게 잡으므로 실제 그림보다 넓을 수 있다
const TEXT_PADDING = 4;
const TEXT_LINE_HEIGHT = 1.3;
const TEXT_FONT_SIZE = 14;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** 테이블 크기(공유 표 크기 모듈, 스키마 보기 설정 view = sizeViewOf(schema)) */
export function tableSize(table: Table, view: SizeView): { width: number; height: number } {
  return estimateTableSize(table, { measure: headlessTextMeasure, view });
}

// @MX:DEBT: [AUTO] 글자 상자 높이를 core 그리기(interaction/canvas-object.ts textObjectHeight)가 아니라 design.md §5.2 식으로 셈한다.
// core 공개 진입점(., /model, /layout, /ui, /dialects)이 글자 높이 함수를 내보내지 않고, 그 함수는 글꼴 폭 측정이 있어야 한다
// @MX:CEILING: 명시 줄 바꿈만 셈 — 폭에 맞춰 접히는 긴 글은 실제보다 낮게 잰다(겹침을 놓칠 수 있음, 잔여 위험)
// @MX:UPGRADE: core가 글자 높이 함수를 공개하면 바꿈
/**
 * 메모·도형·글자 사각형(erd check 겹침 검사와 erd layout --fix-overlaps 장애물). 높이 없는 메모·도형은 편집기와 같이
 * 최소 높이(canvasBoxHeight, 24)다
 */
export function objectRect(o: CanvasBoxObject): Rect {
  if (o.kind !== 'text') return { x: o.x, y: o.y, w: o.w, h: canvasBoxHeight(o) };
  const lines = (o.text ?? '').split('\n').length;
  const size = o.fontSize ?? TEXT_FONT_SIZE;
  return {
    x: o.x,
    y: o.y,
    w: o.w,
    h: 2 * TEXT_PADDING + lines * Math.round(size * TEXT_LINE_HEIGHT),
  };
}

/** 자리 표에서 그 ID의 자기 속성 자리(상속 속성·없는 키는 undefined) */
export function ownPosition(
  positions: Readonly<Record<string, Position>> | undefined,
  id: string,
): Position | undefined {
  return positions !== undefined && Object.hasOwn(positions, id) ? positions[id] : undefined;
}

/** 테이블의 탭 자리: 영역 탭이면 그 영역의 탭 자리, 없으면 바탕 자리 */
export function tabPosition(table: Table, area: SubjectArea | undefined): Position | undefined {
  return (area ? ownPosition(area.positions, table.id) : undefined) ?? table.position;
}

/** 탭에 놓인 메모·도형·글자(선은 보지 않음, 물건 배열 차례) */
export function tabObjects(schema: Schema, area: SubjectArea | undefined): CanvasBoxObject[] {
  return (schema.canvasObjects ?? []).flatMap((o) =>
    o.kind === 'line' || o.area !== area?.id ? [] : [o],
  );
}

/** 물건 사각형([x, y, w, h, …])과 뒤 층 표시(뒤 층 물건이 표를 통째로 감싸면 영역 바탕, D8) */
export function obstaclesOf(objects: readonly CanvasBoxObject[]): {
  readonly obstacles: Float64Array;
  readonly obstacleBack: Uint8Array;
} {
  return {
    obstacles: Float64Array.from(
      objects.flatMap((o) => {
        const r = objectRect(o);
        return [r.x, r.y, r.w, r.h];
      }),
    ),
    obstacleBack: Uint8Array.from(objects, (o) => (canvasLayerOf(o) === 'back' ? 1 : 0)),
  };
}
