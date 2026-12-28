import { describe, expect, it } from 'vitest';
import type { Column, Table } from '../../src/model/types.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/rows.js';
import {
  ROW_LAYOUT,
  cellLimits,
  TEXT_SIZE,
  displayedColumns,
  estimateTextWidth,
  layoutTable,
  type TextMeasure,
} from '../../src/render/table-size.js';
import { resolveView } from '../../src/render/view-settings.js';
import type { Schema, ViewSettings } from '../../src/model/types.js';

// 테이블 접기와 내용 맞춤 크기 (SPEC-ENGINE-001 T-050, REQ-ENG-017, AC-ENG-017).
// 높이 = 헤더 + 보이는 행 수 × 행 높이, 너비 ≥ 가장 긴 행 글자 폭 + 좌우 여백(상한 없음).
// 너비는 엔진이 잰 글자 폭으로 정한다(SPEC-CORE-001 estimateTableSize는 키 표시 자리가 없어 가까이 단계 글자가 잘렸다, progress.md M5·M4).

const col = (id: string, extra: Partial<Column> = {}): Column => ({
  id,
  physicalName: id,
  dataType: 'BIGINT',
  nullable: true,
  primaryKey: false,
  ...extra,
});

const viewOf = (view?: ViewSettings) => {
  const schema: Schema = {
    version: 1,
    tables: [],
    relationships: [],
    groups: [],
    subjectAreas: [],
    ...(view ? { view } : {}),
  };
  return resolveView(schema);
};

/** 글자 하나 = 크기 × 0.5 (계산 확인용) */
const half: TextMeasure = (text, size) => [...text].length * size * 0.5;

describe('보이는 행', () => {
  it('접지 않으면 모든 컬럼(표시 순서 — PK 먼저), 접으면 PK 컬럼만(T-069)', () => {
    const t: Table = {
      id: 't',
      physicalName: 't',
      columns: [col('a', { primaryKey: true }), col('b'), col('c', { primaryKey: true })],
    };
    expect(displayedColumns(t).map((c) => c.id)).toEqual(['a', 'c', 'b']);
    expect(displayedColumns({ ...t, collapsed: true }).map((c) => c.id)).toEqual(['a', 'c']);
    expect(displayedColumns({ ...t, collapsed: false }).map((c) => c.id)).toEqual(['a', 'c', 'b']);
  });
});

