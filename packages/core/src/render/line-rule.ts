// 선 규칙 순수 모듈 (SPEC-VIEW-001 design.md §5.1·§5.3). 선 굵기·자리를 장치 픽셀 정수로 맞추는 CPU 식과 그 GLSL 쌍둥이.
// - r: 그 선의 굵기 방향 비율(드로잉 버퍼 ÷ CSS). 세로선(가로 방향 굵기)·끝 기호 획은 rx, 가로선은 ry.
// - 반올림은 CPU·GLSL 모두 floor(x + 0.5). GLSL ES 3.00 round는 0.5에서 방향을 구현이 정하고, DPR 1.5의 1 CSS px 선이 정확히 1.5라
//   이 동점에 걸린다. 그래서 CPU도 Math.round 대신 같은 식을 쓴다(음수 동점도 같은 쪽).
// M1은 모듈과 시험만 만든다. 셰이더·렌더러 적용은 M2다.

// @MX:NOTE: [AUTO] 픽셀 중심 동점 규칙. 경계가 장치 픽셀 중심에 정확히 걸리면 (가) 그 픽셀을 넣을지는 래스터화기마다 다르고
// (래스터화기·경계 방향마다 다르다) (나) 바로 안쪽 픽셀이 경계에서 정확히 1 CSS px라 부동소수 오차로
// "1 px 안" 판정이 갈려, 1 CSS px 선이 0·1·2 장치 픽셀로 흔들렸다(.local/verify/border-pixel-center).
// 그래서 상자·행 사각형을 1 CSS px 넓혀 래스터화기 대신 셰이더가 덮을 픽셀을 정하고, 경계까지 거리(CSS px)를 1/64 격자로
// 반올림해 판정한다: 남김 = 거리 ≥ 0, 테두리 = 거리 < 굵기. 반열린 구간 [0, 굵기)에는 픽셀 격자가 어디 있든 장치 픽셀이
// 굵기만큼 정확히 들어간다. 격자가 1/64인 것은 래스터화기가 꼭짓점을 1/16 픽셀로 맞추는(SwiftShader SUBPIXEL_BITS 4) 탓에
// 짧은 행(가까이 단계 18 px 안팎)에서 보간 거리가 경계 근처 3e-3 CSS px까지 어긋나서다. 동점에서 1/128 CSS px보다 먼 프레임은 예전과 같은 픽셀이다
/** 경계 판정 격자(CSS px의 1/64). 셰이더 snapCss와 CPU 판정이 같은 값을 쓴다 */
export const EDGE_SNAP = 64;
// @MX:ANCHOR: [AUTO] 경계 판정 격자 반올림 — 테이블 상자·행 구분선 판정(table-box.ts·row.ts GLSL 쌍둥이)과 가운데 선 중심 맞춤(lineSpan)이 같은 값을 쓴다
// @MX:REASON: CPU 쌍둥이와 셰이더 snapCss가 한 비트라도 다르면 시험 판정과 실제 픽셀이 갈린다. table-box.ts가 다시 내보내므로 이름·식을 바꾸지 않는다
/** 거리(CSS px)를 판정 격자로 반올림한다 */
export const snapCss = (v: number): number => Math.floor(v * EDGE_SNAP + 0.5) / EDGE_SNAP;
/** snapCss와 같은 식(GLSL, highp: 거리 × 1024가 mediump 범위를 넘을 수 있다) */
export const SNAP_CSS_GLSL = `
highp float snapCss(highp float v) {
  return floor(v * ${EDGE_SNAP.toFixed(1)} + 0.5) / ${EDGE_SNAP.toFixed(1)};
}
`;

/** 반올림 floor(x + 0.5): 0.5 동점은 늘 위로(GLSL 쌍둥이와 같은 결과) */
export const roundHalfUp = (x: number): number => Math.floor(x + 0.5);

// @MX:ANCHOR: [AUTO] 선 굵기 장치 px 정수화 — 사각형 테두리·관계선·끝 기호 획·연결점 원 지름이 모두 이 값에서 나온다
// @MX:REASON: wDev = max(1, round(wCss × r))가 바뀌면 AC-VIEW-015·016·018의 모든 판정이 함께 바뀐다. GLSL 쌍둥이 deviceWidth와 같은 식을 지킨다
/** CSS 굵기 → 장치 px 정수 굵기(1 이상). r은 그 선의 굵기 방향 비율 */
export const deviceWidth = (css: number, r: number): number => Math.max(1, roundHalfUp(css * r));

