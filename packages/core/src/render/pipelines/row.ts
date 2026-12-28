// 파이프라인 3: 행 배경·막대·PK 영역 (design.md §3.1, §3.3, §3.3.1). 중간 단계는 행마다 짧은 가로 막대(PK 금색, FK 초록),
// 가까이 단계는 행 구분선과 PK 영역(PK 행에 pkArea.fill 바탕, 마지막 PK 행 아래 1px에 pkArea.divider 구분선). 멀리 단계에서는 그리지 않는다.
// 행은 표시 순서(PK 먼저)라 PK 행이 곧 PK 영역이다. PK 영역은 행의 자리를 정하는 구조이므로 키 표시 항목(pk)을 숨겨도 그대로다(T-069).
// PK·FK 표시는 아이콘(기호 파이프라인)이 맡아 예전의 키 표시 사각형은 없다.
// 렌더링 데이터의 행 필드(x, y, w, 종류)를 필드마다 버퍼 하나로 받는다. 행 높이는 유니폼이다.
import type { ThemeTokens } from '../theme.js';
import {
  VERTEX_PRELUDE,
  createFieldVao,
  createProgramInfo,
  drawInstances,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';
import type { LodBand } from '../lod.js';
import { paletteOf } from '../palette.js';
import { ROW_HEIGHT } from '../render-data/rows.js';
import { LINE_RULE_CORE_GLSL } from '../line-rule.js';
import { SNAP_CSS_GLSL, TABLE_RADIUS } from './table-box.js';
import type { FieldBuffer } from '../upload.js';

// 정점 셰이더: 행 사각형을 위아래로 1 CSS px 넓힌다. 행 경계 픽셀을 래스터화기 대신 조각 셰이더가 정한다
// (픽셀 중심 동점, table-box.ts @MX:NOTE). a_kind: 1 PK, 2 FK, 4 계보 도킹 행, 8 PK 영역 끝, 16 테이블 마지막 행, 32 놓을 수 있음, 64 놓을 수 없음,
// 128 선택·호버 관계의 끝 행(계보 도킹 행과 같은 모양으로 그림, SPEC-REL-001 REQ-REL-014), 256 고른 줄, 512 칸 위치 줄,
// 비트 10~13 꾸밈 바탕 팔레트 번호(SPEC-STYLE-001), 최상위 비트 = 숨김
// (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
const VS = `${VERTEX_PRELUDE}
layout(location = 0) in float a_x;
layout(location = 1) in float a_y;
layout(location = 2) in float a_w;
layout(location = 3) in uint a_kind;
layout(location = 4) in float a_slot;
out vec2 v_local;
out vec2 v_size;
flat out uint v_kind;
void main() {
  vec2 size = vec2(a_w, ${ROW_HEIGHT.toFixed(1)});
  vec2 grow = vec2(0.0, 1.0 / u_view.z);
  v_local = corner() * (size + 2.0 * grow) - grow;
  v_size = size;
  v_kind = a_kind;
  gl_Position = hidden(a_kind) ? HIDDEN_POSITION : tableClip(vec2(a_x, a_y) + v_local, a_slot);
}`;

// 조각 셰이더 (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다):
//   u_view는 highp: 정점 셰이더와 정밀도를 맞춘다(다르면 링크 실패). u_band: 1 중간, 2 가까이.
//   u_rowActive: 계보 조명 강조색(rel.active), u_pkFill: PK 영역 바탕(pkArea.fill), u_pkDivider: PK 영역 구분선(pkArea.divider).
//   계보 도킹 행 변수를 lit라 부르는 것은 active가 GLSL ES 3.00 예약어라서다.
//   행 바탕·구분선은 테이블 테두리 안쪽에서 그친다: 선택 테두리 2 CSS px를 덮지 않게 양옆 2px(inset)를 비운다(T-079, AC-ENG-017 (6)).
//   선택하지 않은 테이블은 머리색 테두리 1px 안쪽 1px가 본문 색으로 남는다.
//   테이블의 마지막 행(16)은 아래쪽 2px도 비운다: 행 구분선이 테이블 아래 테두리를 덮지 않게(T-083, AC-ENG-017 (6)).
//   행 아래 1px: 마지막 PK 행이면 PK 영역 구분선, 아니면 행 구분선(테이블 마지막 행은 그리지 않음 — 테두리가 경계).
//   가까이 단계의 경계 판정은 거리(CSS px)를 snapCss 격자로 반올림해 본다(table-box.ts @MX:NOTE): 행은 위 경계 > 0, 아래 경계 ≥ 0인
//   픽셀만 남겨 이웃 행과 경계 픽셀을 나누고, 구분선은 아래 경계까지 [0, 1), inset 안쪽은 양옆(마지막 행은 아래도)까지 ≥ 2.
//   선 규칙(SPEC-VIEW-001 design.md §5.1): 거리는 장치 px(가로 rx, 세로 ry)이고 굵기는 deviceWidth(1)·deviceWidth(2) 정수다.
//   계보 도킹 행: 바탕 위에 강조색을 옅게 깐다(왼쪽 2px 띠는 진하게).
//   연결 놓기 표시(SPEC-REL-001 REQ-REL-013): u_drop 강조색(테마 dropTarget, SPEC-VIEW-001 — 키보드 포커스 파랑과 다름). 놓을 수 있음 = 왼쪽 2 CSS px 막대 + 옅은 바탕,
//   놓을 수 없음 = 6 CSS px 주기 빗금. 모양이 달라 흑백에서도 구별된다(WCAG 1.4.1). 중간 단계는 막대(실선·점선)로 가른다.
//   고른 줄(256)·칸 위치 줄(512, SPEC-UI-003 design.md §4.1): 놓기 표시 다음, 계보·관계 강조보다 앞서 줄 전체를 칠한다.
//   꾸밈 바탕(비트 10~13 = 팔레트 번호, SPEC-STYLE-001 design.md §6.3): base를 u_rowBg[번호 − 1]로 바꾼다. 놓기·계보·강조는 base 위에
//   섞이므로 꾸밈 바탕 위에 섞이고, 고른·칸 위치 줄은 덮는다. 마지막 갈래는 PK 줄과 꾸밈 줄을 base로 칠하고 나머지는 버린다(몸통은 상자 파이프라인).
//   중간 단계 막대는 꾸밈을 그리지 않는다(DS10).
const FS = `#version 300 es
precision mediump float;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
uniform highp vec4 u_view;
uniform highp vec3 u_css;
uniform int u_band;
uniform vec3 u_pk;
uniform vec3 u_fk;
uniform vec3 u_plain;
uniform vec3 u_divider;
uniform vec3 u_body;
uniform vec3 u_rowActive;
uniform vec3 u_pkFill;
uniform vec3 u_pkDivider;
uniform vec3 u_drop;
uniform vec3 u_sel;
uniform vec3 u_cur;
uniform vec3 u_rowBg[8];
in vec2 v_local;
in vec2 v_size;
flat in uint v_kind;
out vec4 o_color;
void main() {
  float px = 1.0 / u_view.z;
  bool pk = (v_kind & 1u) != 0u;
  bool fk = (v_kind & 2u) != 0u;
  bool lit = (v_kind & 132u) != 0u;
  bool dropOk = (v_kind & 32u) != 0u;
  bool dropNo = (v_kind & 64u) != 0u;
  vec3 key = (dropOk || dropNo) ? u_drop : (lit ? u_rowActive : (pk ? u_pk : (fk ? u_fk : u_plain)));
  float cy = v_size.y * 0.5;
  if (u_band == 1) {
    float half_h = max(2.0, px);
    if (abs(v_local.y - cy) > half_h || v_local.x < 8.0 || v_local.x > v_size.x * 0.7) discard;
    if (dropNo && mod(v_local.x / px, 6.0) > 3.0) discard;
    o_color = vec4(key, 1.0);
    return;
  }
  bool areaEnd = (v_kind & 8u) != 0u;
  float inset = 2.0 * px;
  bool tableEnd = (v_kind & 16u) != 0u;
  highp float sx = u_view.z * u_view.w;
  highp float sy = u_view.z * u_css.z;
  highp float below = snapCss((v_size.y - v_local.y) * sy);
  if (below < 0.0 || snapCss(v_local.y * sy) <= 0.0) discard;
  float insX = deviceWidth(2.0, u_view.w);
  // 테이블 마지막 행은 아래 두 모서리를 상자(table-box.ts)와 같은 반지름으로 둥글린다(테두리 안쪽 inset만큼 작게)
  if (tableEnd) {
    float rr = min(${TABLE_RADIUS.toFixed(1)}, 0.5 * v_size.x);
    vec2 c = vec2(clamp(v_local.x, rr, v_size.x - rr), v_size.y - rr);
    if (v_local.y > c.y && length(v_local - c) > rr - inset) discard;
  }
  bool inside = snapCss(v_local.x * sx) >= insX && snapCss((v_size.x - v_local.x) * sx) >= insX &&
    (!tableEnd || below >= deviceWidth(2.0, u_css.z));
  if (below < deviceWidth(1.0, u_css.z) && inside) {
    o_color = vec4(areaEnd ? u_pkDivider : u_divider, 1.0);
    return;
  }
  uint fill = (v_kind >> 10u) & 15u;
  vec3 base = fill > 0u ? u_rowBg[fill - 1u] : (pk ? u_pkFill : u_body);
  if (dropOk && inside) {
    o_color = vec4(v_local.x < inset + 2.0 * px ? u_drop : mix(base, u_drop, 0.14), 1.0);
    return;
  }
  if (dropNo && inside) {
    bool stripe = mod((v_local.x + v_local.y) / px, 6.0) < 2.0;
    o_color = vec4(stripe ? mix(base, u_drop, 0.6) : base, 1.0);
    return;
  }
  if ((v_kind & 768u) != 0u && inside) {
    o_color = vec4((v_kind & 512u) != 0u ? u_cur : u_sel, 1.0);
    return;
  }
  if (lit && inside) {
    o_color = vec4(v_local.x < inset + 2.0 - px ? u_rowActive : mix(base, u_rowActive, 0.16), 1.0);
    return;
  }
  if ((pk || fill > 0u) && inside) {
    o_color = vec4(base, 1.0);
    return;
  }
  discard;
}`;

export interface RowPipeline {
  draw(view: ViewUniforms, band: Exclude<LodBand, 'far'>, count: number, theme: ThemeTokens): void;
}

/** buffers: 행 필드 버퍼 [x, y, w, 종류, 테이블 칸 번호] (RowData.fields 순서) */
export function createRowPipeline(
  gl: WebGL2RenderingContext,
  buffers: readonly FieldBuffer[],
): RowPipeline {
  const info = createProgramInfo(gl, VS, FS, [
    'u_band',
    'u_pk',
    'u_fk',
    'u_plain',
    'u_divider',
    'u_body',
    'u_rowActive',
    'u_pkFill',
    'u_pkDivider',
    'u_drop',
    'u_sel',
    'u_cur',
    'u_rowBg',
  ] as const);
  const vao = createFieldVao(
    gl,
    buffers.map((buffer, location) => ({ location, buffer })),
  );
  return {
    draw(view, band, count, theme) {
      useWithView(gl, info, view);
      gl.uniform1i(info.uniforms.u_band, band === 'middle' ? 1 : 2);
      gl.uniform3f(info.uniforms.u_pk, ...theme.keyPk);
      gl.uniform3f(info.uniforms.u_fk, ...theme.keyFk);
      gl.uniform3f(info.uniforms.u_plain, ...theme.rowKeyDivider);
      gl.uniform3f(info.uniforms.u_divider, ...theme.rowDivider);
      gl.uniform3f(info.uniforms.u_body, ...theme.tableBody);
      gl.uniform3f(info.uniforms.u_rowActive, ...theme.relActive);
      gl.uniform3f(info.uniforms.u_pkFill, ...theme.pkAreaFill);
      gl.uniform3f(info.uniforms.u_pkDivider, ...theme.pkAreaDivider);
      gl.uniform3f(info.uniforms.u_drop, ...theme.dropTarget);
      gl.uniform3f(info.uniforms.u_sel, ...theme.rowSelected);
      gl.uniform3f(info.uniforms.u_cur, ...theme.rowCursor);
      gl.uniform3fv(info.uniforms.u_rowBg, paletteOf(theme).fills);
      drawInstances(gl, vao, count, true);
    },
  };
}
