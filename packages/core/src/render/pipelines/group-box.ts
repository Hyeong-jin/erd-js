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
import { DEVICE_BOX_GLSL, LINE_RULE_CORE_GLSL, SNAP_CSS_GLSL } from '../line-rule.js';
import type { LodBand } from '../lod.js';
import type { FieldBuffer } from '../upload.js';
import { TITLE_DARK, TITLE_LIGHT } from '../glyph-atlas/instances.js';
import { FOLDED, FOLDED_PX, TAB_MIN_WIDTH_PX, TAB_PX, TITLE_PX } from '../group-title.js';
import { GROUP_BOX_RADIUS } from '../render-data/index.js';
import { ROUNDED_BOX_GLSL } from './table-box.js';

const vec3Of = (c: readonly number[]): string => `vec3(${c.map((v) => v.toFixed(2)).join(', ')})`;

/** 펼친 그룹의 모서리(폴더 탭, 상자, 둘이 이어지는 곳)의 둥근 반지름(화면 px) */
export const GROUP_TAB_RADIUS = 6;

const VS = `${VERTEX_PRELUDE}${DEVICE_BOX_GLSL}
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
  deviceBox(at, size, v_local);
  gl_Position = hidden(a_flags) ? HIDDEN_POSITION : worldToClip(at + v_local);
  if ((a_flags & 8u) != 0u) gl_Position.z = -0.5;
}`;

