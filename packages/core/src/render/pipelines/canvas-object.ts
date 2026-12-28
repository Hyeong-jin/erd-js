// 파이프라인: 캔버스 물건 상자 (SPEC-CANVAS-001 design.md §6.1·§6.2, REQ-CAN-007·008).
// 인스턴스 하나 = 사각 칸 하나(render-data/canvas-objects.ts CANVAS_STRIDE). 모양은 조각 셰이더의 거리 함수로 정한다.
// 층마다 버퍼·VAO 하나: 뒤 층은 선 층 첫머리(깊이 ALWAYS로 씀, 그 층 글을 가린 뒤 렌더러가 지운다), 앞 층은 표 층 첫머리
// (물건마다 깊이 m × s = 모든 테이블보다 가까움, LEQUAL로 씀)에 그린다. 깊이 칸 수는 render-data/canvas-objects.ts canvasDepths.
// 물건 수가 적어 물건이 바뀐 프레임에 버퍼를 통째로 다시 올린다(업로드 단계에서, REQ-ENG-002).
import {
  createProgramInfo,
  useWithView,
  VERTEX_PRELUDE,
  type ViewUniforms,
} from '../gl-program.js';
import { DASH_GLSL } from '../dash-pattern.js';
import { LINE_RULE_CORE_GLSL, SNAP_CSS_GLSL } from '../line-rule.js';
import { CANVAS_STRIDE, type CanvasScene } from '../render-data/canvas-objects.js';

// 정점 셰이더: 사각형을 사방 1 CSS px 넓혀 그리고(가장자리 안티에일리어싱·선 규칙 판정 자리), 깊이는 물건 깊이 칸 수(a_param.w)의
// 칸 번호 −(2 + m) 깊이(VERTEX_PRELUDE tableDepth = m × s). 글리프가 같은 식으로 글 깊이를 내므로 비트 단위로 맞는다
// 미니맵(u_overview 1): 선 굵기·화살촉·양 끝 줄임을 CSS px가 아니라 월드 px로 잡아 미니맵 배율을 따라 줄어든다(테이블 상자처럼)
const VS = `${VERTEX_PRELUDE}
uniform float u_overview;
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_fill;
layout(location = 2) in vec4 a_line;
layout(location = 3) in vec4 a_param;
out vec2 v_local;
flat out vec2 v_size;
flat out vec4 v_fill;
flat out vec4 v_line;
flat out int v_kind;
flat out int v_flags;
flat out float v_shadow;
flat out vec2 v_dash;
void main() {
  v_size = a_rect.zw;
  v_dash = vec2(0.0);
  v_fill = a_fill;
  v_line = a_line;
  v_kind = int(a_param.x + 0.5);
  v_flags = int(a_param.y + 0.5);
  v_shadow = a_param.z;
  float z = u_view.z;
  // 굵기·화살촉 단위: 본 캔버스는 CSS px(월드로 1/z), 미니맵은 월드 px
  float k = u_overview > 0.5 ? 1.0 : 1.0 / z;
  if (v_kind == 6) {
    // 선 토막: a_rect = 시작 x, y, 끝 x, y. a_fill.xy = 길 양 끝을 줄일 길이(CSS px, 화살촉 자리), a_fill.zw = 길 처음 → 토막 처음,
    // 토막 끝 → 길 끝 길이(월드, 직선은 0). 줄임은 길을 따라 이 토막에 걸친 만큼만. 지역 = (길이 방향, 가로)
    // 이음 비트(2 처음·4 끝)가 있는 끝은 반폭만큼 늘려 둥근 끝으로 그린다(꺾인 자리 틈 메움). v_dash = (줄인 길 전체 길이, 이 토막 처음의 길 위 자리)
    vec2 d = a_rect.zw - a_rect.xy;
    float len = length(d);
    vec2 u = len > 0.0 ? d / len : vec2(1.0, 0.0);
    float t0 = a_fill.x * k;
    float t1 = a_fill.y * k;
    float ts = clamp(t0 - a_fill.z, 0.0, len);
    float lv = max(len - ts - max(t1 - a_fill.w, 0.0), 0.0);
    float hw = 0.5 * a_line.w * k + 1.0 / z;
    float e0 = (v_flags & 2) != 0 && ts <= 0.0 && lv > 0.0 ? hw : 0.0;
    float e1 = (v_flags & 4) != 0 && t1 <= a_fill.w && lv > 0.0 ? hw : 0.0;
    vec2 c = corner();
    v_size = vec2(lv, 0.0);
    v_dash = vec2(max(a_fill.z + len + a_fill.w - t0 - t1, 0.0), a_fill.z + ts - t0);
    v_local = vec2(c.x * (lv + e0 + e1) - e0, (2.0 * c.y - 1.0) * hw);
    gl_Position = tableClip(a_rect.xy + u * (ts + v_local.x) + vec2(-u.y, u.x) * v_local.y, -(2.0 + a_param.w));
    return;
  }
  if (v_kind == 7) {
    // 화살촉: a_rect = 끝 x, y, 방향(꼬리 → 끝, 단위). 길이 8 + 2w CSS px, 밑변 반폭 = 0.45 × 길이. 지역 = (끝에서 뒤로, 가로)
    vec2 u = a_rect.zw;
    float lh = (8.0 + 2.0 * a_line.w) * k;
    float hb = 0.45 * lh;
    float pad = 1.0 / z;
    vec2 c = corner();
    v_size = vec2(lh, hb);
    v_local = vec2(c.x * (lh + 2.0 * pad) - pad, (2.0 * c.y - 1.0) * (hb + pad));
    gl_Position = tableClip(a_rect.xy - u * v_local.x + vec2(-u.y, u.x) * v_local.y, -(2.0 + a_param.w));
    return;
  }
  float grow = (a_param.z > 0.0 ? 8.0 : 1.0) / z;
  v_local = corner() * (a_rect.zw + 2.0 * grow) - grow;
  gl_Position = tableClip(a_rect.xy + v_local, -(2.0 + a_param.w));
}`;

