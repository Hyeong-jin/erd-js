import { describe, expect, it } from 'vitest';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { moveTables, movedBytesUpperBound } from '../../src/render/move.js';
import { createRenderer } from '../../src/render/renderer.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import {
  DRAG_SUBJECT_ID,
  DRAG_SUBJECT_RELATIONSHIPS,
  withDragSubject,
} from '../support/drag-subject.js';
import { createFakeGL } from '../support/fake-gl.js';
import { smallSchema } from '../support/render-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-015 드래그 부분 갱신 (REQ-ENG-007, AC-ENG-007). 포인터 입력(M2)이 없으므로 렌더링 데이터의 테이블 이동 경로를 직접 구동한다(plan.md M3).

describe('테이블 이동 경로', () => {
  it('옮긴 테이블의 상자·행 위치를 바꾸고, 모델은 바꾸지 않는다', () => {
    const data = createRenderData(smallSchema);
    const before = JSON.stringify(smallSchema);
    const moved = moveTables(data, [{ tableId: 'orders', x: 500, y: 150 }]);
    expect(moved).toBe(1);
    const i = data.tables.indexOf('orders');
    expect(data.tables.rect(i)).toMatchObject({ x: 500, y: 150 });
    const range = data.rows.rangeOf(i);
    expect(data.rows.x.array[range?.start ?? -1]).toBe(500);
    expect(JSON.stringify(smallSchema)).toBe(before);
  });

  it('없는 테이블과 제자리 이동은 세지 않는다', () => {
    const data = createRenderData(smallSchema);
    expect(
      moveTables(data, [
        { tableId: 'none', x: 1, y: 1 },
        { tableId: 'member', x: 0, y: 0 },
      ]),
    ).toBe(0);
  });

  it('업로드 바이트 상한 B = 끌린 테이블(레코드 + 행 + 글리프 + 행 아이콘) + 이웃 범위 관계 수 × (관계선 칸 + 노치 2 + 끝 기호 선 12칸) + 순위 텍스처 몫 (M9 T-094)', () => {
    const data = createRenderData(smallSchema);
    const i = data.tables.indexOf('member');
    // member의 이웃 테이블은 orders(r1). 이웃 범위 = member·orders에 한 끝이 붙은 관계 = r1, self
    expect(data.neighbourRange('member').sort()).toEqual(['r1', 'self']);
    // 상자 28(값 7개: x, y, w, h, 색, 상태 비트, 테이블 칸 번호 — M9 T-088) + 행 2 × 20(값 5개: x, y, w, 종류, 칸 번호)
    // + 행 아이콘(열쇠·사슬 2) 2 × 2 × 48(기호 값 12개)
    // + 관계 2 × (선분 5 × (값 9개 × 4, T-072) + 멀리 20 + 노치 2 × 48 + 끝 기호 선 12칸 × 32(값 8개, T-092·T-093))
    const perRelationship = 5 * 36 + 20 + 2 * 48 + 12 * 32;
    expect(movedBytesUpperBound(data, 'member')).toBe(
      28 + 2 * 20 + 2 * 2 * 48 + 2 * perRelationship,
    );
    // 순위 텍스처 몫(구간 16개 이하): 4 B × 그 조작으로 올린 테이블 수(acceptance.md AC-ENG-007 (2))
    expect(movedBytesUpperBound(data, 'member', 3) - movedBytesUpperBound(data, 'member')).toBe(12);
    expect(movedBytesUpperBound(data, 'none')).toBe(0);
    expect(i).toBeGreaterThanOrEqual(0);
  });

  it('그룹에 든 테이블은 그룹 상자 레코드(24)만큼 상한이 크고, 모르는 테이블의 이웃 범위는 비어 있다', () => {
    const grouped = createRenderData({
      ...smallSchema,
      groups: [{ id: 'g', name: 'g' }],
      tables: smallSchema.tables.map((t) => (t.id === 'member' ? { ...t, groupId: 'g' } : t)),
    });
    const plain = createRenderData(smallSchema);
    expect(movedBytesUpperBound(grouped, 'member') - movedBytesUpperBound(plain, 'member')).toBe(
      24,
    );
    expect(plain.neighbourRange('none')).toEqual([]);
  });
});

