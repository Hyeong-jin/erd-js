// 파이프라인 6: 글리프 — SDF 글리프 아틀라스(design.md §3.1·§4, M4 T-030).
// 아틀라스 페이지(2048² R8, 상한 4장)를 텍스처 유닛 4개에 묶고, 인스턴스의 페이지 번호로 고른다.
// 그래서 페이지 수와 무관하게 그리기 호출은 1회다(글리프 호출 수 ≤ 페이지 상한 4, AC-ENG-001).
// 셰이더는 SDF 값 0.75(sdf.ts 경계 255 × (1 − 0.25))를 테두리로 보고, 화면 1px 폭으로 부드럽게 자른다(fwidth 대신
// 인스턴스 크기와 배율로 계산 — 페이지 선택 분기 안에서 미분을 쓰지 않으려고).
// 인스턴스는 렌더링 데이터의 글리프 필드(인스턴스당 값 13개, render-data/glyphs.ts) 버퍼 하나다. M9: 그 테이블의 깊이로 그린다.
import type { GlyphAtlas } from '../glyph-atlas/atlas.js';
import { SDF_CUTOFF } from '../glyph-atlas/sdf.js';
import {
  VERTEX_PRELUDE,
  createFieldVao,
  createProgramInfo,
  drawInstances,
  useWithView,
  type ViewUniforms,
} from '../gl-program.js';
import type { FieldBuffer } from '../upload.js';

const PAGE_UNITS = 4;

/**
 * 컬럼 꾸밈 굵게의 SDF 경계값(SPEC-STYLE-001 design.md §6.2, 위험 R6). 보통 글자 경계 0.75보다 낮춰 획을 바깥으로 약 0.8 래스터 px 넓힌다.
 * 0.62~0.68 사이에서 실제 앱(한글·영문)을 보고 정한다
 */
export const BOLD_EDGE = 0.65;
/** 기울임: 사각형 높이당 가로 기울기(약 11°). 위 끝은 오른쪽, 아래 끝은 왼쪽으로 높이 × 0.1씩 */
export const ITALIC_SLANT = 0.2;

// 정점 셰이더. v_soft = 화면 1px에 해당하는 SDF 값 변화의 절반: (텍셀/화면px) ÷ radius ÷ 2
// a_colorPage.a = 쪽 번호(0~3) + 4 × 꾸밈 플래그(1 굵게, 2 기울임, 4 선, render-data/glyphs.ts). 아래 두 비트가 쪽, 위가 플래그다.
// 기울임은 꼭짓점을 (0.5 − c.y) × 높이 × ITALIC_SLANT만큼 옮긴다. 선(밑줄·취소선)은 두께를 화면 1px 밑으로 줄이지 않는다
// (셰이더 문자열은 번들에 그대로 들어가므로 설명은 여기 둔다)
// @MX:WARN: [AUTO] 쪽 번호와 꾸밈 플래그를 float 하나(a_colorPage.a)에 싣는다(SPEC-STYLE-001 DS6, 위험 R9)
// @MX:REASON: 값이 0~19의 작은 정수라 float로 정확하지만, 쪽 상한(4장)이나 플래그 비트를 늘리면 두 값이 겹친다 — 늘릴 때는 나눔 자리(& 3, >> 2)와 instances.ts 싣기를 함께 고친다
const VS = `${VERTEX_PRELUDE}
uniform float u_pageSize;
uniform float u_radius;
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_uv;
layout(location = 2) in vec4 a_colorPage;
layout(location = 3) in float a_slot;
out vec2 v_uv;
flat out vec3 v_color;
flat out int v_page;
flat out int v_flags;
flat out float v_soft;
void main() {
  vec2 c = corner();
  v_uv = mix(a_uv.xy, a_uv.zw, c);
  v_color = a_colorPage.rgb;
  int pf = int(a_colorPage.a + 0.5);
  v_page = pf & 3;
  v_flags = pf >> 2;
  vec2 size = a_rect.zw;
  if ((v_flags & 4) != 0) size.y = max(size.y, 1.0 / u_view.z);
  float texelsPerPx = (a_uv.z - a_uv.x) * u_pageSize / max(a_rect.z * u_view.z, 1e-6);
  v_soft = 0.5 * texelsPerPx / u_radius;
  vec2 p = a_rect.xy + c * size;
  if ((v_flags & 2) != 0) p.x += (0.5 - c.y) * size.y * ${ITALIC_SLANT.toFixed(2)};
  gl_Position = tableClip(p, a_slot);
}`;

