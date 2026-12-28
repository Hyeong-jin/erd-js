// 셰이더 프로그램과 인스턴스 묶음 공통 코드 (SPEC-ENGINE-001 design.md §3.1).
// VAO는 파이프라인마다 한 번 만들어 재사용한다. 동기 조회(getShaderParameter 등)는 초기화 때만 부른다.
import type { FieldBuffer } from './upload.js';

/**
 * 모든 파이프라인 정점 셰이더가 공유하는 머리말: 월드 좌표 → 클립 좌표, 사각형 꼭짓점, 표 층 깊이(M9 design.md §3.1 "깊이의 비트 일치", §3.7).
 * u_rank = 테이블 칸별 쌓기 순위(R32F), u_depthStep = s = 2^−(B_eff−1). tableDepth(slot) = d(r) = 1 − (r + 1) × s, slot < 0은
 * "테이블 없음"(깊이 1.0, 모든 테이블 아래). slot −(2 + m)(canvasSlot(m))은 캔버스 물건 깊이 m × s(SPEC-CANVAS-001 design.md §6.2,
 * render-data/canvas-objects.ts canvasDepths): m은 물건 수의 두 배 안쪽이라 순위 상한 L의 깊이 1 − (L + 1)s보다 훨씬 작다(모든 테이블 위).
 * tableClip은 z = 2d − 1, w = 1이라 원근 나눗셈 뒤 깊이가 d 그대로다.
 * (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
 * invariant gl_Position: 서로 다른 프로그램의 같은 식이 비트 단위로 같은 z를 내게 한다(GLSL ES 3.00 §4.6.1).
 * 표 층 파이프라인(상자·그림자 단계·행·표 층 기호·글리프)은 깊이를 tableClip(공용 깊이 함수)으로만 낸다. 순위 샘플러는 highp
 * (정점 셰이더 sampler2D 기본 정밀도 lowp를 쓰지 않는다, §4.5.4). R32F라 필터링 없이 texelFetch로 읽는다
 * u_view = x, y(화면 왼쪽 위의 월드 좌표), zoom, rx. u_css = 캔버스 CSS 폭, 높이, ry(rx·ry = 드로잉 버퍼 ÷ CSS, SPEC-VIEW-001 §5.1).
 * 숨김 비트(HIDDEN_BIT)가 켜진 인스턴스는 클립 공간 밖(HIDDEN_POSITION)으로 보내 그리지 않는다
 */
export const VERTEX_PRELUDE = `#version 300 es
precision highp float;
invariant gl_Position;
uniform vec4 u_view;
uniform vec3 u_css;
uniform highp sampler2D u_rank;
uniform float u_depthStep;
vec4 worldToClip(vec2 world) {
  vec2 ndc = (world - u_view.xy) * u_view.z / u_css.xy * 2.0 - 1.0;
  return vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
float tableDepth(float slot) {
  if (slot < -1.5) return (-slot - 2.0) * u_depthStep;
  if (slot < 0.0) return 1.0;
  int s = int(slot + 0.5);
  int w = textureSize(u_rank, 0).x;
  float r = texelFetch(u_rank, ivec2(s % w, s / w), 0).r;
  return 1.0 - (r + 1.0) * u_depthStep;
}
vec4 tableClip(vec2 world, float slot) {
  vec4 p = worldToClip(world);
  p.z = 2.0 * tableDepth(slot) - 1.0;
  return p;
}
vec2 corner() { return vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); }
const vec4 HIDDEN_POSITION = vec4(2.0, 2.0, 2.0, 1.0);
bool hidden(uint bits) { return (bits & 0x80000000u) != 0u; }
`;

/** 캔버스 물건 깊이 칸 수 m(canvasDepths)의 테이블 칸 번호 −(2 + m): 깊이 m × s(VERTEX_PRELUDE tableDepth) */
export const canvasSlot = (m: number): number => -(2 + m);

