// 파이프라인 3: 끝 기호 선 (SPEC-ENGINE-001 T-092, design.md §3.1 표의 3, §3.4 "끝 기호 그리기", D-25).
// 선 층에서 관계선 바로 다음에 그린다(깊이 시험·쓰기 끔). 인스턴스 하나가 부품 하나이고 모양은 선분(둥근 끝)·고리(안 채움)·
// 원판(채움만)·빈 마름모(테두리, 안 채움) 넷이다(render-data/markers.ts, 종류 1~4, 0은 빈 칸).
// 종류 값 + 8은 굵게(선택된 관계의 끝 기호, render-data/markers.ts MARKER_BOLD): 획 굵기 두 배(선택선과 같음).
// 종류 값 + 16은 흐리게(계보 밖 관계의 끝 기호, MARKER_DIM): 불투명도 × LINEAGE_DIM_ALPHA(관계선과 같음).
// 종류 값 + 32는 계보 강조(MARKER_LIT): 획 굵기 × LINEAGE_ACTIVE_WIDTH(관계선과 같음, 굵게가 이김). 조각 셰이더에는 아래 3비트 종류만 넘긴다.
// 정점 셰이더: 도형의 월드 경계 상자를 화면 굵기의 절반 + 안티에일리어싱 1 화면 px만큼 넓힌 사각형. 화면 굵기 → 월드 굵기 식
// (half_w = 굵기 × 0.5 ÷ 배율)은 관계선 셰이더(edge.ts)와 같다.
// 조각 셰이더: 도형까지의 부호 거리 e(월드, 바깥이 +)로 획과 채움을 한 번에 계산한다. 바깥 덮임 = cover(half_w − e)(획 + 안쪽),
// 안쪽 덮임 = cover(−half_w − e)(고리·빈 마름모만). 색 = 획 색, 불투명도 = 바깥 − 안쪽(안은 칠하지 않아 투명).
// 원판은 획이 없어(half_w = 0) 반지름까지 칠한다. cover(x) = clamp(x × 배율 × u_sharp + 0.5, 0, 1): u_sharp 1이면 1 화면 px
// 안티에일리어싱(획을 가로지른 덮임 합 = 굵기), 저사양 옵션이면 아주 큰 값이라 계단(끔).
// 고리·빈 마름모 안을 지나는 관계선은 관계선 셰이더가 비운다(2026-11-21, 전에는 캔버스색으로 채워 가렸다 — 그룹 바탕 위에서 티가 났다).
// 선 규칙(SPEC-VIEW-001 design.md §5.1·§5.3): 획 굵기는 장치 px 정수(base = deviceWidth(굵기, rx), 굵게 2 × base, 계보
// base + max(1, round(base / 2))), 안티에일리어싱 폭은 1 장치 px(v_h.y = 배율 × rx). 위치는 끝 기호 배치가 그려진 중심에 맞춘다.
// 조각의 월드 좌표는 보간 값이 아니라 gl_FragCoord(픽셀 중심)에서 계산한다: 래스터화기가 꼭짓점을 1/16 픽셀로 맞추면서(SwiftShader)
// 넓힌 사각형 모서리가 그 격자의 동점(예: DPR 1.25·배율 0.75 고리 모서리 x.78125)에 걸리면 부동소수 잡음으로 맞춤 방향이 갈려
// 보간 좌표가 1/16 px 안에서 밀리고, 같은 모양이 화면 이동 칸마다 다른 섞인 픽셀을 냈다(SPEC-VIEW-001 AC-VIEW-015 (나)).
// (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
import { LINEAGE_ACTIVE_WIDTH, LINEAGE_DIM_ALPHA } from '../lineage.js';
import { LINE_RULE_CORE_GLSL, SNAP_CSS_GLSL } from '../line-rule.js';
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