// 조각 셰이더. d = 모양 경계까지 장치 px 거리(안쪽 음수). 모양 0·1(사각형·둥근 사각형의 곧은 부분)은 선 규칙(SPEC-VIEW-001 §5.1)으로
// 덮임 0·1을 정하고, 곡선(타원·마름모·원통·둥근 모서리)은 거리로 안티에일리어싱한다. 테두리 = 안쪽으로 굵기(장치 px 정수)만큼의 띠.
// 점선(상태 비트 1): render/dash-pattern.ts 규칙. 변(닻에서 닻까지)마다 정수 개 주기를 월드 px로 맞추고 양 끝을 반 대시로 해
// 모서리에서 두 변의 반 대시가 꺾인 대시 하나로 이어진다(대시 max(4, 3w)·틈 max(3, 2w) 월드 px, 틈만 늘거나 준다).
// 두 층 모두 몸통(덮임 0.5 이상, 칠한 바탕·테두리)만 제 물건 깊이를 쓴다: 칠하지 않은 안쪽은 버려져 아무것도 가리지 않는다(design.md §6.1). 원통은 위 뚜껑 타원의 아래 호도 테두리로 긋는다.
// 메모(모양 5)는 사각형에 접힌 귀퉁이와 그림자를 더한다. 그림자 조각은 가장 먼 깊이로 써서 테이블 아래에 깔린다(그리기 호출은 그대로).
// (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
const FS = `#version 300 es
precision highp float;
${SNAP_CSS_GLSL}${LINE_RULE_CORE_GLSL}
uniform highp vec4 u_view;
uniform highp vec3 u_css;
uniform float u_front;
uniform float u_overview;
in vec2 v_local;
flat in vec2 v_size;
flat in vec4 v_fill;
flat in vec4 v_line;
flat in int v_kind;
flat in int v_flags;
flat in float v_shadow;
flat in vec2 v_dash;
out vec4 o_color;
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdEllipse(vec2 p, vec2 ab) {
  float k1 = length(p / ab);
  float k2 = length(p / (ab * ab));
  return k1 * (k1 - 1.0) / max(k2, 1e-6);
}
float sdRhombus(vec2 p, vec2 b) {
  p = abs(p);
  vec2 q = b - 2.0 * p;
  float h = clamp((q.x * b.x - q.y * b.y) / dot(b, b), -1.0, 1.0);
  float d = length(p - 0.5 * b * vec2(1.0 - h, 1.0 + h));
  return d * sign(p.x * b.y + p.y * b.x - b.x * b.y);
}
${DASH_GLSL}
void main() {
  float z = u_view.z;
  float rx = u_view.w;
  float ry = u_css.z;
  float r = 0.5 * (rx + ry);
  vec2 hs = 0.5 * v_size;
  vec2 p = v_local - hs;
  bool hasLine = v_line.w > 0.0;
  bool overview = u_overview > 0.5;
  // 미니맵 굵기 = 월드 굵기 × 미니맵 배율(장치 px), 아주 가는 선도 보이게 0.75 장치 px 바닥
  float bw = !hasLine ? 0.0 : overview ? max(v_line.w * z * r, 0.75) : deviceWidth(v_line.w, r);
  float cover = 0.0;
  bool border = false;
  gl_FragDepth = gl_FragCoord.z;
  if (v_kind >= 6) {
    // 선 토막(6)·화살촉(7): 거리로 안티에일리어싱한다. 점선은 길 전체(줄인 길)를 변 하나로 보고 양 끝 반 대시로 맞춘다(K30: 꺾은선·곡선도 주기가 이어진다).
    // 이음 끝(토막 길이 밖)은 끝점까지 거리 = 둥근 이음
    float d;
    if (v_kind == 6) {
      float ex = max(max(-v_local.x, v_local.x - v_size.x), 0.0);
      d = (ex > 0.0 ? length(vec2(ex, v_local.y)) : abs(v_local.y)) * z * r - 0.5 * bw;
    } else {
      float k = v_size.y / v_size.x;
      d = max(max(-v_local.x, v_local.x - v_size.x), (abs(v_local.y) - v_local.x * k) / sqrt(1.0 + k * k)) * z * r;
    }
    float lc = clamp(0.5 - d, 0.0, 1.0);
    if (!overview && v_kind == 6 && (v_flags & 1) != 0 && !dashOn(v_dash.y + v_local.x, fitDash(v_dash.x, v_line.w), z * r)) lc = 0.0;
    if (lc <= 0.0) discard;
    // 몸통(덮임 0.5 이상)만 제 깊이, 번짐은 가장 먼 깊이(아무것도 가리지 않는다)
    gl_FragDepth = lc < 0.5 ? 1.0 : gl_FragCoord.z;
    o_color = vec4(v_line.rgb, lc);
    return;
  }
  if (overview) {
    // 미니맵: 모든 모양을 거리로 그린다(선 규칙·점선·그림자·접힌 날개 없음). 테두리 = 안쪽 bw 띠, 가장자리는 안티에일리어싱
    float d;
    float lid = 1e9;
    if (v_kind == 1) {
      float R = min(8.0, 0.5 * min(v_size.x, v_size.y));
      d = (sdBox(p, hs - R) - R) * z * r;
    } else if (v_kind == 2) {
      d = sdEllipse(p, hs) * z * r;
    } else if (v_kind == 3) {
      d = sdRhombus(p, hs) * z * r;
    } else if (v_kind == 4) {
      float b = 0.5 * min(0.15 * v_size.y, 16.0);
      vec2 top = p - vec2(0.0, b - hs.y);
      float dTop = sdEllipse(top, vec2(hs.x, b));
      d = -cylinderDepth(v_size, v_local) * z * r;
      if (top.y > 0.0) lid = abs(dTop) * z * r;
    } else {
      d = sdBox(p, hs) * z * r;
    }
    if (v_kind == 5) {
      // 메모 귀퉁이 잘림은 모양의 일부다
      float fold = min(16.0, 0.15 * min(v_size.x, v_size.y));
      d = max(d, (v_local.x + v_local.y - (v_size.x + v_size.y - fold)) * 0.70710678 * z * r);
    }
    float cov = clamp(0.5 - d, 0.0, 1.0);
    float la = hasLine ? max(cov - clamp(0.5 - d - bw, 0.0, 1.0), clamp(0.5 * bw + 0.5 - lid, 0.0, 1.0) * cov) : 0.0;
    float fa = v_fill.a * (cov - la);
    float oa = la + fa;
    if (oa <= 0.0) discard;
    o_color = vec4((v_line.rgb * la + v_fill.rgb * fa) / oa, oa);
    return;
  }
  // 곧은 사각형 판정(선 규칙): 변까지 장치 px 거리를 판정 격자에 맞춘다
  highp vec2 e = vec2(
    snapCss(min(v_local.x, v_size.x - v_local.x) * z * rx),
    snapCss(min(v_local.y, v_size.y - v_local.y) * z * ry));
  gl_FragDepth = gl_FragCoord.z;
  bool straight = v_kind <= 1 || v_kind == 5;
  if (v_kind == 1) {
    float R = min(8.0, 0.5 * min(v_size.x, v_size.y));
    vec2 k = abs(p) - (hs - R);
    if (k.x > 0.0 && k.y > 0.0) {
      straight = false;
      float d = (length(k) - R) * z * r;
      cover = clamp(0.5 - d, 0.0, 1.0);
      border = hasLine && -d < bw;
    }
  }
  if (straight) {
    cover = min(e.x, e.y) >= 0.0 ? 1.0 : 0.0;
    border = hasLine && (e.x < deviceWidth(v_line.w, rx) || e.y < deviceWidth(v_line.w, ry));
  } else if (v_kind == 2) {
    float d = sdEllipse(p, hs) * z * r;
    cover = clamp(0.5 - d, 0.0, 1.0);
    border = hasLine && -d < bw;
  } else if (v_kind == 3) {
    float d = sdRhombus(p, hs) * z * r;
    cover = clamp(0.5 - d, 0.0, 1.0);
    border = hasLine && -d < bw;
  } else if (v_kind == 4) {
    float lid = min(0.15 * v_size.y, 16.0);
    vec2 ab = vec2(hs.x, 0.5 * lid);
    vec2 top = p - vec2(0.0, 0.5 * lid - hs.y);
    float dTop = sdEllipse(top, ab);
    // 안쪽 깊이는 진짜 경계(옆선·위 호·바닥 앞 호)까지: 바닥 뒤쪽 반 호는 띠가 아니다(dash-pattern.ts cylinderDepth)
    float d = -cylinderDepth(v_size, v_local) * z * r;
    cover = clamp(0.5 - d, 0.0, 1.0);
    border = hasLine && (-d < bw || (top.y > 0.0 && abs(dTop * z * r) < 0.5 * bw));
  }
  if (border && (v_flags & 1) != 0) {
    // 점선: 이 조각이 속한 변의 길이·끝에서 거리(월드 px)로 맞춘 무늬를 본다
    highp vec2 side = outlinePoint(v_kind, v_size, v_local, 0.5 * bw / (z * r));
    if (!dashOn(side.y, fitDash(side.x, v_line.w), z * r)) border = false;
  }
  vec4 c = border ? vec4(v_line.rgb, 1.0) : v_fill;
  float sa = 0.0;
  if (v_kind == 5) {
    // 메모: 오른쪽 아래 귀퉁이를 대각선으로 잘라 내고, 남은 귀퉁이 네모 안 삼각형(접힌 날개)을 바탕보다 어둡게 칠한다
    float fold = min(16.0, 0.15 * min(v_size.x, v_size.y));
    float cut = (v_local.x + v_local.y - (v_size.x + v_size.y - fold)) * 0.70710678;
    cover *= clamp(0.5 - cut * z * r, 0.0, 1.0);
    bool flap = v_local.x > v_size.x - fold && v_local.y > v_size.y - fold;
    if (flap && !border) c = vec4(c.rgb * 0.8, c.a);
    if (v_shadow > 0.0) {
      // 부드러운 그림자: 메모 모양(귀퉁이 잘림 포함)을 오른쪽 1.5·아래 2.5 CSS px 옮겨 4 CSS px로 흐린다
      vec2 q = v_local - vec2(1.5, 2.5) / z;
      float sd = sdBox(q - hs, hs) * z;
      float sc = (q.x + q.y - (v_size.x + v_size.y - fold)) * 0.70710678 * z;
      sa = v_shadow * (1.0 - smoothstep(-1.5, 4.0, max(sd, sc)));
    }
  }
  float a = c.a * cover;
  if (u_front > 0.5) {
    // 앞 층은 깊이를 쓴다: 몸통(덮임 0.5 이상)만 제 물건 깊이로 쓰고, 그림자는 가장 먼 깊이(1)로 써서 뒤에 그리는 테이블이 덮게 한다.
    // gl_FragDepth를 쓰는 셰이더는 모든 길에서 써야 한다(안 쓴 길의 깊이는 정해지지 않는다)
    if (a >= 0.5) {
      gl_FragDepth = gl_FragCoord.z;
      o_color = vec4(c.rgb, a);
      return;
    }
    if (sa <= 0.0) discard;
    gl_FragDepth = 1.0;
    o_color = vec4(0.0, 0.0, 0.0, sa);
    return;
  }
  // 뒤 층: 몸통을 그림자 위에 겹친다(그림자 색은 검정). 깊이도 쓴다(앞 물건 글 가림): 몸통(덮임 0.5 이상)만 제 깊이,
  // 가장자리 번짐·그림자는 가장 먼 깊이라 아무 글도 가리지 않는다(깊이 시험은 ALWAYS라 그리기 차례는 그대로)
  float outA = a + sa * (1.0 - a);
  if (outA <= 0.0) discard;
  gl_FragDepth = a < 0.5 ? 1.0 : gl_FragCoord.z;
  o_color = vec4(c.rgb * a / outA, outA);
}`;