// 열 배치는 시안 A2(design.md §3.3.1): [아이콘] 이름 [물리명] | 타입 | UQ | NN | 기본값 | 주석.
// 이름 시작 30(키 표시 항목을 숨기면 아이콘 칸이 없어 헤더 글자와 같은 10), 이름 끝 → 타입 16, 타입 끝 → 첫 표시 칸 가운데 26,
// UQ → NN 가운데 24, 마지막 표시 칸 가운데 → 오른쪽 끝 18, 기본값·주석 간격 12. UQ는 키 표시 항목(pk)을 따른다.
describe('내용 맞춤 크기', () => {
  it('컬럼 60개, 이름 200자 컬럼이 든 테이블 W: 높이 = 헤더(30) + 60 × 행 높이(24), 너비 ≥ 가장 긴 행 + 좌우 여백(상한 없음)', () => {
    const columns = Array.from({ length: 60 }, (_, i) =>
      col(i === 7 ? 'n'.repeat(200) : `c${i}`, {
        logicalName: i === 7 ? '가'.repeat(200) : `컬럼${i}`,
      }),
    );
    const w: Table = { id: 'W', physicalName: 'W', columns };
    const layout = layoutTable(w, viewOf(), estimateTextWidth);
    expect(layout.height).toBe(30 + 60 * 24);
    expect(layout.height).toBe(HEADER_HEIGHT + 60 * ROW_HEIGHT);
    const longest =
      ROW_LAYOUT.nameLeft +
      estimateTextWidth('가'.repeat(200), TEXT_SIZE.column) +
      ROW_LAYOUT.typeGap +
      estimateTextWidth('BIGINT', TEXT_SIZE.type);
    expect(layout.width).toBeGreaterThanOrEqual(longest + ROW_LAYOUT.rightPadding);
    expect(layout.width).toBeGreaterThan(420);
  });

  it('작은 테이블은 최소 너비 120', () => {
    const t: Table = { id: 't', physicalName: 't', columns: [col('a')] };
    const hidden = viewOf({ names: 'logical', notation: 'ie', visibleFields: ['type'] });
    expect(layoutTable(t, hidden, half).width).toBe(ROW_LAYOUT.minWidth);
  });

  it('열 위치: 이름(30부터) → 타입 → UQ·NN 가운데 → 기본값(가장 긴 값 기준으로 맞춘 칸), 너비 = 마지막 칸 끝 + 오른쪽 여백(정수로 올림)', () => {
    const t: Table = {
      id: 't',
      physicalName: 't',
      columns: [
        col('id', { primaryKey: true, nullable: false, dataType: 'BIGINT' }),
        col('name_long_name', { dataType: 'VARCHAR', defaultValue: 'none' }),
      ],
    };
    const l = layoutTable(t, viewOf(), half);
    expect(l.nameX).toBe(30);
    // 이름 칸 끝: 30 + 14자 × 6 = 114
    expect(l.namesEnd).toBe(114);
    expect(l.typeX).toBe(114 + 16);
    // 타입 칸: 가장 긴 타입 "VARCHAR" 7자 × 5.5 = 38.5 → 끝 168.5, UQ 가운데 + 26, NN 가운데 + 24
    expect(l.uqCenter).toBe(168.5 + 26);
    expect(l.nnCenter).toBe(194.5 + 24);
    // 마지막 표시 칸 가운데 + 10이 칸 끝, 기본값은 그 뒤 간격 12
    expect(l.defaultX).toBe(218.5 + 10 + 12);
    expect(l.commentX).toBeNull();
    expect(l.physicalX).toBeNull();
    // 기본값 "none" 4자 × 5.5 = 22
    expect(l.width).toBe(Math.ceil(240.5 + 22 + ROW_LAYOUT.rightPadding));
  });

  it('UQ·NN 칸은 그 항목이 보이면 표시가 없는 테이블에도 같은 자리를 둔다. 마지막 표시 칸 가운데 → 오른쪽 끝 18', () => {
    const t: Table = {
      id: 't',
      physicalName: 't',
      columns: [col('a'.repeat(30), { dataType: 'INT' })],
    };
    const l = layoutTable(t, viewOf(), half);
    const typeEnd = 30 + 30 * 6 + 16 + 3 * 5.5;
    expect(l.uqCenter).toBe(typeEnd + 26);
    expect(l.nnCenter).toBe(typeEnd + 26 + 24);
    expect(l.width).toBe(Math.ceil(typeEnd + 26 + 24 + 18));
  });

  it('UQ는 키 표시 항목(pk)을 따른다: pk를 숨기면 UQ 칸이 없고 NN이 첫 표시 칸(타입 끝 + 26)이다', () => {
    const t: Table = { id: 't', physicalName: 't', columns: [col('a', { dataType: 'INT' })] };
    const l = layoutTable(
      t,
      viewOf({ names: 'logical', notation: 'ie', visibleFields: ['type', 'nn'] }),
      half,
    );
    expect(l.nameX).toBe(10);
    expect(l.uqCenter).toBeNull();
    expect(l.nnCenter).toBe(10 + 6 + 16 + 16.5 + 26);
    const noNn = layoutTable(
      t,
      viewOf({ names: 'logical', notation: 'ie', visibleFields: ['type', 'pk'] }),
      half,
    );
    expect(noNn.nnCenter).toBeNull();
    expect(noNn.uqCenter).toBe(30 + 6 + 16 + 16.5 + 26);
  });

  it('타입을 숨기면 첫 표시 칸 가운데는 이름 칸 끝 + 26', () => {
    const t: Table = { id: 't', physicalName: 't', columns: [col('abc')] };
    const l = layoutTable(
      t,
      viewOf({ names: 'logical', notation: 'ie', visibleFields: ['pk', 'nn'] }),
      half,
    );
    expect(l.typeX).toBeNull();
    expect(l.uqCenter).toBe(30 + 18 + 26);
    expect(l.nnCenter).toBe(30 + 18 + 26 + 24);
  });

  it('숨긴 항목은 자리를 차지하지 않는다(타입·키 표시·NN·기본값 숨김, 주석 보임)', () => {
    const t: Table = {
      id: 't',
      physicalName: 't',
      columns: [col('a', { nullable: false, defaultValue: 'x', comment: '설명입니다' })],
    };
    const l = layoutTable(
      t,
      viewOf({ names: 'logical', notation: 'ie', visibleFields: ['comment'] }),
      half,
    );
    expect(l.typeX).toBeNull();
    expect(l.uqCenter).toBeNull();
    expect(l.nnCenter).toBeNull();
    expect(l.defaultX).toBeNull();
    expect(l.commentX).toBe(10 + 6 + 12);
  });

  it('키 표시를 숨기면 아이콘 칸이 없어 이름이 헤더 글자와 같은 10에서 시작한다(보이면 30)', () => {
    const t: Table = { id: 't', physicalName: 't', columns: [col('abcdefghijklmnopqrstu')] };
    const shown = layoutTable(t, viewOf(), half);
    const hidden = layoutTable(
      t,
      viewOf({ names: 'logical', notation: 'ie', visibleFields: ['type'] }),
      half,
    );
    expect(shown.namesEnd).toBe(30 + 21 * 6);
    expect(hidden.namesEnd).toBe(10 + 21 * 6);
  });

  it('둘 다 보기: 물리명 칸이 논리명 칸 뒤에 맞춰 붙는다. 물리 보기는 물리명', () => {
    const t: Table = {
      id: 't',
      logicalName: '고객',
      physicalName: 'customer',
      columns: [col('cust_id', { logicalName: '고객번호' })],
    };
    const both = layoutTable(t, viewOf({ names: 'both', notation: 'ie', visibleFields: [] }), half);
    expect(both.physicalX).toBe(10 + 4 * 6 + 8);
    expect(both.namesEnd).toBe(42 + 7 * 6);
    const physical = layoutTable(
      t,
      viewOf({ names: 'physical', notation: 'ie', visibleFields: [] }),
      half,
    );
    expect(physical.namesEnd).toBe(10 + 7 * 6);
    expect(physical.physicalX).toBeNull();
  });

  it('헤더 이름이 행보다 길면 헤더가 너비를 정한다(왼쪽 10 + 글자 + 오른쪽 여백)', () => {
    const t: Table = { id: 't', physicalName: 'x'.repeat(40), columns: [col('a')] };
    expect(layoutTable(t, viewOf(), half).width).toBe(
      ROW_LAYOUT.headerLeft + 40 * 6.5 + ROW_LAYOUT.rightPadding,
    );
    expect(ROW_LAYOUT.headerLeft).toBe(10);
  });

  it('접은 테이블은 PK 행(PK 영역)만으로 크기를 정한다. PK가 없으면 헤더만', () => {
    const t: Table = {
      id: 't',
      physicalName: 't',
      collapsed: true,
      columns: [col('k', { primaryKey: true }), col('long'.repeat(30))],
    };
    const l = layoutTable(t, viewOf(), half);
    expect(l.columns.map((c) => c.id)).toEqual(['k']);
    expect(l.pkRows).toBe(1);
    expect(l.height).toBe(HEADER_HEIGHT + ROW_HEIGHT);
    // 이름 30 + "k" 6 + 16 + "BIGINT" 33 = 85, UQ 가운데 111, NN 가운데 135, + 18
    expect(l.width).toBe(153);
    const none = layoutTable({ ...t, columns: [col('a')] }, viewOf(), half);
    expect(none.height).toBe(HEADER_HEIGHT);
    expect(none.pkRows).toBe(0);
  });

  it('글자 폭 추정: 넓은 글자(한글 등) 1em, 그 밖 0.6em', () => {
    expect(estimateTextWidth('가A', 10)).toBeCloseTo(16);
  });
});

