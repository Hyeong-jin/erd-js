// Pretendard 폭 표 (SPEC-LAYOUT-001 REQ-LAY-026, design.md §10.2).
// 글꼴을 쓸 수 없는 곳(CLI, erd check, /layout headless 배치, 단위 시험)의 글자 폭이다. 편집기는 실제 글꼴로 잰다.
// 루트(@erd-js/core)는 이 파일을 가져오지 않는다: /layout headless 함수와 CLI만 측정 함수로 넘긴다(design.md §14.1, R11).
// 타입만 가져오므로 이 파일을 실어도 렌더러 코드가 따라오지 않는다.
import type { TextMeasure } from '../render/table-metrics.js';

// @MX:NOTE: [AUTO] 측정 출처: e2e 글꼴 packages/core/e2e/fonts/Pretendard-Regular.subset.woff2
// (Pretendard 1.3.9 배포본 web/static/woff2-subset, SHA-256 01dd7315…3878)의 hmtx 진행 폭을 cmap으로 찾아 그대로 옮겼다.
// 단위는 글꼴 단위(unitsPerEm 2048 = 1 em), 기준 크기는 1 em이다. 폭 = Σ 진행 폭 × 글자 크기 / 2048(자간·합자 없음 — 편집기도
// 글자마다 measureText 진행 폭을 더한다, editor/create-erd.ts measure). 한글 음절 2,780자는 모두 1770(0.864 em)이다.
// 표에 없는 글자(라틴 확장·기호·한자·이모지·결합 문자)는 1 em(2048)으로 크게 잡는다: 표의 가장 큰 값(1874, 'W')보다 크고,
// 대체 글꼴로 그려지는 한자(1 em)보다 작지 않다 — 크게 틀려야 배치·검사가 겹침 쪽으로 틀리지 않는다.
// 만든 일회용 스크립트: .local/verify/SPEC-LAYOUT-001/m6-extract-advances.mjs(커밋하지 않음)
export const PRETENDARD_ADVANCES = Object.freeze({
  unitsPerEm: 2048,
  /** U+0020~U+007E 95자의 진행 폭(글꼴 단위), 코드 포인트 차례 */
  ascii: Object.freeze([
    514, 526, 776, 1228, 1244, 1766, 1248, 412, 698, 698, 964, 1284, 528, 886, 520, 684, 1220, 898,
    1202, 1264, 1278, 1222, 1256, 1130, 1242, 1256, 520, 520, 1284, 1284, 1284, 982, 1802, 1322,
    1268, 1420, 1404, 1162, 1140, 1452, 1446, 500, 1056, 1272, 1092, 1746, 1470, 1488, 1238, 1488,
    1246, 1244, 1252, 1448, 1322, 1874, 1254, 1298, 1218, 698, 684, 698, 906, 870, 960, 1096, 1210,
    1084, 1210, 1132, 690, 1186, 1152, 446, 446, 1058, 446, 1708, 1140, 1162, 1186, 1186, 716, 1016,
    696, 1132, 1084, 1592, 1050, 1084, 1050, 698, 626, 698, 1284,
  ] as const),
  /** 한글(음절·자모) 진행 폭 계수 */
  wide: 1770,
  /** 표에 없는 글자 */
  other: 2048,
});

/** 한글 음절·자모·호환 자모 */
const isHangul = (cp: number): boolean =>
  (cp >= 0xac00 && cp <= 0xd7ff) ||
  (cp >= 0x1100 && cp <= 0x11ff) ||
  (cp >= 0x3130 && cp <= 0x318f) ||
  (cp >= 0xa960 && cp <= 0xa97f);

/** Pretendard 폭 표로 잰 글자 폭(월드 px). 글자마다 진행 폭을 더하고 글자 크기에 비례해 늘린다 */
export const headlessTextMeasure: TextMeasure = (text, size) => {
  const { unitsPerEm, ascii, wide, other } = PRETENDARD_ADVANCES;
  let units = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    units += cp >= 0x20 && cp <= 0x7e ? (ascii[cp - 0x20] as number) : isHangul(cp) ? wide : other;
  }
  return (units * size) / unitsPerEm;
};
