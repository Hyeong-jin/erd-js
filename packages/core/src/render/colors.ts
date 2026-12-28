// 밝은 테마 색 토큰 중 M1 스파이크가 쓰는 것 (SPEC-CORE-001 design-direction.md §3).
// 테마 객체·어두운 테마·호스트 덮어쓰기는 M6(T-052)에서 이 자리를 대신한다.

export type Rgb = readonly [number, number, number];

/** '#RRGGBB' → 0~1 RGB. 형식이 다르면 null */
export function parseHexColor(hex: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = Number.parseInt(match[1] as string, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const hex = (value: string): Rgb => parseHexColor(value) as Rgb;

/** 밝은 바탕 위 제목 글자색, 어두운 바탕 위 제목 글자색(그룹 제목 글리프·삼각형, 캔버스 물건 글, SPEC-EDIT-001 design.md §2.2) */
export const TITLE_DARK: Rgb = [0.12, 0.15, 0.18];
export const TITLE_LIGHT: Rgb = [0.95, 0.96, 0.98];

export const LIGHT = {
  canvasBg: hex('#F4F6F8'),
  tableBody: hex('#FFFFFF'),
  // @MX:NOTE: [AUTO] table.border·row.keyDivider는 SPEC-UI-001 M4 대비 측정(WCAG 비텍스트 3:1)으로 조정한 값이다.
  // 문서 값 #C5CED8(캔버스 위 1.47)·#9AA8B6(2.24, 그룹 바탕 위 2.17)에서 바꿨다. 측정은 test/ui/contrast.test.ts
  tableBorder: hex('#858B92'),
  tableHeader: hex('#2F5D8A'),
  tableHeaderText: hex('#FFFFFF'),
  textLogical: hex('#1E2A36'),
  textType: hex('#667380'),
  rowDivider: hex('#E6EBF0'),
  rowKeyDivider: hex('#7B8792'),
  keyPk: hex('#946800'),
  keyFk: hex('#2C7A4B'),
  markNn: hex('#A6582A'),
  relLine: hex('#5B6B7C'),
  /** 선택 테두리 2px(캔버스 위 3.14:1) */
  selectionLine: hex('#DD6A2E'),
  /** 선택 기준 색(영역 선택 사각형 채움 18%) */
  selectionGlow: hex('#E8743B'),
  /** 키보드 초점 링 2px(선택 색과 다름, design.md §6.3) */
  focus: hex('#1F5FBF'),
} as const;