interface DragRun {
  bound: number;
  /** 이웃 범위의 관계 수(데이터마다 다르다) */
  neighbours: number;
  /** 프레임마다 렌더링 데이터를 다시 쓴 관계 ID */
  rewritten: string[][];
  /** 이웃 범위(끌린 테이블과 이웃 테이블에 한 끝이 붙은 관계) */
  range: Set<string>;
  frames: FrameRecord[];
}

function dragRun(tableCount: number): DragRun {
  const data = createRenderData(withDragSubject(benchSchemaWithPositions(tableCount)));
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  const i = data.tables.indexOf(DRAG_SUBJECT_ID);
  const start = data.tables.rect(i);
  // 컬럼 수준 확대(배율 1)로 대상 테이블을 화면에 둔다
  const input = {
    viewport: { x: start.x - 100, y: start.y - 100, zoom: 1 },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  };
  renderer.frame(input);
  const frames: FrameRecord[] = [];
  const rewritten: string[][] = [];
  data.drainRewritten();
  for (let f = 1; f <= 30; f++) {
    moveTables(data, [{ tableId: DRAG_SUBJECT_ID, x: start.x + f * 7, y: start.y + f * 3 }]);
    rewritten.push(data.drainRewritten());
    const frame = renderer.frame(input);
    if (frame) frames.push(frame);
  }
  const range = data.neighbourRange(DRAG_SUBJECT_ID);
  return {
    bound: movedBytesUpperBound(data, DRAG_SUBJECT_ID),
    neighbours: range.length,
    rewritten,
    range: new Set(range),
    frames,
  };
}

describe('AC-ENG-007: 드래그 부분 갱신', () => {
  const small = dragRun(1_000);
  const large = dragRun(10_000);

  it('대상 테이블에는 관계 5개가 붙어 있다', () => {
    const data = createRenderData(withDragSubject(benchSchemaWithPositions(1_000)));
    expect(data.relationshipsOfTable(DRAG_SUBJECT_ID)).toHaveLength(DRAG_SUBJECT_RELATIONSHIPS);
  });

  it('(2) 30프레임 모두 업로드 바이트가 그 데이터의 상한 B(끌린 테이블 1개 + 이웃 범위 관계) 이하', () => {
    expect(small.frames).toHaveLength(30);
    expect(large.frames).toHaveLength(30);
    for (const [run, frame] of [
      ...small.frames.map((f) => [small, f] as const),
      ...large.frames.map((f) => [large, f] as const),
    ]) {
      expect(frame.uploadBytes).toBeGreaterThan(0);
      expect(frame.uploadBytes).toBeLessThanOrEqual(run.bound);
      expect(frame.uploadsAfterFirstDraw).toBe(0);
      // 부분 업로드만: 버퍼 전체를 다시 올리는 bufferData가 없다
      expect(frame.calls.filter((c) => c.name === 'bufferData')).toHaveLength(0);
    }
  });

  it('(1) 프레임마다 다시 쓴 관계는 모두 이웃 범위 안이고, 끌린 테이블의 관계 5개는 매 프레임 다시 쓰인다', () => {
    for (const run of [small, large]) {
      expect(run.rewritten).toHaveLength(30);
      for (const ids of run.rewritten) {
        for (const id of ids) expect(run.range.has(id), id).toBe(true);
        const own = ids.filter((id) => id.startsWith(`${DRAG_SUBJECT_ID}.rel_`));
        expect(own).toHaveLength(DRAG_SUBJECT_RELATIONSHIPS);
      }
    }
  });

  it('(3) B에는 테이블 전체 수가 들어가지 않는다: 두 데이터의 B 차이는 이웃 범위 관계 수 차이 × 관계 하나 몫뿐이다', () => {
    // 선분 5칸 + 멀리 선분 + 노치 2(48 B) + 끝 기호 선 12칸(32 B) (M9 T-094)
    const perRelationship = 5 * 36 + 20 + 2 * 48 + 12 * 32;
    expect(large.bound - small.bound).toBe((large.neighbours - small.neighbours) * perRelationship);
  });
});
