// 파이프라인 1: 그룹 상자 (design.md §3.1·§3.3). 채움 + 테두리.
// 그룹 상자 칸은 소속 테이블을 감싸는 사각형이며 렌더링 데이터가 계산한다(render-data/index.ts).
import type { ThemeTokens } from '../theme.js';
import {
  VERTEX_PRELUDE,
  createFieldVao,
  createProgramInfo,
  drawInstances,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';
import { LINE_RULE_CORE_GLSL, SNAP_CSS_GLSL } from '../line-rule.js';
import type { LodBand } from '../lod.js';
import type { FieldBuffer } from '../upload.js';
import { TITLE_DARK, TITLE_LIGHT } from '../glyph-atlas/instances.js';
import { FOLDED, FOLDED_PX, TAB_MIN_WIDTH_PX, TAB_PX, TITLE_PX } from '../group-title.js';
import { GROUP_BOX_RADIUS } from '../render-data/index.js';

const vec3Of = (c: readonly number[]): string => `vec3(${c.map((v) => v.toFixed(2)).join(', ')})`;

/** 폴더 탭 위 모서리와 상자 윗변에 이어지는 곳의 둥근 반지름(화면 px) */
export const GROUP_TAB_RADIUS = 6;

const VS = `${VERTEX_PRELUDE}
layout(location = 0) in float a_x;
layout(location = 1) in float a_y;
layout(location = 2) in float a_w;
layout(location = 3) in float a_h;
layout(location = 4) in uint a_color;
layout(location = 5) in uint a_flags;
layout(location = 6) in uint a_fill;
layout(location = 7) in float a_label;
uniform highp float u_title;
out vec2 v_local;
out vec2 v_size;
flat out vec3 v_color;
flat out vec3 v_fill;
flat out uint v_flags;
flat out float v_label;
flat out float v_chevron;
vec3 rgb(uint c) { return vec3(float((c >> 16) & 255u), float((c >> 8) & 255u), float(c & 255u)) / 255.0; }
void main() {
  v_flags = a_flags;
  v_color = rgb(a_color);
  v_fill = rgb(a_fill);
  v_label = a_label;
  vec2 size = vec2(a_w, a_h);
  vec2 at = vec2(a_x, a_y);
  v_chevron = 0.0;
  if ((a_flags & 8u) != 0u && u_title > 0.0) {
    float content = (${FOLDED_PX.textFrom.toFixed(1)} + a_label * ${(TITLE_PX / FOLDED.text).toFixed(5)}) * u_title;
    size = max(size, vec2(content + ${(2 * FOLDED_PX.pad).toFixed(1)} * u_title, ${TAB_PX.height.toFixed(1)} * u_title));
    at -= 0.5 * (size - vec2(a_w, a_h));
    v_chevron = 0.5 * (size.x - content);
  }
  v_size = size;
  float grow = ((a_flags & 4u) != 0u ? 5.0 : 1.0) / u_view.z;
  vec2 up = vec2(0.0, (a_flags & 8u) != 0u ? 0.0 : ${TAB_PX.height.toFixed(1)} * u_title);
  v_local = corner() * (size + 2.0 * grow + up) - grow - up;
  gl_Position = hidden(a_flags) ? HIDDEN_POSITION : worldToClip(at + v_local);
  if ((a_flags & 8u) != 0u) gl_Position.z = -0.5;
}`;

// 조각 셰이더. 모든 단계에서 채움 + 테두리. 선택(상태 비트 2)은 테두리 2px 선택색.
// 놓기 대상(상태 비트 16, SPEC-EDIT-001 REQ-EDIT-007)은 테두리 2px dropTarget(선택 테두리 대신), 채움 = 바탕 86% + dropTarget 14%. 같은 그리기 호출 안이다.
// 테두리는 선 규칙(SPEC-VIEW-001 design.md §5.1): 사각형을 1 CSS px 넓혀 그리고(정점 셰이더), 변까지 거리를 장치 px(세로 변 rx, 가로 변 ry)로
// snapCss 격자에 맞춰 0 미만은 버리고 deviceWidth(1 또는 2) 미만은 테두리(반열린 구간, 테이블 상자와 같은 규칙).
// 제목 탭(2026-12-28): 크기가 화면에 고정이다(u_title = 화면 1px의 월드 크기 × 배수, 0이면 그리지 않음, group-title.ts groupTitleLayout과 같은 식).
// 폴더 모양: 탭은 상자 윗변 위에 얹히고(정점 셰이더가 탭 높이만큼 위로 넓혀 그린다) 밑선이 없어 상자와 이어진다. 위 모서리는 둥글고,
// 오른쪽 아래는 상자 윗변으로 둥글게 흘러 나간다(탭 오른쪽에 남은 폭이 반지름보다 좁으면 그만큼만). 탭 아래 구간에는 상자 윗변 선을 긋지 않는다.
// 글자 너비 = a_label(월드 14px로 잰 너비) × 지금 크기 ÷ 14
// 채움은 바탕색 필드(렌더링 데이터가 계산: 고른 바탕색, 없으면 그룹색을 캔버스 배경에 10% 섞은 색, 불투명). (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
// 접힌 그룹(상태 비트 8, SPEC-EDIT-001 design.md §2.2): 탭 선 없이 반지름 GROUP_BOX_RADIUS 둥근 모서리(모서리 밖은 버리고, 호까지 거리로 테두리).
// 제목이 월드 크기 상자보다 크면 상자가 가운데를 지키며 제목 크기로 커진다(정점 셰이더). 접힌 상자는 더 가까운 깊이로 관계선을 가린다(renderer.ts).
// 제목을 그리는 배율이면 셰브론(10×10 안 두 선분, 굵기 1.6, 제목과 같은 비율, 접힘 ›·펼침 ˅, 가운데 = 제목 가운데)을 제목 글자색(바탕 밝기 > 140이면 TITLE_DARK)으로 칠한다.
// 키보드 포커스(상태 비트 4, SPEC-EDIT-001 REQ-EDIT-010): 정점 셰이더가 5 CSS px 넓혀 그리고, 상자 밖 거리 d(장치 px, 모서리 밖은 모서리까지
// 거리)가 -(띄움 + 고리) ≤ d < -띄움(띄움·고리 = deviceWidth(2))이면 u_focus 색. u_focus.w = 0(미니맵)이면 고리 없음. 나머지 바깥은 버린다
const FS = `#version 300 es
precision mediump float;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
uniform highp vec4 u_view;
uniform highp vec3 u_css;
uniform vec3 u_select;
uniform vec3 u_drop;
uniform vec4 u_focus;
uniform highp float u_title;
in vec2 v_local;
in vec2 v_size;
flat in vec3 v_color;
flat in vec3 v_fill;
flat in uint v_flags;
flat in float v_label;
flat in float v_chevron;
out vec4 o_color;
float seg(vec2 q, vec2 c) {
  return length(q - c * clamp(dot(q, c) / max(dot(c, c), 1e-9), 0.0, 1.0));
}
void main() {
  float px = 1.0 / u_view.z;
  bool selected = (v_flags & 2u) != 0u;
  bool folded = (v_flags & 8u) != 0u;
  bool drop = (v_flags & 16u) != 0u;
  bool thick = selected || drop;
  float bw = thick ? 2.0 * px : px;
  highp vec2 e = vec2(
    snapCss(min(v_local.x, v_size.x - v_local.x) * u_view.z * u_view.w),
    snapCss(min(v_local.y, v_size.y - v_local.y) * u_view.z * u_css.z));
  float wc = thick ? 2.0 : 1.0;
  vec3 line = drop ? u_drop : selected ? u_select : v_color;
  float H = ${TAB_PX.height.toFixed(1)} * u_title;
  vec3 body = drop ? mix(v_fill, u_drop, 0.14) : v_fill;
  bool titled = u_title > 0.0 && (folded || v_size.x >= ${TAB_MIN_WIDTH_PX.toFixed(1)} * u_title);
  if (titled && !folded) {
    float R = ${GROUP_TAB_RADIUS.toFixed(1)} * u_title;
    float w = min((${(TAB_PX.textLeft + TAB_PX.right).toFixed(1)} + v_label * ${(TITLE_PX / FOLDED.text).toFixed(5)}) * u_title, v_size.x);
    vec2 t = v_local;
    float r = min(R, v_size.x - w);
    if (r > 0.0 && t.x >= w - bw && t.x <= w + r && t.y >= -r && t.y < bw) {
      float d = length(t - vec2(w + r, -r)) - r;
      if (d < 0.0) discard;
      o_color = vec4(d < bw ? line : body, 1.0);
      return;
    }
    if (t.x >= 0.0 && t.x < w && t.y < bw) {
      vec2 q = vec2(abs(t.x - 0.5 * w) - 0.5 * w + R, R - H - t.y);
      bool edge;
      if (min(q.x, q.y) > 0.0) {
        float d = R - length(q);
        if (d < 0.0) discard;
        edge = d < bw;
      } else {
        vec2 s = vec2(snapCss(min(t.x, w - t.x) * u_view.z * u_view.w), snapCss((t.y + H) * u_view.z * u_css.z));
        if (s.y < 0.0) discard;
        edge = s.x < deviceWidth(wc, u_view.w) || s.y < deviceWidth(wc, u_css.z);
      }
      if (edge) { o_color = vec4(line, 1.0); return; }
      e = vec2(1e6);
    }
  }
  if (min(e.x, e.y) < 0.0) {
    float gap = deviceWidth(2.0, e.x < e.y ? u_view.w : u_css.z);
    float d = max(e.x, e.y) < 0.0 ? -length(e) : min(e.x, e.y);
    if (u_focus.w == 0.0 || (v_flags & 4u) == 0u || d >= -gap || d < -2.0 * gap) discard;
    o_color = vec4(u_focus.rgb, 1.0);
    return;
  }
  bool border = e.x < deviceWidth(wc, u_view.w) || e.y < deviceWidth(wc, u_css.z);
  if (folded) {
    // 둥근 모서리: 모서리 사분면 안이면 호까지 거리로 판정
    float R = ${GROUP_BOX_RADIUS.toFixed(1)} * max(1.0, u_title);
    vec2 k = abs(v_local - 0.5 * v_size) - (0.5 * v_size - R);
    if (k.x > 0.0 && k.y > 0.0) {
      float dr = length(k) - R;
      if (dr > 0.0) discard;
      border = -dr < bw;
    }
  }
  if (border) { o_color = vec4(line, 1.0); return; }
  if (titled) {
    vec2 at = folded ? vec2(v_chevron, 0.5 * v_size.y - 5.0 * u_title) : vec2(${TAB_PX.chevron.toFixed(1)}, ${(TAB_PX.height / 2 - 5).toFixed(1)}) * u_title - vec2(0.0, H);
    vec2 q = (v_local - at) / u_title;
    vec2 a = folded ? vec2(3.5, -0.5) : vec2(1.0, 1.5);
    vec2 b = folded ? vec2(7.5, 3.5) : vec2(5.0, 5.5);
    vec2 c = folded ? vec2(3.5, 7.5) : vec2(9.0, 1.5);
    if (min(seg(q - a, b - a), seg(q - b, c - b)) < max(0.8, 0.6 * px / u_title)) {
      float light = dot(v_fill, vec3(0.299, 0.587, 0.114)) * 255.0;
      o_color = vec4(light > 140.0 ? ${vec3Of(TITLE_DARK)} : ${vec3Of(TITLE_LIGHT)}, 1.0);
      return;
    }
  }
  o_color = vec4(body, 1.0);
}`;

export interface GroupBoxPipeline {
  /** title = 제목의 화면 크기 배수(기본 1). 0이면(미니맵) 제목 탭과 포커스 고리를 그리지 않는다. */
  draw(view: ViewUniforms, band: LodBand, count: number, theme: ThemeTokens, title?: number): void;
}

/** buffers: 그룹 상자 필드 버퍼 [x, y, w, h, 색, 상태 비트, 바탕색, 제목 너비] (BoxData.fields 순서) */
export function createGroupBoxPipeline(
  gl: WebGL2RenderingContext,
  buffers: readonly FieldBuffer[],
): GroupBoxPipeline {
  const info = createProgramInfo(gl, VS, FS, ['u_select', 'u_drop', 'u_focus', 'u_title'] as const);
  const vao = createFieldVao(
    gl,
    buffers.map((buffer, location) => ({ location, buffer })),
  );
  return {
    draw(view, band, count, theme, title = 1) {
      useWithView(gl, info, view);
      gl.uniform3f(info.uniforms.u_select, ...theme.selectionLine);
      gl.uniform3f(info.uniforms.u_drop, ...theme.dropTarget);
      gl.uniform4f(info.uniforms.u_focus, ...theme.focus, title > 0 ? 1 : 0);
      gl.uniform1f(info.uniforms.u_title, title / view.zoom);
      drawInstances(gl, vao, count);
    },
  };
}