const FS = `#version 300 es
precision mediump float;
uniform sampler2D u_page0;
uniform sampler2D u_page1;
uniform sampler2D u_page2;
uniform sampler2D u_page3;
in vec2 v_uv;
flat in vec3 v_color;
flat in int v_page;
flat in int v_flags;
flat in float v_soft;
out vec4 o_color;
void main() {
  if ((v_flags & 4) != 0) {
    o_color = vec4(v_color, 1.0);
    return;
  }
  float d;
  if (v_page == 0) d = textureLod(u_page0, v_uv, 0.0).r;
  else if (v_page == 1) d = textureLod(u_page1, v_uv, 0.0).r;
  else if (v_page == 2) d = textureLod(u_page2, v_uv, 0.0).r;
  else d = textureLod(u_page3, v_uv, 0.0).r;
  float edge = (v_flags & 1) != 0 ? ${BOLD_EDGE.toFixed(2)} : ${(1 - SDF_CUTOFF).toFixed(2)};
  float a = smoothstep(edge - v_soft, edge + v_soft, d);
  if (a < 0.01) discard;
  o_color = vec4(v_color, a);
}`;

export interface GlyphPipeline {
  /** 아틀라스의 새 페이지 텍스처를 만들고 새 글자 픽셀을 올린다(프레임 시작 업로드 단계) */
  uploadAtlas(atlas: GlyphAtlas): void;
  draw(view: ViewUniforms, count: number): void;
  /** 캔버스 뒤 층 물건 글(SPEC-CANVAS-001 design.md §6.2): 같은 아틀라스 페이지, 다른 인스턴스 버퍼. 선 층 첫머리(깊이 끔)에 부른다 */
  drawBack(view: ViewUniforms, count: number): void;
}

/**
 * instances: 글리프 필드 버퍼(성분 13: 사각형 4, UV 4, 색 3, 페이지 1, 테이블 칸 번호 1). radius: SDF 거리 반경(래스터 px).
 * back: 캔버스 뒤 층 글의 같은 모양 버퍼(없으면 drawBack은 아무것도 하지 않는다)
 */
export function createGlyphPipeline(
  gl: WebGL2RenderingContext,
  pageSize: number,
  radius: number,
  instances: FieldBuffer,
  back?: FieldBuffer,
): GlyphPipeline {
  const info = createProgramInfo(gl, VS, FS, [
    'u_page0',
    'u_page1',
    'u_page2',
    'u_page3',
    'u_pageSize',
    'u_radius',
  ] as const);
  const samplers = [
    info.uniforms.u_page0,
    info.uniforms.u_page1,
    info.uniforms.u_page2,
    info.uniforms.u_page3,
  ];
  const createPage = (): WebGLTexture => {
    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, pageSize, pageSize, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    return texture;
  };
  // 첫 페이지는 초기화 때 만든다(프레임 밖). 둘째 페이지부터는 아틀라스가 열 때 업로드 단계에서 만든다
  const pages: WebGLTexture[] = [createPage()];
  const vaoOf = (buffer: FieldBuffer): WebGLVertexArrayObject =>
    createFieldVao(gl, [
      { location: 0, buffer, size: 4, offset: 0 },
      { location: 1, buffer, size: 4, offset: 4 },
      { location: 2, buffer, size: 4, offset: 8 },
      { location: 3, buffer, size: 1, offset: 12 },
    ]);
  const vao = vaoOf(instances);
  const backVao = back ? vaoOf(back) : null;
  const bindPages = (view: ViewUniforms): void => {
    useWithView(gl, info, view);
    gl.uniform1f(info.uniforms.u_pageSize, pageSize);
    gl.uniform1f(info.uniforms.u_radius, radius);
    for (let unit = 0; unit < PAGE_UNITS; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      // 아직 열지 않은 페이지 유닛에는 첫 페이지를 묶어 둔다(인스턴스가 그 페이지를 가리키지 않는다)
      gl.bindTexture(gl.TEXTURE_2D, (pages[unit] ?? pages[0]) as WebGLTexture);
      gl.uniform1i(samplers[unit] as WebGLUniformLocation | null, unit);
    }
  };
  return {
    uploadAtlas(atlas) {
      while (pages.length < Math.min(atlas.pageCount, PAGE_UNITS)) pages.push(createPage());
      const uploads = atlas.takeUploads();
      if (uploads.length === 0) return;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let bound = -1;
      for (const u of uploads) {
        if (u.page !== bound) {
          gl.bindTexture(gl.TEXTURE_2D, pages[u.page] as WebGLTexture);
          bound = u.page;
        }
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          u.x,
          u.y,
          u.width,
          u.height,
          gl.RED,
          gl.UNSIGNED_BYTE,
          u.data,
        );
      }
    },
    draw(view, count) {
      bindPages(view);
      drawInstances(gl, vao, count);
    },
    drawBack(view, count) {
      if (!backVao || count <= 0) return;
      bindPages(view);
      drawInstances(gl, backVao, count);
    },
  };
}
