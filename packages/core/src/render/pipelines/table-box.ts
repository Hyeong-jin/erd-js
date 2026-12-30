// 파이프라인 2: 테이블 상자 (design.md §3.1). 본문·헤더·테두리·멀리 단계의 키 띠를 셰이더 하나로 그린다.
// 렌더링 데이터의 상자 필드(x, y, w, h, 헤더색, 상태 비트)를 필드마다 버퍼 하나로 받는다. 불투명하게 그린다(research.md R1).
// 테두리(T-079, design.md §3.3.3, D-18): 중간·가까이 단계에서 사각형 안쪽 1 CSS px를 그 테이블 머리색(인스턴스 헤더색 = Table.color,
// 없으면 table.header)으로 그린다. 선택한 테이블은 2 CSS px selection 선. 테마 table.border는 상자에 쓰지 않는다(토큰 이름은 남김).
// 그림자(T-081, design.md §3.3.3, D-19): 보기 설정 tableShadow가 켜지면 같은 프로그램·같은 인스턴스 버퍼로 그림자 단계를 표 층 맨 끝에
// 한 번 더 그린다(u_shadow > 0, M9: 그 테이블의 깊이로 LESS 시험이라 자기 상자·위 테이블 위에는 그려지지 않는다). 정점 셰이더가 사각형을 그림자 크기만큼 넓히고, 조각 셰이더가 오프셋만큼 옮긴 사각형까지의 거리로
// 흐림 반경 안에서 사라지는 덮개를 계산해 table.shadow 색을 그 불투명도로 섞는다. 새 인스턴스 필드가 없어 업로드는 늘지 않는다.
import type { Rgb } from '../colors.js';
import { NOTATION } from '../notation.config.js';
import { shadowExtent } from '../notation.js';
import type { ThemeTokens } from '../theme.js';
import {
  VERTEX_PRELUDE,
  createFieldVao,
  createProgramInfo,
  drawInstances,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';
import {
  DEVICE_BOX_GLSL,
  LINE_RULE_CORE_GLSL,
  SNAP_CSS_GLSL,
  deviceWidth,
  snapCss,
} from '../line-rule.js';
import type { LodBand } from '../lod.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../render-data/rows.js';
import type { FieldBuffer } from '../upload.js';

const SHADOW = NOTATION.shadow;

/** 테이블 모서리 반지름(월드 px). 상자·테두리·그림자와 마지막 행 바탕(row.ts)이 같은 값을 쓴다 */
export const TABLE_RADIUS = 6;
/** 둥근 사각형 거리 함수(GLSL): p는 상자 왼쪽 위 기준, size는 상자 크기, r은 반지름. 안쪽이 음수 */
export const ROUNDED_BOX_GLSL = `
highp float roundedBoxDistance(highp vec2 p, highp vec2 size, highp float r) {
  highp vec2 q = abs(p - size * 0.5) - (size * 0.5 - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
`;

/** roundedBoxDistance와 같은 식(시험용 CPU 판정) */
export function roundedBoxDistance(
  x: number,
  y: number,
  width: number,
  height: number,
  r: number,
): number {
  const qx = Math.abs(x - width / 2) - (width / 2 - r);
  const qy = Math.abs(y - height / 2) - (height / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// 픽셀 중심 동점 규칙(1/64 격자 snapCss)은 선 규칙 모듈로 옮겼다(SPEC-VIEW-001 M1). 이 파일을 가져오던 곳을 위해 다시 내보낸다
export { EDGE_SNAP, SNAP_CSS_GLSL, snapCss } from '../line-rule.js';

/** 상자 크기에 맞춘 반지름(작은 상자는 짧은 변의 절반까지) */
export const boxRadius = (width: number, height: number): number =>
  Math.min(TABLE_RADIUS, Math.min(width, height) / 2);

/** 미니맵 그리기 단계(u_band 3): 본 캔버스 단계(LodBand)에 더해 축소 그림 전용 모양을 고른다 */
export type TableBoxMode = LodBand | 'overview';
/** 미니맵 행 구분선 색 = 몸통과 머리색을 이 비율로 섞은 옅은 색 */
export const OVERVIEW_ROW_LINE = 0.3;
const glsl = (v: number): string => v.toFixed(3);
/** 그림자 단계의 옮긴 사각형(오프셋 + 퍼짐)과 흐림 반경. 정점·조각 셰이더와 CPU 판정이 같은 값을 쓴다 */
const SHADOW_GLSL = `
const vec2 SHADOW_OFFSET = vec2(${glsl(SHADOW.offsetX)}, ${glsl(SHADOW.offsetY)});
const float SHADOW_SPREAD = ${glsl(SHADOW.spread)};
const float SHADOW_BLUR = ${glsl(SHADOW.blur)};
const float SHADOW_EXTENT = ${glsl(shadowExtent())};
`;

// 정점 셰이더 (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다):
//   u_shadow: 0 = 상자 단계, 0보다 크면 그림자 단계(불투명도). a_color: 0xRRGGBB. a_flags: 1 = PK 있음, 2 = 선택됨, 최상위 비트 = 숨김.
//   그림자 단계는 사각형을 그림자 크기만큼 넓힌다(v_local은 상자 왼쪽 위 기준이라 넓힌 쪽은 음수부터).
//   상자 단계는 1 CSS px 넓힌다: 경계 픽셀을 래스터화기 대신 조각 셰이더가 정한다(픽셀 중심 동점, 위 @MX:NOTE).
//   미니맵(u_band 3)은 상자를 가로·세로 3 CSS px 이상으로 키우고(SPEC-VIEW-001 REQ-VIEW-002), 원래 높이가 3 CSS px보다 낮으면
//   비트 16(LOW)을 켠다 — 조각 셰이더가 그 상자를 머리색 한 덩어리로 칠한다(키운 크기로는 낮은 상자를 알 수 없음).
//   키보드 포커스(비트 4, SPEC-VIEW-001 §7.5)는 본 캔버스 상자 단계에서만 1 대신 5 CSS px 넓힌다(띄움 2 + 고리 2 + 경계 1). 미니맵은 무시한다.
const VS = `${VERTEX_PRELUDE}${SHADOW_GLSL}${DEVICE_BOX_GLSL}
uniform float u_shadow;
uniform mediump int u_band;
layout(location = 0) in float a_x;
layout(location = 1) in float a_y;
layout(location = 2) in float a_w;
layout(location = 3) in float a_h;
layout(location = 4) in uint a_color;
layout(location = 5) in uint a_flags;
layout(location = 6) in float a_slot;
out vec2 v_local;
out vec2 v_size;
flat out vec3 v_color;
flat out uint v_flags;
void main() {
  v_flags = a_flags;
  v_color = vec3(float((a_color >> 16) & 255u), float((a_color >> 8) & 255u), float(a_color & 255u)) / 255.0;
  vec2 size = vec2(a_w, a_h);
  if (u_band == 3) {
    if (a_h * u_view.z < 3.0) v_flags |= 16u;
    size = max(size, vec2(3.0 / u_view.z));
  }
  v_size = size;
  float grow = u_shadow > 0.0 ? SHADOW_EXTENT : (u_band != 3 && (a_flags & 4u) != 0u ? 5.0 : 1.0) / u_view.z;
  v_local = corner() * (size + 2.0 * grow) - grow;
  deviceBox(vec2(a_x, a_y), size, v_local);
  gl_Position = hidden(a_flags) ? HIDDEN_POSITION : tableClip(vec2(a_x, a_y) + v_local, a_slot);
}`;

/**
 * 조각 셰이더(시험이 테두리 색 규칙을 확인한다). CPU 판정 tableBoxColorAt과 같은 식.
 * (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
 * - u_view·u_shadow는 highp: 정점 셰이더와 정밀도를 맞춘다(다르면 링크 실패). u_shadow = 그림자 단계 불투명도(0 = 상자 단계).
 * - u_band: 0 멀리, 1 중간, 2 가까이. px = CSS 1px의 월드 길이. d = 픽셀 중심에서 경계까지 안쪽 거리(장치 px, 네 변을 장치 px
 *   정수로 맞춘 상자, line-rule.ts DEVICE_BOX_GLSL). 덮개 clamp(d + 0.5)를 불투명도로, 테두리 clamp(굵기 − d + 0.5)를 섞는 비율로 쓴다
 *   (굵기 = deviceWidth(1 또는 2, 가까운 변의 비율), SPEC-VIEW-001 §5.1): 곧은 변은 정확히 굵기만큼의 픽셀, 둥근 모서리만 부드럽다.
 * - 그림자 단계: 오프셋만큼 옮긴 사각형까지의 거리로 흐림 반경 안에서 부드럽게 사라진다(tableShadowAlphaAt과 같은 식).
 * - 선택: 테두리 2px 선택색(design-direction.md §3 selection 선, 모양으로 NN과 구분).
 * - 멀리: 헤더색 상자 + 위쪽 금색 키 띠.
 * - 미니맵(u_band 3): 가까이와 같은 머리 띠·몸통·테두리. 화면 3 CSS px보다 낮은 상자(정점 셰이더 비트 16)는 머리색 한 덩어리,
 *   행 높이가 화면 3 CSS px 이상이면 첫 행 아래 행 경계마다 1 CSS px 옅은 선. 머리 띠 최소 1 CSS px는 위쪽 테두리(머리색)가 맡는다.
 * - 테두리: 선택하지 않은 테이블은 머리색 1px(머리 둘레에서는 머리와 같은 색이라 보이지 않음), 선택은 선택색 2px.
 * - 키보드 포커스(비트 4, 미니맵 제외): 바깥 띠 -(띄움 + 고리) ≤ d < -띄움을 u_focus로(띄움·고리 = deviceWidth(2), 모서리는 부드럽게). 나머지 바깥은 버린다.
 *   안쪽(선택 테두리·본문)은 포커스와 상관없어 선택 + 포커스는 두 겹이다(SPEC-VIEW-001 design.md §7.2).
 */
export const TABLE_BOX_FS = `#version 300 es
precision mediump float;
${SHADOW_GLSL}${ROUNDED_BOX_GLSL}${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
const float TABLE_RADIUS = ${TABLE_RADIUS.toFixed(1)};
uniform highp vec4 u_view;
uniform highp vec3 u_css;
uniform highp float u_shadow;
uniform vec3 u_shadowColor;
uniform int u_band;
uniform vec3 u_body;
uniform vec3 u_pk;
uniform vec3 u_select;
uniform vec3 u_focus;
in vec2 v_local;
in vec2 v_size;
flat in highp vec2 v_box;
in highp vec2 v_dev;
flat in vec3 v_color;
flat in uint v_flags;
out vec4 o_color;
void main() {
  float rr = min(TABLE_RADIUS, 0.5 * min(v_size.x, v_size.y));
  if (u_shadow > 0.0) {
    vec2 grow = vec2(SHADOW_SPREAD);
    float d = roundedBoxDistance(v_local - SHADOW_OFFSET + grow, v_size + 2.0 * grow, rr + SHADOW_SPREAD);
    o_color = vec4(u_shadowColor, u_shadow * (1.0 - smoothstep(0.0, SHADOW_BLUR, max(d, 0.0))));
    return;
  }
  float px = 1.0 / u_view.z;
  highp vec2 sc = u_view.z * vec2(u_view.w, u_css.z);
  highp vec2 p = floor(v_dev) + 0.5;
  highp vec2 q = abs(p - 0.5 * v_box) - 0.5 * v_box;
  highp float d = -roundedBoxDistance(p, v_box, min(rr * min(sc.x, sc.y), 0.5 * min(v_box.x, v_box.y)));
  float ratio = q.x > q.y ? u_view.w : u_css.z;
  float cover = clamp(d + 0.5, 0.0, 1.0);
  if (cover <= 0.0) {
    float gap = deviceWidth(2.0, ratio);
    float ring = min(-d - gap, d + 2.0 * gap) + 0.5;
    if (u_band == 3 || (v_flags & 4u) == 0u || ring <= 0.0) discard;
    o_color = vec4(u_focus, min(ring, 1.0));
    return;
  }
  bool selected = (v_flags & 2u) != 0u;
  float border = clamp(deviceWidth(selected ? 2.0 : 1.0, ratio) - d + 0.5, 0.0, 1.0);
  vec3 line = selected ? u_select : v_color;
  if (u_band == 0) {
    float strip = max(6.0, 2.0 * px);
    bool key = (v_flags & 1u) != 0u && v_local.y < strip;
    o_color = vec4(mix(key ? u_pk : v_color, line, selected ? border : 0.0), cover);
    return;
  }
  bool ov = u_band == 3;
  float r = v_local.y - ${HEADER_HEIGHT.toFixed(1)};
  vec3 fill = r < 0.0 || ov && (v_flags & 16u) != 0u ? v_color
    : ov && ${ROW_HEIGHT.toFixed(1)} >= 3.0 * px && r >= px && mod(r, ${ROW_HEIGHT.toFixed(1)}) < px ? mix(u_body, v_color, ${OVERVIEW_ROW_LINE.toFixed(2)})
    : u_body;
  o_color = vec4(mix(fill, line, border), cover);
}`;

/** tableBoxColorAt 입력: 상자 안 위치(월드, 왼쪽 위 기준)와 상자 크기, CSS 1px의 월드 길이 */
export interface TableBoxSample {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cssPx: number;
  readonly selected: boolean;
  /** 키보드 포커스 표시(상태 비트 4). 없으면 false */
  readonly focused?: boolean;
  readonly hasPk: boolean;
  readonly band: TableBoxMode;
  /** 인스턴스 헤더색(Table.color, 없으면 table.header) */
  readonly headerColor: Rgb;
  readonly theme: ThemeTokens;
  /** 가로·세로 장치 비율(SPEC-VIEW-001 §5.1). 없으면 1(장치 px = CSS px) */
  readonly rx?: number;
  readonly ry?: number;
}

/** 조각 셰이더(TABLE_BOX_FS)와 같은 규칙으로 상자 한 점의 색을 구한다(시험용 CPU 판정). 둥근 모서리의 중간색은 가까운 쪽 색으로 본다 */
export function tableBoxColorAt(s: TableBoxSample): Rgb {
  // 경계까지 안쪽 거리(장치 px, 판정 격자). 둥근 모서리 밖(d < 0)은 셰이더가 버린다. 여기서는 테두리로 본다
  const rx = s.rx ?? 1;
  const ry = s.ry ?? 1;
  const sx = rx / s.cssPx;
  const sy = ry / s.cssPx;
  const rr = boxRadius(s.width, s.height) * Math.min(sx, sy);
  const sd = roundedBoxDistance(s.x * sx, s.y * sy, s.width * sx, s.height * sy, rr);
  const qx = Math.abs(s.x - s.width / 2) * sx - (s.width / 2) * sx;
  const qy = Math.abs(s.y - s.height / 2) * sy - (s.height / 2) * sy;
  const ratio = qx > qy ? rx : ry;
  const d = snapCss(-sd);
  // 바깥 포커스 띠(셰이더와 같은 식). 그 밖의 바깥은 셰이더가 버린다 — 여기서는 아래 테두리 판정으로 넘긴다
  const gap = deviceWidth(2, ratio);
  if (s.focused && s.band !== 'overview' && d < -gap && d >= -2 * gap) return s.theme.focus;
  const border = d < deviceWidth(s.selected ? 2 : 1, ratio);
  if (s.band === 'far') {
    const strip = Math.max(6, 2 * s.cssPx);
    const key = s.hasPk && s.y < strip;
    return s.selected && border ? s.theme.selectionLine : key ? s.theme.keyPk : s.headerColor;
  }
  const ov = s.band === 'overview';
  const r = s.y - HEADER_HEIGHT;
  const [b0, b1, b2] = s.theme.tableBody;
  const [h0, h1, h2] = s.headerColor;
  const t = OVERVIEW_ROW_LINE;
  const fill: Rgb =
    r < 0 || (ov && s.height < 3 * s.cssPx)
      ? s.headerColor
      : ov && ROW_HEIGHT >= 3 * s.cssPx && r >= s.cssPx && r % ROW_HEIGHT < s.cssPx
        ? [b0 + (h0 - b0) * t, b1 + (h1 - b1) * t, b2 + (h2 - b2) * t]
        : s.theme.tableBody;
  return border ? (s.selected ? s.theme.selectionLine : s.headerColor) : fill;
}

/** tableShadowAlphaAt 입력: 상자 왼쪽 위 기준 위치(월드)와 상자 크기, 그 테마의 불투명도 */
export interface TableShadowSample {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity: number;
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** 조각 셰이더 그림자 단계와 같은 식으로 한 점의 그림자 덮개(불투명도)를 구한다(시험용 CPU 판정) */
export function tableShadowAlphaAt(s: TableShadowSample): number {
  const g = SHADOW.spread;
  const d = roundedBoxDistance(
    s.x - SHADOW.offsetX + g,
    s.y - SHADOW.offsetY + g,
    s.width + 2 * g,
    s.height + 2 * g,
    boxRadius(s.width, s.height) + g,
  );
  return s.opacity * (1 - smoothstep(0, SHADOW.blur, Math.max(d, 0)));
}

const BAND_INDEX: Readonly<Record<TableBoxMode, number>> = {
  far: 0,
  middle: 1,
  near: 2,
  overview: 3,
};

export interface TableBoxPipeline {
  draw(view: ViewUniforms, band: TableBoxMode, count: number, theme: ThemeTokens): void;
  /**
   * 그림자 단계(같은 프로그램·같은 버퍼): 표 층 맨 끝(상자·행·기호·글자 뒤)에 깊이 시험 LESS·쓰기 없음·반투명 혼합으로 부른다
   * (M9 design.md §3.3.3 "층과 그림자"). 인스턴스 0개여도 호출한다(AC-ENG-001).
   * opacity는 그 테마의 불투명도(표기 설정 shadow.opacity)
   */
  drawShadow(
    view: ViewUniforms,
    band: LodBand,
    count: number,
    theme: ThemeTokens,
    opacity: number,
  ): void;
}

/** buffers: 상자 필드 버퍼 [x, y, w, h, 헤더색, 상태 비트, 테이블 칸 번호] (BoxData.fields 순서) */
export function createTableBoxPipeline(
  gl: WebGL2RenderingContext,
  buffers: readonly FieldBuffer[],
): TableBoxPipeline {
  const info = createProgramInfo(gl, VS, TABLE_BOX_FS, [
    'u_band',
    'u_body',
    'u_pk',
    'u_select',
    'u_focus',
    'u_shadow',
    'u_shadowColor',
  ] as const);
  const vao = createFieldVao(
    gl,
    buffers.map((buffer, location) => ({ location, buffer })),
  );
  return {
    draw(view, band, count, theme) {
      useWithView(gl, info, view);
      gl.uniform1i(info.uniforms.u_band, BAND_INDEX[band]);
      gl.uniform3f(info.uniforms.u_body, ...theme.tableBody);
      gl.uniform3f(info.uniforms.u_pk, ...theme.keyPk);
      gl.uniform3f(info.uniforms.u_select, ...theme.selectionLine);
      gl.uniform3f(info.uniforms.u_focus, ...theme.focus);
      gl.uniform1f(info.uniforms.u_shadow, 0);
      drawInstances(gl, vao, count, true);
    },
    drawShadow(view, band, count, theme, opacity) {
      useWithView(gl, info, view);
      gl.uniform1i(info.uniforms.u_band, BAND_INDEX[band]);
      gl.uniform1f(info.uniforms.u_shadow, opacity);
      gl.uniform3f(info.uniforms.u_shadowColor, ...theme.tableShadow);
      drawInstances(gl, vao, count, true);
    },
  };
}
