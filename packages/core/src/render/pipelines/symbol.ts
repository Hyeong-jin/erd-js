// 파이프라인 5: 끝 표시·아이콘 (design.md §3.1). 까마귀발·IDEF1X 점·열쇠·사슬·도킹 노치를 기호 아틀라스 하나(R8 덮임 값)로 그린다.
// 인스턴스는 기호 렌더링 데이터(인스턴스당 값 12개: 사각형 4, UV 4, 색 3, 테이블 칸 번호 1) 버퍼 하나라 그리기 호출은 1회다.
// M9: 표 층 파이프라인이라 붙은 테이블의 깊이로 그린다(노치·아이콘). 끝 기호·덮개·갈림점은 T-093 전까지 "테이블 없음" 칸(깊이 1.0).
// 아틀라스는 처음 프레임의 업로드 단계에서 한 번 올린다(REQ-ENG-002). 테마가 바뀌어도 색은 인스턴스 색이라 다시 올리지 않는다.
import type { SymbolAtlas } from '../edges/symbol-atlas.js';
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
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_uv;
layout(location = 2) in vec3 a_color;
layout(location = 3) in float a_slot;
out vec2 v_uv;
flat out vec3 v_color;
void main() {
  vec2 c = corner();
  v_uv = mix(a_uv.xy, a_uv.zw, c);
  v_color = a_color;
  gl_Position = tableClip(a_rect.xy + c * a_rect.zw, a_slot);
}`;

const FS = `#version 300 es
precision mediump float;
uniform sampler2D u_atlas;
in vec2 v_uv;
flat in vec3 v_color;
out vec4 o_color;
void main() {
  float a = texture(u_atlas, v_uv).r;
  if (a < 0.02) discard;
  o_color = vec4(v_color, a);
}`;

export interface SymbolPipeline {
  /** 아틀라스를 아직 올리지 않았으면 올린다(프레임 시작 업로드 단계) */
  uploadAtlas(): void;
  draw(view: ViewUniforms, count: number): void;
}

/** instances: 기호 필드 버퍼(성분 12: 사각형 4, UV 4, 색 3, 테이블 칸 번호 1) */
export function createSymbolPipeline(
  gl: WebGL2RenderingContext,
  atlas: SymbolAtlas,
  instances: FieldBuffer,
): SymbolPipeline {
  const info = createProgramInfo(gl, VS, FS, ['u_atlas'] as const);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, atlas.size, atlas.size, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  const vao = createFieldVao(gl, [
    { location: 0, buffer: instances, size: 4, offset: 0 },
    { location: 1, buffer: instances, size: 4, offset: 4 },
    { location: 2, buffer: instances, size: 3, offset: 8 },
    { location: 3, buffer: instances, size: 1, offset: 11 },
  ]);
  let uploaded = false;
  return {
    uploadAtlas() {
      if (uploaded) return;
      uploaded = true;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        atlas.size,
        atlas.size,
        gl.RED,
        gl.UNSIGNED_BYTE,
        atlas.pixels,
      );
    },
    draw(view, count) {
      useWithView(gl, info, view);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(info.uniforms.u_atlas, 0);
      drawInstances(gl, vao, count, true);
    },
  };
}
