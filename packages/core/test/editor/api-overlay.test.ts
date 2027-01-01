import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { describeSelectionText } from '../../src/editor/api-overlay.js';
import type { Schema } from '../../src/model/types.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { HEADER_HEIGHT } from '../../src/render/render-data/rows.js';
import { MAX_DRAW_CALLS } from '../../src/render/renderer.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M6b T-056 공개 API ② (design.md §8.1 "오버레이 지원"·"알림", REQ-ENG-021):
// getNameRect·getHoverInfo·drawOverview(rect | null)·describeSelection, 알림 selectionchange·hover·viewportchange·change.

function mount(schema: Schema = keyboardSchema(), extra: Partial<InternalCreateErdOptions> = {}) {
  const host = createFakeDomHost();
  const recorder = createGLRecorder();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: recorder,
    onInternals: (value) => {
      internals = value;
    },
    ...extra,
  } as InternalCreateErdOptions);
  host.flush();
  // 가까이 단계(배율 1)에서 화면 = 월드 + 50, 캔버스 왼쪽 위 = 클라이언트 (10, 20)
  editor.setViewport({ x: -50, y: -50, zoom: 1 });
  for (let k = 0; k < 3; k++) host.flush();
  const pointer = (type: string, wx: number, wy: number) =>
    host.canvas().send(type, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      shiftKey: false,
      clientX: wx + 50 + 10,
      clientY: wy + 50 + 20,
    });
  return { host, editor, recorder, internals: internals as EditorInternals, pointer };
}

/** 테이블 칸의 역할 role 글리프 중 첫 글자와 끝 글자의 펜 위치(월드). 글리프 사각형 x = 펜 - radius × scale */
function penSpan(internals: EditorInternals, tableId: string, role: string, nth = 0) {
  const data = internals.renderData;
  const { fontPx, radius } = internals.glyphs.rasterizer;
  const r = data.glyphs.rangeOf(data.tables.indexOf(tableId));
  if (!r) throw new Error('no glyphs');
  // 같은 역할의 연속 글자 묶음(nth번째 줄)
  const runs: number[][] = [];
  let last = -2;
  for (let k = r[0]; k < r[0] + r[1]; k++) {
    if (data.glyphs.roleAt(k) !== role) continue;
    if (k !== last + 1) runs.push([]);
    runs[runs.length - 1]?.push(k);
    last = k;
  }
  const run = runs[nth] ?? [];
  const a = data.glyphs.field.array;
  const first = run[0] as number;
  const end = run[run.length - 1] as number;
  const scale = data.glyphs.sizeAt(first) / fontPx;
  const advance = (k: number) =>
    (internals.glyphs.atlas.get(data.glyphs.charAt(k))?.advance ?? 0) * scale;
  return {
    left: (a[first * GLYPH_STRIDE] as number) + radius * scale,
    right: (a[end * GLYPH_STRIDE] as number) + radius * scale + advance(end),
    size: data.glyphs.sizeAt(first),
  };
}

describe('getNameRect', () => {
  it('테이블 헤더 이름의 화면 사각형(캔버스 왼쪽 위 기준 CSS px)이 그린 글자의 펜 범위와 1px 안에서 같다', () => {
    const { editor, internals } = mount();
    const span = penSpan(internals, 'T1', 'header');
    const rect = editor.getNameRect('T1');
    if (!rect) throw new Error('no rect');
    expect(Math.abs(rect.x - (span.left + 50))).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.x + rect.width - (span.right + 50))).toBeLessThanOrEqual(1);
    const t = internals.renderData.tables.rect(internals.renderData.tables.indexOf('T1'));
    // 세로: 헤더 가운데에 글자 크기 높이
    expect(rect.y + rect.height / 2).toBeCloseTo(t.y + HEADER_HEIGHT / 2 + 50, 6);
    expect(rect.height).toBe(span.size);
  });

  it('컬럼 이름(키 표시 뒤)의 사각형도 그린 글자와 1px 안에서 같고, 배율을 따른다', () => {
    const { host, editor, internals } = mount();
    const span = penSpan(internals, 'T1', 'name', 0);
    const rect = editor.getNameRect('c1');
    if (!rect) throw new Error('no rect');
    expect(Math.abs(rect.x - (span.left + 50))).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.x + rect.width - (span.right + 50))).toBeLessThanOrEqual(1);
    editor.setViewport({ x: -50, y: -50, zoom: 2 });
    host.flush();
    const zoomed = editor.getNameRect('c1');
    expect(zoomed?.width).toBeCloseTo(rect.width * 2, 6);
    expect(zoomed?.x).toBeCloseTo((span.left + 50) * 2, 6);
  });

  it('글자를 그리지 않는 경우(멀리 단계, 중간 단계의 컬럼, 모르는 ID·관계)는 null', () => {
    const { editor } = mount();
    expect(editor.getNameRect('nope')).toBeNull();
    expect(editor.getNameRect('r1')).toBeNull();
    editor.setViewport({ x: 0, y: 0, zoom: 0.45 }); // 컬럼 5.4px: 중간 단계
    expect(editor.getNameRect('c1')).toBeNull();
    expect(editor.getNameRect('T1')).not.toBeNull();
    editor.setViewport({ x: 0, y: 0, zoom: 0.2 }); // 멀리 단계
    expect(editor.getNameRect('T1')).toBeNull();
  });
});

