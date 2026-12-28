import { describe, expect, it } from 'vitest';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { createRenderer } from '../../src/render/renderer.js';
import { viewRectOf, type ViewRect } from '../../src/render/spatial-index/index.js';
import { fitBounds } from '../../src/render/view.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { createFakeGL, type FakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// M4 성능 조사 2 — 전체 보기 근처 확대·축소 (SPEC-ENGINE-001 AC-ENG-022, progress.md M4 성능 조사).
// 기준 기기 확대·축소 반복의 긴 프레임은 전체 보기 바로 위(멀리 단계, 테이블 수천 개가 화면에 일부만 걸침)에서만 났다.
// 화면이 프레임마다 바뀌어 그리기 목록이 몇 자리씩 밀리면, 자리별 값 비교가 같음/다름이 번갈아 나오는 짧은 구간을
// 수없이 만들고 구간마다 bufferSubData 한 번을 불렀다(고치기 전 측정: 프레임당 최대 4,910회, 필드 버퍼 하나에 최대 2,880회).
// ANGLE/D3D11에서는 호출마다 고정 비용이 크다. 이 파일은 그 비용 요인의 회귀 막이다.
// 시간 대신 일의 양(필드 버퍼별 업로드 호출 수)으로 단언한다.

const W = 1920;
const H = 1065;
/** 측정 페이지 확대·축소 시나리오의 주기(bench/engine-device/src/page.ts zoomScenario) */
const PERIOD = 240;
/** 필드 버퍼 하나가 한 프레임에 부를 수 있는 bufferSubData 상한(upload.ts UPLOAD_SPAN_LIMIT) */
const PER_BUFFER_CALL_LIMIT = 16;
/** 무거운 구간: 주기 시작(전체 보기) 바로 다음 60프레임(s ≈ 0~0.5). 측정 페이지에서 긴 프레임이 난 곳 */
const HEAVY_FRAMES = 60;

/** 전수 검사: 칸 사각형이 화면 사각형과 넓이 있게 겹치는 살아 있는 테이블 */
function bruteVisible(data: RenderData, v: ViewRect): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.tables.count; i++) {
    if (isHidden(data.tables.flags.array[i] as number)) continue;
    const r = data.tables.rect(i);
    if (r.x < v.maxX && r.x + r.w > v.minX && r.y < v.maxY && r.y + r.h > v.minY) out.push(i);
  }
  return out;
}

/** gl.log[from..]에서 버퍼별(bindBuffer로 묶은 버퍼) bufferSubData 호출 수 */
function subDataPerBuffer(gl: FakeGL, from: number): number[] {
  let bound: unknown = null;
  const counts = new Map<unknown, number>();
  for (let k = from; k < gl.log.length; k++) {
    const call = gl.log[k];
    if (call?.name === 'bindBuffer') bound = call.args[1];
    else if (call?.name === 'bufferSubData') counts.set(bound, (counts.get(bound) ?? 0) + 1);
  }
  return [...counts.values()];
}

interface ZoomFrame {
  readonly lod: string | null;
  readonly drawn: number;
  readonly subDataPerBuffer: number[];
  readonly uploadsAfterFirstDraw: number;
  readonly uploadBytes: number;
  readonly matchesBrute: boolean;
}

/** 측정 페이지와 같은 식: 전체 보기 가운데를 고정하고 배율을 전체 보기 ↔ 1 사이에서 로그 비율로 오간다 */
function zoomRun(): ZoomFrame[] {
  const recorder = createGLRecorder();
  const fake = createFakeGL();
  const gl = instrumentGL(fake, recorder);
  const data = createRenderData(benchSchemaWithPositions(10_000));
  const renderer = createRenderer(gl, { data, glyphs: createTestGlyphs(recorder), recorder });
  const fit = fitBounds(data.bounds(), W, H);
  const cx = fit.x + W / 2 / fit.zoom;
  const cy = fit.y + H / 2 / fit.zoom;
  const input = (i: number) => {
    const s = (1 - Math.cos((2 * Math.PI * i) / PERIOD)) / 2;
    const z = Math.exp(Math.log(fit.zoom) * (1 - s));
    return {
      viewport: { x: cx - W / 2 / z, y: cy - H / 2 / z, zoom: z },
      cssWidth: W,
      cssHeight: H,
      pixelRatio: 1,
    };
  };
  renderer.frame(input(0));
  const out: ZoomFrame[] = [];
  for (let i = 1; i <= HEAVY_FRAMES; i++) {
    const from = fake.log.length;
    const frame = input(i);
    const record = renderer.frame(frame);
    if (!record) throw new Error('recorder is not attached');
    const brute = bruteVisible(data, viewRectOf(frame.viewport, W, H));
    out.push({
      lod: record.lod,
      drawn: record.drawnTableIds.length,
      subDataPerBuffer: subDataPerBuffer(fake, from),
      uploadsAfterFirstDraw: record.uploadsAfterFirstDraw,
      uploadBytes: record.uploadBytes,
      matchesBrute:
        record.drawnTableIds.length === brute.length &&
        record.drawnTableIds.every((id, k) => id === data.tables.idAt(brute[k] as number)),
    });
  }
  return out;
}

describe('전체 보기 근처 확대·축소(테이블 1만, 관계 1.2만): 필드 버퍼마다 업로드 호출이 작은 상수 안이다', () => {
  const frames = zoomRun();

  it('측정 구간은 모두 멀리 단계이고, 일부만 화면에 걸친 프레임에서 보이는 테이블이 바뀐다', () => {
    expect(frames).toHaveLength(HEAVY_FRAMES);
    for (const f of frames) expect(f.lod).toBe('far');
    const partial = frames.filter((f) => f.drawn > 0 && f.drawn < 10_000);
    expect(partial.length).toBeGreaterThan(30);
    expect(new Set(partial.map((f) => f.drawn)).size).toBeGreaterThan(30);
  });

  it(`필드 버퍼 하나당 bufferSubData는 프레임마다 ${PER_BUFFER_CALL_LIMIT}회 이하, 첫 그리기 뒤 업로드 0`, () => {
    const worst = Math.max(...frames.flatMap((f) => f.subDataPerBuffer));
    for (const f of frames) expect(f.uploadsAfterFirstDraw).toBe(0);
    expect(worst).toBeLessThanOrEqual(PER_BUFFER_CALL_LIMIT);
  });

  it('그린 테이블은 프레임마다 전수 검사와 정확히 같다(AC-ENG-004)', () => {
    expect(frames.every((f) => f.matchesBrute)).toBe(true);
  });
});