// 조각 셰이더. 모든 단계에서 채움 + 테두리. 선택(상태 비트 2)은 테두리 2px 선택색.
// 놓기 대상(상태 비트 16, SPEC-EDIT-001 REQ-EDIT-007)은 테두리 2px dropTarget(선택 테두리 대신), 채움 = 바탕 86% + dropTarget 14%. 같은 그리기 호출 안이다.
// 모양은 거리 하나로 정한다(2026-12-30, line-rule.ts DEVICE_BOX_GLSL): 네 변과 탭을 장치 px 정수로 맞추고, 픽셀 중심에서 상자 + 탭 전체
// 윤곽까지의 안쪽 거리 d를 잰다. 덮개 clamp(d + 0.5)를 불투명도로, 테두리 clamp(굵기 − d + 0.5)를 섞는 비율로 써서 곧은 변은 정확히
// deviceWidth(1 또는 2) 픽셀이고 둥근 자리만 부드럽다. 탭 구역(오른쪽 아래 이음매 호의 중심 c = (w + r, −r) 기준): c보다 왼쪽 위는 아래로 긴
// 둥근 상자, 왼쪽 아래는 호까지 거리와 위로 긴 둥근 상자(나머지 세 변) 가운데 가까운 쪽, 오른쪽은 둥근 상자. 세 식은 구역 경계에서 값이 같아 이음매가 없다.
// 제목 탭(2026-12-28): 크기가 화면에 고정이다(u_title = 화면 1px의 월드 크기 × 배수, 0이면 그리지 않음, group-title.ts groupTitleLayout과 같은 식).
// 폴더 모양: 탭은 상자 윗변 위에 얹히고(정점 셰이더가 탭 높이만큼 위로 넓혀 그린다) 밑선이 없어 상자와 이어진다. 위 모서리는 둥글고,
// 오른쪽 아래는 상자 윗변으로 둥글게 흘러 나간다.
// 상자 모서리도 모두 같은 반지름이다(2026-12-30 사용자 결정, 미니맵은 월드 px). 탭 오른쪽에 남은 폭이 좁으면 이음매와 오른쪽 위 모서리가 반씩 나눈다.
// 글자 너비 = a_label(월드 14px로 잰 너비) × 지금 크기 ÷ 14
// 채움은 바탕색 필드(렌더링 데이터가 계산: 고른 바탕색, 없으면 그룹색을 캔버스 배경에 10% 섞은 색, 불투명). (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
// 접힌 그룹(상태 비트 8, SPEC-EDIT-001 design.md §2.2): 탭 없이 반지름 GROUP_BOX_RADIUS 둥근 상자.
// 제목이 월드 크기 상자보다 크면 상자가 가운데를 지키며 제목 크기로 커진다(정점 셰이더). 접힌 상자는 더 가까운 깊이로 관계선을 가린다(renderer.ts).
// 제목을 그리는 배율이면 셰브론(10×10 안 두 선분, 굵기 1.6, 제목과 같은 비율, 접힘 ›·펼침 ˅, 가운데 = 제목 가운데)을 제목 글자색(바탕 밝기 > 140이면 TITLE_DARK)으로 칠한다.
// 키보드 포커스(상태 비트 4, SPEC-EDIT-001 REQ-EDIT-010): 정점 셰이더가 5 CSS px 넓혀 그리고, 윤곽(탭 포함) 밖 거리가
// -(띄움 + 고리) ≤ d < -띄움(띄움·고리 = deviceWidth(2))이면 u_focus 색. u_focus.w = 0(미니맵)이면 고리 없음. 나머지 바깥은 버린다
const FS = `#version 300 es
precision mediump float;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}${ROUNDED_BOX_GLSL}
uniform highp vec4 u_view;
uniform highp vec3 u_css;
uniform vec3 u_select;
uniform vec3 u_drop;
uniform vec4 u_focus;
uniform highp float u_title;
in vec2 v_local;
in vec2 v_size;
flat in highp vec2 v_box;
in highp vec2 v_dev;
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
  vec3 line = drop ? u_drop : selected ? u_select : v_color;
  vec3 body = drop ? mix(v_fill, u_drop, 0.14) : v_fill;
  float H = ${TAB_PX.height.toFixed(1)} * u_title;
  bool titled = u_title > 0.0 && (folded || v_size.x >= ${TAB_MIN_WIDTH_PX.toFixed(1)} * u_title);
  highp vec2 k = u_view.z * vec2(u_view.w, u_css.z);
  highp float unit = min(k.x, k.y);
  highp vec2 p = floor(v_dev) + 0.5;
  highp vec2 e = min(p, v_box - p);
  bool side = e.x < e.y;
  highp float R = min((folded ? ${GROUP_BOX_RADIUS.toFixed(1)} * max(1.0, u_title) : ${GROUP_TAB_RADIUS.toFixed(1)} * (u_title > 0.0 ? u_title : 1.0)) * unit, 0.5 * min(v_box.x, v_box.y));
  highp float d = -roundedBoxDistance(p, v_box, R);
  if (titled && !folded) {
    highp float w = min(roundHalfUp((${(TAB_PX.textLeft + TAB_PX.right).toFixed(1)} + v_label * ${(TITLE_PX / FOLDED.text).toFixed(5)}) * u_title * k.x), v_box.x);
    highp float h = roundHalfUp(H * k.y);
    highp float r = min(R, 0.5 * (v_box.x - w));
    highp vec2 c = p - vec2(w + r, -r);
    if (c.x < 0.0) {
      if (c.y < 0.0) {
        d = -roundedBoxDistance(p + vec2(0.0, h), vec2(w, 4.0 * h), R);
        side = min(p.x, w - p.x) < p.y + h;
      } else {
        e.y = v_box.y - p.y;
        d = min(length(c) - r, -roundedBoxDistance(p + vec2(0.0, h), v_box + vec2(0.0, h), R));
        side = min(e.x, -c.x - r) < min(e.y, c.y - r);
      }
    } else if (p.y < 0.5 * v_box.y) {
      d = -roundedBoxDistance(p, v_box, r);
    }
  }
  float ratio = side ? u_view.w : u_css.z;
  float cover = clamp(d + 0.5, 0.0, 1.0);
  if (cover <= 0.0) {
    float gap = deviceWidth(2.0, ratio);
    float ring = min(-d - gap, d + 2.0 * gap) + 0.5;
    if (u_focus.w == 0.0 || (v_flags & 4u) == 0u || ring <= 0.0) discard;
    o_color = vec4(u_focus.rgb, min(ring, 1.0));
    return;
  }
  float border = clamp(deviceWidth(selected || drop ? 2.0 : 1.0, ratio) - d + 0.5, 0.0, 1.0);
  if (titled) {
    vec2 at = folded ? vec2(v_chevron, 0.5 * v_size.y - 5.0 * u_title) : vec2(${TAB_PX.chevron.toFixed(1)}, ${(TAB_PX.height / 2 - 5).toFixed(1)}) * u_title - vec2(0.0, H);
    vec2 q = (v_local - at) / u_title;
    vec2 a = folded ? vec2(3.5, -0.5) : vec2(1.0, 1.5);
    vec2 b = folded ? vec2(7.5, 3.5) : vec2(5.0, 5.5);
    vec2 c = folded ? vec2(3.5, 7.5) : vec2(9.0, 1.5);
    float ink = (max(0.8, 0.6 * px / u_title) - min(seg(q - a, b - a), seg(q - b, c - b))) * u_title * unit + 0.5;
    float light = dot(v_fill, vec3(0.299, 0.587, 0.114)) * 255.0;
    body = mix(body, light > 140.0 ? ${vec3Of(TITLE_DARK)} : ${vec3Of(TITLE_LIGHT)}, clamp(ink, 0.0, 1.0));
  }
  o_color = vec4(mix(body, line, border), cover);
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
