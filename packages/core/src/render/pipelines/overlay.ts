// 파이프라인 7: 선택·보조선·영역 선택 사각형 (design.md §3.1, T-037·T-038).
// 사각형이 몇 개뿐이라(영역 선택 사각형 5 + 보조선 2) 버퍼 대신 유니폼 배열로 넘긴다: 버퍼 업로드가 없어
// 업로드 순서(REQ-ENG-002)와 드래그 부분 갱신 바이트(REQ-ENG-007)에 영향이 없다. 그릴 것이 없으면 호출하지 않는다.
// 모서리를 둥글리지 않고 그림자·흐림도 없다(design-direction.md §7).
import {
  VERTEX_PRELUDE,
  createProgramInfo,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';

/** 한 번에 그리는 오버레이 사각형 상한 */
export const MAX_OVERLAY_RECTS = 16;

/** 오버레이 사각형(월드 좌표, RGBA 0~1) */
export interface OverlayRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: readonly [number, number, number, number];
}

const VS = `${VERTEX_PRELUDE}
uniform vec4 u_rects[${MAX_OVERLAY_RECTS}];
uniform vec4 u_colors[${MAX_OVERLAY_RECTS}];
flat out vec4 v_color;
void main() {
  vec4 r = u_rects[gl_InstanceID];
  v_color = u_colors[gl_InstanceID];
  gl_Position = worldToClip(r.xy + corner() * r.zw);
}`;

const FS = `#version 300 es
precision mediump float;
flat in vec4 v_color;
out vec4 o_color;
void main() { o_color = v_color; }`;

export interface OverlayPipeline {
  draw(view: ViewUniforms, rects: readonly OverlayRect[]): void;
}

export function createOverlayPipeline(gl: WebGL2RenderingContext): OverlayPipeline {
  const info = createProgramInfo(gl, VS, FS, ['u_rects', 'u_colors'] as const);
  // 속성이 없는 VAO(정점은 gl_VertexID·gl_InstanceID로 만든다)
  const vao = gl.createVertexArray() as WebGLVertexArrayObject;
  const rectData = new Float32Array(MAX_OVERLAY_RECTS * 4);
  const colorData = new Float32Array(MAX_OVERLAY_RECTS * 4);
  return {
    draw(view, rects) {
      const n = Math.min(rects.length, MAX_OVERLAY_RECTS);
      if (n === 0) return;
      for (let k = 0; k < n; k++) {
        const r = rects[k] as OverlayRect;
        rectData.set([r.x, r.y, r.w, r.h], k * 4);
        colorData.set(r.color, k * 4);
      }
      useWithView(gl, info, view);
      gl.uniform4fv(info.uniforms.u_rects, rectData);
      gl.uniform4fv(info.uniforms.u_colors, colorData);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindVertexArray(null);
    },
  };
}
