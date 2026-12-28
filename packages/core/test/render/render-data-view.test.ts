import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import {
  EDGE_STYLE_ACTIVE,
  EDGE_STYLE_DIM,
  SEGMENTS_PER_EDGE,
} from '../../src/render/render-data/edges.js';
import { isHidden } from '../../src/render/render-data/field.js';
import {
  HEADER_HEIGHT,
  ROW_HEIGHT,
  createRenderData,
  type RenderData,
} from '../../src/render/render-data/index.js';
import { ROW_KIND_ACTIVE, ROW_KIND_PK } from '../../src/render/render-data/rows.js';
import { packRgb } from '../../src/render/render-data/tables.js';
import { syncStore } from '../../src/render/store-sync.js';
import { estimateTextWidth, layoutTable } from '../../src/render/table-size.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { computeLineage } from '../../src/render/lineage.js';
import { resolveView } from '../../src/render/view-settings.js';
import { lineageSchema } from '../support/lineage-schema.js';
import { smallSchema } from '../support/render-schema.js';

// 보기 옵션의 렌더링 데이터 반영 (SPEC-ENGINE-001 T-049~T-053, REQ-ENG-017·018).

const rectOf = (rd: RenderData, id: string) => rd.tables.rect(rd.tables.indexOf(id));
const hiddenTable = (rd: RenderData, id: string) =>
  isHidden(rd.tables.flags.array[rd.tables.indexOf(id)] as number);
const edgeBits = (rd: RenderData, id: string): number[] => {
  const s = rd.edges.slotOf(id);
  const out: number[] = [];
  for (let k = 0; k < SEGMENTS_PER_EDGE; k++) {
    const v = rd.edges.style.array[s * SEGMENTS_PER_EDGE + k] as number;
    if (!isHidden(v)) out.push(v);
  }
  return out;
};
const edgeHidden = (rd: RenderData, id: string) => edgeBits(rd, id).length === 0;

const withView = (schema: Schema, view: NonNullable<Schema['view']>): Schema => ({
  ...schema,
  view,
});

describe('내용 맞춤 크기와 접기', () => {
  it('테이블 크기는 엔진의 내용 맞춤 계산(layoutTable)과 같다', () => {
    const rd = createRenderData(smallSchema);
    const member = smallSchema.tables[0];
    if (!member) throw new Error('no table');
    const expected = layoutTable(member, resolveView(smallSchema), estimateTextWidth);
    const r = rectOf(rd, 'member');
    expect([r.w, r.h]).toEqual([expected.width, expected.height]);
    expect(rd.layoutAt(rd.tables.indexOf('member'))?.typeX).toBe(expected.typeX);
  });

  it('글자 폭 함수를 옵션으로 받는다(브라우저는 Canvas2D 진행 폭)', () => {
    const wide = createRenderData(smallSchema, {
      measure: (text, size) => estimateTextWidth(text, size) * 3,
    });
    expect(rectOf(wide, 'orders').w).toBeGreaterThan(
      rectOf(createRenderData(smallSchema), 'orders').w,
    );
  });

  it('접은 테이블은 헤더 + PK 행 높이이고 행 구간도 PK 행만이다. 숨은 컬럼의 도킹은 헤더 가운데', () => {
    const schema: Schema = {
      ...smallSchema,
      tables: smallSchema.tables.map((t) => (t.id === 'orders' ? { ...t, collapsed: true } : t)),
    };
    const rd = createRenderData(schema);
    const i = rd.tables.indexOf('orders');
    expect(rectOf(rd, 'orders').h).toBe(HEADER_HEIGHT + ROW_HEIGHT);
    expect(rd.rows.rangeOf(i)?.length).toBe(1);
    expect(rd.rowColumns(i).map((c) => c.id)).toEqual(['orders.id']);
    const ends = rd.edgeEnds(rd.edges.slotOf('r1'));
    // 같은 행 비켜 그리기는 T-071에서 없앴다(줄기 묶기): 접힌 컬럼 끝은 정확히 헤더 세로 가운데
    expect(ends?.child.y).toBe(rectOf(rd, 'orders').y + HEADER_HEIGHT / 2);
  });

  it('저장소의 접기(updateTable collapsed)는 그 테이블 크기만 바꾼다', () => {
    const store = createStore(smallSchema);
    const rd = createRenderData(store.getSchema());
    syncStore(store, rd, () => undefined);
    const before = rectOf(rd, 'member');
    store.execute({ type: 'updateTable', tableId: 'orders', set: { collapsed: true } });
    expect(rectOf(rd, 'orders').h).toBe(HEADER_HEIGHT + ROW_HEIGHT);
    expect(rectOf(rd, 'member')).toEqual(before);
  });
});

