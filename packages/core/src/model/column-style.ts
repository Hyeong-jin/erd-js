// 컬럼 꾸밈의 팔레트 이름과 정규형 (SPEC-STYLE-001 REQ-STY-001, design.md §3.2·§5.1).
import type { ColumnStyle, Schema } from './types.js';

/**
 * 꾸밈 색 팔레트 이름 여덟. 차례 + 1이 팔레트 번호(행 종류 비트·견본 차례, 0은 "없음")다.
 * 모델은 이 목록 밖 이름도 보관한다(검사·경고하지 않음, DS3). 주황은 고른 줄과 헷갈려 뺐다(DS4)
 */
export const COLUMN_STYLE_COLORS = [
  'red',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'gray',
] as const;

/** 팔레트 이름 */
export type ColumnStyleColor = (typeof COLUMN_STYLE_COLORS)[number];

// @MX:ANCHOR: [AUTO] 꾸밈 정규형 — 명령 경로(context.ts sanitize), 불러오기·저장소 생성 경로(normalizeSchema), 엔진·내장 UI(M2·M3의 새 꾸밈 계산)가 부른다.
// @MX:REASON: "꺼짐 = 키 없음" 하나의 모양이 바이트 동일(꾸밈을 모두 끈 컬럼 = 꾸밈 없던 컬럼)과 같은 값 비교(명령 생략·실행 취소 한 단계)의 전제다. 규칙을 바꾸면 저장된 문서의 다시 쓰기 결과와 비교가 함께 바뀐다
/**
 * 꾸밈 값을 정규형으로 만든다: `false` 플래그·빈 문자열 색·빈 `extra`를 지우고, 남은 키가 없으면 `undefined`.
 * 모르는 이름과 `extra`의 키는 그대로 둔다. 바뀐 것이 없으면 같은 객체를 돌려준다(모양 검사는 코덱이 한다)
 */
export function canonicalColumnStyle(style: ColumnStyle | undefined): ColumnStyle | undefined {
  if (style === undefined) return undefined;
  const out: Record<string, unknown> = {};
  let dropped = false;
  for (const [key, value] of Object.entries(style)) {
    if (value === false || value === '' || (key === 'extra' && Object.keys(value).length === 0)) {
      dropped = true;
    } else out[key] = value;
  }
  if (Object.keys(out).length === 0) return undefined;
  return dropped ? out : style;
}

/** 모든 컬럼의 꾸밈을 정규형으로 바꾼다. 읽기·생성(normalizeSchema)과 명령(context.ts sanitized)이 쓴다. 바뀐 것이 없으면 같은 객체 */
export function canonicalColumnStyles(schema: Schema): Schema {
  let changed = false;
  const tables = schema.tables.map((table) => {
    if (!table.columns.some((c) => c.style !== canonicalColumnStyle(c.style))) return table;
    changed = true;
    return {
      ...table,
      columns: table.columns.map((column) => {
        const style = canonicalColumnStyle(column.style);
        if (style === column.style) return column;
        const rest = { ...column };
        if (style === undefined) delete rest.style;
        else rest.style = style;
        return rest;
      }),
    };
  });
  return changed ? { ...schema, tables } : schema;
}
