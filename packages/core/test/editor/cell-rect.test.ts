import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { CellField, CellRect } from '../../src/editor/types.js';
import type { Column, Schema } from '../../src/model/types.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

// SPEC-UI-003 AC-TED-009 (2): getCellRect·getElementRect. 칸은 행 띠를 빈틈없이 나누고, 가상 칸은 행 오른쪽 끝 16px 밖이다.

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Column> = {},
): Column => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

const s0 = (): Schema => ({
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        col('member', 'member_id', 'INT', { primaryKey: true }),
        col('member', 'email', 'VARCHAR', { length: 255, comment: '로그인 이메일' }),
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      logicalName: '주문',
      position: { x: 400, y: 0 },
      columns: [
        col('orders', 'order_id', 'INT', { primaryKey: true }),
        col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true, comment: '메모' }),
        col('orders', 'member_id', 'INT'),
      ],
    },
  ],
  relationships: [
    {
      id: 'r1',
      parentTableId: 'member',
      parentColumnIds: ['member.member_id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
});

function mount(readOnly = false) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: s0(),
    readOnly,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  editor.setViewport({ x: -40, y: -60, zoom: 1 });
  host.flush();
  return { editor, internals: internals as EditorInternals };
}

const REAL: readonly CellField[] = ['key', 'name', 'type', 'nn', 'comment'];

describe('AC-TED-009 (2) getCellRect·getElementRect', () => {
  it('진짜 칸 다섯이 행 띠를 빈틈없이 나누고 높이는 행 높이다', () => {
    const { editor, internals } = mount();
    const band = editor.getElementRect('member.email');
    expect(band).not.toBeNull();
    const rects = REAL.map((f) => editor.getCellRect('member.email', f) as CellRect);
    for (const r of rects) {
      expect(r.virtual).toBe(false);
      expect(r.height).toBe(ROW_HEIGHT);
      expect(r.y).toBe(band?.y);
    }
    expect(rects[0]?.x).toBe(band?.x);
    for (let k = 0; k + 1 < rects.length; k++) {
      const a = rects[k] as CellRect;
      const b = rects[k + 1] as CellRect;
      expect(a.x + a.width).toBe(b.x);
    }
    const last = rects[rects.length - 1] as CellRect;
    expect(last.x + last.width).toBeCloseTo((band?.x ?? 0) + (band?.width ?? 0), 2);
    // type.x = 타입 칸의 그림 시작
    const data = internals.renderData;
    const i = data.tables.indexOf('member');
    const layout = data.layoutAt(i);
    const typeCell = layout?.cells.find((c) => c.kind === 'type');
    const type = rects[2] as CellRect;
    expect(type.x).toBeCloseTo(data.tables.rect(i).x + (typeCell?.start ?? NaN) + 40, 2);
  });

  it('가상 default: 행 오른쪽 끝 + 16, 폭 120, 높이 24, 세로 가운데 = 행 가운데', () => {
    const { editor } = mount();
    const band = editor.getElementRect('member.email');
    const r = editor.getCellRect('member.email', 'default') as CellRect;
    expect(r.virtual).toBe(true);
    expect(r.x).toBeCloseTo((band?.x ?? 0) + (band?.width ?? 0) + 16, 2);
    expect(r.width).toBe(120);
    expect(r.height).toBe(24);
    expect(r.y + r.height / 2).toBeCloseTo((band?.y ?? 0) + (band?.height ?? 0) / 2, 2);
  });

  it('배율 0.75: 가상 칸 높이는 24(행은 18), 세로 가운데 = 행 가운데', () => {
    const { editor } = mount();
    editor.setViewport({ x: -40, y: -60, zoom: 0.75 });
    const band = editor.getElementRect('member.email');
    expect(band?.height).toBeCloseTo(18, 5);
    const r = editor.getCellRect('member.email', 'default') as CellRect;
    expect(r.height).toBe(24);
    expect(r.width).toBe(120);
    expect(r.y + r.height / 2).toBeCloseTo((band?.y ?? 0) + (band?.height ?? 0) / 2, 2);
  });

  it('null: 모르는 ID, 배율 0.3, 관계 ID, 읽기 전용의 가상 칸', () => {
    const { editor } = mount();
    expect(editor.getCellRect('nope', 'name')).toBeNull();
    expect(editor.getElementRect('r1')).toBeNull();
    editor.setViewport({ x: 0, y: 0, zoom: 0.3 });
    expect(editor.getCellRect('member.email', 'name')).toBeNull();
    const ro = mount(true);
    expect(ro.editor.getCellRect('member.email', 'default')).toBeNull();
    expect(ro.editor.getCellRect('member.email', 'name')).not.toBeNull();
  });

  it('getElementRect: 테이블은 머리 포함 상자, 컬럼은 행 띠(폭 = 테이블 폭), 테이블은 멀리 단계에서도 값이 있다', () => {
    const { editor, internals } = mount();
    const data = internals.renderData;
    const box = data.tables.rect(data.tables.indexOf('member'));
    expect(editor.getElementRect('member')).toEqual({
      x: box.x + 40,
      y: box.y + 60,
      width: box.w,
      height: box.h,
    });
    expect(editor.getElementRect('member.email')).toEqual({
      x: box.x + 40,
      y: box.y + 60 + HEADER_HEIGHT + ROW_HEIGHT,
      width: box.w,
      height: ROW_HEIGHT,
    });
    editor.setViewport({ x: 0, y: 0, zoom: 0.3 });
    expect(editor.getElementRect('member')).not.toBeNull();
    expect(editor.getElementRect('member.email')).toBeNull();
  });
});