describe('보기 설정 반영', () => {
  it('보기 설정 명령이 오면 이름·항목에 맞춰 모든 테이블 크기를 다시 맞춘다', () => {
    // 컬럼 논리명이 있어야 "둘 다" 보기에 물리명 열이 붙는다
    const named: Schema = {
      ...smallSchema,
      tables: smallSchema.tables.map((t) => ({
        ...t,
        columns: t.columns.map((c) => ({ ...c, logicalName: `${c.physicalName}명` })),
      })),
    };
    const store = createStore(named);
    const rd = createRenderData(store.getSchema());
    syncStore(store, rd, () => undefined);
    const before = rectOf(rd, 'member').w;
    const v = rd.version;
    store.execute({
      type: 'setView',
      view: { names: 'both', notation: 'idef1x', visibleFields: ['type', 'pk', 'nn', 'comment'] },
    });
    expect(rd.view.names).toBe('both');
    expect(rd.view.notation).toBe('idef1x');
    expect(rectOf(rd, 'member').w).toBeGreaterThan(before);
    expect(rd.version).toBeGreaterThan(v);
    store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', visibleFields: [] },
    });
    expect(rectOf(rd, 'member').w).toBeLessThan(before + 1e-9);
  });

  it('주제 영역 필터: 영역 테이블과 그 사이 관계만 그릴 대상, 나머지는 숨김. 경계 상자도 영역만', () => {
    const schema: Schema = {
      ...lineageSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['P', 'C', 'G'] }],
    };
    const store = createStore(schema);
    const rd = createRenderData(store.getSchema());
    syncStore(store, rd, () => undefined);
    const full = rd.bounds();
    store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    expect(['P', 'C', 'G'].map((id) => hiddenTable(rd, id))).toEqual([false, false, false]);
    expect(['D', 'X', 'Y'].map((id) => hiddenTable(rd, id))).toEqual([true, true, true]);
    expect(['PC', 'CG'].map((id) => edgeHidden(rd, id))).toEqual([false, false]);
    expect(['PD', 'XY'].map((id) => edgeHidden(rd, id))).toEqual([true, true]);
    expect(isHidden(rd.edges.farStyle.array[rd.edges.slotOf('PD')] as number)).toBe(true);
    expect(rd.bounds()?.h).toBeLessThan(full?.h ?? 0);
    // 영역 테이블 목록이 바뀌면 다시 맞춘다
    store.execute({
      type: 'updateSubjectArea',
      subjectAreaId: 'sa',
      set: { tableIds: ['P', 'D'] },
    });
    expect(hiddenTable(rd, 'D')).toBe(false);
    expect(hiddenTable(rd, 'C')).toBe(true);
    expect(edgeHidden(rd, 'PD')).toBe(false);
    // 필터를 풀면 모두 다시 보인다
    store.execute({
      type: 'setView',
      view: { names: 'logical', notation: 'ie', visibleFields: [] },
    });
    expect(['D', 'X', 'Y', 'C'].map((id) => hiddenTable(rd, id))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(edgeHidden(rd, 'XY')).toBe(false);
  });

  it('필터로 숨긴 테이블을 옮겨도(드래그 경로) 숨김이 유지된다', () => {
    const rd = createRenderData(
      withView(
        { ...lineageSchema(), subjectAreas: [{ id: 'sa', name: 'a', tableIds: ['P'] }] },
        { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
      ),
    );
    rd.moveTable(rd.tables.indexOf('X'), 5_000, 5_000);
    expect(hiddenTable(rd, 'X')).toBe(true);
  });
});

