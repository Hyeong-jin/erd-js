// 순위 텍스처 (SPEC-ENGINE-001 T-088, design.md §2 "순위 텍스처"·구간 묶기, §3.7, REQ-ENG-002·011).
// 테이블 칸마다 쌓기 순위 하나(R32F, 4 B)를 담는 2D 텍스처(너비 W 고정, 칸 번호 slot → (slot % W, slot / W)).
// 정점 셰이더가 texelFetch로 읽는다(필터링 없음, gl-program.ts VERTEX_PRELUDE). 프레임 시작 일괄 업로드에서 바뀐 칸만 texSubImage2D로 올린다.
// 구간(칸 번호가 이어진 바뀐 칸, 텍스처 행 경계에서 끊음)이 16개를 넘으면 가장 넓은 틈 15개만 남기고 묶고, 묶은 구간이 행 경계를 넘으면
// 걸친 행 전체(너비 W)를 사각형 하나로 올린다. 처음·텍스처를 키울 때·순위 압축·컨텍스트 복원(새 렌더러)은 전체를 올린다.
import { RANK_UNIT } from './gl-program.js';
import type { GLRecorder } from './instrumentation.js';
import { RANK_NONE, type Stacking } from './stacking.js';
import { UPLOAD_SPAN_LIMIT } from './upload.js';

/** 텍스처 너비 W(MAX_TEXTURE_SIZE 이하의 고정값, WebGL2 최소 보장 2048) */
export const RANK_TEXTURE_WIDTH = 256;
/** 순위 텍스처를 묶는 텍스처 유닛. 글리프 페이지(0~3)·기호 아틀라스(0)와 겹치지 않는다(셰이더 쪽 gl-program.ts RANK_UNIT) */
export const RANK_TEXTURE_UNIT = RANK_UNIT;

export interface RankRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * 바뀐 칸(오름차순, 중복 없음)을 올릴 사각형으로 바꾼다(design.md §2 구간 묶기). 구간이 limit개 이하면 묶지 않는다.
 * 넘으면 가장 넓은 틈 (limit − 1)개만 남기고(넓이가 같으면 앞의 틈) 나머지 틈을 메운다. 묶은 구간이 행 경계를 넘으면 걸친 행 전체
 */
export function rankUploadRects(
  slots: readonly number[],
  width: number,
  limit = UPLOAD_SPAN_LIMIT,
): RankRect[] {
  // 1. 칸 번호가 이어진 구간, 행 경계에서 끊음 [start, end)
  const spans: [number, number][] = [];
  for (const s of slots) {
    const last = spans[spans.length - 1];
    if (last && last[1] === s && s % width !== 0) last[1] = s + 1;
    else spans.push([s, s + 1]);
  }
  // 2. 넘치면 가장 넓은 틈 (limit − 1)개만 남긴다
  let merged = spans;
  if (spans.length > limit) {
    const gaps = spans
      .slice(0, -1)
      .map((sp, k) => ({ k, gap: (spans[k + 1] as [number, number])[0] - sp[1] }));
    gaps.sort((a, b) => b.gap - a.gap || a.k - b.k);
    const keep = new Set(gaps.slice(0, Math.max(0, limit - 1)).map((g) => g.k));
    merged = [];
    let from = (spans[0] as [number, number])[0];
    for (let k = 0; k < spans.length; k++) {
      if (k === spans.length - 1 || keep.has(k)) {
        merged.push([from, (spans[k] as [number, number])[1]]);
        if (k + 1 < spans.length) from = (spans[k + 1] as [number, number])[0];
      }
    }
  }
  // 3. 사각형: 한 행 안이면 그 구간, 행 경계를 넘으면 걸친 행 전체
  return merged.map(([start, end]) => {
    const r0 = Math.floor(start / width);
    const r1 = Math.floor((end - 1) / width);
    return r0 === r1
      ? { x: start % width, y: r0, width: end - start, height: 1 }
      : { x: 0, y: r0, width, height: r1 - r0 + 1 };
  });
}

export interface RankTexture {
  readonly width: number;
  /** 지금 텍스처 높이(행 수) */
  readonly height: number;
  /** 바뀐 순위를 올린다(프레임 시작 업로드 단계 전용). slots = 테이블 칸 수(지운 칸 포함) */
  upload(stacking: Stacking, slots: number): void;
  /** 정점 셰이더가 읽도록 RANK_TEXTURE_UNIT에 묶는다 */
  bind(): void;
}

export interface RankTextureOptions {
  /** 텍스처 너비. 기본 RANK_TEXTURE_WIDTH. 시험이 작게 둔다 */
  readonly width?: number;
  /** 올린 칸별 값을 계측 기록에 남긴다(AC-ENG-011) */
  readonly recorder?: GLRecorder | undefined;
}

// @MX:WARN: [AUTO] upload는 프레임 시작 업로드 단계에서만 부른다 — 첫 그리기 호출 뒤의 texSubImage2D는 REQ-ENG-002를 깬다
// @MX:REASON: AC-ENG-002 계측 uploadsAfterFirstDraw가 0이어야 한다. 렌더러는 그리기 단계 전에 upload, 그리기 단계에서 bind만 부른다
export function createRankTexture(
  gl: WebGL2RenderingContext,
  options: RankTextureOptions = {},
): RankTexture {
  const width = options.width ?? RANK_TEXTURE_WIDTH;
  const { recorder } = options;
  const texture = gl.createTexture() as WebGLTexture;
  let height = 0;
  let texels = new Float32Array(0);

  const allocate = (rows: number): void => {
    height = rows;
    const next = new Float32Array(width * rows).fill(RANK_NONE);
    next.set(texels.subarray(0, Math.min(texels.length, next.length)));
    texels = next;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  return {
    width,
    get height() {
      return height;
    },
    upload(stacking, slots) {
      // 계측 기록에서 순위 텍스처 업로드는 파이프라인 이름 'rank'로 따로 센다(design.md §9.1)
      recorder?.setPipeline('rank');
      const taken = stacking.takeChanges();
      const changed = taken.slots;
      let full = taken.full;
      const rows = Math.max(1, Math.ceil(slots / width));
      if (rows > height) {
        let next = Math.max(1, height);
        while (next < rows) next *= 2;
        allocate(next);
        full = true;
      }
      if (full) {
        for (let s = 0; s < texels.length; s++) texels[s] = stacking.rankOf(s);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, texels);
        if (recorder) {
          for (let s = 0; s < slots; s++) {
            const r = texels[s] as number;
            if (r !== RANK_NONE) recorder.recordRankUpload(s, r);
          }
        }
        return;
      }
      if (changed.length === 0) return;
      for (const s of changed) texels[s] = stacking.rankOf(s);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (const r of rankUploadRects(changed, width)) {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          r.x,
          r.y,
          r.width,
          r.height,
          gl.RED,
          gl.FLOAT,
          texels,
          r.y * width + r.x,
        );
      }
      if (recorder) for (const s of changed) recorder.recordRankUpload(s, texels[s] as number);
    },
    bind() {
      gl.activeTexture(gl.TEXTURE0 + RANK_TEXTURE_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(gl.TEXTURE0);
    },
  };
}