describe('getHoverInfo', () => {
  it('컬럼은 설명·타입·NULL 여부, 관계는 이름·부모와 자식 카디널리티·식별 여부를 준다. 테이블·모르는 ID는 null', () => {
    const schema = keyboardSchema();
    const withComment: Schema = {
      ...schema,
      tables: schema.tables.map((t) =>
        t.id === 'T1'
          ? {
              ...t,
              columns: t.columns.map((c) => (c.id === 'c2' ? { ...c, comment: '메모 내용' } : c)),
            }
          : t,
      ),
      relationships: schema.relationships.map((r) =>
        r.id === 'r1' ? { ...r, name: 'fk_t2_t1' } : r,
      ),
    };
    const { editor } = mount(withComment);
    expect(editor.getHoverInfo('c2')).toEqual({
      kind: 'column',
      id: 'c2',
      tableId: 'T1',
      physicalName: 'memo',
      comment: '메모 내용',
      dataType: 'VARCHAR(40)',
      // SPEC-DB-001 design.md §6.3: 대상 지정 안 함이면 표시 글자 = 저장 타입
      displayType: 'VARCHAR(40)',
      nullable: true,
    });
    expect(editor.getHoverInfo('r1')).toMatchObject({
      kind: 'relationship',
      id: 'r1',
      name: 'fk_t2_t1',
      parentTableId: 'T1',
      childTableId: 'T2',
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
      identifying: false,
    });
    expect(editor.getHoverInfo('T1')).toBeNull();
    expect(editor.getHoverInfo('nope')).toBeNull();
  });
});

describe('describeSelection', () => {
  it('테이블 하나: "회원(member) 테이블, 컬럼 12개, 관계 3개" 형식', () => {
    const { editor, internals } = mount();
    expect(editor.describeSelection()).toBe('선택 없음');
    internals.interaction.select([{ kind: 'table', id: 'T1' }]);
    expect(editor.describeSelection()).toBe('주문(t1) 테이블, 컬럼 3개, 관계 2개');
  });

  it('논리명이 없으면 물리명만, 컬럼·관계·그룹·여러 요소도 문장으로', () => {
    const schema: Schema = {
      ...keyboardSchema(),
      groups: [{ id: 'g1', name: '주문 묶음' }],
    };
    const s = {
      ...schema,
      tables: schema.tables.map((t) =>
        t.id === 'T2' ? { ...t, logicalName: undefined, groupId: 'g1' } : t,
      ),
    } as Schema;
    expect(describeSelectionText(s, [{ kind: 'table', id: 'T2' }])).toBe(
      't2 테이블, 컬럼 2개, 관계 1개',
    );
    expect(describeSelectionText(s, [{ kind: 'column', id: 'c2', tableId: 'T1' }])).toBe(
      '주문(t1) 테이블의 memo 컬럼, VARCHAR(40), NULL 허용',
    );
    expect(describeSelectionText(s, [{ kind: 'relationship', id: 'r2' }])).toBe(
      '고객(t3) → 주문(t1) 관계, 비식별',
    );
    expect(describeSelectionText(s, [{ kind: 'group', id: 'g1' }])).toBe(
      '주문 묶음 그룹, 테이블 1개',
    );
    expect(
      describeSelectionText(s, [
        { kind: 'table', id: 'T1' },
        { kind: 'table', id: 'T3' },
        { kind: 'relationship', id: 'r1' },
      ]),
    ).toBe('요소 3개 선택: 테이블 2개, 관계 1개');
  });
});