export interface CanvasObjectPipeline {
  /**
   * 장면이 바뀌었으면 두 층 버퍼를 다시 올린다(프레임 업로드 단계).
   * overview가 true면 미니맵용 버퍼(뒤 층 + 앞 층 한 줄)도 올린다(SPEC-CANVAS-001 M5, 미니맵을 쓰지 않으면 만들지 않는다)
   */
  upload(scene: CanvasScene, overview?: boolean): void;
  /** 한 층을 그린다. 그릴 것이 없으면 호출하지 않는다 */
  draw(view: ViewUniforms, front: boolean, count: number): void;
  /** 미니맵: 두 층 물건 상자를 그리기 호출 하나로(깊이 끔, 혼합은 호출한 쪽). 그릴 것이 없으면 호출하지 않는다 */
  drawOverview(view: ViewUniforms): void;
}

export function createCanvasObjectPipeline(gl: WebGL2RenderingContext): CanvasObjectPipeline {
  const info = createProgramInfo(gl, VS, FS, ['u_front', 'u_overview'] as const);
  const layer = (): { buffer: WebGLBuffer; vao: WebGLVertexArrayObject } => {
    const buffer = gl.createBuffer() as WebGLBuffer;
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let k = 0; k < 4; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 4, gl.FLOAT, false, CANVAS_STRIDE * 4, k * 16);
      gl.vertexAttribDivisor(k, 1);
    }
    gl.bindVertexArray(null);
    return { buffer, vao };
  };
  const back = layer();
  const front = layer();
  let uploaded = -1;
  // 미니맵 버퍼: 처음 쓸 때 만든다
  let all: { buffer: WebGLBuffer; vao: WebGLVertexArrayObject } | null = null;
  let allUploaded = -1;
  let allCount = 0;
  return {
    upload(scene, overview = false) {
      if (scene.version !== uploaded) {
        uploaded = scene.version;
        gl.bindBuffer(gl.ARRAY_BUFFER, back.buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          scene.back.subarray(0, scene.backCount * CANVAS_STRIDE),
          gl.DYNAMIC_DRAW,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, front.buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          scene.front.subarray(0, scene.frontCount * CANVAS_STRIDE),
          gl.DYNAMIC_DRAW,
        );
      }
      if (!overview || scene.version === allUploaded) return;
      allUploaded = scene.version;
      all ??= layer();
      const nb = scene.backCount * CANVAS_STRIDE;
      const nf = scene.frontCount * CANVAS_STRIDE;
      allCount = scene.backCount + scene.frontCount;
      gl.bindBuffer(gl.ARRAY_BUFFER, all.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, Math.max(1, nb + nf) * 4, gl.DYNAMIC_DRAW);
      if (nb > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, scene.back.subarray(0, nb));
      if (nf > 0) gl.bufferSubData(gl.ARRAY_BUFFER, nb * 4, scene.front.subarray(0, nf));
    },
    drawOverview(view) {
      if (!all || allCount <= 0) return;
      useWithView(gl, info, view);
      gl.uniform1f(info.uniforms.u_front, 0);
      gl.uniform1f(info.uniforms.u_overview, 1);
      gl.bindVertexArray(all.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, allCount);
      gl.bindVertexArray(null);
    },
    draw(view, isFront, count) {
      if (count <= 0) return;
      useWithView(gl, info, view);
      gl.uniform1f(info.uniforms.u_front, isFront ? 1 : 0);
      gl.uniform1f(info.uniforms.u_overview, 0);
      gl.bindVertexArray((isFront ? front : back).vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.bindVertexArray(null);
    },
  };
}
