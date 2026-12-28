// SPEC-AREA-001 M3 바깥 관계 표시와 그리기 예산(REQ-AREA-012, design.md §5.1·§5.2).
// 가짜 GL + 계측 래퍼(FrameRecord.drawCalls)로 탭 프레임과 "전체" 탭 프레임을 견준다(test/render/renderer.test.ts와 같은 방법).
// 표시 글자는 테이블 글리프 구간 안의 'label' 역할 글자로 읽는다(관계 라벨은 테이블 칸 -1이라 섞이지 않는다).
import { describe, expect, it } from 'vitest';
import { createStore, setActiveSubjectArea } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import {
  createGLRecorder,
  instrumentGL,
  type FrameRecord,
} from '../../src/render/instrumentation.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { MAX_DRAW_CALLS, createRenderer } from '../../src/render/renderer.js';
import { syncStore } from '../../src/render/store-sync.js';
import { a0, a0Self, a0Worst } from '../support/area-schema.js';
import { createFakeGL } from '../support/fake-gl.js';
import { createTestGlyphs } from '../support/glyph-system.js';

/** 탭(활성 주제 영역)으로 연 스키마. 그림자는 끈다(이 시험은 그림자 단계를 세지 않는다) */
const inTab = (s: Schema, area: string | undefined = 'a1'): Schema => ({
  ...s,
  view: {
    names: 'logical',
    notation: 'ie',
    tableShadow: false,
    ...(area === undefined ? {} : { subjectAreaId: area }),
  },
});

function setup(schema: Schema) {
  const store = createStore(schema);
  const data = createRenderData(store.getSchema());
  syncStore(store, data, () => undefined);
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  const draw = (): FrameRecord => {
    const frame = renderer.frame({
      viewport: { x: -20, y: -20, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    });
    if (!frame) throw new Error('recorder is not attached');
    return frame;
  };
  return { store, data, draw };
}

/** 테이블 글리프 구간의 표시 글자(공백 뺌). 표시가 없으면 '' */
function markerText(data: RenderData, tableId: string): string {
  const range = data.glyphs.rangeOf(data.tables.indexOf(tableId));
  if (!range) return '';
  let text = '';
  for (let k = range[0]; k < range[0] + range[1]; k++) {
    if (data.glyphs.blankAt(k) || data.glyphs.roleAt(k) !== 'label') continue;
    text += data.glyphs.charAt(k);
  }
  return text.replace(/\s/g, '');
}

describe('AC-AREA-012 바깥 관계 표시와 그리기 예산', () => {
  it('(3) 표시가 있는 탭 a1 프레임의 drawCalls ≤ 12이고 "전체" 탭 프레임과 같다', () => {
    const { store, data, draw } = setup(inTab(a0()));
    const tab = draw();
    // 탭 프레임에는 표시 글자가 있다(표시는 이미 있는 글자 호출의 인스턴스)
    expect(markerText(data, 'orders')).toBe('바깥관계2');
    expect(markerText(data, 'order_item')).toBe('바깥관계1');
    expect(setActiveSubjectArea(store, undefined)).not.toBeNull();
    const all = draw();
    expect(markerText(data, 'orders')).toBe('');
    expect(tab.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    expect(tab.drawCalls).toBe(all.drawCalls);
    expect(tab.drawCallsByPipeline).toEqual(all.drawCallsByPipeline);
  });

  it('관계를 더하거나 지우면 소속 쪽 끝이 부모여도 표시 글자가 다시 만들어진다', () => {
    const { store, data, draw } = setup(inTab(a0()));
    draw();
    const r = store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'orders',
        childTableId: 'product',
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    expect(r.ok).toBe(true);
    draw();
    expect(markerText(data, 'orders')).toBe('바깥관계3');
    store.undo();
    draw();
    expect(markerText(data, 'orders')).toBe('바깥관계2');
  });

  it('(5) A0s에서 a1에 coupon을 넣으면 orders 표시는 "바깥 관계 1"(r1만), coupon에는 표시가 없다', () => {
    const s = inTab(a0Self());
    const a1 = s.subjectAreas.find((a) => a.id === 'a1');
    if (!a1) throw new Error('no a1');
    a1.tableIds = [...a1.tableIds, 'coupon'];
    const { data, draw } = setup(s);
    draw();
    expect(markerText(data, 'orders')).toBe('바깥관계1');
    expect(markerText(data, 'coupon')).toBe('');
    expect(data.outsideMarker('coupon')).toBeNull();
    expect(data.outsideMarker('orders')?.text).toBe('바깥 관계 1');
  });
});

// SPEC-AREA-001 M6 AC-AREA-024 가장 무거운 프레임(A0w = A0 + 바깥 관계가 있는 a1 소속 30개 + 접힌 그룹 g1{w0, w1}, 탭 a1).
// 키보드 관계 초점 고리는 GL이 아니라 겹침 사각형(DOM)이라 이 단위 프레임에 들지 않는다 — 그 상태의 drawCalls·overlayRects는
// e2e/area-layout.spec.ts "AC-AREA-024 겹침 사각형"이 실제 브라우저에서 함께 잰다
describe('AC-AREA-024 그리기 호출', () => {
  it('가장 무거운 프레임(소속 30개 바깥 관계 표시·접힌 그룹·탭 a1)의 drawCalls ≤ 12', () => {
    const { data, draw } = setup(inTab(a0Worst()));
    const frame = draw();
    // 무거운 조건이 실제로 켜져 있다: 소속 30개의 표시, 접힌 그룹, 탭 a1의 바깥 관계 표시(orders)
    for (let i = 2; i < 30; i++) expect(markerText(data, `w${i}`)).toBe('바깥관계1');
    expect(data.outsideMarker('orders')?.text).toBe('바깥 관계 2');
    expect([data.collapsedGroupOf('w0'), data.collapsedGroupOf('w1')]).toEqual(['g1', 'g1']);
    expect(frame.drawCalls).toBeGreaterThan(0);
    expect(frame.drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
  });
});