/** 가운데 선이 칠하는 장치 px 구간 [start, end) */
export interface LineSpan {
  readonly start: number;
  readonly end: number;
}

// @MX:ANCHOR: [AUTO] 가운데 선(관계선, ‖ 막대, 끝 기호 획) 장치 픽셀 구간 — 연결점 원·까마귀발 기준점도 이 구간의 그려진 중심에 맞춘다
// @MX:REASON: 시작 = round(snap(c × r) − wDev / 2)라 홀수 굵기는 픽셀 가운데, 짝수 굵기는 픽셀 경계에 중심이 온다. 이 성질이 깨지면 원·표시의 대칭 판정(AC-VIEW-015 (나), AC-VIEW-018 (나))이 깨진다
/** 중심 centerCss(CSS px)와 굵기 css(CSS px)의 가운데 선 장치 px 구간. 끝 - 시작 = deviceWidth(css, r) */
export function lineSpan(centerCss: number, css: number, r: number): LineSpan {
  const w = deviceWidth(css, r);
  const start = roundHalfUp(snapCss(centerCss * r) - w / 2);
  return { start, end: start + w };
}

/** 구간의 그려진 중심(장치 px). 홀수 굵기면 픽셀 가운데(.5), 짝수 굵기면 픽셀 경계(정수) */
export const drawnCenter = (span: LineSpan): number => (span.start + span.end) / 2;

/** 이미 정한 정수 굵기 wDev(장치 px)의 가운데 선 구간. lineSpan과 같은 시작 식(선택·계보 굵기용) */
export function deviceSpan(centerCss: number, wDev: number, r: number): LineSpan {
  const start = roundHalfUp(snapCss(centerCss * r) - wDev / 2);
  return { start, end: start + wDev };
}

/** 굵기 배수 m(1 보통, 1.5 계보, 2 선택)을 정수 굵기에 적용한다(design.md §5.3: base + max(1, round(base × (m − 1)))) */
export const scaledWidth = (base: number, m: number): number =>
  m > 1 ? base + Math.max(1, roundHalfUp(base * (m - 1))) : base;

/** 화면 격자: 화면 왼쪽 위 월드 좌표(x, y), 배율, 축별 비율, 관계선 CSS 굵기(edgeWidthAt(zoom)) */
export interface LineGrid {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rx: number;
  readonly ry: number;
  readonly edge: number;
}

/**
 * 세계 좌표 한 축 값을 그 축 굵기 wDev 가운데 선의 그려진 중심으로 옮긴다(끝 기호 기준점·연결점 원 중심, design.md §5.1).
 * origin은 화면 왼쪽 위 월드 좌표, r은 그 축 비율
 */
export function snapWorld(
  world: number,
  origin: number,
  zoom: number,
  r: number,
  wDev: number,
): number {
  return origin + drawnCenter(deviceSpan((world - origin) * zoom, wDev, r)) / (zoom * r);
}

/** 관계선 굵기 셋(장치 px, design.md §5.3). css는 렌더러 edgeWidthAt(zoom) 값 */
export interface EdgeWidths {
  readonly base: number;
  readonly selected: number;
  readonly lineage: number;
}

/** 보통 base = deviceWidth(css, r), 선택 = 2 × base, 계보 = base + max(1, round(base / 2)) */
export function edgeWidths(css: number, r: number): EdgeWidths {
  const base = deviceWidth(css, r);
  return { base, selected: 2 * base, lineage: base + Math.max(1, roundHalfUp(base / 2)) };
}

/**
 * 연결점 원 지름(장치 px 정수, design.md §5.1). worldDiameter × zoom × rx에 가장 가까운 정수 가운데 세로선 보통 굵기
 * deviceWidth(edgeCss, rx)와 홀짝이 같은 것(같은 거리면 큰 쪽). 가로·세로 비율의 홀짝이 다르면 세로선(rx)이 기준이다(R3-2).
 * 가장 작은 값은 홀수 1, 짝수 2
 */