describe('계보 조명 비트', () => {
  it('계보 관계선은 강조 비트, 나머지는 흐림 비트, 도킹 행은 강조 행 비트. 풀면 모두 원래대로', () => {
    const schema = lineageSchema();
    const rd = createRenderData(schema);
    const v = rd.version;
    expect(rd.setLineage(computeLineage(schema, [{ kind: 'table', id: 'P' }]))).toBe(true);
    expect(rd.version).toBeGreaterThan(v);
    for (const id of ['PC', 'CG', 'PD']) {
      for (const b of edgeBits(rd, id))
        expect(b & (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM)).toBe(EDGE_STYLE_ACTIVE);
    }
    for (const b of edgeBits(rd, 'XY'))
      expect(b & (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM)).toBe(EDGE_STYLE_DIM);
    const s = rd.edges.slotOf('XY');
    expect((rd.edges.farStyle.array[s] as number) & EDGE_STYLE_DIM).toBe(EDGE_STYLE_DIM);
    const p = rd.tables.indexOf('P');
    const start = rd.rows.rangeOf(p)?.start ?? -1;
    expect((rd.rows.kind.array[start] as number) & ROW_KIND_ACTIVE).toBe(ROW_KIND_ACTIVE);
    expect((rd.rows.kind.array[start] as number) & ROW_KIND_PK).toBe(ROW_KIND_PK);
    expect((rd.rows.kind.array[start + 1] as number) & ROW_KIND_ACTIVE).toBe(0);
    // 같은 계보면 바뀐 것이 없다
    expect(rd.setLineage(computeLineage(schema, [{ kind: 'table', id: 'P' }]))).toBe(false);
    // 테이블을 옮겨 관계선을 다시 그려도 비트가 남는다
    rd.moveTable(p, 10, 10);
    for (const b of edgeBits(rd, 'PC')) expect(b & EDGE_STYLE_ACTIVE).toBe(EDGE_STYLE_ACTIVE);
    expect(rd.setLineage(null)).toBe(true);
    for (const id of ['PC', 'CG', 'PD', 'XY']) {
      for (const b of edgeBits(rd, id)) expect(b & (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM)).toBe(0);
    }
    expect((rd.rows.kind.array[start] as number) & ROW_KIND_ACTIVE).toBe(0);
  });
});

describe('테마', () => {
  it('테마를 바꾸면 기본 헤더색 테이블만 새 헤더색이 되고(사용자 색 유지), 판이 오르고 글자를 다시 만든다', () => {
    const rd = createRenderData(smallSchema);
    expect(rd.theme).toBe(LIGHT_THEME);
    const v = rd.version;
    rd.glyphs.finish('k');
    rd.setTheme(DARK_THEME);
    expect(rd.theme).toBe(DARK_THEME);
    expect(rd.version).toBeGreaterThan(v);
    expect(rd.glyphs.stale).toBe(true);
    expect(rd.tables.color.array[rd.tables.indexOf('member')]).toBe(
      packRgb(DARK_THEME.tableHeader),
    );
    expect(rd.tables.color.array[rd.tables.indexOf('orders')]).toBe(packRgb([1, 0, 0]));
  });

  it('옵션으로 처음 테마를 받는다', () => {
    const rd = createRenderData(smallSchema, { theme: DARK_THEME });
    expect(rd.tables.color.array[rd.tables.indexOf('member')]).toBe(
      packRgb(DARK_THEME.tableHeader),
    );
  });
});