/** 순위 텍스처 유닛(stacking-texture.ts RANK_TEXTURE_UNIT과 같은 값, 순환 import를 피해 여기 둔다) */
export const RANK_UNIT = 7;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type) as WebGLShader;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${info}`);
  }
  return shader;
}

export function compileProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram() as WebGLProgram;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`program link failed: ${info}`);
  }
  return program;
}

/** VAO 속성 하나: 필드 버퍼 하나를 셰이더 속성 위치에 묶는다 */
export interface FieldAttribute {
  /** 셰이더의 layout(location = n) */
  readonly location: number;
  readonly buffer: FieldBuffer;
  /** 값 개수(1~4). 없으면 필드 성분 수 */
  readonly size?: number;
  /** 인스턴스 안 값 위치(여러 값을 한 인스턴스에 담은 필드용). 없으면 0 */
  readonly offset?: number;
}

/**
 * 필드 버퍼들을 인스턴스 속성(나눔수 1)으로 묶은 VAO를 만든다. 파이프라인마다 한 번 만들어 재사용한다(design.md §3.1).
 * Uint32 필드는 정수 속성(vertexAttribIPointer), Float32 필드는 실수 속성으로 묶는다.
 */
export function createFieldVao(
  gl: WebGL2RenderingContext,
  attributes: readonly FieldAttribute[],
): WebGLVertexArrayObject {
  const vao = gl.createVertexArray() as WebGLVertexArrayObject;
  gl.bindVertexArray(vao);
  for (const a of attributes) {
    const field = a.buffer.field;
    const size = a.size ?? field.components;
    const stride = field.components * 4;
    const offset = (a.offset ?? 0) * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, a.buffer.buffer);
    gl.enableVertexAttribArray(a.location);
    if (field.type === 'u32') {
      gl.vertexAttribIPointer(a.location, size, gl.UNSIGNED_INT, stride, offset);
    } else {
      gl.vertexAttribPointer(a.location, size, gl.FLOAT, false, stride, offset);
    }
    gl.vertexAttribDivisor(a.location, 1);
  }
  gl.bindVertexArray(null);
  return vao;
}

/**
 * 사각형(삼각형 띠 4정점) 인스턴스를 count개 그린다. 0이면 그리지 않는다.
 * always면 0개여도 호출한다(인스턴스 0개 호출은 아무것도 그리지 않는 정상 호출). LOD 단계가 정한 파이프라인은
 * 화면 밖 생략으로 보이는 인스턴스가 0이 되어도 호출해, 파이프라인별 그리기 호출 수가 데이터와 무관하게 단계로만 정해지게 한다(AC-ENG-001).
 */
export function drawInstances(
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject,
  count: number,
  always = false,
): void {
  if (count <= 0 && !always) return;
  gl.bindVertexArray(vao);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.max(0, count));
  gl.bindVertexArray(null);
}

export interface ViewUniforms {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** 깊이 간격 s = 2^−(B_eff−1)(M9 design.md §3.7). 없으면 B_eff = 24 */
  readonly depthStep?: number;
  /** 가로·세로 장치 비율(드로잉 버퍼 ÷ CSS, context.ts lineRatios). 없으면 1 */
  readonly rx?: number;
  readonly ry?: number;
}

export interface ProgramInfo<U extends string> {
  readonly program: WebGLProgram;
  /** 초기화 때 한 번 찾아 둔 유니폼 위치 */
  readonly uniforms: Readonly<
    Record<U | 'u_view' | 'u_css' | 'u_rank' | 'u_depthStep', WebGLUniformLocation | null>
  >;
}

/** 프로그램을 만들고 유니폼 위치를 미리 찾는다 */
export function createProgramInfo<U extends string>(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
  uniformNames: readonly U[],
): ProgramInfo<U> {
  const program = compileProgram(gl, vertexSource, fragmentSource);
  const uniforms = {} as Record<
    U | 'u_view' | 'u_css' | 'u_rank' | 'u_depthStep',
    WebGLUniformLocation | null
  >;
  for (const name of ['u_view', 'u_css', 'u_rank', 'u_depthStep', ...uniformNames] as const) {
    uniforms[name as U] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

/** 프로그램을 쓰고 공통 유니폼(u_view, u_css, 표 층이면 순위 텍스처 유닛과 깊이 간격)을 넣는다 */
export function useWithView<U extends string>(
  gl: WebGL2RenderingContext,
  info: ProgramInfo<U>,
  view: ViewUniforms,
): void {
  gl.useProgram(info.program);
  gl.uniform4f(info.uniforms.u_view, view.x, view.y, view.zoom, view.rx ?? 1);
  gl.uniform3f(info.uniforms.u_css, view.cssWidth, view.cssHeight, view.ry ?? 1);
  // 순위 샘플러를 쓰는 프로그램(표 층)만 위치가 있다. 다른 프로그램의 샘플러와 유닛이 겹치지 않게 늘 RANK_UNIT
  if (info.uniforms.u_rank !== null) {
    gl.uniform1i(info.uniforms.u_rank, RANK_UNIT);
    gl.uniform1f(info.uniforms.u_depthStep, view.depthStep ?? 2 ** -23);
  }
}
