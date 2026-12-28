// 파이프라인 4: 관계선 (design.md §3.1, §3.4). 선분마다 사각형 하나를 셰이더에서 늘려 그린다.
// 비식별 관계는 6-4 점선이되, 양 끝에서 옆면부터 선을 따라 잰 경로 거리 s가 끝 실선 구간 안이면 실선이다(T-072, "끝 실선 구간 그리기").
// s = 선분의 경로 오프셋 + 선분 시작점에서의 거리(월드 px)라 실선 구간이 모서리를 돌아 다음 선분으로 이어지고, 점선 무늬의 위상은
// s − 부모 쪽 실선 길이(화면 CSS px로 6 그림·4 비움)라 선분 경계에서 끊기지 않는다. 경로가 두 실선 길이 합보다 짧으면 전체 실선이다.
// 선 안티에일리어싱은 아직 쓰지 않는다. 렌더링 데이터의 선분 필드(x0, y0, x1, y1, 모양, 경로 오프셋, 경로 길이, 부모 쪽·자식 쪽 실선)를
// 필드마다 버퍼 하나로 받는다. 가까이·중간 선분과 멀리 선분은 같은 셰이더, 다른 VAO(멀리 선분은 끝 실선 구간 없이 예전 점선).
import { LINEAGE_ACTIVE_WIDTH, LINEAGE_DIM_ALPHA } from '../lineage.js';
import { LINE_RULE_CORE_GLSL, SNAP_CSS_GLSL, roundHalfUp } from '../line-rule.js';
import { NOTATION } from '../notation.config.js';
import type { ThemeTokens } from '../theme.js';
import {
  VERTEX_PRELUDE,
  createFieldVao,
  createProgramInfo,
  drawInstances,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';
import type { FieldBuffer } from '../upload.js';

/** 점선 한 주기(CSS px): 6 그림 + 4 비움 */
const DASH_ON = 6;
const DASH_PERIOD = 10;

// 정점 셰이더 입력·출력 (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다):
//   a_style: 1 = 점선, 2 = 계보 강조, 4 = 계보 밖 흐림, 8 = 선택, 16 = 호버(SPEC-REL-001), 최상위 비트 = 숨김
//   a_along: 경로 오프셋(월드), a_total: 경로 전체 길이(월드)
//   a_head: 부모 쪽 끝 실선 길이(월드), a_tail: 자식 쪽 끝 실선 길이(월드)
//   u_width: CSS px, u_solidEnds: 1 = 끝 실선 구간 판정(가까이·중간), 0 = 멀리 선분
//   v_sh·v_st: 경로 거리(월드). 경로 첫 구간의 v_sh는 부모 쪽, 끝 구간의 v_st는 자식 쪽 끝 기호 기준점(끝점 x를 보통 굵기 세로선의
//   그려진 중심에 맞춘 자리, symbol-layout.ts snapX와 같은 식)에서 잰다. 조각 셰이더는 부모 쪽 실선 길이 + 16 안이면 v_sh, 아니면 v_st를 경로 거리 v_s로 쓴다:
//   끝 기호 안 비우기·끝 실선 경계가 끝 기호와 함께 정수 장치 px만큼만 옮는다
//   v_phase: 점선 무늬 위상(장치 px) = 정수로 맞춘 (경로 오프셋 − 부모 쪽 실선) + 구간 시작 끝(장치 px 경계)에서 잰 거리. 픽셀 가운데의
//   위상이 늘 k + 0.5라 대시 경계(정수)에서 판정이 흔들리지 않는다. 시작 끝은 보통 굵기로 잰다: 선택·계보로 굵어져도 대시 자리가 그대로다. v_solid: 실선 구간 경계(s ≤ x 또는 s ≥ y면 실선)
// 가로·세로 구간의 길이 방향 끝도 장치 px 경계에 맞춘다: 끝점을 지나는 직각 선(같은 굵기 규칙, 길이 방향 비율 ra)의 그려진 구간 바깥 경계까지
//   굵기 배수 m: 선택(8) 2, 계보 강조(2)이고 선택이 아니면 LINEAGE_ACTIVE_WIDTH(2026-11-21, 밝은 테마에서 강조선이 덜 두드러짐), 아니면 1
// 선 규칙(SPEC-VIEW-001 design.md §5.1·§5.3): 굵기는 장치 px 정수 w(보통 deviceWidth, 계보·선택은 배수 정수화). 굵기 방향 비율 r은
// 가로선 ry, 세로선 rx. 가까이·중간의 축 나란한 선분은 사각형을 1 장치 px 넓혀 그리고 조각 셰이더가 구간 [시작, 끝) 밖을 버린다
// (v_span = 시작, 끝, 축(0 세로선 → x, 1 가로선 → y, 2 판정 없음), 버퍼 높이). 점선은 그림·주기를 장치 px 정수로(v_dash)
const VS = `${VERTEX_PRELUDE}
layout(location = 0) in float a_x0;
layout(location = 1) in float a_y0;
layout(location = 2) in float a_x1;
layout(location = 3) in float a_y1;
layout(location = 4) in uint a_style;
layout(location = 5) in float a_along;
layout(location = 6) in float a_total;
layout(location = 7) in float a_head;
layout(location = 8) in float a_tail;
uniform float u_width;
uniform float u_solidEnds;
out float v_sh;
out float v_st;
out float v_phase;
flat out vec2 v_solid;
flat out uint v_style;
flat out vec4 v_span;
flat out vec2 v_dash;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
void main() {
  vec2 a = vec2(a_x0, a_y0);
  vec2 b = vec2(a_x1, a_y1);
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = len > 0.0 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  vec2 c = corner();
  float m = (a_style & 8u) != 0u ? 2.0 : (a_style & 2u) != 0u ? ${LINEAGE_ACTIVE_WIDTH.toFixed(2)} : 1.0;
  bool horiz = abs(dir.x) >= abs(dir.y);
  float r = horiz ? u_css.z : u_view.w;
  float base = deviceWidth(u_width, r);
  float w = m > 1.0 ? base + max(1.0, roundHalfUp(base * (m - 1.0))) : base;
  float half_w = 0.5 * w / (u_view.z * r);
  float pad = u_solidEnds > 0.5 && (dir.x == 0.0 || dir.y == 0.0) ? 1.0 / (u_view.z * r) : 0.0;
  float ra = horiz ? u_view.w : u_css.z;
  vec2 e0 = a - dir * half_w;
  vec2 e1 = b + dir * half_w;
  vec2 as = a;
  if (dir.x == 0.0 || dir.y == 0.0) {
    float wb = deviceWidth(u_width, ra);
    float wa = m > 1.0 ? wb + max(1.0, roundHalfUp(wb * (m - 1.0))) : wb;
    float o = horiz ? u_view.x : u_view.y;
    float g = horiz ? dir.x : dir.y;
    float ca = ((horiz ? a.x : a.y) - o) * u_view.z;
    vec2 sa = deviceSpan(ca, wa, ra);
    vec2 sb = deviceSpan(((horiz ? b.x : b.y) - o) * u_view.z, wa, ra);
    vec2 s0 = deviceSpan(ca, wb, ra);
    vec2 k = o + vec2(g > 0.0 ? sa.x : sa.y, g > 0.0 ? sb.y : sb.x) / (u_view.z * ra);
    if (horiz) { e0.x = k.x; e1.x = k.y; } else { e0.y = k.x; e1.y = k.y; }
    float k0 = o + (g > 0.0 ? s0.x : s0.y) / (u_view.z * ra);
    if (horiz) as.x = k0; else as.y = k0;
  }
  vec2 p = mix(e0, e1, c.x) + n * (c.y * 2.0 - 1.0) * (half_w + pad);
  float t = dot(p - a, dir);
  v_sh = a_along + t;
  v_st = v_sh;
  float kx = u_view.z * u_view.w;
  float bx = deviceWidth(u_width, u_view.w);
  vec2 ha = deviceSpan((a.x - u_view.x) * u_view.z, bx, u_view.w);
  vec2 hb = deviceSpan((b.x - u_view.x) * u_view.z, bx, u_view.w);
  float px = (p.x - u_view.x) * kx;
  if (horiz && a_along == 0.0) v_sh = (px - 0.5 * (ha.x + ha.y)) * dir.x / kx;
  if (horiz && abs(a_along + len - a_total) < 0.001) v_st = a_total - (0.5 * (hb.x + hb.y) - px) * dir.x / kx;
  v_phase = roundHalfUp((u_solidEnds > 0.5 ? a_along - a_head : 0.0) * u_view.z * ra) + dot(p - as, dir) * u_view.z * ra;
  vec2 span = deviceSpan(horiz ? (a.y - u_view.y) * u_view.z : (a.x - u_view.x) * u_view.z, w, r);
  v_span = vec4(span, pad > 0.0 ? (horiz ? 1.0 : 0.0) : 2.0, roundHalfUp(u_css.y * u_css.z));
  v_dash = vec2(roundHalfUp(${DASH_ON.toFixed(1)} * ra), roundHalfUp(${DASH_PERIOD.toFixed(1)} * ra));
  v_solid = u_solidEnds > 0.5 ? vec2(a_head, a_total - a_tail) : vec2(-1.0e9, 1.0e9);
  v_style = a_style;
  gl_Position = hidden(a_style) ? HIDDEN_POSITION : worldToClip(p);
}`;

// 끝 기호 안 비우기(2026-11-21, 모양 비트 32·64·128 = render-data/edges.ts EDGE_GAP_*): 끝 실선 구간이 있는 단계(가까이·중간)에서
// 관계선이 고리·빈 마름모 안을 지나지 않게 그 구간을 버린다. 끝 기호 끝 = 끝 실선 길이 − solidExtension(4).
// 고리는 바깥 끝에서 지름(9)만큼 안쪽까지, 빈 마름모(부모 끝, 옆면 0 ~ 14)는 옆면에서 끝까지. 캔버스색으로 덮지 않아서 그룹 바탕 위에서도 투명하다.
// 조각 셰이더. u_active: 계보 조명 강조색(rel.active), u_dim: 계보 밖 불투명도 비율(40%), u_lit: 강조색 불투명도(표 위에 덧그릴 때만 1보다 작다).
// 선택·호버(8·16)는 강조색으로 흐림 없이 그린다(계보 흐림보다 이김, SPEC-REL-001 design.md §10.1)
const FS = `#version 300 es
precision highp float;
uniform vec3 u_color;
uniform float u_alpha;
uniform vec3 u_active;
uniform float u_lit;
uniform float u_dim;
in float v_sh;
in float v_st;
in float v_phase;
flat in vec2 v_solid;
flat in uint v_style;
flat in vec4 v_span;
flat in vec2 v_dash;
out vec4 o_color;
void main() {
  float v_s = v_sh < v_solid.x + 16.0 ? v_sh : v_st;
  if (v_span.z < 1.5) {
    float q = floor(v_span.z > 0.5 ? v_span.w - gl_FragCoord.y : gl_FragCoord.x);
    if (q < v_span.x || q >= v_span.y) discard;
  }
  if (v_solid.x > -1.0e8) {
    float he = v_solid.x - ${NOTATION.solidExtension.toFixed(1)};
    float te = v_solid.y + ${NOTATION.solidExtension.toFixed(1)};
    if ((v_style & 32u) != 0u && v_s > he - ${NOTATION.circleDiameter.toFixed(1)} && v_s < he) discard;
    if ((v_style & 64u) != 0u && v_s < he) discard;
    if ((v_style & 128u) != 0u && v_s > te && v_s < te + ${NOTATION.circleDiameter.toFixed(1)}) discard;
  }
  bool solidEnd = v_s <= v_solid.x || v_s >= v_solid.y;
  if ((v_style & 1u) != 0u && !solidEnd && mod(v_phase, v_dash.y) > v_dash.x) discard;
  if ((v_style & 26u) != 0u) { o_color = vec4(u_active, u_lit); return; }
  o_color = vec4(u_color, (v_style & 4u) != 0u ? u_alpha * u_dim : u_alpha);
}`;

/**
 * 셰이더와 같은 끝 실선 판정(시험·계측용): 경로 거리 s가 부모 쪽 실선 길이 이하이거나 (경로 길이 − 자식 쪽 실선 길이) 이상이면 실선.
 * 경로가 두 실선 길이 합보다 짧으면 어디나 실선이다
 */
export function edgeSolidAt(s: number, head: number, tail: number, total: number): boolean {
  return s <= head || s >= total - tail;
}

/**
 * 셰이더와 같은 점선 무늬 판정: 위상 (s − 부모 쪽 실선 길이) × 배율 × r(장치 px)이 한 주기 round(10r) 안에서 round(6r) 이하면 그림.
 * r은 선 방향 비율(가로선 rx, 세로선 ry). 없으면 1(CSS px 그대로)
 */
export function edgeDashOn(s: number, head: number, zoom: number, r = 1): boolean {
  const phase = (s - head) * zoom * r;
  const period = roundHalfUp(DASH_PERIOD * r);
  return phase - Math.floor(phase / period) * period <= roundHalfUp(DASH_ON * r);
}

export interface EdgeStyle {
  /** CSS px */
  readonly width: number;
  readonly alpha: number;
}

export interface EdgePipeline {
  /** 가까이·중간 단계의 직교 선분(관계 칸 × 5, 끝 실선 구간 판정) */
  drawNear(view: ViewUniforms, count: number, style: EdgeStyle, theme: ThemeTokens): void;
  /** 멀리 단계의 중심 잇는 선분(관계 칸 × 1) */
  drawFar(view: ViewUniforms, count: number, style: EdgeStyle, theme: ThemeTokens): void;
  /** 선택·호버한 관계의 선분만 한 번 더(가까이·중간, 선택은 굵게, SPEC-REL-001 REQ-REL-014). alpha = 강조색 불투명도. 인스턴스 0이면 부르지 않는다 */
  drawSelected(view: ViewUniforms, count: number, style: EdgeStyle, theme: ThemeTokens): void;
}

/**
 * near: 선분 필드 버퍼 [x0, y0, x1, y1, 모양, 경로 오프셋, 경로 길이, 부모 쪽 실선, 자식 쪽 실선] (EdgeData.fields 앞 9개),
 * far: 멀리 선분 [x0, y0, x1, y1, 모양] (뒤 5개), selected: 선택된 관계의 가까이·중간 선분(near와 같은 필드)
 */
export function createEdgePipeline(
  gl: WebGL2RenderingContext,
  near: readonly FieldBuffer[],
  far: readonly FieldBuffer[],
  selected: readonly FieldBuffer[],
): EdgePipeline {
  const info = createProgramInfo(gl, VS, FS, [
    'u_width',
    'u_solidEnds',
    'u_color',
    'u_alpha',
    'u_active',
    'u_lit',
    'u_dim',
  ] as const);
  const nearVao = createFieldVao(
    gl,
    near.map((buffer, location) => ({ location, buffer })),
  );
  const farVao = createFieldVao(
    gl,
    far.map((buffer, location) => ({ location, buffer })),
  );
  const selectedVao = createFieldVao(
    gl,
    selected.map((buffer, location) => ({ location, buffer })),
  );
  const draw = (
    view: ViewUniforms,
    vao: WebGLVertexArrayObject,
    count: number,
    style: EdgeStyle,
    theme: ThemeTokens,
    solidEnds: boolean,
    lit = 1,
  ): void => {
    useWithView(gl, info, view);
    gl.uniform1f(info.uniforms.u_width, style.width);
    gl.uniform1f(info.uniforms.u_solidEnds, solidEnds ? 1 : 0);
    gl.uniform3f(info.uniforms.u_color, ...theme.relLine);
    gl.uniform1f(info.uniforms.u_alpha, style.alpha);
    gl.uniform3f(info.uniforms.u_active, ...theme.relActive);
    gl.uniform1f(info.uniforms.u_lit, lit);
    gl.uniform1f(info.uniforms.u_dim, LINEAGE_DIM_ALPHA);
    drawInstances(gl, vao, count, true);
  };
  return {
    drawNear: (view, count, style, theme) => draw(view, nearVao, count, style, theme, true),
    drawFar: (view, count, style, theme) => draw(view, farVao, count, style, theme, false),
    drawSelected: (view, count, style, theme) => {
      if (count > 0) draw(view, selectedVao, count, style, theme, true, style.alpha);
    },
  };
}