describe('drawOverview', () => {
  it('사각형을 등록하면 그 뒤 프레임마다 그 scissor 영역에만 축소 그림을 그린다(그리기 호출 1, 상한 안). null이면 멈춘다', () => {
    const { host, editor, recorder } = mount();
    const gl = host.gl;
    const frames = recorder.frames.length;
    editor.drawOverview({ x: 400, y: 250, width: 200, height: 120 });
    host.flush();
    expect(recorder.frames.length).toBe(frames + 1);
    const frame = recorder.frames[recorder.frames.length - 1];
    expect(frame?.drawCallsByPipeline.overview).toBe(1);
    expect(frame?.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    expect(frame?.uploadsAfterFirstDraw).toBe(0);
    // 드로잉 버퍼 640 × 400(DPR 1): scissor 원점은 왼쪽 아래 → y = 400 − (250 + 120)
    expect(gl.calls('scissor').at(-1)?.args).toEqual([400, 30, 200, 120]);
    expect(gl.calls('enable').some((c) => c.args[0] === gl.SCISSOR_TEST)).toBe(true);
    expect(gl.calls('disable').at(-1)?.args[0]).toBe(gl.SCISSOR_TEST);
    // 다음 프레임에도 그린다
    editor.setViewport({ x: -40, y: -50, zoom: 1 });
    host.flush();
    expect(recorder.frames.at(-1)?.drawCallsByPipeline.overview).toBe(1);
    editor.drawOverview(null);
    host.flush();
    expect(recorder.frames.at(-1)?.drawCallsByPipeline.overview).toBeUndefined();
  });

  it('등록하지 않으면 축소 그림 파이프라인은 업로드도 그리기도 하지 않는다(대리 지표 그대로)', () => {
    const { host, editor, recorder } = mount();
    editor.setViewport({ x: -40, y: -50, zoom: 1 });
    host.flush();
    const frame = recorder.frames.at(-1);
    expect(frame?.calls.filter((c) => c.pipeline === 'overview')).toEqual([]);
  });

  // SPEC-UI-001 결정 D1(2026-11-12): 미니맵이 화면 표시 사각형과 누른 점의 월드 좌표를 계산하도록 맞춘 범위를 돌려준다
  it('D1: 등록한 영역 전체에 대응하는 월드 사각형(다이어그램 범위 + 여백 4px 맞춤)을 돌려준다', () => {
    const { editor, internals } = mount();
    const b = internals.renderData.bounds();
    if (!b) throw new Error('no bounds');
    const zoom = Math.min((200 - 8) / b.w, (120 - 8) / b.h);
    const fit = editor.drawOverview({ x: 400, y: 250, width: 200, height: 120 });
    expect(fit).not.toBeNull();
    expect(fit?.x).toBeCloseTo(b.x + b.w / 2 - 100 / zoom, 6);
    expect(fit?.y).toBeCloseTo(b.y + b.h / 2 - 60 / zoom, 6);
    expect(fit?.width).toBeCloseTo(200 / zoom, 6);
    expect(fit?.height).toBeCloseTo(120 / zoom, 6);
    // 영역 가운데 = 다이어그램 가운데, 다이어그램은 영역 안에 들어간다(여백 4px 이상)
    expect((fit?.x ?? 0) + (fit?.width ?? 0) / 2).toBeCloseTo(b.x + b.w / 2, 6);
    expect(b.x - (fit?.x ?? 0)).toBeGreaterThanOrEqual(4 / zoom - 1e-9);
    expect(b.y - (fit?.y ?? 0)).toBeGreaterThanOrEqual(4 / zoom - 1e-9);
  });

  it('D1: 캔버스로 자른 영역은 자른 크기로 맞추고, null·넓이 없음·테이블 없음·해제 뒤는 null', () => {
    const { editor, internals } = mount();
    const b = internals.renderData.bounds();
    if (!b) throw new Error('no bounds');
    // 캔버스 640×400: (600, 380, 100, 100) → 40×20만 남는다
    const zoom = Math.min((40 - 8) / b.w, (20 - 8) / b.h);
    const clipped = editor.drawOverview({ x: 600, y: 380, width: 100, height: 100 });
    expect(clipped?.width).toBeCloseTo(40 / zoom, 6);
    expect(clipped?.height).toBeCloseTo(20 / zoom, 6);
    expect(editor.drawOverview(null)).toBeNull();
    expect(editor.drawOverview({ x: 700, y: 0, width: 50, height: 50 })).toBeNull();
    editor.execute({
      type: 'batch',
      commands: internals.store
        .getSchema()
        .tables.map((t) => ({ type: 'removeTable', tableId: t.id })),
    });
    expect(editor.drawOverview({ x: 0, y: 0, width: 100, height: 100 })).toBeNull();
    editor.release();
    expect(editor.drawOverview({ x: 0, y: 0, width: 100, height: 100 })).toBeNull();
  });

  it('캔버스 밖으로 나간 사각형은 캔버스 안으로 자르고, 넓이가 없으면 그리지 않는다', () => {
    const { host, editor, recorder } = mount();
    editor.drawOverview({ x: 600, y: 380, width: 100, height: 100 });
    host.flush();
    expect(host.gl.calls('scissor').at(-1)?.args).toEqual([600, 0, 40, 20]);
    editor.drawOverview({ x: 700, y: 0, width: 50, height: 50 });
    host.flush();
    expect(recorder.frames.at(-1)?.drawCallsByPipeline.overview).toBeUndefined();
  });
});

describe('알림', () => {
  it('selectionchange: 선택이 바뀔 때마다 한 번, 선택한 요소 ID(선택한 순서)', () => {
    const { editor, internals, pointer } = mount();
    const seen: (readonly string[])[] = [];
    editor.on('selectionchange', (ids) => seen.push(ids));
    const t1 = internals.renderData.tables.rect(internals.renderData.tables.indexOf('T1'));
    pointer('pointerdown', t1.x + 20, t1.y + 10);
    pointer('pointerup', t1.x + 20, t1.y + 10);
    // 같은 곳을 다시 눌러도 선택이 그대로면 알림 없음
    pointer('pointerdown', t1.x + 20, t1.y + 10);
    pointer('pointerup', t1.x + 20, t1.y + 10);
    editor.focusElement('T3');
    editor.execute({ type: 'removeTable', tableId: 'T3' });
    expect(seen).toEqual([['T1'], ['T3'], []]);
  });

  it('hover: 마우스 아래 컬럼·관계가 바뀔 때마다 한 번, 떠나면 null', () => {
    const { host, editor, internals, pointer } = mount();
    const seen: unknown[] = [];
    editor.on('hover', (target) => seen.push(target));
    const t1 = internals.renderData.tables.rect(internals.renderData.tables.indexOf('T1'));
    const rowY = (row: number) => t1.y + 28 + row * 22 + 11;
    pointer('pointermove', t1.x + t1.w / 2, rowY(0));
    pointer('pointermove', t1.x + t1.w / 2 + 3, rowY(0));
    pointer('pointermove', t1.x + t1.w / 2, rowY(1));
    pointer('pointermove', t1.x + t1.w / 2, t1.y + 10); // 헤더: 컬럼·관계 아님
    pointer('pointermove', t1.x + t1.w / 2, rowY(1));
    host.canvas().send('pointerleave', {});
    expect(seen).toEqual([
      { kind: 'column', id: 'c1', tableId: 'T1' },
      { kind: 'column', id: 'c2', tableId: 'T1' },
      null,
      { kind: 'column', id: 'c2', tableId: 'T1' },
      null,
    ]);
  });

  it('viewportchange: 화면 상태가 바뀔 때마다 한 번(같은 값이면 없음), 크기 변화 포함', () => {
    const { host, editor } = mount();
    const seen: unknown[] = [];
    editor.on('viewportchange', (v) => seen.push(v));
    editor.setViewport({ x: 10, y: 20, zoom: 1 });
    editor.setViewport({ x: 10, y: 20, zoom: 1 });
    editor.zoomBy(2);
    host.resize(320, 200);
    expect(seen).toHaveLength(3);
    expect(seen[0]).toEqual({ x: 10, y: 20, zoom: 1 });
    expect(seen[2]).toEqual(editor.getViewport());
  });

  it('change: 명령·실행 취소마다 한 번. 해제 뒤에는 어떤 알림도 없다', () => {
    const { editor } = mount();
    const seen: string[] = [];
    editor.on('change', (e) => seen.push(e.cause));
    editor.on('viewportchange', () => seen.push('viewport'));
    editor.execute({ type: 'updateTable', tableId: 'T1', set: { logicalName: '주문서' } });
    editor.undo();
    editor.release();
    editor.execute({ type: 'updateTable', tableId: 'T1', set: { logicalName: '주문서' } });
    editor.setViewport({ x: 1, y: 2, zoom: 1 });
    expect(seen).toEqual(['command', 'undo']);
  });

  it('끊는 함수를 부르면 더 받지 않고, 모르는 알림 이름은 무시한다', () => {
    const { editor } = mount();
    const seen: unknown[] = [];
    const off = editor.on('viewportchange', (v) => seen.push(v));
    editor.setViewport({ x: 3, y: 3, zoom: 1 });
    off();
    editor.setViewport({ x: 4, y: 4, zoom: 1 });
    expect(seen).toHaveLength(1);
    expect(typeof editor.on('nope' as never, () => undefined)).toBe('function');
  });
});