// T-075 칸 순서는 데이터다(design.md §3.3.1 "열 배치", §3.5 columnOrder, AC-ENG-017 (4)).
// 행 배치는 순서 목록을 차례로 읽어 칸을 놓는다. 시험에서 목록 순서를 바꾸면 칸 순서가 따라 바뀐다.
describe('칸 순서 목록(T-075)', () => {
  const t: Table = {
    id: 't',
    physicalName: 't',
    columns: [col('abc', { dataType: 'INT', nullable: false, defaultValue: 'x', comment: 'note' })],
  };
  const all = viewOf({
    names: 'logical',
    notation: 'ie',
    visibleFields: ['type', 'pk', 'nn', 'default', 'comment'],
  });

  it('기본 순서: 칸 기록이 아이콘 → 이름 → 타입 → UQ → NN → 기본값 → 주석 순이고 x가 그 순서로 커진다', () => {
    const l = layoutTable(t, all, half);
    expect(l.cells.map((c) => c.kind)).toEqual([
      'icon',
      'name',
      'type',
      'uq',
      'nn',
      'default',
      'comment',
    ]);
    const starts = l.cells.map((c) => c.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(l.iconX).toBe(ROW_LAYOUT.iconLeft);
  });

  it('목록 순서를 바꾸면 칸 순서가 따라 바뀐다: NN·UQ를 이름 바로 뒤로, 주석을 기본값 앞으로', () => {
    const order = ['icon', 'name', 'physical', 'nn', 'uq', 'type', 'comment', 'default'] as const;
    const l = layoutTable(t, all, half, order);
    expect(l.cells.map((c) => c.kind)).toEqual([
      'icon',
      'name',
      'nn',
      'uq',
      'type',
      'comment',
      'default',
    ]);
    expect(l.nnCenter as number).toBeLessThan(l.uqCenter as number);
    expect(l.uqCenter as number).toBeLessThan(l.typeX as number);
    expect(l.commentX as number).toBeLessThan(l.defaultX as number);
    // 이름 칸 끝 → 첫 표시 칸 가운데 26, 표시 칸 사이 24(간격 규칙은 칸 종류가 정한다)
    expect(l.nnCenter).toBe(l.namesEnd + 26);
    expect(l.uqCenter).toBe(l.namesEnd + 26 + 24);
  });

  it('칸 경계(글자 오른쪽 한계)도 순서를 따른다: 이름 글자 한계는 바로 뒤 칸(NN) 경계', () => {
    const order = ['icon', 'name', 'physical', 'nn', 'uq', 'type', 'comment', 'default'] as const;
    const l = layoutTable(t, all, half, order);
    const limits = cellLimits(l);
    expect(limits.names).toBe((l.nnCenter as number) - ROW_LAYOUT.markHalf);
    expect(limits.type).toBe((l.commentX as number) - ROW_LAYOUT.gap / 2);
    expect(limits.default).toBe(l.width - ROW_LAYOUT.rightPadding / 2);
  });

  it('아이콘 칸을 이름 뒤로 옮기면 이름은 헤더 글자 자리(10)에서 시작하고 아이콘은 이름 칸 끝 뒤에 온다', () => {
    const order = ['name', 'icon', 'physical', 'type', 'uq', 'nn', 'default', 'comment'] as const;
    const l = layoutTable(t, all, half, order);
    expect(l.nameX).toBe(ROW_LAYOUT.headerLeft);
    expect(l.iconX as number).toBeGreaterThan(l.namesEnd);
  });
});