export function discDiameter(
  worldDiameter: number,
  zoom: number,
  rx: number,
  edgeCss: number,
): number {
  const parity = deviceWidth(edgeCss, rx) % 2;
  const d = 2 * roundHalfUp((worldDiameter * zoom * rx - parity) / 2) + parity;
  return Math.max(d, 2 - parity);
}

// @MX:WARN: [AUTO] GLSL 쌍둥이 — 위 CPU 함수와 한 식씩 같아야 한다. SNAP_CSS_GLSL 뒤에 붙인다(lineSpan이 snapCss를 부른다)
// @MX:REASON: GLSL round 대신 floor(x + 0.5)를 써야 DPR 1.5 동점이 CPU 판정과 같다. 식을 하나만 바꾸면 유닛 시험(CPU)은 통과하고 프레임 픽셀만 어긋난다
/** 셰이더가 쓰는 선 규칙 GLSL(highp): roundHalfUp·deviceWidth·deviceSpan. 셰이더에는 이것만 넣는다(번들 크기) */
export const LINE_RULE_CORE_GLSL = `
highp float roundHalfUp(highp float x) {
  return floor(x + 0.5);
}
highp float deviceWidth(highp float css, highp float r) {
  return max(1.0, roundHalfUp(css * r));
}
highp vec2 deviceSpan(highp float centerCss, highp float w, highp float r) {
  highp float start = roundHalfUp(snapCss(centerCss * r) - w * 0.5);
  return vec2(start, start + w);
}
`;

// @MX:NOTE: [AUTO] 상자를 장치 픽셀 격자에 맞추는 규칙(2026-12-30). 정점 셰이더가 상자 네 변을 장치 px 정수로 옮겨 v_box(크기)와
// v_dev(왼쪽 위에서 잰 장치 px)를 넘기면, 조각 셰이더는 픽셀 중심 floor(v_dev) + 0.5에서 윤곽까지 거리 d 하나로 모양을 정한다.
// 곧은 변에서는 d가 늘 k + 0.5라 덮개 clamp(d + 0.5)와 테두리 clamp(굵기 − d + 0.5)가 0 아니면 1이고(번지지 않음), 둥근 자리에서만
// 중간값이 나온다(부드러움). 직선과 곡선이 같은 거리·같은 굵기를 쓰므로 이음매가 어긋날 수 없다.
// 변의 반올림은 경계 판정(snapCss, 반열린 구간)과 같은 픽셀을 고른다: 중심이 변 위에 걸린 픽셀은 상자에 넣는다(±1/128)
/** 정점 셰이더용(VERTEX_PRELUDE 뒤): 상자 왼쪽 위 at(월드)·크기 size·그 안의 자리 v_local에서 v_box·v_dev를 정한다 */
export const DEVICE_BOX_GLSL = `
flat out highp vec2 v_box;
out highp vec2 v_dev;
void deviceBox(vec2 at, vec2 size, vec2 local) {
  vec2 k = u_view.z * vec2(u_view.w, u_css.z);
  vec2 a = (at - u_view.xy) * k;
  vec2 s = ceil(a - ${(0.5 + 0.5 / EDGE_SNAP).toFixed(7)});
  v_box = floor(a + size * k + ${(0.5 + 0.5 / EDGE_SNAP).toFixed(7)}) - s;
  v_dev = a - s + local * k;
}
`;

/** 선 규칙 GLSL 쌍둥이 전체(highp). lineSpan은 vec2(start, end). 셰이더는 LINE_RULE_CORE_GLSL만 쓴다 */
export const LINE_RULE_GLSL = `${LINE_RULE_CORE_GLSL}
highp vec2 lineSpan(highp float centerCss, highp float css, highp float r) {
  return deviceSpan(centerCss, deviceWidth(css, r), r);
}
highp float discDiameter(highp float worldDiameter, highp float zoom, highp float rx, highp float edgeCss) {
  highp float parity = mod(deviceWidth(edgeCss, rx), 2.0);
  highp float d = 2.0 * roundHalfUp((worldDiameter * zoom * rx - parity) * 0.5) + parity;
  return max(d, 2.0 - parity);
}
`;