const VS = `${VERTEX_PRELUDE}
layout(location = 0) in vec4 a_shape;
layout(location = 1) in vec4 a_kind;
uniform float u_width;
flat out vec4 v_shape;
flat out vec4 v_kind;
flat out vec3 v_h;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
void main() {
  int code = int(a_kind.x + 0.5);
  float k = float(code & 7);
  bool dim = (code & 16) != 0;
  float mul = (code & 8) != 0 ? 2.0 : (code & 32) != 0 ? ${LINEAGE_ACTIVE_WIDTH.toFixed(2)} : 1.0;
  float s = u_view.z * u_view.w;
  float base = deviceWidth(u_width, u_view.w);
  float half_w = 0.5 * (mul > 1.0 ? base + max(1.0, roundHalfUp(base * (mul - 1.0))) : base) / s;
  bool l = k < 1.5;
  vec2 lo = l ? min(a_shape.xy, a_shape.zw) : a_shape.xy - a_shape.zw;
  vec2 hi = l ? max(a_shape.xy, a_shape.zw) : a_shape.xy + a_shape.zw;
  float m = half_w + 1.0 / s;
  v_shape = a_shape;
  v_kind = vec4(k, a_kind.yzw);
  v_h = vec3(half_w, s, dim ? ${LINEAGE_DIM_ALPHA.toFixed(2)} : 1.0);
  gl_Position = a_kind.x < 0.5 ? HIDDEN_POSITION : worldToClip(mix(lo - m, hi + m, corner()));
}`;

const FS = `#version 300 es
precision highp float;
uniform float u_sharp;
uniform vec4 u_view;
uniform vec3 u_css;
flat in vec4 v_shape;
flat in vec4 v_kind;
flat in vec3 v_h;
out vec4 o_color;
float seg(vec2 q, vec2 c) {
  return length(q - c * clamp(dot(q, c) / max(dot(c, c), 1e-9), 0.0, 1.0));
}
float cover(float x) { return clamp(x * v_h.y * u_sharp + 0.5, 0.0, 1.0); }
void main() {
  float k = v_kind.x;
  vec2 p = u_view.xy + vec2(gl_FragCoord.x, floor(u_css.y * u_css.z + 0.5) - gl_FragCoord.y) / (u_view.z * vec2(u_view.w, u_css.z)) - v_shape.xy;
  float h = v_h.x;
  float f = 1.0;
  float e = length(p) - v_shape.z;
  if (k < 1.5) {
    e = seg(p, v_shape.zw - v_shape.xy);
    f = 0.0;
  } else if (k > 3.5) {
    vec2 b = v_shape.zw;
    vec2 q = abs(p) - vec2(b.x, 0.0);
    e = seg(q, vec2(-b.x, b.y)) * sign(q.x * b.y + q.y * b.x);
  } else if (k > 2.5) {
    h = 0.0;
    f = 0.0;
  }
  float a = cover(h - e) - f * cover(-h - e);
  if (a <= 0.0) discard;
  o_color = vec4(v_kind.yzw, a * v_h.z);
}`;

/** 저사양 옵션의 u_sharp: 1 화면 px 안에서 덮임이 0 → 1로 바뀌는 계단(안티에일리어싱 끔) */
const SHARP_OFF = 1e4;

export interface MarkerPipeline {
  /** width는 관계선과 같은 획 굵기(CSS px) */
  draw(view: ViewUniforms, count: number, width: number, theme: ThemeTokens): void;
}

/** instances: 끝 기호 선 필드 버퍼(성분 8: 도형 4, 종류 1, 색 3). lowEnd면 가장자리 안티에일리어싱을 끈다 */
export function createMarkerPipeline(
  gl: WebGL2RenderingContext,
  instances: FieldBuffer,
  lowEnd = false,
): MarkerPipeline {
  const info = createProgramInfo(gl, VS, FS, ['u_width', 'u_sharp'] as const);
  const vao = createFieldVao(gl, [
    { location: 0, buffer: instances, size: 4, offset: 0 },
    { location: 1, buffer: instances, size: 4, offset: 4 },
  ]);
  return {
    draw(view, count, width) {
      useWithView(gl, info, view);
      gl.uniform1f(info.uniforms.u_width, width);
      gl.uniform1f(info.uniforms.u_sharp, lowEnd ? SHARP_OFF : 1);
      drawInstances(gl, vao, count, true);
    },
  };
}
